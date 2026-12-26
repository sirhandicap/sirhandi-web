// ============================================================================
// SIR HANDICAP · TỔNG HỢP GỢI Ý HƯỚNG ĐI BÓNG ĐÁ CHO VIP (1 THẺ DUY NHẤT)
// Kết hợp Tầng 1 (soccer_eval) làm xương sống + Tầng 2 (Book Map O/U) làm bộ lọc.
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
  /** True khi trục Tổng bàn thực sự có chênh lệch đủ lớn (tránh nhiễu thanh khoản mỏng) */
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
    if (side === 'HOME') return rowId === 'H_3P' || rowId === 'H_2P' || rowId === 'H_2' || rowId === 'H_1';
    return rowId === 'DRAW' || rowId === 'A_WIN' || rowId === 'A_ND';
  }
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
  // 1) LỌC NHIỄU TRỤC TỔNG BÀN (nâng sàn tối thiểu $8,000 để tránh lệch nhỏ $2K-$3K gây xung đột giả)
  // ============================================================================
  const ouDiff = Math.abs((tb.underHousePl || 0) - (tb.overHousePl || 0));
  const ouNoiseFloor = Math.max(8000, totalStakeUsd * 0.015);
  const ouIsMeaningful = Boolean(tb.hasData && ouDiff >= ouNoiseFloor && tb.houseFavTotalSide !== 'EVEN');

  // ============================================================================
  // 2) TỔNG HỢP KÈO CHẤP (giữ nội bộ cho tương thích ngược)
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

    const bigMoneyHome = flowBars ? flowBars.bigMoneyHomePct : 50;
    const bigMoneyForPick = houseSide === 'HOME' ? bigMoneyHome : 100 - bigMoneyHome;
    const crowdHome = flowBars ? flowBars.sideHomePct : 50;
    const crowdAgainstPick = houseSide === 'HOME' ? 100 - crowdHome : crowdHome;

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
    const isBigMoneyOpposing = bigMoneyForPick <= 40;
    const isTier1Opposing = tier1Edge !== null && tier1Edge <= -0.2;
    const isTier1Supporting = tier1Edge !== null && tier1Edge >= 0.1;
    const hasBrightConfirm =
      hb.houseAhBadge === 'LOI_THE' ||
      hb.playerAhBadge === 'TIEN_DAY_KEO' ||
      hb.playerAhBadge === 'KEO_NGUOC_TIEN';

    if (!isChiuRuiRo && !isBigMoneyOpposing && !isMiddleTrap && !isTier1Opposing) {
      if (hasTier1Eval && isTier1Supporting && greenRatio >= 0.7 && hasBrightConfirm && bigMoneyForPick >= 52 && totalStakeUsd >= 50000) {
        ahRec = {
          level: 'HIGH',
          pickLabel,
          reasonVi: `Chuyên môn độc lập, kịch bản Chị cái phủ xanh đồng đều và nhịp tiền lớn cùng đồng thuận${crowdAgainstPick >= 58 ? ' và ngược hướng số đông.' : '.'}`,
        };
      } else if (hasTier1Eval && greenRatio >= 0.65 && totalStakeUsd >= 25000) {
        ahRec = {
          level: 'LOW',
          pickLabel,
          reasonVi: 'Chuyên môn và vị thế Chị cái đồng thuận.',
        };
      }
    }
  }

  // ============================================================================
  // 3) TỔNG HỢP TỔNG BÀN THẮNG (O/U) — LẤY TẦNG 1 LÀM XƯƠNG SỐNG CHÍNH
  // ============================================================================
  let ouRec: VipAxisRecommendation = {
    level: 'SKIP',
    pickLabel: 'Bỏ qua',
    reasonVi: ouIsMeaningful
      ? 'Chưa có sự đồng thuận rõ giữa chuyên môn bàn thắng và vị thế thị trường.'
      : 'Chuyên môn chưa đạt chuẩn bàn thắng và vị thế trục Tổng đang cân bằng.',
  };

  const o25Verdict = soccerEval?.o25_verdict ?? null;
  const houseOuSide = ouIsMeaningful ? tb.houseFavTotalSide : 'EVEN';
  const overPct = flowBars ? flowBars.totalOverPct : 50;
  const playerPushesOver = hb.playerTotBadge === 'TIEN_DAY_KEO' && hb.playerTotText.includes('Tài');
  const playerPushesUnder = hb.playerTotBadge === 'TIEN_DAY_KEO' && hb.playerTotText.includes('Xỉu');

  // Nếu mốc thị trường cao (>= 2.75 như 3.0 / 3.25), neo gợi ý Tài về mốc chuẩn 2.5 để khớp đúng bộ lọc Tầng 1
  const overPickLabel = ouLine >= 2.75 ? 'Tài 2.5' : `Tài ${ouLine}`;
  const underPickLabel = `Xỉu ${ouLine}`;

  if (o25Verdict === 'PASS') {
    if (houseOuSide === 'OVER') {
      ouRec = {
        level: 'HIGH',
        pickLabel: overPickLabel,
        reasonVi:
          ouLine >= 2.75
            ? `Đánh giá chuyên môn đạt chuẩn bàn thắng cao và đồng thuận với vị thế Chị cái (ưu tiên mốc an toàn ${overPickLabel} thay vì đuổi mốc ${ouLine}).`
            : 'Đánh giá chuyên môn đạt chuẩn bàn thắng cao và đồng thuận hoàn toàn với vị thế Chị cái.',
      };
    } else if (houseOuSide === 'EVEN') {
      ouRec = {
        level: 'LOW',
        pickLabel: overPickLabel,
        reasonVi:
          ouLine >= 2.75
            ? `Đánh giá chuyên môn đạt chuẩn bàn thắng cao; vị thế Chị cái trục Tổng đang cân bằng (ưu tiên mốc ${overPickLabel}).`
            : 'Đánh giá chuyên môn đạt chuẩn bàn thắng cao; vị thế Chị cái trục Tổng đang cân bằng, không cản chiều.',
      };
    } else {
      ouRec = {
        level: 'SKIP',
        pickLabel: 'Bỏ qua',
        reasonVi: 'Chuyên môn nghiêng bàn thắng nhưng vị thế Chị cái đang phòng thủ mạnh cửa Xỉu, tránh xung đột.',
      };
    }
  } else if (o25Verdict === 'PASS LỎNG') {
    if (houseOuSide === 'OVER' && !playerPushesUnder) {
      ouRec = {
        level: 'LOW',
        pickLabel: overPickLabel,
        reasonVi: 'Chuyên môn nghiêng nhẹ bàn thắng và có thêm hậu thuẫn từ vị thế Chị cái cửa Tài.',
      };
    } else if (houseOuSide === 'EVEN' && overPct >= 40 && !playerPushesUnder) {
      ouRec = {
        level: 'LOW',
        pickLabel: overPickLabel,
        reasonVi: 'Chuyên môn nghiêng nhẹ bàn thắng và dòng tiền trục Tổng không chống chiều.',
      };
    } else {
      ouRec = {
        level: 'SKIP',
        pickLabel: 'Bỏ qua',
        reasonVi: 'Chuyên môn chỉ ở mức cân nhắc nhẹ trong khi thị trường đang nghiêng về cửa Xỉu.',
      };
    }
  } else if (o25Verdict === 'SKIP') {
    if (houseOuSide === 'UNDER' && !playerPushesOver && overPct <= 55) {
      ouRec = {
        level: 'LOW',
        pickLabel: underPickLabel,
        reasonVi: 'Chuyên môn không ủng hộ kịch bản nhiều bàn và vị thế Chị cái đồng pha cửa Xỉu.',
      };
    } else {
      ouRec = {
        level: 'SKIP',
        pickLabel: 'Bỏ qua',
        reasonVi: 'Chuyên môn chưa đạt chuẩn bàn thắng và vị thế trục Tổng đang cân bằng.',
      };
    }
  } else if (!hasTier1Eval && houseOuSide !== 'EVEN') {
    const label = houseOuSide === 'OVER' ? overPickLabel : underPickLabel;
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
