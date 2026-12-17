'use client';

import { useMemo, useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Clock,
  LayoutGrid,
  ListFilter,
  Lock,
  RefreshCw,
  Search,
  ShieldCheck,
  TrendingUp,
  Unlock,
} from 'lucide-react';
import type { BookMapRow, MatchRow, Sport } from '@/lib/supabase';
import {
  addDaysVN,
  formatDecimal,
  formatKickoffVN,
  formatPct,
  formatSigned,
  formatUpdatedVN,
  formatUsd,
  getDateKeyVN,
  tierMeta,
  tierRank,
} from '@/lib/format';
import { BrandLogo } from './BrandLogo';
import { BookMapView } from './BookMapView';

interface Props {
  matches: MatchRow[];
  bookMaps: BookMapRow[];
  lastUpdatedIso: string | null;
  serverNowIso: string;
  paywallEnabled: boolean;
  connected: boolean;
  errorMessage?: string | null;
}

type MainTab = 'TIPS' | 'BOOKMAP';
type SportFilter = 'ALL' | Sport;
type DateFilter = 'UPCOMING' | 'TODAY' | 'TOMORROW' | 'ALL';
type SortBy = 'KICKOFF' | 'SIGNAL';

const SPORT_LABELS: Record<Sport, { icon: string; name: string }> = {
  SOCCER: { icon: '⚽', name: 'Bóng đá' },
  NBA: { icon: '🏀', name: 'NBA' },
  NFL: { icon: '🏈', name: 'NFL' },
};

export function MatchesDashboard({
  matches,
  bookMaps,
  lastUpdatedIso,
  serverNowIso,
  paywallEnabled,
  connected,
  errorMessage,
}: Props) {
  const [activeTab, setActiveTab] = useState<MainTab>('TIPS');
  const [selectedBookMapKey, setSelectedBookMapKey] = useState<string | null>(null);

  const [sport, setSport] = useState<SportFilter>('ALL');
  const [dateFilter, setDateFilter] = useState<DateFilter>('UPCOMING');
  const [sortBy, setSortBy] = useState<SortBy>('KICKOFF');
  const [onlySharp, setOnlySharp] = useState(false);
  const [query, setQuery] = useState('');
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  const todayVN = useMemo(() => getDateKeyVN(serverNowIso), [serverNowIso]);
  const tomorrowVN = useMemo(() => addDaysVN(serverNowIso, 1), [serverNowIso]);
  const nowMs = useMemo(() => Date.parse(serverNowIso), [serverNowIso]);

  const bookMapKeySet = useMemo(
    () => new Set(bookMaps.map((b) => b.match_key)),
    [bookMaps]
  );

  const counts = useMemo(() => {
    const c = { ALL: matches.length, SOCCER: 0, NBA: 0, NFL: 0, SHARP: 0 };
    for (const m of matches) {
      c[m.sport] = (c[m.sport] || 0) + 1;
      if (m.signal_tier === 'SHARP') c.SHARP++;
    }
    return c;
  }, [matches]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = matches.filter((m) => {
      if (sport !== 'ALL' && m.sport !== sport) return false;
      if (onlySharp && m.signal_tier !== 'SHARP' && m.signal_tier !== 'GOOD') return false;

      if (dateFilter !== 'ALL') {
        const koMs = m.kickoff_at ? Date.parse(m.kickoff_at) : NaN;
        const dKey = getDateKeyVN(m.kickoff_at);
        if (dateFilter === 'TODAY' && dKey !== todayVN) return false;
        if (dateFilter === 'TOMORROW' && dKey !== tomorrowVN) return false;
        if (dateFilter === 'UPCOMING' && !Number.isNaN(koMs) && koMs < nowMs - 3 * 3600000) {
          return false;
        }
      }

      if (q) {
        const hay = `${m.home_team} ${m.away_team} ${m.league || ''} ${m.teaser_data?.agreement || ''}`.toLowerCase();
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
    return list;
  }, [matches, sport, onlySharp, dateFilter, query, sortBy, todayVN, tomorrowVN, nowMs]);

  const toggleCard = (key: string) => {
    setExpanded((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const openBookMapForMatch = (matchKey: string) => {
    setSelectedBookMapKey(matchKey);
    setActiveTab('BOOKMAP');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="mx-auto max-w-6xl px-3.5 pb-16 pt-4 sm:px-6">
      {/* Header */}
      <header className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800/90 bg-panel/95 px-4 py-4 backdrop-blur">
        <div className="flex items-center gap-3.5">
          <BrandLogo size={50} />
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className="bg-gradient-to-r from-goldSoft via-gold to-silver bg-clip-text text-xl font-extrabold tracking-tight text-transparent sm:text-2xl">
                SIR HANDICAP
              </h1>
              <span className="rounded-md border border-gold/40 bg-gold/15 px-2 py-0.5 text-xs font-semibold uppercase tracking-wider text-goldSoft">
                Book Map
              </span>
            </div>
            <p className="mt-0.5 text-sm text-silver/85">
              Quant Signals &amp; Market Intelligence
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 text-xs sm:text-sm">
          <span
            className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 font-medium ${
              connected
                ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
                : 'border-rose-500/35 bg-rose-500/10 text-rose-300'
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                connected ? 'bg-emerald-400 animate-pulse' : 'bg-rose-400'
              }`}
            />
            {connected ? 'Live Sync' : 'Lỗi DB'}
          </span>
          <a
            href="/api/health"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 rounded-full border border-slate-700 bg-panelSoft px-3 py-1.5 font-medium text-silver hover:border-gold/40 hover:text-goldSoft"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Health
          </a>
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
          Tín hiệu (Tips · {counts.ALL})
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
          Book Map ({bookMaps.length})
        </button>
      </nav>

      {/* Error Banner */}
      {errorMessage && (
        <div className="mb-4 rounded-xl border border-rose-500/40 bg-rose-950/40 p-4 text-sm text-rose-200">
          <strong>Lưu ý cấu hình:</strong> {errorMessage}
        </div>
      )}

      {/* KPI Strip */}
      <section className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <KpiCard label="Tổng trận đã nạp" value={String(counts.ALL)} sub={`Cập nhật: ${formatUpdatedVN(lastUpdatedIso)}`} />
        <KpiCard label="Bóng đá" value={String(counts.SOCCER)} sub="1X2 / O2.5 / Quant" />
        <KpiCard label="NBA · NFL" value={`${counts.NBA} · ${counts.NFL}`} sub="Sim + Splits + Poly" />
        <KpiCard
          label="Book Map sẵn sàng"
          value={String(bookMaps.length)}
          accent="gold"
          sub={`Sharp: ${counts.SHARP} trận`}
        />
      </section>

      {activeTab === 'BOOKMAP' ? (
        <BookMapView
          matches={matches}
          bookMaps={bookMaps}
          selectedKey={selectedBookMapKey}
          onSelectKey={setSelectedBookMapKey}
          paywallEnabled={paywallEnabled}
        />
      ) : (
        <>
          {/* Filter Bar */}
          <section className="mb-4 space-y-3 rounded-2xl border border-slate-800/80 bg-panel/80 p-3.5">
            <div className="flex flex-wrap items-center gap-2">
              {([
                ['ALL', `Tất cả (${counts.ALL})`],
                ['SOCCER', `⚽ Bóng đá (${counts.SOCCER})`],
                ['NBA', `🏀 NBA (${counts.NBA})`],
                ['NFL', `🏈 NFL (${counts.NFL})`],
              ] as [SportFilter, string][]).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setSport(key)}
                  className={`rounded-xl border px-3.5 py-2 text-sm font-semibold transition ${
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
              <div className="flex flex-wrap items-center gap-2">
                {([
                  ['UPCOMING', 'Sắp đá'],
                  ['TODAY', 'Hôm nay'],
                  ['TOMORROW', 'Ngày mai'],
                  ['ALL', 'Tất cả ngày'],
                ] as [DateFilter, string][]).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setDateFilter(key)}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition sm:text-sm ${
                      dateFilter === key
                        ? 'bg-slate-100 text-slate-900'
                        : 'bg-slate-800/80 text-slate-300 hover:bg-slate-700'
                    }`}
                  >
                    {label}
                  </button>
                ))}

                <button
                  type="button"
                  onClick={() => setOnlySharp((v) => !v)}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition sm:text-sm ${
                    onlySharp
                      ? 'border-emerald-400/60 bg-emerald-500/20 text-emerald-200'
                      : 'border-slate-700 bg-slate-800/60 text-slate-300 hover:border-emerald-500/40'
                  }`}
                >
                  <TrendingUp className="h-4 w-4" />
                  Tín hiệu mạnh
                </button>

                <button
                  type="button"
                  onClick={() => setSortBy((s) => (s === 'KICKOFF' ? 'SIGNAL' : 'KICKOFF'))}
                  className="rounded-lg border border-slate-700 bg-panelSoft px-3 py-1.5 text-xs font-semibold text-silver hover:border-gold/50 sm:text-sm"
                >
                  Xếp: {sortBy === 'KICKOFF' ? 'Giờ đá' : 'Độ mạnh tín hiệu'}
                </button>
              </div>

              <div className="relative w-full sm:w-64">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Tìm đội hoặc giải..."
                  className="w-full rounded-xl border border-slate-700/80 bg-obsidian/90 py-2 pl-9 pr-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-gold/50 focus:outline-none"
                />
              </div>
            </div>
          </section>

          {/* Status row */}
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400 sm:text-sm">
            <span>
              Hiển thị <strong className="text-slate-100">{filtered.length}</strong> trận
            </span>
            <span className="inline-flex items-center gap-1.5">
              {paywallEnabled ? (
                <>
                  <Lock className="h-3.5 w-3.5 text-gold" /> Đang bật chế độ khóa VIP (Server-side)
                </>
              ) : (
                <>
                  <Unlock className="h-3.5 w-3.5 text-emerald-400" /> Chế độ kiểm tra Phase 2 (mở hết để đối chiếu)
                </>
              )}
            </span>
          </div>

          {/* Match List */}
          {filtered.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-700 bg-panel/60 px-6 py-12 text-center">
              <p className="mb-2 text-base font-semibold text-silver">
                {matches.length === 0
                  ? 'Chưa có trận đấu nào được đồng bộ lên web'
                  : 'Không có trận nào khớp bộ lọc hiện tại'}
              </p>
              <p className="mx-auto max-w-md text-sm leading-relaxed text-slate-400">
                Thử bấm &quot;Tất cả ngày&quot; hoặc tắt bộ lọc &quot;Tín hiệu mạnh&quot; để xem toàn bộ danh sách trận đang lưu trong Supabase.
              </p>
            </div>
          ) : (
            <div className="space-y-3.5">
              {filtered.map((m) => (
                <MatchCard
                  key={m.match_key}
                  match={m}
                  isOpen={Boolean(expanded[m.match_key])}
                  onToggle={() => toggleCard(m.match_key)}
                  hasBookMap={bookMapKeySet.has(m.match_key)}
                  onOpenBookMap={() => openBookMapForMatch(m.match_key)}
                  paywallEnabled={paywallEnabled}
                />
              ))}
            </div>
          )}
        </>
      )}

      {/* Footer */}
      <footer className="mt-12 border-t border-slate-800/80 pt-5 text-center text-xs text-slate-500 sm:text-sm">
        Sir Handicap — Quant Sports Analytics &amp; Market Book Map
      </footer>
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
    <div className="rounded-xl border border-slate-800/90 bg-panel/85 px-4 py-3">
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
  isOpen,
  onToggle,
  hasBookMap,
  onOpenBookMap,
  paywallEnabled,
}: {
  match: MatchRow;
  isOpen: boolean;
  onToggle: () => void;
  hasBookMap: boolean;
  onOpenBookMap: () => void;
  paywallEnabled: boolean;
}) {
  const sp = SPORT_LABELS[match.sport];
  const tier = tierMeta(match.signal_tier);
  const t = match.teaser_data || {};
  const v = match.vip_data;
  const r = match.result_data || {};
  const isLocked = paywallEnabled && !v;

  const isSoccer = match.sport === 'SOCCER';
  const matchupTitle = isSoccer
    ? `${match.home_team} vs ${match.away_team}`
    : `${match.away_team} @ ${match.home_team}`;

  return (
    <article className="overflow-hidden rounded-2xl border border-slate-800/90 bg-panel/95 transition hover:border-slate-700">
      <button
        type="button"
        onClick={onToggle}
        className="w-full px-4 py-4 text-left sm:px-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400 sm:text-sm">
            <span className="inline-flex items-center gap-1 rounded-md bg-slate-800 px-2.5 py-0.5 font-semibold text-silver">
              {sp.icon} {sp.name}
            </span>
            {match.league && (
              <span className="max-w-[230px] truncate font-medium text-slate-300">
                {match.league}
              </span>
            )}
            <span className="inline-flex items-center gap-1">
              <Clock className="h-3.5 w-3.5 text-slate-500" />
              {formatKickoffVN(match.kickoff_at)} +07
            </span>
          </div>

          <span className={`rounded-full border px-2.5 py-0.5 text-xs font-bold ${tier.cls}`}>
            {tier.label}
          </span>
        </div>

        <div className="mt-2.5 flex items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-white sm:text-xl">
              {matchupTitle}
            </h2>
            {r.score_ft && (
              <p className="mt-1 text-sm font-semibold text-goldSoft">
                KQ FT: {r.score_ft}
                {r.btts ? ` · BTTS: ${r.btts}` : ''}
                {r.over25 ? ` · O2.5: ${r.over25}` : ''}
              </p>
            )}
          </div>

          <div className="flex items-center gap-1.5 text-xs font-medium text-slate-400 sm:text-sm">
            <span className="hidden sm:inline">
              {isOpen ? 'Thu gọn' : isLocked ? 'Xem Teaser' : 'Chi tiết Quant'}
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
              {t.agreement}
            </span>
          )}
          {!isSoccer && t.spd_now !== undefined && t.spd_now !== null && t.spd_now !== '' && (
            <span className="rounded-lg bg-slate-800/90 px-2.5 py-1 text-silver">
              Spread: {t.spd_open ? `${t.spd_open}→` : ''}{t.spd_now}
            </span>
          )}
          {!isSoccer && t.tot_now !== undefined && t.tot_now !== null && t.tot_now !== '' && (
            <span className="rounded-lg bg-slate-800/90 px-2.5 py-1 text-silver">
              Total: {t.tot_open ? `${t.tot_open}→` : ''}{t.tot_now}
            </span>
          )}
          {t.splits_flag && (
            <span className="rounded-lg border border-amber-500/35 bg-amber-500/10 px-2.5 py-1 text-amber-200">
              {t.splits_flag}
            </span>
          )}
          {isSoccer && t.odds_1x && (
            <span className="rounded-lg bg-slate-800/90 px-2.5 py-1 text-silver">
              1x: {formatDecimal(t.odds_1x.h)}-{formatDecimal(t.odds_1x.d)}-{formatDecimal(t.odds_1x.a)}
            </span>
          )}
          {isSoccer && t.odds_pin && (
            <span className="rounded-lg bg-slate-800/90 px-2.5 py-1 text-goldSoft">
              Pin: {formatDecimal(t.odds_pin.h)}-{formatDecimal(t.odds_pin.d)}-{formatDecimal(t.odds_pin.a)}
            </span>
          )}
          {t.poly_vol60 ? (
            <span className="rounded-lg border border-sky-500/35 bg-sky-500/10 px-2.5 py-1 text-sky-200">
              Poly {formatUsd(t.poly_vol60)} ({t.poly_wallets ?? 0} ví)
            </span>
          ) : null}
          {t.top2_summary && (
            <span className="rounded-lg border border-gold/30 bg-gold/10 px-2.5 py-1 text-goldSoft">
              {t.top2_summary}
            </span>
          )}
          {match.book_map_stake ? (
            <span className="rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-1 font-medium text-emerald-200">
              Book Map: {formatUsd(match.book_map_stake)}
            </span>
          ) : null}
        </div>
      </button>

      {/* VIP / QUANT LAYER */}
      {isOpen && (
        <div className="border-t border-slate-800/80 bg-obsidian/75 px-4 py-4 sm:px-5">
          {isLocked ? (
            <div className="flex flex-col items-center justify-center rounded-xl border border-gold/30 bg-gold/5 px-4 py-6 text-center">
              <Lock className="mb-2 h-5 w-5 text-gold" />
              <p className="text-base font-semibold text-goldSoft">
                Nội dung VIP đã được khóa trên máy chủ
              </p>
              <p className="mt-1 max-w-md text-sm text-slate-400">
                Kèo chốt, tỉ lệ O2.5 ẩn (Dixon-Coles), chỉ số Quant O/U &amp; AH và mô phỏng NBA chỉ mở cho thành viên VIP.
              </p>
            </div>
          ) : (
            <div className="space-y-3.5 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-goldSoft">
                  <ShieldCheck className="h-4 w-4" />
                  Lớp dữ liệu VIP / Quant
                </div>
                {hasBookMap && (
                  <button
                    type="button"
                    onClick={onOpenBookMap}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-gold/50 bg-gold/15 px-3 py-1.5 text-xs font-semibold text-goldSoft transition hover:bg-gold/25"
                  >
                    Mở Book Map trận này
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              {isSoccer ? (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <InfoBox title="1X2 &amp; Dixon-Coles O2.5 ẩn">
                    <div>• 1xBet O2.5 ẩn: <strong>{v?.o25_implied_1x != null ? `${v.o25_implied_1x}%` : '—'}</strong>{v?.fav_1x ? ` · Fav ${v.fav_1x} (${formatDecimal(v.fav_odds_1x)}) · D-Dog ${formatSigned(v.gap_1x)}` : ''}</div>
                    <div>• Pinnacle O2.5 ẩn: <strong>{v?.o25_implied_pin != null ? `${v.o25_implied_pin}%` : '—'}</strong>{v?.fav_pin ? ` · Fav ${v.fav_pin} (${formatDecimal(v.fav_odds_pin)}) · D-Dog ${formatSigned(v.gap_pin)}` : ''}</div>
                    {v?.labels_1x && <div>• Nhãn 1xBet: <span className="text-emerald-300 font-medium">{v.labels_1x}</span></div>}
                    {v?.labels_pin && <div>• Nhãn Pinnacle: <span className="text-emerald-300 font-medium">{v.labels_pin}</span></div>}
                    {!v?.labels_1x && !v?.labels_pin && v?.detail && (
                      <div>• Chi tiết: {v.detail}</div>
                    )}
                  </InfoBox>

                  <InfoBox title="Quant O/U, AH &amp; Polymarket">
                    <div>• Quant O/U: <strong>{v?.quant_ou || '—'}</strong></div>
                    <div>• Quant AH: <strong>{v?.quant_ah || '—'}</strong></div>
                    <div>• Poly hướng/biến động: {t.poly_side || '—'} {t.poly_move ? `(${t.poly_move})` : ''}</div>
                    {t.poly_score !== undefined && t.poly_score !== '' && t.poly_score !== null && (
                      <div>• Poly Score: <strong>{t.poly_score}</strong> · Max lệnh: {formatUsd(t.poly_max_order)}</div>
                    )}
                    {v?.note_sbobet && <div className="text-amber-200">• Ghi chú: {v.note_sbobet}</div>}
                  </InfoBox>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <InfoBox title="Mô phỏng / Fair Line &amp; Edge">
                    <div>• Model Spread: <strong>{formatSigned(v?.model_spread)}</strong> | Edge: <strong className="text-goldSoft">{formatSigned(v?.edge_spd)}</strong></div>
                    <div>• Model Total: <strong>{v?.model_total || '—'}</strong> | Edge: <strong className="text-goldSoft">{formatSigned(v?.edge_tot)}</strong></div>
                    <div>• Home Win%: <strong>{formatPct(v?.home_win_prob)}</strong>{v?.proj_away && v?.proj_home ? ` · Dự kiến: ${v.proj_away}–${v.proj_home}` : ''}</div>
                    {v?.sim_id && <div>• Sim ID: <span className="text-slate-300">{v.sim_id}</span></div>}
                  </InfoBox>

                  <InfoBox title="Splits, Poly &amp; Vegas Needs">
                    <div>• Spread Splits (Home): {formatPct(v?.spd_bets_home)} vé / {formatPct(v?.spd_money_home)} tiền</div>
                    <div>• Total Splits (Over): {formatPct(v?.tot_bets_over)} vé / {formatPct(v?.tot_money_over)} tiền</div>
                    <div>• Polymarket: {t.poly_side || '—'} {t.poly_move ? `(${t.poly_move})` : ''} {t.poly_odds_dec ? `· Dec ${t.poly_odds_dec}` : ''}</div>
                    {match.book_map_needs && (
                      <div className="text-emerald-300">• Vegas Needs: <strong>{match.book_map_needs}</strong></div>
                    )}
                  </InfoBox>
                </div>
              )}

              {(t.lineup_status || v?.inactives_t90 || v?.note_tay || v?.delta_note) && (
                <div className="rounded-xl border border-slate-800 bg-panelSoft/60 px-3.5 py-2.5 text-slate-300">
                  {t.lineup_status && <div>• Lineup: {t.lineup_status}</div>}
                  {v?.inactives_t90 && <div>• Inactives T-90: {v.inactives_t90}</div>}
                  {v?.note_tay && <div>• Ghi chú tay: {v.note_tay}</div>}
                  {v?.delta_note && <div>• Delta note: {v.delta_note}</div>}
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
      <div className="mb-1.5 text-xs font-bold uppercase tracking-wider text-silver">{title}</div>
      {children}
    </div>
  );
}
