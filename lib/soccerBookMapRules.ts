// ============================================================================
// SIR HANDICAP · SOCCER BOOK MAP RULES & VETO ENGINE (v1.0)
// Server-only: Không để lộ tên nguồn (Polymarket/Kalshi/Betfair/Pinnacle) ra UI công khai.
// ============================================================================

export type SoccerPickMarket = 'AH' | 'OU';
export type SoccerPickSide = 'HOME' | 'AWAY' | 'OVER' | 'UNDER';
export type SoccerVerdict = 'CAO' | 'THAP' | 'BO_QUA';
export type SoccerCoverOutcome = 'WIN' | 'HALF_WIN' | 'PUSH' | 'HALF_LOSS' | 'LOSS';
export type SoccerFlowType = 'BACK_DRIVEN' | 'LAY_DRIVEN' | 'NEUTRAL' | 'ANOMALY_DROP';

export interface SoccerTier1Input {
  /** Kết quả định lượng Tầng 1 (từ soccerFormula.ts / admin duyệt) */
  status: 'PASS' | 'PASS_LONG' | 'SKIP';
  /** Cửa Tầng 1 ủng hộ */
  side: SoccerPickSide | null;
  /** Fair AH đội chủ nhà (ví dụ -0.75) nếu xét kèo chấp */
  fairAhHome?: number | null;
  /** Xác suất Over 2.5 hoặc mức O/U ước tính nếu xét Tài/Xỉu */
  modelOuEdgePct?: number | null;
  /** Kiểm tra đội hình ra sân lúc T-60 */
  lineupStatus: 'CONFIRMED_OK' | 'KEY_OUT_AGAINST' | 'PENDING';
}

export interface SoccerGridCellExposure {
  /** Nhãn nội bộ ô, vd: "H_WIN_1|G3" */
  cellId: string;
  /** Xác suất ô từ mô hình 10x10 (0..1) */
  prob: number;
  /** Lời/Lỗ dự kiến của Chị cái tại ô này (USD; >0 là Chị cái lời) */
  housePlUsd: number;
  /** Kết quả của kèo đang xét nếu trận rơi vào ô này */
  pickOutcome: SoccerCoverOutcome;
  /** Đánh dấu ô thuộc vùng nhạy cảm hàng kẹp (Hòa hoặc cách biệt đúng 1 bàn) */
  isMiddleZone?: boolean;
}

export interface SoccerMarketFlowInput {
  /** Tổng tiền thật trên sàn dự đoán USD (không cộng gộp EUR) */
  realMoneyUsd: number;
  /** Tổng volume trao đổi EUR trên thị trường đối chuẩn (1X2 hoặc O/U) */
  exchangeVolEur: number;
  /** Giải lớn (EPL, UCL, La Liga, Serie A, Bundesliga, Ligue 1) */
  isMajorLeague: boolean;
  /** Mốc kèo mở cửa (AH đội chủ nhà hoặc mốc O/U) */
  openLine: number;
  /** Mốc kèo live đồng bộ Single Source of Truth */
  liveLine: number;
  /** Giá decimal mở cửa của cửa đang xét */
  openPriceForPick: number;
  /** Giá decimal live của cửa đang xét */
  livePriceForPick: number;
  /** Hướng dòng tiền nổi bật nhất gần đây theo cửa đang xét */
  flowAgainstPick: boolean;
  flowType: SoccerFlowType;
  /** Có nhịp kéo giá quay ngược ủng hộ cửa chọn trong khung T-60 -> T-15 */
  buybackForPick: boolean;
  /** Số phút còn lại trước giờ bóng lăn */
  minsToKo: number;
}

export interface SoccerCardEvalInput {
  market: SoccerPickMarket;
  pickSide: SoccerPickSide;
  tier1: SoccerTier1Input;
  cells: SoccerGridCellExposure[];
  flow: SoccerMarketFlowInput;
}

export interface SoccerCardEvalResult {
  verdict: SoccerVerdict;
  stakeUnits: 1.0 | 0.5 | 0;
  vetoes: string[];
  greens: string[];
  metrics: {
    houseCoverEvUsd: number;
    greenCellRatio: number;
    middleConcentrationPct: number;
    lineShiftAgainstPick: number;
    priceShiftAgainstPick: number;
  };
  /** Nhãn hiển thị sạch cho khách/VIP (tuyệt đối không chứa tên sàn/nguồn) */
  publicReasonVi: string;
}

export const SOCCER_RULE_CONFIG = {
  MIN_REAL_MONEY_USD: 5000,
  MIN_EXCHANGE_EUR_MAJOR: 25000,
  MIN_EXCHANGE_EUR_MINOR: 10000,
  MIN_AH_EDGE_GOALS: 0.25,
  MAX_SINGLE_CELL_CONCENTRATION: 0.65,
  MIN_GREEN_CELL_RATIO_PASS: 0.5,
  MIN_GREEN_CELL_RATIO_STRONG: 0.65,
  STEAM_LINE_SHIFT_AGAINST: 0.25,
  STEAM_PRICE_SHIFT_AGAINST: 0.12,
  FROZEN_PRICE_TOLERANCE: 0.04,
} as const;

/** Tính độ dịch kèo ngược hướng cửa đang chọn (>0 là kèo chạy bất lợi cho ta) */
function calcLineShiftAgainst(
  market: SoccerPickMarket,
  side: SoccerPickSide,
  openLine: number,
  liveLine: number
): number {
  const delta = liveLine - openLine;
  if (market === 'AH') {
    // AH tính theo đội chủ nhà: Home -0.5 -> -0.25 (delta = +0.25) là bất lợi cho HOME (thị trường đẩy AWAY)
    return side === 'HOME' ? delta : -delta;
  }
  // O/U: mốc 2.5 -> 2.25 (delta = -0.25) là thị trường đẩy UNDER (bất lợi cho OVER)
  return side === 'OVER' ? -delta : delta;
}

export function evaluateSoccerBookMapCard(
  input: SoccerCardEvalInput
): SoccerCardEvalResult {
  const { market, pickSide, tier1, cells, flow } = input;
  const vetoes: string[] = [];
  const greens: string[] = [];

  // Khóa cứng Pregame: không bao giờ đánh giá lại sau khi bóng lăn
  if (flow.minsToKo <= 0) {
    vetoes.push('PREGAME_LOCK: Trận đã tới hoặc quá giờ bóng lăn.');
  }

  // ── S1: Sàn thanh khoản thật ──────────────────────────────────────────────
  const minEur = flow.isMajorLeague
    ? SOCCER_RULE_CONFIG.MIN_EXCHANGE_EUR_MAJOR
    : SOCCER_RULE_CONFIG.MIN_EXCHANGE_EUR_MINOR;

  if (flow.realMoneyUsd < SOCCER_RULE_CONFIG.MIN_REAL_MONEY_USD) {
    vetoes.push(`S1: Thanh khoản bản đồ vị thế quá mỏng ($${Math.round(flow.realMoneyUsd)} < $${SOCCER_RULE_CONFIG.MIN_REAL_MONEY_USD}).`);
  }
  if (flow.exchangeVolEur < minEur) {
    vetoes.push(`S1: Khối lượng thị trường đối chuẩn chưa đạt sàn (€${Math.round(flow.exchangeVolEur)} < €${minEur}).`);
  }

  // ── V1: Phủ quyết Tầng 1 & Lineup T-60 ────────────────────────────────────
  if (tier1.status === 'SKIP' || tier1.side !== pickSide) {
    vetoes.push('V1: Tầng 1 định lượng không ủng hộ hoặc đã chốt SKIP.');
  }
  if (tier1.lineupStatus === 'KEY_OUT_AGAINST') {
    vetoes.push('V1: Đội hình ra sân T-60 mất trụ cột gây bất lợi trực tiếp cho cửa chọn.');
  }
  if (market === 'AH' && typeof tier1.fairAhHome === 'number') {
    // Lợi thế AH: chọn HOME muốn liveLine > fairAhHome (vd fair -0.75, live -0.5 -> edge +0.25)
    const ahEdge =
      pickSide === 'HOME'
        ? flow.liveLine - tier1.fairAhHome
        : tier1.fairAhHome - flow.liveLine;
    if (ahEdge < SOCCER_RULE_CONFIG.MIN_AH_EDGE_GOALS) {
      vetoes.push(`V1: Biên lợi thế Fair AH (${ahEdge.toFixed(2)}) chưa đạt ngưỡng tối thiểu 0.25 trái.`);
    } else {
      greens.push(`Tầng 1 đạt biên lợi thế kèo chấp +${ahEdge.toFixed(2)} trái.`);
    }
  }

  // ── Tính chỉ số lưới 4x4 cho vùng cửa chọn ────────────────────────────────
  const coverCells = cells.filter(
    (c) => c.pickOutcome === 'WIN' || c.pickOutcome === 'HALF_WIN'
  );
  let probWeightSum = 0;
  let weightedHousePl = 0;
  let positivePlSum = 0;
  let maxSinglePositivePl = 0;
  let greenCellsCount = 0;

  for (const c of coverCells) {
    const weight = c.pickOutcome === 'WIN' ? c.prob : c.prob * 0.5;
    probWeightSum += weight;
    weightedHousePl += c.housePlUsd * weight;
    if (c.housePlUsd > 0) {
      greenCellsCount++;
      positivePlSum += c.housePlUsd;
      if (c.housePlUsd > maxSinglePositivePl) {
        maxSinglePositivePl = c.housePlUsd;
      }
    }
  }

  const houseCoverEvUsd = probWeightSum > 0 ? weightedHousePl / probWeightSum : 0;
  const greenCellRatio = coverCells.length > 0 ? greenCellsCount / coverCells.length : 0;
  const middleConcentrationPct =
    positivePlSum > 0 ? maxSinglePositivePl / positivePlSum : 1;

  // ── V2: Ngược Chị cái tổng hợp ────────────────────────────────────────────
  if (houseCoverEvUsd <= 0) {
    vetoes.push(`V2: Vị thế tổng hợp không thuận chiều ở cửa chọn (EV Chị cái ${Math.round(houseCoverEvUsd)} USD).`);
  } else {
    greens.push('Vị thế tổng hợp đồng thuận xanh ở cửa chọn.');
  }

  // ── V3: Bẫy hàng kẹp (Middle Illusion) ────────────────────────────────────
  if (
    houseCoverEvUsd > 0 &&
    middleConcentrationPct > SOCCER_RULE_CONFIG.MAX_SINGLE_CELL_CONCENTRATION &&
    greenCellRatio < SOCCER_RULE_CONFIG.MIN_GREEN_CELL_RATIO_PASS
  ) {
    vetoes.push(
      `V3: Bẫy hàng kẹp — ${(middleConcentrationPct * 100).toFixed(0)}% lãi dồn vào 1 ô đơn, chỉ ${Math.round(greenCellRatio * 100)}% số ô xanh.`
    );
  } else if (greenCellRatio >= SOCCER_RULE_CONFIG.MIN_GREEN_CELL_RATIO_STRONG) {
    greens.push(`Phủ xanh đồng đều ${Math.round(greenCellRatio * 100)}% các kịch bản cửa chọn (không dính bẫy hàng kẹp).`);
  }

  // ── V4: Chặn bắt dao rơi (Steam ngược) ────────────────────────────────────
  const lineShiftAgainst = calcLineShiftAgainst(
    market,
    pickSide,
    flow.openLine,
    flow.liveLine
  );
  // Giá decimal tăng lên (vd 1.85 -> 2.00) nghĩa là thị trường đang bán tháo/đẩy ngược cửa ta chọn
  const priceShiftAgainst = flow.livePriceForPick - flow.openPriceForPick;

  const isHeavySteamAgainst =
    flow.flowAgainstPick &&
    flow.flowType === 'BACK_DRIVEN' &&
    (lineShiftAgainst >= SOCCER_RULE_CONFIG.STEAM_LINE_SHIFT_AGAINST ||
      priceShiftAgainst >= SOCCER_RULE_CONFIG.STEAM_PRICE_SHIFT_AGAINST);

  if (isHeavySteamAgainst) {
    vetoes.push(
      `V4: Cổng bắt dao rơi — Dòng tiền đẩy mạnh ngược chiều (lệch mốc ${lineShiftAgainst.toFixed(2)}, giá trôi +${priceShiftAgainst.toFixed(2)}).`
    );
  }

  // ── V5: Xác nhận Đứng kèo (Frozen Line) hoặc Buyback sát giờ ──────────────
  const isFrozenLine =
    Math.abs(lineShiftAgainst) < 0.01 &&
    Math.abs(priceShiftAgainst) <= SOCCER_RULE_CONFIG.FROZEN_PRICE_TOLERANCE;

  const hasStrongConfirm =
    (isFrozenLine || (flow.buybackForPick && flow.minsToKo <= 60)) &&
    greenCellRatio >= SOCCER_RULE_CONFIG.MIN_GREEN_CELL_RATIO_STRONG &&
    tier1.status === 'PASS' &&
    tier1.lineupStatus === 'CONFIRMED_OK';

  if (isFrozenLine) {
    greens.push('Mốc kèo đứng cứng (Frozen Line), không bị dòng tiền đại chúng bẻ giá.');
  }
  if (flow.buybackForPick && flow.minsToKo <= 60) {
    greens.push('Có nhịp Buyback đồng thuận cửa chọn trong khung sát giờ bóng lăn.');
  }

  // ── Chốt kết luận cuối ────────────────────────────────────────────────────
  let verdict: SoccerVerdict = 'BO_QUA';
  let stakeUnits: 1.0 | 0.5 | 0 = 0;
  let publicReasonVi = 'Bỏ qua do chưa đủ điều kiện đồng thuận mô hình và bản đồ vị thế.';

  if (vetoes.length === 0) {
    if (hasStrongConfirm) {
      verdict = 'CAO';
      stakeUnits = 1.0;
      publicReasonVi =
        'Định lượng độc lập, đội hình T-60 và bản đồ vị thế phủ xanh đồng đều, kèo giữ giá tốt.';
    } else {
      verdict = 'THAP';
      stakeUnits = 0.5;
      publicReasonVi =
        'Đạt đủ tiêu chuẩn an toàn mô hình và vị thế; vào mức thăm dò 0.5u do chưa có nhịp xác nhận mạnh sát giờ.';
    }
  }

  return {
    verdict,
    stakeUnits,
    vetoes,
    greens,
    metrics: {
      houseCoverEvUsd: Math.round(houseCoverEvUsd),
      greenCellRatio: Number(greenCellRatio.toFixed(3)),
      middleConcentrationPct: Number(middleConcentrationPct.toFixed(3)),
      lineShiftAgainstPick: Number(lineShiftAgainst.toFixed(2)),
      priceShiftAgainstPick: Number(priceShiftAgainst.toFixed(3)),
    },
    publicReasonVi,
  };
}
