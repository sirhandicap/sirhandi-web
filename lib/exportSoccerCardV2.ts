import type { MatchRow } from './supabase';
import {
  fmtAhLine,
  type ExactScoreScenario,
  type SoccerGrid4x4Projection,
} from './soccerVectorEngine';
import { normalizeSoccerLeague } from './soccerLeagues';
import {
  computeSoccerVipSynthesis,
  type VipAxisRecommendation,
} from './soccerVipConclusion';

export interface SoccerBookMapV2Payload {
  version?: string;
  league?: string;
  homeTeam: string;
  awayTeam: string;
  kickoffIso?: string;
  ahHome: number;
  ouLine: number;
  fairAhHome?: number;
  fairOuLine?: number;
  totalDisplayStakeUsd: number;
  hasSideCoverage?: boolean;
  hasTotalCoverage?: boolean;
  grid4: SoccerGrid4x4Projection;
  topBestScores?: ExactScoreScenario[];
  topWorstScores?: ExactScoreScenario[];
  flowBars?: {
    sideHomePct: number;
    totalOverPct: number;
    bigMoneyHomePct: number;
    hasSplitSources?: boolean;
    consensusCode?: string;
    consensusLabelVi?: string;
  } | null;
  publishedAt?: string;
}

const DOMAIN_TEXT = 'sirhandi-web.vercel.app';
const FONT_STACK =
  '"Inter", "Noto Sans", "Microsoft YaHei", system-ui, -apple-system, sans-serif';

/**
 * Làm sạch câu lý do hiển thị cho VIP: bỏ từ ngữ phân cấp thăm dò/tự tin,
 * giữ giọng trung tính để khớp nhãn "Nghiêng về: ...".
 */
export function cleanVipReasonForDisplay(rec: VipAxisRecommendation): string {
  if (rec.level === 'SKIP') {
    return rec.reasonVi;
  }
  return rec.reasonVi
    .replace(/,?\s*vào mức thăm dò[^.]*/gi, '')
    .replace(/,?\s*phù hợp mức thăm dò nhẹ/gi, '')
    .replace(/\s+\./g, '.')
    .trim();
}

function fmtUsd(v: number | null | undefined, signed = false): string {
  const n = Number(v) || 0;
  const abs = Math.abs(n);
  const sign = signed ? (n > 0 ? '+' : n < 0 ? '-' : '') : n < 0 ? '-' : '';
  if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(2).replace(/\.?0+$/, '')}M`;
  if (abs >= 10_000) return `${sign}$${Math.round(abs / 1000)}K`;
  if (abs >= 1000) return `${sign}$${(abs / 1000).toFixed(1).replace(/\.0$/, '')}K`;
  return `${sign}$${Math.round(abs)}`;
}

function fmtKoVn(iso?: string | null): string {
  if (!iso) return '—';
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

function setFont(
  ctx: CanvasRenderingContext2D,
  size: number,
  weight: '800' | '700' | '600' | '500' = '700'
) {
  ctx.font = `${weight} ${size}px ${FONT_STACK}`;
}

function fitText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxW: number,
  startSize: number,
  minSize: number,
  weight: '800' | '700' | '600' | '500' = '700'
): { text: string; size: number } {
  let size = startSize;
  while (size > minSize) {
    setFont(ctx, size, weight);
    if (ctx.measureText(text).width <= maxW) return { text, size };
    size -= 1;
  }
  setFont(ctx, minSize, weight);
  let out = text;
  while (out.length > 4 && ctx.measureText(out + '…').width > maxW) {
    out = out.slice(0, -1);
  }
  return { text: out === text ? text : out.trimEnd() + '…', size: minSize };
}

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxW: number,
  fontSize: number,
  maxLines = 2
): string[] {
  setFont(ctx, fontSize, '500');
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    const test = cur ? `${cur} ${w}` : w;
    if (ctx.measureText(test).width <= maxW) {
      cur = test;
    } else {
      if (cur) lines.push(cur);
      cur = w;
      if (lines.length === maxLines - 1) break;
    }
  }
  if (cur && lines.length < maxLines) lines.push(cur);
  // Nếu còn chữ dư ở dòng cuối thì cắt gọn kèm …
  if (lines.length === maxLines) {
    const usedCount = lines.join(' ').split(/\s+/).length;
    if (usedCount < words.length) {
      let last = lines[maxLines - 1];
      while (last.length > 4 && ctx.measureText(last + '…').width > maxW) {
        last = last.slice(0, -1);
      }
      lines[maxLines - 1] = last.trimEnd() + '…';
    }
  }
  return lines;
}

function cellColors(housePl: number, maxAbs: number): { bg: string; border: string; text: string } {
  const ratio = maxAbs > 0 ? Math.min(1, Math.abs(housePl) / maxAbs) : 0;
  if (housePl > 0) {
    if (ratio >= 0.65) return { bg: '#0B5335', border: '#34D399', text: '#ECFDF5' };
    if (ratio >= 0.25) return { bg: '#0A3B28', border: '#10B981', text: '#D1FAE5' };
    return { bg: '#0C2B20', border: '#047857', text: '#A7F3D0' };
  }
  if (housePl < 0) {
    if (ratio >= 0.65) return { bg: '#7A162B', border: '#FB7185', text: '#FFF1F2' };
    if (ratio >= 0.25) return { bg: '#531322', border: '#F43F5E', text: '#FFE4E6' };
    return { bg: '#3B111C', border: '#9F1239', text: '#FECDD3' };
  }
  return { bg: '#151E30', border: '#334155', text: '#CBD5E1' };
}

function drawBadgePill(
  ctx: CanvasRenderingContext2D,
  rightX: number,
  y: number,
  text: string,
  bg: string,
  border: string,
  fg: string
) {
  setFont(ctx, 13, '700');
  const tw = ctx.measureText(text).width;
  const bw = tw + 18;
  const bh = 24;
  drawRoundedRect(ctx, rightX - bw, y, bw, bh, 6);
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.strokeStyle = border;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = fg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, rightX - bw / 2, y + bh / 2 + 0.5);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
}

export async function downloadSoccerBookMapV2Card(
  match: MatchRow,
  payload: SoccerBookMapV2Payload
): Promise<void> {
  const { grid4, ahHome, ouLine } = payload;
  const hb = grid4.headerBoxes;
  const tb = grid4.topBanner;
  const bb = grid4.bottomBanner;
  const fb = payload.flowBars;
  const leagueLabel = normalizeSoccerLeague(payload.league || match.league);
  const sEval = match.vip_data?.soccer_eval || null;
  const bestScores = (payload.topBestScores || []).slice(0, 3);
  const worstScores = (payload.topWorstScores || []).slice(0, 3);
  const hasScores = bestScores.length > 0 || worstScores.length > 0;
  const hasFlow = Boolean(fb);
  const hasSide = payload.hasSideCoverage !== false;
  const hasTotal = payload.hasTotalCoverage !== false;

  const synthesis = computeSoccerVipSynthesis({
    homeTeam: payload.homeTeam,
    awayTeam: payload.awayTeam,
    ahHome,
    ouLine,
    totalStakeUsd: payload.totalDisplayStakeUsd,
    grid4,
    flowBars: fb,
    soccerEval: sEval,
  });

  const displayHouseTotText = synthesis.ouIsMeaningful ? hb.houseTotText : 'Cân bằng';

  // ==================== TÍNH CHIỀU CAO CANVAS TỰ ĐỘNG ====================
  const W = 1080;
  const PAD = 36;
  const CW = W - PAD * 2;
  const SCALE = 1.5;

  const headerH = 116;
  const twoBoxH = 116;
  const matrixSectionTitleH = 30;
  const matrixCardH = 20 + 56 + 14 + 28 + 4 * 72 + 3 * 12 + 16 + 56 + 20;
  const scoresH = hasScores ? 204 : 0;
  const flowH = hasFlow ? 270 : 0;
  const vipH = 228;
  const footerH = 44;

  let totalH = PAD + headerH + 18 + twoBoxH + 22 + matrixSectionTitleH + matrixCardH + 18;
  if (hasScores) totalH += scoresH + 18;
  if (hasFlow) totalH += flowH + 18;
  totalH += vipH + 16 + footerH + PAD;

  const canvas = document.createElement('canvas');
  canvas.width = Math.round(W * SCALE);
  canvas.height = Math.round(totalH * SCALE);
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.scale(SCALE, SCALE);
  ctx.textBaseline = 'alphabetic';

  // Background gradient
  const bgGrad = ctx.createLinearGradient(0, 0, 0, totalH);
  bgGrad.addColorStop(0, '#070D19');
  bgGrad.addColorStop(1, '#0B1324');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, W, totalH);

  // Outer gold frame
  drawRoundedRect(ctx, 14, 14, W - 28, totalH - 28, 22);
  ctx.strokeStyle = 'rgba(212, 175, 55, 0.35)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  const logoImg = await loadImage('/logo.png');

  // ==================== 1. HEADER ====================
  let y = PAD;

  if (logoImg) {
    ctx.drawImage(logoImg, PAD, y + 2, 54, 54);
  }
  const brandX = logoImg ? PAD + 68 : PAD;
  setFont(ctx, 20, '800');
  ctx.fillStyle = '#F5C451';
  ctx.fillText('SIR HANDICAP', brandX, y + 24);

  setFont(ctx, 13, '600');
  ctx.fillStyle = '#94A3B8';
  ctx.fillText('Kịch bản lời/lỗ Chị cái & Dòng tiền', brandX, y + 46);

  // Top-right gold pill (Bóng đá · Trước trận · Stake)
  const pillW = 248;
  const pillH = 58;
  drawRoundedRect(ctx, W - PAD - pillW, y, pillW, pillH, 12);
  ctx.fillStyle = 'rgba(245, 196, 81, 0.11)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(245, 196, 81, 0.55)';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  setFont(ctx, 11, '700');
  ctx.fillStyle = '#FCD34D';
  ctx.textAlign = 'right';
  ctx.fillText('BÓNG ĐÁ · TRƯỚC TRẬN', W - PAD - 16, y + 22);

  setFont(ctx, 22, '800');
  ctx.fillStyle = '#FEF3C7';
  ctx.fillText(fmtUsd(payload.totalDisplayStakeUsd), W - PAD - 16, y + 48);
  ctx.textAlign = 'left';

  // Match title
  const matchTitle = `${payload.homeTeam} vs ${payload.awayTeam}`;
  const fTitle = fitText(ctx, matchTitle, CW - 260, 32, 22, '800');
  setFont(ctx, fTitle.size, '800');
  ctx.fillStyle = '#FFFFFF';
  ctx.fillText(fTitle.text, PAD, y + 90);

  // Meta line: League · Kickoff · Line pill
  const metaText = `${leagueLabel}  ·  ${fmtKoVn(payload.kickoffIso || match.kickoff_at)} giờ VN`;
  setFont(ctx, 14, '600');
  ctx.fillStyle = '#CBD5E1';
  ctx.fillText(metaText, PAD, y + 114);
  const metaW = ctx.measureText(metaText).width;

  const lineBadgeText = `${payload.homeTeam} ${fmtAhLine(ahHome)} · Tổng ${ouLine}`;
  setFont(ctx, 13, '700');
  const lbW = ctx.measureText(lineBadgeText).width + 20;
  drawRoundedRect(ctx, PAD + metaW + 14, y + 96, lbW, 24, 6);
  ctx.fillStyle = '#0F172A';
  ctx.fill();
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = '#E2E8F0';
  ctx.fillText(lineBadgeText, PAD + metaW + 24, y + 113);

  // Divider
  y += headerH + 10;
  ctx.strokeStyle = '#1E293B';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(PAD, y);
  ctx.lineTo(W - PAD, y);
  ctx.stroke();
  y += 14;

  // ==================== 2. PHE CHỊ CÁI vs PHE NGƯỜI CHƠI ====================
  const halfGap = 16;
  const halfW = (CW - halfGap) / 2;

  // Box trái: PHE CHỊ CÁI
  drawRoundedRect(ctx, PAD, y, halfW, twoBoxH, 14);
  ctx.fillStyle = '#0F172A';
  ctx.fill();
  ctx.strokeStyle = 'rgba(245, 196, 81, 0.45)';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  setFont(ctx, 13, '800');
  ctx.fillStyle = '#FCD34D';
  ctx.fillText('PHE CHỊ CÁI', PAD + 18, y + 26);

  setFont(ctx, 14, '500');
  ctx.fillStyle = '#94A3B8';
  ctx.fillText('Chấp', PAD + 18, y + 62);
  ctx.fillText('Tổng', PAD + 18, y + 96);

  const fHouseAh = fitText(ctx, hb.houseAhText, halfW - 190, 17, 14, '700');
  setFont(ctx, fHouseAh.size, '700');
  ctx.fillStyle = '#FFFFFF';
  ctx.fillText(fHouseAh.text, PAD + 74, y + 62);

  if (hb.houseAhBadge === 'LOI_THE') {
    drawBadgePill(ctx, PAD + halfW - 16, y + 44, 'Lợi thế', 'rgba(16,185,129,0.2)', '#10B981', '#6EE7B7');
  } else if (hb.houseAhBadge === 'CHIU_RUI_RO') {
    drawBadgePill(ctx, PAD + halfW - 16, y + 44, 'Chịu rủi ro', 'rgba(244,63,94,0.2)', '#F43F5E', '#FDA4AF');
  }

  const fHouseTot = fitText(ctx, displayHouseTotText, halfW - 100, 17, 14, '700');
  setFont(ctx, fHouseTot.size, '700');
  ctx.fillStyle = displayHouseTotText === 'Cân bằng' ? '#94A3B8' : '#F1F5F9';
  ctx.fillText(fHouseTot.text, PAD + 74, y + 96);

  // Box phải: PHE NGƯỜI CHƠI
  const rx = PAD + halfW + halfGap;
  drawRoundedRect(ctx, rx, y, halfW, twoBoxH, 14);
  ctx.fillStyle = '#0F172A';
  ctx.fill();
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.4)';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  setFont(ctx, 13, '800');
  ctx.fillStyle = '#7DD3FC';
  ctx.fillText('PHE NGƯỜI CHƠI', rx + 18, y + 26);

  setFont(ctx, 14, '500');
  ctx.fillStyle = '#94A3B8';
  ctx.fillText('Chấp', rx + 18, y + 62);
  ctx.fillText('Tổng', rx + 18, y + 96);

  const fPlayAh = fitText(ctx, hb.playerAhText, halfW - 210, 17, 14, '700');
  setFont(ctx, fPlayAh.size, '700');
  ctx.fillStyle = hb.playerAhText === 'Chưa rõ hướng' ? '#94A3B8' : '#FFFFFF';
  ctx.fillText(fPlayAh.text, rx + 74, y + 62);

  if (hb.playerAhBadge === 'TIEN_DAY_KEO') {
    drawBadgePill(ctx, rx + halfW - 16, y + 44, 'Tiền đẩy kèo', 'rgba(16,185,129,0.18)', '#10B981', '#6EE7B7');
  } else if (hb.playerAhBadge === 'KEO_NGUOC_TIEN') {
    drawBadgePill(ctx, rx + halfW - 16, y + 44, 'Kèo ngược tiền', 'rgba(56,189,248,0.18)', '#38BDF8', '#7DD3FC');
  }

  const fPlayTot = fitText(ctx, hb.playerTotText, halfW - 210, 17, 14, '700');
  setFont(ctx, fPlayTot.size, '700');
  ctx.fillStyle = hb.playerTotText === 'Chưa rõ hướng' ? '#94A3B8' : '#FFFFFF';
  ctx.fillText(fPlayTot.text, rx + 74, y + 96);

  if (hb.playerTotBadge === 'TIEN_DAY_KEO') {
    drawBadgePill(ctx, rx + halfW - 16, y + 78, 'Tiền đẩy kèo', 'rgba(16,185,129,0.18)', '#10B981', '#6EE7B7');
  } else if (hb.playerTotBadge === 'KEO_NGUOC_TIEN') {
    drawBadgePill(ctx, rx + halfW - 16, y + 78, 'Kèo ngược tiền', 'rgba(56,189,248,0.18)', '#38BDF8', '#7DD3FC');
  }

  y += twoBoxH + 22;

  // ==================== 3. MỤC 1: MA TRẬN 4×4 ====================
  setFont(ctx, 15, '800');
  ctx.fillStyle = '#F8FAFC';
  ctx.fillText('1. KỊCH BẢN LỜI / LỖ CỦA CHỊ CÁI', PAD, y + 14);

  // Legend top-right
  ctx.textAlign = 'right';
  setFont(ctx, 13, '600');
  ctx.fillStyle = '#CBD5E1';
  ctx.fillText('● Xanh (+) Chị cái lời    ● Đỏ (-) Chị cái lỗ', W - PAD, y + 14);
  ctx.textAlign = 'left';
  y += matrixSectionTitleH;

  drawRoundedRect(ctx, PAD, y, CW, matrixCardH, 14);
  ctx.fillStyle = '#09101E';
  ctx.fill();
  ctx.strokeStyle = '#1E293B';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  const mPad = 18;
  const innerX = PAD + mPad;
  const innerW = CW - mPad * 2;
  const labelW = 248;
  const colGap = 10;
  const gridX = innerX + labelW + colGap;
  const gridW = innerW - labelW - colGap;
  const cellW = (gridW - 3 * colGap) / 4;
  let my = y + 20;

  // Top Split Banner (O/U)
  const topHalfW = (gridW - colGap) / 2;
  const drawBanner = (
    bx: number,
    by: number,
    bw: number,
    bh: number,
    sub: string,
    val: number,
    muted: boolean
  ) => {
    drawRoundedRect(ctx, bx, by, bw, bh, 10);
    if (muted) {
      ctx.fillStyle = '#111827';
      ctx.strokeStyle = '#334155';
    } else if (val > 0) {
      ctx.fillStyle = '#0B3B29';
      ctx.strokeStyle = 'rgba(16, 185, 129, 0.6)';
    } else if (val < 0) {
      ctx.fillStyle = '#4C1220';
      ctx.strokeStyle = 'rgba(244, 63, 94, 0.6)';
    } else {
      ctx.fillStyle = '#111827';
      ctx.strokeStyle = '#334155';
    }
    ctx.fill();
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.textAlign = 'center';
    setFont(ctx, 12, '600');
    ctx.fillStyle = muted ? '#94A3B8' : val >= 0 ? '#A7F3D0' : '#FECDD3';
    ctx.fillText(sub, bx + bw / 2, by + 21);

    setFont(ctx, 16, '800');
    ctx.fillStyle = muted ? '#CBD5E1' : val >= 0 ? '#6EE7B7' : '#FDA4AF';
    const mainTxt = muted
      ? `Cân bằng (${fmtUsd(val, true)})`
      : `${val >= 0 ? 'Nhà cái lời ' : 'Nhà cái lỗ '}${fmtUsd(val, true)}`;
    ctx.fillText(mainTxt, bx + bw / 2, by + 44);
    ctx.textAlign = 'left';
  };

  if (tb.hasData) {
    drawBanner(gridX, my, topHalfW, 56, tb.underLabel, tb.underHousePl, !synthesis.ouIsMeaningful);
    drawBanner(
      gridX + topHalfW + colGap,
      my,
      topHalfW,
      56,
      tb.overLabel,
      tb.overHousePl,
      !synthesis.ouIsMeaningful
    );
  }
  my += 56 + 14;

  // Column headers
  setFont(ctx, 11, '700');
  ctx.fillStyle = '#94A3B8';
  ctx.fillText('KẾT QUẢ (CHỦ → KHÁCH)', innerX + 4, my + 18);

  grid4.cols.forEach((col, cIdx) => {
    const cx = gridX + cIdx * (cellW + colGap) + cellW / 2;
    setFont(ctx, 14, '800');
    ctx.fillStyle = '#E2E8F0';
    ctx.textAlign = 'center';
    ctx.fillText(col.label, cx, my + 18);
  });
  ctx.textAlign = 'left';
  my += 28;

  // 4x4 Rows
  grid4.rows.forEach((row, rIdx) => {
    const rowH = 72;
    const fRow1 = fitText(ctx, row.line1, labelW - 10, 16, 13, '700');
    setFont(ctx, fRow1.size, '700');
    ctx.fillStyle = '#F8FAFC';
    ctx.fillText(fRow1.text, innerX + 4, my + (row.line2 ? 32 : 41));
    if (row.line2) {
      setFont(ctx, 12, '500');
      ctx.fillStyle = '#94A3B8';
      ctx.fillText(row.line2, innerX + 4, my + 52);
    }

    const rowCells = grid4.cells[rIdx] || [];
    rowCells.forEach((cell, cIdx) => {
      const cx = gridX + cIdx * (cellW + colGap);
      if (!cell.valid) {
        drawRoundedRect(ctx, cx, my, cellW, rowH, 10);
        ctx.fillStyle = 'rgba(15, 23, 42, 0.45)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(30, 41, 59, 0.8)';
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.textAlign = 'center';
        setFont(ctx, 16, '600');
        ctx.fillStyle = '#334155';
        ctx.fillText('—', cx + cellW / 2, my + 42);
        ctx.textAlign = 'left';
        return;
      }

      const colStyle = cellColors(cell.housePl, grid4.maxAbsHousePl);
      drawRoundedRect(ctx, cx, my, cellW, rowH, 10);
      ctx.fillStyle = colStyle.bg;
      ctx.fill();
      ctx.strokeStyle = cell.isDream || cell.isNightmare ? '#FBBF24' : colStyle.border;
      ctx.lineWidth = cell.isDream || cell.isNightmare ? 2 : 1.2;
      ctx.stroke();

      if (cell.isDream || cell.isNightmare) {
        const tagTxt = cell.isDream ? 'CHỊ CÁI THÍCH' : 'CHỊ CÁI SỢ';
        setFont(ctx, 10, '800');
        const tagW = ctx.measureText(tagTxt).width + 16;
        drawRoundedRect(ctx, cx + (cellW - tagW) / 2, my - 9, tagW, 18, 9);
        ctx.fillStyle = cell.isDream ? '#FACC15' : '#F59E0B';
        ctx.fill();
        ctx.textAlign = 'center';
        ctx.fillStyle = '#0F172A';
        ctx.fillText(tagTxt, cx + cellW / 2, my + 4);
      }

      ctx.textAlign = 'center';
      setFont(ctx, 20, '800');
      ctx.fillStyle = colStyle.text;
      ctx.fillText(fmtUsd(cell.housePl, true), cx + cellW / 2, my + 44);
      ctx.textAlign = 'left';
    });

    my += rowH + 12;
  });

  // Bottom Split Banner (AH)
  my += 4;
  const botHalfW = (innerW - colGap) / 2;
  if (bb.hasData) {
    drawBanner(innerX, my, botHalfW, 56, `${bb.homeLabel}:`, bb.homeHousePl, false);
    drawBanner(innerX + botHalfW + colGap, my, botHalfW, 56, `${bb.awayLabel}:`, bb.awayHousePl, false);
  }

  y += matrixCardH + 18;

  // ==================== 4. 3 TỶ SỐ PHÙ HỢP KỊCH BẢN ====================
  if (hasScores) {
    const drawScoreCard = (
      sx: number,
      title: string,
      items: ExactScoreScenario[],
      isBest: boolean
    ) => {
      drawRoundedRect(ctx, sx, y, halfW, scoresH, 14);
      ctx.fillStyle = isBest ? 'rgba(6, 78, 59, 0.22)' : 'rgba(136, 19, 55, 0.22)';
      ctx.fill();
      ctx.strokeStyle = isBest ? 'rgba(16, 185, 129, 0.45)' : 'rgba(244, 63, 94, 0.45)';
      ctx.lineWidth = 1.2;
      ctx.stroke();

      setFont(ctx, 12, '800');
      ctx.fillStyle = isBest ? '#6EE7B7' : '#FDA4AF';
      ctx.fillText(title.toUpperCase(), sx + 16, y + 26);

      let sy = y + 42;
      items.forEach((it) => {
        drawRoundedRect(ctx, sx + 14, sy, halfW - 28, 42, 8);
        ctx.fillStyle = 'rgba(2, 6, 23, 0.8)';
        ctx.fill();
        ctx.strokeStyle = '#1E293B';
        ctx.lineWidth = 1;
        ctx.stroke();

        // Score pill
        drawRoundedRect(ctx, sx + 22, sy + 9, 44, 24, 6);
        ctx.fillStyle = '#1E293B';
        ctx.fill();
        ctx.textAlign = 'center';
        setFont(ctx, 13, '800');
        ctx.fillStyle = '#FFFFFF';
        ctx.fillText(it.label, sx + 44, sy + 26);
        ctx.textAlign = 'left';

        const desc = `${payload.homeTeam} ${it.homeGoals} – ${it.awayGoals} ${payload.awayTeam}`;
        const fDesc = fitText(ctx, desc, halfW - 195, 14, 12, '600');
        setFont(ctx, fDesc.size, '600');
        ctx.fillStyle = '#E2E8F0';
        ctx.fillText(fDesc.text, sx + 78, sy + 26);

        ctx.textAlign = 'right';
        setFont(ctx, 14, '800');
        ctx.fillStyle = isBest ? '#6EE7B7' : '#FDA4AF';
        ctx.fillText(fmtUsd(it.housePl, true), sx + halfW - 24, sy + 26);
        ctx.textAlign = 'left';

        sy += 50;
      });
    };

    drawScoreCard(PAD, '3 Tỷ số Chị cái thích nhất (phù hợp kịch bản)', bestScores, true);
    drawScoreCard(rx, '3 Tỷ số Chị cái sợ nhất (phù hợp kịch bản)', worstScores, false);
    y += scoresH + 18;
  }

  // ==================== 5. MỤC 2: TỔNG QUAN THỊ TRƯỜNG LỆNH ====================
  if (hasFlow && fb) {
    drawRoundedRect(ctx, PAD, y, CW, flowH, 14);
    ctx.fillStyle = '#09101E';
    ctx.fill();
    ctx.strokeStyle = '#1E293B';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    setFont(ctx, 15, '800');
    ctx.fillStyle = '#F8FAFC';
    ctx.fillText('2. TỔNG QUAN THỊ TRƯỜNG LỆNH', PAD + 20, y + 30);

    ctx.textAlign = 'right';
    setFont(ctx, 12, '600');
    ctx.fillStyle = '#94A3B8';
    ctx.fillText('● Bên trái (Chủ / Tài)    ● Bên phải (Khách / Xỉu)', W - PAD - 20, y + 30);
    ctx.textAlign = 'left';

    setFont(ctx, 12, '800');
    ctx.fillStyle = '#94A3B8';
    ctx.fillText('THỊ TRƯỜNG CHUNG', PAD + 20, y + 60);

    const drawForceBar = (
      bx: number,
      by: number,
      bw: number,
      title: string | null,
      leftLbl: string,
      rightLbl: string,
      leftPct: number
    ) => {
      const lp = Math.max(0, Math.min(100, Math.round(leftPct)));
      const rp = 100 - lp;
      let curY = by;
      if (title) {
        setFont(ctx, 14, '700');
        ctx.fillStyle = '#E2E8F0';
        ctx.fillText(title, bx, curY);
        curY += 22;
      }
      setFont(ctx, 13, '700');
      ctx.fillStyle = '#7DD3FC';
      ctx.fillText(`${leftLbl} ${lp}%`, bx, curY);
      ctx.textAlign = 'right';
      ctx.fillStyle = '#FCD34D';
      ctx.fillText(`${rp}% ${rightLbl}`, bx + bw, curY);
      ctx.textAlign = 'left';

      curY += 10;
      const barH = 12;
      drawRoundedRect(ctx, bx, curY, bw, barH, 6);
      ctx.fillStyle = '#1E293B';
      ctx.fill();

      const lw = Math.round((bw * lp) / 100);
      if (lw > 0) {
        drawRoundedRect(ctx, bx, curY, Math.max(10, lw), barH, 6);
        ctx.fillStyle = '#38BDF8';
        ctx.fill();
      }
      if (rp > 0) {
        const rw = bw - lw;
        ctx.fillStyle = '#F59E0B';
        drawRoundedRect(ctx, bx + lw, curY, Math.max(10, rw), barH, 6);
        ctx.fill();
      }
    };

    const barW = (CW - 40 - 24) / 2;
    drawForceBar(
      PAD + 20,
      y + 84,
      barW,
      `Kèo chấp (${payload.homeTeam} ${fmtAhLine(ahHome)})`,
      payload.homeTeam,
      payload.awayTeam,
      hasSide ? fb.sideHomePct : 50
    );
    drawForceBar(
      PAD + 20 + barW + 24,
      y + 84,
      barW,
      `Tổng bàn thắng (${ouLine})`,
      'Tài',
      'Xỉu',
      hasTotal ? fb.totalOverPct : 50
    );

    // Divider
    ctx.strokeStyle = '#1E293B';
    ctx.beginPath();
    ctx.moveTo(PAD + 20, y + 150);
    ctx.lineTo(W - PAD - 20, y + 150);
    ctx.stroke();

    setFont(ctx, 12, '800');
    ctx.fillStyle = '#CBD5E1';
    ctx.fillText('NHỊP TIỀN LỚN (TRƯỚC TRẬN)', PAD + 20, y + 176);

    ctx.textAlign = 'right';
    setFont(ctx, 13, '700');
    ctx.fillStyle = '#FCD34D';
    ctx.fillText(`Thanh khoản: ${fmtUsd(payload.totalDisplayStakeUsd)}`, W - PAD - 20, y + 176);
    ctx.textAlign = 'left';

    drawForceBar(
      PAD + 20,
      y + 202,
      CW - 40,
      null,
      payload.homeTeam,
      payload.awayTeam,
      hasSide ? fb.bigMoneyHomePct : 50
    );

    setFont(ctx, 12, '500');
    ctx.fillStyle = '#94A3B8';
    ctx.fillText(fb.consensusLabelVi || 'Tổng hợp dòng lệnh trước trận', PAD + 20, y + 252);
    ctx.textAlign = 'right';
    ctx.fillText('Ước tính từ dữ liệu thị trường · Sir Handicap', W - PAD - 20, y + 252);
    ctx.textAlign = 'left';

    y += flowH + 18;
  }

  // ==================== 6. MỤC 3: ĐỊNH HƯỚNG THAM KHẢO (VIP) ====================
  drawRoundedRect(ctx, PAD, y, CW, vipH, 14);
  ctx.fillStyle = '#081020';
  ctx.fill();
  ctx.strokeStyle = 'rgba(212, 175, 55, 0.55)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  setFont(ctx, 15, '800');
  ctx.fillStyle = '#F5C451';
  ctx.fillText('3. ĐỊNH HƯỚNG THAM KHẢO (VIP)', PAD + 20, y + 32);

  ctx.textAlign = 'right';
  setFont(ctx, 12, '500');
  ctx.fillStyle = '#94A3B8';
  ctx.fillText('Tổng hợp chuyên môn & bản đồ vị thế trước trận', W - PAD - 20, y + 32);
  ctx.textAlign = 'left';

  const drawVipLeanBox = (
    bx: number,
    bw: number,
    axisTitle: string,
    rec: VipAxisRecommendation
  ) => {
    const isLean = rec.level !== 'SKIP';
    const by = y + 48;
    const bh = 132;
    drawRoundedRect(ctx, bx, by, bw, bh, 12);
    ctx.fillStyle = isLean ? 'rgba(16, 185, 129, 0.14)' : 'rgba(15, 23, 42, 0.8)';
    ctx.fill();
    ctx.strokeStyle = isLean ? 'rgba(52, 211, 153, 0.7)' : '#1E293B';
    ctx.lineWidth = isLean ? 1.6 : 1;
    ctx.stroke();

    setFont(ctx, 12, '800');
    ctx.fillStyle = '#94A3B8';
    ctx.fillText(axisTitle.toUpperCase(), bx + 16, by + 25);

    if (isLean) {
      drawBadgePill(ctx, bx + bw - 14, by + 10, 'ĐÁNG CHÚ Ý', 'rgba(245,196,81,0.18)', '#F5C451', '#FDE68A');
    }

    const headline = isLean ? `Nghiêng về: ${rec.pickLabel}` : 'Chưa rõ hướng';
    const fHead = fitText(ctx, headline, bw - 32, isLean ? 22 : 18, 16, '800');
    setFont(ctx, fHead.size, '800');
    ctx.fillStyle = isLean ? '#6EE7B7' : '#94A3B8';
    ctx.fillText(fHead.text, bx + 16, by + 64);

    const reasonText = cleanVipReasonForDisplay(rec);
    const lines = wrapLines(ctx, reasonText, bw - 32, 13, 2);
    setFont(ctx, 13, '500');
    ctx.fillStyle = '#CBD5E1';
    lines.forEach((ln, idx) => {
      ctx.fillText(ln, bx + 16, by + 92 + idx * 19);
    });
  };

  const vipBoxW = (CW - 40 - 16) / 2;
  drawVipLeanBox(
    PAD + 20,
    vipBoxW,
    `Kèo chấp (${payload.homeTeam} ${fmtAhLine(ahHome)})`,
    synthesis.ah
  );
  drawVipLeanBox(
    PAD + 20 + vipBoxW + 16,
    vipBoxW,
    `Tổng bàn thắng (${ouLine})`,
    synthesis.ou
  );

  setFont(ctx, 12, '500');
  ctx.fillStyle = '#94A3B8';
  ctx.fillText(
    'Lưu ý: Nên kiểm tra lại đội hình ra sân chính thức (T-60) trước khi chốt phương án.',
    PAD + 20,
    y + 208
  );

  y += vipH + 16;

  // ==================== 7. FOOTER ====================
  setFont(ctx, 13, '500');
  ctx.fillStyle = '#64748B';
  ctx.fillText(
    'Dữ liệu tổng hợp mang tính tham khảo xác suất, không phải khuyến nghị tài chính.',
    PAD + 2,
    y + 14
  );
  setFont(ctx, 14, '700');
  ctx.fillStyle = '#94A3B8';
  ctx.fillText(`${DOMAIN_TEXT} · Sir Handicap · Báo cáo độc quyền VIP`, PAD + 2, y + 36);

  // Trigger download
  const now = new Date();
  const pad2 = (n: number) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}${pad2(now.getMonth() + 1)}${pad2(now.getDate())}-${pad2(
    now.getHours()
  )}${pad2(now.getMinutes())}${pad2(now.getSeconds())}`;

  const link = document.createElement('a');
  link.download = `SirHandicap_${match.match_key}_VIP_${stamp}.png`;
  link.href = canvas.toDataURL('image/png');
  link.click();
}
