import type { PublicModelCardData } from '@/components/NbaModelCard';

const SELLING_POINT_DEFAULT =
  'Mô phỏng diễn biến trận đấu 10.000 lần để tìm ra kịch bản khả dĩ nhất.';
const DISCLAIMER_DEFAULT =
  'Lưu ý: Nếu đội hình ra sân / vắng mặt thay đổi, điểm số của mô hình có thể bị ảnh hưởng. Hãy kiểm tra lại trước trận đấu.';

function formatVnKickoff(iso?: string | null, fallbackDate?: string): string {
  if (iso) {
    try {
      const dt = new Date(iso);
      if (!Number.isNaN(dt.getTime())) {
        const wd = new Intl.DateTimeFormat('vi-VN', {
          weekday: 'long',
          timeZone: 'Asia/Ho_Chi_Minh',
        }).format(dt);
        const dayMonth = new Intl.DateTimeFormat('vi-VN', {
          day: '2-digit',
          month: '2-digit',
          timeZone: 'Asia/Ho_Chi_Minh',
        }).format(dt);
        const hm = new Intl.DateTimeFormat('vi-VN', {
          hour: '2-digit',
          minute: '2-digit',
          hour12: false,
          timeZone: 'Asia/Ho_Chi_Minh',
        }).format(dt);
        const capWd = wd.charAt(0).toUpperCase() + wd.slice(1);
        return `${capWd} ${dayMonth} · ${hm} giờ VN`;
      }
    } catch {
      // fallback below
    }
  }
  return fallbackDate ? `NBA · ${fallbackDate}` : 'NBA';
}

function formatMarginSentence(home: string, away: string, marginHome: number): string {
  const m = Number(marginHome.toFixed(1));
  if (Math.abs(m) < 0.05) return 'Hai đội cân bằng điểm số';
  return m > 0 ? `${home} nhỉnh hơn ${m.toFixed(1)} điểm` : `${away} nhỉnh hơn ${Math.abs(m).toFixed(1)} điểm`;
}

function formatMarketSpread(home: string, away: string, spd?: number | null): string {
  if (spd === null || spd === undefined) return 'Đang cập nhật kèo thị trường';
  const s = Number(spd.toFixed(1));
  if (Math.abs(s) < 0.05) return 'Kèo thị trường: Đồng banh (0)';
  return s < 0 ? `Kèo thị trường: ${home} -${Math.abs(s)}` : `Kèo thị trường: ${away} -${Math.abs(s)}`;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  fill: string,
  stroke?: string,
  lineWidth = 1
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke && lineWidth > 0) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
  }
}

function setFont(ctx: CanvasRenderingContext2D, size: number, weight: '400' | '600' | '700' = '400') {
  ctx.font = `${weight} ${size}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif`;
}

function fitText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  startSize: number,
  minSize: number,
  weight: '400' | '600' | '700' = '700'
): { text: string; size: number } {
  for (let sz = startSize; sz >= minSize; sz--) {
    setFont(ctx, sz, weight);
    if (ctx.measureText(text).width <= maxWidth) {
      return { text, size: sz };
    }
  }
  setFont(ctx, minSize, weight);
  let t = text;
  while (t.length > 4 && ctx.measureText(t + '…').width > maxWidth) {
    t = t.slice(0, -1);
  }
  return { text: t === text ? t : t.trimEnd() + '…', size: minSize };
}

function drawPill(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  text: string,
  size: number,
  fg: string,
  bg: string,
  border: string,
  weight: '600' | '700' = '700',
  px = 13,
  py = 6
): { w: number; h: number } {
  setFont(ctx, size, weight);
  const w = Math.ceil(ctx.measureText(text).width) + px * 2;
  const h = size + py * 2 + 2;
  drawRoundedRect(ctx, x, y, w, h, 8, bg, border, 1);
  ctx.fillStyle = fg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x + w / 2, y + h / 2 + 1);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  return { w, h };
}

function drawLabeledParagraph(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  label: string,
  body: string,
  size: number,
  colLabel: string,
  colBody: string,
  maxWidth: number,
  lineH = 25,
  maxLines = 3
): number {
  setFont(ctx, size, '700');
  const lblW = ctx.measureText(label + ' ').width;
  setFont(ctx, size, '400');

  const words = body.trim().split(/\s+/);
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    const cand = cur ? `${cur} ${w}` : w;
    const lim = lines.length === 0 ? maxWidth - lblW : maxWidth;
    if (ctx.measureText(cand).width <= lim) {
      cur = cand;
    } else {
      if (cur) lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);

  if (lines.length > maxLines) {
    lines.length = maxLines;
    let last = lines[maxLines - 1];
    while (last.length > 4 && ctx.measureText(last + '…').width > maxWidth) {
      last = last.slice(0, -1);
    }
    lines[maxLines - 1] = last.replace(/[ ,.;:-]+$/, '') + '…';
  }

  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  setFont(ctx, size, '700');
  ctx.fillStyle = colLabel;
  ctx.fillText(label, x, y);

  setFont(ctx, size, '400');
  ctx.fillStyle = colBody;
  if (lines[0]) {
    ctx.fillText(lines[0], x + lblW, y);
  }
  for (let i = 1; i < lines.length; i++) {
    ctx.fillText(lines[i], x, y + i * lineH);
  }
  return y + Math.max(1, lines.length) * lineH;
}

export async function downloadNbaModelCard(
  data: PublicModelCardData,
  stageLabel = ''
): Promise<void> {
  const W = 1080;
  const H = 1080;
  const PAD = 38;
  const CW = W - PAD * 2;

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  // Background + top ambient gold glow
  ctx.fillStyle = '#080b12';
  ctx.fillRect(0, 0, W, H);
  const grad = ctx.createLinearGradient(0, 0, 0, 240);
  grad.addColorStop(0, 'rgba(212, 175, 55, 0.09)');
  grad.addColorStop(1, 'rgba(212, 175, 55, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, 240);

  drawRoundedRect(ctx, 14, 14, W - 28, H - 28, 28, '#0a0e16', '#263042', 2);

  const homeFull = data.home_full || data.home_code || 'Home';
  const awayFull = data.away_full || data.away_code || 'Away';
  const projHome = Number(data.proj_home || 0);
  const projAway = Number(data.proj_away || 0);
  const modelTotal = Number(data.model_total || projHome + projAway);
  const marginHome = Number(data.margin_home ?? projHome - projAway);
  const marginSent = formatMarginSentence(homeFull, awayFull, marginHome);
  const koTxt = formatVnKickoff(data.kickoff_at, data.slate_date);
  const b2b = data.b2b_teams || [];

  // 1. Header pills
  let y = 36;
  const tagLbl = stageLabel ? `THẺ 2/2 · MÔ HÌNH DỰ BÁO (${stageLabel})` : 'THẺ 2/2 · MÔ HÌNH DỰ BÁO';
  const p1 = drawPill(ctx, PAD, y, tagLbl, 14, '#eed278', '#221c0e', 'rgba(212,175,55,0.68)', '700');
  drawPill(ctx, PAD + p1.w + 10, y, koTxt, 14, '#cbd5e1', '#141c2a', '#334155', '600');

  if (b2b.length > 0) {
    const b2bRaw =
      b2b.length === 1
        ? `${b2b[0]}: Thi đấu 2 ngày liên tiếp`
        : 'Cả 2 đội thi đấu 2 ngày liên tiếp';
    const bf = fitText(ctx, b2bRaw, 330, 14, 11, '700');
    setFont(ctx, bf.size, '700');
    const bw = Math.ceil(ctx.measureText(bf.text).width) + 24;
    drawPill(ctx, W - PAD - bw, y, bf.text, bf.size, '#fdba74', '#432410', '#c2410c', '700', 12, 6);
  }

  // Title + Selling Point
  y += 48;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  const tt = fitText(ctx, `${homeFull} vs ${awayFull}`, CW, 40, 26, '700');
  setFont(ctx, tt.size, '700');
  ctx.fillStyle = '#ffffff';
  ctx.fillText(tt.text, PAD, y);

  y += 52;
  const sp = fitText(ctx, data.selling_point || SELLING_POINT_DEFAULT, CW, 19, 14, '600');
  setFont(ctx, sp.size, '600');
  ctx.fillStyle = '#eed278';
  ctx.fillText(sp.text, PAD, y);

  // 2. Hero Score Strip
  y += 40;
  const hyH = 136;
  drawRoundedRect(ctx, PAD, y, CW, hyH, 20, '#0e1420', 'rgba(212,175,55,0.65)', 2);

  const hLbl = fitText(ctx, `${homeFull.toUpperCase()} (Chủ nhà)`, 295, 14, 11, '700');
  setFont(ctx, hLbl.size, '700');
  ctx.fillStyle = '#94a3b8';
  ctx.textAlign = 'left';
  ctx.fillText(hLbl.text, PAD + 36, y + 22);
  setFont(ctx, 54, '700');
  ctx.fillStyle = '#ffffff';
  ctx.fillText(projHome.toFixed(1), PAD + 36, y + 48);

  const aLbl = fitText(ctx, `${awayFull.toUpperCase()} (Khách)`, 295, 14, 11, '700');
  setFont(ctx, aLbl.size, '700');
  ctx.fillStyle = '#94a3b8';
  ctx.textAlign = 'right';
  ctx.fillText(aLbl.text, W - PAD - 36, y + 22);
  setFont(ctx, 54, '700');
  ctx.fillStyle = '#e2e8f0';
  ctx.fillText(projAway.toFixed(1), W - PAD - 36, y + 48);

  ctx.textAlign = 'center';
  setFont(ctx, 15, '700');
  ctx.fillStyle = '#94a3b8';
  ctx.fillText(`TỈ SỐ KỲ VỌNG  ·  TỔNG ${modelTotal.toFixed(1)}`, W / 2, y + 24);
  const ms = fitText(ctx, marginSent, 440, 27, 18, '700');
  setFont(ctx, ms.size, '700');
  ctx.fillStyle = '#eed278';
  ctx.fillText(ms.text, W / 2, y + 66);

  // 3. Two Market Tiles: Kèo chấp & Tài / Xỉu
  y += hyH + 18;
  const thT = 158;
  const gap = 16;
  const tileW = (CW - gap) / 2;

  // Left: Kèo chấp
  const x1 = PAD;
  drawRoundedRect(ctx, x1, y, tileW, thT, 18, '#0b1a1a', 'rgba(34,197,94,0.62)', 2);
  ctx.textAlign = 'left';
  setFont(ctx, 16, '700');
  ctx.fillStyle = '#94a3b8';
  ctx.fillText('KÈO CHẤP', x1 + 22, y + 18);

  if (data.spread_lean_team && data.spread_cover_prob !== null && data.spread_cover_prob !== undefined) {
    const cov = fitText(
      ctx,
      `${data.spread_lean_team} cover chấp ${Number(data.spread_cover_prob).toFixed(1)}%`,
      tileW - 145,
      15,
      11,
      '700'
    );
    ctx.textAlign = 'right';
    setFont(ctx, cov.size, '700');
    ctx.fillStyle = '#86efac';
    ctx.fillText(cov.text, x1 + tileW - 22, y + 19);
  }

  ctx.textAlign = 'left';
  const leanTxt =
    data.spread_lean_team && data.spread_edge_pts !== null && data.spread_edge_pts !== undefined
      ? `${data.spread_lean_team} có lợi thế (+${Number(data.spread_edge_pts).toFixed(1)} điểm)`
      : marginSent;
  const lt = fitText(ctx, leanTxt, tileW - 44, 23, 16, '700');
  setFont(ctx, lt.size, '700');
  ctx.fillStyle = '#4ade80';
  ctx.fillText(lt.text, x1 + 22, y + 54);

  const mktS = fitText(ctx, formatMarketSpread(homeFull, awayFull, data.market_spread_home), tileW - 44, 16, 12, '400');
  setFont(ctx, mktS.size, '400');
  ctx.fillStyle = '#cbd5e1';
  ctx.fillText(mktS.text, x1 + 22, y + 96);

  const modS = fitText(ctx, `Mô hình: ${marginSent}`, tileW - 44, 16, 12, '600');
  setFont(ctx, modS.size, '600');
  ctx.fillStyle = '#94a3b8';
  ctx.fillText(modS.text, x1 + 22, y + 124);

  // Right: Tài / Xỉu
  const x2 = x1 + tileW + gap;
  drawRoundedRect(ctx, x2, y, tileW, thT, 18, '#0c1526', 'rgba(59,130,246,0.62)', 2);
  ctx.textAlign = 'left';
  setFont(ctx, 16, '700');
  ctx.fillStyle = '#94a3b8';
  ctx.fillText('TÀI / XỈU', x2 + 22, y + 18);

  if (data.total_lean_side && data.total_prob !== null && data.total_prob !== undefined) {
    const sideDisp = data.total_lean_side === 'OVER' ? 'Over' : 'Under';
    ctx.textAlign = 'right';
    setFont(ctx, 17, '700');
    ctx.fillStyle = '#93c5fd';
    ctx.fillText(`${sideDisp} ${Number(data.total_prob).toFixed(1)}%`, x2 + tileW - 22, y + 18);
  }

  ctx.textAlign = 'left';
  const tLeanTxt =
    data.total_lean_side && data.total_edge_pts !== null && data.total_edge_pts !== undefined
      ? `Nghiêng ${data.total_lean_side === 'OVER' ? 'Over' : 'Under'} (${Number(data.total_edge_pts).toFixed(1)} điểm)`
      : `Tổng dự kiến ${modelTotal.toFixed(1)} điểm`;
  const tl = fitText(ctx, tLeanTxt, tileW - 44, 24, 16, '700');
  setFont(ctx, tl.size, '700');
  ctx.fillStyle = '#60a5fa';
  ctx.fillText(tl.text, x2 + 22, y + 54);

  setFont(ctx, 16, '400');
  ctx.fillStyle = '#cbd5e1';
  ctx.fillText(
    data.market_total !== null && data.market_total !== undefined
      ? `Kèo thị trường: ${data.market_total} điểm`
      : 'Đang cập nhật kèo Tài / Xỉu',
    x2 + 22,
    y + 96
  );
  setFont(ctx, 16, '600');
  ctx.fillStyle = '#94a3b8';
  ctx.fillText(`Mô hình: ${modelTotal.toFixed(1)} điểm`, x2 + 22, y + 124);

  // 4. Tactical & Matchup Analysis Box
  y += thT + 18;
  const anaH = 330;
  drawRoundedRect(ctx, PAD, y, CW, anaH, 18, '#0e1420', 'rgba(212,175,55,0.5)', 2);
  setFont(ctx, 16, '700');
  ctx.fillStyle = '#eed278';
  ctx.fillText('GÓC NHÌN ĐỐI KHÁNG & CHIẾN THUẬT', PAD + 24, y + 18);

  const tact = data.tactical_notes || {};
  const bullets: Array<{ label: string; body: string; color: string }> = [];
  if (tact.matchup_line) bullets.push({ label: 'Đối kháng & Thể hình:', body: tact.matchup_line, color: '#4ade80' });
  if (tact.pace_line) bullets.push({ label: 'Chiến thuật & Nhịp độ:', body: tact.pace_line, color: '#93c5fd' });
  if (tact.counter_risk) bullets.push({ label: 'Rủi ro ngược:', body: tact.counter_risk, color: '#fb923c' });
  if (bullets.length === 0) {
    bullets.push({
      label: 'Bối cảnh trận đấu:',
      body: `Dự báo dựa trên đối chiếu nhân sự xuất phát, sức mạnh xoay tua và kịch bản ${marginSent.toLowerCase()} với tổng ${modelTotal.toFixed(1)} điểm.`,
      color: '#cbd5e1',
    });
  }

  let ay = y + 52;
  bullets.forEach((b, idx) => {
    if (idx > 0) {
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(PAD + 24, ay - 9);
      ctx.lineTo(W - PAD - 24, ay - 9);
      ctx.stroke();
    }
    ay = drawLabeledParagraph(ctx, PAD + 24, ay, b.label, b.body, 17, b.color, '#e2e8f0', CW - 48, 25, 3) + 18;
  });

  // 5. Roster Strip (NAMES ONLY)
  y += anaH + 18;
  const rcH = 128;
  const rcW = (CW - 16) / 2;
  const sides = [
    {
      name: `${homeFull.toUpperCase()} (Chủ nhà)`,
      kp: (data.key_players?.home || []).join(', ') || 'Đang cập nhật',
      ab: (data.absences?.home || []).join(', ') || 'Không có vắng mặt đáng kể',
    },
    {
      name: `${awayFull.toUpperCase()} (Khách)`,
      kp: (data.key_players?.away || []).join(', ') || 'Đang cập nhật',
      ab: (data.absences?.away || []).join(', ') || 'Không có vắng mặt đáng kể',
    },
  ];
  sides.forEach((s, ci) => {
    const rx = PAD + ci * (rcW + 16);
    drawRoundedRect(ctx, rx, y, rcW, rcH, 16, '#0c121e', '#243044', 2);
    const tn = fitText(ctx, s.name, rcW - 40, 15, 11, '700');
    setFont(ctx, tn.size, '700');
    ctx.fillStyle = '#f8fafc';
    ctx.fillText(tn.text, rx + 20, y + 14);

    ctx.strokeStyle = '#1c2636';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(rx + 20, y + 40);
    ctx.lineTo(rx + rcW - 20, y + 40);
    ctx.stroke();

    setFont(ctx, 15, '700');
    ctx.fillStyle = '#4ade80';
    ctx.fillText('Trụ cột:', rx + 20, y + 52);
    const ld = fitText(ctx, s.kp, rcW - 108, 14, 11, '400');
    setFont(ctx, ld.size, '400');
    ctx.fillStyle = '#e2e8f0';
    ctx.fillText(ld.text, rx + 88, y + 53);

    setFont(ctx, 15, '700');
    ctx.fillStyle = '#f87171';
    ctx.fillText('Vắng:', rx + 20, y + 86);
    const ou = fitText(ctx, s.ab, rcW - 96, 14, 11, '400');
    setFont(ctx, ou.size, '400');
    ctx.fillStyle = '#cbd5e1';
    ctx.fillText(ou.text, rx + 74, y + 87);
  });

  // 6. Footer & Disclaimer
  ctx.textAlign = 'center';
  const disc = fitText(ctx, data.disclaimer || DISCLAIMER_DEFAULT, CW, 14, 11, '600');
  setFont(ctx, disc.size, '600');
  ctx.fillStyle = '#94a3b8';
  ctx.fillText(disc.text, W / 2, H - 62);

  setFont(ctx, 14, '700');
  ctx.fillStyle = '#e2c26c';
  ctx.fillText('SIR HANDICAP  ·  sirhandi-web.vercel.app  ·  Báo cáo độc quyền VIP', W / 2, H - 34);

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) return;

  const now = new Date();
  const hhmm = `${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}`;
  const dCompact = String(data.slate_date || '').replace(/-/g, '');
  const fname = `SirHandicap_${data.home_code || 'HOME'}_${data.away_code || 'AWAY'}_${dCompact}_model_vi_${hhmm}.png`;

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fname;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
