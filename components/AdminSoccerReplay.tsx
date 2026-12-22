'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import type { VenueReplaySummary } from '@/lib/soccerVectorEngine';

interface CandidateMatch {
  id: string;
  title: string;
  homeTeam: string;
  awayTeam: string;
  league: string;
  kickoffIso: string;
  actualScore: { home: number; away: number; status: string } | null;
  polyVolumeUsd: number;
  polyMarketCount: number;
  polyMarkets: unknown[];
  kalshiVolumeUsd: number;
  kalshiMarketCount: number;
  kalshiMarkets: unknown[];
}

interface ReplayResponse {
  ok: boolean;
  match: {
    id: string;
    title: string;
    homeTeam: string;
    awayTeam: string;
    league: string;
    kickoffIso: string;
    actualScore: { home: number; away: number; status: string } | null;
  };
  model: {
    lambdaHome: number;
    lambdaAway: number;
    rho: number;
    pH: number;
    pX: number;
    pA: number;
    pO25: number;
    sourceNote: string;
  };
  polymarket: VenueReplaySummary;
  kalshi: VenueReplaySummary;
}

function fmtUsd(v: number | null | undefined, signed = false): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  const sign = signed ? (v > 0 ? '+' : v < 0 ? '-' : '') : (v < 0 ? '-' : '');
  const a = Math.abs(v);
  if (a >= 1_000_000) return `${sign}$${(a / 1_000_000).toFixed(2).replace(/\.?0+$/, '')}M`;
  if (a >= 1000) return `${sign}$${(a / 1000).toFixed(a >= 10000 ? 0 : 1)}K`;
  return `${sign}$${Math.round(a)}`;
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

function cellBg(val: number, maxAbs: number): string {
  if (!(maxAbs > 0) || Math.abs(val) < maxAbs * 0.03) {
    return 'bg-slate-900/90 border-slate-800 text-slate-300';
  }
  const r = val / maxAbs;
  if (r >= 0.55) return 'bg-emerald-900/75 border-emerald-500/60 text-emerald-100';
  if (r >= 0.2) return 'bg-emerald-950/80 border-emerald-700/50 text-emerald-200';
  if (r > 0) return 'bg-emerald-950/40 border-emerald-900/50 text-emerald-300';
  if (r <= -0.55) return 'bg-rose-900/75 border-rose-500/60 text-rose-100';
  if (r <= -0.2) return 'bg-rose-950/80 border-rose-700/50 text-rose-200';
  return 'bg-rose-950/40 border-rose-900/50 text-rose-300';
}

function VenueBookMapCard({
  venueData,
  homeTeam,
  awayTeam,
  perspective,
}: {
  venueData: VenueReplaySummary;
  homeTeam: string;
  awayTeam: string;
  perspective: 'TAKER' | 'MAKER';
}) {
  const [showMarkets, setShowMarkets] = useState(false);
  const mult = perspective === 'TAKER' ? 1 : -1;
  const roleLabel =
    perspective === 'TAKER'
      ? 'Bên Taker (Tiền chủ động đã vào)'
      : 'Phía đối ứng (Maker / Sổ sàn — đối xứng ngược)';

  const maxAbs = useMemo(() => {
    let mx = 0;
    for (const row of venueData.heatmap6x6) {
      for (const c of row) {
        if (Math.abs(c.takerPl) > mx) mx = Math.abs(c.takerPl);
      }
    }
    return mx;
  }, [venueData.heatmap6x6]);

  if (!venueData.hasData) {
    return (
      <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5 text-xs text-slate-400">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-200">{venueData.venue} (Nguồn riêng · USD)</h3>
          <span className="rounded bg-slate-800 px-2 py-0.5 text-[11px]">Không có lệnh trước trận</span>
        </div>
        <p className="mt-2">
          Trận này không khớp hoặc chưa có thanh khoản trước giờ bóng lăn trên {venueData.venue}.
        </p>
      </section>
    );
  }

  const evVal = venueData.expectedTakerPl * mult;
  const evPct = venueData.expectedTakerEvPct * mult;
  const actualVal = venueData.actualTakerPl !== null ? venueData.actualTakerPl * mult : null;
  const topPain = perspective === 'TAKER' ? venueData.top3PainTaker : venueData.top3BestTaker;
  const topBest = perspective === 'TAKER' ? venueData.top3BestTaker : venueData.top3PainTaker;

  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-900/90 p-4 sm:p-5 space-y-4">
      {/* Venue Header */}
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-800 pb-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-extrabold text-white">{venueData.venue}</h3>
            <span className="rounded-md border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[11px] font-bold text-amber-200">
              Tiền trước trận: {fmtUsd(venueData.pregameVolumeUsd)}
            </span>
            <span className="rounded-md bg-slate-800 px-2 py-0.5 text-[11px] text-slate-300">
              {venueData.pregameTrades.toLocaleString()} lệnh pregame
              {venueData.liveTradesSkipped > 0 ? ` (đã lọc bỏ ${venueData.liveTradesSkipped} lệnh live)` : ''}
            </span>
            {venueData.partial && (
              <span className="rounded-md border border-amber-500/50 bg-amber-950/60 px-2 py-0.5 text-[11px] font-semibold text-amber-300">
                ⚠️ Đọc một phần (chạm trần trang)
              </span>
            )}
          </div>
          <p className="mt-1 text-xs text-slate-400">
            Góc nhìn: <strong className="text-slate-200">{roleLabel}</strong> · Tỷ trọng:{' '}
            <strong>1X2 {venueData.mixPct.m1x2}%</strong> · <strong>O/U {venueData.mixPct.ou}%</strong>
            {venueData.mixPct.btts > 0 ? ` · BTTS ${venueData.mixPct.btts}%` : ''}
            {venueData.mixPct.other > 0 ? ` · Khác ${venueData.mixPct.other}%` : ''}
            {venueData.maxConcentrationPct !== null && (
              <>
                {' '}·{' '}
                <span className={venueData.concentrationWarn ? 'text-rose-300 font-bold' : 'text-slate-300'}>
                  {venueData.concentrationType === 'wallet' ? 'Ví lớn nhất' : 'Lệnh lớn nhất'}:{' '}
                  {venueData.maxConcentrationPct}%{venueData.concentrationWarn ? ' ⚠️ (>30%)' : ''}
                </span>
              </>
            )}
          </p>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-3">
          <div className="text-[11px] text-slate-400">Kỳ vọng P/L (theo lưới 10×10)</div>
          <div
            className={`mt-0.5 text-lg font-extrabold font-mono ${
              evVal > 0 ? 'text-emerald-300' : evVal < 0 ? 'text-rose-300' : 'text-slate-200'
            }`}
          >
            {fmtUsd(evVal, true)}{' '}
            <span className="text-xs font-normal text-slate-400">
              ({evPct >= 0 ? '+' : ''}
              {evPct.toFixed(2)}% vol)
            </span>
          </div>
        </div>

        <div className="rounded-xl border border-amber-500/35 bg-amber-950/20 p-3">
          <div className="text-[11px] text-amber-300">Kết quả thực tế sau 90 phút</div>
          <div
            className={`mt-0.5 text-lg font-extrabold font-mono ${
              actualVal === null
                ? 'text-slate-400'
                : actualVal > 0
                ? 'text-emerald-300'
                : actualVal < 0
                ? 'text-rose-300'
                : 'text-slate-200'
            }`}
          >
            {actualVal !== null ? fmtUsd(actualVal, true) : 'Chưa có tỷ số'}
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-3">
          <div className="text-[11px] text-slate-400">Tổng hợp theo 1X2 &amp; O/U 2.5</div>
          <div className="mt-1 space-y-0.5 text-[11px] font-mono text-slate-200">
            <div>
              1X2: Chủ{' '}
              <span className={venueData.agg1x2.homePl * mult >= 0 ? 'text-emerald-300' : 'text-rose-300'}>
                {fmtUsd(venueData.agg1x2.homePl * mult, true)}
              </span>{' '}
              · Hòa{' '}
              <span className={venueData.agg1x2.drawPl * mult >= 0 ? 'text-emerald-300' : 'text-rose-300'}>
                {fmtUsd(venueData.agg1x2.drawPl * mult, true)}
              </span>{' '}
              · Khách{' '}
              <span className={venueData.agg1x2.awayPl * mult >= 0 ? 'text-emerald-300' : 'text-rose-300'}>
                {fmtUsd(venueData.agg1x2.awayPl * mult, true)}
              </span>
            </div>
            <div>
              O/U 2.5: Under{' '}
              <span className={venueData.aggOu25.underPl * mult >= 0 ? 'text-emerald-300' : 'text-rose-300'}>
                {fmtUsd(venueData.aggOu25.underPl * mult, true)}
              </span>{' '}
              · Over{' '}
              <span className={venueData.aggOu25.overPl * mult >= 0 ? 'text-emerald-300' : 'text-rose-300'}>
                {fmtUsd(venueData.aggOu25.overPl * mult, true)}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Top 3 Pain & Top 3 Best WITH probabilities */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
        <div className="rounded-xl border border-rose-500/30 bg-rose-950/15 p-3 space-y-1.5">
          <div className="font-bold text-rose-300">
            3 kịch bản đau nhất ({perspective === 'TAKER' ? 'cho tiền đã vào' : 'cho sổ sàn'}) — xác suất ≥ 0.5%
          </div>
          {topPain.map((sc, idx) => (
            <div key={idx} className="flex items-center justify-between rounded bg-slate-950/70 px-2.5 py-1.5">
              <span>
                <strong className="text-white">{sc.label}</strong>{' '}
                <span className="text-slate-400">
                  ({homeTeam} {sc.homeGoals} – {sc.awayGoals} {awayTeam})
                </span>
              </span>
              <span className="font-mono">
                <strong className="text-rose-300">{fmtUsd(sc.takerPl * mult, true)}</strong>{' '}
                <span className="text-slate-400">({sc.probPct}%)</span>
              </span>
            </div>
          ))}
        </div>

        <div className="rounded-xl border border-emerald-500/30 bg-emerald-950/15 p-3 space-y-1.5">
          <div className="font-bold text-emerald-300">
            3 kịch bản có lợi nhất ({perspective === 'TAKER' ? 'cho tiền đã vào' : 'cho sổ sàn'}) — xác suất ≥ 0.5%
          </div>
          {topBest.map((sc, idx) => (
            <div key={idx} className="flex items-center justify-between rounded bg-slate-950/70 px-2.5 py-1.5">
              <span>
                <strong className="text-white">{sc.label}</strong>{' '}
                <span className="text-slate-400">
                  ({homeTeam} {sc.homeGoals} – {sc.awayGoals} {awayTeam})
                </span>
              </span>
              <span className="font-mono">
                <strong className="text-emerald-300">{fmtUsd(sc.takerPl * mult, true)}</strong>{' '}
                <span className="text-slate-400">({sc.probPct}%)</span>
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* 6x6 Score Matrix Heatmap (Backed by full 10x10 Vector Engine) */}
      <div>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-bold text-slate-200">
            Ma trận P/L theo tỷ số (Hàng = {homeTeam} · Cột = {awayTeam} · Lưới nền 0–9, gộp hiển thị 5+)
          </span>
          <span className="text-[11px] text-slate-400">
            🟢 Lời · 🔴 Lỗ · Khung vàng = Tỷ số thật 90&apos;
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-separate border-spacing-1 text-center text-xs">
            <thead>
              <tr>
                <th className="w-20 rounded bg-slate-950 px-2 py-1.5 text-[10px] text-slate-400">
                  Chủ \ Khách
                </th>
                {['0', '1', '2', '3', '4', '5+'].map((col) => (
                  <th key={col} className="rounded bg-slate-950 px-2 py-1.5 text-[11px] font-bold text-slate-300">
                    {col} bàn
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {venueData.heatmap6x6.map((row, ri) => (
                <tr key={ri}>
                  <td className="rounded bg-slate-950 px-2 py-2 text-[11px] font-bold text-slate-300">
                    {ri < 5 ? `${ri} bàn` : '5+ bàn'}
                  </td>
                  {row.map((cell) => {
                    const plVal = cell.takerPl * mult;
                    return (
                      <td
                        key={`${cell.hIdx}-${cell.aIdx}`}
                        title={`${homeTeam} ${cell.hLabel}–${cell.aLabel} ${awayTeam} | P/L: ${fmtUsd(plVal, true)} | Xác suất: ${cell.probPct}%`}
                        className={`rounded-lg border px-1.5 py-2 transition ${cellBg(plVal, maxAbs)} ${
                          cell.isActual ? 'ring-2 ring-amber-400 ring-offset-1 ring-offset-slate-950' : ''
                        }`}
                      >
                        <div className="flex items-center justify-between text-[10px] opacity-75">
                          <span>
                            {cell.hLabel}–{cell.aLabel}
                          </span>
                          <span>{cell.probPct}%</span>
                        </div>
                        <div className="mt-0.5 font-mono text-xs font-extrabold">
                          {fmtUsd(plVal, true)}
                        </div>
                        {cell.isActual && (
                          <div className="mt-0.5 text-[9px] font-bold uppercase text-amber-300">
                            ★ Thực tế
                          </div>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Expandable Parsed Markets */}
      <div className="border-t border-slate-800 pt-2.5">
        <button
          type="button"
          onClick={() => setShowMarkets((v) => !v)}
          className="text-xs font-semibold text-sky-300 hover:text-sky-200"
        >
          {showMarkets ? '▾ Ẩn' : '▸ Xem'} chi tiết {venueData.markets.length} thị trường con đã vector hóa
        </button>
        {showMarkets && (
          <div className="mt-2 space-y-1.5 text-[11px]">
            {venueData.markets.map((mk) => (
              <div
                key={mk.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/80 px-3 py-2"
              >
                <div className="min-w-0">
                  <span className="mr-1.5 rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-amber-300">
                    {mk.kind} {mk.target}
                    {mk.line !== null ? ` ${mk.line}` : ''}
                  </span>
                  <span className="text-slate-200">{mk.title}</span>
                </div>
                <div className="font-mono text-slate-300">
                  Vol {fmtUsd(mk.pregameVolumeUsd)} · Ròng Y:{mk.netYesShares} / N:{mk.netNoShares} · Giá đóng{' '}
                  {mk.closingProb !== null ? `${Math.round(mk.closingProb * 100)}%` : '—'}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

export function AdminSoccerReplay() {
  const [days, setDays] = useState<number>(5);
  const [leagueFilter, setLeagueFilter] = useState<string>('ALL');
  const [candidates, setCandidates] = useState<CandidateMatch[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [listError, setListError] = useState('');

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [replay, setReplay] = useState<ReplayResponse | null>(null);
  const [loadingReplay, setLoadingReplay] = useState(false);
  const [replayError, setReplayError] = useState('');
  const [perspective, setPerspective] = useState<'TAKER' | 'MAKER'>('TAKER');

  const loadCandidates = useCallback(async (d: number) => {
    setLoadingList(true);
    setListError('');
    try {
      const res = await fetch(`/api/admin/soccer-replay?days=${d}`, { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setListError(data.error || `Lỗi tải danh sách (${res.status})`);
      } else {
        setCandidates(Array.isArray(data.matches) ? data.matches : []);
      }
    } catch (e: unknown) {
      setListError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoadingList(false);
    }
  }, []);

  useEffect(() => {
    void loadCandidates(days);
  }, [days, loadCandidates]);

  const runReplay = async (match: CandidateMatch) => {
    setSelectedId(match.id);
    setLoadingReplay(true);
    setReplayError('');
    try {
      const res = await fetch('/api/admin/soccer-replay', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ match }),
      });
      const data = (await res.json()) as ReplayResponse & { error?: string };
      if (!res.ok || !data.ok) {
        setReplayError(data.error || `Lỗi replay trận (${res.status})`);
      } else {
        setReplay(data);
      }
    } catch (e: unknown) {
      setReplayError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoadingReplay(false);
    }
  };

  const leagues = useMemo(() => {
    const set = new Set<string>();
    candidates.forEach((c) => {
      if (c.league) set.add(c.league);
    });
    return ['ALL', ...Array.from(set).sort()];
  }, [candidates]);

  const filteredCandidates = useMemo(() => {
    if (leagueFilter === 'ALL') return candidates;
    return candidates.filter((c) => c.league === leagueFilter);
  }, [candidates, leagueFilter]);

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 px-4 py-5 sm:px-6">
      <div className="max-w-7xl mx-auto space-y-5">
        {/* Top Header */}
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
          <div>
            <p className="text-[11px] uppercase tracking-wider font-semibold text-amber-400">
              Sir Handicap · Phòng Lab Admin (Không ghi DB · 0 credit OddsPapi)
            </p>
            <h1 className="text-xl sm:text-2xl font-extrabold text-white">
              Replay Book Map Bóng Đá — Mô Phỏng Vector Tỷ Số 10×10 (Polymarket | Kalshi)
            </h1>
            <p className="mt-0.5 text-xs text-slate-400">
              Lọc cứng giao dịch trước giờ bóng lăn · Tính vị thế ròng taker · Tách riêng từng sàn (không cộng gộp đô la giữa các nguồn)
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <Link
              href="/admin/soccer-audit"
              className="rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 font-semibold text-emerald-200 hover:bg-emerald-500/25"
            >
              Pha 1 Bóng đá
            </Link>
            <Link
              href="/admin/sim"
              className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-slate-300 hover:border-slate-500"
            >
              NBA Sim
            </Link>
            <Link
              href="/admin"
              className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-slate-300 hover:border-slate-500"
            >
              Admin Hub
            </Link>
            <Link
              href="/"
              className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-slate-300 hover:border-slate-500"
            >
              Trang chủ
            </Link>
          </div>
        </header>

        {/* Controls */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/70 px-4 py-3">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-slate-400 font-semibold">Khoảng quét quá khứ:</span>
            {[3, 5, 7].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setDays(d)}
                className={`rounded-lg px-3 py-1.5 font-bold transition ${
                  days === d
                    ? 'bg-amber-400 text-slate-950'
                    : 'border border-slate-700 bg-slate-950 text-slate-300 hover:border-slate-500'
                }`}
              >
                {d} ngày gần nhất
              </button>
            ))}

            <select
              value={leagueFilter}
              onChange={(e) => setLeagueFilter(e.target.value)}
              className="ml-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-200 focus:border-amber-400 focus:outline-none"
            >
              {leagues.map((lg) => (
                <option key={lg} value={lg}>
                  {lg === 'ALL' ? `Tất cả giải (${candidates.length})` : lg}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => void loadCandidates(days)}
              disabled={loadingList}
              className="rounded-lg border border-sky-500/40 bg-sky-500/15 px-3 py-1.5 font-semibold text-sky-200 hover:bg-sky-500/25 disabled:opacity-50"
            >
              {loadingList ? 'Đang tải...' : 'Tải lại danh sách'}
            </button>
          </div>

          <div className="inline-flex rounded-lg border border-slate-700 bg-slate-950 p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setPerspective('TAKER')}
              className={`rounded-md px-3 py-1 font-bold transition ${
                perspective === 'TAKER' ? 'bg-amber-400 text-slate-950' : 'text-slate-300 hover:text-white'
              }`}
            >
              Góc nhìn Taker (Tiền vào)
            </button>
            <button
              type="button"
              onClick={() => setPerspective('MAKER')}
              className={`rounded-md px-3 py-1 font-bold transition ${
                perspective === 'MAKER' ? 'bg-amber-400 text-slate-950' : 'text-slate-300 hover:text-white'
              }`}
            >
              Góc nhìn Maker (Sổ sàn)
            </button>
          </div>
        </div>

        {listError && (
          <div className="rounded-xl border border-rose-700/70 bg-rose-950/60 p-3 text-xs text-rose-200">
            {listError}
          </div>
        )}

        {/* Main 2-Column Desktop Layout */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left: Weekend Match List */}
          <aside className="lg:col-span-4 rounded-2xl border border-slate-800 bg-slate-900/75 p-3 space-y-2 max-h-[82vh] overflow-y-auto">
            <div className="flex items-center justify-between px-1 pb-1 text-xs text-slate-400">
              <span className="font-bold text-slate-200">Trận cuối tuần ({filteredCandidates.length})</span>
              <span>Bấm chọn trận để chạy Vector</span>
            </div>

            {loadingList ? (
              <p className="py-10 text-center text-xs text-slate-400">
                Đang quét danh sách trận từ Polymarket + Kalshi + ESPN...
              </p>
            ) : filteredCandidates.length === 0 ? (
              <p className="py-10 text-center text-xs text-slate-400">
                Không tìm thấy trận đã đá trong {days} ngày gần nhất. Hãy thử chọn 7 ngày.
              </p>
            ) : (
              filteredCandidates.map((m) => {
                const active = selectedId === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => void runReplay(m)}
                    className={`w-full text-left rounded-xl border p-3 transition ${
                      active
                        ? 'border-amber-400 bg-amber-500/10'
                        : 'border-slate-800 bg-slate-950/70 hover:border-slate-600'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400">
                      <span className="font-semibold text-slate-300">{m.league}</span>
                      <span>{fmtKoVn(m.kickoffIso)} +07</span>
                    </div>
                    <div className="mt-1 flex items-center justify-between gap-2">
                      <span className="text-sm font-bold text-white">{m.title}</span>
                      {m.actualScore && (
                        <span className="shrink-0 rounded bg-emerald-500/20 px-2 py-0.5 font-mono text-xs font-bold text-emerald-300">
                          {m.actualScore.home}–{m.actualScore.away}
                        </span>
                      )}
                    </div>
                    <div className="mt-1.5 flex flex-wrap gap-1.5 text-[11px] font-mono">
                      <span className="rounded bg-indigo-500/15 px-1.5 py-0.5 text-indigo-200 border border-indigo-500/30">
                        Poly {fmtUsd(m.polyVolumeUsd)} ({m.polyMarketCount} kèo)
                      </span>
                      {m.kalshiVolumeUsd > 0 && (
                        <span className="rounded bg-teal-500/15 px-1.5 py-0.5 text-teal-200 border border-teal-500/30">
                          Kalshi {fmtUsd(m.kalshiVolumeUsd)} ({m.kalshiMarketCount} kèo)
                        </span>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </aside>

          {/* Right: Interactive Book Map Replay */}
          <main className="lg:col-span-8 space-y-4">
            {loadingReplay && (
              <div className="rounded-2xl border border-amber-500/40 bg-slate-900/90 p-10 text-center space-y-2">
                <p className="text-sm font-bold text-amber-300">
                  Đang kéo lịch sử giao dịch trước trận &amp; dựng lưới vector tỷ số 10×10...
                </p>
                <p className="text-xs text-slate-400">
                  Thường mất 3–8 giây tùy độ dày lệnh khớp trên Polymarket và Kalshi.
                </p>
              </div>
            )}

            {replayError && !loadingReplay && (
              <div className="rounded-xl border border-rose-700/70 bg-rose-950/60 p-4 text-xs text-rose-200">
                {replayError}
              </div>
            )}

            {!loadingReplay && !replay && !replayError && (
              <div className="rounded-2xl border border-dashed border-slate-800 bg-slate-900/40 p-12 text-center space-y-2">
                <p className="text-base font-bold text-slate-200">
                  Chọn một trận cuối tuần ở cột bên trái để xem Book Map mô phỏng
                </p>
                <p className="text-xs text-slate-400">
                  Gợi ý: chọn các trận có cả thẻ <strong>Poly</strong> và <strong>Kalshi</strong> để so sánh trực tiếp 2 nguồn đặt cạnh nhau.
                </p>
              </div>
            )}

            {!loadingReplay && replay && (
              <>
                {/* Match & Dixon-Coles Header */}
                <div className="rounded-2xl border border-amber-500/35 bg-slate-900/95 p-4 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-xs text-slate-400">
                        {replay.match.league} · {fmtKoVn(replay.match.kickoffIso)} +07
                      </div>
                      <h2 className="text-lg sm:text-xl font-extrabold text-white">
                        {replay.match.homeTeam} vs {replay.match.awayTeam}
                      </h2>
                    </div>
                    {replay.match.actualScore && (
                      <div className="rounded-xl border border-amber-400/50 bg-amber-500/15 px-3.5 py-2 text-right">
                        <div className="text-[10px] uppercase tracking-wider text-amber-300 font-bold">
                          Kết quả thật ({replay.match.actualScore.status})
                        </div>
                        <div className="font-mono text-xl font-black text-white">
                          {replay.match.actualScore.home} – {replay.match.actualScore.away}
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-300 border-t border-slate-800 pt-2">
                    <span>
                      <strong>Xác suất đóng cửa (1/X/2):</strong> {replay.model.pH}% / {replay.model.pX}% / {replay.model.pA}%
                    </span>
                    <span>
                      <strong>Over 2.5:</strong> {replay.model.pO25}%
                    </span>
                    <span className="font-mono text-slate-400">
                      Dixon-Coles: λH={replay.model.lambdaHome} · λA={replay.model.lambdaAway} · ρ={replay.model.rho}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-400">{replay.model.sourceNote}</div>
                </div>

                {/* Source 1: Polymarket */}
                <VenueBookMapCard
                  venueData={replay.polymarket}
                  homeTeam={replay.match.homeTeam}
                  awayTeam={replay.match.awayTeam}
                  perspective={perspective}
                />

                {/* Source 2: Kalshi (strictly separate!) */}
                <VenueBookMapCard
                  venueData={replay.kalshi}
                  homeTeam={replay.match.homeTeam}
                  awayTeam={replay.match.awayTeam}
                  perspective={perspective}
                />
              </>
            )}
          </main>
        </div>
      </div>
    </div>
  );
}
