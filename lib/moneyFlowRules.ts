// SERVER-ONLY: Không import file này vào bất kỳ Client Component nào.
// Khớp 100% logic quy tắc chính thức R1–R5 của Market Money Flow & sổ hiệu suất cộng dồn:
// - Chỉ đẩy các nhánh CHÍNH THỨC đang dương/hợp lệ ra đầu ra khách hàng.
// - Tắt hoàn toàn các nhánh âm/yếu (NBA: R1 Total, R2 Spread/Total; NFL: R3 Spread/Total)
//   và tách riêng toàn bộ nhóm Thử nghiệm (T1-Spread, T1-Total) khỏi kết luận khách hàng.
// - Admin vẫn thấy đầy đủ các quy tắc kích hoạt (kèm nhãn [Ẩn khách] / [Thử nghiệm]) để theo dõi sổ.
import { parsePctNumber } from './format';
import type { FlowStrength, SplitsDirectionSummary, Sport } from './supabase';

export interface MoneyFlowRuleInput {
  sport: Sport;
  spd_open?: number | string | null;
  spd_now?: number | string | null;
  tot_open?: number | string | null;
  tot_now?: number | string | null;
  spd_bets_home?: number | string | null;
  spd_money_home?: number | string | null;
  tot_bets_over?: number | string | null;
  tot_money_over?: number | string | null;
  /** Guardrail #1: bỏ qua trận đã bóng lăn nếu không có snapshot trước trận */
  is_live_without_pregame?: boolean;
}

interface Vote<T extends string> {
  side: T;
  weight: number;
  tag: string;
}

function parseLineNum(v: number | string | null | undefined): number | null {
  if (v === null || v === undefined || v === '') return null;
  const s = String(v).trim();
  if (!s || s === '—' || s === '-') return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function resolveOfficialVotes<T extends string>(
  votes: Array<Vote<T>>
): { side: T | null; strength: FlowStrength; tags: string[] } {
  if (votes.length === 0) {
    return { side: null, strength: 'NEUTRAL', tags: [] };
  }
  const uniqueSides = Array.from(new Set(votes.map((v) => v.side)));
  const tags = votes.map((v) => v.tag);
  if (uniqueSides.length > 1) {
    return { side: null, strength: 'CONFLICT', tags };
  }
  const totalWeight = votes.reduce((acc, v) => acc + v.weight, 0);
  return {
    side: uniqueSides[0],
    strength: totalWeight >= 2 ? 'STRONG' : 'LEAN',
    tags,
  };
}

export function evaluateMoneyFlowRules(
  inp: MoneyFlowRuleInput,
  includeAdminRules: boolean
): SplitsDirectionSummary | null {
  if (inp.sport !== 'NBA' && inp.sport !== 'NFL') return null;

  // Guardrail #1: Trận đã bóng lăn mà không có Pre-game Snapshot -> bỏ qua không xuất định hướng từ số live
  if (inp.is_live_without_pregame) {
    return includeAdminRules
      ? {
          spread_side: null,
          spread_strength: 'NEUTRAL',
          total_side: null,
          total_strength: 'NEUTRAL',
          admin_rules: ['Đã bóng lăn (thiếu Pre-game Snapshot — bỏ qua theo Guardrail #1)'],
        }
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

  const hasAnySplit =
    spdBetsHome !== null ||
    spdMoneyHome !== null ||
    totBetsOver !== null ||
    totMoneyOver !== null;
  const hasAnyMove =
    (spdOpen !== null && spdNow !== null) || (totOpen !== null && totNow !== null);

  if (!hasAnySplit && !hasAnyMove) return null;

  const isNba = inp.sport === 'NBA';
  const isNfl = inp.sport === 'NFL';

  // Phiếu CHÍNH THỨC (đã lọc bỏ nhánh âm/yếu) -> dùng xuất cho khách VIP & Export Card PNG
  const spdVotes: Array<Vote<'HOME' | 'AWAY'>> = [];
  const totVotes: Array<Vote<'OVER' | 'UNDER'>> = [];

  // Nhật ký nội bộ chỉ Admin thấy (nhánh yếu bị tắt + sổ thử nghiệm T1 chưa mở cho khách)
  const adminSuppressed: string[] = [];

  // ==================== SPREAD RULES (GÓC NHÌN ĐỘI NHÀ) ====================
  const spdDelta = spdOpen !== null && spdNow !== null ? round2(spdNow - spdOpen) : null;
  const spdBetsAway = spdBetsHome !== null ? round2(100 - spdBetsHome) : null;
  const spdGapHome =
    spdMoneyHome !== null && spdBetsHome !== null ? round2(spdMoneyHome - spdBetsHome) : null;

  // R1 Spread (RLM chuẩn >= 70% vé, kèo dịch ngược): BẬT cho cả NBA (3-0, +89.8% ROI) & NFL
  if (spdBetsHome !== null && spdBetsAway !== null && spdDelta !== null) {
    if (spdBetsHome >= 70 && spdDelta > 0) {
      spdVotes.push({
        side: 'AWAY',
        weight: isNba ? 2 : 1.5,
        tag: `R1 Spread Away (RLM ${spdOpen}→${spdNow})`,
      });
    } else if (spdBetsAway >= 70 && spdDelta < 0) {
      spdVotes.push({
        side: 'HOME',
        weight: isNba ? 2 : 1.5,
        tag: `R1 Spread Home (RLM ${spdOpen}→${spdNow})`,
      });
    }
  }

  // R2 Spread (Phân kỳ >= +20%):
  // - NFL: BẬT (sổ chính 6-0; rõ nhất từ >= +30%)
  // - NBA (Bot 11-14 books): TẮT với khách (sổ tổng 2-4, -36.7% ROI; Forward 1-3)
  if (spdGapHome !== null) {
    if (spdGapHome >= 20 || spdGapHome <= -20) {
      const side: 'HOME' | 'AWAY' = spdGapHome >= 20 ? 'HOME' : 'AWAY';
      const absGap = Math.round(Math.abs(spdGapHome));
      if (isNfl) {
        spdVotes.push({
          side,
          weight: absGap >= 30 ? 2 : 1.5,
          tag: `R2 Spread ${side === 'HOME' ? 'Home' : 'Away'} (+${absGap}%)`,
        });
      } else {
        adminSuppressed.push(
          `R2 Spread ${side === 'HOME' ? 'Home' : 'Away'} (+${absGap}% · NBA mẫu âm — Ẩn khách)`
        );
      }
    }
  }

  // R3 Spread (Frozen Line >= 70% vé, Open = Now):
  // - NBA: BẬT (3-1, +47.3% ROI; Forward 2-0)
  // - NFL: TẮT với khách (0-2, cảnh báo mẫu yếu mặc định)
  if (
    spdBetsHome !== null &&
    spdBetsAway !== null &&
    spdDelta !== null &&
    Math.abs(spdDelta) < 0.01
  ) {
    if (spdBetsHome >= 70 || spdBetsAway >= 70) {
      const side: 'HOME' | 'AWAY' = spdBetsHome >= 70 ? 'AWAY' : 'HOME';
      if (isNba) {
        spdVotes.push({
          side,
          weight: 1.5,
          tag: `R3 Spread ${side === 'HOME' ? 'Home' : 'Away'} (Frozen)`,
        });
      } else {
        adminSuppressed.push(
          `R3 Spread ${side === 'HOME' ? 'Home' : 'Away'} (Frozen · NFL mẫu yếu — Ẩn khách)`
        );
      }
    }
  }

  // T1-Spread (Sổ thử nghiệm): TÁCH HẲN khỏi khách hàng, chỉ ghi log cho Admin theo dõi
  if (spdDelta !== null && spdGapHome !== null) {
    if (spdDelta <= -1.0 && spdGapHome >= 5) {
      adminSuppressed.push(
        `[Thử nghiệm] T1-Spread Home (${spdOpen}→${spdNow}, +${Math.round(spdGapHome)}%)`
      );
    } else if (spdDelta >= 1.0 && spdGapHome <= -5) {
      adminSuppressed.push(
        `[Thử nghiệm] T1-Spread Away (${spdOpen}→${spdNow}, +${Math.round(Math.abs(spdGapHome))}%)`
      );
    }
  }

  // ==================== TOTAL RULES ====================
  const totDelta = totOpen !== null && totNow !== null ? round2(totNow - totOpen) : null;
  const totBetsUnder = totBetsOver !== null ? round2(100 - totBetsOver) : null;
  const totGapOver =
    totMoneyOver !== null && totBetsOver !== null ? round2(totMoneyOver - totBetsOver) : null;

  // R1 Total (RLM chuẩn >= 70% vé, kèo dịch ngược):
  // - NFL: BẬT
  // - NBA: TẮT với khách (sổ tổng 1-3, -51.7% ROI; Forward 0-2)
  if (totBetsOver !== null && totBetsUnder !== null && totDelta !== null) {
    if (totBetsOver >= 70 && totDelta < 0) {
      if (isNfl) {
        totVotes.push({ side: 'UNDER', weight: 1.5, tag: `R1 Total Under (RLM ${totOpen}→${totNow})` });
      } else {
        adminSuppressed.push(`R1 Total Under (RLM ${totOpen}→${totNow} · NBA mẫu âm — Ẩn khách)`);
      }
    } else if (totBetsUnder >= 70 && totDelta > 0) {
      if (isNfl) {
        totVotes.push({ side: 'OVER', weight: 1.5, tag: `R1 Total Over (RLM ${totOpen}→${totNow})` });
      } else {
        adminSuppressed.push(`R1 Total Over (RLM ${totOpen}→${totNow} · NBA mẫu âm — Ẩn khách)`);
      }
    }
  }

  // R2 Total (Phân kỳ >= +20%):
  // - NFL: BẬT (6-0; rõ nhất từ >= +30%)
  // - NBA: TẮT với khách (sổ tổng R2 6-9, -24.4% ROI; Total 4-4, -5.7% ROI; Forward R2 3-6)
  if (totGapOver !== null) {
    if (totGapOver >= 20 || totGapOver <= -20) {
      const side: 'OVER' | 'UNDER' = totGapOver >= 20 ? 'OVER' : 'UNDER';
      const absGap = Math.round(Math.abs(totGapOver));
      if (isNfl) {
        totVotes.push({
          side,
          weight: absGap >= 30 ? 2 : 1.5,
          tag: `R2 Total ${side === 'OVER' ? 'Over' : 'Under'} (+${absGap}%)`,
        });
      } else {
        adminSuppressed.push(
          `R2 Total ${side === 'OVER' ? 'Over' : 'Under'} (+${absGap}% · NBA mẫu âm — Ẩn khách)`
        );
      }
    }
  }

  // R3 Total (Frozen Line >= 70% vé, Open = Now):
  // - NBA: BẬT (nhánh dương 4-3, +8.1% ROI) ở mức Nghiêng nhẹ (LEAN)
  // - NFL: TẮT với khách (R3 NFL mẫu yếu 0-2)
  if (
    totBetsOver !== null &&
    totBetsUnder !== null &&
    totDelta !== null &&
    Math.abs(totDelta) < 0.01
  ) {
    if (totBetsOver >= 70 || totBetsUnder >= 70) {
      const side: 'OVER' | 'UNDER' = totBetsOver >= 70 ? 'UNDER' : 'OVER';
      if (isNba) {
        totVotes.push({
          side,
          weight: 1.0,
          tag: `R3 Total ${side === 'OVER' ? 'Over' : 'Under'} (Frozen)`,
        });
      } else {
        adminSuppressed.push(
          `R3 Total ${side === 'OVER' ? 'Over' : 'Under'} (Frozen · NFL mẫu yếu — Ẩn khách)`
        );
      }
    }
  }

  // R5 Total (Ép giảm sâu <= -2.5đ): BẬT cho cả NBA (14-10, +11.2% ROI; Forward 7-5) & NFL (2-0)
  // - NBA: STRONG từ <= -2.5đ
  // - NFL: STRONG từ <= -3.5đ, LEAN từ -2.5đ đến -3.0đ
  // - Guardrail Xung đột 2 chiều (Bắt đáy Tài / Chặn đỉnh Xỉu):
  //   1) Line tụt sâu <= -2.5đ NHƯNG tiền thật dồn ngược mạnh vào Over (>= 70% tiền Over hoặc chênh >= +20%)
  //      -> CONFLICT ('BUY_DIP_OVER'): "Xung đột: Có tiền bắt đáy Tài"
  //   2) Line tăng sâu >= +2.5đ NHƯNG tiền thật dồn ngược mạnh vào Under (<= 30% tiền Over tức >= 70% tiền Under, hoặc chênh <= -20%)
  //      -> CONFLICT ('FADE_TOP_UNDER'): "Xung đột: Có tiền chặn đỉnh Xỉu"
  let totalConflictCode: 'BUY_DIP_OVER' | 'FADE_TOP_UNDER' | null = null;

  if (totDelta !== null && totDelta <= -2.5) {
    const hasHeavyOverBuyDip =
      (totMoneyOver !== null && totMoneyOver >= 70) ||
      (totGapOver !== null && totGapOver >= 20);

    if (hasHeavyOverBuyDip) {
      totalConflictCode = 'BUY_DIP_OVER';
      const mStr = totMoneyOver !== null ? `${Math.round(totMoneyOver)}% tiền Over` : '';
      const gStr = totGapOver !== null ? `+${Math.round(totGapOver)}%` : '';
      const detail = [mStr, gStr].filter(Boolean).join(', ');
      adminSuppressed.push(
        `R5 Total Under (${totOpen}→${totNow}, ${totDelta}) [Xung đột bắt đáy Tài: ${detail}]`
      );
    } else {
      const r5Weight = isNfl ? (totDelta <= -3.5 ? 2 : 1.5) : 2;
      totVotes.push({
        side: 'UNDER',
        weight: r5Weight,
        tag: `R5 Total Under (${totOpen}→${totNow}, ${totDelta})`,
      });
    }
  } else if (totDelta !== null && totDelta >= 2.5) {
    const hasHeavyUnderFadeTop =
      (totMoneyOver !== null && totMoneyOver <= 30) ||
      (totGapOver !== null && totGapOver <= -20);

    if (hasHeavyUnderFadeTop) {
      totalConflictCode = 'FADE_TOP_UNDER';
      const uMoney = totMoneyOver !== null ? Math.round(100 - totMoneyOver) : null;
      const mStr = uMoney !== null ? `${uMoney}% tiền Under` : '';
      const gStr = totGapOver !== null ? `${Math.round(totGapOver)}%` : '';
      const detail = [mStr, gStr].filter(Boolean).join(', ');
      adminSuppressed.push(
        `Total Tăng sâu (${totOpen}→${totNow}, +${totDelta}) [Xung đột chặn đỉnh Xỉu: ${detail}]`
      );
    }
  }

  // T1-Total (Sổ thử nghiệm): TÁCH HẲN khỏi khách hàng, chỉ ghi log cho Admin theo dõi
  if (totDelta !== null && totGapOver !== null) {
    if (totDelta >= 1.0 && totGapOver >= 5) {
      adminSuppressed.push(
        `[Thử nghiệm] T1-Total Over (${totOpen}→${totNow}, +${Math.round(totGapOver)}%)`
      );
    } else if (totDelta <= -1.0 && totGapOver <= -5) {
      adminSuppressed.push(
        `[Thử nghiệm] T1-Total Under (${totOpen}→${totNow}, +${Math.round(Math.abs(totGapOver))}%)`
      );
    }
  }

  const spdRes = resolveOfficialVotes(spdVotes);
  const totRes = totalConflictCode
    ? { side: null, strength: 'CONFLICT' as FlowStrength, tags: totVotes.map((v) => v.tag) }
    : resolveOfficialVotes(totVotes);

  const summaryObj: Record<string, unknown> = {
    spread_side: spdRes.side,
    spread_strength: spdRes.strength,
    total_side: totRes.side,
    total_strength: totRes.strength,
  };

  if (totalConflictCode) {
    summaryObj.total_conflict_code = totalConflictCode;
  }

  if (includeAdminRules) {
    const allTags = [...spdRes.tags, ...totRes.tags, ...adminSuppressed];
    if (allTags.length > 0) summaryObj.admin_rules = allTags;
  }

  return summaryObj as unknown as SplitsDirectionSummary;
}
