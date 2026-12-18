'use client';

import { useState, type CSSProperties } from 'react';
import type {
  BookMapMatrix2D,
  BookMapRow,
  Grid4x4Matrix,
  MatchRow,
  MatrixCell,
  SoccerDcGrid,
} from '@/lib/supabase';
import { formatProbBadge, formatSigned, formatSignedUsd } from '@/lib/format';
import { formatTeamShort } from '@/lib/teams';
import {
  tr,
  translate4x4RowLabel,
  translateColKey,
  translateSoccerDcRow,
  type Lang,
} from '@/lib/i18n';

interface Props {
  match: MatchRow;
  bookMap: BookMapRow;
  activeMatrix: BookMapMatrix2D;
  deltaMatrix?: BookMapMatrix2D | null;
  isDeltaMode?: boolean;
  viewMode: 'grid4x4' | 'dynamic';
  onViewModeChange: (m: 'grid4x4' | 'dynamic') => void;
  lang: Lang;
}

function getHeatStyle(val: number | null, maxAbs: number, isDelta = false): CSSProperties {
  if (val === null || maxAbs <= 0) {
    return { backgroundColor: '#131926', borderColor: 'rgba(51,65,85,0.4)' };
  }
  const ratio = Math.max(-1, Math.min(1, val / maxAbs));
  if (isDelta) {
    if (ratio >= 0.03) {
      const a = 0.2 + 0.45 * ratio;
      return {
        backgroundColor: `rgba(14, 165, 233, ${a.toFixed(2)})`,
        borderColor: `rgba(56, 189, 248, ${(0.25 + 0.4 * ratio).toFixed(2)})`,
      };
    }
    if (ratio <= -0.03) {
      const a = 0.2 + 0.48 * Math.abs(ratio);
      return {
        backgroundColor: `rgba(244, 63, 94, ${a.toFixed(2)})`,
        borderColor: `rgba(251, 113, 133, ${(0.25 + 0.4 * Math.abs(ratio)).toFixed(2)})`,
      };
    }
    return { backgroundColor: 'rgba(30,41,59,0.55)', borderColor: 'rgba(71,85,105,0.4)' };
  }

  if (ratio >= 0.04) {
    const alpha = 0.24 + 0.52 * ratio;
    return {
      backgroundColor: `rgba(22, 163, 74, ${alpha.toFixed(2)})`,
      borderColor: `rgba(74, 222, 128, ${(0.18 + 0.35 * ratio).toFixed(2)})`,
    };
  }
  if (ratio <= -0.04) {
    const abs = Math.abs(ratio);
    const alpha = 0.24 + 0.56 * abs;
    return {
      backgroundColor: `rgba(185, 28, 28, ${alpha.toFixed(2)})`,
      borderColor: `rgba(248, 113, 113, ${(0.18 + 0.35 * abs).toFixed(2)})`,
    };
  }
  return {
    backgroundColor: 'rgba(51, 65, 85, 0.45)',
    borderColor: 'rgba(100, 116, 139, 0.35)',
  };
}

function getProbHeatStyle(prob: number, maxProb: number): CSSProperties {
  if (maxProb <= 0 || prob <= 0) return { backgroundColor: '#121826', borderColor: 'rgba(51,65,85,0.35)' };
  const ratio = Math.min(1, prob / maxProb);
  const alpha = 0.14 + 0.52 * ratio;
  return {
    backgroundColor: `rgba(212, 175, 55, ${alpha.toFixed(2)})`,
    borderColor: `rgba(238, 210, 120, ${(0.18 + 0.38 * ratio).toFixed(2)})`,
  };
}

function subtractGrid4x4(base: Grid4x4Matrix, live: Grid4x4Matrix): Grid4x4Matrix {
  const cells: MatrixCell[][] = live.cells.map((row, i) =>
    row.map((c, j) => {
      const b = base.cells[i]?.[j];
      if (!c.valid || c.ev_pl === null) return { prob: c.prob, ev_pl: null, valid: false };
      const bVal = b && b.valid && b.ev_pl !== null ? b.ev_pl : 0;
      return {
        prob: c.prob,
        ev_pl: Math.round(c.ev_pl - bVal),
        valid: true,
      };
    })
  );

  const subM = (a?: { prob: number; ev_pl: number | null }, b?: { prob: number; ev_pl: number | null }) => ({
    prob: a?.prob ?? 0,
    ev_pl: a?.ev_pl != null && b?.ev_pl != null ? Math.round(a.ev_pl - b.ev_pl) : a?.ev_pl ?? null,
  });

  return {
    ...live,
    cells,
    marginals: {
      under: subM(live.marginals.under, base.marginals.under),
      over: subM(live.marginals.over, base.marginals.over),
      fav_cover: subM(live.marginals.fav_cover, base.marginals.fav_cover),
      dog_cover: subM(live.marginals.dog_cover, base.marginals.dog_cover),
      row_totals: live.marginals.row_totals.map((r, i) => subM(r, base.marginals.row_totals[i])),
      col_totals: live.marginals.col_totals.map((c, j) => subM(c, base.marginals.col_totals[j])),
    },
    best_cell: null,
    worst_cell: null,
  };
}

export function MatrixHeatmap({
  match,
  bookMap,
  activeMatrix,
  deltaMatrix,
  isDeltaMode = false,
  viewMode,
  onViewModeChange,
  lang,
}: Props) {
  const [soccerSubTab, setSoccerSubTab] = useState<'pl' | 'dc'>('pl');
  const m2d = activeMatrix || bookMap.matrix_2d || {};
  const isSoccer = bookMap.sport === 'SOCCER';

  // ==================== SOCCER MATRIX ====================
  if (isSoccer) {
    const plBase = m2d.pl;
    const ouBase = m2d.ou;
    const plLive = deltaMatrix?.pl;
    const ouLive = deltaMatrix?.ou;
    const pl =
      isDeltaMode && plBase && plLive
        ? { H: plLive.H - plBase.H, X: plLive.X - plBase.X, A: plLive.A - plBase.A }
        : plBase;
    const ou =
      isDeltaMode && ouBase && ouLive
        ? { O: ouLive.O - ouBase.O, U: ouLive.U - ouBase.U }
        : ouBase;

    const line = m2d.line ?? 2.5;
    const dcGrid: SoccerDcGrid | null | undefined = m2d.dc_grid;

    if (!pl && !dcGrid) {
      return (
        <div className="rounded-xl border border-slate-800 bg-obsidian/70 p-4 text-sm text-slate-400">
          {tr(lang, 'bmEmpty')}
        </div>
      );
    }

    const rowKeys: Array<'H' | 'X' | 'A'> = ['H', 'X', 'A'];
    const shortName = (s: string) => (s.length > 13 ? s.slice(0, 13) + '…' : s);
    const rowLabels: Record<'H' | 'X' | 'A', string> = {
      H: `${shortName(match.home_team)} ${tr(lang, 'winWord')}`,
      X: tr(lang, 'drawWord'),
      A: `${shortName(match.away_team)} ${tr(lang, 'winWord')}`,
    };

    const allPlVals: number[] = [];
    let bestKey = '';
    let worstKey = '';
    let bestVal = -Infinity;
    let worstVal = Infinity;

    if (pl) {
      rowKeys.forEach((k) => {
        if (ou) {
          const vU = pl[k] + ou.U;
          const vO = pl[k] + ou.O;
          allPlVals.push(Math.abs(vU), Math.abs(vO), Math.abs(pl[k]));
          if (!isDeltaMode) {
            if (vU > bestVal) { bestVal = vU; bestKey = `${k}_U`; }
            if (vU < worstVal) { worstVal = vU; worstKey = `${k}_U`; }
            if (vO > bestVal) { bestVal = vO; bestKey = `${k}_O`; }
            if (vO < worstVal) { worstVal = vO; worstKey = `${k}_O`; }
          }
        } else {
          allPlVals.push(Math.abs(pl[k]));
          if (!isDeltaMode) {
            if (pl[k] > bestVal) { bestVal = pl[k]; bestKey = `${k}_1X2`; }
            if (pl[k] < worstVal) { worstVal = pl[k]; worstKey = `${k}_1X2`; }
          }
        }
      });
    }
    const maxAbs = Math.max(1, ...allPlVals);

    return (
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="text-base font-bold text-goldSoft">
              {tr(lang, 'heatmapTitle')}
            </h4>
            <p className="text-xs text-slate-400">
              {isDeltaMode ? tr(lang, 'heatmapDeltaLegend') : tr(lang, 'heatmapLegend')}
            </p>
          </div>
          {pl && dcGrid && (
            <div className="inline-flex rounded-xl border border-slate-700 bg-obsidian p-1 text-xs">
              <button
                type="button"
                onClick={() => setSoccerSubTab('pl')}
                className={`rounded-lg px-2.5 py-1.5 font-semibold ${
                  soccerSubTab === 'pl' ? 'bg-gold/20 text-goldSoft' : 'text-slate-300'
                }`}
              >
                {tr(lang, 'viewSoccerPl')}
              </button>
              <button
                type="button"
                onClick={() => setSoccerSubTab('dc')}
                className={`rounded-lg px-2.5 py-1.5 font-semibold ${
                  soccerSubTab === 'dc' ? 'bg-gold/20 text-goldSoft' : 'text-slate-300'
                }`}
              >
                {tr(lang, 'viewSoccerDc')}
              </button>
            </div>
          )}
        </div>

        {pl && (soccerSubTab === 'pl' || !dcGrid) && (
          <div className="space-y-2.5">
            {/* Marginal Over / Under strip for Soccer */}
            {ou && (
              <div className="grid grid-cols-2 gap-2">
                <MarginalBanner
                  title={`${tr(lang, 'ifUnder')} ${line}`}
                  evPl={ou.U}
                  lang={lang}
                  isDelta={isDeltaMode}
                />
                <MarginalBanner
                  title={`${tr(lang, 'ifOver')} ${line}`}
                  evPl={ou.O}
                  lang={lang}
                  isDelta={isDeltaMode}
                />
              </div>
            )}

            {/* Mobile-fit CSS Grid (NO horizontal scroll) */}
            <div className="space-y-1.5">
              <div
                className={`grid items-center gap-1.5 text-center text-xs font-semibold text-silver ${
                  ou ? 'grid-cols-[96px_repeat(3,minmax(0,1fr))] sm:grid-cols-[160px_repeat(3,minmax(0,1fr))]' : 'grid-cols-[110px_1fr] sm:grid-cols-[170px_1fr]'
                }`}
              >
                <div className="pl-1 text-left text-slate-400">1X2</div>
                {ou && <div>Under {line}</div>}
                {ou && <div>Over {line}</div>}
                <div>1X2</div>
              </div>

              {rowKeys.map((k) => {
                const pU = ou ? pl[k] + ou.U : null;
                const pO = ou ? pl[k] + ou.O : null;
                const probK =
                  k === 'H'
                    ? bookMap.summary?.prob_h
                    : k === 'X'
                    ? bookMap.summary?.prob_x
                    : bookMap.summary?.prob_a;
                return (
                  <div
                    key={k}
                    className={`grid items-stretch gap-1.5 ${
                      ou
                        ? 'grid-cols-[96px_repeat(3,minmax(0,1fr))] sm:grid-cols-[160px_repeat(3,minmax(0,1fr))]'
                        : 'grid-cols-[110px_1fr] sm:grid-cols-[170px_1fr]'
                    }`}
                  >
                    <div className="flex flex-col justify-center rounded-xl bg-panelSoft/75 px-2 py-2.5 sm:px-3">
                      <div className="text-xs font-bold leading-tight text-slate-100 sm:text-sm">
                        {rowLabels[k]}
                      </div>
                      {probK != null && (
                        <div className="mt-0.5 text-[11px] text-slate-400">
                          {Math.round(Number(probK) * 100)}%
                        </div>
                      )}
                    </div>

                    {ou && pU !== null && (
                      <HeatTile
                        val={pU}
                        maxAbs={maxAbs}
                        isDelta={isDeltaMode}
                        badge={
                          bestKey === `${k}_U`
                            ? 'BEST'
                            : worstKey === `${k}_U`
                            ? 'WORST'
                            : null
                        }
                        lang={lang}
                      />
                    )}
                    {ou && pO !== null && (
                      <HeatTile
                        val={pO}
                        maxAbs={maxAbs}
                        isDelta={isDeltaMode}
                        badge={
                          bestKey === `${k}_O`
                            ? 'BEST'
                            : worstKey === `${k}_O`
                            ? 'WORST'
                            : null
                        }
                        lang={lang}
                      />
                    )}
                    <HeatTile
                      val={pl[k]}
                      maxAbs={maxAbs}
                      isDelta={isDeltaMode}
                      badge={
                        !ou && bestKey === `${k}_1X2`
                          ? 'BEST'
                          : !ou && worstKey === `${k}_1X2`
                          ? 'WORST'
                          : null
                      }
                      lang={lang}
                    />
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* 4x4 Soccer Dixon-Coles Mobile-fit Grid */}
        {dcGrid && (soccerSubTab === 'dc' || !pl) && (
          <div className="space-y-1.5">
            {(() => {
              const maxP = Math.max(
                1,
                ...dcGrid.cells.flat().map((c) => (c.valid ? c.prob : 0))
              );
              return (
                <>
                  <div className="grid grid-cols-[90px_repeat(4,minmax(0,1fr))] sm:grid-cols-[150px_repeat(4,minmax(0,1fr))] items-end gap-1.5 text-center">
                    <div className="pl-1 text-left text-xs font-semibold text-slate-400">
                      {tr(lang, 'marginAxis')}
                    </div>
                    {dcGrid.cols.map((c) => (
                      <div key={c.label} className="py-1">
                        <div className="text-xs font-bold text-goldSoft sm:text-sm">
                          {c.range || c.label}
                        </div>
                        <div className="text-[11px] text-slate-400">{formatProbBadge(c.prob)}</div>
                      </div>
                    ))}
                  </div>
                  {dcGrid.rows.map((r, i) => (
                    <div
                      key={r.key || r.label}
                      className="grid grid-cols-[90px_repeat(4,minmax(0,1fr))] sm:grid-cols-[150px_repeat(4,minmax(0,1fr))] items-stretch gap-1.5"
                    >
                      <div className="flex flex-col justify-center rounded-xl bg-panelSoft/75 px-2 py-2 sm:px-3">
                        <div className="text-xs font-bold leading-tight text-slate-100 sm:text-sm">
                          {r.key
                            ? translateSoccerDcRow(lang, r.key, match.home_team, match.away_team)
                            : r.label}
                        </div>
                        <div className="text-[11px] text-slate-400">{formatProbBadge(r.prob)}</div>
                      </div>
                      {dcGrid.cols.map((_, j) => {
                        const cell = dcGrid.cells[i]?.[j];
                        if (!cell || !cell.valid || cell.prob <= 0) {
                          return (
                            <div
                              key={j}
                              className="flex items-center justify-center rounded-xl bg-obsidian/80 px-1 py-2.5 text-[11px] text-slate-500"
                            >
                              —
                            </div>
                          );
                        }
                        return (
                          <div
                            key={j}
                            style={getProbHeatStyle(cell.prob, maxP)}
                            className="flex items-center justify-center rounded-xl border px-1 py-2.5 text-xs font-bold text-white sm:text-sm"
                          >
                            {formatProbBadge(cell.prob)}
                          </div>
                        );
                      })}
                    </div>
                  ))}
                </>
              );
            })()}
          </div>
        )}
      </div>
    );
  }

  // ==================== US SPORTS (NBA / NFL) 4x4 SYMMETRIC MOBILE-FIT MATRIX ====================
  const rawGrid4 = m2d.grid_4x4 || null;
  const liveGrid4 = deltaMatrix?.grid_4x4 || null;
  const grid4: Grid4x4Matrix | null =
    isDeltaMode && rawGrid4 && liveGrid4 ? subtractGrid4x4(rawGrid4, liveGrid4) : rawGrid4;

  const dynMatrix = m2d.dynamic || (m2d.rows && m2d.cols && m2d.cells ? m2d : null);
  const use4x4 = Boolean(grid4 && (viewMode === 'grid4x4' || !dynMatrix));

  if (use4x4 && grid4) {
    const allVals: number[] = [];
    grid4.cells.forEach((row) =>
      row.forEach((c) => {
        if (c.valid && c.ev_pl !== null) allVals.push(Math.abs(c.ev_pl));
      })
    );
    const maxAbs = Math.max(1, ...allVals);

    const favShort = formatTeamShort(bookMap.sport, grid4.fav_team || match.home_team);
    const dogShort = formatTeamShort(bookMap.sport, grid4.dog_team || match.away_team);
    const favSpdStr =
      grid4.fav_spread !== null && grid4.fav_spread !== undefined
        ? formatSigned(grid4.fav_spread)
        : '';
    const dogSpdStr =
      grid4.fav_spread !== null && grid4.fav_spread !== undefined
        ? formatSigned(-grid4.fav_spread)
        : '';

    const uMarg = grid4.marginals?.under;
    const oMarg = grid4.marginals?.over;
    const favMarg = grid4.marginals?.fav_cover;
    const dogMarg = grid4.marginals?.dog_cover;

    return (
      <div className="space-y-3">
        {/* Header + Toggle */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="text-base font-bold text-goldSoft">
              {tr(lang, 'heatmapTitle')}
            </h4>
            <p className="text-xs text-slate-400">
              {isDeltaMode ? tr(lang, 'heatmapDeltaLegend') : tr(lang, 'heatmapLegend')}
            </p>
          </div>
          {dynMatrix && (
            <div className="inline-flex rounded-xl border border-slate-700 bg-obsidian p-1 text-xs">
              <button
                type="button"
                onClick={() => onViewModeChange('grid4x4')}
                className={`rounded-lg px-2.5 py-1.5 font-semibold transition ${
                  viewMode === 'grid4x4' ? 'bg-gold/20 text-goldSoft' : 'text-slate-300'
                }`}
              >
                {tr(lang, 'view4x4')}
              </button>
              <button
                type="button"
                onClick={() => onViewModeChange('dynamic')}
                className={`rounded-lg px-2.5 py-1.5 font-semibold transition ${
                  viewMode === 'dynamic' ? 'bg-gold/20 text-goldSoft' : 'text-slate-300'
                }`}
              >
                {tr(lang, 'viewCompact')}
              </button>
            </div>
          )}
        </div>

        {/* TOP MARGINAL BAR: UNDER vs OVER (aligned 50/50 above 4 columns!) */}
        <div className="space-y-1.5">
          <div className="text-center text-xs font-semibold text-goldSoft sm:text-sm">
            {tr(lang, 'totalCombinedPoints')} (Line {grid4.total_line})
          </div>

          {uMarg && oMarg && (
            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-[150px_1fr_106px]">
              <div className="hidden sm:block" />
              <div className="grid grid-cols-2 gap-1.5">
                <MarginalBanner
                  title={`${tr(lang, 'ifUnder')} ${grid4.total_line}`}
                  prob={uMarg.prob}
                  evPl={uMarg.ev_pl}
                  sub={tr(lang, 'regardlessWinner')}
                  lang={lang}
                  isDelta={isDeltaMode}
                />
                <MarginalBanner
                  title={`${tr(lang, 'ifOver')} ${grid4.total_line}`}
                  prob={oMarg.prob}
                  evPl={oMarg.ev_pl}
                  sub={tr(lang, 'regardlessWinner')}
                  lang={lang}
                  isDelta={isDeltaMode}
                />
              </div>
              <div className="hidden sm:flex flex-col items-center justify-center rounded-xl border border-slate-700/80 bg-panelSoft/70 px-2 py-1 text-center">
                <span className="text-[11px] font-bold text-goldSoft">{tr(lang, 'rowTotalCol')}</span>
                <span className="text-[10px] text-slate-400">{tr(lang, 'rowTotalHint')}</span>
              </div>
            </div>
          )}
        </div>

        {/* 4x4 GRID — 100% FITS INSIDE 360px MOBILE WITHOUT HORIZONTAL SCROLL */}
        <div className="space-y-1.5">
          {/* Column headers */}
          <div className="grid grid-cols-[84px_repeat(4,minmax(0,1fr))] sm:grid-cols-[150px_repeat(4,minmax(0,1fr))_106px] items-end gap-1 sm:gap-1.5 text-center">
            <div className="pl-1 text-left text-[11px] font-semibold text-slate-400 sm:text-xs">
              {tr(lang, 'marginAxis')}
            </div>
            {grid4.cols.map((col) => (
              <div key={col.key} className="px-0.5 py-1">
                <div className="truncate text-[11px] font-bold text-slate-100 sm:text-sm">
                  {col.range}
                </div>
                <div className="hidden text-[11px] text-slate-400 sm:block">
                  {translateColKey(lang, col.key)} · {formatProbBadge(col.prob)}
                </div>
                <div className="text-[10px] text-slate-400 sm:hidden">
                  {formatProbBadge(col.prob)}
                </div>
              </div>
            ))}
            <div className="hidden sm:block" />
          </div>

          {/* 4 Rows */}
          {grid4.rows.map((row, rIdx) => {
            const rowLabel = translate4x4RowLabel(
              lang,
              bookMap.sport,
              row.key,
              row.range,
              grid4.fav_team || match.home_team,
              grid4.dog_team || match.away_team
            );
            const rowMarg = grid4.marginals?.row_totals?.[rIdx];
            const isDividerRow = rIdx === 2; // Visual separator between Fav cover (rows 0-1) & Dog cover (rows 2-3)

            return (
              <div
                key={row.key}
                className={`grid grid-cols-[84px_repeat(4,minmax(0,1fr))] sm:grid-cols-[150px_repeat(4,minmax(0,1fr))_106px] items-stretch gap-1 sm:gap-1.5 ${
                  isDividerRow ? 'pt-1.5 border-t border-dashed border-gold/30' : ''
                }`}
              >
                {/* Row header */}
                <div className="flex flex-col justify-center rounded-xl bg-panelSoft/80 px-1.5 py-2 sm:px-3 sm:py-2.5">
                  <div className="text-[11px] font-bold leading-tight text-slate-100 sm:text-sm">
                    {rowLabel}
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-1 text-[10px] sm:text-xs">
                    <span className="text-slate-400">{formatProbBadge(row.prob)}</span>
                    {/* On mobile, tuck row marginal EV right under row label */}
                    {rowMarg?.ev_pl != null && (
                      <span
                        className={`font-bold sm:hidden ${
                          rowMarg.ev_pl >= 0 ? 'text-emerald-300' : 'text-rose-300'
                        }`}
                      >
                        {formatSignedUsd(rowMarg.ev_pl)}
                      </span>
                    )}
                  </div>
                </div>

                {/* 4 Matrix Cells */}
                {grid4.cols.map((_, cIdx) => {
                  const cell = grid4.cells[rIdx]?.[cIdx];
                  const isBest =
                    !isDeltaMode &&
                    grid4.best_cell &&
                    grid4.best_cell.r === rIdx &&
                    grid4.best_cell.c === cIdx;
                  const isWorst =
                    !isDeltaMode &&
                    grid4.worst_cell &&
                    grid4.worst_cell.r === rIdx &&
                    grid4.worst_cell.c === cIdx;

                  if (!cell || !cell.valid || cell.ev_pl === null) {
                    return (
                      <div
                        key={cIdx}
                        className="flex items-center justify-center rounded-xl border border-slate-800/70 bg-obsidian/90 px-1 py-2 text-[10px] text-slate-500 sm:text-xs"
                      >
                        —
                      </div>
                    );
                  }

                  const hasRange =
                    !isDeltaMode &&
                    cell.min_pl != null &&
                    cell.max_pl != null &&
                    Math.abs(cell.max_pl - cell.min_pl) >= 2000;

                  return (
                    <HeatTile
                      key={cIdx}
                      val={cell.ev_pl}
                      prob={cell.prob}
                      rangeText={
                        hasRange
                          ? `${formatSignedUsd(cell.min_pl)} → ${formatSignedUsd(cell.max_pl)}`
                          : undefined
                      }
                      maxAbs={maxAbs}
                      isDelta={isDeltaMode}
                      badge={isBest ? 'BEST' : isWorst ? 'WORST' : null}
                      lang={lang}
                    />
                  );
                })}

                {/* Right Marginal Cell (Desktop) */}
                <div
                  className={`hidden sm:flex flex-col items-center justify-center rounded-xl border px-2 py-2 text-center ${
                    rowMarg?.ev_pl != null && rowMarg.ev_pl >= 0
                      ? 'border-emerald-500/35 bg-emerald-950/50'
                      : 'border-rose-500/35 bg-rose-950/50'
                  }`}
                >
                  <div
                    className={`text-sm font-extrabold ${
                      rowMarg?.ev_pl != null && rowMarg.ev_pl >= 0
                        ? 'text-emerald-300'
                        : 'text-rose-300'
                    }`}
                  >
                    {rowMarg?.ev_pl != null ? formatSignedUsd(rowMarg.ev_pl) : '—'}
                  </div>
                  <div className="mt-0.5 truncate text-[10px] text-slate-300">
                    {row.cover_side === 'FAV_COVER'
                      ? `${favShort} ${favSpdStr}`
                      : `${dogShort} ${dogSpdStr}`}
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* BOTTOM MARGINAL BAR: FAV COVER vs DOG COVER (50/50 split) */}
        {favMarg && dogMarg && (
          <div className="grid grid-cols-1 gap-1.5 pt-1 sm:grid-cols-2">
            <MarginalBanner
              title={`${tr(lang, 'coverSummaryPrefix')}: ${favShort} ${favSpdStr} cover`}
              prob={favMarg.prob}
              evPl={favMarg.ev_pl}
              sub={tr(lang, 'regardlessOu')}
              lang={lang}
              isDelta={isDeltaMode}
            />
            <MarginalBanner
              title={`${tr(lang, 'coverSummaryPrefix')}: ${dogShort} ${dogSpdStr} cover`}
              prob={dogMarg.prob}
              evPl={dogMarg.ev_pl}
              sub={tr(lang, 'regardlessOu')}
              lang={lang}
              isDelta={isDeltaMode}
            />
          </div>
        )}
      </div>
    );
  }

  // ==================== FALLBACK / COMPACT DYNAMIC MATRIX (2x4 / 3x4) ====================
  if (!dynMatrix || !dynMatrix.rows || !dynMatrix.cols || !dynMatrix.cells) {
    return (
      <div className="rounded-xl border border-slate-800 bg-obsidian/70 p-4 text-sm text-slate-400">
        {tr(lang, 'bmEmpty')}
      </div>
    );
  }

  const dynRows = dynMatrix.rows;
  const dynCols = dynMatrix.cols;
  const dynCells = dynMatrix.cells;

  const favCode = dynMatrix.fav_team || match.home_team;
  const dogCode = dynMatrix.dog_team || (favCode === match.home_team ? match.away_team : match.home_team);
  const favShort = formatTeamShort(bookMap.sport, favCode);
  const dogShort = formatTeamShort(bookMap.sport, dogCode);
  const favLine = dynMatrix.fav_spread;
  const dogLine = favLine !== null && favLine !== undefined ? -favLine : null;

  const dynVals: number[] = [];
  let bestPos = '';
  let worstPos = '';
  let bV = -Infinity;
  let wV = Infinity;

  dynCells.forEach((row, i) =>
    row.forEach((c, j) => {
      if (c.valid && c.ev_pl !== null) {
        dynVals.push(Math.abs(c.ev_pl));
        if (c.ev_pl > bV) { bV = c.ev_pl; bestPos = `${i}_${j}`; }
        if (c.ev_pl < wV) { wV = c.ev_pl; worstPos = `${i}_${j}`; }
      }
    })
  );
  const maxAbsDyn = Math.max(1, ...dynVals);

  const mapDynRow = (key: string, fb: string): string => {
    if (key === 'DOG_COV') return `${dogShort}${dogLine != null ? ` ${formatSigned(dogLine)}` : ''} cover`;
    if (key === 'FAV_COV') return `${favShort}${favLine != null ? ` ${formatSigned(favLine)}` : ''} cover`;
    if (key === 'DOG_WIN') return `${dogShort} ${tr(lang, 'winWord')}`;
    if (key === 'FAV_WIN_NO_COV') return `${favShort} ${tr(lang, 'noCoverWord')}`;
    return fb.replace(/^Cửa dưới(?=\s|$)/, dogShort).replace(/^Cửa trên(?=\s|$)/, favShort);
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="text-base font-bold text-goldSoft">{tr(lang, 'heatmapTitle')}</h4>
          <p className="text-xs text-slate-400">{tr(lang, 'heatmapLegend')}</p>
        </div>
        {grid4 && (
          <div className="inline-flex rounded-xl border border-slate-700 bg-obsidian p-1 text-xs">
            <button
              type="button"
              onClick={() => onViewModeChange('grid4x4')}
              className="rounded-lg px-2.5 py-1.5 font-semibold text-slate-300"
            >
              {tr(lang, 'view4x4')}
            </button>
            <button
              type="button"
              onClick={() => onViewModeChange('dynamic')}
              className="rounded-lg bg-gold/20 px-2.5 py-1.5 font-semibold text-goldSoft"
            >
              {tr(lang, 'viewCompact')}
            </button>
          </div>
        )}
      </div>

      <div className="space-y-1.5">
        <div className="grid grid-cols-[88px_repeat(4,minmax(0,1fr))] sm:grid-cols-[155px_repeat(4,minmax(0,1fr))] items-end gap-1 sm:gap-1.5 text-center">
          <div className="pl-1 text-left text-[11px] font-semibold text-slate-400 sm:text-xs">
            {tr(lang, 'marginAxis')}
          </div>
          {dynCols.map((c) => (
            <div key={c.key} className="px-0.5 py-1">
              <div className="truncate text-[11px] font-bold text-slate-100 sm:text-sm">
                {c.range || translateColKey(lang, c.key, c.label)}
              </div>
              <div className="hidden text-[11px] text-slate-400 sm:block">
                {translateColKey(lang, c.key, c.label)}
              </div>
            </div>
          ))}
        </div>

        {dynRows.map((r, i) => (
          <div
            key={r.key}
            className="grid grid-cols-[88px_repeat(4,minmax(0,1fr))] sm:grid-cols-[155px_repeat(4,minmax(0,1fr))] items-stretch gap-1 sm:gap-1.5"
          >
            <div className="flex items-center rounded-xl bg-panelSoft/80 px-2 py-2.5 text-[11px] font-bold leading-tight text-slate-100 sm:px-3 sm:text-sm">
              {mapDynRow(r.key, r.label)}
            </div>
            {dynCols.map((_, j) => {
              const cell = dynCells[i]?.[j];
              if (!cell || !cell.valid || cell.ev_pl === null) {
                return (
                  <div
                    key={j}
                    className="flex items-center justify-center rounded-xl bg-obsidian/90 text-[11px] text-slate-500"
                  >
                    —
                  </div>
                );
              }
              return (
                <HeatTile
                  key={j}
                  val={cell.ev_pl}
                  prob={cell.prob}
                  maxAbs={maxAbsDyn}
                  badge={
                    bestPos === `${i}_${j}` ? 'BEST' : worstPos === `${i}_${j}` ? 'WORST' : null
                  }
                  lang={lang}
                />
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

function HeatTile({
  val,
  prob,
  rangeText,
  maxAbs,
  isDelta = false,
  badge,
  lang,
}: {
  val: number;
  prob?: number;
  rangeText?: string;
  maxAbs: number;
  isDelta?: boolean;
  badge?: 'BEST' | 'WORST' | null;
  lang: Lang;
}) {
  const isExtreme = badge === 'BEST' || badge === 'WORST';
  return (
    <div
      style={getHeatStyle(val, maxAbs, isDelta)}
      className={`relative flex flex-col items-center justify-center rounded-xl border px-1 py-2 text-center transition sm:px-2 sm:py-2.5 ${
        isExtreme ? 'ring-2 ring-amber-400 shadow-lg shadow-amber-500/15 z-10' : ''
      }`}
    >
      {isExtreme && (
        <span className="absolute -top-2.5 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-amber-400 px-1.5 py-0.5 text-[9px] font-extrabold tracking-tight text-slate-950 shadow sm:px-2 sm:text-[10px]">
          {badge === 'BEST' ? tr(lang, 'booksBest') : tr(lang, 'booksWorst')}
        </span>
      )}
      <div
        className={`font-extrabold tracking-tight text-white ${
          isExtreme ? 'mt-1' : ''
        } text-xs sm:text-base`}
      >
        {formatSignedUsd(val)}
      </div>
      {rangeText && (
        <div className="mt-0.5 hidden text-[10px] text-white/80 sm:block">
          {rangeText}
        </div>
      )}
      {prob !== undefined && (
        <div className="mt-1 inline-block rounded bg-black/35 px-1.5 py-0.5 text-[10px] font-semibold text-white/95 sm:px-2 sm:text-xs">
          {formatProbBadge(prob)}
        </div>
      )}
    </div>
  );
}

function MarginalBanner({
  title,
  prob,
  evPl,
  sub,
  lang,
  isDelta = false,
}: {
  title: string;
  prob?: number;
  evPl: number | null;
  sub?: string;
  lang: Lang;
  isDelta?: boolean;
}) {
  const isPos = evPl !== null && evPl >= 0;
  const cls = isDelta
    ? 'border-sky-500/40 bg-sky-950/35 text-sky-200'
    : isPos
    ? 'border-emerald-500/45 bg-emerald-950/45 text-emerald-200'
    : 'border-rose-500/45 bg-rose-950/45 text-rose-200';
  const numCls = isDelta
    ? isPos
      ? 'text-sky-300'
      : 'text-rose-300'
    : isPos
    ? 'text-emerald-300'
    : 'text-rose-300';

  return (
    <div className={`rounded-xl border px-2.5 py-2 text-center sm:px-3 ${cls}`}>
      <div className="text-[11px] font-semibold sm:text-xs">
        {title}
        {prob !== undefined ? ` (${formatProbBadge(prob)})` : ''}
      </div>
      <div className={`mt-0.5 text-xs font-extrabold sm:text-sm ${numCls}`}>
        {isDelta
          ? `Δ ${evPl != null ? formatSignedUsd(evPl) : '—'}`
          : `${isPos ? tr(lang, 'vegasExpProfit') : tr(lang, 'vegasExpLoss')}: ${
              evPl != null ? formatSignedUsd(evPl) : '—'
            }`}
      </div>
      {sub && <div className="hidden text-[10px] opacity-80 sm:block">{sub}</div>}
    </div>
  );
}
