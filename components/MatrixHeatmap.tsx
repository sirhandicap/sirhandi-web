'use client';

import { useState, type CSSProperties } from 'react';
import type { BookMapRow, MatchRow, MatrixCell } from '@/lib/supabase';
import { formatProbBadge, formatSigned, formatSignedUsd } from '@/lib/format';
import { formatTeamShort } from '@/lib/teams';

interface Props {
  match: MatchRow;
  bookMap: BookMapRow;
  viewMode: 'static' | 'dynamic';
  onViewModeChange: (m: 'static' | 'dynamic') => void;
}

function getHeatStyle(val: number | null, maxAbs: number): CSSProperties {
  if (val === null || maxAbs <= 0) {
    return { backgroundColor: '#131926' };
  }
  const ratio = Math.max(-1, Math.min(1, val / maxAbs));
  if (ratio >= 0.04) {
    const alpha = 0.22 + 0.52 * ratio;
    return {
      backgroundColor: `rgba(22, 163, 74, ${alpha.toFixed(2)})`,
      borderColor: `rgba(74, 222, 128, ${(0.18 + 0.35 * ratio).toFixed(2)})`,
    };
  }
  if (ratio <= -0.04) {
    const abs = Math.abs(ratio);
    const alpha = 0.22 + 0.55 * abs;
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
  if (maxProb <= 0 || prob <= 0) return { backgroundColor: '#121826' };
  const ratio = Math.min(1, prob / maxProb);
  const alpha = 0.14 + 0.52 * ratio;
  return {
    backgroundColor: `rgba(212, 175, 55, ${alpha.toFixed(2)})`,
    borderColor: `rgba(238, 210, 120, ${(0.18 + 0.38 * ratio).toFixed(2)})`,
  };
}

function expandDynamicColLabel(label: string): string {
  return label
    .replace(/\bU xa\b/g, 'Under sâu')
    .replace(/\bU sát\b/g, 'Under sát')
    .replace(/\bO sát\b/g, 'Over sát')
    .replace(/\bO xa\b/g, 'Over sâu');
}

export function MatrixHeatmap({ match, bookMap, viewMode, onViewModeChange }: Props) {
  const [soccerSubTab, setSoccerSubTab] = useState<'pl' | 'dc'>('pl');
  const m2d = bookMap.matrix_2d || {};
  const isSoccer = bookMap.sport === 'SOCCER';

  if (isSoccer) {
    const pl = m2d.pl;
    const ou = m2d.ou;
    const line = m2d.line ?? 2.5;
    const dcGrid = m2d.dc_grid;

    if (!pl && !dcGrid) {
      return (
        <div className="rounded-xl border border-slate-800 bg-obsidian/70 p-4 text-sm text-slate-400">
          Trận này chưa đủ dữ liệu ma trận 2 chiều.
        </div>
      );
    }

    const rowKeys: Array<'H' | 'X' | 'A'> = ['H', 'X', 'A'];
    const rowLabels: Record<'H' | 'X' | 'A', string> = {
      H: `${match.home_team} thắng`,
      X: 'Hòa (Draw)',
      A: `${match.away_team} thắng`,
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
          if (vU > bestVal) { bestVal = vU; bestKey = `${k}_U`; }
          if (vU < worstVal) { worstVal = vU; worstKey = `${k}_U`; }
          if (vO > bestVal) { bestVal = vO; bestKey = `${k}_O`; }
          if (vO < worstVal) { worstVal = vO; worstKey = `${k}_O`; }
        } else {
          allPlVals.push(Math.abs(pl[k]));
          if (pl[k] > bestVal) { bestVal = pl[k]; bestKey = `${k}_1X2`; }
          if (pl[k] < worstVal) { worstVal = pl[k]; worstKey = `${k}_1X2`; }
        }
      });
    }
    const maxAbs = Math.max(1, ...allPlVals);

    return (
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="text-base font-bold text-goldSoft">
              Ma trận kịch bản Bóng đá
            </h4>
            <p className="text-xs text-slate-400">
              Xanh lá = nhà cái lời · Đỏ = nhà cái lỗ (tiền dồn vào cửa đó)
            </p>
          </div>
          {pl && dcGrid && (
            <div className="inline-flex rounded-xl border border-slate-700 bg-obsidian p-1 text-xs">
              <button
                type="button"
                onClick={() => setSoccerSubTab('pl')}
                className={`rounded-lg px-3 py-1.5 font-semibold ${
                  soccerSubTab === 'pl' ? 'bg-gold/20 text-goldSoft' : 'text-slate-300'
                }`}
              >
                P/L Nhà cái (1X2 × Over/Under)
              </button>
              <button
                type="button"
                onClick={() => setSoccerSubTab('dc')}
                className={`rounded-lg px-3 py-1.5 font-semibold ${
                  soccerSubTab === 'dc' ? 'bg-gold/20 text-goldSoft' : 'text-slate-300'
                }`}
              >
                Xác suất Dixon-Coles
              </button>
            </div>
          )}
        </div>

        {pl && (soccerSubTab === 'pl' || !dcGrid) && (
          <div className="overflow-x-auto pb-1">
            <table className="w-full min-w-[440px] border-separate border-spacing-1.5 text-center">
              <thead>
                <tr className="text-sm font-semibold text-silver">
                  <th className="w-44 py-2 text-left pl-2">Kết cục</th>
                  {ou && <th className="py-2">Under {line}</th>}
                  {ou && <th className="py-2">Over {line}</th>}
                  <th className="py-2">Riêng 1X2</th>
                </tr>
              </thead>
              <tbody>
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
                    <tr key={k}>
                      <td className="rounded-xl bg-panelSoft/70 px-3 py-3 text-left">
                        <div className="text-sm font-semibold text-slate-100">{rowLabels[k]}</div>
                        {probK != null && (
                          <div className="text-xs text-slate-400">
                            Xác suất thị trường: {Math.round(Number(probK) * 100)}%
                          </div>
                        )}
                      </td>
                      {ou && pU !== null && (
                        <td
                          style={getHeatStyle(pU, maxAbs)}
                          className="rounded-xl border px-3 py-3"
                        >
                          <div className="text-base font-bold text-white">
                            {formatSignedUsd(pU)}
                          </div>
                          {bestKey === `${k}_U` && (
                            <span className="mt-1 inline-block rounded bg-black/30 px-1.5 py-0.5 text-xs font-semibold text-emerald-200">
                              ▲ Tốt nhất
                            </span>
                          )}
                          {worstKey === `${k}_U` && (
                            <span className="mt-1 inline-block rounded bg-black/30 px-1.5 py-0.5 text-xs font-semibold text-rose-200">
                              ▼ Tệ nhất
                            </span>
                          )}
                        </td>
                      )}
                      {ou && pO !== null && (
                        <td
                          style={getHeatStyle(pO, maxAbs)}
                          className="rounded-xl border px-3 py-3"
                        >
                          <div className="text-base font-bold text-white">
                            {formatSignedUsd(pO)}
                          </div>
                          {bestKey === `${k}_O` && (
                            <span className="mt-1 inline-block rounded bg-black/30 px-1.5 py-0.5 text-xs font-semibold text-emerald-200">
                              ▲ Tốt nhất
                            </span>
                          )}
                          {worstKey === `${k}_O` && (
                            <span className="mt-1 inline-block rounded bg-black/30 px-1.5 py-0.5 text-xs font-semibold text-rose-200">
                              ▼ Tệ nhất
                            </span>
                          )}
                        </td>
                      )}
                      <td
                        style={getHeatStyle(pl[k], maxAbs)}
                        className="rounded-xl border px-3 py-3"
                      >
                        <div className="text-base font-bold text-white">
                          {formatSignedUsd(pl[k])}
                        </div>
                        {!ou && bestKey === `${k}_1X2` && (
                          <span className="mt-1 inline-block rounded bg-black/30 px-1.5 py-0.5 text-xs font-semibold text-emerald-200">
                            ▲ Tốt nhất
                          </span>
                        )}
                        {!ou && worstKey === `${k}_1X2` && (
                          <span className="mt-1 inline-block rounded bg-black/30 px-1.5 py-0.5 text-xs font-semibold text-rose-200">
                            ▼ Tệ nhất
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {dcGrid && (soccerSubTab === 'dc' || !pl) && (
          <div className="overflow-x-auto pb-1">
            {(() => {
              const maxP = Math.max(
                1,
                ...dcGrid.cells.flat().map((c) => (c.valid ? c.prob : 0))
              );
              return (
                <table className="w-full min-w-[460px] border-separate border-spacing-1.5 text-center">
                  <thead>
                    <tr className="text-sm font-semibold text-goldSoft">
                      <th className="w-40 py-2 text-left pl-2 text-silver">Hiệu số \ Tổng bàn</th>
                      {dcGrid.cols.map((c) => (
                        <th key={c.label} className="py-2">
                          <div>{c.label}</div>
                          <div className="text-xs font-normal text-slate-400">
                            {formatProbBadge(c.prob)}
                          </div>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {dcGrid.rows.map((r, i) => (
                      <tr key={r.label}>
                        <td className="rounded-xl bg-panelSoft/70 px-3 py-2.5 text-left">
                          <div className="text-sm font-semibold text-slate-100">{r.label}</div>
                          <div className="text-xs text-slate-400">{formatProbBadge(r.prob)}</div>
                        </td>
                        {dcGrid.cols.map((_, j) => {
                          const cell = dcGrid.cells[i]?.[j];
                          if (!cell || !cell.valid || cell.prob <= 0) {
                            return (
                              <td
                                key={j}
                                className="rounded-xl bg-obsidian/80 px-2 py-2.5 text-xs text-slate-500"
                              >
                                Không thể
                              </td>
                            );
                          }
                          return (
                            <td
                              key={j}
                              style={getProbHeatStyle(cell.prob, maxP)}
                              className="rounded-xl border px-2 py-2.5"
                            >
                              <div className="text-sm font-bold text-white">
                                {formatProbBadge(cell.prob)}
                              </div>
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              );
            })()}
          </div>
        )}
      </div>
    );
  }

  // ==================== NBA / NFL HEATMAP ====================
  const staticGrid = m2d.static_grid;
  const dynMatrix = m2d.dynamic || (m2d.rows && m2d.cols && m2d.cells ? m2d : null);
  const activeMode = viewMode === 'static' && staticGrid ? 'static' : 'dynamic';

  const homeShort = formatTeamShort(bookMap.sport, match.home_team);
  const awayShort = formatTeamShort(bookMap.sport, match.away_team);
  const favCode = dynMatrix?.fav_team || match.home_team;
  const dogCode =
    dynMatrix?.dog_team ||
    (favCode === match.home_team ? match.away_team : match.home_team);
  const favShort = formatTeamShort(bookMap.sport, favCode);
  const dogShort = formatTeamShort(bookMap.sport, dogCode);
  const favLine = dynMatrix?.fav_spread;
  const dogLine = favLine !== null && favLine !== undefined ? -favLine : null;

  const mapDynamicRowLabel = (key: string, fallback: string): string => {
    if (key === 'DOG_COV') {
      return `${dogShort}${dogLine != null ? ` ${formatSigned(dogLine)}` : ''} cover`;
    }
    if (key === 'FAV_COV') {
      return `${favShort}${favLine != null ? ` ${formatSigned(favLine)}` : ''} cover`;
    }
    if (key === 'DOG_WIN') {
      return `${dogShort} thắng`;
    }
    if (key === 'FAV_WIN_NO_COV') {
      return `${favShort} thắng, không cover`;
    }
    return fallback
      .replace(/^Cửa dưới\b/, dogShort)
      .replace(/^Cửa trên\b/, favShort);
  };

  const mapStaticRowLabel = (label: string): string => {
    return label
      .replace(/^Chủ\b/, homeShort)
      .replace(/^Khách\b/, awayShort);
  };

  const renderCells = (
    rows: Array<{ label: string; prob?: number }>,
    cols: Array<{ label: string; prob?: number; range?: string }>,
    cells: MatrixCell[][]
  ) => {
    const vals: number[] = [];
    cells.forEach((row) =>
      row.forEach((c) => {
        if (c.valid && c.ev_pl !== null) vals.push(Math.abs(c.ev_pl));
      })
    );
    const maxAbs = Math.max(1, ...vals);

    return (
      <div className="overflow-x-auto pb-1">
        <div className="mb-2 text-center text-sm font-semibold text-goldSoft">
          Tổng điểm 2 đội (Total Combined Points)
        </div>
        <table className="w-full min-w-[560px] border-separate border-spacing-1.5 text-center">
          <thead>
            <tr>
              <th className="w-44 px-2 py-2 text-left text-sm font-semibold text-slate-300">
                Cách biệt
              </th>
              {cols.map((c) => (
                <th key={c.label} className="px-2 py-2">
                  <div className="text-sm font-bold text-slate-100">{c.label}</div>
                  {c.range && <div className="text-xs font-normal text-slate-400">{c.range}</div>}
                  {c.prob !== undefined && (
                    <div className="text-xs font-medium text-silver">{formatProbBadge(c.prob)}</div>
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.label}>
                <td className="rounded-xl bg-panelSoft/75 px-3 py-2.5 text-left">
                  <div className="text-sm font-semibold leading-snug text-slate-100">{r.label}</div>
                  {r.prob !== undefined && (
                    <div className="mt-0.5 text-xs font-medium text-slate-400">
                      {formatProbBadge(r.prob)}
                    </div>
                  )}
                </td>
                {cols.map((_, j) => {
                  const cell = cells[i]?.[j];
                  if (!cell || !cell.valid || cell.ev_pl === null) {
                    return (
                      <td
                        key={j}
                        className="rounded-xl border border-slate-800/70 bg-obsidian/90 px-2 py-3 text-xs text-slate-500"
                      >
                        Not possible
                      </td>
                    );
                  }
                  const hasRange =
                    cell.min_pl !== undefined &&
                    cell.min_pl !== null &&
                    cell.max_pl !== undefined &&
                    cell.max_pl !== null &&
                    Math.abs(cell.max_pl - cell.min_pl) >= 2000;

                  return (
                    <td
                      key={j}
                      style={getHeatStyle(cell.ev_pl, maxAbs)}
                      className="rounded-xl border px-2 py-2.5 transition hover:brightness-110"
                    >
                      <div className="text-base font-bold tracking-tight text-white">
                        {formatSignedUsd(cell.ev_pl)}
                      </div>
                      {hasRange && (
                        <div className="mt-0.5 text-[11px] text-white/80">
                          {formatSignedUsd(cell.min_pl)} → {formatSignedUsd(cell.max_pl)}
                        </div>
                      )}
                      <div className="mt-1.5 inline-block rounded-md bg-black/35 px-2 py-0.5 text-xs font-semibold text-white/95">
                        {formatProbBadge(cell.prob)}
                      </div>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  };

  const formattedStaticRows = staticGrid
    ? staticGrid.rows.map((r) => ({ ...r, label: mapStaticRowLabel(r.label) }))
    : [];
  const formattedDynRows = dynMatrix?.rows
    ? dynMatrix.rows.map((r) => ({ label: mapDynamicRowLabel(r.key, r.label) }))
    : [];
  const formattedDynCols = dynMatrix?.cols
    ? dynMatrix.cols.map((c) => ({ ...c, label: expandDynamicColLabel(c.label) }))
    : [];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="text-base font-bold text-goldSoft">
            Ma trận kịch bản 2D (Exposure Heatmap)
          </h4>
          <p className="text-xs text-slate-400">
            Xanh lá = Vegas lời · Đỏ = Vegas lỗ · Ô số % là xác suất xảy ra kịch bản
          </p>
        </div>

        {staticGrid && dynMatrix && (
          <div className="inline-flex rounded-xl border border-slate-700 bg-obsidian p-1 text-xs">
            <button
              type="button"
              onClick={() => onViewModeChange('static')}
              className={`rounded-lg px-3 py-1.5 font-semibold transition ${
                activeMode === 'static'
                  ? 'bg-gold/20 text-goldSoft'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              Chi tiết ({staticGrid.rows.length}×{staticGrid.cols.length})
            </button>
            <button
              type="button"
              onClick={() => onViewModeChange('dynamic')}
              className={`rounded-lg px-3 py-1.5 font-semibold transition ${
                activeMode === 'dynamic'
                  ? 'bg-gold/20 text-goldSoft'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              Gọn theo Line ({dynMatrix.rows?.length || 2}×{dynMatrix.cols?.length || 4})
            </button>
          </div>
        )}
      </div>

      {activeMode === 'static' && staticGrid
        ? renderCells(formattedStaticRows, staticGrid.cols, staticGrid.cells)
        : dynMatrix && dynMatrix.cells
        ? renderCells(formattedDynRows, formattedDynCols, dynMatrix.cells)
        : (
          <div className="rounded-xl border border-slate-800 bg-obsidian/70 p-4 text-sm text-slate-400">
            Hãy chạy lại syncWebNow() trong Apps Script để nạp ma trận chi tiết.
          </div>
        )}
    </div>
  );
}
