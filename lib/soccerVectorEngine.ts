/**
 * Soccer 10x10 Score Vector Engine (v2 — AH & O/U Book Map Focus)
 * Core principles:
 *   1. Exchange = zero-sum: compute exact Taker P/L; Maker / House = exact mirror (-P/L).
 *   2. Every order / market is mapped onto a full 10x10 score grid (0..9 goals each side).
 *   3. Sources NEVER summed in dollars: Polymarket & Kalshi stay strictly separate.
 *   4. Projects the 10x10 P/L vector directly onto the match's Asian Handicap (AH)
 *      and Over/Under (O/U) lines so the user sees immediately where the House profits.
 */

export type ScoreGrid10 = number[][]; // 10x10 [h][a]

export type ParsedMarketKind = '1X2' | 'OU' | 'BTTS' | 'AH' | 'DNB';

export interface ParsedMarketSpec {
  id: string;
  title: string;
  kind: ParsedMarketKind;
  target: string;
  line: number | null;
  yesIsTarget: boolean;
  closingProb: number | null;
  pregameVolumeUsd: number;
  netYesShares: number;
  netNoShares: number;
  netCashUsd: number;
  pregameTrades: number;
  liveTradesSkipped: number;
  partial: boolean;
  settledWinner?: 'YES' | 'NO' | null;
}

export interface ScoreScenarioItem {
  homeGoals: number;
  awayGoals: number;
  label: string;
  probPct: number;
  takerPl: number;
}

export interface VenueReplaySummary {
  venue: 'Polymarket' | 'Kalshi';
  currency: 'USD';
  hasData: boolean;
  pregameVolumeUsd: number;
  pregameTrades: number;
  liveTradesSkipped: number;
  partial: boolean;
  mixPct: {
    m1x2: number;
    ou: number;
    ah: number;
    btts: number;
    other: number;
  };
  maxConcentrationPct: number | null;
  concentrationType: 'wallet' | 'trade';
  concentrationWarn: boolean;
  expectedTakerPl: number;
  expectedTakerEvPct: number;
  actualTakerPl: number | null;
  agg1x2: {
    homePl: number;
    drawPl: number;
    awayPl: number;
    homeProbPct: number;
    drawProbPct: number;
    awayProbPct: number;
  };
  aggOu25: {
    underPl: number;
    overPl: number;
    underProbPct: number;
    overProbPct: number;
  };
  top3PainTaker: ScoreScenarioItem[];
  top3BestTaker: ScoreScenarioItem[];
  /** Full 10x10 Taker P/L grid (rounded USD) for instant client-side AH/OU line projection */
  plGrid10: ScoreGrid10;
  markets: ParsedMarketSpec[];
}

export interface DixonColesFit {
  lambdaHome: number;
  lambdaAway: number;
  rho: number;
  probGrid10: ScoreGrid10;
  pH: number;
  pX: number;
  pA: number;
  pO25: number;
  /** Fair market Asian Handicap line for Home team (e.g. -0.5, -0.75, +0.25) */
  fairAhHome: number;
  /** Fair market Over/Under line (e.g. 2.5, 2.75, 3.0) */
  fairOuLine: number;
  sourceNote: string;
}

export interface LineBucket {
  id: string;
  label: string;
  subLabel: string;
  probPct: number;
  takerPl: number;
  isActual: boolean;
}

export interface AhOuMatrixCell {
  rowId: string;
  colId: string;
  probPct: number;
  takerPl: number;
  minTakerPl: number;
  maxTakerPl: number;
  isActual: boolean;
}

export interface AhOuProjection {
  ahHome: number;
  ouLine: number;
  /** Weighted Taker P/L for Home AH side vs Away AH side */
  ahHomeTakerPl: number;
  ahAwayTakerPl: number;
  ahHomeProbPct: number;
  ahAwayProbPct: number;
  /** Weighted Taker P/L for Under vs Over */
  ouUnderTakerPl: number;
  ouOverTakerPl: number;
  ouUnderProbPct: number;
  ouOverProbPct: number;
  rows: LineBucket[];
  cols: LineBucket[];
  cells: AhOuMatrixCell[][];
}

const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320, 362880];
const AH_CANDIDATES = [-2.5, -2.25, -2.0, -1.75, -1.5, -1.25, -1.0, -0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75, 1.0, 1.25, 1.5, 1.75, 2.0, 2.25, 2.5];
const OU_CANDIDATES = [1.5, 1.75, 2.0, 2.25, 2.5, 2.75, 3.0, 3.25, 3.5, 3.75, 4.0, 4.25, 4.5];

function poissonPmf(k: number, lam: number): number {
  if (k < 0 || k > 9 || lam <= 0) return 0;
  return (Math.pow(lam, k) * Math.exp(-lam)) / FACT[k];
}

function buildDixonColesGrid10(lamH: number, lamA: number, rho: number): ScoreGrid10 {
  const g: ScoreGrid10 = Array.from({ length: 10 }, () => Array(10).fill(0));
  let sum = 0;
  for (let h = 0; h < 10; h++) {
    const ph = poissonPmf(h, lamH);
    for (let a = 0; a < 10; a++) {
      const pa = poissonPmf(a, lamA);
      let tau = 1;
      if (h === 0 && a === 0) tau = Math.max(0.05, 1 - lamH * lamA * rho);
      else if (h === 0 && a === 1) tau = Math.max(0.05, 1 + lamH * rho);
      else if (h === 1 && a === 0) tau = Math.max(0.05, 1 + lamA * rho);
      else if (h === 1 && a === 1) tau = Math.max(0.05, 1 - rho);
      const val = ph * pa * tau;
      g[h][a] = val;
      sum += val;
    }
  }
  if (sum > 0) {
    for (let h = 0; h < 10; h++) {
      for (let a = 0; a < 10; a++) g[h][a] /= sum;
    }
  }
  return g;
}

function summarizeProbGrid(g: ScoreGrid10): { pH: number; pX: number; pA: number; pO25: number } {
  let pH = 0, pX = 0, pA = 0, pO25 = 0;
  for (let h = 0; h < 10; h++) {
    for (let a = 0; a < 10; a++) {
      const p = g[h][a];
      if (h > a) pH += p;
      else if (h === a) pX += p;
      else pA += p;
      if (h + a > 2.5) pO25 += p;
    }
  }
  return { pH, pX, pA, pO25 };
}

/** Exact Home AH return fraction in [0, 1] (0=loss, 0.25=half-loss, 0.5=push, 0.75=half-win, 1=win) */
export function ahHomeReturn(h: number, a: number, ahHome: number): number {
  const diff = h + ahHome - a;
  if (diff > 0.3) return 1;
  if (diff > 0.1) return 0.75;
  if (diff >= -0.1) return 0.5;
  if (diff >= -0.3) return 0.25;
  return 0;
}

/** Exact Over return fraction in [0, 1] (0=under win, 0.25=over half-loss, 0.5=push, 0.75=over half-win, 1=over win) */
export function ouOverReturn(h: number, a: number, ouLine: number): number {
  const diff = h + a - ouLine;
  if (diff > 0.3) return 1;
  if (diff > 0.1) return 0.75;
  if (diff >= -0.1) return 0.5;
  if (diff >= -0.3) return 0.25;
  return 0;
}

export function inferFairLinesFromGrid(probGrid10: ScoreGrid10): { fairAhHome: number; fairOuLine: number } {
  let bestAh = 0;
  let bestAhErr = Infinity;
  for (const ln of AH_CANDIDATES) {
    let expHome = 0;
    for (let h = 0; h < 10; h++) {
      for (let a = 0; a < 10; a++) expHome += probGrid10[h][a] * ahHomeReturn(h, a, ln);
    }
    const err = Math.abs(expHome - 0.5);
    if (err < bestAhErr) {
      bestAhErr = err;
      bestAh = ln;
    }
  }

  let bestOu = 2.5;
  let bestOuErr = Infinity;
  for (const ln of OU_CANDIDATES) {
    let expOver = 0;
    for (let h = 0; h < 10; h++) {
      for (let a = 0; a < 10; a++) expOver += probGrid10[h][a] * ouOverReturn(h, a, ln);
    }
    const err = Math.abs(expOver - 0.5);
    if (err < bestOuErr) {
      bestOuErr = err;
      bestOu = ln;
    }
  }
  return { fairAhHome: bestAh, fairOuLine: bestOu };
}

export function fmtAhLine(line: number): string {
  if (Math.abs(line) < 0.01) return '0';
  return line > 0 ? `+${line}` : `${line}`;
}

export function fitDixonColes10(
  target1x2: { h: number; x: number; a: number } | null,
  targetO25: number | null,
  sourceNote: string
): DixonColesFit {
  let tH = 0.42, tX = 0.27, tA = 0.31;
  if (target1x2 && target1x2.h > 0.01 && target1x2.x > 0.01 && target1x2.a > 0.01) {
    const s = target1x2.h + target1x2.x + target1x2.a;
    tH = target1x2.h / s;
    tX = target1x2.x / s;
    tA = target1x2.a / s;
  }
  const hasO25 = targetO25 !== null && targetO25 > 0.05 && targetO25 < 0.95;
  const tO25 = hasO25 ? (targetO25 as number) : 0.52;

  const lossOf = (lh: number, la: number, rho: number): number => {
    if (lh < 0.15 || lh > 4.5 || la < 0.15 || la > 4.5 || rho < -0.18 || rho > 0.08) return 1e9;
    const g = buildDixonColesGrid10(lh, la, rho);
    const s = summarizeProbGrid(g);
    const l1x2 = (s.pH - tH) ** 2 + (s.pX - tX) ** 2 + (s.pA - tA) ** 2;
    const lOu = hasO25 ? 1.5 * (s.pO25 - tO25) ** 2 : 0.03 * (lh + la - 2.65) ** 2;
    return l1x2 + lOu;
  };

  let bestLh = 1.4, bestLa = 1.2, bestRho = -0.06, bestLoss = 1e9;
  for (let lh = 0.4; lh <= 3.2; lh += 0.25) {
    for (let la = 0.4; la <= 3.2; la += 0.25) {
      const l = lossOf(lh, la, -0.06);
      if (l < bestLoss) {
        bestLoss = l;
        bestLh = lh;
        bestLa = la;
      }
    }
  }

  for (const step of [0.12, 0.05, 0.02, 0.008]) {
    let improved = true;
    let iter = 0;
    while (improved && iter < 25) {
      improved = false;
      iter++;
      for (const [dh, da, dr] of [
        [step, 0, 0], [-step, 0, 0],
        [0, step, 0], [0, -step, 0],
        [step, -step, 0], [-step, step, 0],
        [0, 0, step * 0.25], [0, 0, -step * 0.25],
      ]) {
        const nh = bestLh + dh, na = bestLa + da, nr = bestRho + dr;
        const l = lossOf(nh, na, nr);
        if (l + 1e-10 < bestLoss) {
          bestLoss = l;
          bestLh = nh;
          bestLa = na;
          bestRho = nr;
          improved = true;
        }
      }
    }
  }

  const probGrid10 = buildDixonColesGrid10(bestLh, bestLa, bestRho);
  const sum = summarizeProbGrid(probGrid10);
  const fair = inferFairLinesFromGrid(probGrid10);
  return {
    lambdaHome: Number(bestLh.toFixed(2)),
    lambdaAway: Number(bestLa.toFixed(2)),
    rho: Number(bestRho.toFixed(3)),
    probGrid10,
    pH: sum.pH,
    pX: sum.pX,
    pA: sum.pA,
    pO25: sum.pO25,
    fairAhHome: fair.fairAhHome,
    fairOuLine: fair.fairOuLine,
    sourceNote,
  };
}

export function evalMarketEventPayoff(m: ParsedMarketSpec, h: number, a: number): number {
  let raw = 0;
  if (m.kind === '1X2') {
    if (m.target === 'H') raw = h > a ? 1 : 0;
    else if (m.target === 'X') raw = h === a ? 1 : 0;
    else if (m.target === 'A') raw = h < a ? 1 : 0;
  } else if (m.kind === 'OU') {
    const ln = m.line ?? 2.5;
    const tot = h + a;
    if (m.target === 'O') raw = ouOverReturn(h, a, ln);
    else raw = 1 - ouOverReturn(h, a, ln);
  } else if (m.kind === 'BTTS') {
    raw = h >= 1 && a >= 1 ? 1 : 0;
  } else if (m.kind === 'DNB') {
    if (h === a) raw = 0.5;
    else raw = m.target === 'H' ? (h > a ? 1 : 0) : (h < a ? 1 : 0);
  } else if (m.kind === 'AH') {
    const ln = m.line ?? 0;
    const ahForHome = m.target === 'H' ? ln : -ln;
    raw = m.target === 'H' ? ahHomeReturn(h, a, ahForHome) : 1 - ahHomeReturn(h, a, ahForHome);
  }
  return m.yesIsTarget ? raw : (1 - raw);
}

/**
 * Projects a 10x10 Taker P/L grid + 10x10 Probability grid onto ANY Asian Handicap line & O/U line.
 * Works identically on server and browser (0ms instant line switching!).
 */
export function projectAhOuBookMap(
  plGrid10: ScoreGrid10,
  probGrid10: ScoreGrid10,
  homeTeam: string,
  awayTeam: string,
  ahHome: number,
  ouLine: number,
  actualScore: { home: number; away: number } | null
): AhOuProjection {
  // 1) Headline weighted P/L for Home AH vs Away AH and Under vs Over
  let ahHW = 0, ahHPl = 0, ahAW = 0, ahAPl = 0;
  let ouUW = 0, ouUPl = 0, ouOW = 0, ouOPl = 0;

  for (let h = 0; h < 10; h++) {
    for (let a = 0; a < 10; a++) {
      const p = probGrid10[h]?.[a] ?? 0;
      const pl = plGrid10[h]?.[a] ?? 0;
      const wAhH = ahHomeReturn(h, a, ahHome);
      const wAhA = 1 - wAhH;
      ahHW += p * wAhH;
      ahHPl += p * wAhH * pl;
      ahAW += p * wAhA;
      ahAPl += p * wAhA * pl;

      const wOv = ouOverReturn(h, a, ouLine);
      const wUn = 1 - wOv;
      ouOW += p * wOv;
      ouOPl += p * wOv * pl;
      ouUW += p * wUn;
      ouUPl += p * wUn * pl;
    }
  }

  // 2) Build exact row partitions for AH line
  const fracAh = Math.abs(ahHome - Math.round(ahHome));
  type BucketDef = { id: string; label: string; subLabel: string; test: (h: number, a: number) => boolean };
  const rowDefs: BucketDef[] = [];

  if (Math.abs(fracAh - 0.5) < 0.05) {
    // Half-goal AH (e.g. -0.5, -1.5, +0.5): 2 clean rows
    rowDefs.push({
      id: 'AH_H',
      label: `${homeTeam} ${fmtAhLine(ahHome)}`,
      subLabel: 'Chủ thắng kèo chấp',
      test: (h, a) => h + ahHome > a,
    });
    rowDefs.push({
      id: 'AH_A',
      label: `${awayTeam} ${fmtAhLine(-ahHome)}`,
      subLabel: 'Khách thắng kèo chấp',
      test: (h, a) => h + ahHome < a,
    });
  } else if (fracAh < 0.05) {
    // Whole-goal AH (e.g. 0, -1.0, +1.0): 3 rows with Push
    const reqMargin = Math.round(-ahHome);
    const midSub = reqMargin === 0
      ? 'Trận hòa (Hòa tiền)'
      : reqMargin > 0
      ? `${homeTeam} thắng đúng ${reqMargin} bàn (Hòa tiền)`
      : `${awayTeam} thắng đúng ${Math.abs(reqMargin)} bàn (Hòa tiền)`;
    rowDefs.push({
      id: 'AH_H',
      label: `${homeTeam} ${fmtAhLine(ahHome)} (Ăn đủ)`,
      subLabel: reqMargin >= 0 ? `${homeTeam} thắng ≥ ${reqMargin + 1} bàn` : `${homeTeam} không thua quá ${Math.abs(reqMargin) - 1}`,
      test: (h, a) => h + ahHome > a + 0.01,
    });
    rowDefs.push({
      id: 'AH_P',
      label: 'Hòa tiền kèo chấp',
      subLabel: midSub,
      test: (h, a) => Math.abs(h + ahHome - a) <= 0.01,
    });
    rowDefs.push({
      id: 'AH_A',
      label: `${awayTeam} ${fmtAhLine(-ahHome)} (Ăn đủ)`,
      subLabel: reqMargin <= 0 ? `${awayTeam} thắng ≥ ${Math.abs(reqMargin) + 1} bàn` : `${awayTeam} giữ kèo +${reqMargin}`,
      test: (h, a) => h + ahHome < a - 0.01,
    });
  } else {
    // Quarter-goal AH (e.g. -0.25, -0.75, +0.25, +0.75): 3 rows with Half-win zone
    const midMargin = Math.round(-ahHome);
    const midDiff = midMargin + ahHome; // +0.25 -> Home half-win; -0.25 -> Away half-win
    const midLabel = midDiff > 0 ? `${homeTeam} ăn nửa` : `${awayTeam} ăn nửa`;
    const midSub = midMargin === 0
      ? 'Trận hòa'
      : midMargin > 0
      ? `${homeTeam} thắng đúng ${midMargin} bàn`
      : `${awayTeam} thắng đúng ${Math.abs(midMargin)} bàn`;
    rowDefs.push({
      id: 'AH_H',
      label: `${homeTeam} ${fmtAhLine(ahHome)} (Ăn đủ)`,
      subLabel: 'Chủ cover trọn kèo',
      test: (h, a) => h + ahHome - a > 0.3,
    });
    rowDefs.push({
      id: 'AH_M',
      label: midLabel,
      subLabel: midSub,
      test: (h, a) => Math.abs(h + ahHome - a) <= 0.3,
    });
    rowDefs.push({
      id: 'AH_A',
      label: `${awayTeam} ${fmtAhLine(-ahHome)} (Ăn đủ)`,
      subLabel: 'Khách cover trọn kèo',
      test: (h, a) => h + ahHome - a < -0.3,
    });
  }

  // 3) Build exact column partitions for O/U line
  const fracOu = Math.abs(ouLine - Math.round(ouLine));
  const colDefs: BucketDef[] = [];
  if (Math.abs(fracOu - 0.5) < 0.05) {
    colDefs.push({
      id: 'OU_U',
      label: `Under ${ouLine}`,
      subLabel: `≤ ${Math.floor(ouLine)} bàn`,
      test: (h, a) => h + a < ouLine,
    });
    colDefs.push({
      id: 'OU_O',
      label: `Over ${ouLine}`,
      subLabel: `≥ ${Math.ceil(ouLine)} bàn`,
      test: (h, a) => h + a > ouLine,
    });
  } else if (fracOu < 0.05) {
    const exact = Math.round(ouLine);
    colDefs.push({
      id: 'OU_U',
      label: `Under ${ouLine}`,
      subLabel: `≤ ${exact - 1} bàn`,
      test: (h, a) => h + a < exact,
    });
    colDefs.push({
      id: 'OU_P',
      label: `Đúng ${exact} bàn`,
      subLabel: 'Hòa tiền O/U',
      test: (h, a) => h + a === exact,
    });
    colDefs.push({
      id: 'OU_O',
      label: `Over ${ouLine}`,
      subLabel: `≥ ${exact + 1} bàn`,
      test: (h, a) => h + a > exact,
    });
  } else {
    const exact = Math.round(ouLine);
    const midSide = exact < ouLine ? 'Under ăn nửa' : 'Over ăn nửa';
    colDefs.push({
      id: 'OU_U',
      label: `Under ${ouLine} (Ăn đủ)`,
      subLabel: `≤ ${exact - 1} bàn`,
      test: (h, a) => h + a < exact,
    });
    colDefs.push({
      id: 'OU_M',
      label: `Đúng ${exact} bàn`,
      subLabel: midSide,
      test: (h, a) => h + a === exact,
    });
    colDefs.push({
      id: 'OU_O',
      label: `Over ${ouLine} (Ăn đủ)`,
      subLabel: `≥ ${exact + 1} bàn`,
      test: (h, a) => h + a > exact,
    });
  }

  const ahAct = actualScore ? Math.min(9, Math.max(0, actualScore.home)) : -1;
  const aaAct = actualScore ? Math.min(9, Math.max(0, actualScore.away)) : -1;

  const evalBucket = (b: BucketDef): LineBucket => {
    let pSum = 0, wPl = 0;
    for (let h = 0; h < 10; h++) {
      for (let a = 0; a < 10; a++) {
        if (!b.test(h, a)) continue;
        const p = probGrid10[h]?.[a] ?? 0;
        pSum += p;
        wPl += p * (plGrid10[h]?.[a] ?? 0);
      }
    }
    return {
      id: b.id,
      label: b.label,
      subLabel: b.subLabel,
      probPct: Number((pSum * 100).toFixed(1)),
      takerPl: pSum > 0 ? Math.round(wPl / pSum) : 0,
      isActual: actualScore !== null && b.test(ahAct, aaAct),
    };
  };

  const rows = rowDefs.map(evalBucket);
  const cols = colDefs.map(evalBucket);

  const cells: AhOuMatrixCell[][] = rowDefs.map((rd) =>
    colDefs.map((cd) => {
      let pSum = 0, wPl = 0;
      let minPl = Infinity, maxPl = -Infinity;
      for (let h = 0; h < 10; h++) {
        for (let a = 0; a < 10; a++) {
          if (!rd.test(h, a) || !cd.test(h, a)) continue;
          const p = probGrid10[h]?.[a] ?? 0;
          const pl = plGrid10[h]?.[a] ?? 0;
          pSum += p;
          wPl += p * pl;
          if (p >= 0.003) {
            if (pl < minPl) minPl = pl;
            if (pl > maxPl) maxPl = pl;
          }
        }
      }
      const avg = pSum > 0 ? Math.round(wPl / pSum) : 0;
      return {
        rowId: rd.id,
        colId: cd.id,
        probPct: Number((pSum * 100).toFixed(1)),
        takerPl: avg,
        minTakerPl: Number.isFinite(minPl) ? Math.round(minPl) : avg,
        maxTakerPl: Number.isFinite(maxPl) ? Math.round(maxPl) : avg,
        isActual: actualScore !== null && rd.test(ahAct, aaAct) && cd.test(ahAct, aaAct),
      };
    })
  );

  return {
    ahHome,
    ouLine,
    ahHomeTakerPl: ahHW > 0 ? Math.round(ahHPl / ahHW) : 0,
    ahAwayTakerPl: ahAW > 0 ? Math.round(ahAPl / ahAW) : 0,
    ahHomeProbPct: Number((ahHW * 100).toFixed(1)),
    ahAwayProbPct: Number((ahAW * 100).toFixed(1)),
    ouUnderTakerPl: ouUW > 0 ? Math.round(ouUPl / ouUW) : 0,
    ouOverTakerPl: ouOW > 0 ? Math.round(ouOPl / ouOW) : 0,
    ouUnderProbPct: Number((ouUW * 100).toFixed(1)),
    ouOverProbPct: Number((ouOW * 100).toFixed(1)),
    rows,
    cols,
    cells,
  };
}

export function buildVenueReplaySummary(
  venue: 'Polymarket' | 'Kalshi',
  markets: ParsedMarketSpec[],
  dc: DixonColesFit,
  actualScore: { home: number; away: number } | null,
  concentration: { maxPct: number | null; type: 'wallet' | 'trade' }
): VenueReplaySummary {
  const plGrid10: ScoreGrid10 = Array.from({ length: 10 }, () => Array(10).fill(0));

  let totalVol = 0;
  let vol1x2 = 0, volOu = 0, volAh = 0, volBtts = 0, volOther = 0;
  let totalTrades = 0, totalLiveSkipped = 0;
  let anyPartial = false;

  for (const m of markets) {
    if (m.pregameVolumeUsd <= 0 && m.pregameTrades === 0) continue;
    totalVol += m.pregameVolumeUsd;
    totalTrades += m.pregameTrades;
    totalLiveSkipped += m.liveTradesSkipped;
    if (m.partial) anyPartial = true;

    if (m.kind === '1X2') vol1x2 += m.pregameVolumeUsd;
    else if (m.kind === 'OU') volOu += m.pregameVolumeUsd;
    else if (m.kind === 'AH') volAh += m.pregameVolumeUsd;
    else if (m.kind === 'BTTS') volBtts += m.pregameVolumeUsd;
    else volOther += m.pregameVolumeUsd;

    for (let h = 0; h < 10; h++) {
      for (let a = 0; a < 10; a++) {
        const w = evalMarketEventPayoff(m, h, a);
        plGrid10[h][a] += m.netYesShares * w + m.netNoShares * (1 - w) + m.netCashUsd;
      }
    }
  }

  let ev = 0;
  let hW = 0, hPl = 0, xW = 0, xPl = 0, aW = 0, aPl = 0;
  let uW = 0, uPl = 0, oW = 0, oPl = 0;
  const allScenarios: ScoreScenarioItem[] = [];

  for (let h = 0; h < 10; h++) {
    for (let a = 0; a < 10; a++) {
      const p = dc.probGrid10[h][a];
      const pl = plGrid10[h][a];
      ev += p * pl;
      if (h > a) { hW += p; hPl += p * pl; }
      else if (h === a) { xW += p; xPl += p * pl; }
      else { aW += p; aPl += p * pl; }
      if (h + a > 2.5) { oW += p; oPl += p * pl; }
      else { uW += p; uPl += p * pl; }

      if (p >= 0.005) {
        allScenarios.push({
          homeGoals: h,
          awayGoals: a,
          label: `${h}–${a}`,
          probPct: Number((p * 100).toFixed(1)),
          takerPl: Math.round(pl),
        });
      }
    }
  }

  const top3PainTaker = allScenarios.slice().sort((x, y) => x.takerPl - y.takerPl).slice(0, 3);
  const top3BestTaker = allScenarios.slice().sort((x, y) => y.takerPl - x.takerPl).slice(0, 3);

  let actualTakerPl: number | null = null;
  if (actualScore && totalVol > 0) {
    const ah = Math.max(0, Math.min(9, actualScore.home));
    const aa = Math.max(0, Math.min(9, actualScore.away));
    actualTakerPl = Math.round(plGrid10[ah][aa]);
  }

  const roundedGrid10: ScoreGrid10 = plGrid10.map((row) => row.map((v) => Math.round(v)));
  const pct = (part: number) => (totalVol > 0 ? Math.round((part / totalVol) * 100) : 0);

  return {
    venue,
    currency: 'USD',
    hasData: totalVol > 0,
    pregameVolumeUsd: Math.round(totalVol),
    pregameTrades: totalTrades,
    liveTradesSkipped: totalLiveSkipped,
    partial: anyPartial,
    mixPct: {
      m1x2: pct(vol1x2),
      ou: pct(volOu),
      ah: pct(volAh),
      btts: pct(volBtts),
      other: pct(volOther),
    },
    maxConcentrationPct: concentration.maxPct !== null ? Number(concentration.maxPct.toFixed(1)) : null,
    concentrationType: concentration.type,
    concentrationWarn: concentration.maxPct !== null && concentration.maxPct > 30,
    expectedTakerPl: Math.round(ev),
    expectedTakerEvPct: totalVol > 0 ? Number(((ev / totalVol) * 100).toFixed(2)) : 0,
    actualTakerPl,
    agg1x2: {
      homePl: hW > 0 ? Math.round(hPl / hW) : 0,
      drawPl: xW > 0 ? Math.round(xPl / xW) : 0,
      awayPl: aW > 0 ? Math.round(aPl / aW) : 0,
      homeProbPct: Number((hW * 100).toFixed(1)),
      drawProbPct: Number((xW * 100).toFixed(1)),
      awayProbPct: Number((aW * 100).toFixed(1)),
    },
    aggOu25: {
      underPl: uW > 0 ? Math.round(uPl / uW) : 0,
      overPl: oW > 0 ? Math.round(oPl / oW) : 0,
      underProbPct: Number((uW * 100).toFixed(1)),
      overProbPct: Number((oW * 100).toFixed(1)),
    },
    top3PainTaker,
    top3BestTaker,
    plGrid10: roundedGrid10,
    markets,
  };
}
