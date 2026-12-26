'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { buildSoccerLeagueOptions, normalizeSoccerLeague } from '@/lib/soccerLeagues';

interface ClvSignal {
  market: string;
  line: number | null;
  side: string;
  flow_type: string;
  delta_vol: number;
  entry_price: number | null;
  pin_close_prob: number | null;
  clv_pct: number | null;
  won: boolean | null;
  mins_to_ko?: number;
}

interface SoccerResultRow {
  fixture_id: string;
  home_goals_90: number | null;
  away_goals_90: number | null;
  match_status: string;
  source: string;
  brier_bf: number | null;
  brier_pin: number | null;
  avg_clv_pct: number | null;
  clv_signals: ClvSignal[];
  graded_at: string;
}

interface SoccerFixtureRow {
  fixture_id: string;
  league: string | null;
  home_team: string;
  away_team: string;
  kickoff_at: string;
  status: string;
  currency: string;
  latest_bf_vol_1x2: number;
  latest_bf_vol_ou: number;
  snapshot_count: number;
  has_anomaly: boolean;
  anomaly_note: string | null;
  closing_pin_h: number | null;
  closing_pin_x: number | null;
  closing_pin_a: number | null;
  closing_bf_h: number | null;
  closing_bf_x: number | null;
  closing_bf_a: number | null;
  closing_tot_line: number | null;
  closing_pin_over: number | null;
  closing_pin_under: number | null;
  signal_summary?: {
    strongest_burst?: {
      market: string;
      line: number | null;
      side: string;
      deltaVol: number;
      prevPrice: number | null;
      bfPrice: number | null;
      flowType: string;
      gapMin: number;
    };
  };
  result?: SoccerResultRow | null;
}

interface SnapshotRow {
  id: number;
  captured_at: string;
  mins_to_ko: number;
  market: string;
  line: number | null;
  side: string;
  bf_price: number | null;
  pin_price: number | null;
  cum_vol: number;
  delta_vol: number;
  delta_price: number | null;
  flow_type: string;
  is_anomaly: boolean;
}

interface AuditKpis {
  tracked_total: number;
  graded_total: number;
  target_games: number;
  anomaly_count: number;
  avg_brier_bf: number | null;
  avg_brier_pin: number | null;
  back_signals_total: number;
  back_clv_pos_pct: number | null;
  back_clv_avg_pct: number | null;
  back_win_rate_pct: number | null;
}

type FilterTab = 'UPCOMING' | 'GRADED' | 'ANOMALY' | 'ALL';

function fmtEur(v: number | null | undefined): string {
  const n = Math.abs(Number(v) || 0);
  if (n >= 1_000_000) return `€${(n / 1_000_000).toFixed(2).replace(/\.?0+$/, '')}M`;
  if (n >= 1000) return `€${Math.round(n / 1000)}K`;
  return `€${Math.round(n)}`;
}

function fmtKoVn(iso: string): string {
  try {
    return new Intl.DateTimeFormat('vi-VN', {
      timeZone: 'Asia/Ho_Chi_Minh',
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function flowBadge(ft: string) {
  if (ft === 'BACK_DRIVEN') {
    return (
      <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 text-[10px] font-bold">
        Back-driven
      </span>
    );
  }
  if (ft === 'LAY_DRIVEN') {
    return (
      <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/40 text-[10px] font-bold">
        Lay-driven
      </span>
    );
  }
  if (ft === 'ANOMALY_DROP') {
    return (
      <span className="px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 border border-rose-500/40 text-[10px] font-bold">
        Tụt Vol
      </span>
    );
  }
  return (
    <span className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-400 text-[10px]">
      Trung tính
    </span>
  );
}

export function AdminSoccerAudit() {
  const [kpis, setKpis] = useState<AuditKpis | null>(null);
  const [fixtures, setFixtures] = useState<SoccerFixtureRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<FilterTab>('UPCOMING');
  const [leagueFilter, setLeagueFilter] = useState<string>('ALL');
  const [query, setQuery] = useState('');

  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [snapsByFix, setSnapsByFix] = useState<Record<string, SnapshotRow[]>>({});
  const [loadingSnaps, setLoadingSnaps] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/admin/soccer-audit', { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setError(data.error || `Lỗi tải dữ liệu (${res.status})`);
      } else {
        setKpis(data.kpis);
        setFixtures(Array.isArray(data.fixtures) ? data.fixtures : []);
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const toggleExpand = async (fixtureId: string) => {
    if (expandedId === fixtureId) {
      setExpandedId(null);
      return;
    }
    setExpandedId(fixtureId);
    if (!snapsByFix[fixtureId]) {
      setLoadingSnaps(fixtureId);
      try {
        const res = await fetch(
          `/api/admin/soccer-audit?fixture_id=${encodeURIComponent(fixtureId)}`,
          { cache: 'no-store' }
        );
        const data = await res.json();
        if (res.ok && data.ok) {
          setSnapsByFix((prev) => ({ ...prev, [fixtureId]: data.snapshots || [] }));
        }
      } finally {
        setLoadingSnaps(null);
      }
    }
  };

  const leagueOptions = useMemo(
    () => buildSoccerLeagueOptions(fixtures.map((f) => f.league)),
    [fixtures]
  );

  const filtered = useMemo(() => {
    const nowMs = Date.now();
    const q = query.trim().toLowerCase();
    return fixtures.filter((f) => {
      const koMs = Date.parse(f.kickoff_at);
      if (tab === 'UPCOMING' && (Boolean(f.result) || (!Number.isNaN(koMs) && koMs < nowMs - 2 * 3600000))) {
        return false;
      }
      if (tab === 'GRADED' && !f.result) return false;
      if (tab === 'ANOMALY' && !f.has_anomaly) return false;
      if (leagueFilter !== 'ALL' && normalizeSoccerLeague(f.league) !== leagueFilter) {
        return false;
      }
      if (q) {
        const hay = `${f.home_team} ${f.away_team} ${f.league || ''} ${f.fixture_id}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [fixtures, tab, leagueFilter, query]);

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 px-3 py-4 sm:px-6">
      <div className="max-w-4xl mx-auto space-y-5">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
          <div>
            <p className="text-[11px] uppercase tracking-wider text-amber-400 font-semibold">
              Sir Handicap · Admin Nội Bộ (Chưa phát VIP)
            </p>
            <h1 className="text-xl font-bold text-white">
              Pha 1 Bóng Đá — Lát Cắt Betfair + Pinnacle &amp; Kiểm Chứng CLV
            </h1>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <button
              type="button"
              onClick={loadData}
              className="px-3 py-1.5 rounded-lg bg-amber-500/15 border border-amber-500/40 text-amber-300 hover:bg-amber-500/25 font-semibold"
            >
              Làm mới
            </button>
            <Link
              href="/admin/soccer-replay"
              className="px-3 py-1.5 rounded-lg bg-indigo-500/15 border border-indigo-400/45 hover:bg-indigo-500/25 text-indigo-200 font-semibold"
            >
              Replay Cuối Tuần
            </Link>
            <Link
              href="/admin/sim"
              className="px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 hover:border-slate-500 text-slate-300"
            >
              NBA Sim
            </Link>
            <Link
              href="/admin/soccer"
              className="px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 hover:border-slate-500 text-slate-300"
            >
              Admin Bóng đá
            </Link>
            <Link
              href="/"
              className="px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 hover:border-slate-500 text-slate-300"
            >
              Trang chủ
            </Link>
          </div>
        </div>

        {error && (
          <div className="rounded-xl border border-rose-700/70 bg-rose-950/60 p-3 text-xs text-rose-200">
            {error}
          </div>
        )}

        {/* KPI Cards */}
        {kpis && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="rounded-xl bg-slate-900 border border-slate-800 p-3">
              <div className="text-[11px] text-slate-400">Tiến độ Pha 1 (Đã chấm)</div>
              <div className="text-xl font-extrabold text-white mt-0.5">
                {kpis.graded_total}{' '}
                <span className="text-xs font-normal text-slate-400">/ {kpis.target_games} trận</span>
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5">
                Đang theo dõi: {kpis.tracked_total} · Cờ lỗi: {kpis.anomaly_count}
              </div>
            </div>

            <div className="rounded-xl bg-slate-900 border border-slate-800 p-3">
              <div className="text-[11px] text-slate-400">CLV nhịp Back-driven</div>
              <div
                className={`text-xl font-extrabold mt-0.5 ${
                  kpis.back_clv_avg_pct !== null && kpis.back_clv_avg_pct > 0
                    ? 'text-emerald-300'
                    : kpis.back_clv_avg_pct !== null && kpis.back_clv_avg_pct < 0
                    ? 'text-rose-300'
                    : 'text-slate-300'
                }`}
              >
                {kpis.back_clv_avg_pct !== null
                  ? `${kpis.back_clv_avg_pct >= 0 ? '+' : ''}${kpis.back_clv_avg_pct}%`
                  : '—'}
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5">
                {kpis.back_signals_total > 0
                  ? `${kpis.back_clv_pos_pct}% dương (${kpis.back_signals_total} nhịp)`
                  : 'Chưa đủ mẫu chấm'}
              </div>
            </div>

            <div className="rounded-xl bg-slate-900 border border-slate-800 p-3">
              <div className="text-[11px] text-slate-400">Hiệu chuẩn (Brier 1X2)</div>
              <div className="text-base font-bold text-amber-300 mt-1">
                BF: {kpis.avg_brier_bf ?? '—'} · Pin: {kpis.avg_brier_pin ?? '—'}
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5">Càng thấp càng sát thực tế</div>
            </div>

            <div className="rounded-xl bg-slate-900 border border-slate-800 p-3">
              <div className="text-[11px] text-slate-400">Tỉ lệ thắng nhịp Back-driven</div>
              <div className="text-xl font-extrabold text-sky-300 mt-0.5">
                {kpis.back_win_rate_pct !== null ? `${kpis.back_win_rate_pct}%` : '—'}
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5">Chấm theo tỷ số 90 phút</div>
            </div>
          </div>
        )}

        {/* Filters */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1.5 text-xs">
            {(
              [
                ['UPCOMING', 'Sắp đá'],
                ['GRADED', 'Đã chấm kết quả'],
                ['ANOMALY', 'Có bất thường'],
                ['ALL', 'Tất cả'],
              ] as [FilterTab, string][]
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setTab(k)}
                className={`px-3 py-1.5 rounded-lg font-semibold transition ${
                  tab === k
                    ? 'bg-amber-400 text-slate-950'
                    : 'bg-slate-900 text-slate-300 border border-slate-800 hover:border-slate-600'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            <select
              value={leagueFilter}
              onChange={(e) => setLeagueFilter(e.target.value)}
              className="rounded-lg bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-xs font-semibold text-slate-200 focus:border-amber-400 focus:outline-none"
            >
              <option value="ALL">Tất cả giải ({fixtures.length})</option>
              {leagueOptions.map((lg) => (
                <option key={lg.key} value={lg.key}>
                  {lg.label} ({lg.count})
                </option>
              ))}
            </select>

            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Tìm đội hoặc giải..."
              className="w-full sm:w-52 rounded-lg bg-slate-900 border border-slate-700 px-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
            />
          </div>
        </div>

        {/* Fixtures List (Compact Cards — Mobile-Friendly) */}
        {loading ? (
          <p className="text-xs text-slate-400 py-6 text-center">Đang tải dữ liệu Pha 1...</p>
        ) : filtered.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-800 bg-slate-900/50 p-8 text-center text-xs text-slate-400">
            Chưa có trận nào trong nhóm này. Hãy chạy <code className="text-amber-300">soccerP1Run()</code> bên Google Apps Script để bắt đầu thu lát cắt Betfair + Pinnacle.
          </div>
        ) : (
          <div className="space-y-3">
            {filtered.map((f) => {
              const isOpen = expandedId === f.fixture_id;
              const snaps = snapsByFix[f.fixture_id] || [];
              const burst = f.signal_summary?.strongest_burst;
              const res = f.result;

              return (
                <article
                  key={f.fixture_id}
                  className="rounded-xl border border-slate-800 bg-slate-900/90 overflow-hidden"
                >
                  <button
                    type="button"
                    onClick={() => void toggleExpand(f.fixture_id)}
                    className="w-full text-left p-3.5 space-y-2 hover:bg-slate-900 transition"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-semibold text-slate-300">{f.league || 'Soccer'}</span>
                        <span>·</span>
                        <span>{fmtKoVn(f.kickoff_at)} +07</span>
                        <span>·</span>
                        <span>{f.snapshot_count} lát cắt</span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {f.has_anomaly && (
                          <span className="px-2 py-0.5 rounded bg-rose-500/20 text-rose-300 border border-rose-500/40 font-bold">
                            ⚠️ Bất thường
                          </span>
                        )}
                        {res ? (
                          <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-bold">
                            FT 90&apos;: {res.home_goals_90}–{res.away_goals_90}
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-300">
                            {f.status}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h2 className="text-sm sm:text-base font-bold text-white">
                        {f.home_team} vs {f.away_team}
                      </h2>
                      <div className="flex flex-wrap gap-1.5 text-xs font-mono">
                        <span className="px-2 py-0.5 rounded bg-amber-500/15 text-amber-200 border border-amber-500/30">
                          BF 1X2: {fmtEur(f.latest_bf_vol_1x2)}
                        </span>
                        {f.latest_bf_vol_ou > 0 && (
                          <span className="px-2 py-0.5 rounded bg-sky-500/15 text-sky-200 border border-sky-500/30">
                            BF O/U: {fmtEur(f.latest_bf_vol_ou)}
                          </span>
                        )}
                      </div>
                    </div>

                    <ul className="space-y-1 text-xs text-slate-300">
                      {f.closing_pin_h && f.closing_pin_x && f.closing_pin_a && (
                        <li>
                          • <strong>Pinnacle:</strong> {f.closing_pin_h} – {f.closing_pin_x} – {f.closing_pin_a}
                          {f.closing_bf_h && f.closing_bf_x && f.closing_bf_a
                            ? ` | BF: ${f.closing_bf_h} – ${f.closing_bf_x} – ${f.closing_bf_a}`
                            : ''}
                        </li>
                      )}
                      {burst && (
                        <li className="flex flex-wrap items-center gap-1.5">
                          <span>
                            • <strong>Nhịp mạnh nhất:</strong> {burst.market} {burst.side}
                            {burst.line ? ` ${burst.line}` : ''} (+{fmtEur(burst.deltaVol)} / {burst.gapMin}p)
                            {burst.prevPrice && burst.bfPrice ? ` · ${burst.prevPrice}→${burst.bfPrice}` : ''}
                          </span>
                          {flowBadge(burst.flowType)}
                        </li>
                      )}
                      {res && (
                        <li>
                          • <strong>Chấm Pha 1:</strong> Brier BF{' '}
                          <strong className="text-amber-300">{res.brier_bf ?? '—'}</strong> vs Pin{' '}
                          <strong>{res.brier_pin ?? '—'}</strong>
                          {res.avg_clv_pct !== null && (
                            <>
                              {' '}
                              · CLV TB:{' '}
                              <strong
                                className={
                                  res.avg_clv_pct > 0 ? 'text-emerald-300' : 'text-rose-300'
                                }
                              >
                                {res.avg_clv_pct >= 0 ? '+' : ''}
                                {res.avg_clv_pct}%
                              </strong>
                            </>
                          )}
                        </li>
                      )}
                    </ul>
                  </button>

                  {isOpen && (
                    <div className="border-t border-slate-800 bg-slate-950/80 p-3.5 space-y-3 text-xs">
                      {f.anomaly_note && (
                        <p className="text-rose-300">⚠️ Ghi chú bất thường: {f.anomaly_note}</p>
                      )}

                      {res && Array.isArray(res.clv_signals) && res.clv_signals.length > 0 && (
                        <div className="space-y-1">
                          <div className="font-bold text-amber-300">
                            Chi tiết CLV các nhịp tiền mạnh (so với Pinnacle đóng cửa):
                          </div>
                          {res.clv_signals.map((sig, idx) => (
                            <div
                              key={idx}
                              className="flex flex-wrap items-center justify-between gap-2 rounded bg-slate-900 px-2.5 py-1.5 border border-slate-800"
                            >
                              <div className="flex flex-wrap items-center gap-1.5">
                                {flowBadge(sig.flow_type)}
                                <span className="font-semibold text-white">
                                  {sig.market} {sig.side}
                                  {sig.line ? ` ${sig.line}` : ''}
                                </span>
                                <span className="text-slate-400">
                                  +{fmtEur(sig.delta_vol)} @{sig.entry_price ?? '—'} (T-{sig.mins_to_ko ?? '?'}p)
                                </span>
                              </div>
                              <div className="font-mono">
                                <span
                                  className={
                                    (sig.clv_pct || 0) > 0 ? 'text-emerald-300 font-bold' : 'text-rose-300'
                                  }
                                >
                                  CLV {sig.clv_pct !== null ? `${sig.clv_pct >= 0 ? '+' : ''}${sig.clv_pct}%` : '—'}
                                </span>
                                {sig.won !== null && (
                                  <span className="ml-2 text-slate-300">
                                    · {sig.won ? '✅ Thắng' : '❌ Thua'}
                                  </span>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}

                      <div className="space-y-1">
                        <div className="font-bold text-sky-300">
                          Dòng lát cắt trước trận gần nhất ({snaps.length}):
                        </div>
                        {loadingSnaps === f.fixture_id ? (
                          <p className="text-slate-400">Đang tải lát cắt...</p>
                        ) : snaps.length === 0 ? (
                          <p className="text-slate-400">Không có lát cắt chi tiết.</p>
                        ) : (
                          <div className="space-y-1 max-h-64 overflow-y-auto pr-1">
                            {snaps.slice(0, 30).map((s) => (
                              <div
                                key={s.id}
                                className="flex flex-wrap items-center justify-between gap-2 rounded bg-slate-900/90 px-2.5 py-1 border border-slate-800/80 text-[11px]"
                              >
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="font-mono text-slate-400">T-{s.mins_to_ko}p</span>
                                  <span className="font-semibold text-slate-100">
                                    {s.market} {s.side}
                                    {s.line ? ` ${s.line}` : ''}
                                  </span>
                                  {flowBadge(s.flow_type)}
                                </div>
                                <div className="font-mono text-slate-300">
                                  Δ{s.delta_vol >= 0 ? '+' : ''}
                                  {fmtEur(s.delta_vol)} (Tổng {fmtEur(s.cum_vol)}) · BF {s.bf_price ?? '—'}
                                  {s.delta_price ? ` (${s.delta_price > 0 ? '+' : ''}${s.delta_price})` : ''}
                                  {s.pin_price ? ` · Pin ${s.pin_price}` : ''}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
