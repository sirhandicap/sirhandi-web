import type { MatchRow } from './supabase';
import {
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

export interface OuSubLineItem {
  line: '1.5' | '3.5';
  title: string;
  statusLabel: string;
  tone: 'emerald' | 'amber' | 'slate';
  note: string;
}

const DOMAIN_TEXT = 'sirhandi-web.vercel.app';
const FONT_STACK =
  '"Inter", "Noto Sans", "Microsoft YaHei", system-ui, -apple-system, sans-serif';

export function cleanVipReasonForDisplay(rec: VipAxisRecommendation): string {
  if (rec.level === 'SKIP') return rec.reasonVi;
  return rec.reasonVi
    .replace(/,?\s*vào mức thăm dò[^.]*/gi, '')
    .replace(/,?\s*phù hợp mức thăm dò nhẹ/gi, '')
    .replace(/\s+\./g, '.')
    .trim();
}

/**
 * Suy luận trạng thái 2 mốc phụ 1.5 và 3.5 nhất quán với mốc chính 2.5,
 * vị thế Chị cái trục O/U và đánh giá chuyên môn Tầng 1.
 */
export function buildOuSubLines(params: {
  ouRec: VipAxisRecommendation;
  ouIsMeaningful: boolean;
  houseFavTotalSide: 'UNDER' | 'OVER' | 'EVEN';
  o25Verdict?: 'PASS' | 'PASS LỎNG' | 'SKIP' | null;
}): OuSubLineItem[] {
  const { ouRec, ouIsMeaningful, houseFavTotalSide, o25Verdict } = params;
  const leansOver =
    (ouRec.level !== 'SKIP' && ouRec.pickLabel.includes('Tài')) ||
    o25Verdict === 'PASS' ||
    (ouIsMeaningful && houseFavTotalSide === 'OVER');
  const leansUnder =
    (ouRec.level !== 'SKIP' && ouRec.pickLabel.includes('Xỉu')) ||
    (o25Verdict === 'SKIP' && ouIsMeaningful && houseFavTotalSide === 'UNDER');

  if (leansOver) {
    return [
      {
        line: '1.5',
        title: 'Mốc phụ Tài/Xỉu 1.5',
        statusLabel: 'Tài 1.5 (An toàn)',
        tone: 'emerald',
        note: 'Độ mở bàn thắng cao, phù hợp lót Tài 1.5 (≥ 2 bàn).',
      },
      {
        line: '3.5',
        title: 'Mốc phụ Tài/Xỉu 3.5',
        statusLabel: 'Tài 3.5 (Mạo hiểm)',
        tone: 'amber',
        note: 'Chỉ cân nhắc khi thế trận sớm có bàn mở tỷ số.',
      },
    ];
  }

  if (leansUnder) {
    return [
      {
        line: '1.5',
        title: 'Mốc phụ Tài/Xỉu 1.5',
        statusLabel: 'Xỉu 1.5 (Biên chặt)',
        tone: 'amber',
        note: 'Thế trận ít bàn, nhưng mốc 1.5 chỉ nên tham khảo nhẹ.',
      },
      {
        line: '3.5',
        title: 'Mốc phụ Tài/Xỉu 3.5',
        statusLabel: 'Xỉu 3.5 (An toàn)',
        tone: 'emerald',
        note: 'Độ phủ rộng (≤ 3 bàn), phù hợp hướng kiểm soát chặt.',
      },
    ];
  }

  return [
    {
      line: '1.5',
      title: 'Mốc phụ Tài/Xỉu 1.5',
      statusLabel: 'Cân bằng',
      tone: 'slate',
      note: 'Chưa có chênh lệch rõ để mở hướng mốc 1.5.',
    },
    {
      line: '3.5',
      title: 'Mốc phụ Tài/Xỉu 3.5',
      statusLabel: 'Cân bằng',
      tone: 'slate',
      note: 'Chưa có chênh lệch rõ để mở hướng mốc 3.5.',
    },
  ];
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

export async function downloadSoccerBookMapV2Card(
  match: MatchRow,
  payload: SoccerBookMapV2Payload
): Promise<void> {
  const { grid4, ahHome, ouLine } = payload;
  const tb = grid4.topBanner;
  const fb = payload.flowBars;
  const leagueLabel = normalizeSoccerLeague(payload.league || match.league);
  const sEval = match.vip_data?.soccer_eval || null;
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

  const subLines = buildOuSubLines({
    ouRec: synthesis.ou,
    ouIsMeaningful: synthesis.ouIsMeaningful,
    houseFavTotalSide: tb.houseFavTotalSide,
    o25Verdict: sEval?.o25_verdict ?? null,
  });

  const isLean = synthesis.ou.level !== 'SKIP';
  const leanHeadline = isLean
    ? `Nghiêng về: ${synthesis.ou.pickLabel}`
    : 'Chưa rõ hướng (Tổng bàn thắng)';
  const leanReason = cleanVipReasonForDisplay(synthesis.ou);

  // Tỷ số gợi ý ưu tiên lọc theo hướng O/U (nếu có)
  const rawScores = [...(payload.topBestScores || []), ...(payload.topWorstScores || [])];
  const filteredScores = rawScores
    .filter((s) => {
      const g = s.homeGoals + s.awayGoals;
      if (synthesis.ou.level !== 'SKIP') {
        if (synthesis.ou.pickLabel.includes('Xỉu')) return g <= 2;
        if (synthesis.ou.pickLabel.includes('Tài')) return g >= 3;
      }
      return true;
    })
    .slice(0, 3);
  const displayScores = (filteredScores.length > 0 ? filteredScores : (payload.topBestScores || [])).slice(0, 3);

  // ==================== COMPACT NEAR-SQUARE CANVAS (1080 × 940) ====================
  const W = 1080;
  const H = 940;
  const PAD = 32;
  const CW = W - PAD * 2;
  const SCALE = 1.5;

  const canvas = document.createElement('canvas');
  canvas.width = Math.round(W * SCALE);
  canvas.height = Math.round(H * SCALE);
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.scale(SCALE, SCALE);
  ctx.textBaseline = 'alphabetic';

  const bgGrad = ctx.createLinearGradient(0, 0, 0, H);
  bgGrad.addColorStop(0, '#070D19');
  bgGrad.addColorStop(1, '#0B1324');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, W, H);

  drawRoundedRect(ctx, 14, 14, W - 28, H - 28, 22);
  ctx.strokeStyle = 'rgba(212, 175, 55, 0.4)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  const logoImg = await loadImage('/logo.png');

  // ==================== 1. HEADER ====================
  let y = PAD;
  if (logoImg) ctx.drawImage(logoImg, PAD, y + 2, 50, 50);
  const bx = logoImg ? PAD + 62 : PAD;

  setFont(ctx, 13, '800');
  ctx.fillStyle = '#F5C451';
  ctx.fillText('SIR HANDICAP · BẢN ĐỒ TỔNG BÀN THẮNG (O/U) & DÒNG TIỀN', bx, y + 18);

  const fTitle = fitText(ctx, `${payload.homeTeam} vs ${payload.awayTeam}`, CW - 290, 28, 20, '800');
  setFont(ctx, fTitle.size, '800');
  ctx.fillStyle = '#FFFFFF';
  ctx.fillText(fTitle.text, bx, y + 50);

  setFont(ctx, 13, '600');
  ctx.fillStyle = '#94A3B8';
  ctx.fillText(
    `${leagueLabel}  ·  ${fmtKoVn(payload.kickoffIso || match.kickoff_at)} giờ VN  ·  Mốc chính: Tài/Xỉu ${ouLine}`,
    PAD,
    y + 76
  );

  // Top-right gold pill
  const pillW = 226;
  drawRoundedRect(ctx, W - PAD - pillW, y + 2, pillW, 56, 12);
  ctx.fillStyle = 'rgba(245, 196, 81, 0.11)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(245, 196, 81, 0.55)';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  ctx.textAlign = 'right';
  setFont(ctx, 10, '700');
  ctx.fillStyle = '#FCD34D';
  ctx.fillText('BÓNG ĐÁ O/U · TRƯỚC TRẬN', W - PAD - 14, y + 22);
  setFont(ctx, 19, '800');
  ctx.fillStyle = '#FEF3C7';
  ctx.fillText(`Thanh khoản: ${fmtUsd(payload.totalDisplayStakeUsd)}`, W - PAD - 14, y + 46);
  ctx.textAlign = 'left';

  y += 92;

  // ==================== 2. HỘP ĐỊNH HƯỚNG NỔI BẬT ====================
  const leanH = 104;
  drawRoundedRect(ctx, PAD, y, CW, leanH, 14);
  ctx.fillStyle = isLean ? 'rgba(16, 185, 129, 0.14)' : '#0F172A';
  ctx.fill();
  ctx.strokeStyle = isLean ? 'rgba(52, 211, 153, 0.75)' : '#1E293B';
  ctx.lineWidth = isLean ? 1.8 : 1.2;
  ctx.stroke();

  setFont(ctx, 11, '800');
  ctx.fillStyle = isLean ? '#6EE7B7' : '#94A3B8';
  ctx.fillText('ĐỊNH HƯỚNG THAM KHẢO · TỔNG BÀN THẮNG (90 PHÚT)', PAD + 20, y + 24);

  if (isLean) {
    drawRoundedRect(ctx, W - PAD - 120, y + 12, 104, 22, 8);
    ctx.fillStyle = 'rgba(245, 196, 81, 0.18)';
    ctx.fill();
    ctx.strokeStyle = '#F5C451';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.textAlign = 'center';
    setFont(ctx, 10, '800');
    ctx.fillStyle = '#FDE68A';
    ctx.fillText('ĐÁNG CHÚ Ý', W - PAD - 68, y + 27);
    ctx.textAlign = 'left';
  }

  const fLean = fitText(ctx, leanHeadline, CW - 40, 26, 18, '800');
  setFont(ctx, fLean.size, '800');
  ctx.fillStyle = isLean ? '#FFFFFF' : '#94A3B8';
  ctx.fillText(fLean.text, PAD + 20, y + 60);

  const rLines = wrapLines(ctx, leanReason, CW - 40, 13, 2);
  setFont(ctx, 13, '500');
  ctx.fillStyle = '#CBD5E1';
  rLines.forEach((ln, idx) => ctx.fillText(ln, PAD + 20, y + 84 + idx * 17));

  y += leanH + 18;

  // ==================== 3. MỤC 1: KỊCH BẢN TỔNG BÀN & MỐC PHỤ 1.5 / 3.5 ====================
  setFont(ctx, 14, '800');
  ctx.fillStyle = '#F8FAFC';
  ctx.fillText('1. KỊCH BẢN LỜI / LỖ CHỊ CÁI THEO TỔNG BÀN & MỐC PHỤ (1.5 · 2.5 · 3.5)', PAD, y + 12);
  y += 24;

  const sec1H = 296;
  drawRoundedRect(ctx, PAD, y, CW, sec1H, 14);
  ctx.fillStyle = '#09101E';
  ctx.fill();
  ctx.strokeStyle = '#1E293B';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  const mPad = 18;
  const innerX = PAD + mPad;
  const innerW = CW - mPad * 2;
  const halfGap = 14;
  const halfW = (innerW - halfGap) / 2;

  // 2 Thanh tổng chính: Xỉu 2.5 vs Tài 2.5
  const drawBanner = (bx: number, by: number, bw: number, sub: string, val: number, muted: boolean) => {
    drawRoundedRect(ctx, bx, by, bw, 58, 10);
    if (muted) {
      ctx.fillStyle = '#111827';
      ctx.strokeStyle = '#334155';
    } else if (val > 0) {
      ctx.fillStyle = '#0B3B29';
      ctx.strokeStyle = 'rgba(16, 185, 129, 0.65)';
    } else if (val < 0) {
      ctx.fillStyle = '#4C1220';
      ctx.strokeStyle = 'rgba(244, 63, 94, 0.65)';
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
    ctx.fillText(sub, bx + bw / 2, by + 22);

    setFont(ctx, 17, '800');
    ctx.fillStyle = muted ? '#CBD5E1' : val >= 0 ? '#6EE7B7' : '#FDA4AF';
    const mainTxt = muted
      ? `Cân bằng (${fmtUsd(val, true)})`
      : `${val >= 0 ? 'Nhà cái lời ' : 'Nhà cái lỗ '}${fmtUsd(val, true)}`;
    ctx.fillText(mainTxt, bx + bw / 2, by + 46);
    ctx.textAlign = 'left';
  };

  const bY = y + 16;
  drawBanner(innerX, bY, halfW, tb.underLabel, tb.underHousePl, !synthesis.ouIsMeaningful);
  drawBanner(innerX + halfW + halfGap, bY, halfW, tb.overLabel, tb.overHousePl, !synthesis.ouIsMeaningful);

  // 4 Ô cột tổng bàn (0-1, 2, 3, 4+) thuần trục O/U
  const gY = bY + 72;
  const colGap = 12;
  const colW = (innerW - 3 * colGap) / 4;
  const underPl = tb.underHousePl || 0;
  const overPl = tb.overHousePl || 0;
  const buckets = [
    { title: '0–1 bàn', sub: '0–0, 1–0, 0–1', val: underPl, isUnder: true },
    { title: 'Đúng 2 bàn', sub: '2–0, 1–1, 0–2', val: underPl, isUnder: true },
    { title: 'Đúng 3 bàn', sub: '2–1, 3–0, 1–2', val: overPl, isUnder: false },
    { title: '4+ bàn', sub: '2–2, 3–1, 3–2...', val: overPl, isUnder: false },
  ];

  buckets.forEach((bk, idx) => {
    const cx = innerX + idx * (colW + colGap);
    const muted = !synthesis.ouIsMeaningful;
    const isPos = bk.val > 0;
    drawRoundedRect(ctx, cx, gY, colW, 96, 10);
    ctx.fillStyle = muted ? '#111827' : isPos ? '#0A3B28' : '#531322';
    ctx.fill();
    ctx.strokeStyle = muted ? '#334155' : isPos ? '#10B981' : '#F43F5E';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.textAlign = 'center';
    setFont(ctx, 14, '800');
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(bk.title, cx + colW / 2, gY + 28);

    setFont(ctx, 11, '500');
    ctx.fillStyle = '#94A3B8';
    ctx.fillText(bk.sub, cx + colW / 2, gY + 48);

    setFont(ctx, 18, '800');
    ctx.fillStyle = muted ? '#CBD5E1' : isPos ? '#6EE7B7' : '#FDA4AF';
    ctx.fillText(muted ? 'Cân bằng' : fmtUsd(bk.val, true), cx + colW / 2, gY + 78);
    ctx.textAlign = 'left';
  });

  // 2 Ô Mốc phụ 1.5 và 3.5
  const sY = gY + 110;
  subLines.forEach((sl, idx) => {
    const sx = innerX + idx * (halfW + halfGap);
    drawRoundedRect(ctx, sx, sY, halfW, 78, 10);
    ctx.fillStyle =
      sl.tone === 'emerald'
        ? 'rgba(16, 185, 129, 0.12)'
        : sl.tone === 'amber'
        ? 'rgba(245, 158, 11, 0.12)'
        : '#0F172A';
    ctx.fill();
    ctx.strokeStyle =
      sl.tone === 'emerald'
        ? 'rgba(52, 211, 153, 0.55)'
        : sl.tone === 'amber'
        ? 'rgba(251, 191, 36, 0.5)'
        : '#1E293B';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    setFont(ctx, 11, '800');
    ctx.fillStyle = '#94A3B8';
    ctx.fillText(sl.title.toUpperCase(), sx + 14, sY + 22);

    ctx.textAlign = 'right';
    setFont(ctx, 13, '800');
    ctx.fillStyle =
      sl.tone === 'emerald' ? '#6EE7B7' : sl.tone === 'amber' ? '#FDE68A' : '#CBD5E1';
    ctx.fillText(sl.statusLabel, sx + halfW - 14, sY + 22);
    ctx.textAlign = 'left';

    const nLines = wrapLines(ctx, sl.note, halfW - 28, 12, 2);
    setFont(ctx, 12, '500');
    ctx.fillStyle = '#CBD5E1';
    nLines.forEach((ln, lIdx) => ctx.fillText(ln, sx + 14, sY + 46 + lIdx * 17));
  });

  y += sec1H + 18;

  // ==================== 4. MỤC 2: DÒNG TIỀN O/U & TỶ SỐ PHÙ HỢP (2 CỘT NGANG) ====================
  setFont(ctx, 14, '800');
  ctx.fillStyle = '#F8FAFC';
  ctx.fillText('2. DÒNG TIỀN TRỤC TỔNG BÀN & TỶ SỐ PHÙ HỢP KỊCH BẢN', PAD, y + 12);
  y += 24;

  const sec2H = 216;
  drawRoundedRect(ctx, PAD, y, CW, sec2H, 14);
  ctx.fillStyle = '#09101E';
  ctx.fill();
  ctx.strokeStyle = '#1E293B';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  const colLeftX = innerX;
  const colRightX = innerX + halfW + halfGap;

  // Cột trái: Thanh lực O/U + Thông số chuyên môn gọn
  const ovPct = hasTotal && fb ? Math.max(0, Math.min(100, Math.round(fb.totalOverPct))) : 50;
  const unPct = 100 - ovPct;

  setFont(ctx, 11, '800');
  ctx.fillStyle = '#94A3B8';
  ctx.fillText(`THỊ TRƯỜNG CHUNG · TÀI / XỈU ${ouLine}`, colLeftX, y + 30);

  setFont(ctx, 13, '700');
  ctx.fillStyle = '#7DD3FC';
  ctx.fillText(`Tài ${ouLine} · ${ovPct}%`, colLeftX, y + 54);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#FCD34D';
  ctx.fillText(`${unPct}% · Xỉu ${ouLine}`, colLeftX + halfW, y + 54);
  ctx.textAlign = 'left';

  drawRoundedRect(ctx, colLeftX, y + 64, halfW, 12, 6);
  ctx.fillStyle = '#F59E0B';
  ctx.fill();
  if (ovPct > 0) {
    drawRoundedRect(ctx, colLeftX, y + 64, Math.max(10, (halfW * ovPct) / 100), 12, 6);
    ctx.fillStyle = '#38BDF8';
    ctx.fill();
  }

  // Thông tin đối chiếu gọn
  const evalLabel = sEval
    ? sEval.o25_verdict === 'PASS'
      ? 'Đạt chuẩn Tài 2.5'
      : sEval.o25_verdict === 'PASS LỎNG'
      ? 'Cân nhắc nhẹ Tài 2.5'
      : 'Không đạt chuẩn Tài 2.5'
    : 'Đang cập nhật';

  const infoRows: Array<[string, string, string]> = [
    ['Đánh giá chuyên môn:', evalLabel, sEval?.o25_verdict === 'PASS' ? '#6EE7B7' : '#FDE68A'],
    [
      'Vị thế Chị cái (O/U):',
      synthesis.ouIsMeaningful ? tb.houseFavTotalText : 'Cân bằng',
      synthesis.ouIsMeaningful ? '#6EE7B7' : '#CBD5E1',
    ],
    [
      'Phe người chơi (O/U):',
      grid4.headerBoxes.playerTotText,
      grid4.headerBoxes.playerTotText === 'Chưa rõ hướng' ? '#94A3B8' : '#FFFFFF',
    ],
  ];

  infoRows.forEach(([k, v, col], idx) => {
    const ry = y + 114 + idx * 32;
    setFont(ctx, 13, '500');
    ctx.fillStyle = '#94A3B8';
    ctx.fillText(k, colLeftX, ry);
    ctx.textAlign = 'right';
    setFont(ctx, 13, '700');
    ctx.fillStyle = col;
    ctx.fillText(v, colLeftX + halfW, ry);
    ctx.textAlign = 'left';
  });

  // Divider dọc
  ctx.strokeStyle = '#1E293B';
  ctx.beginPath();
  ctx.moveTo(innerX + halfW + halfGap / 2, y + 20);
  ctx.lineTo(innerX + halfW + halfGap / 2, y + sec2H - 20);
  ctx.stroke();

  // Cột phải: 3 Tỷ số phù hợp kịch bản Tổng bàn
  setFont(ctx, 11, '800');
  ctx.fillStyle = '#6EE7B7';
  ctx.fillText('3 TỶ SỐ PHÙ HỢP KỊCH BẢN TỔNG BÀN', colRightX, y + 30);

  if (displayScores.length === 0) {
    setFont(ctx, 13, '500');
    ctx.fillStyle = '#64748B';
    ctx.fillText('Chưa có kịch bản tỷ số nổi bật.', colRightX, y + 70);
  } else {
    displayScores.forEach((sc, idx) => {
      const sy = y + 46 + idx * 50;
      drawRoundedRect(ctx, colRightX, sy, halfW, 40, 8);
      ctx.fillStyle = '#0F172A';
      ctx.fill();
      ctx.strokeStyle = '#1E293B';
      ctx.lineWidth = 1;
      ctx.stroke();

      drawRoundedRect(ctx, colRightX + 10, sy + 8, 46, 24, 6);
      ctx.fillStyle = '#1E293B';
      ctx.fill();
      ctx.textAlign = 'center';
      setFont(ctx, 13, '800');
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(sc.label, colRightX + 33, sy + 25);
      ctx.textAlign = 'left';

      const desc = `${payload.homeTeam} ${sc.homeGoals} – ${sc.awayGoals} ${payload.awayTeam}`;
      const fDesc = fitText(ctx, desc, halfW - 140, 14, 12, '600');
      setFont(ctx, fDesc.size, '600');
      ctx.fillStyle = '#E2E8F0';
      ctx.fillText(fDesc.text, colRightX + 66, sy + 25);

      ctx.textAlign = 'right';
      setFont(ctx, 12, '700');
      ctx.fillStyle = '#94A3B8';
      ctx.fillText(`${sc.homeGoals + sc.awayGoals} bàn`, colRightX + halfW - 12, sy + 25);
      ctx.textAlign = 'left';
    });
  }

  y += sec2H + 16;

  // ==================== 5. FOOTER ====================
  setFont(ctx, 12, '500');
  ctx.fillStyle = '#64748B';
  ctx.fillText(
    'Lưu ý: Kiểm tra đội hình ra sân chính thức (T-60). Dữ liệu tham khảo xác suất (chưa đưa vào sổ /history).',
    PAD + 2,
    y + 14
  );
  setFont(ctx, 13, '700');
  ctx.fillStyle = '#94A3B8';
  ctx.fillText(`${DOMAIN_TEXT} · Sir Handicap · Báo cáo Bóng đá O/U (VIP)`, PAD + 2, y + 36);

  const now = new Date();
  const pad2 = (n: number) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}${pad2(now.getMonth() + 1)}${pad2(now.getDate())}-${pad2(
    now.getHours()
  )}${pad2(now.getMinutes())}${pad2(now.getSeconds())}`;

  const link = document.createElement('a');
  link.download = `SirHandicap_${match.match_key}_OU_VIP_${stamp}.png`;
  link.href = canvas.toDataURL('image/png');
  link.click();
}
