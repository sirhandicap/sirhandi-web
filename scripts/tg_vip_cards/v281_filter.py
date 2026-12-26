"""
Deterministic NBA Consensus Filter (v2.8.1) & Clean Telegram Caption Builder for Sir Handicap.
- Exact 1:1 implementation of `prompt-doi-chieu-v2.8.1.md` (Steps 0 -> 1 -> 2 -> 3 A/B/C).
- Public Telegram captions strictly hide all internal metrics (NO P_thực, NO branch tags [C1..C4b],
  NO rule names, NO source names):
    * Pre-T20 (Night Preview / T-120): preliminary "Nghiêng ..." + timestamp reminder ("xxx phút trước trận").
    * Final T-20: direct "🟢 Tự tin: Cao" / "🟡 Tự tin: Thấp" or "Bỏ qua cả 2 cửa", placed at the bottom of Card 2/2.
"""
from __future__ import annotations

import math
import re
from datetime import date, datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

try:
    from zoneinfo import ZoneInfo

    ET_TZ = ZoneInfo("America/New_York")
    VN_TZ = ZoneInfo("Asia/Ho_Chi_Minh")
except Exception:
    ET_TZ = timezone(timedelta(hours=-5))
    VN_TZ = timezone(timedelta(hours=7))

from rules import evaluate_money_flow_rules, format_team_short, parse_line_num, parse_pct_number

_PHI = lambda x: 0.5 * (1.0 + math.erf(x / math.sqrt(2.0)))

_FAST_PACE_RE = re.compile(
    r"(đánh nhanh|nhịp nhanh|nhịp độ nhanh|nhịp cao|nhịp độ cao|tốc độ cao|"
    r"chuyển trạng thái nhanh|đôi công|chạy phản công|tăng tốc|bứt tốc)",
    re.IGNORECASE,
)
_SLOW_PACE_RE = re.compile(
    r"(ghìm nhịp|chơi chậm|giảm tốc|nhịp chậm|kiểm soát nửa sân)",
    re.IGNORECASE,
)


def _parse_iso_utc(raw: Any) -> Optional[datetime]:
    if not raw:
        return None
    try:
        dt = datetime.fromisoformat(str(raw).replace("Z", "+00:00"))
        return dt if dt.tzinfo is not None else dt.replace(tzinfo=timezone.utc)
    except ValueError:
        return None


def _fmt_num(val: float, signed: bool = False) -> str:
    r = round(float(val), 1)
    if r == -0.0:
        r = 0.0
    txt = f"{r:+.1f}" if signed else f"{r:.1f}"
    return txt[:-2] if txt.endswith(".0") else txt


def _fmt_spread_pick(team_short: str, line_for_team: float) -> str:
    if abs(line_for_team) < 0.05:
        return f"{team_short} 0"
    return f"{team_short} {_fmt_num(line_for_team, signed=True)}"


def _check_date_alignment_c0(match: Dict[str, Any], card_data: Dict[str, Any]) -> bool:
    """[C0] Verify Thẻ 1/2 and Thẻ 2/2 belong to the exact same NBA game date."""
    ko_m = _parse_iso_utc(match.get("kickoff_at"))
    ko_c = _parse_iso_utc(card_data.get("kickoff_at"))
    if ko_m is not None and ko_c is not None:
        return abs((ko_m - ko_c).total_seconds()) <= 12 * 3600

    slate_raw = str(card_data.get("slate_date") or "")[:10]
    if ko_m is not None and slate_raw:
        try:
            slate_d = date.fromisoformat(slate_raw)
            return slate_d == ko_m.astimezone(ET_TZ).date()
        except ValueError:
            pass
    return True


def _detect_bay_under(
    card_data: Dict[str, Any],
    closing_spd_home: Optional[float],
    home_full: str,
    away_full: str,
) -> bool:
    """Bẫy Under: Đội cửa trên thi đấu 2 ngày liên tiếp (B2B) gặp đội đánh nhanh (theo Thẻ 2/2)."""
    if closing_spd_home is None or abs(closing_spd_home) < 0.5:
        return False
    b2b_list = [str(x).strip().lower() for x in (card_data.get("b2b_teams") or []) if str(x).strip()]
    if not b2b_list:
        return False

    fav_full = (home_full if closing_spd_home < 0 else away_full).strip().lower()
    fav_code = str(card_data.get("home_code") if closing_spd_home < 0 else card_data.get("away_code") or "").strip().lower()
    fav_is_b2b = any(fav_full == b or (fav_code and fav_code == b) or (fav_full and fav_full in b) for b in b2b_list)
    if not fav_is_b2b:
        return False

    tact = card_data.get("tactical_notes") if isinstance(card_data.get("tactical_notes"), dict) else {}
    blob = " ".join(str(tact.get(k) or "") for k in ("pace_line", "matchup_line", "counter_risk"))
    if not blob.strip():
        return False
    return bool(_FAST_PACE_RE.search(blob)) and not bool(_SLOW_PACE_RE.search(str(tact.get("pace_line") or "")))


def _extract_market_context(
    match: Dict[str, Any],
    book_map: Optional[Dict[str, Any]],
    flow_direction: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """Extracts closing lines, opening lines, splits, 4x4 marginals, and v2.1 labels identically to render_card.py."""
    teaser = match.get("teaser_data") or {}
    vip = match.get("vip_data") or {}
    bm = book_map or {}
    raw_m2d = bm.get("matrix_2d") or {}
    pre_snap = raw_m2d.get("pregame_snapshot") if isinstance(raw_m2d, dict) else None
    active_m2d = pre_snap if isinstance(pre_snap, dict) else raw_m2d
    raw_sum = bm.get("summary") or {}
    snap_sum = (pre_snap.get("summary") or {}) if isinstance(pre_snap, dict) else {}
    summary = {**raw_sum, **snap_sum}

    home_raw = str(match.get("home_team") or "").strip().upper()
    grid4 = active_m2d.get("grid_4x4") if isinstance(active_m2d, dict) else None

    anchor_sp_home: Optional[float] = None
    anchor_tot: Optional[float] = None
    house_want_sp_side = "EVEN"
    house_sp_ev_home: Optional[float] = None
    house_sp_ev_away: Optional[float] = None
    house_tot_ev_under: Optional[float] = None
    house_tot_ev_over: Optional[float] = None

    if isinstance(grid4, dict):
        fav_code = str(grid4.get("fav_team") or home_raw).strip().upper()
        fav_is_home = fav_code == home_raw
        f_spd = parse_line_num(grid4.get("fav_spread"))
        t_line = parse_line_num(grid4.get("total_line"))
        if f_spd is not None:
            anchor_sp_home = f_spd if fav_is_home else -f_spd
        if t_line is not None:
            anchor_tot = t_line

        margs = grid4.get("marginals") or {}
        if isinstance(margs.get("under"), dict) and isinstance(margs.get("over"), dict):
            u_ev = margs["under"].get("ev_pl")
            o_ev = margs["over"].get("ev_pl")
            if u_ev is not None and o_ev is not None:
                house_tot_ev_under = float(u_ev)
                house_tot_ev_over = float(o_ev)

        if isinstance(margs.get("fav_cover"), dict) and isinstance(margs.get("dog_cover"), dict):
            f_ev = margs["fav_cover"].get("ev_pl")
            d_ev = margs["dog_cover"].get("ev_pl")
            if f_ev is not None and d_ev is not None:
                f_val, d_val = float(f_ev), float(d_ev)
                if fav_is_home:
                    house_sp_ev_home, house_sp_ev_away = f_val, d_val
                else:
                    house_sp_ev_home, house_sp_ev_away = d_val, f_val
                if f_val >= d_val:
                    house_want_sp_side = "HOME" if fav_is_home else "AWAY"
                else:
                    house_want_sp_side = "AWAY" if fav_is_home else "HOME"

    if anchor_sp_home is None:
        anchor_sp_home = parse_line_num(
            summary.get("pb_spd_now") if summary.get("pb_spd_now") is not None else teaser.get("spd_now")
        )
    if anchor_tot is None:
        anchor_tot = parse_line_num(
            summary.get("pb_tot_now") if summary.get("pb_tot_now") is not None else teaser.get("tot_now")
        )
    open_sp = parse_line_num(
        summary.get("pb_spd_open") if summary.get("pb_spd_open") is not None else teaser.get("spd_open")
    )
    open_tot = parse_line_num(
        summary.get("pb_tot_open") if summary.get("pb_tot_open") is not None else teaser.get("tot_open")
    )

    has_v21_ex = summary.get("ex_spd_money_home_pct") is not None
    pb_spd_bets = parse_pct_number(
        summary.get("spd_bets_home_pct") if summary.get("spd_bets_home_pct") is not None else vip.get("spd_bets_home")
    )
    pb_spd_money = parse_pct_number(
        (summary.get("spd_money_home_pct") if summary.get("spd_money_home_pct") is not None else vip.get("spd_money_home"))
        if has_v21_ex
        else (vip.get("spd_money_home") if vip.get("spd_money_home") is not None else summary.get("spd_money_home_pct"))
    )
    pb_tot_bets = parse_pct_number(
        summary.get("tot_bets_over_pct") if summary.get("tot_bets_over_pct") is not None else vip.get("tot_bets_over")
    )
    pb_tot_money = parse_pct_number(
        (summary.get("tot_money_over_pct") if summary.get("tot_money_over_pct") is not None else vip.get("tot_money_over"))
        if has_v21_ex
        else (vip.get("tot_money_over") if vip.get("tot_money_over") is not None else summary.get("tot_money_over_pct"))
    )
    ex_spd_money = parse_pct_number(
        summary.get("ex_spd_money_home_pct") if has_v21_ex else summary.get("spd_money_home_pct")
    )

    v21_dir = flow_direction if (isinstance(flow_direction, dict) and isinstance(flow_direction.get("v21"), dict)) else None
    if v21_dir is None:
        v21_dir = evaluate_money_flow_rules(
            sport="NBA",
            spd_open=open_sp,
            spd_now=anchor_sp_home,
            tot_open=open_tot,
            tot_now=anchor_tot,
            spd_bets_home=pb_spd_bets,
            spd_money_home=pb_spd_money,
            tot_bets_over=pb_tot_bets,
            tot_money_over=pb_tot_money,
            spd_home_price=summary.get("spd_home_price"),
            spd_away_price=summary.get("spd_away_price"),
            over_price=summary.get("over_price"),
            under_price=summary.get("under_price"),
            ex_spd_money_home=ex_spd_money,
            ex_house_sp_side=summary.get("ex_house_sp_side") or house_want_sp_side,
            flag_repricing=bool(summary.get("flag_repricing")),
            flag_news_flip=bool(summary.get("flag_news_flip")),
            splits_age_h=summary.get("splits_age_h"),
        )

    return {
        "open_sp": open_sp,
        "close_sp": anchor_sp_home,
        "open_tot": open_tot,
        "close_tot": anchor_tot,
        "pb_spd_money": pb_spd_money,
        "pb_tot_money": pb_tot_money,
        "ex_spd_money": ex_spd_money,
        "house_want_sp_side": str(summary.get("ex_house_sp_side") or house_want_sp_side or "EVEN").upper(),
        "house_sp_ev_home": house_sp_ev_home,
        "house_sp_ev_away": house_sp_ev_away,
        "house_tot_ev_under": house_tot_ev_under,
        "house_tot_ev_over": house_tot_ev_over,
        "v21": (v21_dir or {}).get("v21") or {},
    }


def evaluate_v281_nba(
    match: Dict[str, Any],
    book_map: Optional[Dict[str, Any]],
    card_data: Optional[Dict[str, Any]],
    stage_label: str = "T-20",
    flow_direction: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """Runs the complete deterministic NBA v2.8.1 filter on (Card 1/2 data, Card 2/2 data)."""
    empty_side = {"action": "SKIP", "tier": None, "side": None, "pick_text": "", "p_thuc": None, "tags": [], "reason": "no_data"}
    if not isinstance(card_data, dict):
        return {"valid": False, "spread": dict(empty_side), "total": dict(empty_side), "reason": "missing_card2"}

    # [C0] Strict date alignment between Card 1/2 & Card 2/2
    if not _check_date_alignment_c0(match, card_data):
        return {"valid": False, "spread": dict(empty_side), "total": dict(empty_side), "reason": "date_mismatch_c0"}

    ctx = _extract_market_context(match, book_map, flow_direction=flow_direction)
    v21 = ctx["v21"]
    home_raw = str(match.get("home_team") or card_data.get("home_code") or "")
    away_raw = str(match.get("away_team") or card_data.get("away_code") or "")
    home_short = format_team_short("NBA", home_raw)
    away_short = format_team_short("NBA", away_raw)
    home_full = str(card_data.get("home_full") or home_short)
    away_full = str(card_data.get("away_full") or away_short)

    st_up = str(stage_label or "").upper().strip()
    is_closing_stage = st_up in ("T-20", "T-25", "T20", "T25", "T-5", "T5")

    # ==================== 1. SPREAD (CHẤP) ====================
    sp_res = dict(empty_side)
    close_sp = ctx["close_sp"]
    open_sp = ctx["open_sp"]

if close_sp is not None:
       m_sp_line = parse_line_num(card_data.get("market_spread_home"))
       m_sp_side = str(card_data.get("spread_lean_side") or "").upper()
       m_sp_prob = parse_line_num(card_data.get("spread_cover_prob"))
       margin_home = parse_line_num(card_data.get("margin_home"))
       line_diff = abs(close_sp - m_sp_line) if m_sp_line is not None else 0.0

      if margin_home is not None:
          p_home = _PHI((margin_home + close_sp) / 13.78) * 100.0
          eval_side = "HOME" if p_home >= 50.0 else "AWAY"
          p_thuc = round(p_home if eval_side == "HOME" else (100.0 - p_home), 2)
          # Kiểm tra khóa lật kèo nếu hướng đã đảo ngược so với mốc lúc chạy Sim (lệch >= 3đ)
          if m_sp_side in ("HOME", "AWAY") and m_sp_side != eval_side and line_diff >= 3.0:
              p_thuc = round(100.0 - p_thuc, 2)
              eval_side = m_sp_side
        elif m_sp_line is not None and m_sp_side in ("HOME", "AWAY") and m_sp_prob is not None:
            delta_fav = (close_sp - m_sp_line) if m_sp_side == "HOME" else (m_sp_line - close_sp)
            p_thuc = round(m_sp_prob + 3.0 * delta_fav, 2)
            eval_side = m_sp_side
        else:
            eval_side = ""
            p_thuc = None

        if eval_side and p_thuc is not None:
            khoa_lat_keo = False
            if p_thuc < 50.0:
                if line_diff >= 3.0:
                    khoa_lat_keo = True
                else:
                    eval_side = "AWAY" if eval_side == "HOME" else "HOME"
                    p_thuc = round(100.0 - p_thuc, 2)

            p_thuc = max(0.0, min(99.9, p_thuc))
            abs_sp = abs(close_sp)
            is_home_fav = close_sp < 0
            is_away_fav = close_sp > 0
            is_dog = (eval_side == "HOME" and is_away_fav) or (eval_side == "AWAY" and is_home_fav)

            sp_pick = v21.get("sp_pick_side")
            sp_label = v21.get("sp_label")
            sp_house_badge = str(v21.get("sp_house_badge") or "NONE").upper()
            house_side = ctx["house_want_sp_side"]

            bright_same = (sp_pick == eval_side and bool(sp_label)) or (
                house_side == eval_side and sp_house_badge == "LOI_THE"
            )
            bright_opp = (sp_pick in ("HOME", "AWAY") and sp_pick != eval_side and bool(sp_label)) or (
                house_side in ("HOME", "AWAY") and house_side != eval_side and sp_house_badge == "LOI_THE"
            )
            chiu_rui_ro = sp_house_badge == "CHIU_RUI_RO" and house_side == eval_side

            ex_h = ctx["ex_spd_money"]
            ex_for_side = (ex_h if eval_side == "HOME" else (100.0 - ex_h)) if ex_h is not None else None
            ex_opp = (100.0 - ex_for_side) if ex_for_side is not None else None

            tags: List[str] = []
            c2 = bool(ex_for_side is not None and ex_for_side >= 62.0 and (is_dog or abs_sp <= 6.5))
            if c2:
                tags.append("C2")

            c3a = False
            move_to_side: Optional[float] = None
            if open_sp is not None:
                d_sp = round(close_sp - open_sp, 1)
                move_to_side = (-d_sp) if eval_side == "HOME" else d_sp
                if move_to_side >= 4.0:
                    c3a = True
                    tags.append("C3a")

            ev_side = ctx["house_sp_ev_home"] if eval_side == "HOME" else ctx["house_sp_ev_away"]
            c4a = bool(
                house_side == eval_side
                and ev_side is not None
                and ev_side > 0
                and sp_house_badge != "CHIU_RUI_RO"
                and (ex_opp is None or ex_opp < 55.0)
            )
            if c4a:
                tags.append("C4a")

            low_th = 53.0 if abs_sp <= 8.0 else 57.0
            high_th = (58.0 if c4a else 60.0) if abs_sp <= 8.0 else (60.0 if c4a else 62.0)
            a5_min = 60.0 if abs_sp <= 8.0 else 63.0

            tier: Optional[str] = None
            reason = ""
            locked_tier: Optional[str] = None

            if khoa_lat_keo:
                reason = "A1_khoa_lat_keo"
            elif bright_opp and not chiu_rui_ro:
                reason = "A2_bright_opp"
  
            else:
                a4_hit = bool(ex_opp is not None and ex_opp >= 65.0)
                if a4_hit:
                    if (not chiu_rui_ro) and (not bright_opp) and abs_sp >= 7.0 and is_dog and p_thuc >= 57.0:
                        locked_tier = "THAP"
                        tags.append("C1")
                        reason = "C1_underdog_deep"
                    else:
                        reason = "A4_big_money_opp"
                if not reason or locked_tier is not None:
                    if chiu_rui_ro and p_thuc < a5_min:
                        locked_tier = None
                        reason = "A5_chiu_rui_ro_low_p"
                    else:
                        if locked_tier is not None:
                            tier = locked_tier
                        elif chiu_rui_ro:
                            tier = "THAP"
                            reason = "B_chiu_rui_ro_pass_A5"
                        elif ((bright_same or c2) and p_thuc >= low_th) or (p_thuc >= high_th):
                            tier = "CAO"
                            reason = "B_cao"
                        elif (p_thuc >= low_th) or (bright_same and p_thuc >= 52.0):
                            tier = "THAP"
                            reason = "B_thap"
                        else:
                            reason = "B_below_threshold"

                        if tier == "CAO" and c3a:
                            tier = "THAP"
                            reason += "+C3a_downgrade"
                        elif (
                            move_to_side is not None
                            and move_to_side <= -4.0
                            and ev_side is not None
                            and ev_side < 0
                        ):
                            reason = "A6_falling_knife_vs_house"

            line_for_team = close_sp if eval_side == "HOME" else (-close_sp)
            team_short = home_short if eval_side == "HOME" else away_short
            sp_res = {
                "action": "PICK" if tier else "SKIP",
                "tier": tier,
                "side": eval_side,
                "pick_text": _fmt_spread_pick(team_short, line_for_team) if tier else "",
                "p_thuc": round(p_thuc, 1),
                "tags": sorted(set(tags)),
                "reason": reason,
            }

    # ==================== 2. TOTAL (TÀI / XỈU) ====================
    tot_res = dict(empty_side)
    close_tot = ctx["close_tot"]
    open_tot = ctx["open_tot"]

    if close_tot is not None:
        m_tot_line = parse_line_num(card_data.get("market_total"))
        m_tot_side = str(card_data.get("total_lean_side") or "").upper()
        m_tot_prob = parse_line_num(card_data.get("total_prob"))

        if m_tot_line is not None and m_tot_side in ("OVER", "UNDER") and m_tot_prob is not None:
            delta_fav = (m_tot_line - close_tot) if m_tot_side == "OVER" else (close_tot - m_tot_line)
            p_thuc_t = round(m_tot_prob + 2.0 * delta_fav, 2)
            line_diff_t = abs(close_tot - m_tot_line)
            eval_t = m_tot_side
        else:
            model_tot = parse_line_num(card_data.get("model_total"))
            if model_tot is not None:
                p_ov = _PHI((model_tot - close_tot) / 18.80) * 100.0
                eval_t = "OVER" if p_ov >= 50.0 else "UNDER"
                p_thuc_t = round(p_ov if eval_t == "OVER" else (100.0 - p_ov), 2)
                line_diff_t = 0.0
            else:
                eval_t = ""
                p_thuc_t = None
                line_diff_t = 0.0

        if eval_t and p_thuc_t is not None:
            khoa_lat_keo_t = False
            if p_thuc_t < 50.0:
                if line_diff_t >= 3.0:
                    khoa_lat_keo_t = True
                else:
                    eval_t = "UNDER" if eval_t == "OVER" else "OVER"
                    p_thuc_t = round(100.0 - p_thuc_t, 2)

            p_thuc_t = max(0.0, min(99.9, p_thuc_t))
            tot_pick = v21.get("tot_pick_side")
            bright_same_t = tot_pick == eval_t
            bright_opp_t = tot_pick in ("OVER", "UNDER") and tot_pick != eval_t
            red_block_t = (eval_t == "OVER" and tot_pick == "AVOID_OVER") or (
                eval_t == "UNDER" and tot_pick == "AVOID_UNDER"
            )

            move_to_t: Optional[float] = None
            if open_tot is not None:
                d_tot = round(close_tot - open_tot, 1)
                move_to_t = d_tot if eval_t == "OVER" else (-d_tot)

            tags_t: List[str] = []
            c3a_t = bool(move_to_t is not None and move_to_t >= 4.0)
            if c3a_t:
                tags_t.append("C3a")

            pb_tot_m = ctx["pb_tot_money"]
            money_for_t = (pb_tot_m if eval_t == "OVER" else (100.0 - pb_tot_m)) if pb_tot_m is not None else None
            li_moc = bool(
                money_for_t is not None
                and money_for_t >= 65.0
                and move_to_t is not None
                and move_to_t <= 0.0
                and not bright_same_t
            )

            c4b = bool(
                eval_t == "UNDER"
                and ctx["house_tot_ev_over"] is not None
                and ctx["house_tot_ev_under"] is not None
                and ctx["house_tot_ev_over"] > 0
                and ctx["house_tot_ev_under"] < 0
            )
            if c4b:
                tags_t.append("C4b")

            bay_under = (eval_t == "UNDER") and _detect_bay_under(card_data, close_sp, home_full, away_full)

            low_th_t = 56.0 if eval_t == "OVER" else 57.0
            high_th_t = 60.0 if eval_t == "OVER" else 62.0

            tier_t: Optional[str] = None
            reason_t = ""
            locked_t: Optional[str] = None

            if khoa_lat_keo_t:
                reason_t = "A1_khoa_lat_keo"
            else:
                if bright_opp_t:
                    if (
                        move_to_t is not None
                        and move_to_t <= -4.0
                        and is_closing_stage
                        and line_diff_t <= 1.5
                        and p_thuc_t >= 65.0
                    ):
                        locked_t = "THAP"
                        tags_t.append("C3b")
                        reason_t = "C3b_overshoot"
                    else:
                        reason_t = "A2_bright_opp"

                if not reason_t or locked_t is not None:
                    if red_block_t:
                        locked_t = None
                        reason_t = "A3_red_block"
                    else:
                        if locked_t is not None:
                            tier_t = locked_t
                        elif (bright_same_t and p_thuc_t >= low_th_t) or (p_thuc_t >= high_th_t):
                            tier_t = "CAO"
                            reason_t = "B_cao"
                        elif (p_thuc_t >= low_th_t) or (bright_same_t and p_thuc_t >= 52.0):
                            tier_t = "THAP"
                            reason_t = "B_thap"
                        else:
                            reason_t = "B_below_threshold"

                        if tier_t is not None:
                            if bay_under:
                                tier_t = "THAP" if tier_t == "CAO" else None
                                reason_t += "+bay_under_hard"
                            elif tier_t == "CAO" and (li_moc or c3a_t or c4b):
                                tier_t = "THAP"
                                reason_t += "+light_downgrade"

            tot_lbl = f"{'Tài' if eval_t == 'OVER' else 'Xỉu'} {_fmt_num(close_tot)}"
            tot_res = {
                "action": "PICK" if tier_t else "SKIP",
                "tier": tier_t,
                "side": eval_t,
                "pick_text": tot_lbl if tier_t else "",
                "p_thuc": round(p_thuc_t, 1),
                "tags": sorted(set(tags_t)),
                "reason": reason_t,
            }

    return {
        "valid": True,
        "spread": sp_res,
        "total": tot_res,
    }


def format_v281_card2_footer(
    verdict: Optional[Dict[str, Any]],
    stage_label: str = "T-120",
    mins_to_ko: Optional[int] = None,
) -> List[str]:
    """
    Formats the clean bottom conclusion block for Card 2/2 Telegram caption.
    ZERO P_thực, ZERO branch tags, ZERO rule names.
    """
    if not verdict or not verdict.get("valid"):
        return []

    sp = verdict.get("spread") or {}
    tot = verdict.get("total") or {}
    sp_ok = sp.get("action") == "PICK" and bool(sp.get("pick_text"))
    tot_ok = tot.get("action") == "PICK" and bool(tot.get("pick_text"))

    st_up = str(stage_label or "").upper().strip()
    is_final_t20 = st_up in ("T-20", "T-25", "T20", "T25", "T-5", "T5")

    lines = ["────────────────────"]
    if is_final_t20:
        lines.append("📌 <b>TỔNG HỢP DỮ LIỆU CHỐT (T-20):</b>")
        if not sp_ok and not tot_ok:
            lines.append("• <b>Bỏ qua cả 2 cửa</b>")
        else:
            if sp_ok:
                badge = "🟢 <b>Tự tin: Cao</b>" if sp.get("tier") == "CAO" else "🟡 <b>Tự tin: Thấp</b>"
                lines.append(f"• Chấp: <b>{sp['pick_text']}</b> · {badge}")
            else:
                lines.append("• Chấp: <b>Bỏ qua</b>")
            if tot_ok:
                badge = "🟢 <b>Tự tin: Cao</b>" if tot.get("tier") == "CAO" else "🟡 <b>Tự tin: Thấp</b>"
                lines.append(f"• Tổng: <b>{tot['pick_text']}</b> · {badge}")
            else:
                lines.append("• Tổng: <b>Bỏ qua</b>")
    else:
        lines.append(f"🧭 <b>HƯỚNG DỮ LIỆU SƠ BỘ ({stage_label}):</b>")
        if not sp_ok and not tot_ok:
            lines.append("• <b>Bỏ qua cả 2 cửa</b>")
        else:
            lines.append(f"• Chấp: <b>Nghiêng {sp['pick_text']}</b>" if sp_ok else "• Chấp: <b>Bỏ qua</b>")
            lines.append(f"• Tổng: <b>Nghiêng {tot['pick_text']}</b>" if tot_ok else "• Tổng: <b>Bỏ qua</b>")
        lines.append("")
        if mins_to_ko is not None and mins_to_ko > 0:
            lines.append(
                f"⚠️ <i>Lựa chọn dựa theo thông tin đội hình và thị trường vào thời điểm {int(mins_to_ko)} phút trước trận.</i>"
            )
        else:
            lines.append(
                "⚠️ <i>Lựa chọn dựa theo thông tin đội hình và thị trường ở thời điểm trước trận (chưa phải bản chốt T-20).</i>"
            )

    return lines


def format_v281_night_summary_lines(
    entries: List[Dict[str, Any]],
    max_pick_games: int = 8,
) -> List[str]:
    """
    Formats the clean preliminary bottom block for NBA Night Preview (22:15 VN).
    Uses 'Nghiêng ...', shows exact minutes before kickoff, zero P_thực, zero rule/branch tags.
    """
    pick_lines: List[str] = []
    skip_games: List[str] = []

    for g in entries:
        v = g.get("v281")
        if not isinstance(v, dict) or not v.get("valid"):
            continue
        sp = v.get("spread") or {}
        tot = v.get("total") or {}
        sp_ok = sp.get("action") == "PICK" and bool(sp.get("pick_text"))
        tot_ok = tot.get("action") == "PICK" and bool(tot.get("pick_text"))
        title = f"{g['home_short']} vs {g['away_short']}"
        t_str = str(g.get("time_str") or "")
        mins = g.get("mins_to_ko")
        m_tag = f" <i>({int(mins)}p trước trận)</i>" if isinstance(mins, (int, float)) and mins > 0 else ""

        if not sp_ok and not tot_ok:
            skip_games.append(f"{t_str} · {title}" if t_str else title)
            continue

        parts = [
            f"Chấp: <b>Nghiêng {sp['pick_text']}</b>" if sp_ok else "Chấp: Bỏ qua",
            f"Tổng: <b>Nghiêng {tot['pick_text']}</b>" if tot_ok else "Tổng: Bỏ qua",
        ]
        pick_lines.append(f"• <b>{t_str} · {title}</b>{m_tag}\n  {' | '.join(parts)}")

    if not pick_lines and not skip_games:
        return []

    out = ["────────────────────", "🧭 <b>HƯỚNG DỮ LIỆU SƠ BỘ (CHƯA CHỐT):</b>"]
    if pick_lines:
        out.extend(pick_lines[:max_pick_games])
        if len(pick_lines) > max_pick_games:
            out.append(f"• <i>(+{len(pick_lines) - max_pick_games} trận khác xem chi tiết trên ảnh)</i>")
    if skip_games:
        if len(skip_games) <= 2:
            for sg in skip_games:
                out.append(f"• <b>{sg}</b>: Bỏ qua cả 2 cửa")
        else:
            out.append(f"• <i>{len(skip_games)} trận còn lại: Bỏ qua cả 2 cửa</i>")

    out.append("")
    out.append(
        "⚠️ <i>Lựa chọn dựa theo thông tin đội hình và thị trường vào thời điểm tương ứng trước trận (chưa phải bản chốt). Bản chốt chính thức sẽ gửi ở mốc T-20.</i>"
    )
    return out
