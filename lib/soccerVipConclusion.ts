// ============================================================================
// SIR HANDICAP · TỔNG HỢP GỢI Ý HƯỚNG ĐI BÓNG ĐÁ CHO VIP (1 THẺ DUY NHẤT)
// Kết hợp Tầng 1 (soccer_eval) + Tầng 2 (Book Map 4x4 & Nhịp tiền lớn).
// Đầu ra hoàn toàn sạch: KHÔNG chứa xG/xGA, Delta, mã quy tắc hay tên sàn.
// ============================================================================

import type { SoccerEvalPublic } from './soccerTypes';
import { fmtAhLine, type SoccerGrid4x4Projection } from './soccerVectorEngine';

export type VipConfidenceLevel = 'HIGH' | 'LOW' | 'SKIP';

export interface VipAxisRecommendation {
  level: VipConfidenceLevel;
  pickLabel: string;
  reasonVi: string;
}

export interface SoccerVipSynthesis {
  ah: VipAxisRecommendation;
  ou: VipAxisRecommendation;
  /** True khi trục Tổng bàn thực sự có chênh lệch đáng kể (không bị nhiễu lẻ vài trăm USD) */
  ouIsMeaningful: boolean;
  hasTier1Eval: boolean;
}

function parseFairAhHomeNum(
  fairAh: string | undefined,
  homeTeam: string,
  awayTeam: string
): number | null {
  if (!fairAh) return null;
  const s = fairAh.trim().toLowerCase();
  if (s.includes('đồng banh') || s.includes('(0)')) return 0;
  const m = s.match(/(-?\d+(?:\.\d+)?)/);
  if (!m) return null;
  const mag = Math.abs(Number(m[1]));
  if (Number.isNaN(mag)) return null;

  const stop = new Set(['fc', 'afc', 'united', 'utd', 'city', 'town', 'club']);
  const tokens = (name: string) =>
    name
      .toLowerCase()
      .split(/[^a-z0-9\u00C0-\u024F]+/)
      .filter((t) => t.length >= 3 && !stop.has(t));

  const hHit = tokens(homeTeam).some((t) => s.includes(t)) || s.includes('đội nhà');
  const aHit = tokens(awayTeam).some((t) => s.includes(t)) || s.includes('đội khách');
  if (hHit && !aHit) return -mag;
  if (aHit && !hHit) return mag;
  return 0;
}

function isRowCoveringSide(
  rowId: string,
  ahHome: number,
  side: 'HOME' | 'AWAY'
): boolean {
  if (ahHome <= 0) {
    // Chủ chấp (hoặc đồng banh): HOME ăn ở H_3P / H_2P / H_2 / H_1; AWAY ăn ở DRAW / A_WIN / A_ND
    if (side === 'HOME') return rowId === 'H_3P' || rowId === 'H_2P' || rowId === 'H_2' || rowId === 'H_1';
    return rowId === 'DRAW' || rowId === 'A_WIN' || rowId === 'A_ND';
  }
  // Khách chấp: AWAY ăn ở A_3P / A_2P / A_2 / A_1; HOME ăn ở DRAW / H_WIN / H_ND
  if (side === 'AWAY') return rowId === 'A_3P' || rowId === 'A_2P' || rowId === 'A_2' || rowId === 'A_1';
  return rowId === 'DRAW' || rowId === 'H_WIN' || rowId === 'H_ND';
}

function isPrimaryWinRow(rowId: string, side: 'HOME' | 'AWAY'): boolean {
  if (side === 'HOME') return rowId === 'H_WIN' || rowId === 'H_ND' || rowId === 'H_2P' || rowId === 'H_3P';
  return rowId === 'A_WIN' || rowId === 'A_ND' || rowId === 'A_2P' || rowId === 'A_3P';
}

export function computeSoccerVipSynthesis(params: {
  homeTeam: string;
  awayTeam: string;
  ahHome: number;
  ouLine: number;
  totalStakeUsd: number;
  grid4: SoccerGrid4x4Projection;
  flowBars?: {
    sideHomePct: number;
    totalOverPct: number;
    bigMoneyHomePct: number;
  } | null;
  soccerEval?: SoccerEvalPublic | null;
}): SoccerVipSynthesis {
  const { homeTeam, awayTeam, ahHome, ouLine, totalStakeUsd, grid4, flowBars, soccerEval } = params;
  const hb = grid4.headerBoxes;
  const tb = grid4.topBanner;
  const bb = grid4.bottomBanner;
  const hasTier1Eval = Boolean(soccerEval);

  // ============================================================================
  // 1) LỌC NHIỄU TRỤC TỔNG BÀN (tránh báo Xỉu/Tài khi chênh lệch quá nhỏ so với thanh khoản)
  // ============================================================================
  const ouDiff = Math.abs((tb.underHousePl || 0) - (tb.overHousePl || 0));
  const ouNoiseFloor = Math.max(5000, totalStakeUsd * 0.015);
  const ouIsMeaningful = Boolean(tb.hasData && ouDiff >= ouNoiseFloor && tb.houseFavTotalSide !== 'EVEN');

  // ============================================================================
  // 2) TỔNG HỢP KÈO CHẤP (AH)
  // ============================================================================
  let ahRec: VipAxisRecommendation = {
    level: 'SKIP',
    pickLabel: 'Bỏ qua',
    reasonVi: 'Chưa đủ độ đồng thuận giữa chuyên môn, vị thế Chị cái và dòng tiền.',
  };

  const houseSide = bb.hasData ? bb.houseFavAhSide : 'EVEN';
  const ahDiff = Math.abs((bb.homeHousePl || 0) - (bb.awayHousePl || 0));
  const ahMeaningful = Boolean(bb.hasData && houseSide !== 'EVEN' && ahDiff >= Math.max(5000, totalStakeUsd * 0.02));

  if (ahMeaningful && (houseSide === 'HOME' || houseSide === 'AWAY')) {
    const pickTeam = houseSide === 'HOME' ? homeTeam : awayTeam;
    const pickLineStr = fmtAhLine(houseSide === 'HOME' ? ahHome : -ahHome);
    const pickLabel = `${pickTeam} ${pickLineStr}`;

    // Kiểm tra phủ xanh lưới 4x4 (chống bẫy hàng kẹp)
    let coverValid = 0;
    let coverGreen = 0;
    let primaryRedCount = 0;
    let totalPosPl = 0;
    let maxSinglePosPl = 0;

    grid4.rows.forEach((row, rIdx) => {
      if (!isRowCoveringSide(row.id, ahHome, houseSide)) return;
      const rowCells = grid4.cells[rIdx] || [];
      for (const cell of rowCells) {
        if (!cell.valid) continue;
        coverValid++;
        if (cell.housePl > 0) {
          coverGreen++;
          totalPosPl += cell.housePl;
          if (cell.housePl > maxSinglePosPl) maxSinglePosPl = cell.housePl;
        } else if (cell.housePl < 0 && isPrimaryWinRow(row.id, houseSide)) {
          primaryRedCount++;
        }
      }
    });

    const greenRatio = coverValid > 0 ? coverGreen / coverValid : 0;
    const concentration = totalPosPl > 0 ? maxSinglePosPl / totalPosPl : 1;
    const isMiddleTrap = primaryRedCount > 0 || (concentration > 0.65 && greenRatio < 0.6);

    // Nhịp tiền lớn theo phía Chị cái chọn
    const bigMoneyHome = flowBars ? flowBars.bigMoneyHomePct : 50;
    const bigMoneyForPick = houseSide === 'HOME' ? bigMoneyHome : 100 - bigMoneyHome;
    const crowdHome = flowBars ? flowBars.sideHomePct : 50;
    const crowdAgainstPick = houseSide === 'HOME' ? 100 - crowdHome : crowdHome;

    // Lợi thế từ Tầng 1 (/admin/soccer) so với mốc live
    let tier1Edge: number | null = null;
    if (soccerEval) {
      if (typeof soccerEval.ah_delta === 'number') {
        const homeRawEdge = soccerEval.ah_delta + ahHome;
        tier1Edge = houseSide === 'HOME' ? homeRawEdge : -homeRawEdge;
      } else {
        const fairH = parseFairAhHomeNum(soccerEval.fair_ah, homeTeam, awayTeam);
        if (fairH !== null) {
          tier1Edge = houseSide === 'HOME' ? ahHome - fairH : fairH - ahHome;
        }
      }
    }

    const isChiuRuiRo = hb.houseAhBadge === 'CHIU_RUI_RO';
    const isBigMoneyOpposing = bigMoneyForPick <= 40; // >=60% ngược chiều
    const isTier1Opposing = tier1Edge !== null && tier1Edge <= -0.2;
    const isTier1Supporting = tier1Edge !== null && tier1Edge >= 0.1;
    const hasBrightConfirm =
      hb.houseAhBadge === 'LOI_THE' ||
      hb.playerAhBadge === 'TIEN_DAY_KEO' ||
      hb.playerAhBadge === 'KEO_NGUOC_TIEN';

    if (isChiuRuiRo) {
      ahRec = {
        level: 'SKIP',
        pickLabel: 'Bỏ qua',
        reasonVi: 'Vị thế Chị cái đang chịu áp lực ngược dòng tiền lớn, tránh bắt dao rơi.',
      };
    } else if (isBigMoneyOpposing) {
      ahRec = {
        level: 'SKIP',
        pickLabel: 'Bỏ qua',
        reasonVi: 'Nhịp tiền lớn đang nghiêng mạnh về phía ngược lại, không đủ an toàn.',
      };
    } else if (isMiddleTrap) {
      ahRec = {
        level: 'SKIP',
        pickLabel: 'Bỏ qua',
        reasonVi: 'Kịch bản xanh không đồng đều giữa các cửa thắng, dễ dính bẫy khe hẹp.',
      };
    } else if (isTier1Opposing) {
      ahRec = {
        level: 'SKIP',
        pickLabel: 'Bỏ qua',
        reasonVi: 'Đánh giá chuyên môn và vị thế thị trường đang ngược chiều nhau.',
      };
    } else if (
      hasTier1Eval &&
      isTier1Supporting &&
      greenRatio >= 0.7 &&
      hasBrightConfirm &&
      bigMoneyForPick >= 52 &&
      totalStakeUsd >= 50000
    ) {
      const crowdNote =
        crowdAgainstPick >= 58
          ? ' và ngược hướng số đông.'
          : '.';
      ahRec = {
        level: 'HIGH',
        pickLabel,
        reasonVi: `Chuyên môn độc lập, kịch bản Chị cái phủ xanh đồng đều và nhịp tiền lớn cùng đồng thuận${crowdNote}`,
      };
    } else if (
      hasTier1Eval &&
      greenRatio >= 0.65 &&
      totalStakeUsd >= 25000
    ) {
      ahRec = {
        level: 'LOW',
        pickLabel,
        reasonVi: isTier1Supporting
          ? 'Chuyên môn và vị thế Chị cái đồng thuận, vào mức thăm dò do thanh khoản hoặc nhịp tiền chưa bứt phá.'
          : 'Vị thế Chị cái phủ xanh tốt và chuyên môn không phản đối, phù hợp mức thăm dò nhẹ.',
      };
    } else if (
      !hasTier1Eval &&
      hb.houseAhBadge === 'LOI_THE' &&
      greenRatio >= 0.75 &&
      bigMoneyForPick >= 55 &&
      totalStakeUsd >= 100000
    ) {
      ahRec = {
        level: 'LOW',
        pickLabel,
        reasonVi: 'Kịch bản Chị cái và nhịp tiền lớn đồng thuận mạnh (đang chờ bổ sung đánh giá chuyên môn).',
      };
    }
  }

  // ============================================================================
  // 3) TỔNG HỢP TỔNG BÀN THẮNG (O/U)
  // ============================================================================
  let ouRec: VipAxisRecommendation = {
    level: 'SKIP',
    pickLabel: 'Bỏ qua',
    reasonVi: ouIsMeaningful
      ? 'Chưa có sự đồng thuận rõ giữa chuyên môn bàn thắng và vị thế thị trường.'
      : 'Vị thế thị trường trục Tổng bàn đang cân bằng, chưa có tín hiệu nổi bật.',
  };

  const o25Verdict = soccerEval?.o25_verdict ?? null;
  const houseOuSide = ouIsMeaningful ? tb.houseFavTotalSide : 'EVEN';
  const playerPushesOver = hb.playerTotBadge === 'TIEN_DAY_KEO' && hb.playerTotText.includes('Tài');
  const playerPushesUnder = hb.playerTotBadge === 'TIEN_DAY_KEO' && hb.playerTotText.includes('Xỉu');

  if (o25Verdict === 'PASS' && ouLine <= 2.75) {
    if (houseOuSide === 'OVER' && !playerPushesUnder) {
      ouRec = {
        level: 'HIGH',
        pickLabel: `Tài ${ouLine}`,
        reasonVi: 'Đánh giá chuyên môn đạt chuẩn bàn thắng cao và đồng thuận hoàn toàn với kịch bản Chị cái.',
      };
    } else if (houseOuSide === 'EVEN' && !playerPushesUnder) {
      ouRec = {
        level: 'LOW',
        pickLabel: `Tài ${ouLine}`,
        reasonVi: 'Đánh giá chuyên môn đạt chuẩn bàn thắng cao; vị thế Chị cái trục Tổng đang cân bằng (không cản chiều).',
      };
    } else {
      ouRec = {
        level: 'SKIP',
        pickLabel: 'Bỏ qua',
        reasonVi: 'Chuyên môn nghiêng bàn thắng nhưng vị thế Chị cái lại phòng thủ cửa Xỉu, tránh xung đột.',
      };
    }
  } else if (o25Verdict === 'PASS LỎNG' && ouLine <= 2.75) {
    if (houseOuSide === 'OVER' && !playerPushesUnder) {
      ouRec = {
        level: 'LOW',
        pickLabel: `Tài ${ouLine}`,
        reasonVi: 'Chuyên môn ở mức cân nhắc nhẹ, có thêm hậu thuẫn từ vị thế Chị cái cửa Tài.',
      };
    }
  } else if (o25Verdict === 'SKIP') {
    if (houseOuSide === 'UNDER' && !playerPushesOver && totalStakeUsd >= 50000) {
      ouRec = {
        level: 'LOW',
        pickLabel: `Xỉu ${ouLine}`,
        reasonVi: 'Chuyên môn không ủng hộ kịch bản nhiều bàn và vị thế Chị cái đồng pha cửa Xỉu.',
      };
    } else {
      ouRec = {
        level: 'SKIP',
        pickLabel: 'Bỏ qua',
        reasonVi: 'Chuyên môn chưa đạt chuẩn bàn thắng và vị thế trục Tổng đang cân bằng.',
      };
    }
  } else if (!hasTier1Eval && houseOuSide !== 'EVEN' && totalStakeUsd >= 100000) {
    const label = houseOuSide === 'OVER' ? `Tài ${ouLine}` : `Xỉu ${ouLine}`;
    const opposing = (houseOuSide === 'OVER' && playerPushesUnder) || (houseOuSide === 'UNDER' && playerPushesOver);
    if (!opposing) {
      ouRec = {
        level: 'LOW',
        pickLabel: label,
        reasonVi: 'Vị thế Chị cái trục Tổng nghiêng rõ một phía (đang chờ bổ sung đánh giá chuyên môn).',
      };
    }
  }

  return {
    ah: ahRec,
    ou: ouRec,
    ouIsMeaningful,
    hasTier1Eval,
  };
}
