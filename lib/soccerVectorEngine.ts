/**
 * Soccer 10x10 Score Vector Engine (Phase 2 Prototype / Weekend Replay)
 * Implements 3 core principles:
 *   1. Exchange = zero-sum: compute exact Taker P/L (Maker is exact mirror -P/L).
 *   2. Every order / market is a 10x10 score payoff vector (0..9 goals each side,
 *      never truncated at 6). Supports 1X2, O/U (half & integer), BTTS, AH/Spread, DNB,
 *      and YES/NO + BUY/SELL net position accounting:
 *        P/L(h,a) = netSharesE * W(h,a) + netSharesNotE * (1 - W(h,a)) + netCash
 *   3. Sources NEVER summed in dollars: Polymarket & Kalshi stay strictly separate.
 */

export type ScoreGrid10 = number[][]; // 10x10 [h][a]

export type ParsedMarketKind = '1X2' | 'OU' | 'BTTS' | 'AH' | 'DNB';

export interface ParsedMarketSpec {
  id: string;
  title: string;
  kind: ParsedMarketKind;
  /** For 1X2: 'H'|'X'|'A'; OU: 'O'|'U'; BTTS: 'YES'; AH: 'H'|'A'; DNB: 'H'|'A' */
  target: string;
  /** Line for OU (e.g. 2.5) or AH (e.g. -1.5 for target team) */
  line: number | null;
  /** True if market outcome_index=0 / YES corresponds to the target event */
  yesIsTarget: boolean;
  /** Closing pregame implied prob of YES (0..1) inferred from last pregame trades */
  closingProb: number | null;
  /** Raw volume (USD) of pregame trades */
  pregameVolumeUsd: number;
  /** Net YES shares (BUY YES - SELL YES) */
  netYesShares: number;
  /** Net NO shares (BUY NO - SELL NO) */
  netNoShares: number;
  /** Net cash flow of taker (SELL proceeds - BUY cost) */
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

export interface HeatmapCell6x6 {
  hIdx: number; // 0..5 (5 = "5+")
  aIdx: number; // 0..5 (5 = "5+")
  hLabel: string;
  aLabel: string;
  probPct: number;
  takerPl: number; // Probability-weighted P/L inside this display bucket
  isActual: boolean;
}

export interface VenueReplaySummary {
  venue: 'Polymarket' | 'Kalshi';
  currency: 'USD';
  hasData: boolean;
  pregameVolumeUsd: number;
  pregameTrades: number;
  liveTradesSkipped: number;
  partial: boolean;
  /** Share of pregame volume by market category (0..100) */
  mixPct: {
    m1x2: number;
    ou: number;
    btts: number;
    other: number;
  };
  /** Concentration risk: largest single wallet (Poly) or single trade (Kalshi) % of total volume */
  maxConcentrationPct: number | null;
  concentrationType: 'wallet' | 'trade';
  concentrationWarn: boolean;
  /** Expected Taker P/L under fitted Dixon-Coles 10x10 distribution */
  expectedTakerPl: number;
  expectedTakerEvPct: number;
  /** Realized Taker P/L at actual 90-minute score (if known) */
  actualTakerPl: number | null;
  /** 1X2 & O/U 2.5 aggregated probability-weighted Taker P/L */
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
  /** Top 3 most painful scenarios for Taker (money entered), filtered to prob >= 0.5% */
  top3PainTaker: ScoreScenarioItem[];
  /** Top 3 best scenarios for Taker, filtered to prob >= 0.5% */
  top3BestTaker: ScoreScenarioItem[];
  /** 6x6 display heatmap (0..4, 5+) aggregated cleanly from full 10x10 grid */
  heatmap6x6: HeatmapCell6x6[][];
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
  sourceNote: string;
}

const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320, 362880];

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

/**
 * Fits a 10x10 Dixon-Coles score distribution to target pregame closing 1X2 & optional O/U 2.5 probs.
 */
export function fitDixonColes10(
  target1x2: { h: number; x: number; a: number } | null,
  targetO25: number | null,
  sourceNote: string
): DixonColesFit {
  // Normalize target 1X2 if present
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

  // Coarse grid search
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

  // Coordinate refinement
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
  return {
    lambdaHome: Number(bestLh.toFixed(2)),
    lambdaAway: Number(bestLa.toFixed(2)),
    rho: Number(bestRho.toFixed(3)),
    probGrid10,
    pH: sum.pH,
    pX: sum.pX,
    pA: sum.pA,
    pO25: sum.pO25,
    sourceNote,
  };
}

/**
 * Evaluates event payout W(h, a) in [0, 1] for a given market specification at score (h, a).
 * Binary exchange markets resolve strictly to 1 (win) or 0 (loss); integer/quarter lines support push (0.5).
 */
export function evalMarketEventPayoff(m: ParsedMarketSpec, h: number, a: number): number {
  let raw = 0;
  if (m.kind === '1X2') {
    if (m.target === 'H') raw = h > a ? 1 : 0;
    else if (m.target === 'X') raw = h === a ? 1 : 0;
    else if (m.target === 'A') raw = h < a ? 1 : 0;
  } else if (m.kind === 'OU') {
    const ln = m.line ?? 2.5;
    const tot = h + a;
    if (m.target === 'O') raw = tot > ln ? 1 : tot === ln ? 0.5 : 0;
    else raw = tot < ln ? 1 : tot === ln ? 0.5 : 0;
  } else if (m.kind === 'BTTS') {
    raw = h >= 1 && a >= 1 ? 1 : 0;
  } else if (m.kind === 'DNB') {
    if (h === a) raw = 0.5;
    else raw = m.target === 'H' ? (h > a ? 1 : 0) : (h < a ? 1 : 0);
  } else if (m.kind === 'AH') {
    const ln = m.line ?? 0;
    const diff = m.target === 'H' ? (h + ln - a) : (a + ln - h);
    if (diff > 0.251) raw = 1;
    else if (Math.abs(diff - 0.25) < 0.01) raw = 0.75;
    else if (Math.abs(diff) < 0.01) raw = 0.5;
    else if (Math.abs(diff + 0.25) < 0.01) raw = 0.25;
    else raw = 0;
  }
  return m.yesIsTarget ? raw : (1 - raw);
}

/**
 * Computes full 10x10 Taker P/L vector & summary statistics for a single venue (Polymarket OR Kalshi).
 */
export function buildVenueReplaySummary(
  venue: 'Polymarket' | 'Kalshi',
  markets: ParsedMarketSpec[],
  dc: DixonColesFit,
  actualScore: { home: number; away: number } | null,
  concentration: { maxPct: number | null; type: 'wallet' | 'trade' }
): VenueReplaySummary {
  const plGrid10: ScoreGrid10 = Array.from({ length: 10 }, () => Array(10).fill(0));

  let totalVol = 0;
  let vol1x2 = 0, volOu = 0, volBtts = 0, volOther = 0;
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
    else if (m.kind === 'BTTS') volBtts += m.pregameVolumeUsd;
    else volOther += m.pregameVolumeUsd;

    for (let h = 0; h < 10; h++) {
      for (let a = 0; a < 10; a++) {
        const w = evalMarketEventPayoff(m, h, a);
        const pl = m.netYesShares * w + m.netNoShares * (1 - w) + m.netCashUsd;
        plGrid10[h][a] += pl;
      }
    }
  }

  // Expected Taker P/L + 1X2 / O-U 2.5 aggregates on full 10x10 grid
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

  const top3PainTaker = allScenarios
    .slice()
    .sort((x, y) => x.takerPl - y.takerPl)
    .slice(0, 3);

  const top3BestTaker = allScenarios
    .slice()
    .sort((x, y) => y.takerPl - x.takerPl)
    .slice(0, 3);

  // Aggregate full 10x10 into 6x6 display grid (0, 1, 2, 3, 4, 5+)
  const heatmap6x6: HeatmapCell6x6[][] = [];
  for (let hi = 0; hi < 6; hi++) {
    const row: HeatmapCell6x6[] = [];
    for (let ai = 0; ai < 6; ai++) {
      const hRange = hi < 5 ? [hi] : [5, 6, 7, 8, 9];
      const aRange = ai < 5 ? [ai] : [5, 6, 7, 8, 9];
      let pSum = 0;
      let plWeighted = 0;
      let isActual = false;
      for (const h of hRange) {
        for (const a of aRange) {
          const p = dc.probGrid10[h][a];
          pSum += p;
          plWeighted += p * plGrid10[h][a];
          if (actualScore && Math.min(actualScore.home, 9) === h && Math.min(actualScore.away, 9) === a) {
            isActual = true;
          }
        }
      }
      row.push({
        hIdx: hi,
        aIdx: ai,
        hLabel: hi < 5 ? String(hi) : '5+',
        aLabel: ai < 5 ? String(ai) : '5+',
        probPct: Number((pSum * 100).toFixed(1)),
        takerPl: pSum > 0 ? Math.round(plWeighted / pSum) : 0,
        isActual,
      });
    }
    heatmap6x6.push(row);
  }

  let actualTakerPl: number | null = null;
  if (actualScore && totalVol > 0) {
    const ah = Math.max(0, Math.min(9, actualScore.home));
    const aa = Math.max(0, Math.min(9, actualScore.away));
    actualTakerPl = Math.round(plGrid10[ah][aa]);
  }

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
    heatmap6x6,
    markets,
  };
}
