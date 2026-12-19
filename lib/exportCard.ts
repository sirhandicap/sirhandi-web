import type { BookMapRow, MatchRow } from './supabase';
import { formatSigned, formatSignedUsd, formatUpdatedVN, formatUsd } from './format';
import { expandBettingText, formatTeamFull, formatTeamShort } from './teams';
import {
  formatKickoffLabel,
  tr,
  translate4x4RowLabel,
  translateColKey,
  translateDynamicText,
  type Lang,
} from './i18n';

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function fitFontText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  startSize: number,
  minSize: number,
  weight: 'bold' | '600' | '500' = 'bold'
): { text: string; size: number } {
  let size = startSize;
  while (size > minSize) {
    ctx.font = `${weight} ${size}px system-ui, -apple-system, sans-serif`;
    if (ctx.measureText(text).width <= maxWidth) {
      return { text, size };
    }
    size -= 1;
  }
  ctx.font = `${weight} ${minSize}px system-ui, -apple-system, sans-serif`;
  let trimmed = text;
  while (trimmed.length > 4 && ctx.measureText(trimmed + '…').width > maxWidth) {
    trimmed = trimmed.slice(0, -1);
  }
  return {
    text: trimmed === text ? text : trimmed.trimEnd() + '…',
    size: minSize,
  };
}

function heatFill(val: number | null, maxAbs: number): string {
  if (val === null || maxAbs <= 0) return '#151B28';
  const ratio = Math.max(-1, Math.min(1, val / maxAbs));
  if (ratio > 0.04) {
    const alpha = 0.28 + 0.52 * ratio;
    return `rgba(22, 163, 74, ${alpha.toFixed(2)})`;
  }
  if (ratio < -0.04) {
    const alpha = 0.28 + 0.56 * Math.abs(ratio);
    return `rgba(185, 28, 28, ${alpha.toFixed(2)})`;
  }
  return '#1F2937';
}

export async function downloadMatchBookMapCard(
  match: MatchRow,
  bm: BookMapRow,
  mode: 'grid4x4' | 'dynamic' | 'soccer',
  lang: Lang = 'vi',
  snapMode: 'PREGAME' | 'INGAME' | 'DELTA' = 'PREGAME'
) {
  const W = 1080;
  const grid4 = bm.matrix_2d?.grid_4x4;
  const dyn = bm.matrix_2d?.dynamic || (bm.matrix_2d?.rows ? bm.matrix_2d : null);
  const isSoccer = bm.sport === 'SOCCER';
  const use4 = !isSoccer && Boolean(grid4 && (mode === 'grid4x4' || !dyn));

  const H = use4 ? 1270 : 1120;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  // Background
  ctx.fillStyle = '#080C15';
  ctx.fillRect(0, 0, W, H);
  const grad = ctx.createRadialGradient(W / 2, 0, 50, W / 2, 0, 780);
  grad.addColorStop(0, 'rgba(212, 175, 55, 0.14)');
  grad.addColorStop(1, 'rgba(8, 12, 21, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  // Header Box
  drawRoundedRect(ctx, 40, 32, W - 80, 112, 20);
  ctx.fillStyle = '#101726';
  ctx.fill();
  ctx.strokeStyle = 'rgba(212, 175, 55, 0.35)';
  ctx.lineWidth = 2;
  ctx.stroke();

  const logo = await loadImage('/logo.png');
  if (logo) {
    ctx.save();
    drawRoundedRect(ctx, 64, 50, 76, 76, 14);
    ctx.clip();
    ctx.drawImage(logo, 64, 50, 76, 76);
    ctx.restore();
  }

  ctx.fillStyle = '#EED278';
  ctx.font = 'bold 34px system-ui, -apple-system, sans-serif';
  ctx.fillText('SIR HANDICAP', 158, 86);

  ctx.fillStyle = '#94A3B8';
  ctx.font = '500 19px system-ui, -apple-system, sans-serif';
  ctx.fillText(tr(lang, 'brandSubtitle'), 158, 118);

  const snapTag =
    snapMode === 'INGAME'
      ? tr(lang, 'snapIngame')
      : snapMode === 'DELTA'
      ? tr(lang, 'snapDelta')
      : tr(lang, 'snapPregame');
  const sportBadge = `${bm.sport} · ${formatUsd(bm.total_stake_usd)} · ${snapTag}`;
  const fittedBadge = fitFontText(ctx, sportBadge, 420, 18, 14, 'bold');
  const bw = ctx.measureText(fittedBadge.text).width + 32;
  drawRoundedRect(ctx, W - 64 - bw, 64, bw, 46, 12);
  ctx.fillStyle = 'rgba(212, 175, 55, 0.14)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(212, 175, 55, 0.45)';
  ctx.stroke();
  ctx.fillStyle = '#EED278';
  ctx.fillText(fittedBadge.text, W - 64 - bw + 16, 94);

  // Matchup Title + Kickoff + Flow recorded time
  const homeFull = formatTeamFull(bm.sport, match.home_team);
  const awayFull = formatTeamFull(bm.sport, match.away_team);
  const title = isSoccer ? `${homeFull} vs ${awayFull}` : `${awayFull} @ ${homeFull}`;
  const fittedTitle = fitFontText(ctx, title, W - 88, 38, 26, 'bold');
  ctx.fillStyle = '#F8FAFC';
  ctx.fillText(fittedTitle.text, 44, 200);

  const updatedLabel = bm.updated_at ? `  ·  ${tr(lang, 'moneyRecordedAt')}: ${formatUpdatedVN(bm.updated_at)} +07` : '';
  const subLine = `${match.league || bm.sport}  ·  ${formatKickoffLabel(match.kickoff_at, lang)}${updatedLabel}`;
  const fittedSub = fitFontText(ctx, subLine, W - 88, 19, 15, '500');
  ctx.fillStyle = '#94A3B8';
  ctx.fillText(fittedSub.text, 44, 232);

  // Row 1 Banner: Vegas Needs (left) + Expected P/L (right, NO overlap, NO %)
  const sum = bm.summary || {};
  const needsText = translateDynamicText(
    lang,
    expandBettingText(
      sum.vegas_needs || sum.diag_note || '—',
      bm.sport,
      match.home_team,
      match.away_team
    )
  );
  const expectedPl =
    sum.expected_pl !== undefined && sum.expected_pl !== null ? Number(sum.expected_pl) : null;

  drawRoundedRect(ctx, 44, 254, W - 88, 86, 16);
  ctx.fillStyle = '#121C2E';
  ctx.fill();
  ctx.strokeStyle = '#26344E';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Left: Vegas Needs
  ctx.fillStyle = '#94A3B8';
  ctx.font = '600 16px system-ui, -apple-system, sans-serif';
  ctx.fillText(tr(lang, 'vegasNeeds'), 66, 282);

  const maxNeedsW = expectedPl !== null ? 680 : W - 132;
  const fittedNeeds = fitFontText(ctx, needsText, maxNeedsW, 24, 17, 'bold');
  ctx.fillStyle = '#EED278';
  ctx.fillText(fittedNeeds.text, 66, 320);

  // Right: Expected P/L (Dollar Only)
  if (expectedPl !== null) {
    const rightX = W - 66;
    const expLabel = tr(lang, 'expectedPl');
    ctx.fillStyle = '#94A3B8';
    ctx.font = '600 16px system-ui, -apple-system, sans-serif';
    ctx.fillText(expLabel, rightX - ctx.measureText(expLabel).width, 282);

    const expVal = formatSignedUsd(expectedPl);
    ctx.fillStyle = expectedPl >= 0 ? '#34D399' : '#FB7185';
    ctx.font = 'bold 28px system-ui, -apple-system, sans-serif';
    ctx.fillText(expVal, rightX - ctx.measureText(expVal).width, 322);
  }

  // Row 2: Best Case & Worst Case side-by-side (NO %)
  const favCode = grid4?.fav_team || dyn?.fav_team || match.home_team;
  const dogCode =
    grid4?.dog_team ||
    dyn?.dog_team ||
    (favCode === match.home_team ? match.away_team : match.home_team);
  const favShort = formatTeamShort(bm.sport, favCode);
  const dogShort = formatTeamShort(bm.sport, dogCode);
  const homeShort = formatTeamShort(bm.sport, match.home_team);
  const awayShort = formatTeamShort(bm.sport, match.away_team);

  const cleanOutcome = (raw?: string | null) => {
    const base = expandBettingText(raw, bm.sport, match.home_team, match.away_team);
    const rep = isSoccer
      ? base
      : base
          .replace(/Cửa trên/g, favShort)
          .replace(/Cửa dưới/g, dogShort)
          .replace(/^Chủ(?=\s|$)/g, homeShort)
          .replace(/^Khách(?=\s|$)/g, awayShort);
    return translateDynamicText(lang, rep);
  };

  const bestPl = sum.best_pl ?? grid4?.best_cell?.ev_pl ?? dyn?.best?.ev_pl ?? null;
  const bestLabel = cleanOutcome(sum.best_label || dyn?.best?.label);
  const worstPl = sum.worst_pl ?? grid4?.worst_cell?.ev_pl ?? dyn?.worst?.ev_pl ?? null;
  const worstLabel = cleanOutcome(sum.worst_label || dyn?.worst?.label);

  const bwBoxW = (W - 88 - 14) / 2;
  const bwY = 354;

  // Best Case box
  drawRoundedRect(ctx, 44, bwY, bwBoxW, 96, 14);
  ctx.fillStyle = '#0F2522';
  ctx.fill();
  ctx.strokeStyle = 'rgba(52, 211, 153, 0.45)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = '#94A3B8';
  ctx.font = '600 15px system-ui, -apple-system, sans-serif';
  ctx.fillText(tr(lang, 'bestCase'), 64, bwY + 26);

  ctx.fillStyle = '#4ADE80';
  ctx.font = 'bold 28px system-ui, -apple-system, sans-serif';
  ctx.fillText(bestPl !== null ? formatSignedUsd(bestPl) : '—', 64, bwY + 60);

  const fittedBest = fitFontText(ctx, bestLabel || '—', bwBoxW - 40, 16, 13, '500');
  ctx.fillStyle = '#CBD5E1';
  ctx.fillText(fittedBest.text, 64, bwY + 84);

  // Worst Case box
  const wx = 44 + bwBoxW + 14;
  drawRoundedRect(ctx, wx, bwY, bwBoxW, 96, 14);
  ctx.fillStyle = '#2B131A';
  ctx.fill();
  ctx.strokeStyle = 'rgba(248, 113, 113, 0.45)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = '#94A3B8';
  ctx.font = '600 15px system-ui, -apple-system, sans-serif';
  ctx.fillText(tr(lang, 'worstCase'), wx + 20, bwY + 26);

  ctx.fillStyle = '#F87171';
  ctx.font = 'bold 28px system-ui, -apple-system, sans-serif';
  ctx.fillText(worstPl !== null ? formatSignedUsd(worstPl) : '—', wx + 20, bwY + 60);

  const fittedWorst = fitFontText(ctx, worstLabel || '—', bwBoxW - 40, 16, 13, '500');
  ctx.fillStyle = '#CBD5E1';
  ctx.fillText(fittedWorst.text, wx + 20, bwY + 84);

  // ==================== 4x4 MATRIX RENDERING (PURE DOLLAR P/L, NO %) ====================
  if (use4 && grid4) {
    const labelW = 228;
    const rightMargW = 144;
    const gridX = 44 + labelW;
    const gridW = W - 88 - labelW - rightMargW - 12;
    const colW = gridW / 4;

    // Top Marginal Under / Over banners (NO %)
    const topY = 474;
    const halfW = (gridW - 10) / 2;
    const uM = grid4.marginals?.under;
    const oM = grid4.marginals?.over;

    const drawTopPill = (x: number, textTop: string, ev: number | null) => {
      const pos = ev !== null && ev >= 0;
      drawRoundedRect(ctx, x, topY, halfW, 66, 12);
      ctx.fillStyle = pos ? '#113A28' : '#4B1820';
      ctx.fill();
      ctx.strokeStyle = pos ? '#22C55E' : '#EF4444';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.fillStyle = pos ? '#BBF7D0' : '#FECACA';
      ctx.font = '600 17px system-ui, -apple-system, sans-serif';
      const w1 = ctx.measureText(textTop).width;
      ctx.fillText(textTop, x + (halfW - w1) / 2, topY + 26);

      const line2 = `${pos ? tr(lang, 'vegasExpProfit') : tr(lang, 'vegasExpLoss')}: ${formatSignedUsd(ev)}`;
      ctx.fillStyle = pos ? '#4ADE80' : '#F87171';
      ctx.font = 'bold 21px system-ui, -apple-system, sans-serif';
      const w2 = ctx.measureText(line2).width;
      ctx.fillText(line2, x + (halfW - w2) / 2, topY + 53);
    };

    if (uM && oM) {
      drawTopPill(gridX, `${tr(lang, 'ifUnder')} ${grid4.total_line}`, uM.ev_pl);
      drawTopPill(gridX + halfW + 10, `${tr(lang, 'ifOver')} ${grid4.total_line}`, oM.ev_pl);
    }

    // Column headers (Range + short label, NO %)
    const headY = 574;
    grid4.cols.forEach((c, j) => {
      const cx = gridX + j * colW + colW / 2;
      ctx.fillStyle = '#F1F5F9';
      ctx.font = 'bold 21px system-ui, -apple-system, sans-serif';
      const tw = ctx.measureText(c.range).width;
      ctx.fillText(c.range, cx - tw / 2, headY);

      const colSub = translateColKey(lang, c.key);
      ctx.fillStyle = '#94A3B8';
      ctx.font = '500 15px system-ui, -apple-system, sans-serif';
      const sw = ctx.measureText(colSub).width;
      ctx.fillText(colSub, cx - sw / 2, headY + 22);
    });

    // Right column header
    ctx.fillStyle = '#EED278';
    ctx.font = 'bold 17px system-ui, -apple-system, sans-serif';
    const rHead = tr(lang, 'rowTotalCol');
    const rhw = ctx.measureText(rHead).width;
    ctx.fillText(rHead, gridX + gridW + 12 + (rightMargW - rhw) / 2, headY + 8);

    const allVals: number[] = [];
    grid4.cells.forEach((r) =>
      r.forEach((c) => {
        if (c.valid && c.ev_pl !== null) allVals.push(Math.abs(c.ev_pl));
      })
    );
    const maxAbs = Math.max(1, ...allVals);

    const startY = 614;
    const cellH = 112;

    grid4.rows.forEach((r, i) => {
      const y = startY + i * (cellH + 10);
      const rLbl = translate4x4RowLabel(
        lang,
        bm.sport,
        r.key,
        r.range,
        grid4.fav_team || match.home_team,
        grid4.dog_team || match.away_team
      );

      // Row header box (auto-fit font so NEVER clipped!)
      drawRoundedRect(ctx, 44, y, labelW - 10, cellH, 12);
      ctx.fillStyle = '#151F33';
      ctx.fill();

      const fittedRow = fitFontText(ctx, rLbl, labelW - 34, 19, 14, 'bold');
      ctx.fillStyle = '#F1F5F9';
      ctx.fillText(fittedRow.text, 58, y + cellH / 2 + 6);

      grid4.cols.forEach((_, j) => {
        const cell = grid4.cells[i]?.[j];
        const x = gridX + j * colW + 4;
        const w = colW - 8;
        const isBest = grid4.best_cell && grid4.best_cell.r === i && grid4.best_cell.c === j;
        const isWorst = grid4.worst_cell && grid4.worst_cell.r === i && grid4.worst_cell.c === j;

        drawRoundedRect(ctx, x, y, w, cellH, 12);
        if (!cell || !cell.valid || cell.ev_pl === null) {
          ctx.fillStyle = '#131824';
          ctx.fill();
        } else {
          ctx.fillStyle = heatFill(cell.ev_pl, maxAbs);
          ctx.fill();
          if (isBest || isWorst) {
            ctx.strokeStyle = '#FACC15';
            ctx.lineWidth = 4;
            ctx.stroke();

            const tag = isBest ? tr(lang, 'booksBest') : tr(lang, 'booksWorst');
            ctx.font = 'bold 13px system-ui, -apple-system, sans-serif';
            const tagW = Math.min(w - 10, ctx.measureText(tag).width + 16);
            drawRoundedRect(ctx, x + (w - tagW) / 2, y - 10, tagW, 24, 8);
            ctx.fillStyle = '#FACC15';
            ctx.fill();
            ctx.fillStyle = '#080C15';
            ctx.fillText(tag, x + (w - ctx.measureText(tag).width) / 2, y + 7);
          }

          ctx.fillStyle = '#FFFFFF';
          ctx.font = 'bold 27px system-ui, -apple-system, sans-serif';
          const txt = formatSignedUsd(cell.ev_pl);
          ctx.fillText(txt, x + (w - ctx.measureText(txt).width) / 2, y + cellH / 2 + 10);
        }
      });

      // Right Marginal Box
      const rm = grid4.marginals?.row_totals?.[i];
      const rx = gridX + gridW + 12;
      const rPos = rm?.ev_pl != null && rm.ev_pl >= 0;
      drawRoundedRect(ctx, rx, y, rightMargW, cellH, 12);
      ctx.fillStyle = rPos ? '#123927' : '#4C1A22';
      ctx.fill();
      ctx.strokeStyle = rPos ? '#22C55E66' : '#EF444466';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.fillStyle = rPos ? '#4ADE80' : '#F87171';
      ctx.font = 'bold 23px system-ui, -apple-system, sans-serif';
      const rTxt = rm?.ev_pl != null ? formatSignedUsd(rm.ev_pl) : '—';
      ctx.fillText(rTxt, rx + (rightMargW - ctx.measureText(rTxt).width) / 2, y + cellH / 2 + 8);
    });

    // Bottom Marginal Bar: Fav Cover vs Dog Cover (NO %)
    const botY = startY + 4 * (cellH + 10) + 14;
    const botW = (W - 88 - 14) / 2;
    const favSpd = grid4.fav_spread != null ? formatSigned(grid4.fav_spread) : '';
    const dogSpd = grid4.fav_spread != null ? formatSigned(-grid4.fav_spread) : '';

    const drawBotBar = (x: number, label: string, ev: number | null) => {
      const pos = ev !== null && ev >= 0;
      drawRoundedRect(ctx, x, botY, botW, 56, 12);
      ctx.fillStyle = pos ? '#113A28' : '#4B1820';
      ctx.fill();
      ctx.strokeStyle = pos ? '#22C55E' : '#EF4444';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      const fullTxt = `${label}: ${formatSignedUsd(ev)}`;
      const fitted = fitFontText(ctx, fullTxt, botW - 28, 20, 15, 'bold');
      ctx.fillStyle = pos ? '#86EFAC' : '#FCA5A5';
      ctx.fillText(fitted.text, x + (botW - ctx.measureText(fitted.text).width) / 2, botY + 35);
    };

    if (grid4.marginals?.fav_cover && grid4.marginals?.dog_cover) {
      drawBotBar(44, `${favShort} ${favSpd} cover`, grid4.marginals.fav_cover.ev_pl);
      drawBotBar(44 + botW + 14, `${dogShort} ${dogSpd} cover`, grid4.marginals.dog_cover.ev_pl);
    }
  } else if (isSoccer && bm.matrix_2d?.pl) {
    // Soccer 1X2 x O/U
    const pl = bm.matrix_2d.pl;
    const ou = bm.matrix_2d.ou;
    const line = bm.matrix_2d.line ?? 2.5;
    const startY = 520;
    const labelW = 230;
    const gridX = 44 + labelW;
    const gridW = W - 88 - labelW;
    const cols = ou ? [`Under ${line}`, `Over ${line}`, '1X2'] : ['1X2'];
    const rowKeys: Array<'H' | 'X' | 'A'> = ['H', 'X', 'A'];
    const rowLabels = {
      H: `${homeFull.slice(0, 15)} ${tr(lang, 'winWord')}`,
      X: tr(lang, 'drawWord'),
      A: `${awayFull.slice(0, 15)} ${tr(lang, 'winWord')}`,
    };
    const vals: number[] = [];
    rowKeys.forEach((k) => {
      vals.push(pl[k]);
      if (ou) vals.push(pl[k] + ou.U, pl[k] + ou.O);
    });
    const maxAbs = Math.max(1, ...vals.map((v) => Math.abs(v)));
    const colW = gridW / cols.length;
    const cellH = 122;

    cols.forEach((c, j) => {
      ctx.fillStyle = '#CBD5E1';
      ctx.font = 'bold 22px system-ui, -apple-system, sans-serif';
      ctx.fillText(c, gridX + j * colW + (colW - ctx.measureText(c).width) / 2, startY - 16);
    });

    rowKeys.forEach((k, i) => {
      const y = startY + i * cellH;
      const fitted = fitFontText(ctx, rowLabels[k], labelW - 20, 20, 15, 'bold');
      ctx.fillStyle = '#E2E8F0';
      ctx.fillText(fitted.text, 48, y + cellH / 2 + 8);
      const rowCells = ou ? [pl[k] + ou.U, pl[k] + ou.O, pl[k]] : [pl[k]];
      rowCells.forEach((val, j) => {
        const x = gridX + j * colW + 5;
        drawRoundedRect(ctx, x, y + 5, colW - 10, cellH - 10, 12);
        ctx.fillStyle = heatFill(val, maxAbs);
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.font = 'bold 28px system-ui, -apple-system, sans-serif';
        const txt = formatSignedUsd(val);
        ctx.fillText(txt, x + (colW - 10 - ctx.measureText(txt).width) / 2, y + cellH / 2 + 10);
      });
    });
  } else if (dyn && dyn.rows && dyn.cols && dyn.cells) {
    const dynRows = dyn.rows;
    const dynCols = dyn.cols;
    const dynCells = dyn.cells;
    const startY = 520;
    const labelW = 230;
    const gridX = 44 + labelW;
    const gridW = W - 88 - labelW;
    const colW = gridW / dynCols.length;
    const cellH = 120;
    const vals: number[] = [];
    dynCells.forEach((r) =>
      r.forEach((c) => {
        if (c.valid && c.ev_pl !== null) vals.push(Math.abs(c.ev_pl));
      })
    );
    const maxAbs = Math.max(1, ...vals);

    dynCols.forEach((c, j) => {
      const lbl = c.range || translateColKey(lang, c.key, c.label);
      ctx.fillStyle = '#CBD5E1';
      ctx.font = 'bold 20px system-ui, -apple-system, sans-serif';
      ctx.fillText(lbl, gridX + j * colW + (colW - ctx.measureText(lbl).width) / 2, startY - 14);
    });
    dynRows.forEach((r, i) => {
      const y = startY + i * cellH;
      const fitted = fitFontText(ctx, r.label, labelW - 20, 19, 14, 'bold');
      ctx.fillStyle = '#E2E8F0';
      ctx.fillText(fitted.text, 46, y + cellH / 2 + 6);
      dynCols.forEach((_, j) => {
        const cell = dynCells[i]?.[j];
        const x = gridX + j * colW + 4;
        drawRoundedRect(ctx, x, y + 4, colW - 8, cellH - 8, 12);
        if (!cell || !cell.valid || cell.ev_pl === null) {
          ctx.fillStyle = '#131824';
          ctx.fill();
        } else {
          ctx.fillStyle = heatFill(cell.ev_pl, maxAbs);
          ctx.fill();
          ctx.fillStyle = '#FFFFFF';
          ctx.font = 'bold 26px system-ui, -apple-system, sans-serif';
          const txt = formatSignedUsd(cell.ev_pl);
          ctx.fillText(txt, x + (colW - 8 - ctx.measureText(txt).width) / 2, y + cellH / 2 + 9);
        }
      });
    });
  }

  // Simulation Disclaimer right above footer
  const discFitted = fitFontText(ctx, `ⓘ ${tr(lang, 'simDisclaimer')}`, W - 88, 15, 12, '500');
  ctx.fillStyle = '#94A3B8';
  ctx.fillText(discFitted.text, 44, H - 56);

  // Footer
  ctx.fillStyle = '#64748B';
  ctx.font = '500 17px system-ui, -apple-system, sans-serif';
  ctx.fillText('sirhandi-web.vercel.app  ·  Sir Handicap Market Book Map', 44, H - 24);

  const link = document.createElement('a');
  link.download = `SirHandicap_${match.match_key}_${lang}.png`;
  link.href = canvas.toDataURL('image/png');
  link.click();
}
