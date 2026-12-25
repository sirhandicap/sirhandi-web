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
  venue: 'Betfair' | 'Polymarket' | 'Kalshi';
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
  venue: 'Betfair' | 'Polymarket' | 'Kalshi',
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

// ============================================================================
// ============================================================================
// v3.2: 4x4 SOCCER BOOK MAP + 3-SOURCE BLEND (BETFAIR PHASE 1 + POLY + KALSHI)
// - Vectorizes Betfair pregame delta_vol slices at each slice's exact bf_price.
// - Separates Section 2: "Thị trường chung" (Betfair) vs "Nhịp tiền lớn" (Taker flow).
// - Uses real Betfair/Pinnacle BACK_DRIVEN & LAY_DRIVEN price-move signals to power
//   2-force header badges (Lợi thế / Chịu rủi ro / Tiền đẩy kèo / Kèo ngược tiền).
// ============================================================================

export type SoccerSourceName = 'Betfair' | 'Polymarket' | 'Kalshi';

export interface BetfairSnapshotInput {
  captured_at?: string;
  mins_to_ko?: number;
  market: string;      // '1X2' | 'OU'
  line: number | null; // null cho 1X2; 2.5 / 3.5 cho OU
  side: string;        // 'H' | 'X' | 'A' | 'O' | 'U'
  bf_price: number | null;
  pin_price: number | null;
  cum_vol: number;
  delta_vol: number;
  delta_price: number | null;
  flow_type: string;   // 'BACK_DRIVEN' | 'LAY_DRIVEN' | 'NEUTRAL' | 'ANOMALY_DROP'
  is_anomaly?: boolean;
}

export interface BetfairFlowSignals {
  sideBackDrivenSide: 'HOME' | 'AWAY' | null;
  sideBackDrivenEur: number;
  sideReverseMove: boolean;
  totalBackDrivenSide: 'OVER' | 'UNDER' | null;
  totalBackDrivenEur: number;
  totalReverseMove: boolean;
  snapshotCount: number;
  totalEur: number;
}

export interface SoccerBlendWeights {
  /** Trọng số điều chỉnh riêng cho trục Chấp / 1X2 theo từng nguồn (chỉ Admin thấy) */
  side: Partial<Record<SoccerSourceName, number>>;
  /** Trọng số điều chỉnh riêng cho trục Tổng bàn O/U theo từng nguồn (chỉ Admin thấy) */
  total: Partial<Record<SoccerSourceName, number>>;
}

export const DEFAULT_SOCCER_BLEND_WEIGHTS: SoccerBlendWeights = {
  side: { Betfair: 1.0, Polymarket: 1.0, Kalshi: 1.0 },
  total: { Betfair: 1.0, Polymarket: 1.0, Kalshi: 1.0 },
};

export interface SoccerVenueContribution {
  venue: string;
  pregameVolumeUsd: number;
  sideVolumeUsd: number;
  totalVolumeUsd: number;
  sideWeightPct: number;
  totalWeightPct: number;
  concentrationWarn: boolean;
  hasSideData: boolean;
  hasTotalData: boolean;
}

export interface ExactScoreScenario {
  homeGoals: number;
  awayGoals: number;
  label: string;
  /** Lời / lỗ Chị cái (USD): dương = Chị cái lời, âm = Chị cái lỗ */
  housePl: number;
  takerPl: number;
  /** Xác suất ngầm để lọc bỏ tỷ số ảo (KHÔNG hiển thị lên thẻ VIP) */
  probPct: number;
  isActual: boolean;
}

export interface BlendedSoccerBookMap {
  hasData: boolean;
  hasSideCoverage: boolean;
  hasTotalCoverage: boolean;
  totalDisplayStakeUsd: number;
  sideDisplayStakeUsd: number;
  totalGoalsDisplayStakeUsd: number;
  /** Lưới 10x10 Taker P/L tổng hợp (Chấp + Tổng) cho Ma trận 4x4 & Kèo tỷ số */
  plGrid10: ScoreGrid10;
  /** Lưới 10x10 Taker P/L thuần trục Chấp (1X2/AH/DNB) cho thanh đáy Chấp */
  sidePlGrid10: ScoreGrid10;
  /** Lưới 10x10 Taker P/L thuần trục Tổng bàn (O/U/BTTS) cho thanh đỉnh Tổng */
  totalPlGrid10: ScoreGrid10;
  /** Thanh lực ẩn nguồn cho Mục 2 (0..100, trái = Chủ / Tài, phải = Khách / Xỉu) */
  flowBars: {
    /** Thanh Thị trường chung (ưu tiên nguồn châu Âu khi có, fallback tổng hợp) */
    sideHomePct: number;
    totalOverPct: number;
    /** Thanh Nhịp tiền lớn (tách riêng từ dòng lệnh Taker chủ động) */
    bigMoneyHomePct: number;
    /** True khi đã có cả 2 lớp tách biệt (Thị trường chung + Nhịp tiền lớn) */
    hasSplitSources: boolean;
    consensusCode: 'ALIGNED' | 'MIXED' | 'SINGLE';
    consensusLabelVi: string;
  };
  /** 3 tỷ số Chị cái thích nhất & sợ nhất (đã lọc ngầm bỏ tỷ số ảo & ưu tiên tỷ số thực tế) */
  top3HouseBest: ExactScoreScenario[];
  top3HousePain: ExactScoreScenario[];
  actualHousePl: number | null;
  expectedHousePl: number;
  /** Bảng đối soát tỷ trọng từng nguồn (chỉ hiển thị ở chế độ Admin) */
  contributions: SoccerVenueContribution[];
}

export interface SoccerGrid4x4RowSpec {
  id: string;
  line1: string;
  line2: string | null;
  isActual: boolean;
}

export interface SoccerGrid4x4ColSpec {
  id: string;
  label: string;
  isActual: boolean;
}

export interface SoccerGrid4x4Cell {
  rowId: string;
  colId: string;
  /** False nếu tổ hợp tỷ số bất khả thi (vd Hòa x 3 bàn) -> vẽ ô trống tối mờ */
  valid: boolean;
  housePl: number;
  takerPl: number;
  probPct: number;
  isDream: boolean;
  isNightmare: boolean;
  isActual: boolean;
}

export interface SoccerGrid4x4Projection {
  ahHome: number;
  ouLine: number;
  topBanner: {
    hasData: boolean;
    underLabel: string;
    underHousePl: number;
    overLabel: string;
    overHousePl: number;
    houseFavTotalSide: 'UNDER' | 'OVER' | 'EVEN';
    houseFavTotalText: string;
  };
  bottomBanner: {
    hasData: boolean;
    homeLabel: string;
    homeHousePl: number;
    awayLabel: string;
    awayHousePl: number;
    houseFavAhSide: 'HOME' | 'AWAY' | 'EVEN';
    houseFavAhText: string;
  };
  headerBoxes: {
    houseAhText: string;
    houseAhBadge: 'LOI_THE' | 'CHIU_RUI_RO' | 'NONE';
    houseTotText: string;
    playerAhText: string;
    playerAhBadge: 'TIEN_DAY_KEO' | 'KEO_NGUOC_TIEN' | 'NONE';
    playerTotText: string;
    playerTotBadge: 'TIEN_DAY_KEO' | 'KEO_NGUOC_TIEN' | 'NONE';
  };
  rows: SoccerGrid4x4RowSpec[];
  cols: SoccerGrid4x4ColSpec[];
  cells: SoccerGrid4x4Cell[][];
  maxAbsHousePl: number;
}

const EUR_TO_USD_APPROX = 1.08;

/**
 * Vector hóa lát cắt Betfair Pha 1 (`soccer_bf_snapshots`) thành VenueReplaySummary chuẩn 10x10:
 * - Mỗi lát cắt ΔV được nhân đúng giá `bf_price` tại thời điểm tiền vào (không nhân dồn giá cuối).
 * - Loại bỏ lát cắt tụt volume bất thường (`is_anomaly` hoặc `delta_vol <= 0`).
 * - Đồng thời rút trích tín hiệu biến động giá (`BACK_DRIVEN` / `LAY_DRIVEN`) cho 2 hộp đầu thẻ.
 */
export function buildBetfairReplaySummary(
  snapshots: BetfairSnapshotInput[],
  dc: DixonColesFit,
  actualScore: { home: number; away: number } | null
): { summary: VenueReplaySummary; signals: BetfairFlowSignals } {
  type Bucket = {
    market: '1X2' | 'OU';
    line: number | null;
    side: string;
    volEur: number;
    sharesEur: number;
    cashEur: number;
    slices: number;
    firstPrice: number | null;
    lastPrice: number | null;
    backDrivenEur: number;
    layDrivenEur: number;
  };

  const buckets = new Map<string, Bucket>();
  const ordered = (snapshots || []).slice().sort((a, b) => {
    const ta = a.captured_at ? Date.parse(a.captured_at) : 0;
    const tb = b.captured_at ? Date.parse(b.captured_at) : 0;
    return ta - tb;
  });

  let totalEur = 0;
  for (const s of ordered) {
    if (s.is_anomaly) continue;
    const mkt = String(s.market || '').toUpperCase();
    if (mkt !== '1X2' && mkt !== 'OU') continue;
    const side = String(s.side || '').toUpperCase();
    if (mkt === '1X2' && !['H', 'X', 'A'].includes(side)) continue;
    if (mkt === 'OU' && !['O', 'U'].includes(side)) continue;

    const dVol = Number(s.delta_vol) || 0;
    const price = Number(s.bf_price) || 0;
    if (!(dVol > 0) || !(price > 1.01)) continue;

    const line = mkt === 'OU' ? (s.line !== null && s.line !== undefined ? Number(s.line) : 2.5) : null;
    const key = `${mkt}|${line ?? ''}|${side}`;
    let b = buckets.get(key);
    if (!b) {
      b = {
        market: mkt as '1X2' | 'OU',
        line,
        side,
        volEur: 0,
        sharesEur: 0,
        cashEur: 0,
        slices: 0,
        firstPrice: price,
        lastPrice: price,
        backDrivenEur: 0,
        layDrivenEur: 0,
      };
      buckets.set(key, b);
    }

    b.volEur += dVol;
    b.sharesEur += dVol * price;
    b.cashEur -= dVol;
    b.slices += 1;
    b.lastPrice = price;
    totalEur += dVol;

    const ft = String(s.flow_type || '').toUpperCase();
    if (ft === 'BACK_DRIVEN') b.backDrivenEur += dVol;
    else if (ft === 'LAY_DRIVEN') b.layDrivenEur += dVol;
  }

  const parsedMarkets: ParsedMarketSpec[] = [];
  let hBack = 0, aBack = 0, hLay = 0, aLay = 0;
  let oBack = 0, uBack = 0, oLay = 0, uLay = 0;

  buckets.forEach((b, key) => {
    const volUsd = Math.round(b.volEur * EUR_TO_USD_APPROX);
    const sharesUsd = Math.round(b.sharesEur * EUR_TO_USD_APPROX * 100) / 100;
    const cashUsd = Math.round(b.cashEur * EUR_TO_USD_APPROX * 100) / 100;
    const closeProb = b.lastPrice && b.lastPrice > 1 ? Math.min(0.99, Math.max(0.01, 1 / b.lastPrice)) : null;

    if (b.market === '1X2') {
      if (b.side === 'H') { hBack += b.backDrivenEur; hLay += b.layDrivenEur; }
      else if (b.side === 'A') { aBack += b.backDrivenEur; aLay += b.layDrivenEur; }
    } else if (b.market === 'OU') {
      if (b.side === 'O') { oBack += b.backDrivenEur; oLay += b.layDrivenEur; }
      else if (b.side === 'U') { uBack += b.backDrivenEur; uLay += b.layDrivenEur; }
    }

    parsedMarkets.push({
      id: `BF_${key}`,
      title:
        b.market === '1X2'
          ? `Betfair 1X2 (${b.side}) · ${b.slices} lát cắt`
          : `Betfair O/U ${b.line} (${b.side === 'O' ? 'Over' : 'Under'}) · ${b.slices} lát cắt`,
      kind: b.market,
      target: b.side,
      line: b.line,
      yesIsTarget: true,
      closingProb: closeProb,
      pregameVolumeUsd: volUsd,
      netYesShares: sharesUsd,
      netNoShares: 0,
      netCashUsd: cashUsd,
      pregameTrades: b.slices,
      liveTradesSkipped: 0,
      partial: false,
      settledWinner: null,
    });
  });

  const summary = buildVenueReplaySummary('Betfair', parsedMarkets, dc, actualScore, {
    maxPct: null,
    type: 'trade',
  });

  const sideNetBack = hBack - aBack;
  const sideBackDrivenSide: 'HOME' | 'AWAY' | null =
    Math.abs(sideNetBack) >= 3000 ? (sideNetBack > 0 ? 'HOME' : 'AWAY') : null;
  const sideReverseMove =
    (hLay >= 4000 && hLay > hBack * 1.3) || (aLay >= 4000 && aLay > aBack * 1.3);

  const totNetBack = oBack - uBack;
  const totalBackDrivenSide: 'OVER' | 'UNDER' | null =
    Math.abs(totNetBack) >= 2000 ? (totNetBack > 0 ? 'OVER' : 'UNDER') : null;
  const totalReverseMove =
    (oLay >= 3000 && oLay > oBack * 1.3) || (uLay >= 3000 && uLay > uBack * 1.3);

  return {
    summary,
    signals: {
      sideBackDrivenSide,
      sideBackDrivenEur: Math.round(Math.abs(sideNetBack)),
      sideReverseMove,
      totalBackDrivenSide,
      totalBackDrivenEur: Math.round(Math.abs(totNetBack)),
      totalReverseMove,
      snapshotCount: ordered.length,
      totalEur: Math.round(totalEur),
    },
  };
}

function zeroGrid10(): ScoreGrid10 {
  return Array.from({ length: 10 }, () => Array(10).fill(0));
}

function buildAxisGridsFromMarkets(markets: ParsedMarketSpec[]): {
  sideGrid: ScoreGrid10;
  totalGrid: ScoreGrid10;
  sideVol: number;
  totalVol: number;
} {
  const sideGrid = zeroGrid10();
  const totalGrid = zeroGrid10();
  let sideVol = 0;
  let totalVol = 0;

  for (const m of markets) {
    if (m.pregameVolumeUsd <= 0 && m.pregameTrades === 0) continue;
    const isTotalAxis = m.kind === 'OU' || m.kind === 'BTTS';
    const targetGrid = isTotalAxis ? totalGrid : sideGrid;
    if (isTotalAxis) totalVol += m.pregameVolumeUsd;
    else sideVol += m.pregameVolumeUsd;

    for (let h = 0; h < 10; h++) {
      for (let a = 0; a < 10; a++) {
        const w = evalMarketEventPayoff(m, h, a);
        targetGrid[h][a] += m.netYesShares * w + m.netNoShares * (1 - w) + m.netCashUsd;
      }
    }
  }

  return { sideGrid, totalGrid, sideVol, totalVol };
}

function clampPct(v: number): number {
  return Math.max(5, Math.min(95, Math.round(v)));
}

function computeSideHomePctFromGrid(
  sideGrid: ScoreGrid10,
  sideVol: number,
  probGrid10: ScoreGrid10,
  ahHome: number,
  gain = 45
): number {
  if (!(sideVol > 0)) return 50;
  let hw = 0, hpl = 0, aw = 0, apl = 0;
  for (let h = 0; h < 10; h++) {
    for (let a = 0; a < 10; a++) {
      const p = probGrid10[h]?.[a] ?? 0;
      if (p <= 0) continue;
      const wh = ahHomeReturn(h, a, ahHome);
      hw += p * wh;
      hpl += p * wh * (sideGrid[h]?.[a] ?? 0);
      aw += p * (1 - wh);
      apl += p * (1 - wh) * (sideGrid[h]?.[a] ?? 0);
    }
  }
  const avgH = hw > 0 ? hpl / hw : 0;
  const avgA = aw > 0 ? apl / aw : 0;
  const imb = (avgH - avgA) / (2 * sideVol);
  return clampPct(50 + imb * gain);
}

function computeTotalOverPctFromGrid(
  totGrid: ScoreGrid10,
  totVol: number,
  probGrid10: ScoreGrid10,
  ouLine: number,
  gain = 45
): number {
  if (!(totVol > 0)) return 50;
  let ow = 0, opl = 0, uw = 0, upl = 0;
  for (let h = 0; h < 10; h++) {
    for (let a = 0; a < 10; a++) {
      const p = probGrid10[h]?.[a] ?? 0;
      if (p <= 0) continue;
      const wo = ouOverReturn(h, a, ouLine);
      ow += p * wo;
      opl += p * wo * (totGrid[h]?.[a] ?? 0);
      uw += p * (1 - wo);
      upl += p * (1 - wo) * (totGrid[h]?.[a] ?? 0);
    }
  }
  const avgO = ow > 0 ? opl / ow : 0;
  const avgU = uw > 0 ? upl / uw : 0;
  const imb = (avgO - avgU) / (2 * totVol);
  return clampPct(50 + imb * gain);
}

function pickTop3ExactScores(allScores: ExactScoreScenario[], bestForHouse: boolean): ExactScoreScenario[] {
  const tier1 = allScores.filter((s) => s.homeGoals <= 4 && s.awayGoals <= 4 && s.probPct >= 2.0);
  const tier2 = allScores.filter((s) => s.homeGoals <= 5 && s.awayGoals <= 5 && s.probPct >= 1.2);
  const pool = tier1.length >= 6 ? tier1 : tier2.length >= 6 ? tier2 : allScores.filter((s) => s.probPct >= 0.8);
  if (pool.length === 0) return [];

  const maxAbs = Math.max(1, ...pool.map((s) => Math.abs(s.housePl)));
  const step = Math.max(500, Math.round(maxAbs * 0.03));

  return pool
    .slice()
    .sort((a, b) => {
      const ba = Math.round(a.housePl / step);
      const bb = Math.round(b.housePl / step);
      if (ba !== bb) return bestForHouse ? bb - ba : ba - bb;
      if (b.probPct !== a.probPct) return b.probPct - a.probPct;
      return bestForHouse ? b.housePl - a.housePl : a.housePl - b.housePl;
    })
    .slice(0, 3);
}

/**
 * Trộn chuẩn hóa đa nguồn theo từng trục (hỗ trợ đủ 3 nguồn: Betfair + Polymarket + Kalshi):
 * - Ẩn hoàn toàn tên sàn ở dữ liệu VIP.
 * - Khi có Betfair + Taker (Poly/Kalshi), tự tách bạch Mục 2:
 *     * Thanh trên (Thị trường chung) = Betfair
 *     * Thanh dưới (Nhịp tiền lớn)    = Polymarket + Kalshi
 */
export function blendSoccerVenues(
  venues: Array<VenueReplaySummary | null | undefined>,
  dc: { probGrid10: ScoreGrid10; fairAhHome: number; fairOuLine: number },
  actualScore: { home: number; away: number } | null,
  weights: SoccerBlendWeights = DEFAULT_SOCCER_BLEND_WEIGHTS
): BlendedSoccerBookMap {
  const active = venues.filter((v): v is VenueReplaySummary => Boolean(v && v.hasData && v.pregameVolumeUsd > 0));
  const emptyGrid = zeroGrid10();

  if (active.length === 0) {
    return {
      hasData: false,
      hasSideCoverage: false,
      hasTotalCoverage: false,
      totalDisplayStakeUsd: 0,
      sideDisplayStakeUsd: 0,
      totalGoalsDisplayStakeUsd: 0,
      plGrid10: emptyGrid,
      sidePlGrid10: zeroGrid10(),
      totalPlGrid10: zeroGrid10(),
      flowBars: {
        sideHomePct: 50,
        totalOverPct: 50,
        bigMoneyHomePct: 50,
        hasSplitSources: false,
        consensusCode: 'SINGLE',
        consensusLabelVi: 'Chưa đủ thanh khoản trước trận',
      },
      top3HouseBest: [],
      top3HousePain: [],
      actualHousePl: null,
      expectedHousePl: 0,
      contributions: [],
    };
  }

  const perVenue = active.map((v) => {
    const ax = buildAxisGridsFromMarkets(v.markets || []);
    const srcKey = v.venue as SoccerSourceName;
    const concFactor = v.concentrationWarn ? 0.5 : 1.0;
    const wSideBase = Math.max(0, weights.side[srcKey] ?? 1.0);
    const wTotBase = Math.max(0, weights.total[srcKey] ?? 1.0);

    const sideEffW = ax.sideVol > 0 ? ax.sideVol * wSideBase * concFactor : 0;
    const totEffW = ax.totalVol > 0 ? ax.totalVol * wTotBase * concFactor : 0;

    const sidePctH = computeSideHomePctFromGrid(ax.sideGrid, ax.sideVol, dc.probGrid10, dc.fairAhHome, 45);
    const totPctO = computeTotalOverPctFromGrid(ax.totalGrid, ax.totalVol, dc.probGrid10, dc.fairOuLine, 45);
    const sideDir = ax.sideVol > 0 ? (sidePctH >= 52 ? 'HOME' : sidePctH <= 48 ? 'AWAY' : null) : null;
    const totDir = ax.totalVol > 0 ? (totPctO >= 52 ? 'OVER' : totPctO <= 48 ? 'UNDER' : null) : null;

    return { v, ax, sideEffW, totEffW, sidePctH, totPctO, sideDir, totDir };
  });

  const sumSideW = perVenue.reduce((s, x) => s + x.sideEffW, 0);
  const sumTotW = perVenue.reduce((s, x) => s + x.totEffW, 0);
  const sideDisplayStakeUsd = Math.round(perVenue.reduce((s, x) => s + x.ax.sideVol, 0));
  const totalGoalsDisplayStakeUsd = Math.round(perVenue.reduce((s, x) => s + x.ax.totalVol, 0));
  const totalDisplayStakeUsd = sideDisplayStakeUsd + totalGoalsDisplayStakeUsd;

  const blendedGrid = zeroGrid10();
  const blendedSideGrid = zeroGrid10();
  const blendedTotGrid = zeroGrid10();

  for (let h = 0; h < 10; h++) {
    for (let a = 0; a < 10; a++) {
      let sideUnit = 0;
      if (sumSideW > 0) {
        for (const item of perVenue) {
          if (item.sideEffW > 0 && item.ax.sideVol > 0) {
            sideUnit += (item.sideEffW / sumSideW) * (item.ax.sideGrid[h][a] / item.ax.sideVol);
          }
        }
      }
      let totUnit = 0;
      if (sumTotW > 0) {
        for (const item of perVenue) {
          if (item.totEffW > 0 && item.ax.totalVol > 0) {
            totUnit += (item.totEffW / sumTotW) * (item.ax.totalGrid[h][a] / item.ax.totalVol);
          }
        }
      }
      const sVal = sideUnit * sideDisplayStakeUsd;
      const tVal = totUnit * totalGoalsDisplayStakeUsd;
      blendedSideGrid[h][a] = Math.round(sVal);
      blendedTotGrid[h][a] = Math.round(tVal);
      blendedGrid[h][a] = Math.round(sVal + tVal);
    }
  }

  let expectedTakerPl = 0;
  const allScores: ExactScoreScenario[] = [];
  const ahAct = actualScore ? Math.min(9, Math.max(0, actualScore.home)) : -1;
  const aaAct = actualScore ? Math.min(9, Math.max(0, actualScore.away)) : -1;

  for (let h = 0; h < 10; h++) {
    for (let a = 0; a < 10; a++) {
      const p = dc.probGrid10[h]?.[a] ?? 0;
      const takerPl = blendedGrid[h][a];
      expectedTakerPl += p * takerPl;
      if (p >= 0.008) {
        allScores.push({
          homeGoals: h,
          awayGoals: a,
          label: `${h}–${a}`,
          housePl: -takerPl,
          takerPl,
          probPct: Number((p * 100).toFixed(1)),
          isActual: actualScore !== null && h === ahAct && a === aaAct,
        });
      }
    }
  }

  // Tách 2 lớp cho Mục 2: Thị trường chung (Betfair) vs Nhịp tiền lớn (Polymarket/Kalshi Taker)
  const bfItem = perVenue.find((x) => x.v.venue === 'Betfair');
  const takerItems = perVenue.filter((x) => x.v.venue !== 'Betfair');
  const takerSideVol = takerItems.reduce((s, x) => s + x.ax.sideVol, 0);

  let sideHomePct = computeSideHomePctFromGrid(blendedSideGrid, sideDisplayStakeUsd, dc.probGrid10, dc.fairAhHome, 45);
  let totalOverPct = computeTotalOverPctFromGrid(blendedTotGrid, totalGoalsDisplayStakeUsd, dc.probGrid10, dc.fairOuLine, 45);
  let bigMoneyHomePct = computeSideHomePctFromGrid(blendedSideGrid, sideDisplayStakeUsd, dc.probGrid10, dc.fairAhHome, 52);
  let hasSplitSources = false;

  if (bfItem && bfItem.ax.sideVol > 0 && takerSideVol > 0) {
    hasSplitSources = true;
    sideHomePct = bfItem.sidePctH;
    if (bfItem.ax.totalVol > 0) {
      totalOverPct = bfItem.totPctO;
    }
    const takerGrid = zeroGrid10();
    for (let h = 0; h < 10; h++) {
      for (let a = 0; a < 10; a++) {
        let vSum = 0;
        for (const ti of takerItems) vSum += ti.ax.sideGrid[h][a];
        takerGrid[h][a] = vSum;
      }
    }
    bigMoneyHomePct = computeSideHomePctFromGrid(takerGrid, takerSideVol, dc.probGrid10, dc.fairAhHome, 50);
  }

  const sideDirs = perVenue.map((x) => x.sideDir).filter(Boolean) as string[];
  const totDirs = perVenue.map((x) => x.totDir).filter(Boolean) as string[];
  let consensusCode: 'ALIGNED' | 'MIXED' | 'SINGLE' = 'SINGLE';
  let consensusLabelVi = 'Dữ liệu tập trung từ một nhóm dòng lệnh chính';
  if (perVenue.length >= 2) {
    const sideConflict = sideDirs.length >= 2 && new Set(sideDirs).size > 1;
    const totConflict = totDirs.length >= 2 && new Set(totDirs).size > 1;
    if (!sideConflict && !totConflict && (sideDirs.length >= 2 || totDirs.length >= 2)) {
      consensusCode = 'ALIGNED';
      consensusLabelVi = 'Đồng thuận đa dòng lệnh trước giờ bóng lăn';
    } else if (sideConflict || totConflict) {
      consensusCode = 'MIXED';
      consensusLabelVi = 'Dòng lệnh có phân hóa giữa các nhóm sàn (đã cân trọng số)';
    } else {
      consensusCode = 'SINGLE';
      consensusLabelVi = 'Các nhóm dòng lệnh bổ trợ chéo trục (Chấp & Tổng bàn)';
    }
  }

  const top3HouseBest = pickTop3ExactScores(allScores, true);
  const top3HousePain = pickTop3ExactScores(allScores, false);
  const actualHousePl = actualScore !== null ? -blendedGrid[ahAct][aaAct] : null;

  const contributions: SoccerVenueContribution[] = perVenue.map((x) => ({
    venue: x.v.venue,
    pregameVolumeUsd: x.v.pregameVolumeUsd,
    sideVolumeUsd: Math.round(x.ax.sideVol),
    totalVolumeUsd: Math.round(x.ax.totalVol),
    sideWeightPct: sumSideW > 0 ? Math.round((x.sideEffW / sumSideW) * 100) : 0,
    totalWeightPct: sumTotW > 0 ? Math.round((x.totEffW / sumTotW) * 100) : 0,
    concentrationWarn: x.v.concentrationWarn,
    hasSideData: x.ax.sideVol > 0,
    hasTotalData: x.ax.totalVol > 0,
  }));

  return {
    hasData: totalDisplayStakeUsd > 0,
    hasSideCoverage: sumSideW > 0,
    hasTotalCoverage: sumTotW > 0,
    totalDisplayStakeUsd,
    sideDisplayStakeUsd,
    totalGoalsDisplayStakeUsd,
    plGrid10: blendedGrid,
    sidePlGrid10: blendedSideGrid,
    totalPlGrid10: blendedTotGrid,
    flowBars: {
      sideHomePct,
      totalOverPct,
      bigMoneyHomePct,
      hasSplitSources,
      consensusCode,
      consensusLabelVi,
    },
    top3HouseBest,
    top3HousePain,
    actualHousePl,
    expectedHousePl: Math.round(-expectedTakerPl),
    contributions,
  };
}

/**
 * Chiếu lưới 10x10 thành Ma trận 4x4 chuẩn NBA/NFL:
 * - Ma trận 4x4 ở giữa dùng lưới tổng (Chấp + Tổng).
 * - Thanh Đỉnh (Tổng bàn) & Thanh Đáy (Kèo chấp) tính THUẦN trên từng trục riêng.
 * - Khi có `bfSignals` (Pha 1), kết hợp biến động giá thực để bật đúng 2 thế lực:
 *   `Tiền đẩy kèo` / `Kèo ngược tiền` và `Lợi thế` / `Chịu rủi ro`.
 */
export function projectSoccerGrid4x4(
  plGrid10: ScoreGrid10,
  probGrid10: ScoreGrid10,
  homeTeam: string,
  awayTeam: string,
  ahHome: number,
  ouLine: number,
  actualScore: { home: number; away: number } | null,
  flowHint?: { sideHomePct: number; totalOverPct: number; bigMoneyHomePct?: number; hasSideCoverage: boolean; hasTotalCoverage: boolean },
  axisGrids?: { sidePlGrid10?: ScoreGrid10; totalPlGrid10?: ScoreGrid10 },
  bfSignals?: BetfairFlowSignals | null
): SoccerGrid4x4Projection {
  const ahAct = actualScore ? Math.min(9, Math.max(0, actualScore.home)) : -1;
  const aaAct = actualScore ? Math.min(9, Math.max(0, actualScore.away)) : -1;

  const hasSideData = flowHint ? flowHint.hasSideCoverage : true;
  const hasTotalData = flowHint ? flowHint.hasTotalCoverage : true;
  const sideGridForBanner = axisGrids?.sidePlGrid10 ?? plGrid10;
  const totalGridForBanner = axisGrids?.totalPlGrid10 ?? plGrid10;

  let ahHW = 0, ahHPl = 0, ahAW = 0, ahAPl = 0;
  let ouUW = 0, ouUPl = 0, ouOW = 0, ouOPl = 0;

  for (let h = 0; h < 10; h++) {
    for (let a = 0; a < 10; a++) {
      const p = probGrid10[h]?.[a] ?? 0;
      if (hasSideData) {
        const sideHousePl = -(sideGridForBanner[h]?.[a] ?? 0);
        const wAhH = ahHomeReturn(h, a, ahHome);
        const wAhA = 1 - wAhH;
        ahHW += p * wAhH;
        ahHPl += p * wAhH * sideHousePl;
        ahAW += p * wAhA;
        ahAPl += p * wAhA * sideHousePl;
      }
      if (hasTotalData) {
        const totHousePl = -(totalGridForBanner[h]?.[a] ?? 0);
        const wOv = ouOverReturn(h, a, ouLine);
        const wUn = 1 - wOv;
        ouOW += p * wOv;
        ouOPl += p * wOv * totHousePl;
        ouUW += p * wUn;
        ouUPl += p * wUn * totHousePl;
      }
    }
  }

  const homeHousePl = hasSideData && ahHW > 0 ? Math.round(ahHPl / ahHW) : 0;
  const awayHousePl = hasSideData && ahAW > 0 ? Math.round(ahAPl / ahAW) : 0;
  const underHousePl = hasTotalData && ouUW > 0 ? Math.round(ouUPl / ouUW) : 0;
  const overHousePl = hasTotalData && ouOW > 0 ? Math.round(ouOPl / ouOW) : 0;

  type RowDef = { id: string; line1: string; line2: string | null; test: (h: number, a: number) => boolean };
  let rowDefs: RowDef[];
  if (ahHome <= -1.75) {
    rowDefs = [
      { id: 'H_3P', line1: `${homeTeam} thắng 3+`, line2: 'Chủ · cách biệt sâu', test: (h, a) => h - a >= 3 },
      { id: 'H_2', line1: `${homeTeam} thắng 2 bàn`, line2: null, test: (h, a) => h - a === 2 },
      { id: 'H_1', line1: `${homeTeam} thắng 1 bàn`, line2: null, test: (h, a) => h - a === 1 },
      { id: 'A_ND', line1: `${awayTeam} không thua`, line2: 'Khách · hòa hoặc thắng', test: (h, a) => a >= h },
    ];
  } else if (ahHome <= 0) {
    rowDefs = [
      { id: 'H_2P', line1: `${homeTeam} thắng 2+`, line2: 'Chủ · cách biệt sâu', test: (h, a) => h - a >= 2 },
      { id: 'H_1', line1: `${homeTeam} thắng 1 bàn`, line2: null, test: (h, a) => h - a === 1 },
      { id: 'DRAW', line1: 'Hòa', line2: null, test: (h, a) => h === a },
      { id: 'A_WIN', line1: `${awayTeam} thắng`, line2: 'Khách · mọi cách biệt', test: (h, a) => a > h },
    ];
  } else if (ahHome < 1.75) {
    rowDefs = [
      { id: 'H_WIN', line1: `${homeTeam} thắng`, line2: 'Chủ · mọi cách biệt', test: (h, a) => h > a },
      { id: 'DRAW', line1: 'Hòa', line2: null, test: (h, a) => h === a },
      { id: 'A_1', line1: `${awayTeam} thắng 1 bàn`, line2: null, test: (h, a) => a - h === 1 },
      { id: 'A_2P', line1: `${awayTeam} thắng 2+`, line2: 'Khách · cách biệt sâu', test: (h, a) => a - h >= 2 },
    ];
  } else {
    rowDefs = [
      { id: 'H_ND', line1: `${homeTeam} không thua`, line2: 'Chủ · hòa hoặc thắng', test: (h, a) => h >= a },
      { id: 'A_1', line1: `${awayTeam} thắng 1 bàn`, line2: null, test: (h, a) => a - h === 1 },
      { id: 'A_2', line1: `${awayTeam} thắng 2 bàn`, line2: null, test: (h, a) => a - h === 2 },
      { id: 'A_3P', line1: `${awayTeam} thắng 3+`, line2: 'Khách · cách biệt sâu', test: (h, a) => a - h >= 3 },
    ];
  }

  type ColDef = { id: string; label: string; test: (h: number, a: number) => boolean };
  let colDefs: ColDef[];
  if (ouLine <= 1.75) {
    colDefs = [
      { id: 'G_0', label: '0 bàn', test: (h, a) => h + a === 0 },
      { id: 'G_1', label: '1 bàn', test: (h, a) => h + a === 1 },
      { id: 'G_2', label: '2 bàn', test: (h, a) => h + a === 2 },
      { id: 'G_3P', label: '3+ bàn', test: (h, a) => h + a >= 3 },
    ];
  } else if (ouLine < 3.0) {
    colDefs = [
      { id: 'G_01', label: '0–1 bàn', test: (h, a) => h + a <= 1 },
      { id: 'G_2', label: '2 bàn', test: (h, a) => h + a === 2 },
      { id: 'G_3', label: '3 bàn', test: (h, a) => h + a === 3 },
      { id: 'G_4P', label: '4+ bàn', test: (h, a) => h + a >= 4 },
    ];
  } else if (ouLine < 4.0) {
    colDefs = [
      { id: 'G_02', label: '≤2 bàn', test: (h, a) => h + a <= 2 },
      { id: 'G_3', label: '3 bàn', test: (h, a) => h + a === 3 },
      { id: 'G_4', label: '4 bàn', test: (h, a) => h + a === 4 },
      { id: 'G_5P', label: '5+ bàn', test: (h, a) => h + a >= 5 },
    ];
  } else {
    colDefs = [
      { id: 'G_03', label: '≤3 bàn', test: (h, a) => h + a <= 3 },
      { id: 'G_4', label: '4 bàn', test: (h, a) => h + a === 4 },
      { id: 'G_5', label: '5 bàn', test: (h, a) => h + a === 5 },
      { id: 'G_6P', label: '6+ bàn', test: (h, a) => h + a >= 6 },
    ];
  }

  const rows: SoccerGrid4x4RowSpec[] = rowDefs.map((r) => ({
    id: r.id,
    line1: r.line1,
    line2: r.line2,
    isActual: actualScore !== null && r.test(ahAct, aaAct),
  }));
  const cols: SoccerGrid4x4ColSpec[] = colDefs.map((c) => ({
    id: c.id,
    label: c.label,
    isActual: actualScore !== null && c.test(ahAct, aaAct),
  }));

  let maxAbsHousePl = 1;
  const cells: SoccerGrid4x4Cell[][] = rowDefs.map((rd) =>
    colDefs.map((cd) => {
      let validCount = 0;
      let pSum = 0;
      let wHousePl = 0;
      for (let h = 0; h < 10; h++) {
        for (let a = 0; a < 10; a++) {
          if (!rd.test(h, a) || !cd.test(h, a)) continue;
          validCount++;
          const p = probGrid10[h]?.[a] ?? 0;
          const hPl = -(plGrid10[h]?.[a] ?? 0);
          pSum += p;
          wHousePl += p * hPl;
        }
      }
      if (validCount === 0) {
        return {
          rowId: rd.id,
          colId: cd.id,
          valid: false,
          housePl: 0,
          takerPl: 0,
          probPct: 0,
          isDream: false,
          isNightmare: false,
          isActual: false,
        };
      }
      const housePl = pSum > 0 ? Math.round(wHousePl / pSum) : 0;
      if (Math.abs(housePl) > maxAbsHousePl) maxAbsHousePl = Math.abs(housePl);
      return {
        rowId: rd.id,
        colId: cd.id,
        valid: true,
        housePl,
        takerPl: -housePl,
        probPct: Number((pSum * 100).toFixed(1)),
        isDream: false,
        isNightmare: false,
        isActual: actualScore !== null && rd.test(ahAct, aaAct) && cd.test(ahAct, aaAct),
      };
    })
  );

  const allValid = cells.flat().filter((c) => c.valid);
  const eligible = allValid.filter((c) => c.probPct >= 3.0);
  const tagPool = eligible.length >= 2 ? eligible : allValid;
  if (tagPool.length > 0) {
    const maxPl = Math.max(...tagPool.map((c) => c.housePl));
    const minPl = Math.min(...tagPool.map((c) => c.housePl));
    if (maxPl > 0) {
      const best = tagPool.find((c) => c.housePl === maxPl);
      if (best) best.isDream = true;
    }
    if (minPl < 0) {
      const worst = tagPool.find((c) => c.housePl === minPl);
      if (worst) worst.isNightmare = true;
    }
  }

  const underMaxGoals = Math.floor(ouLine - 0.01);
  const overMinGoals = Math.ceil(ouLine + 0.01);
  const underLabel = `Nếu tổng ≤ ${underMaxGoals} bàn (Xỉu ${ouLine})`;
  const overLabel = `Nếu tổng ≥ ${overMinGoals} bàn (Tài ${ouLine})`;

  const houseFavTotalSide: 'UNDER' | 'OVER' | 'EVEN' =
    !hasTotalData || Math.abs(underHousePl - overHousePl) < 50
      ? 'EVEN'
      : underHousePl >= overHousePl
      ? 'UNDER'
      : 'OVER';
  const houseFavTotalText = !hasTotalData
    ? 'Chưa đủ dữ liệu Tổng'
    : houseFavTotalSide === 'UNDER'
    ? `Xỉu ${ouLine} (≤ ${underMaxGoals} bàn)`
    : houseFavTotalSide === 'OVER'
    ? `Tài ${ouLine} (≥ ${overMinGoals} bàn)`
    : 'Cân bằng';

  const homeLabel = `${homeTeam} ${fmtAhLine(ahHome)}`;
  const awayLabel = `${awayTeam} ${fmtAhLine(-ahHome)}`;
  const houseFavAhSide: 'HOME' | 'AWAY' | 'EVEN' =
    !hasSideData || Math.abs(homeHousePl - awayHousePl) < 50
      ? 'EVEN'
      : homeHousePl >= awayHousePl
      ? 'HOME'
      : 'AWAY';
  const houseFavAhText = !hasSideData
    ? 'Chưa đủ dữ liệu Chấp'
    : houseFavAhSide === 'HOME'
    ? homeLabel
    : houseFavAhSide === 'AWAY'
    ? awayLabel
    : 'Cân bằng';

  const bigSidePct = hasSideData && flowHint ? (flowHint.bigMoneyHomePct ?? flowHint.sideHomePct) : 50;
  const totalOverPct = hasTotalData && flowHint ? flowHint.totalOverPct : 50;

  let playerAhText = 'Chưa rõ hướng';
  let playerAhBadge: 'TIEN_DAY_KEO' | 'KEO_NGUOC_TIEN' | 'NONE' = 'NONE';
  let playerAhSide: 'HOME' | 'AWAY' | null = null;

  if (hasSideData) {
    if (bfSignals?.sideBackDrivenSide) {
      playerAhSide = bfSignals.sideBackDrivenSide;
      playerAhText = playerAhSide === 'HOME' ? homeLabel : awayLabel;
      playerAhBadge = 'TIEN_DAY_KEO';
    } else if (bfSignals?.sideReverseMove && houseFavAhSide !== 'EVEN') {
      playerAhSide = houseFavAhSide;
      playerAhText = houseFavAhSide === 'HOME' ? homeLabel : awayLabel;
      playerAhBadge = 'KEO_NGUOC_TIEN';
    } else if (bigSidePct >= 58) {
      playerAhText = homeLabel;
      playerAhSide = 'HOME';
      if (bigSidePct >= 63) playerAhBadge = 'TIEN_DAY_KEO';
    } else if (bigSidePct <= 42) {
      playerAhText = awayLabel;
      playerAhSide = 'AWAY';
      if (bigSidePct <= 37) playerAhBadge = 'TIEN_DAY_KEO';
    }
  }

  let playerTotText = 'Chưa rõ hướng';
  let playerTotBadge: 'TIEN_DAY_KEO' | 'KEO_NGUOC_TIEN' | 'NONE' = 'NONE';
  if (hasTotalData) {
    if (bfSignals?.totalBackDrivenSide) {
      playerTotText = bfSignals.totalBackDrivenSide === 'OVER' ? `Tài ${ouLine}` : `Xỉu ${ouLine}`;
      playerTotBadge = 'TIEN_DAY_KEO';
    } else if (bfSignals?.totalReverseMove && houseFavTotalSide !== 'EVEN') {
      playerTotText = houseFavTotalSide === 'OVER' ? `Tài ${ouLine}` : `Xỉu ${ouLine}`;
      playerTotBadge = 'KEO_NGUOC_TIEN';
    } else if (totalOverPct >= 58) {
      playerTotText = `Tài ${ouLine}`;
      if (totalOverPct >= 63) playerTotBadge = 'TIEN_DAY_KEO';
    } else if (totalOverPct <= 42) {
      playerTotText = `Xỉu ${ouLine}`;
      if (totalOverPct <= 37) playerTotBadge = 'TIEN_DAY_KEO';
    }
  }

  let houseAhBadge: 'LOI_THE' | 'CHIU_RUI_RO' | 'NONE' = 'NONE';
  if (hasSideData && houseFavAhSide !== 'EVEN' && playerAhBadge !== 'NONE' && playerAhSide !== null) {
    houseAhBadge = houseFavAhSide === playerAhSide ? 'LOI_THE' : 'CHIU_RUI_RO';
  }

  return {
    ahHome,
    ouLine,
    topBanner: {
      hasData: hasTotalData,
      underLabel,
      underHousePl,
      overLabel,
      overHousePl,
      houseFavTotalSide,
      houseFavTotalText,
    },
    bottomBanner: {
      hasData: hasSideData,
      homeLabel,
      homeHousePl,
      awayLabel,
      awayHousePl,
      houseFavAhSide,
      houseFavAhText,
    },
    headerBoxes: {
      houseAhText: houseFavAhText,
      houseAhBadge,
      houseTotText: houseFavTotalText,
      playerAhText,
      playerAhBadge,
      playerTotText,
      playerTotBadge,
    },
    rows,
    cols,
    cells,
    maxAbsHousePl,
  };
}
