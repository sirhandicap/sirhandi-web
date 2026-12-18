import type { BookMapRow, MatchRow } from './supabase';
import { formatProbBadge, formatSigned, formatSignedUsd, formatUsd } from './format';
import { expandBettingText, formatTeamFull, formatTeamShort } from './teams';
import { formatKickoffLabel, tr, translate4x4RowLabel, translateColKey, translateDynamicText, type Lang } from './i18n';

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

  const H = use4 ? 1140 : 980;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  // Background
  ctx.fillStyle = '#080C15';
  ctx.fillRect(0, 0, W, H);
  const grad = ctx.createRadialGradient(W / 2, 0, 50, W / 2, 0, 750);
  grad.addColorStop(0, 'rgba(212, 175, 55, 0.14)');
  grad.addColorStop(1, 'rgba(8, 12, 21, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  // Header Box
  drawRoundedRect(ctx, 40, 34, W - 80, 114, 20);
  ctx.fillStyle = '#101726';
  ctx.fill();
  ctx.strokeStyle = 'rgba(212, 175, 55, 0.35)';
  ctx.lineWidth = 2;
  ctx.stroke();

  const logo = await loadImage('/logo.png');
  if (logo) {
    ctx.save();
    drawRoundedRect(ctx, 64, 52, 78, 78, 14);
    ctx.clip();
    ctx.drawImage(logo, 64, 52, 78, 78);
    ctx.restore();
  }

  ctx.fillStyle = '#EED278';
  ctx.font = 'bold 34px system-ui, -apple-system, sans-serif';
  ctx.fillText('SIR HANDICAP', 160, 88);

  ctx.fillStyle = '#94A3B8';
  ctx.font = '500 20px system-ui, -apple-system, sans-serif';
  ctx.fillText(tr(lang, 'brandSubtitle'), 160, 120);

  const snapTag =
    snapMode === 'INGAME'
      ? tr(lang, 'snapIngame')
      : snapMode === 'DELTA'
      ? tr(lang, 'snapDelta')
      : tr(lang, 'snapPregame');
  const sportBadge = `${bm.sport} · ${formatUsd(bm.total_stake_usd)} · ${snapTag}`;
  ctx.font = 'bold 19px system-ui, -apple-system, sans-serif';
  const bw = Math.min(440, ctx.measureText(sportBadge).width + 32);
  drawRoundedRect(ctx, W - 64 - bw, 66, bw, 48, 12);
  ctx.fillStyle = 'rgba(212, 175, 55, 0.14)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(212, 175, 55, 0.45)';
  ctx.stroke();
  ctx.fillStyle = '#EED278';
  ctx.fillText(sportBadge, W - 64 - bw + 16, 97);

  // Matchup Title
  const homeFull = formatTeamFull(bm.sport, match.home_team);
  const awayFull = formatTeamFull(bm.sport, match.away_team);
  const title = isSoccer ? `${homeFull} vs ${awayFull}` : `${awayFull} @ ${homeFull}`;
  ctx.fillStyle = '#F8FAFC';
  ctx.font = title.length > 36 ? 'bold 34px system-ui, -apple-system, sans-serif' : 'bold 40px system-ui, -apple-system, sans-serif';
  ctx.fillText(title, 44, 206);

  ctx.fillStyle = '#94A3B8';
  ctx.font = '500 21px system-ui, -apple-system, sans-serif';
  ctx.fillText(`${match.league || bm.sport}  ·  ${formatKickoffLabel(match.kickoff_at, lang)}`, 44, 240);

  // Vegas Needs Summary Banner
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
  drawRoundedRect(ctx, 44, 262, W - 88, 86, 16);
  ctx.fillStyle = '#121C2E';
  ctx.fill();
  ctx.strokeStyle = '#26344E';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = '#94A3B8';
  ctx.font = '600 17px system-ui, -apple-system, sans-serif';
  ctx.fillText(tr(lang, 'vegasNeeds'), 66, 292);

  ctx.fillStyle = '#EED278';
  ctx.font = 'bold 25px system-ui, -apple-system, sans-serif';
  ctx.fillText(needsText.slice(0, 56), 66, 330);

  if (sum.book_win_pct != null && sum.book_loss_pct != null) {
    const wlText = `${tr(lang, 'vegasProfit')} ${Math.round(sum.book_win_pct)}% · ${tr(lang, 'vegasLoss')} ${Math.round(sum.book_loss_pct)}%`;
    ctx.fillStyle = '#34D399';
    ctx.font = 'bold 21px system-ui, -apple-system, sans-serif';
    const wlw = ctx.measureText(wlText).width;
    ctx.fillText(wlText, W - 66 - wlw, 326);
  }

  // ==================== 4x4 MATRIX RENDERING ====================
  if (use4 && grid4) {
    const labelW = 210;
    const rightMargW = 148;
    const gridX = 44 + labelW;
    const gridW = W - 88 - labelW - rightMargW - 12;
    const colW = gridW / 4;

    // Top Marginal Under / Over banners
    const topY = 374;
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
      drawTopPill(gridX, `${tr(lang, 'ifUnder')} ${grid4.total_line} (${formatProbBadge(uM.prob)})`, uM.ev_pl);
      drawTopPill(gridX + halfW + 10, `${tr(lang, 'ifOver')} ${grid4.total_line} (${formatProbBadge(oM.prob)})`, oM.ev_pl);
    }

    // Column headers
    const headY = 472;
    grid4.cols.forEach((c, j) => {
      const cx = gridX + j * colW + colW / 2;
      ctx.fillStyle = '#F1F5F9';
      ctx.font = 'bold 21px system-ui, -apple-system, sans-serif';
      const tw = ctx.measureText(c.range).width;
      ctx.fillText(c.range, cx - tw / 2, headY);
      ctx.fillStyle = '#94A3B8';
      ctx.font = '500 16px system-ui, -apple-system, sans-serif';
      const pw = ctx.measureText(formatProbBadge(c.prob)).width;
      ctx.fillText(formatProbBadge(c.prob), cx - pw / 2, headY + 22);
    });

    // Right column header
    ctx.fillStyle = '#EED278';
    ctx.font = 'bold 17px system-ui, -apple-system, sans-serif';
    const rHead = tr(lang, 'rowTotalCol');
    const rhw = ctx.measureText(rHead).width;
    ctx.fillText(rHead, gridX + gridW + 12 + (rightMargW - rhw) / 2, headY + 6);

    const allVals: number[] = [];
    grid4.cells.forEach((r) => r.forEach((c) => { if (c.valid && c.ev_pl !== null) allVals.push(Math.abs(c.ev_pl)); }));
    const maxAbs = Math.max(1, ...allVals);

    const startY = 512;
    const cellH = 114;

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

      drawRoundedRect(ctx, 44, y, labelW - 10, cellH, 12);
      ctx.fillStyle = '#151F33';
      ctx.fill();
      ctx.fillStyle = '#F1F5F9';
      ctx.font = 'bold 19px system-ui, -apple-system, sans-serif';
      ctx.fillText(rLbl.slice(0, 18), 58, y + 48);
      ctx.fillStyle = '#94A3B8';
      ctx.font = '600 16px system-ui, -apple-system, sans-serif';
      ctx.fillText(formatProbBadge(r.prob), 58, y + 78);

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
            const tagW = Math.min(w - 12, ctx.measureText(tag).width + 16);
            drawRoundedRect(ctx, x + (w - tagW) / 2, y - 10, tagW, 24, 8);
            ctx.fillStyle = '#FACC15';
            ctx.fill();
            ctx.fillStyle = '#080C15';
            ctx.fillText(tag, x + (w - ctx.measureText(tag).width) / 2, y + 7);
          }

          ctx.fillStyle = '#FFFFFF';
          ctx.font = 'bold 25px system-ui, -apple-system, sans-serif';
          const txt = formatSignedUsd(cell.ev_pl);
          ctx.fillText(txt, x + (w - ctx.measureText(txt).width) / 2, y + 58);

          ctx.fillStyle = 'rgba(255,255,255,0.88)';
          ctx.font = '600 17px system-ui, -apple-system, sans-serif';
          const pTxt = formatProbBadge(cell.prob);
          ctx.fillText(pTxt, x + (w - ctx.measureText(pTxt).width) / 2, y + 90);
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
      ctx.font = 'bold 22px system-ui, -apple-system, sans-serif';
      const rTxt = rm?.ev_pl != null ? formatSignedUsd(rm.ev_pl) : '—';
      ctx.fillText(rTxt, rx + (rightMargW - ctx.measureText(rTxt).width) / 2, y + 66);
    });

    // Bottom Marginal Bar: Fav Cover vs Dog Cover
    const botY = startY + 4 * (cellH + 10) + 12;
    const botW = (W - 88 - 14) / 2;
    const favShort = formatTeamShort(bm.sport, grid4.fav_team || match.home_team);
    const dogShort = formatTeamShort(bm.sport, grid4.dog_team || match.away_team);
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
      ctx.fillStyle = pos ? '#86EFAC' : '#FCA5A5';
      ctx.font = 'bold 19px system-ui, -apple-system, sans-serif';
      const fullTxt = `${label}: ${formatSignedUsd(ev)}`;
      ctx.fillText(fullTxt, x + (botW - ctx.measureText(fullTxt).width) / 2, botY + 35);
    };

    if (grid4.marginals?.fav_cover && grid4.marginals?.dog_cover) {
      drawBotBar(
        44,
        `${favShort} ${favSpd} (${formatProbBadge(grid4.marginals.fav_cover.prob)})`,
        grid4.marginals.fav_cover.ev_pl
      );
      drawBotBar(
        44 + botW + 14,
        `${dogShort} ${dogSpd} (${formatProbBadge(grid4.marginals.dog_cover.prob)})`,
        grid4.marginals.dog_cover.ev_pl
      );
    }
  } else if (isSoccer && bm.matrix_2d?.pl) {
    // Soccer 1X2 x O/U
    const pl = bm.matrix_2d.pl;
    const ou = bm.matrix_2d.ou;
    const line = bm.matrix_2d.line ?? 2.5;
    const startY = 415;
    const labelW = 225;
    const gridX = 44 + labelW;
    const gridW = W - 88 - labelW;
    const cols = ou ? [`Under ${line}`, `Over ${line}`, '1X2'] : ['1X2'];
    const rowKeys: Array<'H' | 'X' | 'A'> = ['H', 'X', 'A'];
    const rowLabels = {
      H: `${homeFull.slice(0, 14)} ${tr(lang, 'winWord')}`,
      X: tr(lang, 'drawWord'),
      A: `${awayFull.slice(0, 14)} ${tr(lang, 'winWord')}`,
    };
    const vals: number[] = [];
    rowKeys.forEach((k) => {
      vals.push(pl[k]);
      if (ou) vals.push(pl[k] + ou.U, pl[k] + ou.O);
    });
    const maxAbs = Math.max(1, ...vals.map((v) => Math.abs(v)));
    const colW = gridW / cols.length;
    const cellH = 115;

    cols.forEach((c, j) => {
      ctx.fillStyle = '#CBD5E1';
      ctx.font = 'bold 22px system-ui, -apple-system, sans-serif';
      ctx.fillText(c, gridX + j * colW + (colW - ctx.measureText(c).width) / 2, startY - 16);
    });

    rowKeys.forEach((k, i) => {
      const y = startY + i * cellH;
      ctx.fillStyle = '#E2E8F0';
      ctx.font = 'bold 21px system-ui, -apple-system, sans-serif';
      ctx.fillText(rowLabels[k], 48, y + cellH / 2 + 8);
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
    const startY = 420;
    const labelW = 225;
    const gridX = 44 + labelW;
    const gridW = W - 88 - labelW;
    const colW = gridW / dynCols.length;
    const cellH = 115;
    const vals: number[] = [];
    dynCells.forEach((r) => r.forEach((c) => { if (c.valid && c.ev_pl !== null) vals.push(Math.abs(c.ev_pl)); }));
    const maxAbs = Math.max(1, ...vals);

    dynCols.forEach((c, j) => {
      const lbl = c.range || translateColKey(lang, c.key, c.label);
      ctx.fillStyle = '#CBD5E1';
      ctx.font = 'bold 20px system-ui, -apple-system, sans-serif';
      ctx.fillText(lbl, gridX + j * colW + (colW - ctx.measureText(lbl).width) / 2, startY - 14);
    });
    dynRows.forEach((r, i) => {
      const y = startY + i * cellH;
      ctx.fillStyle = '#E2E8F0';
      ctx.font = 'bold 20px system-ui, -apple-system, sans-serif';
      ctx.fillText(r.label.slice(0, 18), 46, y + cellH / 2 + 6);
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
          ctx.font = 'bold 24px system-ui, -apple-system, sans-serif';
          const txt = formatSignedUsd(cell.ev_pl);
          ctx.fillText(txt, x + (colW - 8 - ctx.measureText(txt).width) / 2, y + cellH / 2);
          ctx.fillStyle = 'rgba(255,255,255,0.85)';
          ctx.font = '600 17px system-ui, -apple-system, sans-serif';
          const pt = formatProbBadge(cell.prob);
          ctx.fillText(pt, x + (colW - 8 - ctx.measureText(pt).width) / 2, y + cellH / 2 + 28);
        }
      });
    });
  }

  // Footer
  ctx.fillStyle = '#64748B';
  ctx.font = '500 18px system-ui, -apple-system, sans-serif';
  ctx.fillText('sirhandi-web.vercel.app  ·  Sir Handicap Market Book Map', 44, H - 30);

  const link = document.createElement('a');
  link.download = `SirHandicap_${match.match_key}_${lang}.png`;
  link.href = canvas.toDataURL('image/png');
  link.click();
}
