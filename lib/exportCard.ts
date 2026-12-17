import type { BookMapRow, MatchRow } from './supabase';
import { formatKickoffVN, formatProbBadge, formatSignedUsd, formatUsd } from './format';
import { expandBettingText, formatTeamFull, formatTeamShort } from './teams';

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
    const alpha = 0.25 + 0.55 * ratio;
    return `rgba(22, 163, 74, ${alpha.toFixed(2)})`;
  }
  if (ratio < -0.04) {
    const alpha = 0.25 + 0.58 * Math.abs(ratio);
    return `rgba(185, 28, 28, ${alpha.toFixed(2)})`;
  }
  return '#1F2937';
}

function formatColLabel(raw: string): string {
  return raw
    .replace(/\bU xa\b/g, 'Under sâu')
    .replace(/\bU sát\b/g, 'Under sát')
    .replace(/\bO sát\b/g, 'Over sát')
    .replace(/\bO xa\b/g, 'Over sâu');
}

export async function downloadMatchBookMapCard(
  match: MatchRow,
  bm: BookMapRow,
  mode: 'static' | 'dynamic' | 'soccer'
) {
  const W = 1080;
  const staticGrid = bm.matrix_2d?.static_grid;
  const dyn = bm.matrix_2d?.dynamic || (bm.matrix_2d?.rows ? bm.matrix_2d : null);
  const isSoccer = bm.sport === 'SOCCER';

  const rowCount =
    mode === 'static' && staticGrid
      ? staticGrid.rows.length
      : isSoccer
      ? 3
      : dyn?.rows?.length || 2;
  const cellH = mode === 'static' ? 104 : 112;
  const H = Math.max(920, 440 + rowCount * cellH + 140);

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.fillStyle = '#080C15';
  ctx.fillRect(0, 0, W, H);

  const grad = ctx.createRadialGradient(W / 2, 0, 50, W / 2, 0, 750);
  grad.addColorStop(0, 'rgba(212, 175, 55, 0.14)');
  grad.addColorStop(1, 'rgba(8, 12, 21, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  drawRoundedRect(ctx, 40, 36, W - 80, 118, 20);
  ctx.fillStyle = '#101726';
  ctx.fill();
  ctx.strokeStyle = 'rgba(212, 175, 55, 0.35)';
  ctx.lineWidth = 2;
  ctx.stroke();

  const logo = await loadImage('/logo.png');
  if (logo) {
    ctx.save();
    drawRoundedRect(ctx, 64, 56, 78, 78, 14);
    ctx.clip();
    ctx.drawImage(logo, 64, 56, 78, 78);
    ctx.restore();
  }

  ctx.fillStyle = '#EED278';
  ctx.font = 'bold 34px system-ui, -apple-system, sans-serif';
  ctx.fillText('SIR HANDICAP', 160, 92);

  ctx.fillStyle = '#94A3B8';
  ctx.font = '500 20px system-ui, -apple-system, sans-serif';
  ctx.fillText('Market Book Map · Phân tích dòng tiền thị trường', 160, 124);

  const sportBadge = `${bm.sport} · ${formatUsd(bm.total_stake_usd)}`;
  ctx.font = 'bold 22px system-ui, -apple-system, sans-serif';
  const bw = ctx.measureText(sportBadge).width + 36;
  drawRoundedRect(ctx, W - 64 - bw, 68, bw, 50, 12);
  ctx.fillStyle = 'rgba(212, 175, 55, 0.14)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(212, 175, 55, 0.45)';
  ctx.stroke();
  ctx.fillStyle = '#EED278';
  ctx.fillText(sportBadge, W - 64 - bw + 18, 100);

  const homeFull = formatTeamFull(bm.sport, match.home_team);
  const awayFull = formatTeamFull(bm.sport, match.away_team);
  const title = isSoccer ? `${homeFull} vs ${awayFull}` : `${awayFull} @ ${homeFull}`;
  ctx.fillStyle = '#F8FAFC';
  ctx.font = title.length > 36 ? 'bold 34px system-ui, -apple-system, sans-serif' : 'bold 40px system-ui, -apple-system, sans-serif';
  ctx.fillText(title, 44, 214);

  ctx.fillStyle = '#94A3B8';
  ctx.font = '500 22px system-ui, -apple-system, sans-serif';
  ctx.fillText(
    `${match.league || bm.sport}  ·  ${formatKickoffVN(match.kickoff_at)} +07`,
    44,
    250
  );

  const sum = bm.summary || {};
  const needsRaw = sum.vegas_needs || sum.diag_note || 'Đang theo dõi';
  const needsText = expandBettingText(needsRaw, bm.sport, match.home_team, match.away_team);
  drawRoundedRect(ctx, 44, 274, W - 88, 92, 16);
  ctx.fillStyle = '#121C2E';
  ctx.fill();
  ctx.strokeStyle = '#26344E';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = '#94A3B8';
  ctx.font = '600 18px system-ui, -apple-system, sans-serif';
  ctx.fillText('Vegas Needs · Tín hiệu thị trường', 68, 306);

  ctx.fillStyle = '#EED278';
  ctx.font = 'bold 26px system-ui, -apple-system, sans-serif';
  ctx.fillText(needsText.slice(0, 62), 68, 344);

  if (sum.book_win_pct != null && sum.book_loss_pct != null) {
    const wlText = `Lời ${Math.round(sum.book_win_pct)}% · Lỗ ${Math.round(sum.book_loss_pct)}%`;
    ctx.fillStyle = '#34D399';
    ctx.font = 'bold 24px system-ui, -apple-system, sans-serif';
    const wlw = ctx.measureText(wlText).width;
    ctx.fillText(wlText, W - 68 - wlw, 338);
  }

  const startY = 400;
  const labelW = 225;
  const gridX = 44 + labelW;
  const gridW = W - 88 - labelW;

  if (isSoccer && bm.matrix_2d?.pl) {
    const pl = bm.matrix_2d.pl;
    const ou = bm.matrix_2d.ou;
    const line = bm.matrix_2d.line ?? 2.5;
    const cols = ou ? [`Under ${line}`, `Over ${line}`, '1X2 Riêng'] : ['1X2 P/L'];
    const rowKeys: Array<'H' | 'X' | 'A'> = ['H', 'X', 'A'];
    const rowLabels = {
      H: `${homeFull.slice(0, 14)} thắng`,
      X: 'Hòa (Draw)',
      A: `${awayFull.slice(0, 14)} thắng`,
    };
    const vals: number[] = [];
    rowKeys.forEach((k) => {
      vals.push(pl[k]);
      if (ou) {
        vals.push(pl[k] + ou.U);
        vals.push(pl[k] + ou.O);
      }
    });
    const maxAbs = Math.max(1, ...vals.map((v) => Math.abs(v)));
    const colW = gridW / cols.length;

    cols.forEach((c, j) => {
      ctx.fillStyle = '#CBD5E1';
      ctx.font = 'bold 22px system-ui, -apple-system, sans-serif';
      const tw = ctx.measureText(c).width;
      ctx.fillText(c, gridX + j * colW + (colW - tw) / 2, startY - 12);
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
        const tw = ctx.measureText(txt).width;
        ctx.fillText(txt, x + (colW - 10 - tw) / 2, y + cellH / 2 + 10);
      });
    });
  } else {
    const favShort = formatTeamShort(bm.sport, dyn?.fav_team || match.home_team);
    const dogShort = formatTeamShort(
      bm.sport,
      dyn?.dog_team || (dyn?.fav_team === match.home_team ? match.away_team : match.home_team)
    );
    const rawRows: Array<{ label: string }> =
      mode === 'static' && staticGrid
        ? staticGrid.rows.map((r) => ({
            label: r.label
              .replace(/^Chủ\b/, formatTeamShort(bm.sport, match.home_team))
              .replace(/^Khách\b/, formatTeamShort(bm.sport, match.away_team)),
          }))
        : (dyn?.rows || []).map((r) => ({
            label: r.label
              .replace(/^Cửa trên\b/, favShort)
              .replace(/^Cửa dưới\b/, dogShort),
          }));
    const rawCols: Array<{ label: string }> =
      mode === 'static' && staticGrid
        ? staticGrid.cols
        : (dyn?.cols || []).map((c) => ({ label: formatColLabel(c.label) }));
    const rawCells =
      mode === 'static' && staticGrid
        ? staticGrid.cells
        : dyn?.cells || [];

    if (rawRows.length > 0 && rawCols.length > 0 && rawCells.length > 0) {
      const allVals: number[] = [];
      rawCells.forEach((row) =>
        row.forEach((c) => {
          if (c.valid && c.ev_pl !== null) allVals.push(Math.abs(c.ev_pl));
        })
      );
      const maxAbs = Math.max(1, ...allVals);
      const colW = gridW / rawCols.length;

      rawCols.forEach((c, j) => {
        ctx.fillStyle = '#CBD5E1';
        ctx.font = 'bold 20px system-ui, -apple-system, sans-serif';
        const tw = ctx.measureText(c.label).width;
        ctx.fillText(c.label, gridX + j * colW + (colW - tw) / 2, startY - 14);
      });

      rawRows.forEach((r, i) => {
        const y = startY + i * cellH;
        ctx.fillStyle = '#E2E8F0';
        ctx.font = 'bold 20px system-ui, -apple-system, sans-serif';
        ctx.fillText(r.label.slice(0, 20), 46, y + cellH / 2 + 6);

        rawCols.forEach((_, j) => {
          const cell = rawCells[i]?.[j];
          const x = gridX + j * colW + 4;
          drawRoundedRect(ctx, x, y + 4, colW - 8, cellH - 8, 12);
          if (!cell || !cell.valid || cell.ev_pl === null) {
            ctx.fillStyle = '#131824';
            ctx.fill();
            ctx.fillStyle = '#64748B';
            ctx.font = '500 17px system-ui, -apple-system, sans-serif';
            const txt = 'N/A';
            const tw = ctx.measureText(txt).width;
            ctx.fillText(txt, x + (colW - 8 - tw) / 2, y + cellH / 2 + 6);
          } else {
            ctx.fillStyle = heatFill(cell.ev_pl, maxAbs);
            ctx.fill();
            ctx.fillStyle = '#FFFFFF';
            ctx.font = 'bold 24px system-ui, -apple-system, sans-serif';
            const txt = formatSignedUsd(cell.ev_pl);
            const tw = ctx.measureText(txt).width;
            ctx.fillText(txt, x + (colW - 8 - tw) / 2, y + cellH / 2 - 2);

            ctx.fillStyle = 'rgba(255,255,255,0.85)';
            ctx.font = '600 17px system-ui, -apple-system, sans-serif';
            const pTxt = formatProbBadge(cell.prob);
            const pw = ctx.measureText(pTxt).width;
            ctx.fillText(pTxt, x + (colW - 8 - pw) / 2, y + cellH / 2 + 26);
          }
        });
      });
    }
  }

  ctx.fillStyle = '#64748B';
  ctx.font = '500 19px system-ui, -apple-system, sans-serif';
  ctx.fillText('sirhandi-web.vercel.app  ·  Mô hình ước lượng exposure thị trường (tham khảo)', 44, H - 36);

  const link = document.createElement('a');
  link.download = `SirHandicap_${match.match_key}.png`;
  link.href = canvas.toDataURL('image/png');
  link.click();
}
