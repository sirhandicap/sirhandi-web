'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  fmtAhLine,
  projectAhOuBookMap,
  type ScoreGrid10,
  type VenueReplaySummary,
} from '@/lib/soccerVectorEngine';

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
    fairAhHome: number;
    fairOuLine: number;
    probGrid10: ScoreGrid10;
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
  if (!(maxAbs > 0) || Math.abs(val) < maxAbs * 0.04) {
    return 'bg-slate-900/90 border-slate-800 text-slate-200';
  }
  const r = val / maxAbs;
  if (r >= 0.45) return 'bg-emerald-900/65 border-emerald-500/60 text-emerald-100';
  if (r > 0) return 'bg-emerald-950/70 border-emerald-700/50 text-emerald-200';
  if (r <= -0.45) return 'bg-rose-900/65 border-rose-500/60 text-rose-100';
  return 'bg-rose-950/70 border-rose-700/50 text-rose-200';
}

function VenueBookMapCard({
  venueData,
  probGrid10,
  homeTeam,
  awayTeam,
  ahHome,
  ouLine,
  actualScore,
  perspective,
}: {
  venueData: VenueReplaySummary;
  probGrid10: ScoreGrid10;
  homeTeam: string;
  awayTeam: string;
  ahHome: number;
  ouLine: number;
  actualScore: { home: number; away: number } | null;
  perspective: 'MAKER' | 'TAKER';
}) {
  const [showMarkets, setShowMarkets] = useState(false);
  // MAKER (Nhà cái / Sổ sàn) = -1 * Taker P/L; TAKER (Tiền chủ động vào) = +1 * Taker P/L
  const mult = perspective === 'MAKER' ? -1 : 1;
  const roleLabel =
    perspective === 'MAKER'
      ? 'Nhà cái / Sổ sàn (Maker)'
      : 'Tiền chủ động vào (Taker)';

  const proj = useMemo(
    () =>
      projectAhOuBookMap(
        venueData.plGrid10,
        probGrid10,
        homeTeam,
        awayTeam,
        ahHome,
        ouLine,
        actualScore
      ),
    [venueData.plGrid10, probGrid10, homeTeam, awayTeam, ahHome, ouLine, actualScore]
  );

  const maxCellAbs = useMemo(() => {
    let mx = 0;
    for (const row of proj.cells) {
      for (const c of row) {
        if (Math.abs(c.takerPl) > mx) mx = Math.abs(c.takerPl);
      }
    }
    return mx;
  }, [proj.cells]);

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

  const ahHomePl = proj.ahHomeTakerPl * mult;
  const ahAwayPl = proj.ahAwayTakerPl * mult;
  const ouUnderPl = proj.ouUnderTakerPl * mult;
  const ouOverPl = proj.ouOverTakerPl * mult;

  const ahBestLabel =
    Math.abs(ahHomePl - ahAwayPl) < venueData.pregameVolumeUsd * 0.02
      ? 'Cân bằng'
      : ahHomePl > ahAwayPl
      ? `${homeTeam} ${fmtAhLine(ahHome)} (${fmtUsd(ahHomePl, true)})`
      : `${awayTeam} ${fmtAhLine(-ahHome)} (${fmtUsd(ahAwayPl, true)})`;

  const ouBestLabel =
    Math.abs(ouUnderPl - ouOverPl) < venueData.pregameVolumeUsd * 0.02
      ? 'Cân bằng'
      : ouUnderPl > ouOverPl
      ? `Under ${ouLine} (${fmtUsd(ouUnderPl, true)})`
      : `Over ${ouLine} (${fmtUsd(ouOverPl, true)})`;

  const topPain = perspective === 'MAKER' ? venueData.top3BestTaker : venueData.top3PainTaker;
  const topBest = perspective === 'MAKER' ? venueData.top3PainTaker : venueData.top3BestTaker;

  // Find best & worst cells in AH x O/U matrix (with prob >= 1%)
  let bestCellKey = '';
  let worstCellKey = '';
  let bestCellVal = -Infinity;
  let worstCellVal = Infinity;
  for (const row of proj.cells) {
    for (const c of row) {
      if (c.probPct < 1.0) continue;
      const v = c.takerPl * mult;
      const k = `${c.rowId}|${c.colId}`;
      if (v > bestCellVal) { bestCellVal = v; bestCellKey = k; }
      if (v < worstCellVal) { worstCellVal = v; worstCellKey = k; }
    }
  }

  const missing1x2Warn = venueData.mixPct.m1x2 === 0 && venueData.partial;

  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-900/90 p-4 sm:p-5 space-y-4">
      {/* Venue Header */}
      <div className="border-b border-slate-800 pb-3 space-y-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-base font-extrabold text-white">{venueData.venue}</h3>
          <span className="rounded-md border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[11px] font-bold text-amber-200">
            Tiền trước trận: {fmtUsd(venueData.pregameVolumeUsd)}
          </span>
          <span className="rounded-md bg-slate-800 px-2 py-0.5 text-[11px] text-slate-300">
            {venueData.pregameTrades.toLocaleString()} lệnh pregame
            {venueData.liveTradesSkipped > 0 ? ` (đã lọc bỏ ${venueData.liveTradesSkipped.toLocaleString()} lệnh live)` : ''}
          </span>
          {venueData.partial && (
            <span className="rounded-md border border-amber-500/50 bg-amber-950/60 px-2 py-0.5 text-[11px] font-semibold text-amber-300">
              ⚠️ Đọc một phần (lệnh live quá dày)
            </span>
          )}
        </div>

        <p className="text-xs text-slate-400">
          Góc nhìn: <strong className="text-amber-200">{roleLabel}</strong> · Tỷ trọng:{' '}
          <strong className={venueData.mixPct.m1x2 === 0 ? 'text-rose-300' : 'text-slate-200'}>
            1X2 {venueData.mixPct.m1x2}%
          </strong>{' '}
          · <strong>O/U {venueData.mixPct.ou}%</strong>
          {venueData.mixPct.ah > 0 ? ` · AH ${venueData.mixPct.ah}%` : ''}
          {venueData.mixPct.btts > 0 ? ` · BTTS ${venueData.mixPct.btts}%` : ''}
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

        {missing1x2Warn && (
          <div className="rounded-lg border border-amber-500/40 bg-amber-950/40 px-3 py-1.5 text-[11px] text-amber-200">
            ⚠️ Kèo 1X2 trận này có lượng giao dịch live quá lớn nên chạm trần kéo lùi — số liệu dưới đây chủ yếu phản ánh sổ O/U.
          </div>
        )}
      </div>

      {/* Block 1: 3 Core Summary Cards (Exact focus on AH & O/U profit + Actual 90') */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {/* Card 1: Phe Nhà cái lời */}
        <div className="rounded-xl border border-emerald-500/35 bg-emerald-950/20 p-3.5 space-y-1.5">
          <div className="text-[11px] font-bold uppercase tracking-wide text-emerald-300">
            {perspective === 'MAKER' ? 'Phe Nhà cái lời nhiều nhất' : 'Phe Tiền vào lời nhiều nhất'}
          </div>
          <div className="text-xs text-slate-200">
            <span className="text-slate-400">Kèo chấp:</span>{' '}
            <strong className="text-amber-300">{ahBestLabel}</strong>
          </div>
          <div className="text-xs text-slate-200">
            <span className="text-slate-400">Tài / Xỉu:</span>{' '}
            <strong className="text-sky-300">{ouBestLabel}</strong>
          </div>
        </div>

        {/* Card 2: Thực tế 90' & Kỳ vọng */}
        <div className="rounded-xl border border-amber-500/35 bg-amber-950/20 p-3.5">
          <div className="text-[11px] font-bold uppercase tracking-wide text-amber-300">
            Kết quả thực tế sau 90 phút
          </div>
          <div
            className={`mt-1 text-xl font-extrabold font-mono ${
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
          <div className="mt-1 text-[11px] text-slate-400 font-mono">
            Kỳ vọng P/L:{' '}
            <span className={evVal >= 0 ? 'text-emerald-300' : 'text-rose-300'}>
              {fmtUsd(evVal, true)} ({evPct >= 0 ? '+' : ''}{evPct.toFixed(2)}%)
            </span>
          </div>
        </div>

        {/* Card 3: Tổng hợp Kèo chấp, O/U & 1X2 */}
        <div className="rounded-xl border border-slate-800 bg-slate-950/85 p-3.5 space-y-1">
          <div className="text-[11px] font-bold uppercase tracking-wide text-slate-400">
            Tổng hợp theo Kèo chấp · O/U · 1X2
          </div>
          <div className="text-xs font-mono text-slate-200">
            Chấp ({fmtAhLine(ahHome)}): Chủ{' '}
            <span className={ahHomePl >= 0 ? 'text-emerald-300 font-bold' : 'text-rose-300 font-bold'}>
              {fmtUsd(ahHomePl, true)}
            </span>{' '}
            · Khách{' '}
            <span className={ahAwayPl >= 0 ? 'text-emerald-300 font-bold' : 'text-rose-300 font-bold'}>
              {fmtUsd(ahAwayPl, true)}
            </span>
          </div>
          <div className="text-xs font-mono text-slate-200">
            O/U {ouLine}: Under{' '}
            <span className={ouUnderPl >= 0 ? 'text-emerald-300 font-bold' : 'text-rose-300 font-bold'}>
              {fmtUsd(ouUnderPl, true)}
            </span>{' '}
            · Over{' '}
            <span className={ouOverPl >= 0 ? 'text-emerald-300 font-bold' : 'text-rose-300 font-bold'}>
              {fmtUsd(ouOverPl, true)}
            </span>
          </div>
          <div className="text-[11px] font-mono text-slate-400">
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
        </div>
      </div>

      {/* Block 2: Compact Kèo chấp x Tài / Xỉu Book Map (Replaces 6x6 score clutter!) */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-bold text-slate-200">
            Ma trận lời / lỗ theo Kèo chấp ({homeTeam} {fmtAhLine(ahHome)}) × Tài/Xỉu ({ouLine})
          </span>
          <span className="text-[11px] text-slate-400">
            🟢 {perspective === 'MAKER' ? 'Nhà cái lời' : 'Taker lời'} · 🔴{' '}
            {perspective === 'MAKER' ? 'Nhà cái lỗ' : 'Taker lỗ'} · Viền vàng = Thực tế 90&apos;
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-separate border-spacing-1.5 text-center text-xs">
            <thead>
              <tr>
                <th className="w-44 rounded-xl bg-slate-950 px-3 py-2 text-left text-[11px] text-slate-400">
                  Kèo chấp \ Tài Xỉu
                </th>
                {proj.cols.map((col) => {
                  const colPl = col.takerPl * mult;
                  return (
                    <th
                      key={col.id}
                      className={`rounded-xl border px-3 py-2 ${
                        colPl >= 0
                          ? 'border-emerald-600/45 bg-emerald-950/35'
                          : 'border-rose-600/45 bg-rose-950/35'
                      }`}
                    >
                      <div className="text-xs font-bold text-white">
                        {col.label} <span className="font-normal text-slate-400">({col.probPct}%)</span>
                      </div>
                      <div className="text-[10px] text-slate-400">{col.subLabel}</div>
                      <div
                        className={`mt-0.5 font-mono text-xs font-extrabold ${
                          colPl >= 0 ? 'text-emerald-300' : 'text-rose-300'
                        }`}
                      >
                        {fmtUsd(colPl, true)}
                      </div>
                    </th>
                  );
                })}
                <th className="w-32 rounded-xl border border-slate-800 bg-slate-950 px-2.5 py-2 text-[11px] text-slate-400">
                  Tổng hàng
                  <div className="text-[10px] font-normal">(bất kể O/U)</div>
                </th>
              </tr>
            </thead>
            <tbody>
              {proj.rows.map((row, ri) => {
                const rowPl = row.takerPl * mult;
                return (
                  <tr key={row.id}>
                    <td className="rounded-xl border border-slate-800 bg-slate-950 px-3 py-2.5 text-left">
                      <div className="font-bold text-white">
                        {row.label}{' '}
                        <span className="font-normal text-slate-400 text-[11px]">({row.probPct}%)</span>
                      </div>
                      <div className="text-[10px] text-slate-400">{row.subLabel}</div>
                    </td>

                    {proj.cells[ri].map((cell) => {
                      const val = cell.takerPl * mult;
                      const minV = Math.min(cell.minTakerPl * mult, cell.maxTakerPl * mult);
                      const maxV = Math.max(cell.minTakerPl * mult, cell.maxTakerPl * mult);
                      const key = `${cell.rowId}|${cell.colId}`;
                      const isBest = key === bestCellKey;
                      const isWorst = key === worstCellKey;

                      return (
                        <td
                          key={key}
                          className={`rounded-xl border px-3 py-2.5 transition ${cellBg(val, maxCellAbs)} ${
                            cell.isActual
                              ? 'ring-2 ring-amber-400 ring-offset-1 ring-offset-slate-950'
                              : ''
                          }`}
                        >
                          <div className="flex items-center justify-between text-[10px] opacity-80">
                            <span>XS {cell.probPct}%</span>
                            {isBest && (
                              <span className="rounded bg-emerald-400/20 px-1.5 py-0.5 text-[9px] font-bold text-emerald-200">
                                {perspective === 'MAKER' ? 'LỜI NHẤT' : 'TỐT NHẤT'}
                              </span>
                            )}
                            {isWorst && !isBest && (
                              <span className="rounded bg-rose-400/20 px-1.5 py-0.5 text-[9px] font-bold text-rose-200">
                                {perspective === 'MAKER' ? 'SỢ NHẤT' : 'ĐAU NHẤT'}
                              </span>
                            )}
                          </div>
                          <div className="mt-1 font-mono text-base font-black">
                            {fmtUsd(val, true)}
                          </div>
                          {Math.abs(maxV - minV) >= 2000 && (
                            <div className="mt-0.5 font-mono text-[10px] opacity-75">
                              {fmtUsd(minV, true)} → {fmtUsd(maxV, true)}
                            </div>
                          )}
                          {cell.isActual && (
                            <div className="mt-1 text-[10px] font-bold uppercase text-amber-300">
                              ★ Thực tế 90&apos;
                            </div>
                          )}
                        </td>
                      );
                    })}

                    <td
                      className={`rounded-xl border px-2.5 py-2.5 font-mono ${
                        rowPl >= 0
                          ? 'border-emerald-700/50 bg-emerald-950/40 text-emerald-200'
                          : 'border-rose-700/50 bg-rose-950/40 text-rose-200'
                      }`}
                    >
                      <div className="text-sm font-extrabold">{fmtUsd(rowPl, true)}</div>
                      <div className="text-[10px] opacity-75">XS {row.probPct}%</div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Block 3: Top 3 Pain & Top 3 Best Exact Scores (Kept cleanly as requested) */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
        <div className="rounded-xl border border-rose-500/30 bg-rose-950/15 p-3 space-y-1.5">
          <div className="font-bold text-rose-300">
            3 kịch bản đau nhất ({perspective === 'MAKER' ? 'cho Nhà cái' : 'cho tiền đã vào'}) — xác suất ≥ 0.5%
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
            3 kịch bản có lợi nhất ({perspective === 'MAKER' ? 'cho Nhà cái' : 'cho tiền đã vào'}) — xác suất ≥ 0.5%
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
                  Vol {fmtUsd(mk.pregameVolumeUsd)} · {mk.pregameTrades} pre / {mk.liveTradesSkipped} live · Giá đóng{' '}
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

  // Default to MAKER (Nhà cái / Sổ sàn) as requested
  const [perspective, setPerspective] = useState<'MAKER' | 'TAKER'>('MAKER');
  const [ahHome, setAhHome] = useState<number>(-0.5);
  const [ouLine, setOuLine] = useState<number>(2.5);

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
        setAhHome(data.model.fairAhHome);
        setOuLine(data.model.fairOuLine);
      }
    } catch (e: unknown) {
      setReplayError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoadingReplay(false);
    }
  };

  const stepAh = (delta: number) => {
    setAhHome((prev) => Math.max(-3.0, Math.min(3.0, Math.round((prev + delta) * 4) / 4)));
  };

  const stepOu = (delta: number) => {
    setOuLine((prev) => Math.max(1.5, Math.min(4.5, Math.round((prev + delta) * 4) / 4)));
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
              Replay Book Map Bóng Đá — Kèo Chấp (AH) &amp; Tài / Xỉu (O/U)
            </h1>
            <p className="mt-0.5 text-xs text-slate-400">
              Chiếu vector tỷ số 10×10 trực tiếp lên mức chấp &amp; mốc Tài/Xỉu của trận · Tách riêng từng sàn (Polymarket | Kalshi)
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
            <span className="text-slate-400 font-semibold">Quét quá khứ:</span>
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
                {d} ngày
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
              {loadingList ? 'Đang tải...' : 'Tải lại'}
            </button>
          </div>

          <div className="inline-flex rounded-lg border border-slate-700 bg-slate-950 p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setPerspective('MAKER')}
              className={`rounded-md px-3 py-1 font-bold transition ${
                perspective === 'MAKER' ? 'bg-amber-400 text-slate-950' : 'text-slate-300 hover:text-white'
              }`}
            >
              Góc nhìn Nhà cái (Sổ sàn)
            </button>
            <button
              type="button"
              onClick={() => setPerspective('TAKER')}
              className={`rounded-md px-3 py-1 font-bold transition ${
                perspective === 'TAKER' ? 'bg-amber-400 text-slate-950' : 'text-slate-300 hover:text-white'
              }`}
            >
              Góc nhìn Tiền vào (Taker)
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
              <span>Bấm chọn trận</span>
            </div>

            {loadingList ? (
              <p className="py-10 text-center text-xs text-slate-400">
                Đang quét trận từ Polymarket + Kalshi + ESPN...
              </p>
            ) : filteredCandidates.length === 0 ? (
              <p className="py-10 text-center text-xs text-slate-400">
                Không tìm thấy trận đã đá trong {days} ngày gần nhất.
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

          {/* Right: Clean AH & O/U Book Map Replay */}
          <main className="lg:col-span-8 space-y-4">
            {loadingReplay && (
              <div className="rounded-2xl border border-amber-500/40 bg-slate-900/90 p-10 text-center space-y-2">
                <p className="text-sm font-bold text-amber-300">
                  Đang kéo sâu lệnh trước trận (lọc sạch lệnh live) &amp; tính Book Map Kèo chấp / O/U...
                </p>
                <p className="text-xs text-slate-400">
                  Trận lớn có nhiều lệnh live có thể mất 8–15 giây để lùi qua toàn bộ lệnh in-play.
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
                  Chọn một trận cuối tuần bên trái để xem Book Map Kèo chấp &amp; Tài/Xỉu
                </p>
                <p className="text-xs text-slate-400">
                  Hệ thống tự suy ra mức chấp chính và mốc Tài/Xỉu chính từ giá đóng cửa, đồng thời cho phép bạn bấm +/- 0.25 để thử đúng kèo nhà cái của bạn.
                </p>
              </div>
            )}

            {!loadingReplay && replay && (
              <>
                {/* Match Header + Interactive AH / O/U Line Selector */}
                <div className="rounded-2xl border border-amber-500/35 bg-slate-900/95 p-4 space-y-3">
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

                  {/* Interactive Line Switcher (0ms recalculation) */}
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/85 px-3.5 py-2.5 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-slate-300">Mức chấp ({replay.match.homeTeam}):</span>
                      <button
                        type="button"
                        onClick={() => stepAh(-0.25)}
                        className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 font-mono font-bold text-slate-200 hover:border-amber-400"
                      >
                        -0.25
                      </button>
                      <span className="min-w-[60px] text-center rounded-md bg-amber-500/20 border border-amber-400/45 px-2.5 py-0.5 font-mono font-extrabold text-amber-200">
                        {fmtAhLine(ahHome)}
                      </span>
                      <button
                        type="button"
                        onClick={() => stepAh(0.25)}
                        className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 font-mono font-bold text-slate-200 hover:border-amber-400"
                      >
                        +0.25
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-slate-300">Mốc Tài / Xỉu:</span>
                      <button
                        type="button"
                        onClick={() => stepOu(-0.25)}
                        className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 font-mono font-bold text-slate-200 hover:border-sky-400"
                      >
                        -0.25
                      </button>
                      <span className="min-w-[56px] text-center rounded-md bg-sky-500/20 border border-sky-400/45 px-2.5 py-0.5 font-mono font-extrabold text-sky-200">
                        {ouLine}
                      </span>
                      <button
                        type="button"
                        onClick={() => stepOu(0.25)}
                        className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 font-mono font-bold text-slate-200 hover:border-sky-400"
                      >
                        +0.25
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setAhHome(replay.model.fairAhHome);
                        setOuLine(replay.model.fairOuLine);
                      }}
                      className="text-[11px] font-semibold text-slate-400 hover:text-amber-300"
                    >
                      ↺ Về kèo chuẩn ({fmtAhLine(replay.model.fairAhHome)} · {replay.model.fairOuLine})
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-400">
                    <span>
                      XS đóng cửa 1/X/2: <strong className="text-slate-200">{replay.model.pH}% / {replay.model.pX}% / {replay.model.pA}%</strong>
                    </span>
                    <span>
                      Over 2.5: <strong className="text-slate-200">{replay.model.pO25}%</strong>
                    </span>
                    <span>{replay.model.sourceNote}</span>
                  </div>
                </div>

                {/* Source 1: Polymarket */}
                <VenueBookMapCard
                  venueData={replay.polymarket}
                  probGrid10={replay.model.probGrid10}
                  homeTeam={replay.match.homeTeam}
                  awayTeam={replay.match.awayTeam}
                  ahHome={ahHome}
                  ouLine={ouLine}
                  actualScore={replay.match.actualScore}
                  perspective={perspective}
                />

                {/* Source 2: Kalshi */}
                <VenueBookMapCard
                  venueData={replay.kalshi}
                  probGrid10={replay.model.probGrid10}
                  homeTeam={replay.match.homeTeam}
                  awayTeam={replay.match.awayTeam}
                  ahHome={ahHome}
                  ouLine={ouLine}
                  actualScore={replay.match.actualScore}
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
