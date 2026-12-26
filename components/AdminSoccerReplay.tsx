'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { normalizeSoccerLeague } from '@/lib/soccerLeagues';
import {
  blendSoccerVenues,
  DEFAULT_SOCCER_BLEND_WEIGHTS,
  fmtAhLine,
  projectSoccerGrid4x4,
  type BetfairFlowSignals,
  type BlendedSoccerBookMap,
  type ExactScoreScenario,
  type ScoreGrid10,
  type SoccerBlendWeights,
  type SoccerGrid4x4Projection,
  type SoccerSourceName,
  type VenueReplaySummary,
} from '@/lib/soccerVectorEngine';

interface CandidateMatch {
  id: string;
  title: string;
  homeTeam: string;
  awayTeam: string;
  league: string;
  kickoffIso: string;
  isUpcoming?: boolean;
  actualScore: { home: number; away: number; status: string } | null;
  betfairFixtureId?: string | null;
  betfairVolEur?: number;
  betfairSnapCount?: number;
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
    isUpcoming?: boolean;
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
  betfair?: VenueReplaySummary;
  betfairSignals?: BetfairFlowSignals | null;
  polymarket: VenueReplaySummary;
  kalshi: VenueReplaySummary;
}

type FetchMode = 'upcoming' | 'past';
type ViewTab = 'VIP' | 'ADMIN';
type AdminSourceTab = 'BLENDED' | SoccerSourceName;

function fmtUsd(v: number | null | undefined, signed = false): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  const sign = signed ? (v > 0 ? '+' : v < 0 ? '-' : '') : v < 0 ? '-' : '';
  const a = Math.abs(v);
  if (a >= 1_000_000) return `${sign}$${(a / 1_000_000).toFixed(2).replace(/\.?0+$/, '')}M`;
  if (a >= 1000) return `${sign}$${(a / 1000).toFixed(a >= 10000 ? 0 : 1)}K`;
  return `${sign}$${Math.round(a)}`;
}

function fmtEur(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '€0';
  const a = Math.abs(v);
  if (a >= 1_000_000) return `€${(a / 1_000_000).toFixed(2).replace(/\.?0+$/, '')}M`;
  if (a >= 1000) return `€${Math.round(a / 1000)}K`;
  return `€${Math.round(a)}`;
}

function fmtKoVn(iso: string): string {
  try {
    return new Intl.DateTimeFormat('vi-VN', {
      timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit',
      hour: '2-digit', minute: '2-digit', hour12: false,
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function cellBg(housePl: number, maxAbs: number): string {
  if (!(maxAbs > 0) || Math.abs(housePl) < maxAbs * 0.04) return 'bg-slate-900/90 border-slate-800 text-slate-200';
  const r = housePl / maxAbs;
  if (r >= 0.45) return 'bg-emerald-800/75 border-emerald-500/70 text-emerald-50';
  if (r > 0) return 'bg-emerald-950/75 border-emerald-700/55 text-emerald-200';
  if (r <= -0.45) return 'bg-rose-800/75 border-rose-500/70 text-rose-50';
  return 'bg-rose-950/75 border-rose-700/55 text-rose-200';
}

function bannerStyle(val: number): string {
  if (val > 0) return 'border-emerald-500/55 bg-emerald-950/55 text-emerald-200';
  if (val < 0) return 'border-rose-500/55 bg-rose-950/55 text-rose-200';
  return 'border-slate-700 bg-slate-900/80 text-slate-300';
}

function DualForceBar({ title, leftLabel, rightLabel, leftPct }: {
  title?: string; leftLabel: string; rightLabel: string; leftPct: number;
}) {
  const lp = Math.max(5, Math.min(95, Math.round(leftPct)));
  const rp = 100 - lp;
  return (
    <div className="space-y-1.5">
      {title && <div className="text-xs font-bold text-slate-200">{title}</div>}
      <div className="flex items-center justify-between text-[11px] font-semibold">
        <span className="text-sky-300">{leftLabel} {lp}%</span>
        <span className="text-amber-300">{rp}% {rightLabel}</span>
      </div>
      <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-800 flex">
        <div className="h-full bg-gradient-to-r from-sky-500 to-sky-400 transition-all duration-300" style={{ width: `${lp}%` }} />
        <div className="h-full bg-gradient-to-r from-amber-500 to-amber-400 transition-all duration-300" style={{ width: `${rp}%` }} />
      </div>
    </div>
  );
}

function ExactScoreBox({ title, tone, items, homeTeam, awayTeam, hideActualBadge }: {
  title: string;
  tone: 'emerald' | 'rose';
  items: ExactScoreScenario[];
  homeTeam: string;
  awayTeam: string;
  hideActualBadge?: boolean;
}) {
  const boxCls = tone === 'emerald'
    ? 'border-emerald-500/35 bg-emerald-950/20'
    : 'border-rose-500/35 bg-rose-950/20';
  const titleCls = tone === 'emerald' ? 'text-emerald-300' : 'text-rose-300';
  const pillCls = tone === 'emerald'
    ? 'bg-emerald-500/20 text-emerald-200'
    : 'bg-rose-500/20 text-rose-200';
  return (
    <div className={`rounded-xl border p-3.5 space-y-2 ${boxCls}`}>
      <div className={`text-xs font-extrabold uppercase tracking-wider ${titleCls}`}>{title}</div>
      <div className="space-y-1.5">
        {items.map((sc) => (
          <div
            key={`${tone}-${sc.label}`}
            className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs ${
              !hideActualBadge && sc.isActual ? 'border-amber-400 bg-amber-500/15' : 'border-slate-800 bg-slate-950/75'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <span className={`rounded px-2 py-0.5 font-mono text-sm font-black ${pillCls}`}>{sc.label}</span>
              <span className="text-slate-300 truncate">{homeTeam} {sc.homeGoals} – {sc.awayGoals} {awayTeam}</span>
              {!hideActualBadge && sc.isActual && (
                <span className="shrink-0 rounded bg-amber-400 px-1.5 py-0.5 text-[9px] font-black text-slate-950">FT</span>
              )}
            </div>
            <span className={`shrink-0 font-mono text-sm font-black ${sc.housePl >= 0 ? 'text-emerald-300' : 'text-rose-300'}`}>
              {fmtUsd(sc.housePl, true)}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * Thẻ Book Map 4x4 Bóng đá chuẩn NBA/NFL v2.1:
 * - Góc nhìn VIP: Ẩn 100% tên nguồn & không hiện chữ xác suất gây nhiễu.
 */
function SoccerVipBookMapCard({
  match, blended, grid4, ahHome, ouLine, onStepAh, onStepOu, onResetLines,
  fairAhHome, fairOuLine, hideActualBadge, customTitleTag,
}: {
  match: ReplayResponse['match'];
  blended: BlendedSoccerBookMap;
  grid4: SoccerGrid4x4Projection;
  ahHome: number;
  ouLine: number;
  onStepAh: (delta: number) => void;
  onStepOu: (delta: number) => void;
  onResetLines: () => void;
  fairAhHome: number;
  fairOuLine: number;
  hideActualBadge?: boolean;
  customTitleTag?: string;
}) {
  const hb = grid4.headerBoxes;
  const tb = grid4.topBanner;
  const bb = grid4.bottomBanner;
  const fb = blended.flowBars;

  return (
    <section className="rounded-2xl border border-amber-500/35 bg-[#0b1120] p-4 sm:p-5 shadow-2xl space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800/90 pb-3.5">
        <div>
          <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-amber-400">
            <span>SIR HANDICAP · KỊCH BẢN LỜI/LỖ CHỊ CÁI &amp; DÒNG TIỀN</span>
            {customTitleTag && (
              <span className="rounded border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[10px] text-amber-200">
                {customTitleTag}
              </span>
            )}
          </div>
          <h2 className="mt-1 text-xl sm:text-2xl font-extrabold text-white tracking-tight">
            {match.homeTeam} vs {match.awayTeam}
          </h2>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-400">
            <span>{match.league}</span>
            <span>·</span>
            <span>{fmtKoVn(match.kickoffIso)} giờ VN</span>
            <span className="rounded-md border border-slate-700 bg-slate-900 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-200">
              {match.homeTeam} {fmtAhLine(ahHome)} · Tổng {ouLine}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="rounded-xl border border-amber-400/45 bg-amber-500/10 px-3.5 py-1.5 text-right">
            <div className="text-[10px] font-bold uppercase tracking-wider text-amber-300">
              {match.isUpcoming ? 'BÓNG ĐÁ · TRƯỚC TRẬN' : 'BÓNG ĐÁ · CHỐT TRƯỚC TRẬN'}
            </div>
            <div className="font-mono text-base font-black text-amber-200">
              {fmtUsd(blended.totalDisplayStakeUsd)}
            </div>
          </div>
          {!hideActualBadge && match.actualScore && (
            <div className="rounded-xl border border-emerald-500/40 bg-emerald-950/50 px-3 py-1.5 text-right">
              <div className="text-[10px] font-bold uppercase text-emerald-300">FT 90&apos;</div>
              <div className="font-mono text-base font-black text-white">
                {match.actualScore.home}–{match.actualScore.away}
              </div>
            </div>
          )}
        </div>
      </div>

      {(!blended.hasSideCoverage || !blended.hasTotalCoverage) && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-950/35 px-3.5 py-2 text-xs text-amber-200">
          ⚠️ {!blended.hasSideCoverage
            ? 'Trận này đang thiếu dữ liệu trục Chấp / 1X2 trước trận (chỉ có dữ liệu Tổng bàn).'
            : 'Trận này đang thiếu dữ liệu trục Tổng bàn trước trận (chỉ có dữ liệu Chấp / 1X2).'}
        </div>
      )}

      {/* 2 Header Boxes: PHE CHỊ CÁI vs PHE NGƯỜI CHƠI */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div className="rounded-xl border border-amber-500/40 bg-slate-900/80 p-3.5 space-y-2.5">
          <div className="text-[11px] font-extrabold uppercase tracking-wider text-amber-300">PHE CHỊ CÁI</div>
          <div className="flex items-center justify-between gap-2 text-sm">
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-xs text-slate-400 w-10 shrink-0">Chấp</span>
              <span className="font-bold text-white truncate">{hb.houseAhText}</span>
            </div>
            {hb.houseAhBadge === 'LOI_THE' && (
              <span className="shrink-0 rounded-md border border-emerald-500/50 bg-emerald-500/20 px-2 py-0.5 text-[11px] font-bold text-emerald-300">Lợi thế</span>
            )}
            {hb.houseAhBadge === 'CHIU_RUI_RO' && (
              <span className="shrink-0 rounded-md border border-rose-500/50 bg-rose-500/20 px-2 py-0.5 text-[11px] font-bold text-rose-300">Chịu rủi ro</span>
            )}
          </div>
          <div className="flex items-center gap-2 text-sm min-w-0">
            <span className="text-xs text-slate-400 w-10 shrink-0">Tổng</span>
            <span className="font-bold text-slate-100 truncate">{hb.houseTotText}</span>
          </div>
        </div>

        <div className="rounded-xl border border-sky-500/35 bg-slate-900/80 p-3.5 space-y-2.5">
          <div className="text-[11px] font-extrabold uppercase tracking-wider text-sky-300">PHE NGƯỜI CHƠI</div>
          <div className="flex items-center justify-between gap-2 text-sm">
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-xs text-slate-400 w-10 shrink-0">Chấp</span>
              <span className={`font-bold truncate ${hb.playerAhText === 'Chưa rõ hướng' ? 'text-slate-400' : 'text-white'}`}>
                {hb.playerAhText}
              </span>
            </div>
            {hb.playerAhBadge === 'TIEN_DAY_KEO' && (
              <span className="shrink-0 rounded-md border border-emerald-500/50 bg-emerald-500/15 px-2 py-0.5 text-[11px] font-bold text-emerald-300">Tiền đẩy kèo</span>
            )}
            {hb.playerAhBadge === 'KEO_NGUOC_TIEN' && (
              <span className="shrink-0 rounded-md border border-sky-400/50 bg-sky-500/15 px-2 py-0.5 text-[11px] font-bold text-sky-300">Kèo ngược tiền</span>
            )}
          </div>
          <div className="flex items-center justify-between gap-2 text-sm">
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-xs text-slate-400 w-10 shrink-0">Tổng</span>
              <span className={`font-bold truncate ${hb.playerTotText === 'Chưa rõ hướng' ? 'text-slate-400' : 'text-white'}`}>
                {hb.playerTotText}
              </span>
            </div>
            {hb.playerTotBadge === 'TIEN_DAY_KEO' && (
              <span className="shrink-0 rounded-md border border-emerald-500/50 bg-emerald-500/15 px-2 py-0.5 text-[11px] font-bold text-emerald-300">Tiền đẩy kèo</span>
            )}
            {hb.playerTotBadge === 'KEO_NGUOC_TIEN' && (
              <span className="shrink-0 rounded-md border border-sky-400/50 bg-sky-500/15 px-2 py-0.5 text-[11px] font-bold text-sky-300">Kèo ngược tiền</span>
            )}
          </div>
        </div>
      </div>

      {/* 1. Ma trận 4x4 */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs sm:text-sm font-extrabold uppercase tracking-wider text-slate-100">
            1. Kịch bản lời / lỗ của Chị cái
          </h3>
          <div className="flex items-center gap-3 text-[11px] text-slate-300">
            <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-emerald-400" /> Xanh (+) Chị cái lời</span>
            <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-rose-400" /> Đỏ (-) Chị cái lỗ</span>
          </div>
        </div>

        {/* Interactive AH / O/U Switcher */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950/75 px-3 py-2 text-xs">
          <div className="flex items-center gap-1.5">
            <span className="text-slate-400 font-semibold">Kèo chấp ({match.homeTeam}):</span>
            <button type="button" onClick={() => onStepAh(-0.25)} className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 font-mono font-bold text-slate-200 hover:border-amber-400">-0.25</button>
            <span className="min-w-[54px] text-center rounded bg-amber-500/15 border border-amber-400/45 px-2 py-0.5 font-mono font-extrabold text-amber-200">{fmtAhLine(ahHome)}</span>
            <button type="button" onClick={() => onStepAh(0.25)} className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 font-mono font-bold text-slate-200 hover:border-amber-400">+0.25</button>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="text-slate-400 font-semibold">Mốc Tài/Xỉu:</span>
            <button type="button" onClick={() => onStepOu(-0.25)} className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 font-mono font-bold text-slate-200 hover:border-sky-400">-0.25</button>
            <span className="min-w-[46px] text-center rounded bg-sky-500/15 border border-sky-400/45 px-2 py-0.5 font-mono font-extrabold text-sky-200">{ouLine}</span>
            <button type="button" onClick={() => onStepOu(0.25)} className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 font-mono font-bold text-slate-200 hover:border-sky-400">+0.25</button>
          </div>
          {(ahHome !== fairAhHome || ouLine !== fairOuLine) && (
            <button type="button" onClick={onResetLines} className="text-[11px] font-semibold text-amber-300 hover:text-amber-200">
              ↺ Về mốc chuẩn ({fmtAhLine(fairAhHome)} · {fairOuLine})
            </button>
          )}
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-950/65 p-3 sm:p-4 space-y-3 overflow-x-auto">
          {/* Top Split Banner (Axis-pure O/U) */}
          <div className="grid grid-cols-12 gap-2 min-w-[540px]">
            <div className="col-span-3" />
            <div className="col-span-9 grid grid-cols-2 gap-2">
              {tb.hasData ? (
                <>
                  <div className={`rounded-lg border px-3 py-2 text-center ${bannerStyle(tb.underHousePl)}`}>
                    <div className="text-[11px] opacity-85">{tb.underLabel}</div>
                    <div className="mt-0.5 font-mono text-sm font-black">
                      {tb.underHousePl >= 0 ? 'Nhà cái lời ' : 'Nhà cái lỗ '}{fmtUsd(tb.underHousePl, true)}
                    </div>
                  </div>
                  <div className={`rounded-lg border px-3 py-2 text-center ${bannerStyle(tb.overHousePl)}`}>
                    <div className="text-[11px] opacity-85">{tb.overLabel}</div>
                    <div className="mt-0.5 font-mono text-sm font-black">
                      {tb.overHousePl >= 0 ? 'Nhà cái lời ' : 'Nhà cái lỗ '}{fmtUsd(tb.overHousePl, true)}
                    </div>
                  </div>
                </>
              ) : (
                <div className="col-span-2 rounded-lg border border-slate-800 bg-slate-900/70 px-3 py-2 text-center text-xs text-slate-400">
                  Chưa đủ dữ liệu trục Tổng bàn trước trận
                </div>
              )}
            </div>
          </div>

          {/* 4x4 Columns */}
          <div className="grid grid-cols-12 gap-2 items-center min-w-[540px]">
            <div className="col-span-3 text-[10px] font-bold uppercase tracking-wider text-slate-400 pl-1">KẾT QUẢ (CHỦ → KHÁCH)</div>
            <div className="col-span-9 grid grid-cols-4 gap-2">
              {grid4.cols.map((col) => (
                <div key={col.id} className={`text-center text-xs font-extrabold py-1 ${!hideActualBadge && col.isActual ? 'text-amber-300' : 'text-slate-200'}`}>
                  {col.label}
                </div>
              ))}
            </div>
          </div>

          {/* 4x4 Rows */}
          <div className="space-y-2 min-w-[540px]">
            {grid4.rows.map((row, rIdx) => (
              <div key={row.id} className="grid grid-cols-12 gap-2 items-stretch">
                <div className="col-span-3 flex flex-col justify-center pr-2 pl-1">
                  <div className={`text-xs sm:text-sm font-bold leading-tight ${!hideActualBadge && row.isActual ? 'text-amber-300' : 'text-slate-100'}`}>
                    {row.line1}
                  </div>
                  {row.line2 && <div className="text-[10px] text-slate-400 mt-0.5">{row.line2}</div>}
                </div>
                <div className="col-span-9 grid grid-cols-4 gap-2">
                  {grid4.cells[rIdx].map((cell) => {
                    if (!cell.valid) {
                      return (
                        <div key={`${cell.rowId}-${cell.colId}`} className="h-[64px] rounded-lg border border-slate-800/70 bg-slate-900/35 flex items-center justify-center text-slate-700 font-mono text-xs select-none">—</div>
                      );
                    }
                    const ring = !hideActualBadge && cell.isActual
                      ? 'ring-2 ring-amber-400 ring-offset-1 ring-offset-slate-950'
                      : cell.isDream || cell.isNightmare ? 'ring-1 ring-amber-300/80' : '';
                    return (
                      <div key={`${cell.rowId}-${cell.colId}`} className={`relative h-[64px] rounded-lg border flex flex-col items-center justify-center px-1.5 transition ${cellBg(cell.housePl, grid4.maxAbsHousePl)} ${ring}`}>
                        {cell.isDream && (
                          <span className="absolute -top-2.5 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-amber-400 px-2 py-0.5 text-[9px] font-black uppercase text-slate-950 shadow">CHỊ CÁI THÍCH</span>
                        )}
                        {cell.isNightmare && (
                          <span className="absolute -top-2.5 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-amber-500 px-2 py-0.5 text-[9px] font-black uppercase text-slate-950 shadow">CHỊ CÁI SỢ</span>
                        )}
                        <span className="font-mono text-sm sm:text-base font-black tracking-tight">{fmtUsd(cell.housePl, true)}</span>
                        {!hideActualBadge && cell.isActual && (
                          <span className="mt-0.5 text-[9px] font-extrabold uppercase tracking-wider text-amber-300">★ Thực tế 90&apos;</span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>

          {/* Bottom Split Banner (Axis-pure AH) */}
          <div className="grid grid-cols-2 gap-2 pt-1 min-w-[540px]">
            {bb.hasData ? (
              <>
                <div className={`rounded-lg border px-3 py-2 text-center ${bannerStyle(bb.homeHousePl)}`}>
                  <div className="text-[11px] opacity-85">{bb.homeLabel}:</div>
                  <div className="mt-0.5 font-mono text-sm font-black">
                    {bb.homeHousePl >= 0 ? 'Nhà cái lời ' : 'Nhà cái lỗ '}{fmtUsd(bb.homeHousePl, true)}
                  </div>
                </div>
                <div className={`rounded-lg border px-3 py-2 text-center ${bannerStyle(bb.awayHousePl)}`}>
                  <div className="text-[11px] opacity-85">{bb.awayLabel}:</div>
                  <div className="mt-0.5 font-mono text-sm font-black">
                    {bb.awayHousePl >= 0 ? 'Nhà cái lời ' : 'Nhà cái lỗ '}{fmtUsd(bb.awayHousePl, true)}
                  </div>
                </div>
              </>
            ) : (
              <div className="col-span-2 rounded-lg border border-slate-800 bg-slate-900/70 px-3 py-2 text-center text-xs text-slate-400">
                Chưa đủ dữ liệu trục Kèo chấp trước trận
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 1B. Khung 3 Tỷ số phù hợp kịch bản (Không hiện xác suất %) */}
      {(blended.top3HouseBest.length > 0 || blended.top3HousePain.length > 0) && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <ExactScoreBox
            title="3 Tỷ số Chị cái thích nhất (phù hợp kịch bản)"
            tone="emerald"
            items={blended.top3HouseBest}
            homeTeam={match.homeTeam}
            awayTeam={match.awayTeam}
            hideActualBadge={hideActualBadge}
          />
          <ExactScoreBox
            title="3 Tỷ số Chị cái sợ nhất (phù hợp kịch bản)"
            tone="rose"
            items={blended.top3HousePain}
            homeTeam={match.homeTeam}
            awayTeam={match.awayTeam}
            hideActualBadge={hideActualBadge}
          />
        </div>
      )}

      {/* 2. Tổng quan thị trường lệnh (Ẩn 100% tên nguồn) */}
      <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs sm:text-sm font-extrabold uppercase tracking-wider text-slate-100">2. Tổng quan thị trường lệnh</h3>
          <div className="flex items-center gap-3 text-[11px] text-slate-400">
            <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-sky-400" /> Bên trái (Chủ / Tài)</span>
            <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-amber-400" /> Bên phải (Khách / Xỉu)</span>
          </div>
        </div>

        <div className="space-y-2">
          <div className="text-[11px] font-extrabold uppercase tracking-wider text-slate-400">THỊ TRƯỜNG CHUNG</div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <DualForceBar
              title={`Kèo chấp (${match.homeTeam} ${fmtAhLine(ahHome)})`}
              leftLabel={match.homeTeam}
              rightLabel={match.awayTeam}
              leftPct={blended.hasSideCoverage ? fb.sideHomePct : 50}
            />
            <DualForceBar
              title={`Tổng bàn thắng (${ouLine})`}
              leftLabel="Tài"
              rightLabel="Xỉu"
              leftPct={blended.hasTotalCoverage ? fb.totalOverPct : 50}
            />
          </div>
        </div>

        <div className="border-t border-slate-800/90 pt-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <span className="font-extrabold uppercase tracking-wider text-slate-300">NHỊP TIỀN LỚN (TRƯỚC TRẬN)</span>
            <span className="font-mono text-slate-300">
              Thanh khoản: <strong className="text-amber-300">{fmtUsd(blended.totalDisplayStakeUsd)}</strong>
            </span>
          </div>
          <DualForceBar
            leftLabel={match.homeTeam}
            rightLabel={match.awayTeam}
            leftPct={blended.hasSideCoverage ? fb.bigMoneyHomePct : 50}
          />
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-slate-400">
            <span>{fb.consensusLabelVi}</span>
            <span>Ước tính từ dữ liệu thị trường · Sir Handicap</span>
          </div>
        </div>
      </div>
    </section>
  );
}

/**
 * Bảng kiểm soát 3 nguồn (CHỈ ADMIN THẤY: Betfair Pha 1 + Polymarket + Kalshi).
 */
function AdminSourceInspector({
  replay, blended, weights, onChangeWeight, onResetWeights, adminSourceTab, onSelectSourceTab,
}: {
  replay: ReplayResponse;
  blended: BlendedSoccerBookMap;
  weights: SoccerBlendWeights;
  onChangeWeight: (axis: 'side' | 'total', venue: SoccerSourceName, val: number) => void;
  onResetWeights: () => void;
  adminSourceTab: AdminSourceTab;
  onSelectSourceTab: (t: AdminSourceTab) => void;
}) {
  const [expandedVenue, setExpandedVenue] = useState<SoccerSourceName | null>(null);
  const weightSteps = [0, 0.5, 1, 2];

  const activeVenues: Array<{ key: SoccerSourceName; data: VenueReplaySummary }> = [];
  if (replay.betfair) activeVenues.push({ key: 'Betfair', data: replay.betfair });
  activeVenues.push({ key: 'Polymarket', data: replay.polymarket });
  activeVenues.push({ key: 'Kalshi', data: replay.kalshi });
  const bfSig = replay.betfairSignals;

  return (
    <div className="rounded-2xl border border-indigo-500/40 bg-slate-900/90 p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
        <div>
          <div className="text-[11px] font-bold uppercase tracking-wider text-indigo-300">
            BẢNG ĐIỀU KHIỂN 3 NGUỒN (CHỈ ADMIN NHÌN THẤY — ẨN HOÀN TOÀN VỚI VIP)
          </div>
          <p className="text-xs text-slate-400 mt-0.5">
            Chỉnh trọng số riêng theo từng thị trường (Chấp/1X2 vs O/U) để trộn Betfair + Polymarket + Kalshi, hoặc bấm soi riêng từng sàn.
          </p>
        </div>
        <button type="button" onClick={onResetWeights} className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-[11px] font-semibold text-slate-300 hover:border-indigo-400">
          ↺ Trọng số mặc định (1x)
        </button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950/75 px-3.5 py-2.5 text-xs">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-300">
          <span>XS ngầm 1/X/2: <strong className="text-white">{replay.model.pH}% / {replay.model.pX}% / {replay.model.pA}%</strong></span>
          <span>Over 2.5: <strong className="text-white">{replay.model.pO25}%</strong></span>
          <span className="text-slate-400">{replay.model.sourceNote}</span>
        </div>
        {blended.actualHousePl !== null && (
          <span className="font-mono font-bold text-amber-300">P/L Nhà cái bản trộn (FT): {fmtUsd(blended.actualHousePl, true)}</span>
        )}
      </div>

      {bfSig && bfSig.snapshotCount > 0 && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl border border-amber-500/30 bg-amber-950/20 px-3.5 py-2 text-xs text-amber-100">
          <span className="font-bold text-amber-300">Lát cắt Betfair Pha 1 ({bfSig.snapshotCount} cắt · {fmtEur(bfSig.totalEur)}):</span>
          <span>
            Chấp/1X2:{' '}
            <strong>
              {bfSig.sideBackDrivenSide ? `Back-driven ${bfSig.sideBackDrivenSide} (+${fmtEur(bfSig.sideBackDrivenEur)})`
                : bfSig.sideReverseMove ? 'Ngược giá (Lay-driven / RLM)' : 'Trung tính'}
            </strong>
          </span>
          <span>
            O/U:{' '}
            <strong>
              {bfSig.totalBackDrivenSide ? `Back-driven ${bfSig.totalBackDrivenSide} (+${fmtEur(bfSig.totalBackDrivenEur)})`
                : bfSig.totalReverseMove ? 'Ngược giá (Lay-driven / RLM)' : 'Trung tính'}
            </strong>
          </span>
          <span>
            Mục 2:{' '}
            <strong className={blended.flowBars.hasSplitSources ? 'text-emerald-300' : 'text-slate-400'}>
              {blended.flowBars.hasSplitSources ? 'ĐÃ TÁCH (BF vs Taker)' : 'Gộp (thiếu 1 nguồn)'}
            </strong>
          </span>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="text-slate-400 font-semibold">Ma trận đang chiếu:</span>
        {(
          [
            { id: 'BLENDED', label: 'Bản trộn VIP (Ẩn nguồn)' },
            { id: 'Betfair', label: `Riêng Betfair (${fmtUsd(replay.betfair?.pregameVolumeUsd ?? 0)})` },
            { id: 'Polymarket', label: `Riêng Polymarket (${fmtUsd(replay.polymarket.pregameVolumeUsd)})` },
            { id: 'Kalshi', label: `Riêng Kalshi (${fmtUsd(replay.kalshi.pregameVolumeUsd)})` },
          ] as Array<{ id: AdminSourceTab; label: string }>
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => onSelectSourceTab(tab.id)}
            className={`rounded-lg px-3 py-1.5 font-bold transition ${
              adminSourceTab === tab.id ? 'bg-indigo-500 text-white' : 'border border-slate-700 bg-slate-950 text-slate-300 hover:border-slate-500'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {activeVenues.map(({ key, data }) => {
          const contrib = blended.contributions.find((c) => c.venue === key);
          const curSideW = weights.side[key] ?? 1;
          const curTotW = weights.total[key] ?? 1;
          const isOpen = expandedVenue === key;
          return (
            <div key={key} className="rounded-xl border border-slate-800 bg-slate-950/80 p-3.5 space-y-3 text-xs">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <span className="font-extrabold text-sm text-white">{key}</span>
                  <span className="rounded bg-slate-800 px-2 py-0.5 font-mono text-[11px] text-amber-200">{fmtUsd(data.pregameVolumeUsd)}</span>
                </div>
                <span className="text-[10px] text-slate-400">
                  {key === 'Betfair' ? `${data.pregameTrades} cắt` : `${data.pregameTrades.toLocaleString()}L pre`}
                </span>
              </div>

              <div className="flex flex-wrap gap-x-2.5 gap-y-1 text-[11px] text-slate-300">
                <span>1X2: <strong>{data.mixPct.m1x2}%</strong></span>
                <span>O/U: <strong>{data.mixPct.ou}%</strong></span>
                <span>AH: <strong>{data.mixPct.ah}%</strong></span>
                <span>BTTS: <strong>{data.mixPct.btts}%</strong></span>
                {data.maxConcentrationPct !== null && (
                  <span className={data.concentrationWarn ? 'text-rose-300 font-bold' : 'text-slate-400'}>
                    {data.concentrationType === 'wallet' ? 'Ví max' : 'Lệnh max'}: {data.maxConcentrationPct}%{data.concentrationWarn ? ' (0.5x)' : ''}
                  </span>
                )}
              </div>

              <div className="space-y-2 border-t border-slate-800 pt-2.5">
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[10px] text-slate-400"><strong className="text-slate-200">Chấp/1X2</strong> ({contrib?.sideWeightPct ?? 0}%)</span>
                  <div className="flex items-center gap-1">
                    {weightSteps.map((w) => (
                      <button
                        key={`s-${key}-${w}`}
                        type="button"
                        onClick={() => onChangeWeight('side', key, w)}
                        className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                          curSideW === w ? 'bg-sky-500 text-slate-950' : 'border border-slate-700 bg-slate-900 text-slate-300 hover:border-sky-400'
                        }`}
                      >
                        {w}x
                      </button>
                    ))}
                  </div>
                </div>
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[10px] text-slate-400"><strong className="text-slate-200">Tài/Xỉu</strong> ({contrib?.totalWeightPct ?? 0}%)</span>
                  <div className="flex items-center gap-1">
                    {weightSteps.map((w) => (
                      <button
                        key={`t-${key}-${w}`}
                        type="button"
                        onClick={() => onChangeWeight('total', key, w)}
                        className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                          curTotW === w ? 'bg-amber-400 text-slate-950' : 'border border-slate-700 bg-slate-900 text-slate-300 hover:border-amber-400'
                        }`}
                      >
                        {w}x
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="pt-1">
                <button type="button" onClick={() => setExpandedVenue(isOpen ? null : key)} className="text-[11px] font-semibold text-indigo-300 hover:text-indigo-200">
                  {isOpen ? '▾ Ẩn' : '▸ Xem'} {data.markets.length} kèo con
                </button>
                {isOpen && (
                  <div className="mt-2 max-h-48 overflow-y-auto space-y-1 pr-1">
                    {data.markets.map((mk) => (
                      <div key={mk.id} className="flex items-center justify-between gap-2 rounded border border-slate-800/90 bg-slate-900/70 px-2 py-1 text-[10px]">
                        <div className="truncate text-slate-300">
                          <span className="mr-1 rounded bg-slate-800 px-1 py-0.5 font-mono font-bold text-amber-300">
                            {mk.kind}{mk.line !== null ? ` ${mk.line}` : ` ${mk.target}`}
                          </span>
                          {mk.title}
                        </div>
                        <span className="shrink-0 font-mono text-slate-200">{fmtUsd(mk.pregameVolumeUsd)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function AdminSoccerReplay() {
  const [fetchMode, setFetchMode] = useState<FetchMode>('upcoming');
  const [days, setDays] = useState<number>(3);
  const [leagueFilter, setLeagueFilter] = useState<string>('ALL');
  const [candidates, setCandidates] = useState<CandidateMatch[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [listError, setListError] = useState('');
  const [bfLoadedCount, setBfLoadedCount] = useState<number>(0);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [replay, setReplay] = useState<ReplayResponse | null>(null);
  const [loadingReplay, setLoadingReplay] = useState(false);
  const [replayError, setReplayError] = useState('');

  const [viewTab, setViewTab] = useState<ViewTab>('VIP');
  const [adminSourceTab, setAdminSourceTab] = useState<AdminSourceTab>('BLENDED');
  const [hideActualOnVip, setHideActualOnVip] = useState<boolean>(false);
  const [weights, setWeights] = useState<SoccerBlendWeights>(DEFAULT_SOCCER_BLEND_WEIGHTS);
  const [ahHome, setAhHome] = useState<number>(-0.5);
  const [ouLine, setOuLine] = useState<number>(2.5);
  const [publishingOne, setPublishingOne] = useState(false);
  const [publishingBatch, setPublishingBatch] = useState<{ done: number; total: number; ok: number; skipped: number } | null>(null);
  const [publishMsg, setPublishMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const loadCandidates = useCallback(async (mode: FetchMode, d: number) => {
    setLoadingList(true);
    setListError('');
    try {
      const res = await fetch(`/api/admin/soccer-replay?mode=${mode}&days=${d}`, { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setListError(data.error || `Lỗi tải danh sách (${res.status})`);
      } else {
        setCandidates(Array.isArray(data.matches) ? data.matches : []);
        setBfLoadedCount(Number(data.betfairLoaded || 0));
      }
    } catch (e: unknown) {
      setListError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoadingList(false);
    }
  }, []);

  useEffect(() => {
    void loadCandidates(fetchMode, days);
  }, [fetchMode, days, loadCandidates]);

  const switchMode = (nextMode: FetchMode) => {
    setFetchMode(nextMode);
    setDays(nextMode === 'upcoming' ? 3 : 5);
    setLeagueFilter('ALL');
    setSelectedId(null);
    setReplay(null);
    setReplayError('');
  };

  const runReplay = async (match: CandidateMatch) => {
    setSelectedId(match.id);
    setLoadingReplay(true);
    setReplayError('');
    setAdminSourceTab('BLENDED');
    try {
      const res = await fetch('/api/admin/soccer-replay', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ match }),
      });
      const data = (await res.json()) as ReplayResponse & { error?: string };
      if (!res.ok || !data.ok) {
        setReplayError(data.error || `Lỗi phân tích trận (${res.status})`);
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

  const stepAh = (delta: number) => setAhHome((p) => Math.max(-3.0, Math.min(3.0, Math.round((p + delta) * 4) / 4)));
  const stepOu = (delta: number) => setOuLine((p) => Math.max(1.5, Math.min(4.5, Math.round((p + delta) * 4) / 4)));
  const handleWeightChange = (axis: 'side' | 'total', venue: SoccerSourceName, val: number) => {
    setWeights((prev) => ({ ...prev, [axis]: { ...prev[axis], [venue]: val } }));
  };

  const blendedAll = useMemo(() => {
    if (!replay) return null;
    return blendSoccerVenues(
      [replay.betfair, replay.polymarket, replay.kalshi],
      { probGrid10: replay.model.probGrid10, fairAhHome: ahHome, fairOuLine: ouLine },
      replay.match.actualScore,
      weights
    );
  }, [replay, ahHome, ouLine, weights]);

  const displayedBlend = useMemo(() => {
    if (!replay || !blendedAll) return null;
    if (viewTab === 'VIP' || adminSourceTab === 'BLENDED') return blendedAll;
    const targetVenue =
      adminSourceTab === 'Betfair' ? replay.betfair
        : adminSourceTab === 'Polymarket' ? replay.polymarket : replay.kalshi;
    return blendSoccerVenues(
      [targetVenue],
      { probGrid10: replay.model.probGrid10, fairAhHome: ahHome, fairOuLine: ouLine },
      replay.match.actualScore,
      DEFAULT_SOCCER_BLEND_WEIGHTS
    );
  }, [replay, blendedAll, viewTab, adminSourceTab, ahHome, ouLine]);

  const grid4 = useMemo(() => {
    if (!replay || !displayedBlend) return null;
    const activeBfSignals =
      viewTab === 'VIP' || adminSourceTab === 'BLENDED' || adminSourceTab === 'Betfair'
        ? replay.betfairSignals ?? null
        : null;
    return projectSoccerGrid4x4(
      displayedBlend.plGrid10,
      replay.model.probGrid10,
      replay.match.homeTeam,
      replay.match.awayTeam,
      ahHome,
      ouLine,
      replay.match.actualScore,
      {
        sideHomePct: displayedBlend.flowBars.sideHomePct,
        totalOverPct: displayedBlend.flowBars.totalOverPct,
        bigMoneyHomePct: displayedBlend.flowBars.bigMoneyHomePct,
        hasSideCoverage: displayedBlend.hasSideCoverage,
        hasTotalCoverage: displayedBlend.hasTotalCoverage,
      },
      { sidePlGrid10: displayedBlend.sidePlGrid10, totalPlGrid10: displayedBlend.totalPlGrid10 },
      activeBfSignals
    );
  }, [replay, displayedBlend, ahHome, ouLine, viewTab, adminSourceTab]);

  const leagues = useMemo(() => {
    const set = new Set<string>();
    candidates.forEach((c) => {
      if (c.league) set.add(normalizeSoccerLeague(c.league));
    });
    return ['ALL', ...Array.from(set).sort()];
  }, [candidates]);

  const filteredCandidates = useMemo(
    () =>
      leagueFilter === 'ALL'
        ? candidates
        : candidates.filter((c) => normalizeSoccerLeague(c.league) === leagueFilter),
    [candidates, leagueFilter]
  );

  const buildVenuesFromCandidate = (cand?: CandidateMatch) => {
    const out: Array<{ name: string; stake_usd: number }> = [];
    if (cand && cand.polyVolumeUsd > 0) {
      out.push({ name: 'Polymarket', stake_usd: Math.round(cand.polyVolumeUsd) });
    }
    if (cand && cand.kalshiVolumeUsd > 0) {
      out.push({ name: 'Kalshi', stake_usd: Math.round(cand.kalshiVolumeUsd) });
    }
    if (cand && (cand.betfairVolEur || 0) > 0) {
      out.push({ name: 'Betfair_EUR', stake_usd: Math.round((cand.betfairVolEur || 0) * 1.08) });
    }
    return out;
  };

  const publishCurrentToVip = async () => {
    if (!replay || !blendedAll || !grid4 || publishingOne) return;
    setPublishingOne(true);
    setPublishMsg(null);
    try {
      const cand = candidates.find((c) => c.id === replay.match.id);
      const res = await fetch('/api/admin/soccer-publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          match: replay.match,
          ahHome,
          ouLine,
          fairAhHome: replay.model.fairAhHome,
          fairOuLine: replay.model.fairOuLine,
          totalDisplayStakeUsd: blendedAll.totalDisplayStakeUsd,
          hasSideCoverage: blendedAll.hasSideCoverage,
          hasTotalCoverage: blendedAll.hasTotalCoverage,
          venues: buildVenuesFromCandidate(cand),
          grid4,
          topBestScores: blendedAll.top3HouseBest,
          topWorstScores: blendedAll.top3HousePain,
          flowBars: blendedAll.flowBars,
          expectedPl: blendedAll.expectedHousePl,
          vegasNeeds: `${grid4.headerBoxes.houseAhText} · ${grid4.headerBoxes.houseTotText}`,
          spreadNeeds: grid4.headerBoxes.houseAhText,
          totalNeeds: grid4.headerBoxes.houseTotText,
        }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string; matched_existing_eval?: boolean; match_key?: string };
      if (!res.ok || !data.ok) {
        setPublishMsg({ type: 'err', text: data.error || `Lỗi đăng VIP (${res.status})` });
      } else {
        setPublishMsg({
          type: 'ok',
          text: `Đã đăng ${replay.match.homeTeam} vs ${replay.match.awayTeam} lên Book Map VIP! ${
            data.matched_existing_eval ? '(Đã tự ghép điểm chấm /admin/soccer)' : '(Chưa có điểm chấm /admin/soccer)'
          }`,
        });
      }
    } catch (e: unknown) {
      setPublishMsg({ type: 'err', text: e instanceof Error ? e.message : String(e) });
    } finally {
      setPublishingOne(false);
    }
  };

  const publishFilteredLeagueToVip = async () => {
    if (publishingBatch || fetchMode !== 'upcoming') return;
    const nowMs = Date.now();
    const targets = filteredCandidates.filter((m) => {
      const koMs = Date.parse(m.kickoffIso);
      const usdVol = (m.polyVolumeUsd || 0) + (m.kalshiVolumeUsd || 0);
      return !Number.isNaN(koMs) && koMs > nowMs && usdVol >= 5000;
    });
    if (targets.length === 0) {
      setPublishMsg({
        type: 'err',
        text: 'Không có trận sắp đá nào trong bộ lọc đạt sàn thanh khoản USD tối thiểu ($5,000).',
      });
      return;
    }
    setPublishMsg(null);
    setPublishingBatch({ done: 0, total: targets.length, ok: 0, skipped: 0 });
    let okCount = 0;
    let skipCount = 0;

    for (let i = 0; i < targets.length; i++) {
      const cand = targets[i];
      try {
        const repRes = await fetch('/api/admin/soccer-replay', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ match: cand }),
        });
        const rep = (await repRes.json()) as ReplayResponse;
        if (!repRes.ok || !rep.ok) {
          skipCount++;
        } else {
          const bl = blendSoccerVenues(
            [rep.betfair, rep.polymarket, rep.kalshi],
            { probGrid10: rep.model.probGrid10, fairAhHome: rep.model.fairAhHome, fairOuLine: rep.model.fairOuLine },
            rep.match.actualScore,
            DEFAULT_SOCCER_BLEND_WEIGHTS
          );
          const g4 = projectSoccerGrid4x4(
            bl.plGrid10,
            rep.model.probGrid10,
            rep.match.homeTeam,
            rep.match.awayTeam,
            rep.model.fairAhHome,
            rep.model.fairOuLine,
            rep.match.actualScore,
            {
              sideHomePct: bl.flowBars.sideHomePct,
              totalOverPct: bl.flowBars.totalOverPct,
              bigMoneyHomePct: bl.flowBars.bigMoneyHomePct,
              hasSideCoverage: bl.hasSideCoverage,
              hasTotalCoverage: bl.hasTotalCoverage,
            },
            { sidePlGrid10: bl.sidePlGrid10, totalPlGrid10: bl.totalPlGrid10 },
            rep.betfairSignals ?? null
          );
          const pubRes = await fetch('/api/admin/soccer-publish', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              match: rep.match,
              ahHome: rep.model.fairAhHome,
              ouLine: rep.model.fairOuLine,
              fairAhHome: rep.model.fairAhHome,
              fairOuLine: rep.model.fairOuLine,
              totalDisplayStakeUsd: bl.totalDisplayStakeUsd,
              hasSideCoverage: bl.hasSideCoverage,
              hasTotalCoverage: bl.hasTotalCoverage,
              venues: buildVenuesFromCandidate(cand),
              grid4: g4,
              topBestScores: bl.top3HouseBest,
              topWorstScores: bl.top3HousePain,
              flowBars: bl.flowBars,
              expectedPl: bl.expectedHousePl,
              vegasNeeds: `${g4.headerBoxes.houseAhText} · ${g4.headerBoxes.houseTotText}`,
              spreadNeeds: g4.headerBoxes.houseAhText,
              totalNeeds: g4.headerBoxes.houseTotText,
            }),
          });
          const pubData = (await pubRes.json()) as { ok?: boolean };
          if (pubRes.ok && pubData.ok) okCount++;
          else skipCount++;
        }
      } catch {
        skipCount++;
      }
      setPublishingBatch({ done: i + 1, total: targets.length, ok: okCount, skipped: skipCount });
    }

    setPublishingBatch(null);
    setPublishMsg({
      type: okCount > 0 ? 'ok' : 'err',
      text: `Hoàn tất đăng hàng loạt: thành công ${okCount}/${targets.length} trận (bỏ qua ${skipCount}). VIP đã có thể xem ngay trên Trang chủ!`,
    });
  };

  const dayOptions = fetchMode === 'upcoming' ? [1, 3, 5] : [3, 5, 7];

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 px-4 py-5 sm:px-6">
      <div className="max-w-7xl mx-auto space-y-5">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
          <div>
            <p className="text-[11px] uppercase tracking-wider font-semibold text-amber-400">
              Sir Handicap · Book Map Bóng Đá 4×4 (3 Nguồn Thật · 0 credit OddsPapi)
            </p>
            <h1 className="text-xl sm:text-2xl font-extrabold text-white">
              Thẻ Book Map Bóng Đá Chuẩn NBA/NFL — Nối Betfair Pha 1 + Taker &amp; Kèo Tỷ Số
            </h1>
            <p className="mt-0.5 text-xs text-slate-400">
              1 Ma trận 4×4 duy nhất · Không hiện xác suất · 3 Tỷ số phù hợp kịch bản · Tách 2 lớp Thị trường chung / Nhịp tiền lớn (ẩn nguồn với VIP)
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <Link href="/admin/soccer-audit" className="rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 font-semibold text-emerald-200 hover:bg-emerald-500/25">Pha 1 Bóng đá</Link>
            <Link href="/admin/sim" className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-slate-300 hover:border-slate-500">NBA Sim</Link>
            <Link href="/admin" className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-slate-300 hover:border-slate-500">Admin Hub</Link>
            <Link href="/" className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-slate-300 hover:border-slate-500">Trang chủ</Link>
          </div>
        </header>

        {/* Controls */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/70 px-4 py-3">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <div className="inline-flex rounded-lg border border-slate-700 bg-slate-950 p-0.5">
              <button type="button" onClick={() => switchMode('upcoming')} className={`rounded-md px-3 py-1 font-bold transition ${fetchMode === 'upcoming' ? 'bg-emerald-500 text-slate-950' : 'text-slate-300 hover:text-white'}`}>
                ⚽ Sắp đá (3 nguồn)
              </button>
              <button type="button" onClick={() => switchMode('past')} className={`rounded-md px-3 py-1 font-bold transition ${fetchMode === 'past' ? 'bg-amber-400 text-slate-950' : 'text-slate-300 hover:text-white'}`}>
                ⏪ Quá khứ (Replay)
              </button>
            </div>

            <span className="text-slate-400 font-semibold ml-1">{fetchMode === 'upcoming' ? 'Khung tới:' : 'Quá khứ:'}</span>
            {dayOptions.map((d) => (
              <button key={d} type="button" onClick={() => setDays(d)} className={`rounded-lg px-2.5 py-1.5 font-bold transition ${days === d ? 'bg-amber-400 text-slate-950' : 'border border-slate-700 bg-slate-950 text-slate-300 hover:border-slate-500'}`}>
                {d} ngày
              </button>
            ))}

            <select value={leagueFilter} onChange={(e) => setLeagueFilter(e.target.value)} className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-200 focus:border-amber-400 focus:outline-none">
              {leagues.map((lg) => (
                <option key={lg} value={lg}>{lg === 'ALL' ? `Tất cả giải (${candidates.length})` : lg}</option>
              ))}
            </select>

            <button type="button" onClick={() => void loadCandidates(fetchMode, days)} disabled={loadingList} className="rounded-lg border border-sky-500/40 bg-sky-500/15 px-3 py-1.5 font-semibold text-sky-200 hover:bg-sky-500/25 disabled:opacity-50">
              {loadingList ? 'Đang tải...' : 'Tải lại'}
            </button>

            {fetchMode === 'upcoming' && (
              <button
                type="button"
                onClick={() => void publishFilteredLeagueToVip()}
                disabled={Boolean(publishingBatch) || loadingList}
                className="rounded-lg border border-emerald-400/60 bg-emerald-500/20 px-3 py-1.5 font-bold text-emerald-200 hover:bg-emerald-500/30 disabled:opacity-50"
              >
                {publishingBatch
                  ? `Đang đăng ${publishingBatch.done}/${publishingBatch.total}...`
                  : `⚡ Đăng cả giải (${leagueFilter === 'ALL' ? 'Tất cả' : leagueFilter}) lên VIP`}
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {viewTab === 'VIP' && fetchMode === 'past' && (
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer select-none mr-1">
                <input type="checkbox" checked={hideActualOnVip} onChange={(e) => setHideActualOnVip(e.target.checked)} className="rounded border-slate-600 bg-slate-950 text-amber-400" />
                Ẩn FT
              </label>
            )}
            <div className="inline-flex rounded-lg border border-slate-700 bg-slate-950 p-0.5 text-xs">
              <button type="button" onClick={() => setViewTab('VIP')} className={`rounded-md px-3 py-1 font-bold transition ${viewTab === 'VIP' ? 'bg-amber-400 text-slate-950' : 'text-slate-300 hover:text-white'}`}>
                Xem trước VIP (Ẩn nguồn)
              </button>
              <button type="button" onClick={() => setViewTab('ADMIN')} className={`rounded-md px-3 py-1 font-bold transition ${viewTab === 'ADMIN' ? 'bg-indigo-500 text-white' : 'text-slate-300 hover:text-white'}`}>
                Soi chi tiết Admin (3 sàn)
              </button>
            </div>
          </div>
        </div>

        {listError && <div className="rounded-xl border border-rose-700/70 bg-rose-950/60 p-3 text-xs text-rose-200">{listError}</div>}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left: Match List */}
          <aside className="lg:col-span-4 rounded-2xl border border-slate-800 bg-slate-900/75 p-3 space-y-2 max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between px-1 pb-1 text-xs text-slate-400">
              <span className="font-bold text-slate-200">{fetchMode === 'upcoming' ? 'Trận sắp đá' : 'Trận đã đá'} ({filteredCandidates.length})</span>
              <span className="text-[11px] text-amber-300">Pha 1 BF: {bfLoadedCount} trận</span>
            </div>

            {loadingList ? (
              <p className="py-10 text-center text-xs text-slate-400">Đang đồng bộ danh sách trận từ Betfair Pha 1 + Polymarket + Kalshi...</p>
            ) : filteredCandidates.length === 0 ? (
              <p className="py-10 text-center text-xs text-slate-400">
                {fetchMode === 'upcoming'
                  ? `Chưa có trận nào mở kèo trong ${days} ngày tới. Thử bấm "3 ngày" hoặc chuyển sang tab Quá khứ.`
                  : `Không tìm thấy trận đã đá trong ${days} ngày gần nhất.`}
              </p>
            ) : (
              filteredCandidates.map((m) => {
                const active = selectedId === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => void runReplay(m)}
                    className={`w-full text-left rounded-xl border p-3 transition ${active ? 'border-amber-400 bg-amber-500/10' : 'border-slate-800 bg-slate-950/70 hover:border-slate-600'}`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400">
                      <span className="font-semibold text-slate-300">{m.league}</span>
                      <span>{fmtKoVn(m.kickoffIso)} +07</span>
                    </div>
                    <div className="mt-1 flex items-center justify-between gap-2">
                      <span className="text-sm font-bold text-white">{m.title}</span>
                      {m.actualScore ? (
                        <span className="shrink-0 rounded bg-emerald-500/20 px-2 py-0.5 font-mono text-xs font-bold text-emerald-300">
                          {m.actualScore.home}–{m.actualScore.away}
                        </span>
                      ) : (
                        <span className="shrink-0 rounded bg-sky-500/20 px-2 py-0.5 text-[10px] font-bold text-sky-300">Sắp đá</span>
                      )}
                    </div>
                    <div className="mt-1.5 flex flex-wrap gap-1.5 text-[10px] font-mono">
                      {(m.betfairVolEur || 0) > 0 && (
                        <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-amber-200 border border-amber-500/35">
                          BF {fmtEur(m.betfairVolEur)} ({m.betfairSnapCount || 0} cắt)
                        </span>
                      )}
                      {m.polyVolumeUsd > 0 && (
                        <span className="rounded bg-indigo-500/15 px-1.5 py-0.5 text-indigo-200 border border-indigo-500/30">
                          Poly {fmtUsd(m.polyVolumeUsd)} ({m.polyMarketCount})
                        </span>
                      )}
                      {m.kalshiVolumeUsd > 0 && (
                        <span className="rounded bg-teal-500/15 px-1.5 py-0.5 text-teal-200 border border-teal-500/30">
                          Kalshi {fmtUsd(m.kalshiVolumeUsd)} ({m.kalshiMarketCount})
                        </span>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </aside>

          {/* Right: 4x4 VIP BookMap Preview + 3-Source Admin Inspector */}
          <main className="lg:col-span-8 space-y-4">
            {loadingReplay && (
              <div className="rounded-2xl border border-amber-500/40 bg-slate-900/90 p-10 text-center space-y-2">
                <p className="text-sm font-bold text-amber-300">Đang nạp lát cắt Betfair Pha 1 + lệnh 1X2/O-U trước trận và dựng Ma trận 4×4...</p>
                <p className="text-xs text-slate-400">Quá trình tổng hợp 3 nguồn mất khoảng 5–12 giây tùy độ dày lệnh.</p>
              </div>
            )}

            {replayError && !loadingReplay && (
              <div className="rounded-xl border border-rose-700/70 bg-rose-950/60 p-4 text-xs text-rose-200">{replayError}</div>
            )}

            {!loadingReplay && !replay && !replayError && (
              <div className="rounded-2xl border border-dashed border-slate-800 bg-slate-900/40 p-12 text-center space-y-2">
                <p className="text-base font-bold text-slate-200">Chọn một trận bên trái để xem Thẻ Book Map Bóng Đá 4×4 (3 Nguồn)</p>
                <p className="text-xs text-slate-400">
                  Chế độ &quot;Sắp đá&quot; tự động nối lát cắt Betfair Pha 1 (khi soccerP1Run chạy) với dòng lệnh Polymarket &amp; Kalshi đang mở.
                </p>
              </div>
            )}

            {publishMsg && (
              <div
                className={`rounded-xl border p-3 text-xs font-semibold ${
                  publishMsg.type === 'ok'
                    ? 'border-emerald-500/50 bg-emerald-950/50 text-emerald-200'
                    : 'border-rose-500/50 bg-rose-950/50 text-rose-200'
                }`}
              >
                {publishMsg.text}
              </div>
            )}

            {!loadingReplay && replay && blendedAll && displayedBlend && grid4 && (
              <>
                {replay.match.isUpcoming && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-500/35 bg-emerald-950/25 px-4 py-2.5">
                    <span className="text-xs text-emerald-200">
                      Mốc đang chọn: <strong>{replay.match.homeTeam} {fmtAhLine(ahHome)} · Tổng {ouLine}</strong>
                    </span>
                    <button
                      type="button"
                      onClick={() => void publishCurrentToVip()}
                      disabled={publishingOne}
                      className="rounded-lg bg-emerald-400 px-3.5 py-1.5 text-xs font-extrabold text-slate-950 hover:bg-emerald-300 disabled:opacity-50"
                    >
                      {publishingOne ? 'Đang đăng lên VIP...' : '🚀 Đăng trận này lên VIP'}
                    </button>
                  </div>
                )}

                {viewTab === 'ADMIN' && (
                  <AdminSourceInspector
                    replay={replay}
                    blended={blendedAll}
                    weights={weights}
                    onChangeWeight={handleWeightChange}
                    onResetWeights={() => setWeights(DEFAULT_SOCCER_BLEND_WEIGHTS)}
                    adminSourceTab={adminSourceTab}
                    onSelectSourceTab={setAdminSourceTab}
                  />
                )}

                <SoccerVipBookMapCard
                  match={replay.match}
                  blended={displayedBlend}
                  grid4={grid4}
                  ahHome={ahHome}
                  ouLine={ouLine}
                  onStepAh={stepAh}
                  onStepOu={stepOu}
                  onResetLines={() => { setAhHome(replay.model.fairAhHome); setOuLine(replay.model.fairOuLine); }}
                  fairAhHome={replay.model.fairAhHome}
                  fairOuLine={replay.model.fairOuLine}
                  hideActualBadge={viewTab === 'VIP' && hideActualOnVip}
                  customTitleTag={viewTab === 'ADMIN' && adminSourceTab !== 'BLENDED' ? `ĐANG SOI RIÊNG: ${adminSourceTab.toUpperCase()}` : undefined}
                />
              </>
            )}
          </main>
        </div>
      </div>
    </div>
  );
}
