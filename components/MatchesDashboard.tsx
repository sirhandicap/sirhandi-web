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
import { buildSoccerLeagueOptions, normalizeSoccerLeague } from '@/lib/soccerLeagues';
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

interface CleanSoccerSharkOrder {
  market: string;
  dir: string;
  label_vi: string;
  label_en: string;
  amount_usd: number;
  max_order_usd?: number;
  odds_dec?: number | null;
}

function normSimpleTeam(s: string): string {
  return String(s || '')
    .replace(/[đĐ]/g, 'd')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\b(fc|afc|cf|sc|ac|as|ss|us|rc|rcd|cd|ud|sd|ca|fk|sk|sv|club)\b/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseFallbackSoccerShark(
  rawDetail: string,
  amountUsd: number,
  homeFull: string,
  awayFull: string
): CleanSoccerSharkOrder[] {
  if (!rawDetail) return [];
  let polyPart = '';
  const idx = rawDetail.indexOf('Poly:');
  if (idx !== -1) {
    polyPart = rawDetail.slice(idx + 5).trim();
  } else if (/\[(1X2|O\/U|HDP|SPR|ML)\]/i.test(rawDetail)) {
    polyPart = rawDetail.trim();
  }
  if (!polyPart) return [];

  const parts = polyPart.split(/\s*\|\|\s*|\s*;\s*/).map((p) => p.trim()).filter(Boolean);
  const out: CleanSoccerSharkOrder[] = [];
  const nH = normSimpleTeam(homeFull);
  const nA = normSimpleTeam(awayFull);

  for (const rawSeg of parts) {
    const seg = rawSeg
      .replace(/^Poly:\s*/i, '')
      .replace(/\s*\[(Strong|Good|Watch|Weak|HEAVY FLOW|WHALE SPIKE)\]/gi, '')
      .trim();
    if (!seg) continue;

    const isNo = /\((NO)\)|\bLAY\b|\bNO\b$/i.test(seg);
    const mOu = seg.match(/\b(Over|Under)\s*(\d+(?:\.\d+)?)/i);
    if (mOu || /\[O\/U\]/i.test(seg)) {
      let dir = mOu && /^under$/i.test(mOu[1]) ? 'UNDER' : 'OVER';
      if (isNo) dir = dir === 'OVER' ? 'UNDER' : 'OVER';
      const line = mOu ? mOu[2] : '2.5';
      const lbl = `${dir === 'OVER' ? 'Over' : 'Under'} ${line}`;
      out.push({ market: 'OU', dir, label_vi: lbl, label_en: lbl, amount_usd: amountUsd });
      continue;
    }

    if (/\bBTTS\b|both teams to score/i.test(seg)) {
      const dir = isNo ? 'BTTS_NO' : 'BTTS_YES';
      out.push({
        market: 'BTTS',
        dir,
        label_vi: isNo ? 'Không cùng ghi bàn' : 'Cả hai đội ghi bàn',
        label_en: isNo ? 'BTTS No' : 'BTTS Yes',
        amount_usd: amountUsd,
      });
      continue;
    }

    const mHdp = seg.match(/([+-]\s*\d+(?:\.\d+)?)/);
    if (/\[(HDP|SPR)\]/i.test(seg) && mHdp) {
      const line = mHdp[1].replace(/\s+/g, '');
      const tClean = seg
        .replace(/^\[(1X2|HDP|SPR|ML)\]\s*/i, '')
        .replace(/\((YES|NO)\)/gi, '')
        .replace(/\bLAY\b/gi, '')
        .replace(/([+-]\s*\d+(?:\.\d+)?)/g, '')
        .trim();
      const nT = normSimpleTeam(tClean);
      let dir = 'HDP_OTHER';
      let disp = tClean || homeFull;
      if (nT && nH && (nT === nH || nH.includes(nT) || nT.includes(nH))) {
        dir = isNo ? 'HDP_AWAY' : 'HDP_HOME';
        disp = homeFull;
      } else if (nT && nA && (nT === nA || nA.includes(nT) || nT.includes(nA))) {
        dir = isNo ? 'HDP_HOME' : 'HDP_AWAY';
        disp = awayFull;
      }
      const lbl = `${isNo ? 'Chống ' : ''}${disp} ${line}`;
      out.push({ market: 'HDP', dir, label_vi: lbl, label_en: lbl, amount_usd: amountUsd });
      continue;
    }

    const cleanTeam = seg
      .replace(/^\[(1X2|ML|WIN)\]\s*/i, '')
      .replace(/\((YES|NO)\)/gi, '')
      .replace(/\b(LAY|YES|NO)\b/gi, '')
      .replace(/\s+/g, ' ')
      .trim();

    if (/\b(draw|tie|hòa)\b/i.test(cleanTeam)) {
      out.push({
        market: '1X2',
        dir: isNo ? 'DRAW_NO' : 'DRAW_YES',
        label_vi: isNo ? 'Không hòa' : 'Hòa',
        label_en: isNo ? 'No Draw' : 'Draw',
        amount_usd: amountUsd,
      });
      continue;
    }

    const nC = normSimpleTeam(cleanTeam);
    if (nC && nH && (nC === nH || nH.includes(nC) || nC.includes(nH))) {
      out.push({
        market: '1X2',
        dir: isNo ? 'HOME_NO' : 'HOME_YES',
        label_vi: isNo ? `Chủ nhà (${homeFull}) không thắng` : `Chủ nhà (${homeFull}) thắng`,
        label_en: isNo ? `Home (${homeFull}) No` : `Home (${homeFull}) Win`,
        amount_usd: amountUsd,
      });
    } else if (nC && nA && (nC === nA || nA.includes(nC) || nC.includes(nA))) {
      out.push({
        market: '1X2',
        dir: isNo ? 'AWAY_NO' : 'AWAY_YES',
        label_vi: isNo ? `Đội khách (${awayFull}) không thắng` : `Đội khách (${awayFull}) thắng`,
        label_en: isNo ? `Away (${awayFull}) No` : `Away (${awayFull}) Win`,
        amount_usd: amountUsd,
      });
    } else if (cleanTeam) {
      const lbl = isNo ? `${cleanTeam} không thắng` : `${cleanTeam} thắng`;
      out.push({ market: 'OTHER', dir: 'OTHER', label_vi: lbl, label_en: lbl, amount_usd: amountUsd });
    }
  }
  return out;
}

function detectSoccerSharkConflict(orders: CleanSoccerSharkOrder[]): boolean {
  if (orders.length < 2) return false;
  const dirs = new Set(orders.map((o) => o.dir));
  return (
    (dirs.has('HOME_YES') && dirs.has('HOME_NO')) ||
    (dirs.has('AWAY_YES') && dirs.has('AWAY_NO')) ||
    (dirs.has('DRAW_YES') && dirs.has('DRAW_NO')) ||
    (dirs.has('HOME_YES') && dirs.has('AWAY_YES')) ||
    (dirs.has('OVER') && dirs.has('UNDER')) ||
    (dirs.has('BTTS_YES') && dirs.has('BTTS_NO')) ||
    (dirs.has('HDP_HOME') && dirs.has('HDP_AWAY'))
  );
}

function extractCleanSoccerVipData(
  match: MatchRow,
  homeFull: string,
  awayFull: string
): {
  o25Suggestion: boolean;
  sharks: CleanSoccerSharkOrder[];
  hasConflict: boolean;
} {
  const t = (match.teaser_data || {}) as Record<string, unknown>;
  const v = match.vip_data;
  const vRec = (v || {}) as Record<string, unknown>;
  const sEval = v?.soccer_eval || null;

  // 1) Over 2.5 FT suggestion: ưu tiên cờ đã tính sạch từ Server (`vip_data.o25_suggestion`)
  let o25Suggestion = false;
  if (typeof vRec.o25_suggestion === 'boolean') {
    o25Suggestion = vRec.o25_suggestion;
  } else {
    const explicitFail =
      sEval &&
      typeof sEval.o25_verdict === 'string' &&
      /FAIL|BỎ|KHÔNG ĐẠT|NO/i.test(sEval.o25_verdict) &&
      !/PASS/i.test(sEval.o25_verdict);
    const passByEval = Boolean(
      sEval && typeof sEval.o25_verdict === 'string' && /PASS/i.test(sEval.o25_verdict)
    );
    const passByQuant = Boolean(v?.quant_ou && /PASS/i.test(String(v.quant_ou)));
    const rawLabels = `${v?.labels_1x || ''} ${v?.labels_pin || ''} ${v?.detail || ''}`;
    const passByFormula = /Iddaa1|Tài|BTTS|Tight|Draw thấp nhất|Draw\s*-\s*(Away|Home)|O1\.5|O2\.5|Over\s*2\.5/i.test(rawLabels);
    o25Suggestion = !explicitFail && (passByEval || passByQuant || passByFormula);
  }

  // 2) Shark orders (brand-hidden): ưu tiên mảng sạch từ Server (`vip_data.soccer_sharks` hoặc `teaser_data.soccer_sharks`)
  const rawSharkArr = Array.isArray(vRec.soccer_sharks)
    ? (vRec.soccer_sharks as Array<Record<string, unknown>>)
    : Array.isArray(t.soccer_sharks)
    ? (t.soccer_sharks as Array<Record<string, unknown>>)
    : [];

  let sharks: CleanSoccerSharkOrder[] = rawSharkArr
    .filter((x) => x && typeof x.label_vi === 'string' && Number(x.amount_usd || 0) > 0)
    .map((x) => ({
      market: String(x.market || 'OTHER'),
      dir: String(x.dir || 'OTHER'),
      label_vi: String(x.label_vi),
      label_en: String(x.label_en || x.label_vi),
      amount_usd: Number(x.amount_usd || 0),
      max_order_usd: Number(x.max_order_usd || 0) || undefined,
      odds_dec: typeof x.odds_dec === 'number' && Number.isFinite(x.odds_dec) ? x.odds_dec : null,
    }));

  if (sharks.length === 0) {
    const volAmt = Number(t.poly_vol60 || t.poly_max_order || 0);
    if (volAmt > 0 && v?.detail) {
      sharks = parseFallbackSoccerShark(String(v.detail), volAmt, homeFull, awayFull);
    }
  }

  const hasConflict =
    Boolean(vRec.soccer_shark_conflict) ||
    Boolean(t.soccer_shark_conflict) ||
    detectSoccerSharkConflict(sharks);

  return { o25Suggestion, sharks, hasConflict };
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
  const [soccerLeague, setSoccerLeague] = useState<string>('ALL');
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

  const soccerLeagueOptions = useMemo(
    () => buildSoccerLeagueOptions(matches.filter((m) => m.sport === 'SOCCER').map((m) => m.league)),
    [matches]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = matches.filter((m) => {
      if (sport !== 'ALL' && m.sport !== sport) return false;
      if (
        m.sport === 'SOCCER' &&
        soccerLeague !== 'ALL' &&
        normalizeSoccerLeague(m.league) !== soccerLeague
      ) {
        return false;
      }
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
  }, [matches, sport, soccerLeague, onlySharp, onlyPublic, dateFilter, query, sortBy, todayVN, tomorrowVN, nowMs, paywallEnabled, currentUser]);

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
    {/* Public Performance History Banner */}
      <a
        href="/history"
        className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-emerald-500/40 bg-gradient-to-r from-emerald-950/60 via-panel/90 to-gold/10 px-4 py-3 text-xs sm:text-sm transition hover:border-emerald-400/70"
      >
        <div className="flex items-center gap-2.5">
          <TrendingUp className="h-4 w-4 shrink-0 text-emerald-400" />
          <span className="font-bold text-emerald-200">
            {lang === 'en'
              ? 'Public Performance Log (since Dec 22)'
              : lang === 'zh'
              ? '公开战绩与盈亏日历（12月22日起）'
              : 'Nhật ký Hiệu suất Công khai (cập nhật từ 22/12)'}
          </span>
        </div>
        <span className="inline-flex items-center gap-1 font-bold text-goldSoft">
          {lang === 'en' ? 'View Calendar & Picks' : lang === 'zh' ? '查看日历与记录' : 'Xem lịch xanh/đỏ & chi tiết'}
          <ArrowRight className="h-3.5 w-3.5" />
        </span>
      </a>
    {/* VIP Admin Contact Notice (shown to guests & Free users when VIP paywall is active) */}
      {paywallEnabled && !currentUser?.isAdmin && !currentUser?.isVip && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-gold/40 bg-gradient-to-r from-gold/10 via-panel/90 to-sky-950/35 px-4 py-3 text-xs sm:text-sm">
          <div className="flex items-start sm:items-center gap-2.5 text-slate-200">
            <Lock className="h-4 w-4 shrink-0 text-goldSoft mt-0.5 sm:mt-0" />
            <span>
              {lang === 'en'
                ? 'Locked VIP reports require an active VIP account. Message Admin directly on Telegram to unlock.'
                : lang === 'zh'
                ? '带有 VIP 锁标的数据报告需开通 VIP 权限，请通过 Telegram 直接联系管理员。'
                : 'Các mục có khóa VIP yêu cầu tài khoản đã kích hoạt. Cần mở khóa VIP hoặc hỗ trợ, vui lòng liên hệ trực tiếp quản trị viên qua Telegram.'}
            </span>
          </div>
          <a
            href="https://t.me/sir_nba?direct"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-sky-400/50 bg-sky-500/20 px-3.5 py-2 text-xs font-bold text-sky-200 transition hover:bg-sky-500/30 hover:text-white"
          >
            <svg viewBox="0 0 24 24" fill="currentColor" className="h-3.5 w-3.5" aria-hidden="true">
              <path d="M21.944 2.112a1.25 1.25 0 0 0-1.318-.18L2.27 9.618a1.25 1.25 0 0 0 .06 2.33l4.64 1.547 1.79 5.51a1.25 1.25 0 0 0 2.044.52l2.63-2.5 4.49 3.31a1.25 1.25 0 0 0 1.97-.74l3.01-16.17a1.25 1.25 0 0 0-.96-1.313ZM8.95 13.09l9.28-6.41-7.43 7.77-.31 3.04-1.54-4.4Z" />
            </svg>
            {lang === 'en' ? 'Telegram Admin' : lang === 'zh' ? '联系管理员' : 'Liên hệ Admin · Telegram'}
          </a>
        </div>
      )}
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
                  onClick={() => {
                    setSport(key);
                    if (key !== 'SOCCER' && key !== 'ALL') setSoccerLeague('ALL');
                  }}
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

            {(sport === 'SOCCER' || sport === 'ALL') && soccerLeagueOptions.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mr-1">
                  ⚽ Giải đấu:
                </span>
                <button
                  type="button"
                  onClick={() => setSoccerLeague('ALL')}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                    soccerLeague === 'ALL'
                      ? 'border-emerald-400/70 bg-emerald-500/20 text-emerald-200'
                      : 'border-slate-700 bg-obsidian/70 text-slate-300 hover:border-slate-500'
                  }`}
                >
                  Tất cả giải ({counts.SOCCER})
                </button>
                {soccerLeagueOptions.map((lg) => (
                  <button
                    key={lg.key}
                    type="button"
                    onClick={() => {
                      setSport('SOCCER');
                      setSoccerLeague(lg.key);
                    }}
                    className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                      soccerLeague === lg.key
                        ? 'border-emerald-400/70 bg-emerald-500/20 text-emerald-200'
                        : 'border-slate-700 bg-obsidian/70 text-slate-300 hover:border-slate-500'
                    }`}
                  >
                    {lg.label} ({lg.count})
                  </button>
                ))}
              </div>
            )}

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
  const soccerVip = isSoccer ? extractCleanSoccerVipData(match, homeFull, awayFull) : null;
  const rawT = t as Record<string, unknown>;
  const usWhaleTeam = !isSoccer && typeof rawT.whale_team === 'string' ? rawT.whale_team.trim() : '';
  const usWhaleUsd = !isSoccer && typeof rawT.whale_usd === 'number' && Number.isFinite(rawT.whale_usd) ? rawT.whale_usd : 0;
  const usWhaleOdds = !isSoccer && typeof rawT.whale_odds === 'number' && Number.isFinite(rawT.whale_odds) ? rawT.whale_odds : null;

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

        {/* Teaser metrics chips (VIP sees clean conclusions only; Admin keeps full technical chips) */}
        <div className="mt-3 flex flex-wrap gap-2 text-xs sm:text-sm">
          {isAdmin && t.agreement && (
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
          {isAdmin && t.splits_flag && (
            <span className="rounded-lg border border-amber-500/35 bg-amber-500/10 px-2.5 py-1 text-amber-200">
              {(() => {
                const sf = translateDynamicText(lang, expandBettingText(t.splits_flag, match.sport, match.home_team, match.away_team));
                return lang === 'vi'
                  ? sf.replace(/\bSpread\s*:/gi, 'Kèo chấp:').replace(/\bTotal\s*:/gi, 'Tài / Xỉu:')
                  : sf;
              })()}
            </span>
          )}
          {!isSoccer && usWhaleTeam && usWhaleUsd >= 5000 && (
            <span className="rounded-lg border border-amber-500/45 bg-amber-500/15 px-2.5 py-1 font-semibold text-amber-200">
              {lang === 'vi' ? 'Lệnh lớn' : 'Large Order'}: {formatTeamFull(match.sport, usWhaleTeam)}{' '}
              {lang === 'vi' ? 'thắng' : 'ML'} · {formatUsd(usWhaleUsd)}
              {usWhaleOdds && usWhaleOdds > 1 ? ` @${usWhaleOdds.toFixed(2)}` : ''}
            </span>
          )}
          {isAdmin && isSoccer && refOdds && (
            <span className="rounded-lg bg-slate-800/90 px-2.5 py-1 text-goldSoft">
              1X2: {formatDecimal(refOdds.h)} – {formatDecimal(refOdds.d)} – {formatDecimal(refOdds.a)}
            </span>
          )}
          {isAdmin && isSoccer && sEval && (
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
          {!isAdmin && isSoccer && !isLocked && soccerVip?.o25Suggestion && (
            <span className="rounded-lg border border-emerald-500/45 bg-emerald-500/15 px-2.5 py-1 font-semibold text-emerald-200">
              {lang === 'vi' ? 'Gợi ý: Over 2.5 FT' : lang === 'zh' ? '建议: 大 2.5 球 (FT)' : 'Suggestion: Over 2.5 FT'}
            </span>
          )}
          {!isAdmin && isSoccer && !isLocked && soccerVip && soccerVip.sharks.length > 0 && (
            soccerVip.hasConflict ? (
              <span className="rounded-lg border border-rose-500/45 bg-rose-500/15 px-2.5 py-1 font-semibold text-rose-200">
                {lang === 'vi' ? 'Cá mập mâu thuẫn' : lang === 'zh' ? '大资金方向分歧' : 'Conflicting Shark Flow'}
              </span>
            ) : (
              <span className="rounded-lg border border-amber-500/45 bg-amber-500/15 px-2.5 py-1 font-semibold text-amber-200">
                {lang === 'vi' ? 'Cá mập chọn' : lang === 'zh' ? '大资金选择' : 'Shark Pick'}:{' '}
                {lang === 'vi' ? soccerVip.sharks[0].label_vi : soccerVip.sharks[0].label_en} ·{' '}
                {formatUsd(soccerVip.sharks[0].amount_usd)}
              </span>
            )
          )}
          {isAdmin && t.poly_vol60 ? (
            <span className="rounded-lg border border-sky-500/35 bg-sky-500/10 px-2.5 py-1 text-sky-200">
              Poly {formatUsd(t.poly_vol60)} ({t.poly_wallets ?? 0} {tr(lang, 'wallets')})
            </span>
          ) : null}
          {isAdmin && t.top2_summary && (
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
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
                {!isLoggedIn && (
                  <button
                    type="button"
                    onClick={onOpenAuth}
                    className="inline-flex items-center gap-2 rounded-xl bg-gold px-4 py-2 text-sm font-bold text-slate-950 transition hover:bg-goldSoft"
                  >
                    <LogIn className="h-4 w-4" />
                    {tr(lang, 'authLoginBtn')}
                  </button>
                )}
                <a
                  href="https://t.me/sir_nba?direct"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 rounded-xl border border-sky-400/50 bg-sky-500/15 px-4 py-2 text-sm font-bold text-sky-200 transition hover:bg-sky-500/25 hover:text-white"
                >
                  <svg viewBox="0 0 24 24" fill="currentColor" className="h-4 w-4" aria-hidden="true">
                    <path d="M21.944 2.112a1.25 1.25 0 0 0-1.318-.18L2.27 9.618a1.25 1.25 0 0 0 .06 2.33l4.64 1.547 1.79 5.51a1.25 1.25 0 0 0 2.044.52l2.63-2.5 4.49 3.31a1.25 1.25 0 0 0 1.97-.74l3.01-16.17a1.25 1.25 0 0 0-.96-1.313ZM8.95 13.09l9.28-6.41-7.43 7.77-.31 3.04-1.54-4.4Z" />
                  </svg>
                  {lang === 'en' ? 'Contact Admin (Telegram)' : lang === 'zh' ? 'Telegram 联系管理员' : 'Liên hệ Admin qua Telegram'}
                </a>
              </div>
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
                !isAdmin ? (
                  <div className="rounded-xl border border-slate-800 bg-panel/85 p-4 space-y-2.5 leading-relaxed text-slate-200">
                    {soccerVip?.o25Suggestion && (
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-slate-400">
                          • {lang === 'vi' ? 'Gợi ý' : lang === 'zh' ? '建议' : 'Suggestion'}:
                        </span>
                        <span className="rounded-md border border-emerald-500/50 bg-emerald-500/15 px-2.5 py-0.5 font-bold text-emerald-300">
                          Over 2.5 FT
                        </span>
                      </div>
                    )}

                    {soccerVip && soccerVip.sharks.length > 0 && (
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-slate-400">
                            • {lang === 'vi' ? 'Cá mập chọn' : lang === 'zh' ? '大资金动向' : 'Shark Money'}:
                          </span>
                          {soccerVip.hasConflict ? (
                            <span className="rounded-md border border-rose-500/50 bg-rose-500/15 px-2 py-0.5 text-xs font-bold text-rose-200">
                              {lang === 'vi'
                                ? 'Cá mập mâu thuẫn (xuất hiện lệnh ngược chiều)'
                                : lang === 'zh'
                                ? '大资金方向分歧'
                                : 'Conflicting Shark Orders'}
                            </span>
                          ) : (
                            <strong className="text-amber-300">
                              {lang === 'vi' ? soccerVip.sharks[0].label_vi : soccerVip.sharks[0].label_en} ·{' '}
                              {formatUsd(soccerVip.sharks[0].amount_usd)}
                              {soccerVip.sharks[0].odds_dec && soccerVip.sharks[0].odds_dec > 1
                                ? ` @${soccerVip.sharks[0].odds_dec.toFixed(2)}`
                                : ''}
                            </strong>
                          )}
                        </div>
                        {(soccerVip.hasConflict || soccerVip.sharks.length > 1) && (
                          <div className="ml-4 space-y-1 text-xs sm:text-sm">
                            {soccerVip.sharks.map((ord, idx) => (
                              <div key={idx} className="text-amber-200">
                                – <strong>{lang === 'vi' ? ord.label_vi : ord.label_en}</strong> ·{' '}
                                <span className="font-mono font-bold text-white">{formatUsd(ord.amount_usd)}</span>
                                {ord.odds_dec && ord.odds_dec > 1 ? (
                                  <span className="text-slate-400"> @{ord.odds_dec.toFixed(2)}</span>
                                ) : null}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {!soccerVip?.o25Suggestion && (!soccerVip || soccerVip.sharks.length === 0) && (
                      <div className="text-slate-400">
                        {lang === 'vi'
                          ? 'Chưa có gợi ý nổi bật cho trận này.'
                          : lang === 'zh'
                          ? '本场暂无突出建议。'
                          : 'No standout pick for this match yet.'}
                      </div>
                    )}
                  </div>
                ) : (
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
                )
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
                    {(isAdmin || (v?.spd_bets_home || v?.spd_money_home)) && (
                      <div>
                        • {lang === 'vi' ? 'Kèo chấp' : 'Spread Splits'} ({homeFull}):{' '}
                        {formatPct(v?.spd_bets_home)} {tr(lang, 'tickets')} / {formatPct(v?.spd_money_home)}{' '}
                        {tr(lang, 'money')}
                      </div>
                    )}
                    {(isAdmin || (v?.tot_bets_over || v?.tot_money_over)) && (
                      <div>
                        • {lang === 'vi' ? 'Tài / Xỉu' : 'Total Splits'} (Over):{' '}
                        {formatPct(v?.tot_bets_over)} {tr(lang, 'tickets')} / {formatPct(v?.tot_money_over)}{' '}
                        {tr(lang, 'money')}
                      </div>
                    )}
                    {usWhaleTeam && usWhaleUsd >= 5000 && (
                      <div className="text-amber-300">
                        •{' '}
                        <span className="mr-1 rounded border border-amber-500/50 bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold uppercase text-amber-200">
                          {lang === 'vi' ? 'Lệnh lớn' : 'Large Order'}
                        </span>
                        <strong>
                          {formatTeamFull(match.sport, usWhaleTeam)} {lang === 'vi' ? 'thắng' : 'ML'} ·{' '}
                          {formatUsd(usWhaleUsd)}
                          {usWhaleOdds && usWhaleOdds > 1 ? ` @${usWhaleOdds.toFixed(2)}` : ''}
                        </strong>
                      </div>
                    )}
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

              {(() => {
                const showLineup =
                  Boolean(t.lineup_status) &&
                  (isAdmin || !/^(chờ|chờ t-90)$/i.test(String(t.lineup_status).trim()));
                const showInactives =
                  Boolean(v?.inactives_t90) &&
                  (isAdmin || !/^(chờ|chờ t-90)$/i.test(String(v?.inactives_t90).trim()));
                const showNoteTay = isAdmin && Boolean(v?.note_tay);
                const showDelta = isAdmin && Boolean(v?.delta_note);
                if (!showLineup && !showInactives && !showNoteTay && !showDelta) return null;
                return (
                  <div className="rounded-xl border border-slate-800 bg-panelSoft/60 px-3.5 py-2.5 text-slate-300">
                    {showLineup && <div>• {tr(lang, 'lineup')}: {translateDynamicText(lang, t.lineup_status!)}</div>}
                    {showInactives && <div>• Inactives T-90: {v?.inactives_t90}</div>}
                    {showNoteTay && <div>• {tr(lang, 'note')}: {v?.note_tay}</div>}
                    {showDelta && <div>• {tr(lang, 'deltaNote')}: {v?.delta_note}</div>}
                  </div>
                );
              })()}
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
