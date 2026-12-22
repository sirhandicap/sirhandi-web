'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  Check,
  ChevronUp,
  Copy,
  Clock,
  Crown,
  Eye,
  LayoutGrid,
  ListFilter,
  Lock,
  LogIn,
  LogOut,
  Search,
  Shield,
  ShieldCheck,
  TrendingUp,
  Unlock,
} from 'lucide-react';
import type { BookMapRow, MatchRow, Sport } from '@/lib/supabase';
import type { SessionUser } from '@/lib/auth';
import type { PillarStatus } from '@/lib/soccerTypes';
import {
  addDaysVN,
  formatDecimal,
  formatPct,
  formatSigned,
  formatUpdatedVN,
  formatUsd,
  getDateKeyVN,
  tierMeta,
  tierRank,
} from '@/lib/format';
import { expandBettingText, formatTeamFull } from '@/lib/teams';
import {
  formatKickoffLabel,
  LANG_OPTIONS,
  tr,
  translateDynamicText,
  translateSoccerO25Verdict,
  translateSoccerSignal,
  translateTierLabel,
  type Lang,
} from '@/lib/i18n';
import { BrandLogo } from './BrandLogo';
import { BookMapView } from './BookMapView';
import { AuthModal } from './AuthModal';
import type { PublicModelCardData } from './NbaModelCard';

interface Props {
  matches: MatchRow[];
  bookMaps: BookMapRow[];
  modelCards?: Record<string, PublicModelCardData>;
  lastUpdatedIso: string | null;
  serverNowIso: string;
  paywallEnabled: boolean;
  currentUser: SessionUser | null;
  connected: boolean;
  errorMessage?: string | null;
}

type MainTab = 'TIPS' | 'BOOKMAP';
type SportFilter = 'ALL' | Sport;
type DateFilter = 'UPCOMING' | 'RECENT_24H' | 'TODAY' | 'TOMORROW' | 'ALL';
type SortBy = 'KICKOFF' | 'SIGNAL';

function pillarDot(status: PillarStatus): string {
  if (status === 'GREEN') return 'bg-emerald-400';
  if (status === 'YELLOW') return 'bg-amber-400';
  return 'bg-rose-400';
}

const CANON_NBA_DASH: Record<string, string> = {
  BRO: 'BKN', BRK: 'BKN', CHO: 'CHA', GS: 'GSW', GOL: 'GSW',
  NO: 'NOP', NOR: 'NOP', NY: 'NYK', PHO: 'PHX', SA: 'SAS',
  SAN: 'SAS', UTAH: 'UTA', WSH: 'WAS',
};
function normNbaCode(code: string): string {
  const u = String(code || '').trim().toUpperCase();
  return CANON_NBA_DASH[u] || u;
}

export function MatchesDashboard({
  matches,
  bookMaps,
  modelCards,
  lastUpdatedIso,
  serverNowIso,
  paywallEnabled,
  currentUser,
  connected,
  errorMessage,
}: Props) {
  const [lang, setLang] = useState<Lang>('vi');
  const [activeTab, setActiveTab] = useState<MainTab>('TIPS');
  const [selectedBookMapKey, setSelectedBookMapKey] = useState<string | null>(null);

  const [sport, setSport] = useState<SportFilter>('ALL');
  const [dateFilter, setDateFilter] = useState<DateFilter>('UPCOMING');
  const [sortBy, setSortBy] = useState<SortBy>('KICKOFF');
  const [onlySharp, setOnlySharp] = useState(false);
  const [onlyPublic, setOnlyPublic] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [query, setQuery] = useState('');
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem('sh_lang') as Lang | null;
      if (saved === 'en' || saved === 'vi' || saved === 'zh') setLang(saved);
    } catch {
      // ignore storage errors
    }
  }, []);

  const changeLang = (next: Lang) => {
    setLang(next);
    try {
      window.localStorage.setItem('sh_lang', next);
    } catch {
      // ignore
    }
  };

  const todayVN = useMemo(() => getDateKeyVN(serverNowIso), [serverNowIso]);
  const tomorrowVN = useMemo(() => addDaysVN(serverNowIso, 1), [serverNowIso]);
  const nowMs = useMemo(() => Date.parse(serverNowIso), [serverNowIso]);

  const bookMapKeySet = useMemo(
    () => new Set(bookMaps.map((b) => b.match_key)),
    [bookMaps]
  );

  const counts = useMemo(() => {
    const c = { ALL: matches.length, SOCCER: 0, NBA: 0, NFL: 0, SHARP: 0, PUBLIC: 0 };
    for (const m of matches) {
      c[m.sport] = (c[m.sport] || 0) + 1;
      if (m.signal_tier === 'SHARP') c.SHARP++;
      if (m.is_public) c.PUBLIC++;
    }
    return c;
  }, [matches]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = matches.filter((m) => {
      if (sport !== 'ALL' && m.sport !== sport) return false;
      if (onlySharp && m.signal_tier !== 'SHARP' && m.signal_tier !== 'GOOD') return false;
      if (onlyPublic && !m.is_public) return false;

      if (dateFilter !== 'ALL') {
        const koMs = m.kickoff_at ? Date.parse(m.kickoff_at) : NaN;
        const dKey = getDateKeyVN(m.kickoff_at);
        if (dateFilter === 'TODAY' && dKey !== todayVN) return false;
        if (dateFilter === 'TOMORROW' && dKey !== tomorrowVN) return false;
        if (dateFilter === 'UPCOMING') {
          // Không cho trận trống giờ đá hoặc đã quá giờ bóng lăn > 3h vào tab Sắp đá
          if (Number.isNaN(koMs) || koMs < nowMs - 3 * 3600000) return false;
        }
        if (dateFilter === 'RECENT_24H') {
          if (!Number.isNaN(koMs) && (koMs > nowMs || koMs < nowMs - 24 * 3600000)) {
            return false;
          }
        }
      }

      if (q) {
        const homeFull = formatTeamFull(m.sport, m.home_team);
        const awayFull = formatTeamFull(m.sport, m.away_team);
        const hay = `${m.home_team} ${m.away_team} ${homeFull} ${awayFull} ${m.league || ''} ${m.teaser_data?.agreement || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (sortBy === 'SIGNAL') {
      return [...list].sort((a, b) => {
        const diff = tierRank(b.signal_tier) - tierRank(a.signal_tier);
        if (diff !== 0) return diff;
        return (Date.parse(a.kickoff_at || '') || 0) - (Date.parse(b.kickoff_at || '') || 0);
      });
    }
    if (dateFilter === 'RECENT_24H') {
      return [...list].sort(
        (a, b) => (Date.parse(b.kickoff_at || '') || 0) - (Date.parse(a.kickoff_at || '') || 0)
      );
    }
    // Với khách / Free: đưa các trận Admin mở công khai (Free Pick) lên đầu danh sách cho dễ thấy
    if (paywallEnabled && !currentUser?.isVip && !onlyPublic) {
      return [...list].sort((a, b) => {
        const pubDiff = (b.is_public ? 1 : 0) - (a.is_public ? 1 : 0);
        if (pubDiff !== 0) return pubDiff;
        return 0;
      });
    }
    return list;
  }, [matches, sport, onlySharp, onlyPublic, dateFilter, query, sortBy, todayVN, tomorrowVN, nowMs, paywallEnabled, currentUser]);

  const toggleCard = (key: string) => {
    setExpanded((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const openBookMapForMatch = (matchKey: string) => {
    setSelectedBookMapKey(matchKey);
    setActiveTab('BOOKMAP');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
      window.location.reload();
    } finally {
      setLoggingOut(false);
    }
  };

  const vipDaysLeft = useMemo(() => {
    if (!currentUser?.vipExpiresAt) return null;
    const ms = Date.parse(currentUser.vipExpiresAt) - nowMs;
    if (Number.isNaN(ms) || ms <= 0) return 0;
    return Math.max(1, Math.ceil(ms / 86400000));
  }, [currentUser, nowMs]);

  return (
    <div className="mx-auto max-w-6xl px-3 pb-16 pt-4 sm:px-6">
      {/* Header */}
      <header className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800/90 bg-panel/95 px-4 py-3.5 backdrop-blur">
        <div className="flex items-center gap-3">
          <BrandLogo size={48} />
          <div>
            <h1 className="bg-gradient-to-r from-goldSoft via-gold to-silver bg-clip-text text-lg font-extrabold tracking-tight text-transparent sm:text-2xl">
              SIR HANDICAP
            </h1>
            <p className="mt-0.5 text-xs text-silver/85 sm:text-sm">
              {tr(lang, 'brandSubtitle')}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {/* Language Switcher EN | VI | 中文 */}
          <div className="inline-flex rounded-full border border-slate-700 bg-obsidian p-0.5">
            {LANG_OPTIONS.map((opt) => (
              <button
                key={opt.code}
                type="button"
                onClick={() => changeLang(opt.code)}
                className={`rounded-full px-2.5 py-1 text-xs font-bold transition ${
                  lang === opt.code
                    ? 'bg-gold/25 text-goldSoft border border-gold/50'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {!currentUser ? (
            <button
              type="button"
              onClick={() => setAuthOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-full border border-gold/55 bg-gold/15 px-3 py-1.5 text-xs font-bold text-goldSoft transition hover:bg-gold/25"
            >
              <LogIn className="h-3.5 w-3.5" />
              {tr(lang, 'authLoginBtn')}
            </button>
          ) : (
            <div className="flex flex-wrap items-center gap-1.5">
              {currentUser.isAdmin ? (
                <>
                  <span className="inline-flex items-center gap-1 rounded-full border border-gold/50 bg-gold/15 px-2.5 py-1 font-bold text-goldSoft">
                    <Shield className="h-3 w-3" />
                    {tr(lang, 'roleAdmin')}
                  </span>
                  <a
                    href="/admin"
                    className="inline-flex items-center gap-1 rounded-full border border-emerald-500/50 bg-emerald-500/15 px-3 py-1 font-bold text-emerald-200 hover:bg-emerald-500/25"
                  >
                    {tr(lang, 'authAdminBtn')}
                  </a>
                </>
              ) : currentUser.isVip ? (
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/50 bg-emerald-500/15 px-2.5 py-1 font-bold text-emerald-200">
                  <Crown className="h-3 w-3" />
                  {tr(lang, 'roleVip')}
                  {vipDaysLeft !== null ? ` · ${vipDaysLeft} ${tr(lang, 'vipDaysLeft')}` : ''}
                </span>
              ) : (
                <span className="rounded-full border border-slate-700 bg-panelSoft px-2.5 py-1 font-semibold text-silver">
                  {tr(lang, 'roleFree')}
                </span>
              )}

              <button
                type="button"
                disabled={loggingOut}
                onClick={() => void handleLogout()}
                className="inline-flex items-center gap-1 rounded-full border border-slate-700 bg-obsidian px-2.5 py-1 font-medium text-slate-300 hover:border-rose-500/50 hover:text-rose-200"
                title={currentUser.email}
              >
                <LogOut className="h-3 w-3" />
                <span className="hidden sm:inline">{tr(lang, 'authLogoutBtn')}</span>
              </button>
            </div>
          )}
        </div>
      </header>

      {/* Main Tab Switcher */}
      <nav className="mb-5 grid grid-cols-2 gap-2.5 rounded-2xl border border-slate-800 bg-panel/80 p-1.5">
        <button
          type="button"
          onClick={() => setActiveTab('TIPS')}
          className={`flex items-center justify-center gap-2 rounded-xl py-3 text-sm font-bold transition sm:text-base ${
            activeTab === 'TIPS'
              ? 'bg-gradient-to-r from-gold/25 to-gold/10 text-goldSoft border border-gold/50 shadow'
              : 'text-silver hover:bg-panelSoft/70 hover:text-white'
          }`}
        >
          <ListFilter className="h-4 w-4 sm:h-5 sm:w-5" />
          {tr(lang, 'tabTips')} · {counts.ALL}
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('BOOKMAP')}
          className={`flex items-center justify-center gap-2 rounded-xl py-3 text-sm font-bold transition sm:text-base ${
            activeTab === 'BOOKMAP'
              ? 'bg-gradient-to-r from-gold/25 to-gold/10 text-goldSoft border border-gold/50 shadow'
              : 'text-silver hover:bg-panelSoft/70 hover:text-white'
          }`}
        >
          <LayoutGrid className="h-4 w-4 sm:h-5 sm:w-5" />
          {tr(lang, 'tabBookMap')} ({bookMaps.length})
        </button>
      </nav>

      {/* Error Banner */}
      {errorMessage && (
        <div className="mb-4 rounded-xl border border-rose-500/40 bg-rose-950/40 p-4 text-sm text-rose-200">
          {errorMessage}
        </div>
      )}

      {/* KPI Strip */}
      <section className="mb-5 grid grid-cols-2 gap-2.5 sm:grid-cols-4 sm:gap-3">
        <KpiCard
          label={tr(lang, 'kpiTotalMatches')}
          value={String(counts.ALL)}
          sub={`${tr(lang, 'kpiUpdated')}: ${formatUpdatedVN(lastUpdatedIso)}`}
        />
        <KpiCard
          label={tr(lang, 'kpiSoccer')}
          value={String(counts.SOCCER)}
          sub={tr(lang, 'kpiSoccerSub')}
        />
        <KpiCard
          label="NBA · NFL"
          value={`${counts.NBA} · ${counts.NFL}`}
          sub={tr(lang, 'kpiUsSub')}
        />
        <KpiCard
          label={tr(lang, 'kpiBookMap')}
          value={String(bookMaps.length)}
          accent="gold"
          sub={`${tr(lang, 'kpiSharpCount')}: ${counts.SHARP}`}
        />
      </section>

      {activeTab === 'BOOKMAP' ? (
        <BookMapView
          matches={matches}
          bookMaps={bookMaps}
          selectedKey={selectedBookMapKey}
          onSelectKey={setSelectedBookMapKey}
          paywallEnabled={paywallEnabled}
          isLoggedIn={Boolean(currentUser)}
          isAdmin={Boolean(currentUser?.isAdmin)}
          onOpenAuth={() => setAuthOpen(true)}
          serverNowIso={serverNowIso}
          lang={lang}
        />
      ) : (
        <>
          {/* Filter Bar */}
          <section className="mb-4 space-y-3 rounded-2xl border border-slate-800/80 bg-panel/80 p-3.5">
            <div className="flex flex-wrap items-center gap-2">
              {([
                ['ALL', `${tr(lang, 'filterAll')} (${counts.ALL})`],
                ['SOCCER', `⚽ ${tr(lang, 'filterSoccer')} (${counts.SOCCER})`],
                ['NBA', `🏀 NBA (${counts.NBA})`],
                ['NFL', `🏈 NFL (${counts.NFL})`],
              ] as [SportFilter, string][]).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setSport(key)}
                  className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition sm:px-3.5 sm:py-2 sm:text-sm ${
                    sport === key
                      ? 'border-gold/60 bg-gold/15 text-goldSoft shadow-sm'
                      : 'border-slate-700/80 bg-panelSoft/70 text-silver hover:border-slate-500'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                {([
                  ['UPCOMING', tr(lang, 'filterUpcoming')],
                  ['RECENT_24H', tr(lang, 'filterRecent24h')],
                  ['TODAY', tr(lang, 'filterToday')],
                  ['TOMORROW', tr(lang, 'filterTomorrow')],
                  ['ALL', tr(lang, 'filterAllDays')],
                ] as [DateFilter, string][]).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setDateFilter(key)}
                    className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition sm:px-3 sm:text-sm ${
                      dateFilter === key
                        ? 'bg-slate-100 text-slate-900'
                        : 'bg-slate-800/80 text-slate-300 hover:bg-slate-700'
                    }`}
                  >
                    {label}
                  </button>
                ))}

                {counts.PUBLIC > 0 && (
                  <button
                    type="button"
                    onClick={() => setOnlyPublic((v) => !v)}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition sm:px-3 sm:text-sm ${
                      onlyPublic
                        ? 'border-emerald-400/70 bg-emerald-500/20 text-emerald-200'
                        : 'border-slate-700 bg-slate-800/60 text-slate-300 hover:border-emerald-500/40'
                    }`}
                  >
                    <Eye className="h-3.5 w-3.5" />
                    {tr(lang, 'filterPublicOnly')} ({counts.PUBLIC})
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setOnlySharp((v) => !v)}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition sm:px-3 sm:text-sm ${
                    onlySharp
                      ? 'border-emerald-400/60 bg-emerald-500/20 text-emerald-200'
                      : 'border-slate-700 bg-slate-800/60 text-slate-300 hover:border-emerald-500/40'
                  }`}
                >
                  <TrendingUp className="h-3.5 w-3.5" />
                  {tr(lang, 'filterStrongOnly')}
                </button>

                <button
                  type="button"
                  onClick={() => setSortBy((s) => (s === 'KICKOFF' ? 'SIGNAL' : 'KICKOFF'))}
                  className="rounded-lg border border-slate-700 bg-panelSoft px-2.5 py-1.5 text-xs font-semibold text-silver hover:border-gold/50 sm:px-3 sm:text-sm"
                >
                  {tr(lang, 'sortLabel')}: {sortBy === 'KICKOFF' ? tr(lang, 'sortKickoff') : tr(lang, 'sortSignal')}
                </button>
              </div>

              <div className="relative w-full sm:w-60">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={tr(lang, 'searchPlaceholder')}
                  className="w-full rounded-xl border border-slate-700/80 bg-obsidian/90 py-2 pl-9 pr-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-gold/50 focus:outline-none"
                />
              </div>
            </div>
          </section>

          {/* Status row */}
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400 sm:text-sm">
            <span>
              {tr(lang, 'showing')} <strong className="text-slate-100">{filtered.length}</strong> {tr(lang, 'matchesUnit')}
            </span>
            <span className="inline-flex items-center gap-1.5">
              {!paywallEnabled ? (
                <>
                  <Unlock className="h-3.5 w-3.5 text-emerald-400" /> {tr(lang, 'paywallOff')}
                </>
              ) : currentUser?.isAdmin ? (
                <>
                  <Shield className="h-3.5 w-3.5 text-goldSoft" /> {tr(lang, 'statusAdminUnlocked')}
                </>
              ) : currentUser?.isVip ? (
                <>
                  <Crown className="h-3.5 w-3.5 text-emerald-400" /> {tr(lang, 'statusVipUnlocked')}
                </>
              ) : (
                <>
                  <Lock className="h-3.5 w-3.5 text-gold" /> {tr(lang, 'statusFreeLimited')}
                </>
              )}
            </span>
          </div>

          {/* Match List */}
          {filtered.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-700 bg-panel/60 px-6 py-12 text-center">
              <p className="mb-2 text-base font-semibold text-silver">
                {matches.length === 0 ? tr(lang, 'noMatchesDb') : tr(lang, 'noMatchesFilter')}
              </p>
              <p className="mx-auto max-w-md text-sm leading-relaxed text-slate-400">
                {tr(lang, 'noMatchesHint')}
              </p>
            </div>
          ) : (
            <div className="space-y-3.5">
              {filtered.map((m) => (
                <MatchCard
                  key={m.match_key}
                  match={m}
                  modelCard={
                    m.sport === 'NBA'
                      ? modelCards?.[m.match_key] ||
                        modelCards?.[`NBA_${normNbaCode(m.home_team)}_${normNbaCode(m.away_team)}`] ||
                        null
                      : null
                  }
                  isOpen={Boolean(expanded[m.match_key])}
                  onToggle={() => toggleCard(m.match_key)}
                  hasBookMap={bookMapKeySet.has(m.match_key)}
                  onOpenBookMap={() => openBookMapForMatch(m.match_key)}
                  isLoggedIn={Boolean(currentUser)}
                  isAdmin={Boolean(currentUser?.isAdmin)}
                  onOpenAuth={() => setAuthOpen(true)}
                  lang={lang}
                />
              ))}
            </div>
          )}
        </>
      )}

      {/* Footer */}
      <footer className="mt-12 border-t border-slate-800/80 pt-5 text-center text-xs text-slate-500 sm:text-sm">
        {tr(lang, 'footerText')}
      </footer>

      <AuthModal open={authOpen} onClose={() => setAuthOpen(false)} lang={lang} />
    </div>
  );
}

function KpiCard({
  label,
  value,
  sub,
  accent,
}: {
  label: string;
  value: string;
  sub: string;
  accent?: 'emerald' | 'gold';
}) {
  return (
    <div className="rounded-xl border border-slate-800/90 bg-panel/85 px-3.5 py-3">
      <div className="text-xs font-medium text-slate-400">{label}</div>
      <div
        className={`mt-1 text-2xl font-extrabold tracking-tight sm:text-3xl ${
          accent === 'emerald'
            ? 'text-emerald-300'
            : accent === 'gold'
            ? 'text-goldSoft'
            : 'text-white'
        }`}
      >
        {value}
      </div>
      <div className="mt-0.5 truncate text-xs text-slate-400">{sub}</div>
    </div>
  );
}

function MatchCard({
  match,
  modelCard,
  isOpen,
  onToggle,
  hasBookMap,
  onOpenBookMap,
  isLoggedIn,
  isAdmin,
  onOpenAuth,
  lang,
}: {
  match: MatchRow;
  modelCard?: PublicModelCardData | null;
  isOpen: boolean;
  onToggle: () => void;
  hasBookMap: boolean;
  onOpenBookMap: () => void;
  isLoggedIn: boolean;
  isAdmin: boolean;
  onOpenAuth: () => void;
  lang: Lang;
}) {
  const sportIcon = match.sport === 'SOCCER' ? '⚽' : match.sport === 'NBA' ? '🏀' : '🏈';
  const sportName = match.sport === 'SOCCER' ? tr(lang, 'filterSoccer') : match.sport;
  const tier = tierMeta(match.signal_tier);
  const t = match.teaser_data || {};
  const v = match.vip_data;
  const r = match.result_data || {};
  const isLocked = Boolean(match.is_locked) || !v;

  const [copied, setCopied] = useState(false);

  const isSoccer = match.sport === 'SOCCER';
  const homeFull = formatTeamFull(match.sport, match.home_team);
  const awayFull = formatTeamFull(match.sport, match.away_team);
  const matchupTitle = isSoccer ? `${homeFull} vs ${awayFull}` : `${awayFull} @ ${homeFull}`;

  const handleCardHeaderClick = () => {
    // Nếu người dùng vừa kéo/nhấn giữ bôi đen để copy tên đội thì không đóng/mở thẻ
    if (typeof window !== 'undefined') {
      const sel = window.getSelection()?.toString() || '';
      if (sel.trim().length > 0) return;
    }
    onToggle();
  };

  const handleCopyMatchup = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(matchupTitle);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // ignore clipboard permission errors
    }
  };

  const refOdds = t.odds_1x || t.odds_pin || null;
  const refO25 = v?.o25_implied_1x ?? v?.o25_implied_pin ?? null;
  const refFav = v?.fav_1x || v?.fav_pin || '';
  const refFavOdds = v?.fav_1x ? v?.fav_odds_1x : v?.fav_odds_pin;
  const refLabelsRaw = v?.labels_1x || v?.labels_pin || v?.detail || '';
  const refSignalLabel = translateSoccerSignal(lang, refLabelsRaw);

  const sEval = v?.soccer_eval || null;

  return (
    <article className="overflow-hidden rounded-2xl border border-slate-800/90 bg-panel/95 transition hover:border-slate-700">
      <div
        role="button"
        tabIndex={0}
        onClick={handleCardHeaderClick}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onToggle();
          }
        }}
        className="w-full cursor-pointer px-4 py-4 text-left sm:px-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400 sm:text-sm">
            <span className="inline-flex items-center gap-1 rounded-md bg-slate-800 px-2.5 py-0.5 font-semibold text-silver">
              {sportIcon} {sportName}
            </span>
            {match.league && match.league !== match.sport && (
              <span className="max-w-[240px] truncate font-medium text-slate-300">
                {match.league}
              </span>
            )}
            <span className="inline-flex items-center gap-1">
              <Clock className="h-3.5 w-3.5 text-slate-500" />
              {formatKickoffLabel(match.kickoff_at, lang)}
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            {match.is_public ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/55 bg-emerald-500/20 px-2.5 py-0.5 text-xs font-bold text-emerald-200">
                <Eye className="h-3 w-3" />
                {tr(lang, 'badgePublicFree')}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-full border border-gold/45 bg-gold/10 px-2.5 py-0.5 text-xs font-bold text-goldSoft">
                <Lock className="h-3 w-3" />
                {tr(lang, 'badgeVipOnly')}
              </span>
            )}
            <span className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${tier.cls}`}>
              {translateTierLabel(lang, match.signal_tier)}
            </span>
          </div>
        </div>

        <div className="mt-2.5 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2
                className="select-text cursor-text text-base font-bold text-white sm:text-xl"
                onClick={(e) => {
                  const sel = typeof window !== 'undefined' ? window.getSelection()?.toString() : '';
                  if (sel && sel.trim().length > 0) e.stopPropagation();
                }}
              >
                {matchupTitle}
              </h2>
              <button
                type="button"
                onClick={(e) => void handleCopyMatchup(e)}
                title={tr(lang, 'copyMatchTitle')}
                className="inline-flex shrink-0 items-center gap-1 rounded-md border border-slate-700/80 bg-obsidian/80 px-1.5 py-1 text-[11px] font-medium text-slate-400 transition hover:border-gold/50 hover:text-goldSoft"
              >
                {copied ? (
                  <>
                    <Check className="h-3 w-3 text-emerald-400" />
                    <span className="text-emerald-300">{tr(lang, 'copiedLabel')}</span>
                  </>
                ) : (
                  <Copy className="h-3 w-3" />
                )}
              </button>
            </div>
            {r.score_ft && (
              <p className="mt-1 text-sm font-semibold text-goldSoft">
                FT: {r.score_ft}
                {r.btts ? ` · BTTS: ${r.btts}` : ''}
                {r.over25 ? ` · Over 2.5: ${r.over25}` : ''}
              </p>
            )}
          </div>

          <div className="flex items-center gap-1.5 text-xs font-medium text-slate-400 sm:text-sm">
            <span className="hidden sm:inline">
              {isOpen ? tr(lang, 'collapse') : isLocked ? tr(lang, 'preview') : tr(lang, 'details')}
            </span>
            {isOpen ? (
              <ChevronUp className="h-5 w-5 text-goldSoft" />
            ) : (
              <ChevronDown className="h-5 w-5 text-slate-400" />
            )}
          </div>
        </div>

        {/* Teaser metrics chips */}
        <div className="mt-3 flex flex-wrap gap-2 text-xs sm:text-sm">
          {t.agreement && (
            <span className="rounded-lg border border-slate-700/80 bg-panelSoft px-2.5 py-1 text-slate-200">
              {(() => {
                const ag = translateDynamicText(lang, t.agreement);
                return lang === 'vi'
                  ? ag.replace(/\bSpread\s*:/gi, 'Kèo chấp:').replace(/\bTotal\s*:/gi, 'Tài / Xỉu:')
                  : ag;
              })()}
            </span>
          )}
          {!isSoccer && t.spd_now !== undefined && t.spd_now !== null && t.spd_now !== '' && (
            <span className="rounded-lg bg-slate-800/90 px-2.5 py-1 text-silver">
              {lang === 'vi' ? 'Kèo chấp' : 'Spread'}: {t.spd_open ? `${t.spd_open}→` : ''}{t.spd_now}
            </span>
          )}
          {!isSoccer && t.tot_now !== undefined && t.tot_now !== null && t.tot_now !== '' && (
            <span className="rounded-lg bg-slate-800/90 px-2.5 py-1 text-silver">
              {lang === 'vi' ? 'Tài / Xỉu' : 'Total'}: {t.tot_open ? `${t.tot_open}→` : ''}{t.tot_now}
            </span>
          )}
          {t.splits_flag && (
            <span className="rounded-lg border border-amber-500/35 bg-amber-500/10 px-2.5 py-1 text-amber-200">
              {(() => {
                const sf = translateDynamicText(lang, expandBettingText(t.splits_flag, match.sport, match.home_team, match.away_team));
                return lang === 'vi'
                  ? sf.replace(/\bSpread\s*:/gi, 'Kèo chấp:').replace(/\bTotal\s*:/gi, 'Tài / Xỉu:')
                  : sf;
              })()}
            </span>
          )}
          {isSoccer && refOdds && (
            <span className="rounded-lg bg-slate-800/90 px-2.5 py-1 text-goldSoft">
              1X2: {formatDecimal(refOdds.h)} – {formatDecimal(refOdds.d)} – {formatDecimal(refOdds.a)}
            </span>
          )}
          {isSoccer && sEval && (
            <span
              className={`rounded-lg border px-2.5 py-1 font-semibold ${
                sEval.o25_verdict === 'PASS'
                  ? 'border-emerald-500/45 bg-emerald-500/15 text-emerald-200'
                  : sEval.o25_verdict === 'PASS LỎNG'
                  ? 'border-amber-500/45 bg-amber-500/15 text-amber-200'
                  : 'border-slate-700 bg-slate-800/80 text-slate-300'
              }`}
            >
              {translateSoccerO25Verdict(lang, sEval.o25_verdict)}
            </span>
          )}
          {isAdmin && t.poly_vol60 ? (
            <span className="rounded-lg border border-sky-500/35 bg-sky-500/10 px-2.5 py-1 text-sky-200">
              Poly {formatUsd(t.poly_vol60)} ({t.poly_wallets ?? 0} {tr(lang, 'wallets')})
            </span>
          ) : null}
          {t.top2_summary && (
            <span className="rounded-lg border border-gold/30 bg-gold/10 px-2.5 py-1 text-goldSoft">
              {translateDynamicText(lang, t.top2_summary)}
            </span>
          )}
          {match.book_map_stake ? (
            <span className="rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-1 font-medium text-emerald-200">
              {tr(lang, 'tabBookMap')}: {formatUsd(match.book_map_stake)}
            </span>
          ) : null}
        </div>
      </div>

      {/* VIP / DATA LAYER */}
      {isOpen && (
        <div className="border-t border-slate-800/80 bg-obsidian/75 px-4 py-4 sm:px-5">
          {isLocked ? (
            <div className="flex flex-col items-center justify-center rounded-xl border border-gold/30 bg-gold/5 px-4 py-6 text-center">
              <Lock className="mb-2 h-5 w-5 text-gold" />
              <p className="text-base font-bold text-goldSoft">
                {tr(lang, 'lockedTipsTitle')}
              </p>
              <p className="mt-1 max-w-md text-sm text-slate-400">
                {isLoggedIn ? tr(lang, 'lockedTipsFreeDesc') : tr(lang, 'lockedTipsGuestDesc')}
              </p>
              {!isLoggedIn && (
                <button
                  type="button"
                  onClick={onOpenAuth}
                  className="mt-4 inline-flex items-center gap-2 rounded-xl bg-gold px-4 py-2 text-sm font-bold text-slate-950 transition hover:bg-goldSoft"
                >
                  <LogIn className="h-4 w-4" />
                  {tr(lang, 'authLoginBtn')}
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-3.5 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-sm font-bold text-goldSoft">
                  <ShieldCheck className="h-4 w-4" />
                  {tr(lang, 'vipSectionTitle')}
                </div>
                {hasBookMap && (
                  <button
                    type="button"
                    onClick={onOpenBookMap}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-gold/50 bg-gold/15 px-3 py-1.5 text-xs font-semibold text-goldSoft transition hover:bg-gold/25"
                  >
                    {tr(lang, 'openBookMapBtn')}
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              {isSoccer ? (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <InfoBox title={tr(lang, 'soccerBox1')}>
                    <div>
                      • {tr(lang, 'soccerO25Prob')}:{' '}
                      <strong className="text-goldSoft">
                        {refO25 != null ? `${refO25}%` : '—'}
                      </strong>
                      {refFav
                        ? ` · ${tr(lang, 'soccerFav')}: ${refFav === 'Home' ? homeFull : awayFull} (${formatDecimal(refFavOdds)})`
                        : ''}
                    </div>
                    {refSignalLabel && (
                      <div>
                        • {tr(lang, 'soccerMarketHint')}:{' '}
                        <span className="text-emerald-300 font-semibold">{refSignalLabel}</span>
                      </div>
                    )}
                    {isAdmin && t.poly_vol60 ? (
                      <div>
                        • {tr(lang, 'soccerPolyFlow')}: {formatUsd(t.poly_vol60)} ({t.poly_wallets ?? 0} {tr(lang, 'wallets')})
                        {t.poly_move ? ` · ${t.poly_move}` : ''}
                      </div>
                    ) : null}
                  </InfoBox>

                  <InfoBox title={tr(lang, 'soccerBox2')}>
                    {sEval ? (
                      <div className="space-y-2">
                        <div>
                          • <strong>Over 2.5:</strong>{' '}
                          <span
                            className={
                              sEval.o25_verdict === 'PASS'
                                ? 'font-bold text-emerald-300'
                                : sEval.o25_verdict === 'PASS LỎNG'
                                ? 'font-bold text-amber-300'
                                : 'text-slate-300'
                            }
                          >
                            {translateSoccerO25Verdict(lang, sEval.o25_verdict)}
                          </span>
                        </div>
                        {sEval.pillars && (
                          <div className="flex flex-wrap gap-2 text-xs">
                            <span className="inline-flex items-center gap-1.5 rounded bg-obsidian px-2 py-1">
                              <span className={`h-2 w-2 rounded-full ${pillarDot(sEval.pillars.xg)}`} />
                              xG: <strong>{sEval.tong_xg}</strong>
                            </span>
                            <span className="inline-flex items-center gap-1.5 rounded bg-obsidian px-2 py-1">
                              <span className={`h-2 w-2 rounded-full ${pillarDot(sEval.pillars.xga)}`} />
                              xGA: <strong>{sEval.tong_xga}</strong>
                            </span>
                            <span className="inline-flex items-center gap-1.5 rounded bg-obsidian px-2 py-1">
                              <span className={`h-2 w-2 rounded-full ${pillarDot(sEval.pillars.cs)}`} />
                              CS: <strong>{sEval.tong_cs}%</strong>
                            </span>
                            <span className="inline-flex items-center gap-1.5 rounded bg-obsidian px-2 py-1">
                              <span className={`h-2 w-2 rounded-full ${pillarDot(sEval.pillars.fts)}`} />
                              FTS: <strong>{sEval.tong_fts}%</strong>
                            </span>
                          </div>
                        )}
                        <div>
                          • <strong>Asian Handicap:</strong>{' '}
                          {sEval.fair_ah ? (
                            <>
                              {tr(lang, 'soccerFairAh')} <strong>{sEval.fair_ah}</strong>
                              {sEval.ah_line !== null && sEval.ah_edge != null
                                ? ` · ${tr(lang, 'soccerMarketLine')} ${formatSigned(sEval.ah_line)} · ${lang === 'vi' ? 'Chênh' : 'Edge'} ${formatSigned(sEval.ah_edge)} → ${translateDynamicText(lang, sEval.ah_verdict)}`
                                : ` → ${translateDynamicText(lang, sEval.ah_verdict)}`}
                            </>
                          ) : (
                            <>
                              {sEval.ah_line !== null
                                ? `${tr(lang, 'soccerMarketLine')} ${formatSigned(sEval.ah_line)} → `
                                : ''}
                              <strong className="text-goldSoft">
                                {translateDynamicText(lang, sEval.ah_verdict)}
                              </strong>
                            </>
                          )}
                        </div>
                        {sEval.deep_trap && (
                          <div className="text-xs font-semibold text-rose-300">
                            ⚠️ {tr(lang, 'soccerDeepTrap')}
                          </div>
                        )}
                      </div>
                    ) : (
                      <>
                        <div>• Over 2.5: <strong>{v?.quant_ou || tr(lang, 'soccerPending')}</strong></div>
                        <div>• Asian Handicap: <strong>{v?.quant_ah || tr(lang, 'soccerPending')}</strong></div>
                        {v?.note_sbobet && <div className="text-amber-200">• {tr(lang, 'note')}: {v.note_sbobet}</div>}
                      </>
                    )}
                  </InfoBox>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <InfoBox title={tr(lang, 'usBox1')}>
                    {modelCard ? (
                      <>
                        <div>
                          • <strong>Kèo chấp:</strong>{' '}
                          {(() => {
                            const m = Number(modelCard.margin_home.toFixed(1));
                            const marginTxt =
                              Math.abs(m) < 0.05
                                ? 'Hai đội cân bằng điểm số'
                                : m > 0
                                ? `${modelCard.home_full} nhỉnh hơn ${m.toFixed(1)} điểm`
                                : `${modelCard.away_full} nhỉnh hơn ${Math.abs(m).toFixed(1)} điểm`;
                            return (
                              <>
                                <span>{marginTxt}</span>
                                {modelCard.spread_lean_team &&
                                  modelCard.spread_edge_pts !== null &&
                                  modelCard.spread_edge_pts !== undefined && (
                                    <strong className="text-emerald-300">
                                      {' '}
                                      · {modelCard.spread_lean_team} có lợi thế (+{modelCard.spread_edge_pts.toFixed(1)}đ)
                                    </strong>
                                  )}
                              </>
                            );
                          })()}
                        </div>
                        <div>
                          • <strong>Tài / Xỉu:</strong>{' '}
                          <span>{modelCard.model_total.toFixed(1)} điểm</span>
                          {modelCard.total_lean_side &&
                            modelCard.total_edge_pts !== null &&
                            modelCard.total_edge_pts !== undefined && (
                              <strong className="text-sky-300">
                                {' '}
                                · {modelCard.total_lean_side === 'OVER' ? 'Over' : 'Under'} có lợi thế (+
                                {modelCard.total_edge_pts.toFixed(1)}đ)
                              </strong>
                            )}
                        </div>
                      </>
                    ) : (
                      <>
                        <div>
                          • <strong>Kèo chấp:</strong>{' '}
                          {v?.model_spread !== null && v?.model_spread !== undefined && !Number.isNaN(Number(v.model_spread)) ? (
                            <strong>
                              {Number(v.model_spread) < 0
                                ? `${homeFull} nhỉnh hơn ${Math.abs(Number(v.model_spread)).toFixed(1)} điểm`
                                : Number(v.model_spread) > 0
                                ? `${awayFull} nhỉnh hơn ${Math.abs(Number(v.model_spread)).toFixed(1)} điểm`
                                : 'Hai đội cân bằng điểm số'}
                            </strong>
                          ) : (
                            <span className="text-slate-400">Chờ cập nhật mô hình</span>
                          )}
                        </div>
                        <div>
                          • <strong>Tài / Xỉu:</strong>{' '}
                          {v?.model_total ? (
                            <strong>{v.model_total} điểm</strong>
                          ) : (
                            <span className="text-slate-400">Chờ cập nhật mô hình</span>
                          )}
                        </div>
                      </>
                    )}
                  </InfoBox>

                  <InfoBox title={tr(lang, 'usBox2')}>
                    <div>
                      • {lang === 'vi' ? 'Kèo chấp' : 'Spread Splits'} ({homeFull}):{' '}
                      {formatPct(v?.spd_bets_home)} {tr(lang, 'tickets')} / {formatPct(v?.spd_money_home)}{' '}
                      {tr(lang, 'money')}
                    </div>
                    <div>
                      • {lang === 'vi' ? 'Tài / Xỉu' : 'Total Splits'} (Over):{' '}
                      {formatPct(v?.tot_bets_over)} {tr(lang, 'tickets')} / {formatPct(v?.tot_money_over)}{' '}
                      {tr(lang, 'money')}
                    </div>
                    {(() => {
                      const rawT = t as Record<string, unknown>;
                      const wTeam = typeof rawT.whale_team === 'string' ? rawT.whale_team.trim() : '';
                      const wUsd = typeof rawT.whale_usd === 'number' && Number.isFinite(rawT.whale_usd) ? rawT.whale_usd : 0;
                      const wOdds = typeof rawT.whale_odds === 'number' && Number.isFinite(rawT.whale_odds) ? rawT.whale_odds : null;
                      if (!wTeam || wUsd < 5000) return null;
                      const wFull = formatTeamFull(match.sport, wTeam);
                      return (
                        <div className="text-amber-300">
                          •{' '}
                          <span className="mr-1 rounded border border-amber-500/50 bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold uppercase text-amber-200">
                            {lang === 'vi' ? 'Lệnh lớn' : 'Large Order'}
                          </span>
                          <strong>
                            {wFull} {lang === 'vi' ? 'thắng' : 'ML'} · {formatUsd(wUsd)}
                            {wOdds && wOdds > 1 ? ` @${wOdds.toFixed(2)}` : ''}
                          </strong>
                        </div>
                      );
                    })()}
                    {isAdmin && (t.poly_side || t.poly_move || t.poly_odds_dec) && (
                      <div>
                        • {tr(lang, 'soccerPolyFlow')}: {t.poly_side || '—'}{' '}
                        {t.poly_move ? `(${t.poly_move})` : ''}{' '}
                        {t.poly_odds_dec ? `· Odds ${t.poly_odds_dec}` : ''}
                      </div>
                    )}
                    {match.book_map_needs && (
                      <div className="text-emerald-300">
                        • {tr(lang, 'vegasNeeds')}:{' '}
                        <strong>
                          {(() => {
                            const vn = translateDynamicText(
                              lang,
                              expandBettingText(
                                match.book_map_needs,
                                match.sport,
                                match.home_team,
                                match.away_team
                              )
                            );
                            return lang === 'vi'
                              ? vn.replace(/\bSpread\s*:/gi, 'Kèo chấp:').replace(/\bTotal\s*:/gi, 'Tài / Xỉu:')
                              : vn;
                          })()}
                        </strong>
                      </div>
                    )}
                  </InfoBox>
                </div>
              )}

              {(t.lineup_status || v?.inactives_t90 || v?.note_tay || v?.delta_note) && (
                <div className="rounded-xl border border-slate-800 bg-panelSoft/60 px-3.5 py-2.5 text-slate-300">
                  {t.lineup_status && <div>• {tr(lang, 'lineup')}: {translateDynamicText(lang, t.lineup_status)}</div>}
                  {v?.inactives_t90 && <div>• Inactives T-90: {v.inactives_t90}</div>}
                  {v?.note_tay && <div>• {tr(lang, 'note')}: {v.note_tay}</div>}
                  {v?.delta_note && <div>• {tr(lang, 'deltaNote')}: {v.delta_note}</div>}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </article>
  );
}

function InfoBox({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5 rounded-xl border border-slate-800 bg-panel/85 p-3.5 leading-relaxed text-slate-200">
      <div className="mb-1.5 text-xs font-bold text-silver">{title}</div>
      {children}
    </div>
  );
}
