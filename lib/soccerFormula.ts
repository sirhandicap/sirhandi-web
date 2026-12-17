export type PillarStatus = 'GREEN' | 'YELLOW' | 'RED';

export interface SoccerFormulaInput {
  h_gs: number;
  h_xg: number;
  h_xga: number;
  h_cs: number;  // 0..100
  h_fts: number; // 0..100
  a_gs: number;
  a_xg: number;
  a_xga: number;
  a_cs: number;  // 0..100
  a_fts: number; // 0..100
  ah_line?: number | null; // Home perspective: negative = Home favored (e.g. -0.5)
  filter_note?: string;
}

export interface SoccerEvalPublic {
  o25_verdict: 'PASS' | 'PASS LỎNG' | 'SKIP';
  o25_label: string;
  tong_xg: number;
  tong_xga: number;
  tong_cs: number;
  tong_fts: number;
  sum_cs_fts: number;
  pillars: {
    xg: PillarStatus;
    xga: PillarStatus;
    cs: PillarStatus;
    fts: PillarStatus;
  };
  soft_pillars: string[];
  ah_delta: number;
  fair_ah: string;
  ah_line: number | null;
  ah_edge: number | null;
  ah_verdict: string;
  deep_trap: boolean;
  filter_note?: string;
  approved_at?: string;
}

export interface SoccerEvalInternal {
  h_conversion: number;
  h_conv_flag: 'OK' | 'Chân Gỗ' | 'Overperform';
  a_conversion: number;
  a_conv_flag: 'OK' | 'Chân Gỗ' | 'Overperform';
  ngoi_no: number;
  ngoi_no_src: string;
  monster_carry: boolean;
  high_variance: boolean;
  ah_risk_flags: string[];
  inputs: SoccerFormulaInput;
}

export interface SoccerEvalResult {
  public_eval: SoccerEvalPublic;
  internal_eval: SoccerEvalInternal;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

function mapFairAh(delta: number, homeName: string, awayName: string): string {
  const abs = Math.abs(delta);
  if (abs <= 0.13) return 'Đồng banh (0)';
  let lineStr = '-1.25+';
  if (abs <= 0.37) lineStr = '-0.25';
  else if (abs <= 0.62) lineStr = '-0.50';
  else if (abs <= 0.87) lineStr = '-0.75';
  else if (abs <= 1.12) lineStr = '-1.0';
  const side = delta > 0 ? (homeName || 'Đội nhà') : (awayName || 'Đội khách');
  return `${side} ${lineStr}`;
}

export function evaluateSoccerFormula(
  inp: SoccerFormulaInput,
  homeName = 'Đội nhà',
  awayName = 'Đội khách'
): SoccerEvalResult {
  const tong_xg = round2(inp.h_xg + inp.a_xg);
  const tong_xga = round2(inp.h_xga + inp.a_xga);
  const tong_cs = Math.round(inp.h_cs + inp.a_cs);
  const tong_fts = Math.round(inp.h_fts + inp.a_fts);
  const sum_cs_fts = tong_cs + tong_fts;

  // Ngòi nổ & Monster Carry (nội bộ Admin)
  const candidates = [
    { v: inp.h_xg, src: `${homeName} xG` },
    { v: inp.h_xga, src: `${homeName} xGA` },
    { v: inp.a_xg, src: `${awayName} xG` },
    { v: inp.a_xga, src: `${awayName} xGA` },
  ];
  candidates.sort((x, y) => y.v - x.v);
  const ngoi_no = round2(candidates[0].v);
  const ngoi_no_src = candidates[0].src;
  const monster_carry = ngoi_no >= 1.93 && sum_cs_fts <= 110;

  // Conversion delta (nội bộ Admin)
  const h_conversion = round2(inp.h_gs - inp.h_xg);
  const a_conversion = round2(inp.a_gs - inp.a_xg);
  const convFlag = (d: number): 'OK' | 'Chân Gỗ' | 'Overperform' =>
    d <= -0.45 ? 'Chân Gỗ' : d >= 0.5 ? 'Overperform' : 'OK';
  const h_conv_flag = convFlag(h_conversion);
  const a_conv_flag = convFlag(a_conversion);
  const high_variance = tong_xg >= 3.3 && tong_xga >= 2.8;

  // 4 trụ cột Over 2.5
  const pXg: PillarStatus = tong_xg >= 2.8 ? 'GREEN' : tong_xg >= 2.6 ? 'YELLOW' : 'RED';
  const pXga: PillarStatus =
    tong_xga >= 2.6
      ? 'GREEN'
      : tong_xga >= 2.2 || tong_xg >= 3.4
      ? 'YELLOW'
      : 'RED';
  const pCs: PillarStatus =
    tong_cs <= 40
      ? 'GREEN'
      : tong_cs <= 60 && tong_xg >= 3.1
      ? 'YELLOW'
      : 'RED';
  const pFts: PillarStatus =
    inp.h_fts >= 60 || inp.a_fts >= 60 || tong_fts > 60
      ? 'RED'
      : tong_fts <= 40
      ? 'GREEN'
      : 'YELLOW';

  const statuses: PillarStatus[] = [pXg, pXga, pCs, pFts];
  const redCount = statuses.filter((s) => s === 'RED').length;
  const yellowCount = statuses.filter((s) => s === 'YELLOW').length;

  const soft_pillars: string[] = [];
  if (pXg === 'YELLOW') soft_pillars.push('Tổng xG');
  if (pXga === 'YELLOW') soft_pillars.push('Tổng xGA');
  if (pCs === 'YELLOW') soft_pillars.push('Tổng CS%');
  if (pFts === 'YELLOW') soft_pillars.push('Tổng FTS%');

  let o25_verdict: 'PASS' | 'PASS LỎNG' | 'SKIP' = 'SKIP';
  let o25_label = 'Bỏ qua Over 2.5';
  if (redCount === 0) {
    if (yellowCount === 0 || (yellowCount <= 1 && tong_xg >= 3.2 && sum_cs_fts <= 100)) {
      o25_verdict = 'PASS';
      o25_label = 'Đạt tiêu chuẩn Over 2.5';
    } else if (yellowCount <= 2) {
      o25_verdict = 'PASS LỎNG';
      o25_label = 'Cân nhắc Over 2.5 (mức nhẹ)';
    }
  }

  // Asian Handicap
  const ah_delta = round3(((inp.h_xg - inp.h_xga) - (inp.a_xg - inp.a_xga)) / 2);
  const fair_ah = mapFairAh(ah_delta, homeName, awayName);
  const ah_line =
    inp.ah_line !== undefined && inp.ah_line !== null && !Number.isNaN(Number(inp.ah_line))
      ? Number(inp.ah_line)
      : null;

  let ah_edge: number | null = null;
  let ah_verdict =
    Math.abs(ah_delta) <= 0.13
      ? 'Cân bằng'
      : ah_delta > 0
      ? `Nghiêng ${homeName}`
      : `Nghiêng ${awayName}`;
  let deep_trap = false;
  const ah_risk_flags: string[] = [];

  if (ah_line !== null) {
    ah_edge = round3(ah_delta + ah_line);
    if (ah_edge >= 0.25) ah_verdict = `Value ${homeName}`;
    else if (ah_edge >= 0.2) ah_verdict = `Value nhẹ ${homeName}`;
    else if (ah_edge <= -0.25) ah_verdict = `Value ${awayName}`;
    else if (ah_edge <= -0.2) ah_verdict = `Value nhẹ ${awayName}`;
    else ah_verdict = 'Kèo sát — Bỏ qua';

    if (
      Math.abs(ah_line) >= 1.25 &&
      ((ah_line <= -1.25 && ah_edge <= -0.2) || (ah_line >= 1.25 && ah_edge >= 0.2))
    ) {
      deep_trap = true;
    }

    const backedHome = ah_edge >= 0.2;
    const backedAway = ah_edge <= -0.2;
    if (backedHome) {
      if (inp.h_fts >= 40) ah_risk_flags.push(`${homeName}: Blank (FTS ${inp.h_fts}%)`);
      if (inp.h_xg < 0.8) ah_risk_flags.push(`${homeName}: Low xG (${inp.h_xg})`);
      if (h_conv_flag === 'Chân Gỗ') ah_risk_flags.push(`${homeName}: Chân Gỗ (${h_conversion})`);
    } else if (backedAway) {
      if (inp.a_fts >= 40) ah_risk_flags.push(`${awayName}: Blank (FTS ${inp.a_fts}%)`);
      if (inp.a_xg < 0.8) ah_risk_flags.push(`${awayName}: Low xG (${inp.a_xg})`);
      if (a_conv_flag === 'Chân Gỗ') ah_risk_flags.push(`${awayName}: Chân Gỗ (${a_conversion})`);
    }
  }

  return {
    public_eval: {
      o25_verdict,
      o25_label,
      tong_xg,
      tong_xga,
      tong_cs,
      tong_fts,
      sum_cs_fts,
      pillars: { xg: pXg, xga: pXga, cs: pCs, fts: pFts },
      soft_pillars,
      ah_delta,
      fair_ah,
      ah_line,
      ah_edge,
      ah_verdict,
      deep_trap,
      filter_note: inp.filter_note || 'Home Last 5 vs Away Last 5',
    },
    internal_eval: {
      h_conversion,
      h_conv_flag,
      a_conversion,
      a_conv_flag,
      ngoi_no,
      ngoi_no_src,
      monster_carry,
      high_variance,
      ah_risk_flags,
      inputs: inp,
    },
  };
}

/**
 * Trích xuất tự động 10 thông số từ đoạn text copy cột phải của makeyourstats.com
 * (hỗ trợ cả kiểu 3 dòng liên tiếp: [số Home] / [tên chỉ số] / [số Away] lẫn cùng 1 dòng)
 */
export function parseMakeYourStatsText(raw: string): Partial<SoccerFormulaInput> {
  const lines = String(raw || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const parseNum = (s: string | undefined): number | null => {
    if (!s) return null;
    const m = s.match(/^-?\d+(?:\.\d+)?%?$/) || s.match(/(-?\d+(?:\.\d+)?)\s*%?$/);
    if (!m) return null;
    const val = Number(m[0].replace('%', ''));
    return Number.isNaN(val) ? null : val;
  };

  const out: Partial<SoccerFormulaInput> = {};

  const matchRow = (
    idx: number,
    line: string
  ): { left: number | null; right: number | null } => {
    // Trường hợp nằm trên cùng 1 dòng: "1.4   Avg. goals scored   1.6"
    const inline = line.match(/^(\d+(?:\.\d+)?)\s*%?\s+.+?\s+(\d+(?:\.\d+)?)\s*%?$/);
    if (inline) {
      return { left: Number(inline[1]), right: Number(inline[2]) };
    }
    // Trường hợp 3 dòng: dòng trước là Home, dòng hiện tại là nhãn, dòng sau là Away
    const prev = parseNum(lines[idx - 1]);
    let next = parseNum(lines[idx + 1]);
    // Trường hợp nhãn bị ngắt 2 dòng như "Expected goals against / (xGA)"
    if (next === null && lines[idx + 1] && /^\(xGA\)$/i.test(lines[idx + 1])) {
      next = parseNum(lines[idx + 2]);
    }
    return { left: prev, right: next };
  };

  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i];
    if (/avg\.?\s*goals?\s*scored/i.test(ln)) {
      const r = matchRow(i, ln);
      if (r.left !== null) out.h_gs = r.left;
      if (r.right !== null) out.a_gs = r.right;
    } else if (/expected\s*goals\s*\(xg\)/i.test(ln) || (/^expected\s*goals$/i.test(ln) && !/against/i.test(lines[i + 1] || ''))) {
      const r = matchRow(i, ln);
      if (r.left !== null) out.h_xg = r.left;
      if (r.right !== null) out.a_xg = r.right;
    } else if (/expected\s*goals\s*against/i.test(ln)) {
      const r = matchRow(i, ln);
      if (r.left !== null) out.h_xga = r.left;
      if (r.right !== null) out.a_xga = r.right;
    } else if (/^clean\s*sheets?$/i.test(ln) || /\bclean\s*sheet\b/i.test(ln)) {
      const r = matchRow(i, ln);
      if (r.left !== null) out.h_cs = r.left;
      if (r.right !== null) out.a_cs = r.right;
    } else if (/^failed\s*to\s*score$/i.test(ln) || /\bfailed\s*to\s*score\b/i.test(ln)) {
      const r = matchRow(i, ln);
      if (r.left !== null) out.h_fts = r.left;
      if (r.right !== null) out.a_fts = r.right;
    }
  }

  return out;
}
