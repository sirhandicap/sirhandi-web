// SERVER-ONLY: Không import file này vào bất kỳ Client Component nào.
// Engine chuẩn hóa v2.1 Final (đã kiểm định 217 trận NBA + 42 trận Nguồn B, mở sổ Forward sạch từ 24/12/2026 +07):
// - Tách tuyệt đối Nguồn A (Thị trường chung - Playbook) và Nguồn B (Nhịp tiền lớn - chỉ Chấp/ML).
// - NBA Kèo chấp:
//     1) KEO_NGUOC_TIEN: -2.5 <= move_to_money <= -1.0 & !REPRICING & splitsFresh -> 'Kèo ngược tiền'
//        + PHE CHỊ CÁI chỉ gắn 'Lợi thế' nếu ex_house_sp_side trùng chiều res_side.
//     2) TIEN_DAY_KEO_SP:
//        - Vế PLAYBOOK: move_to_money >= 2.5 & (pb_dom >= 65 || pb_gap >= 5) & splitsFresh
//        - Vế EX_OVERRIDE (ngoại lệ duy nhất): |dSp| >= 4.0 & ex_dir (>=65% Nguồn B) trùng chiều dịch dSp
//        -> 'Tiền đẩy kèo' + PHE CHỊ CÁI gắn 'Chịu rủi ro' (ĐỎ) nếu bảng 4x4 ngược chiều push_side.
// - NBA Tài/Xỉu (thuần Nguồn A + Juice, loại bỏ hoàn toàn flat-total & Nguồn B Over bias):
//     1) DO_DAY_TAI: (dTot <= -2.5 || (splitsFresh && dTot <= -1.0 && tot_money_under >= 60)) && moreJuice(over, under)
//        -> 'Tránh Xỉu [mốc]' · 'Tiền lớn đỡ đáy' (ĐỎ cảnh báo).
//     2) CHAN_DINH_XIU: splitsFresh && (dTot >= 2.5 || (dTot >= 1.0 && tot_money_over >= 60)) && moreJuice(under, over)
//        -> 'Tránh Tài [mốc]' · 'Tiền lớn chặn đỉnh' (ĐỎ cảnh báo).
//     3) TIEN_DAY_TAI: splitsFresh && ((dTot >= 1.0 && tot_money_over >= 60) || (dTot >= 2.5 && tot_money_over >= 55)) && !moreJuice(under, over)
//        -> 'Tài [mốc]' · 'Tiền đẩy kèo' (XANH LÁ).
//     4) TIEN_DAY_XIU: (dTot <= -2.5 || (splitsFresh && dTot <= -1.0 && tot_money_under >= 60)) && !moreJuice(over, under)
//        -> 'Xỉu [mốc]' · 'Tiền đẩy kèo' (XANH LÁ).
//     5) Còn lại -> 'Cân bằng' (không nhãn).
// - PHE CHỊ CÁI hàng Tổng LUÔN để trống nhãn.
import { parsePctNumber } from './format';
import type { FlowStrength, SplitsDirectionSummary, Sport } from './supabase';

export interface MoneyFlowRuleInput {
  sport: Sport;
  spd_open?: number | string | null;
  spd_now?: number | string | null;
  tot_open?: number | string | null;
  tot_now?: number | string | null;
  /** Nguồn A (Thuần Playbook, 0..100) */
  spd_bets_home?: number | string | null;
  spd_money_home?: number | string | null;
  tot_bets_over?: number | string | null;
  tot_money_over?: number | string | null;
  /** 4 cột giá ăn (American odds) Nguồn A */
  spd_home_price?: number | string | null;
  spd_away_price?: number | string | null;
  over_price?: number | string | null;
  under_price?: number | string | null;
  /** Nguồn B (Thuần Sàn đối ứng - CHỈ Chấp/ML) */
  ex_spd_money_home?: number | string | null;
  ex_house_sp_side?: 'HOME' | 'AWAY' | 'EVEN' | string | null;
  /** Cờ chất lượng tiền xử lý Tier 0 */
  flag_repricing?: boolean | null;
  flag_news_flip?: boolean | null;
  splits_age_h?: number | string | null;
  /** Guardrail #1: bỏ qua trận đã bóng lăn nếu không có snapshot trước trận */
  is_live_without_pregame?: boolean;
}

export interface MoneyFlowV21Summary {
  rule_version: 'v2.1';
  sp_signal_code: 'KEO_NGUOC_TIEN' | 'TIEN_DAY_KEO_SP' | 'NFL_RLM' | 'NFL_SHARP' | 'NONE';
  sp_trigger_source: 'PLAYBOOK' | 'EX_OVERRIDE' | 'NONE';
  sp_pick_side: 'HOME' | 'AWAY' | null;
  sp_label: string | null;
  sp_house_badge: 'LOI_THE' | 'CHIU_RUI_RO' | 'NONE';
  tot_signal_code: 'DO_DAY_TAI' | 'CHAN_DINH_XIU' | 'TIEN_DAY_TAI' | 'TIEN_DAY_XIU' | 'NFL_TOTAL' | 'NONE';
  tot_pick_side: 'OVER' | 'UNDER' | 'AVOID_UNDER' | 'AVOID_OVER' | null;
  tot_label: string | null;
  div_ab_flag?: boolean;
  div_ab_pick_side?: 'HOME' | 'AWAY' | null;
}

function parseLineNum(v: number | string | null | undefined): number | null {
  if (v === null || v === undefined || v === '') return null;
  const s = String(v).trim();
  if (!s || s === '—' || s === '-') return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function impProbUs(ml: number | null): number | null {
  if (ml === null || !Number.isFinite(ml) || ml === 0) return null;
  return ml < 0 ? ((-ml) / (-ml + 100)) * 100 : (100 / (ml + 100)) * 100;
}

function moreJuice(priceA: number | null, priceB: number | null): boolean {
  const pA = impProbUs(priceA);
  const pB = impProbUs(priceB);
  if (pA === null || pB === null) return false;
  return pA > pB + 0.01;
}

export function evaluateMoneyFlowRules(
  inp: MoneyFlowRuleInput,
  includeAdminRules: boolean
): SplitsDirectionSummary | null {
  if (inp.sport !== 'NBA' && inp.sport !== 'NFL') return null;

  if (inp.is_live_without_pregame) {
    return includeAdminRules
      ? ({
          spread_side: null,
          spread_strength: 'NEUTRAL',
          total_side: null,
          total_strength: 'NEUTRAL',
          admin_rules: ['Đã bóng lăn (thiếu Pre-game Snapshot — bỏ qua theo Guardrail #1)'],
        } as unknown as SplitsDirectionSummary)
      : null;
  }

  const spdOpen = parseLineNum(inp.spd_open);
  const spdNow = parseLineNum(inp.spd_now);
  const totOpen = parseLineNum(inp.tot_open);
  const totNow = parseLineNum(inp.tot_now);

  const spdBetsHome = parsePctNumber(inp.spd_bets_home);
  const spdMoneyHome = parsePctNumber(inp.spd_money_home);
  const totBetsOver = parsePctNumber(inp.tot_bets_over);
  const totMoneyOver = parsePctNumber(inp.tot_money_over);
  const exSpdMoneyHome = parsePctNumber(inp.ex_spd_money_home);

  const overPrice = parseLineNum(inp.over_price);
  const underPrice = parseLineNum(inp.under_price);

  const hasAnySplit =
    spdBetsHome !== null ||
    spdMoneyHome !== null ||
    totBetsOver !== null ||
    totMoneyOver !== null ||
    exSpdMoneyHome !== null;
  const hasAnyMove =
    (spdOpen !== null && spdNow !== null) || (totOpen !== null && totNow !== null);

  if (!hasAnySplit && !hasAnyMove) return null;

  const isNba = inp.sport === 'NBA';
  const dSp = spdOpen !== null && spdNow !== null ? round1(spdNow - spdOpen) : null;
  const dTot = totOpen !== null && totNow !== null ? round1(totNow - totOpen) : null;

  const splitsAgeH = parseLineNum(inp.splits_age_h);
  const splitsFresh = splitsAgeH === null || splitsAgeH <= 3.0;
  const flagRepricing = Boolean(inp.flag_repricing);
  const houseSpSideRaw = String(inp.ex_house_sp_side || 'EVEN').trim().toUpperCase();
  const exHouseSpSide: 'HOME' | 'AWAY' | 'EVEN' =
    houseSpSideRaw === 'HOME' || houseSpSideRaw === 'AWAY' ? houseSpSideRaw : 'EVEN';

  const adminNotes: string[] = [];

  // ==================== 1. SPREAD (v2.1 FINAL) ====================
  let spSignal: MoneyFlowV21Summary['sp_signal_code'] = 'NONE';
  let spTrigger: MoneyFlowV21Summary['sp_trigger_source'] = 'NONE';
  let spPick: 'HOME' | 'AWAY' | null = null;
  let spLabel: string | null = null;
  let spHouseBadge: MoneyFlowV21Summary['sp_house_badge'] = 'NONE';
  let spStrength: FlowStrength = 'NEUTRAL';

  let pbDir: 'HOME' | 'AWAY' | null = null;
  let pbDom = 0;
  let pbGap = 0;
  let moveToPb: number | null = null;

  if (spdMoneyHome !== null && spdBetsHome !== null && dSp !== null) {
    if (spdMoneyHome >= 55) {
      pbDir = 'HOME';
      pbDom = spdMoneyHome;
      pbGap = round2(spdMoneyHome - spdBetsHome);
      moveToPb = round1(-dSp);
    } else if (100 - spdMoneyHome >= 55) {
      pbDir = 'AWAY';
      pbDom = round2(100 - spdMoneyHome);
      pbGap = round2(100 - spdMoneyHome - (100 - spdBetsHome));
      moveToPb = round1(dSp);
    }
  }

  const exDir: 'HOME' | 'AWAY' | null =
    exSpdMoneyHome !== null
      ? exSpdMoneyHome >= 65
        ? 'HOME'
        : exSpdMoneyHome <= 35
        ? 'AWAY'
        : null
      : null;
  const moveDir: 'HOME' | 'AWAY' | null =
    dSp !== null ? (dSp < 0 ? 'HOME' : dSp > 0 ? 'AWAY' : null) : null;

  if (isNba) {
    // Nhánh 1: KEO_NGUOC_TIEN (-2.5 <= move_to_money <= -1.0, !REPRICING, splitsFresh)
    if (
      splitsFresh &&
      !flagRepricing &&
      pbDir !== null &&
      moveToPb !== null &&
      moveToPb <= -1.0 &&
      moveToPb >= -2.5
    ) {
      const resSide: 'HOME' | 'AWAY' = pbDir === 'HOME' ? 'AWAY' : 'HOME';
      spSignal = 'KEO_NGUOC_TIEN';
      spTrigger = 'PLAYBOOK';
      spPick = resSide;
      spLabel = 'Kèo ngược tiền';
      spStrength = 'STRONG';
      if (exHouseSpSide === resSide) {
        spHouseBadge = 'LOI_THE';
      }
      adminNotes.push(
        `KEO_NGUOC_TIEN ${resSide} (m2m=${moveToPb}, PB=${Math.round(pbDom)}%, 4x4=${exHouseSpSide})`
      );
    }
    // Nhánh 2a: TIEN_DAY_KEO_SP (vế Playbook)
    else if (
      splitsFresh &&
      pbDir !== null &&
      moveToPb !== null &&
      moveToPb >= 2.5 &&
      (pbDom >= 65 || pbGap >= 5)
    ) {
      spSignal = 'TIEN_DAY_KEO_SP';
      spTrigger = 'PLAYBOOK';
      spPick = pbDir;
      spLabel = 'Tiền đẩy kèo';
      spStrength = 'STRONG';
      if (exHouseSpSide !== 'EVEN' && exHouseSpSide !== pbDir) {
        spHouseBadge = 'CHIU_RUI_RO';
      }
      adminNotes.push(
        `TIEN_DAY_KEO_SP[PLAYBOOK] ${pbDir} (m2m=+${moveToPb}, PB=${Math.round(pbDom)}%, gap=+${Math.round(pbGap)}%)`
      );
    }
    // Nhánh 2b: TIEN_DAY_KEO_SP (ngoại lệ duy nhất EX_OVERRIDE khi lật kèo sâu >= 4.0đ + Nguồn B >= 65%)
    else if (
      dSp !== null &&
      Math.abs(dSp) >= 4.0 &&
      exDir !== null &&
      moveDir !== null &&
      exDir === moveDir
    ) {
      spSignal = 'TIEN_DAY_KEO_SP';
      spTrigger = 'EX_OVERRIDE';
      spPick = moveDir;
      spLabel = 'Tiền đẩy kèo';
      spStrength = 'STRONG';
      if (exHouseSpSide !== 'EVEN' && exHouseSpSide !== moveDir) {
        spHouseBadge = 'CHIU_RUI_RO';
      }
      adminNotes.push(
        `TIEN_DAY_KEO_SP[EX_OVERRIDE] ${moveDir} (|dSp|=${Math.abs(dSp)}, ExH=${Math.round(exSpdMoneyHome ?? 0)}%)`
      );
    } else if (flagRepricing && pbDir !== null && moveToPb !== null && moveToPb < 0) {
      adminNotes.push(`[Bị chặn REPRICING] KEO_NGUOC_TIEN (m2m=${moveToPb})`);
    }
  } else {
    // NFL Spread: R1 RLM + R2 Sharp Divergence (giữ sạch theo sổ NFL)
    const sGapH =
      spdMoneyHome !== null && spdBetsHome !== null ? round2(spdMoneyHome - spdBetsHome) : null;
    if (splitsFresh && spdBetsHome !== null && dSp !== null) {
      if (spdBetsHome >= 70 && dSp >= 1.0) {
        spSignal = 'NFL_RLM';
        spTrigger = 'PLAYBOOK';
        spPick = 'AWAY';
        spLabel = 'Kèo ngược tiền';
        spStrength = 'STRONG';
        if (exHouseSpSide === 'AWAY') spHouseBadge = 'LOI_THE';
        adminNotes.push(`NFL R1 Spread AWAY (${spdOpen}→${spdNow})`);
      } else if (100 - spdBetsHome >= 70 && dSp <= -1.0) {
        spSignal = 'NFL_RLM';
        spTrigger = 'PLAYBOOK';
        spPick = 'HOME';
        spLabel = 'Kèo ngược tiền';
        spStrength = 'STRONG';
        if (exHouseSpSide === 'HOME') spHouseBadge = 'LOI_THE';
        adminNotes.push(`NFL R1 Spread HOME (${spdOpen}→${spdNow})`);
      }
    }
    if (!spPick && splitsFresh && sGapH !== null && Math.abs(sGapH) >= 20) {
      const side: 'HOME' | 'AWAY' = sGapH >= 20 ? 'HOME' : 'AWAY';
      spSignal = 'NFL_SHARP';
      spTrigger = 'PLAYBOOK';
      spPick = side;
      spLabel = 'Tiền đẩy kèo';
      spStrength = Math.abs(sGapH) >= 30 ? 'STRONG' : 'LEAN';
      adminNotes.push(`NFL R2 Spread ${side} (+${Math.round(Math.abs(sGapH))}%)`);
    }
  }

  // ==================== 2. TOTAL (v2.1 FINAL — THUẦN NGUỒN A + JUICE) ====================
  let totSignal: MoneyFlowV21Summary['tot_signal_code'] = 'NONE';
  let totPick: MoneyFlowV21Summary['tot_pick_side'] = null;
  let totLabel: string | null = null;
  let totSideLegacy: 'OVER' | 'UNDER' | null = null;
  let totStrength: FlowStrength = 'NEUTRAL';
  let totalConflictCode: 'BUY_DIP_OVER' | 'FADE_TOP_UNDER' | null = null;

  const ovJuiceHeavy = moreJuice(overPrice, underPrice);
  const unJuiceHeavy = moreJuice(underPrice, overPrice);
  const hasFreshTotSplits = splitsFresh && totMoneyOver !== null && totBetsOver !== null;
  const totMoneyUnder = totMoneyOver !== null ? round2(100 - totMoneyOver) : null;

  if (isNba) {
    if (dTot !== null) {
      // Nhánh 1: DO_DAY_TAI (chạy dTot <= -2.5 kể cả khi thiếu/cũ splits; dTot <= -1.0 cần splits tươi)
      if (
        (dTot <= -2.5 || (hasFreshTotSplits && dTot <= -1.0 && (totMoneyUnder ?? 0) >= 60)) &&
        ovJuiceHeavy
      ) {
        totSignal = 'DO_DAY_TAI';
        totPick = 'AVOID_UNDER';
        totLabel = 'Tiền lớn đỡ đáy';
        totSideLegacy = null;
        totStrength = 'CONFLICT';
        totalConflictCode = 'BUY_DIP_OVER';
        adminNotes.push(
          `DO_DAY_TAI (dTot=${dTot}, juice=${overPrice}/${underPrice}) -> Tránh Xỉu ${totNow}`
        );
      }
      // Nhánh 2: CHAN_DINH_XIU (bắt buộc splits tươi <= 3h)
      else if (
        hasFreshTotSplits &&
        (dTot >= 2.5 || (dTot >= 1.0 && (totMoneyOver ?? 0) >= 60)) &&
        unJuiceHeavy
      ) {
        totSignal = 'CHAN_DINH_XIU';
        totPick = 'AVOID_OVER';
        totLabel = 'Tiền lớn chặn đỉnh';
        totSideLegacy = null;
        totStrength = 'CONFLICT';
        totalConflictCode = 'FADE_TOP_UNDER';
        adminNotes.push(
          `CHAN_DINH_XIU (dTot=+${dTot}, O=${Math.round(totMoneyOver ?? 0)}%, juice=${overPrice}/${underPrice}) -> Tránh Tài ${totNow}`
        );
      }
      // Nhánh 3: TIEN_DAY_TAI (bắt buộc splits tươi <= 3h, không ép juice Xỉu)
      else if (
        hasFreshTotSplits &&
        ((dTot >= 1.0 && (totMoneyOver ?? 0) >= 60) || (dTot >= 2.5 && (totMoneyOver ?? 0) >= 55)) &&
        !unJuiceHeavy
      ) {
        totSignal = 'TIEN_DAY_TAI';
        totPick = 'OVER';
        totLabel = 'Tiền đẩy kèo';
        totSideLegacy = 'OVER';
        totStrength = 'STRONG';
        adminNotes.push(`TIEN_DAY_TAI (dTot=+${dTot}, O=${Math.round(totMoneyOver ?? 0)}%)`);
      }
      // Nhánh 4: TIEN_DAY_XIU (chạy dTot <= -2.5 kể cả thiếu/cũ splits; không ép juice Tài)
      else if (
        (dTot <= -2.5 || (hasFreshTotSplits && dTot <= -1.0 && (totMoneyUnder ?? 0) >= 60)) &&
        !ovJuiceHeavy
      ) {
        totSignal = 'TIEN_DAY_XIU';
        totPick = 'UNDER';
        totLabel = 'Tiền đẩy kèo';
        totSideLegacy = 'UNDER';
        totStrength = 'STRONG';
        adminNotes.push(
          `TIEN_DAY_XIU (dTot=${dTot}${totMoneyUnder !== null ? `, U=${Math.round(totMoneyUnder)}%` : ''})`
        );
      }
    }
  } else {
    // NFL Total: R5 (<= -2.5, chặn nếu ép juice Over) + R2 Sharp (>= +20%)
    const tGapO =
      totMoneyOver !== null && totBetsOver !== null ? round2(totMoneyOver - totBetsOver) : null;
    if (dTot !== null && dTot <= -2.5) {
      if (ovJuiceHeavy) {
        totSignal = 'DO_DAY_TAI';
        totPick = 'AVOID_UNDER';
        totLabel = 'Tiền lớn đỡ đáy';
        totStrength = 'CONFLICT';
        totalConflictCode = 'BUY_DIP_OVER';
        adminNotes.push(`NFL R5 chặn đáy Tài (dTot=${dTot}, juice=${overPrice}/${underPrice})`);
      } else {
        totSignal = 'TIEN_DAY_XIU';
        totPick = 'UNDER';
        totLabel = 'Tiền đẩy kèo';
        totSideLegacy = 'UNDER';
        totStrength = dTot <= -3.5 ? 'STRONG' : 'LEAN';
        adminNotes.push(`NFL R5 Total UNDER (${totOpen}→${totNow})`);
      }
    } else if (hasFreshTotSplits && tGapO !== null && Math.abs(tGapO) >= 20) {
      const side: 'OVER' | 'UNDER' = tGapO >= 20 ? 'OVER' : 'UNDER';
      totSignal = 'NFL_TOTAL';
      totPick = side;
      totLabel = 'Tiền đẩy kèo';
      totSideLegacy = side;
      totStrength = Math.abs(tGapO) >= 30 ? 'STRONG' : 'LEAN';
      adminNotes.push(`NFL R2 Total ${side} (+${Math.round(Math.abs(tGapO))}%)`);
    }
  }

  // ==================== 3. THEO DÕI ĐỐI LẬP NGUỒN A vs B (CHỈ ADMIN/ARCHIVE) ====================
  let divAbFlag = false;
  let divAbPickSide: 'HOME' | 'AWAY' | null = null;
  if (spdMoneyHome !== null && exSpdMoneyHome !== null) {
    if (spdMoneyHome >= 55 && exSpdMoneyHome <= 45) {
      divAbFlag = true;
      divAbPickSide = 'AWAY';
    } else if (spdMoneyHome <= 45 && exSpdMoneyHome >= 55) {
      divAbFlag = true;
      divAbPickSide = 'HOME';
    }
  }
  if (divAbFlag && divAbPickSide) {
    adminNotes.push(
      `[Theo dõi Đối lập A/B] Nguồn A ${Math.round(spdMoneyHome ?? 0)}%H vs Nguồn B ${Math.round(exSpdMoneyHome ?? 0)}%H -> phía B: ${divAbPickSide}`
    );
  }

  const v21: MoneyFlowV21Summary = {
    rule_version: 'v2.1',
    sp_signal_code: spSignal,
    sp_trigger_source: spTrigger,
    sp_pick_side: spPick,
    sp_label: spLabel,
    sp_house_badge: spHouseBadge,
    tot_signal_code: totSignal,
    tot_pick_side: totPick,
    tot_label: totLabel,
  };
  if (includeAdminRules && divAbFlag) {
    v21.div_ab_flag = true;
    v21.div_ab_pick_side = divAbPickSide;
  }

  const summaryObj: Record<string, unknown> = {
    spread_side: spPick,
    spread_strength: spStrength,
    total_side: totSideLegacy,
    total_strength: totStrength,
    v21,
  };
  if (totalConflictCode) {
    summaryObj.total_conflict_code = totalConflictCode;
  }
  if (includeAdminRules && adminNotes.length > 0) {
    summaryObj.admin_rules = adminNotes;
  }

  return summaryObj as unknown as SplitsDirectionSummary;
}
