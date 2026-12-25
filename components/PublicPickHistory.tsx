'use client';

import { useMemo, useState } from 'react';
import {
  ArrowLeft, Calendar, ChevronLeft, ChevronRight,
  List, ShieldCheck, TrendingUp, X,
} from 'lucide-react';
import { formatTeamFull } from '@/lib/teams';
import { BrandLogo } from './BrandLogo';

export interface PublicPickItem {
  id: string;
  sport: 'NBA' | 'NFL' | 'SOCCER';
  slate_date: string;
  kickoff_at: string | null;
  home_team: string;
  away_team: string;
  market: string;
  pick_text: string;
  tier: 'CAO' | 'THAP';
  units: number;
  odds: number;
  stage: string;
  status: 'WIN' | 'LOSS' | 'PUSH';
  home_score: number | null;
  away_score: number | null;
  pnl_units: number;
}

type MainTab = 'CALENDAR' | 'LIST';
type SportFilter = 'ALL' | 'NBA' | 'NFL' | 'SOCCER';
type TierFilter = 'ALL' | 'CAO' | 'THAP';
type ChartRange = '7D' | '30D' | 'ALL';

const WD_VI = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];

function getTodayVn(): string {
  return new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
}

function addDaysYmd(ymd: string, delta: number): string {
  const ms = Date.parse(`${ymd}T12:00:00Z`);
  return Number.isNaN(ms) ? ymd : new Date(ms + delta * 86400000).toISOString().slice(0, 10);
}

function fmtUnits(v: number, signed = true): string {
  const n = Math.abs(v) < 0.005 ? 0 : Number(v.toFixed(2));
  const sign = signed ? (n > 0 ? '+' : n < 0 ? '-' : '') : n < 0 ? '-' : '';
  const abs = Math.abs(n);
  const str = Number.isInteger(abs) ? abs.toFixed(1) : abs.toFixed(2).replace(/0$/, '');
  return `${sign}${str}u`;
}

function fmtDateShort(ymd: string): string {
  const p = ymd.split('-');
  return p.length === 3 ? `${p[2]}/${p[1]}` : ymd;
}

function fmtDateFull(ymd: string): string {
  const p = ymd.split('-');
  return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : ymd;
}

function fmtKoHm(iso: string | null): string {
  if (!iso) return '';
  try {
    return new Intl.DateTimeFormat('vi-VN', {
      timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', hour12: false,
    }).format(new Date(iso));
  } catch {
    return '';
  }
}

function PublicEquityChart({
  dailySeries, range, onRangeChange,
}: {
  dailySeries: Array<{ date: string; dayPnl: number; cumPnl: number; wins: number; losses: number }>;
  range: ChartRange;
  onRangeChange: (r: ChartRange) => void;
}) {
  const [activeIdx, setActiveIdx] = useState<number | null>(null);
  const todayStr = getTodayVn();
  const yestStr = addDaysYmd(todayStr, -1);

  const visible = useMemo(() => {
    if (dailySeries.length === 0) return [];
    if (range === '7D') return dailySeries.filter((d) => d.date >= addDaysYmd(todayStr, -6));
    if (range === '30D') return dailySeries.filter((d) => d.date >= addDaysYmd(todayStr, -29));
    return dailySeries;
  }, [dailySeries, range, todayStr]);

  const totalPeriodPnl = useMemo(() => visible.reduce((a, d) => a + d.dayPnl, 0), [visible]);
  const todayPnl = dailySeries.find((d) => d.date === todayStr)?.dayPnl ?? 0;
  const yestPnl = dailySeries.find((d) => d.date === yestStr)?.dayPnl ?? 0;

  const plotPoints = useMemo(() => {
    let run = 0;
    return visible.map((d) => {
      run = Number((run + d.dayPnl).toFixed(2));
      return { date: d.date, dayPnl: d.dayPnl, val: range === 'ALL' ? d.cumPnl : run, wins: d.wins, losses: d.losses };
    });
  }, [visible, range]);

  const W = 680, H = 215, PAD_L = 48, PAD_R = 16, PAD_T = 18, PAD_B = 26;
  const innerW = W - PAD_L - PAD_R, innerH = H - PAD_T - PAD_B;

  const { minVal, maxVal, coords, zeroY, yTicks } = useMemo(() => {
    const vals = plotPoints.map((p) => p.val);
    let mn = Math.min(0, ...vals), mx = Math.max(0, ...vals);
    if (Math.abs(mx - mn) < 1) { mn -= 1; mx += 1; } else { const pad = (mx - mn) * 0.14; mn -= pad; mx += pad; }
    const span = mx - mn || 1;
    const toY = (v: number) => PAD_T + ((mx - v) / span) * innerH;
    const n = plotPoints.length;
    const cs = plotPoints.map((p, idx) => ({
      ...p, x: n <= 1 ? PAD_L + innerW / 2 : PAD_L + (idx / (n - 1)) * innerW, y: toY(p.val),
    }));
    const ticks = [mx, (mx + mn) / 2, mn].map((v) => ({ v: Number(v.toFixed(1)), y: toY(v) }));
    return { minVal: mn, maxVal: mx, coords: cs, zeroY: toY(0), yTicks: ticks };
  }, [plotPoints, innerW, innerH]);

  const activePoint = activeIdx !== null && coords[activeIdx] ? coords[activeIdx] : coords[coords.length - 1] ?? null;
  const linePath = coords.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
  const areaPath = coords.length >= 2
    ? `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${(PAD_T + innerH).toFixed(1)} L ${coords[0].x.toFixed(1)} ${(PAD_T + innerH).toFixed(1)} Z`
    : '';
  const isPos = totalPeriodPnl >= 0;
  const stroke = isPos ? '#34d399' : '#fb7185';

  return (
    <div className="rounded-2xl border border-slate-800 bg-panel/95 p-4 sm:p-5 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-400">
            <TrendingUp className="h-4 w-4 text-goldSoft" /> Biểu đồ tăng trưởng (Unit)
          </div>
          <div className="mt-2 inline-flex rounded-lg border border-slate-800 bg-obsidian p-0.5 text-xs">
            {([['7D', '7 ngày'], ['30D', '30 ngày'], ['ALL', 'Toàn bộ']] as Array<[ChartRange, string]>).map(([k, lbl]) => (
              <button
                key={k} type="button" onClick={() => { onRangeChange(k); setActiveIdx(null); }}
                className={`rounded-md px-2.5 py-1 font-bold transition ${range === k ? 'bg-gold/25 text-goldSoft' : 'text-slate-400 hover:text-white'}`}
              >{lbl}</button>
            ))}
          </div>
        </div>
        <div className="text-right">
          <div className={`font-mono text-2xl sm:text-3xl font-black tracking-tight ${totalPeriodPnl > 0 ? 'text-emerald-300' : totalPeriodPnl < 0 ? 'text-rose-300' : 'text-slate-200'}`}>
            {fmtUnits(totalPeriodPnl, true)}
          </div>
          <div className="mt-0.5 flex items-center justify-end gap-3 text-[11px] font-mono">
            <span className={todayPnl >= 0 ? 'text-emerald-400' : 'text-rose-400'}>{fmtUnits(todayPnl, true)} <span className="text-slate-500 font-sans">Hôm nay</span></span>
            <span className={yestPnl >= 0 ? 'text-emerald-400' : 'text-rose-400'}>{fmtUnits(yestPnl, true)} <span className="text-slate-500 font-sans">Hôm qua</span></span>
          </div>
        </div>
      </div>

      {coords.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-800 bg-obsidian/50 py-10 text-center text-xs text-slate-400">
          Chưa có dữ liệu trong khung thời gian này.
        </div>
      ) : (
        <div className="space-y-2">
          {activePoint && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-obsidian/80 px-3 py-2 text-xs">
              <span className="font-bold text-slate-200">Ngày {fmtDateFull(activePoint.date)} ({activePoint.wins}W – {activePoint.losses}L)</span>
              <div className="flex items-center gap-3 font-mono">
                <span className={activePoint.dayPnl >= 0 ? 'text-emerald-300' : 'text-rose-300'}>Ngày: <strong>{fmtUnits(activePoint.dayPnl, true)}</strong></span>
                <span className={activePoint.val >= 0 ? 'text-sky-300' : 'text-rose-300'}>Tích lũy: <strong>{fmtUnits(activePoint.val, true)}</strong></span>
              </div>
            </div>
          )}
          <div className="w-full overflow-hidden rounded-xl border border-slate-800/80 bg-obsidian/65 p-2">
            <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto select-none">
              <defs>
                <linearGradient id="pubEqPos" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#34d399" stopOpacity="0.32" /><stop offset="100%" stopColor="#34d399" stopOpacity="0.02" />
                </linearGradient>
                <linearGradient id="pubEqNeg" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#fb7185" stopOpacity="0.32" /><stop offset="100%" stopColor="#fb7185" stopOpacity="0.02" />
                </linearGradient>
              </defs>
              {yTicks.map((t, i) => (
                <g key={i}>
                  <line x1={PAD_L} y1={t.y} x2={W - PAD_R} y2={t.y} stroke="#1e293b" strokeDasharray="3 3" strokeWidth="1" />
                  <text x={PAD_L - 8} y={t.y + 4} textAnchor="end" fill="#94a3b8" fontSize="10" fontFamily="monospace">{fmtUnits(t.v, true)}</text>
                </g>
              ))}
              {minVal < 0 && maxVal > 0 && <line x1={PAD_L} y1={zeroY} x2={W - PAD_R} y2={zeroY} stroke="#475569" strokeDasharray="4 4" strokeWidth="1.2" />}
              {areaPath && <path d={areaPath} fill={`url(#${isPos ? 'pubEqPos' : 'pubEqNeg'})`} />}
              {coords.length >= 2 && <path d={linePath} fill="none" stroke={stroke} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />}
              {coords.map((p, idx) => {
                const isSel = activePoint?.date === p.date;
                const showLbl = coords.length <= 7 || idx === 0 || idx === coords.length - 1 || idx % Math.ceil(coords.length / 6) === 0;
                return (
                  <g key={p.date} onMouseEnter={() => setActiveIdx(idx)} onClick={() => setActiveIdx(idx)} className="cursor-pointer">
                    {isSel && <line x1={p.x} y1={PAD_T} x2={p.x} y2={PAD_T + innerH} stroke="#64748b" strokeDasharray="2 2" strokeWidth="1" />}
                    <circle cx={p.x} cy={p.y} r={isSel ? 5.5 : 3.5} fill={isSel ? '#fbbf24' : stroke} stroke="#0f172a" strokeWidth="1.5" />
                    <circle cx={p.x} cy={p.y} r="14" fill="transparent" />
                    {showLbl && <text x={p.x} y={H - 7} textAnchor="middle" fill="#94a3b8" fontSize="10" fontFamily="monospace">{fmtDateShort(p.date)}</text>}
                  </g>
                );
              })}
            </svg>
          </div>
        </div>
      )}
    </div>
  );
}

export function PublicPickHistory({ picks }: { picks: PublicPickItem[] }) {
  const [tab, setTab] = useState<MainTab>('CALENDAR');
  const [sportFilter, setSportFilter] = useState<SportFilter>('ALL');
  const [tierFilter, setTierFilter] = useState<TierFilter>('ALL');
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [chartRange, setChartRange] = useState<ChartRange>('30D');

  const todayVn = useMemo(() => getTodayVn(), []);
  const [calYear, setCalYear] = useState<number>(() => Number(todayVn.slice(0, 4)));
  const [calMonth, setCalMonth] = useState<number>(() => Number(todayVn.slice(5, 7)) - 1);

  const scopedPicks = useMemo(
    () => picks.filter((p) => (sportFilter === 'ALL' || p.sport === sportFilter) && (tierFilter === 'ALL' || p.tier === tierFilter)),
    [picks, sportFilter, tierFilter]
  );

  const stats = useMemo(() => {
    let wins = 0, losses = 0, pushes = 0, pnl = 0, staked = 0, caoW = 0, caoL = 0;
    for (const p of scopedPicks) {
      if (p.status === 'WIN') { wins += 1; if (p.tier === 'CAO') caoW += 1; }
      else if (p.status === 'LOSS') { losses += 1; if (p.tier === 'CAO') caoL += 1; }
      else if (p.status === 'PUSH') pushes += 1;
      pnl += Number(p.pnl_units || 0);
      if (p.status === 'WIN' || p.status === 'LOSS') staked += Number(p.units || 0);
    }
    const dec = wins + losses, caoDec = caoW + caoL;
    return {
      wins, losses, pushes, pnl: Number(pnl.toFixed(2)),
      winRate: dec > 0 ? (wins / dec) * 100 : 0,
      caoWinRate: caoDec > 0 ? (caoW / caoDec) * 100 : null,
      roi: staked > 0 ? (pnl / staked) * 100 : 0,
    };
  }, [scopedPicks]);

  const byDateMap = useMemo(() => {
    const map = new Map<string, { date: string; pnl: number; wins: number; losses: number; pushes: number; total: number }>();
    for (const p of scopedPicks) {
      if (!p.slate_date) continue;
      const cur = map.get(p.slate_date) || { date: p.slate_date, pnl: 0, wins: 0, losses: 0, pushes: 0, total: 0 };
      cur.total += 1;
      if (p.status === 'WIN') { cur.wins += 1; cur.pnl = Number((cur.pnl + Number(p.pnl_units || 0)).toFixed(2)); }
      else if (p.status === 'LOSS') { cur.losses += 1; cur.pnl = Number((cur.pnl + Number(p.pnl_units || 0)).toFixed(2)); }
      else if (p.status === 'PUSH') cur.pushes += 1;
      map.set(p.slate_date, cur);
    }
    return map;
  }, [scopedPicks]);

  const dailySeries = useMemo(() => {
    const dates = Array.from(byDateMap.values()).filter((d) => d.wins + d.losses + d.pushes > 0).sort((a, b) => a.date.localeCompare(b.date));
    let cum = 0;
    return dates.map((d) => {
      cum = Number((cum + d.pnl).toFixed(2));
      return { date: d.date, dayPnl: d.pnl, cumPnl: cum, wins: d.wins, losses: d.losses };
    });
  }, [byDateMap]);

  const last7Days = useMemo(() => Array.from({ length: 7 }, (_, i) => {
    const d = addDaysYmd(todayVn, i - 6);
    return { date: d, dayNum: Number(d.slice(8, 10)), wd: WD_VI[new Date(`${d}T12:00:00Z`).getUTCDay()] || '', info: byDateMap.get(d) || null };
  }), [todayVn, byDateMap]);

  const weekSummary = useMemo(() => last7Days.reduce(
    (acc, d) => d.info ? { w: acc.w + d.info.wins, l: acc.l + d.info.losses, pnl: Number((acc.pnl + d.info.pnl).toFixed(2)) } : acc,
    { w: 0, l: 0, pnl: 0 }
  ), [last7Days]);

  const monthPrefix = `${calYear}-${String(calMonth + 1).padStart(2, '0')}`;
  const monthCells = useMemo(() => {
    const first = new Date(Date.UTC(calYear, calMonth, 1));
    const daysInMonth = new Date(Date.UTC(calYear, calMonth + 1, 0)).getUTCDate();
    const startOff = (first.getUTCDay() + 6) % 7;
    const cells: Array<{ date: string | null; dayNum: number | null }> = [];
    for (let i = 0; i < startOff; i++) cells.push({ date: null, dayNum: null });
    for (let d = 1; d <= daysInMonth; d++) cells.push({ date: `${monthPrefix}-${String(d).padStart(2, '0')}`, dayNum: d });
    while (cells.length % 7 !== 0) cells.push({ date: null, dayNum: null });
    return cells;
  }, [calYear, calMonth, monthPrefix]);

  const monthPnl = useMemo(() => {
    let t = 0;
    byDateMap.forEach((v, k) => { if (k.startsWith(monthPrefix)) t = Number((t + v.pnl).toFixed(2)); });
    return t;
  }, [byDateMap, monthPrefix]);

  const stepMonth = (delta: number) => {
    const dt = new Date(Date.UTC(calYear, calMonth + delta, 1));
    setCalYear(dt.getUTCFullYear()); setCalMonth(dt.getUTCMonth());
  };

  const listPicks = useMemo(
    () => scopedPicks.filter((p) => !selectedDate || p.slate_date === selectedDate),
    [scopedPicks, selectedDate]
  );

  const groupedList = useMemo(() => {
    const g = new Map<string, PublicPickItem[]>();
    for (const p of listPicks) { const arr = g.get(p.slate_date) || []; arr.push(p); g.set(p.slate_date, arr); }
    return Array.from(g.entries()).sort((a, b) => b[0].localeCompare(a[0]));
  }, [listPicks]);

  const openDateDetail = (ymd: string) => { setSelectedDate(ymd); setTab('LIST'); };

  return (
    <div className="mx-auto max-w-5xl px-3.5 pb-16 pt-5 sm:px-6 text-slate-100 space-y-4">
      {/* Header */}
      <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-gold/35 bg-panel/95 px-4 py-3.5">
        <div className="flex items-center gap-3">
          <BrandLogo size={42} />
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg font-extrabold text-goldSoft sm:text-xl">Nhật ký Hiệu suất · Sir Handicap</h1>
              <span className="inline-flex items-center gap-1 rounded-md border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold uppercase text-emerald-300">
                <ShieldCheck className="h-3 w-3" /> Công khai minh bạch
              </span>
            </div>
            <p className="text-xs text-slate-400">
              Quy ước: 🟢 Tự tin Cao = 1.0u · 🟡 Tự tin Thấp = 0.5u · Odds chuẩn 1.90
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a
            href="https://t.me/sir_nba?direct"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-xl border border-sky-400/50 bg-sky-500/15 px-3 py-2 text-xs font-bold text-sky-200 hover:bg-sky-500/25 hover:text-white"
          >
            <svg viewBox="0 0 24 24" fill="currentColor" className="h-3.5 w-3.5" aria-hidden="true">
              <path d="M21.944 2.112a1.25 1.25 0 0 0-1.318-.18L2.27 9.618a1.25 1.25 0 0 0 .06 2.33l4.64 1.547 1.79 5.51a1.25 1.25 0 0 0 2.044.52l2.63-2.5 4.49 3.31a1.25 1.25 0 0 0 1.97-.74l3.01-16.17a1.25 1.25 0 0 0-.96-1.313ZM8.95 13.09l9.28-6.41-7.43 7.77-.31 3.04-1.54-4.4Z" />
            </svg>
            Đăng ký VIP (Telegram)
          </a>
          <a href="/" className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-panelSoft px-3 py-2 text-xs font-semibold text-silver hover:border-gold/50 hover:text-goldSoft">
            <ArrowLeft className="h-3.5 w-3.5" /> Trang chủ
          </a>
        </div>
      </header>

      {/* Notice: Website tracking start date */}
      <div className="rounded-xl border border-gold/30 bg-gold/10 px-4 py-2.5 text-xs text-goldSoft leading-relaxed">
        📌 <strong>Ghi chú dữ liệu:</strong> Website bắt đầu ghi nhận và cập nhật nhật ký lựa chọn công khai từ ngày <strong>22/12/2026</strong>. Toàn bộ lựa chọn chỉ hiển thị sau khi trận đấu đã kết thúc nhằm đảm bảo công bằng cho thành viên VIP nhận bản chốt sớm ở mốc T-120 &amp; T-20.
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-1.5 rounded-2xl border border-slate-800 bg-panel/85 p-3 text-xs">
        {([['ALL', 'Tất cả'], ['NBA', '🏀 NBA'], ['NFL', '🏈 NFL'], ['SOCCER', '⚽ Bóng đá']] as Array<[SportFilter, string]>).map(([k, lbl]) => (
          <button key={k} type="button" onClick={() => setSportFilter(k)} className={`rounded-lg border px-2.5 py-1.5 font-bold transition ${sportFilter === k ? 'border-gold/60 bg-gold/15 text-goldSoft' : 'border-slate-700 bg-obsidian text-slate-300 hover:text-white'}`}>{lbl}</button>
        ))}
        <span className="mx-1 text-slate-700">|</span>
        {([['ALL', 'Mọi mức'], ['CAO', '🟢 Cao (1u)'], ['THAP', '🟡 Thấp (0.5u)']] as Array<[TierFilter, string]>).map(([k, lbl]) => (
          <button key={k} type="button" onClick={() => setTierFilter(k)} className={`rounded-lg border px-2.5 py-1.5 font-semibold transition ${tierFilter === k ? 'border-sky-400/60 bg-sky-500/15 text-sky-200' : 'border-slate-700 bg-obsidian text-slate-400 hover:text-white'}`}>{lbl}</button>
        ))}
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <div className="rounded-2xl border border-slate-800 bg-panel/90 p-3.5">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Lợi nhuận</div>
          <div className={`mt-1 font-mono text-2xl font-black ${stats.pnl > 0 ? 'text-emerald-300' : stats.pnl < 0 ? 'text-rose-300' : 'text-white'}`}>{fmtUnits(stats.pnl, true)}</div>
          <div className="mt-0.5 text-[11px] text-slate-400">Từ 22/12/2026</div>
        </div>
        <div className="rounded-2xl border border-slate-800 bg-panel/90 p-3.5">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Tỉ lệ thắng</div>
          <div className="mt-1 font-mono text-2xl font-black text-white">{stats.winRate.toFixed(1)}%</div>
          <div className="mt-0.5 text-[11px] text-emerald-300/90">{stats.caoWinRate !== null ? `🟢 Cao: ${stats.caoWinRate.toFixed(1)}%` : '—'}</div>
        </div>
        <div className="rounded-2xl border border-slate-800 bg-panel/90 p-3.5">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">ROI</div>
          <div className={`mt-1 font-mono text-2xl font-black ${stats.roi > 0 ? 'text-emerald-300' : stats.roi < 0 ? 'text-rose-300' : 'text-white'}`}>{stats.roi >= 0 ? '+' : ''}{stats.roi.toFixed(1)}%</div>
          <div className="mt-0.5 text-[11px] text-slate-400">Vốn 1.0u / 0.5u · @1.90</div>
        </div>
        <div className="rounded-2xl border border-slate-800 bg-panel/90 p-3.5">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Thành tích</div>
          <div className="mt-1 font-mono text-2xl font-black text-white">{stats.wins}W–{stats.losses}L</div>
          <div className="mt-0.5 text-[11px] text-slate-400">{stats.pushes > 0 ? `${stats.pushes} Hòa` : `Tổng ${stats.wins + stats.losses} lựa chọn`}</div>
        </div>
      </div>

      {/* 2 Main Tabs */}
      <div className="grid grid-cols-2 gap-2 rounded-2xl border border-slate-800 bg-panel/85 p-1.5">
        <button type="button" onClick={() => setTab('CALENDAR')} className={`flex items-center justify-center gap-2 rounded-xl py-2.5 text-xs sm:text-sm font-bold transition ${tab === 'CALENDAR' ? 'border border-gold/50 bg-gold/20 text-goldSoft' : 'text-slate-300 hover:text-white'}`}>
          <Calendar className="h-4 w-4" /> Lịch hiệu suất &amp; Biểu đồ
        </button>
        <button type="button" onClick={() => setTab('LIST')} className={`flex items-center justify-center gap-2 rounded-xl py-2.5 text-xs sm:text-sm font-bold transition ${tab === 'LIST' ? 'border border-gold/50 bg-gold/20 text-goldSoft' : 'text-slate-300 hover:text-white'}`}>
          <List className="h-4 w-4" /> Danh sách lựa chọn ({listPicks.length})
        </button>
      </div>

      {/* TAB 1: CALENDAR + WEEK STRIP + EQUITY CHART */}
      {tab === 'CALENDAR' && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-slate-800 bg-panel/95 p-4 sm:p-5 space-y-3.5">
            <div className="flex items-center justify-between">
              <span className="text-sm sm:text-base font-extrabold uppercase tracking-wider text-white">7 NGÀY GẦN NHẤT</span>
              <span className="text-xs font-mono text-slate-400">{fmtDateShort(last7Days[0].date)} – {fmtDateShort(last7Days[6].date)}</span>
            </div>
            <div className="grid grid-cols-7 gap-1.5 sm:gap-2.5">
              {last7Days.map((d) => {
                const info = d.info;
                const settled = info ? info.wins + info.losses + info.pushes : 0;
                let cls = 'border-slate-800 bg-obsidian/80 text-slate-500';
                if (settled > 0) cls = info!.pnl > 0 ? 'border-emerald-400/60 bg-emerald-500/85 text-slate-950' : info!.pnl < 0 ? 'border-rose-400/60 bg-rose-500/85 text-white' : 'border-slate-600 bg-slate-700 text-white';
                return (
                  <button key={d.date} type="button" onClick={() => info && openDateDetail(d.date)} disabled={!info} className="flex flex-col items-center gap-1.5 group">
                    <span className="text-[10px] sm:text-xs font-bold text-slate-400">{d.wd}</span>
                    <div className={`w-full rounded-2xl border py-2.5 px-1 flex flex-col items-center justify-center transition ${info ? 'group-hover:scale-[1.03] cursor-pointer' : 'cursor-default'} ${cls}`}>
                      <span className="text-xs sm:text-sm font-black">{d.dayNum}</span>
                      <span className="mt-1 font-mono text-[10px] sm:text-xs font-extrabold tracking-tight">
                        {settled > 0 ? fmtUnits(info!.pnl, true) : '—'}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
            <div className="flex items-center justify-between border-t border-slate-800 pt-3">
              <div>
                <div className="text-[11px] font-semibold text-slate-400">Thành tích 7 ngày</div>
                <div className="font-mono text-xl sm:text-2xl font-black text-slate-100">{weekSummary.w}W – {weekSummary.l}L</div>
              </div>
              <div className="text-right">
                <div className="text-[11px] font-semibold text-slate-400">Lợi nhuận 7 ngày</div>
                <div className={`font-mono text-xl sm:text-2xl font-black ${weekSummary.pnl > 0 ? 'text-emerald-400' : weekSummary.pnl < 0 ? 'text-rose-400' : 'text-slate-200'}`}>
                  {fmtUnits(weekSummary.pnl, true)}
                </div>
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-panel/95 p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <button type="button" onClick={() => stepMonth(-1)} className="rounded-lg border border-slate-700 bg-obsidian p-1.5 text-slate-300 hover:border-gold/50"><ChevronLeft className="h-4 w-4" /></button>
                <span className="min-w-[130px] text-center text-sm sm:text-base font-extrabold text-white">Tháng {calMonth + 1} / {calYear}</span>
                <button type="button" onClick={() => stepMonth(1)} className="rounded-lg border border-slate-700 bg-obsidian p-1.5 text-slate-300 hover:border-gold/50"><ChevronRight className="h-4 w-4" /></button>
              </div>
              <div className="text-xs sm:text-sm font-semibold text-slate-300">
                Tổng tháng: <span className={`font-mono font-black ${monthPnl > 0 ? 'text-emerald-300' : monthPnl < 0 ? 'text-rose-300' : 'text-slate-200'}`}>{fmtUnits(monthPnl, true)}</span>
              </div>
            </div>
            <div className="grid grid-cols-7 gap-1.5 text-center text-[11px] font-bold text-slate-400">
              {['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'].map((wd) => <div key={wd} className="py-1">{wd}</div>)}
            </div>
            <div className="grid grid-cols-7 gap-1.5 sm:gap-2">
              {monthCells.map((cell, idx) => {
                if (!cell.date) return <div key={`e-${idx}`} className="h-14 sm:h-16" />;
                const info = byDateMap.get(cell.date);
                const settled = info ? info.wins + info.losses + info.pushes : 0;
                let cls = 'border-slate-800/70 bg-obsidian/55 text-slate-500';
                if (settled > 0) cls = info!.pnl > 0 ? 'border-emerald-500/60 bg-emerald-700/55 text-emerald-50 hover:bg-emerald-700/75' : info!.pnl < 0 ? 'border-rose-500/60 bg-rose-800/65 text-rose-50 hover:bg-rose-800/85' : 'border-slate-600 bg-slate-800/80 text-slate-200';
                return (
                  <button
                    key={cell.date} type="button" onClick={() => info && openDateDetail(cell.date!)} disabled={!info}
                    className={`h-14 sm:h-16 rounded-xl border px-1 py-1.5 flex flex-col items-center justify-center transition ${cls} ${cell.date === todayVn ? 'ring-2 ring-goldSoft ring-offset-1 ring-offset-slate-950' : ''} ${info ? 'cursor-pointer' : 'cursor-default'}`}
                  >
                    <span className="text-[11px] sm:text-xs font-bold leading-none">{cell.dayNum}</span>
                    {settled > 0 && <span className="mt-1 font-mono text-[10px] sm:text-xs font-black tracking-tight">{fmtUnits(info!.pnl, true)}</span>}
                  </button>
                );
              })}
            </div>
            <p className="text-[11px] text-slate-400">Bấm vào ô ngày có dữ liệu để xem chi tiết từng lựa chọn và tỉ số thực tế của ngày đó.</p>
          </div>

          <PublicEquityChart dailySeries={dailySeries} range={chartRange} onRangeChange={setChartRange} />
        </div>
      )}

      {/* TAB 2: PICK LOG */}
      {tab === 'LIST' && (
        <div className="space-y-3">
          {selectedDate && (
            <div className="flex items-center justify-between rounded-2xl border border-slate-800 bg-panel/90 px-3.5 py-2.5 text-xs">
              <span className="text-slate-300">Đang xem chi tiết ngày <strong className="text-goldSoft">{fmtDateFull(selectedDate)}</strong></span>
              <button type="button" onClick={() => setSelectedDate(null)} className="inline-flex items-center gap-1 rounded-lg border border-amber-400/50 bg-amber-500/15 px-2.5 py-1 font-bold text-amber-200 hover:bg-amber-500/25">
                Xem tất cả ngày <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {groupedList.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-800 bg-panel/50 py-12 text-center text-sm text-slate-400">
              Chưa có lựa chọn nào khớp bộ lọc.
            </div>
          ) : (
            groupedList.map(([ymd, items]) => {
              let dW = 0, dL = 0, dPnl = 0;
              for (const it of items) {
                if (it.status === 'WIN') dW += 1; else if (it.status === 'LOSS') dL += 1;
                dPnl = Number((dPnl + Number(it.pnl_units || 0)).toFixed(2));
              }
              return (
                <div key={ymd} className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 px-1 pt-2">
                    <span className="text-xs sm:text-sm font-extrabold uppercase tracking-wider text-goldSoft">📅 Ngày {fmtDateFull(ymd)} · {dW} Thắng – {dL} Thua</span>
                    <span className={`font-mono text-xs sm:text-sm font-black ${dPnl > 0 ? 'text-emerald-300' : dPnl < 0 ? 'text-rose-300' : 'text-slate-300'}`}>{fmtUnits(dPnl, true)}</span>
                  </div>
                  <div className="space-y-2">
                    {items.map((p) => {
                      const isSoc = p.sport === 'SOCCER';
                      const matchup = isSoc ? `${formatTeamFull(p.sport, p.home_team)} vs ${formatTeamFull(p.sport, p.away_team)}` : `${formatTeamFull(p.sport, p.away_team)} @ ${formatTeamFull(p.sport, p.home_team)}`;
                      const koHm = fmtKoHm(p.kickoff_at);
                      const scoreTxt = p.home_score !== null && p.away_score !== null ? (isSoc ? `${p.home_score}–${p.away_score}` : `${p.away_score}–${p.home_score}`) : null;
                      const stBadge = p.status === 'WIN'
                        ? { text: `✅ Thắng (${fmtUnits(p.pnl_units, true)})`, cls: 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300' }
                        : p.status === 'LOSS' ? { text: `❌ Thua (${fmtUnits(p.pnl_units, true)})`, cls: 'border-rose-500/50 bg-rose-500/15 text-rose-300' }
                        : { text: '➖ Hòa (0.0u)', cls: 'border-slate-600 bg-slate-800 text-slate-300' };

                      return (
                        <div key={p.id} className="rounded-2xl border border-slate-800 bg-panel/95 p-3.5 sm:p-4 space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <div className="flex flex-wrap items-center gap-2 text-slate-400">
                              <span className="rounded bg-slate-800 px-2 py-0.5 font-bold text-slate-200">{p.sport === 'NBA' ? '🏀 NBA' : p.sport === 'NFL' ? '🏈 NFL' : '⚽ Bóng đá'}</span>
                              {koHm && <span>{koHm} VN</span>}
                              <span className="font-semibold text-white">{matchup}</span>
                              {scoreTxt && <span className="rounded border border-slate-700 bg-obsidian px-1.5 py-0.5 font-mono text-[11px] font-bold text-amber-200">FT {scoreTxt}</span>}
                            </div>
                            <span className={`rounded-lg border px-2.5 py-0.5 font-mono text-xs font-extrabold ${stBadge.cls}`}>{stBadge.text}</span>
                          </div>
                          <div className="flex flex-wrap items-center gap-2 text-sm">
                            <span className="font-extrabold text-white">{p.pick_text}</span>
                            <span className={`rounded-md border px-2 py-0.5 text-xs font-bold ${p.tier === 'CAO' ? 'border-emerald-500/45 bg-emerald-500/15 text-emerald-300' : 'border-amber-500/45 bg-amber-500/15 text-amber-200'}`}>
                              {p.tier === 'CAO' ? '🟢 Tự tin: Cao' : '🟡 Tự tin: Thấp'} · {Number(p.units).toFixed(1)}u
                            </span>
                            <span className="font-mono text-xs text-slate-400">@{Number(p.odds || 1.9).toFixed(2)} · Chốt {p.stage}</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* Bottom VIP CTA */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-gold/40 bg-gradient-to-r from-gold/10 via-panel/95 to-sky-950/40 p-4 text-xs sm:text-sm">
        <div className="space-y-0.5">
          <div className="font-bold text-goldSoft">Muốn nhận báo cáo dòng tiền &amp; lựa chọn chốt sớm trước giờ bóng lăn?</div>
          <div className="text-slate-400">Kênh VIP Telegram tự động gửi bản phân tích chi tiết ở mốc T-120 &amp; chốt T-20 mỗi ngày.</div>
        </div>
        <a
          href="https://t.me/sir_nba?direct"
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex shrink-0 items-center gap-2 rounded-xl bg-gold px-4 py-2.5 text-xs sm:text-sm font-bold text-slate-950 transition hover:bg-goldSoft"
        >
          Liên hệ Admin qua Telegram
        </a>
      </div>
    </div>
  );
}
