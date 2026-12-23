"""
Server-side business logic for Telegram VIP Snapshot Cards (Vietnamese).
Mirrors lib/teams.ts, lib/moneyFlowRules.ts (v2.1 Final), and lib/i18n.ts sanitizer 1:1.
"""
from __future__ import annotations

import math
import re
import unicodedata
from typing import Any, Dict, List, Optional, Tuple

NBA_TEAMS: Dict[str, Tuple[str, str]] = {
    "ATL": ("Atlanta Hawks", "Hawks"),
    "BOS": ("Boston Celtics", "Celtics"),
    "BKN": ("Brooklyn Nets", "Nets"),
    "BRO": ("Brooklyn Nets", "Nets"),
    "BRK": ("Brooklyn Nets", "Nets"),
    "CHA": ("Charlotte Hornets", "Hornets"),
    "CHO": ("Charlotte Hornets", "Hornets"),
    "CHI": ("Chicago Bulls", "Bulls"),
    "CLE": ("Cleveland Cavaliers", "Cavaliers"),
    "DAL": ("Dallas Mavericks", "Mavericks"),
    "DEN": ("Denver Nuggets", "Nuggets"),
    "DET": ("Detroit Pistons", "Pistons"),
    "GSW": ("Golden State Warriors", "Warriors"),
    "GOL": ("Golden State Warriors", "Warriors"),
    "GS": ("Golden State Warriors", "Warriors"),
    "HOU": ("Houston Rockets", "Rockets"),
    "IND": ("Indiana Pacers", "Pacers"),
    "LAC": ("Los Angeles Clippers", "Clippers"),
    "LAL": ("Los Angeles Lakers", "Lakers"),
    "MEM": ("Memphis Grizzlies", "Grizzlies"),
    "MIA": ("Miami Heat", "Heat"),
    "MIL": ("Milwaukee Bucks", "Bucks"),
    "MIN": ("Minnesota Timberwolves", "Timberwolves"),
    "NOP": ("New Orleans Pelicans", "Pelicans"),
    "NOR": ("New Orleans Pelicans", "Pelicans"),
    "NO": ("New Orleans Pelicans", "Pelicans"),
    "NYK": ("New York Knicks", "Knicks"),
    "NY": ("New York Knicks", "Knicks"),
    "OKC": ("Oklahoma City Thunder", "Thunder"),
    "ORL": ("Orlando Magic", "Magic"),
    "PHI": ("Philadelphia 76ers", "76ers"),
    "PHX": ("Phoenix Suns", "Suns"),
    "PHO": ("Phoenix Suns", "Suns"),
    "POR": ("Portland Trail Blazers", "Trail Blazers"),
    "SAC": ("Sacramento Kings", "Kings"),
    "SAS": ("San Antonio Spurs", "Spurs"),
    "SAN": ("San Antonio Spurs", "Spurs"),
    "SA": ("San Antonio Spurs", "Spurs"),
    "TOR": ("Toronto Raptors", "Raptors"),
    "UTA": ("Utah Jazz", "Jazz"),
    "UTAH": ("Utah Jazz", "Jazz"),
    "WAS": ("Washington Wizards", "Wizards"),
    "WSH": ("Washington Wizards", "Wizards"),
}

NFL_TEAMS: Dict[str, Tuple[str, str]] = {
    "ARI": ("Arizona Cardinals", "Cardinals"),
    "ATL": ("Atlanta Falcons", "Falcons"),
    "BAL": ("Baltimore Ravens", "Ravens"),
    "BUF": ("Buffalo Bills", "Bills"),
    "CAR": ("Carolina Panthers", "Panthers"),
    "CHI": ("Chicago Bears", "Bears"),
    "CIN": ("Cincinnati Bengals", "Bengals"),
    "CLE": ("Cleveland Browns", "Browns"),
    "DAL": ("Dallas Cowboys", "Cowboys"),
    "DEN": ("Denver Broncos", "Broncos"),
    "DET": ("Detroit Lions", "Lions"),
    "GB": ("Green Bay Packers", "Packers"),
    "HOU": ("Houston Texans", "Texans"),
    "IND": ("Indianapolis Colts", "Colts"),
    "JAX": ("Jacksonville Jaguars", "Jaguars"),
    "JAC": ("Jacksonville Jaguars", "Jaguars"),
    "KC": ("Kansas City Chiefs", "Chiefs"),
    "LV": ("Las Vegas Raiders", "Raiders"),
    "LAC": ("Los Angeles Chargers", "Chargers"),
    "LAR": ("Los Angeles Rams", "Rams"),
    "LA": ("Los Angeles Rams", "Rams"),
    "MIA": ("Miami Dolphins", "Dolphins"),
    "MIN": ("Minnesota Vikings", "Vikings"),
    "NE": ("New England Patriots", "Patriots"),
    "NO": ("New Orleans Saints", "Saints"),
    "NYG": ("New York Giants", "Giants"),
    "NYJ": ("New York Jets", "Jets"),
    "PHI": ("Philadelphia Eagles", "Eagles"),
    "PIT": ("Pittsburgh Steelers", "Steelers"),
    "SF": ("San Francisco 49ers", "49ers"),
    "SEA": ("Seattle Seahawks", "Seahawks"),
    "TB": ("Tampa Bay Buccaneers", "Buccaneers"),
    "TEN": ("Tennessee Titans", "Titans"),
    "WAS": ("Washington Commanders", "Commanders"),
    "WSH": ("Washington Commanders", "Commanders"),
}


def format_team_full(sport: str, raw: Optional[str]) -> str:
    s = str(raw or "").strip()
    if not s:
        return ""
    up = s.upper()
    if sport == "NBA" and up in NBA_TEAMS:
        return NBA_TEAMS[up][0]
    if sport == "NFL" and up in NFL_TEAMS:
        return NFL_TEAMS[up][0]
    return s


def format_team_short(sport: str, raw: Optional[str]) -> str:
    s = str(raw or "").strip()
    if not s:
        return ""
    up = s.upper()
    if sport == "NBA" and up in NBA_TEAMS:
        return NBA_TEAMS[up][1]
    if sport == "NFL" and up in NFL_TEAMS:
        return NFL_TEAMS[up][1]
    return s


def sanitize_bookmaker_names(raw: Optional[str]) -> str:
    s = str(raw or "").strip()
    if not s:
        return ""
    s = re.sub(r"Betfair\s*(?:cần|needs|需要)\s*:\s*", "", s, flags=re.I)
    s = re.sub(r"Theo dõi thanh khoản Betfair", "Theo dõi thanh khoản thị trường", s, flags=re.I)
    s = re.sub(r"Tham khảo Betfair", "Tham khảo thị trường", s, flags=re.I)
    s = re.sub(r"Betfair\s*\(ước tính\)", "Thị trường (ước tính)", s, flags=re.I)
    s = re.sub(
        r"\b(?:Betfair|Polymarket|Kalshi|Pinnacle|1xBet|SBOBET|OddsPapi|MakeYourStats|RotoWire)\b",
        "Thị trường",
        s,
        flags=re.I,
    )
    s = re.sub(r"\bPoly\b", "Thị trường", s, flags=re.I)
    return re.sub(r"\s{2,}", " ", s).strip()


def norm_soccer_team_key(raw: Optional[str]) -> str:
    s = str(raw or "").strip().lower()
    s = s.replace("ł", "l").replace("đ", "d").replace("ø", "o").replace("ß", "ss")
    s = unicodedata.normalize("NFD", s)
    s = "".join(ch for ch in s if unicodedata.category(ch) != "Mn")
    s = re.sub(r"\b(?:fc|cf|sc|ac|afc|fk|sk|bk|ik|kks|mks|gks|rks|pfc|club|de|la|el)\b", " ", s)
    s = re.sub(r"[^a-z0-9]+", "", s)
    return s


def soccer_pair_signature(home: str, away: str, kickoff_iso: Optional[str]) -> str:
    day_part = str(kickoff_iso or "")[:10]
    return f"{norm_soccer_team_key(home)}__{norm_soccer_team_key(away)}__{day_part}"


def parse_pct_number(v: Any) -> Optional[float]:
    if v is None or v == "":
        return None
    if isinstance(v, (int, float)):
        if math.isnan(v) or math.isinf(v):
            return None
        val = float(v)
    else:
        cleaned = str(v).replace("%", "").strip()
        if not cleaned or cleaned in ("—", "-"):
            return None
        try:
            val = float(cleaned)
        except ValueError:
            return None
    if 0 < val <= 1:
        return round(val * 100.0, 1)
    return round(val, 1)


def parse_line_num(v: Any) -> Optional[float]:
    if v is None or v == "":
        return None
    s = str(v).strip()
    if not s or s in ("—", "-"):
        return None
    try:
        n = float(s)
        return n if math.isfinite(n) else None
    except ValueError:
        return None


def imp_prob_us(ml: Optional[float]) -> Optional[float]:
    if ml is None or not math.isfinite(ml) or ml == 0:
        return None
    return ((-ml) / (-ml + 100.0)) * 100.0 if ml < 0 else (100.0 / (ml + 100.0)) * 100.0


def more_juice(price_a: Optional[float], price_b: Optional[float]) -> bool:
    p_a = imp_prob_us(price_a)
    p_b = imp_prob_us(price_b)
    if p_a is None or p_b is None:
        return False
    return p_a > (p_b + 0.01)


def evaluate_money_flow_rules(
    sport: str,
    spd_open: Any = None,
    spd_now: Any = None,
    tot_open: Any = None,
    tot_now: Any = None,
    spd_bets_home: Any = None,
    spd_money_home: Any = None,
    tot_bets_over: Any = None,
    tot_money_over: Any = None,
    is_live_without_pregame: bool = False,
    # v2.1 Final optional arguments (backward-compatible with legacy callers)
    spd_home_price: Any = None,
    spd_away_price: Any = None,
    over_price: Any = None,
    under_price: Any = None,
    ex_spd_money_home: Any = None,
    ex_house_sp_side: Optional[str] = None,
    flag_repricing: bool = False,
    flag_news_flip: bool = False,
    splits_age_h: Any = None,
) -> Optional[Dict[str, Any]]:
    """
    Exact 1:1 Python port of lib/moneyFlowRules.ts (v2.1 Final).
    """
    if sport not in ("NBA", "NFL"):
        return None
    if is_live_without_pregame:
        return None

    so = parse_line_num(spd_open)
    sn = parse_line_num(spd_now)
    to = parse_line_num(tot_open)
    tn = parse_line_num(tot_now)

    s_bh = parse_pct_number(spd_bets_home)
    s_mh = parse_pct_number(spd_money_home)
    t_bo = parse_pct_number(tot_bets_over)
    t_mo = parse_pct_number(tot_money_over)
    ex_h = parse_pct_number(ex_spd_money_home)

    ov_p = parse_line_num(over_price)
    un_p = parse_line_num(under_price)

    has_any_split = any(x is not None for x in (s_bh, s_mh, t_bo, t_mo, ex_h))
    has_any_move = (so is not None and sn is not None) or (to is not None and tn is not None)
    if not has_any_split and not has_any_move:
        return None

    is_nba = sport == "NBA"
    d_sp = round(sn - so, 1) if (so is not None and sn is not None) else None
    d_tot = round(tn - to, 1) if (to is not None and tn is not None) else None

    age_h = parse_line_num(splits_age_h)
    splits_fresh = (age_h is None) or (age_h <= 3.0)
    house_raw = str(ex_house_sp_side or "EVEN").strip().upper()
    house_sp_side = house_raw if house_raw in ("HOME", "AWAY") else "EVEN"

    # ==================== 1. SPREAD ====================
    sp_signal = "NONE"
    sp_trigger = "NONE"
    sp_pick: Optional[str] = None
    sp_label: Optional[str] = None
    sp_house_badge = "NONE"
    sp_strength = "NEUTRAL"

    pb_dir: Optional[str] = None
    pb_dom = 0.0
    pb_gap = 0.0
    move_to_pb: Optional[float] = None
    if s_mh is not None and s_bh is not None and d_sp is not None:
        if s_mh >= 55.0:
            pb_dir = "HOME"
            pb_dom = s_mh
            pb_gap = round(s_mh - s_bh, 2)
            move_to_pb = round(-d_sp, 1)
        elif (100.0 - s_mh) >= 55.0:
            pb_dir = "AWAY"
            pb_dom = round(100.0 - s_mh, 2)
            pb_gap = round((100.0 - s_mh) - (100.0 - s_bh), 2)
            move_to_pb = round(d_sp, 1)

    ex_dir = ("HOME" if ex_h >= 65.0 else ("AWAY" if ex_h <= 35.0 else None)) if ex_h is not None else None
    move_dir = ("HOME" if d_sp < 0 else ("AWAY" if d_sp > 0 else None)) if d_sp is not None else None

    if is_nba:
        # Nhánh 1: KEO_NGUOC_TIEN (-2.5 <= move_to_money <= -1.0, !REPRICING, splits_fresh)
        if (
            splits_fresh
            and not flag_repricing
            and pb_dir is not None
            and move_to_pb is not None
            and -2.5 <= move_to_pb <= -1.0
        ):
            res_side = "AWAY" if pb_dir == "HOME" else "HOME"
            sp_signal = "KEO_NGUOC_TIEN"
            sp_trigger = "PLAYBOOK"
            sp_pick = res_side
            sp_label = "Kèo ngược tiền"
            sp_strength = "STRONG"
            if house_sp_side == res_side:
                sp_house_badge = "LOI_THE"
        # Nhánh 2a: TIEN_DAY_KEO_SP (vế Playbook)
        elif (
            splits_fresh
            and pb_dir is not None
            and move_to_pb is not None
            and move_to_pb >= 2.5
            and (pb_dom >= 65.0 or pb_gap >= 5.0)
        ):
            sp_signal = "TIEN_DAY_KEO_SP"
            sp_trigger = "PLAYBOOK"
            sp_pick = pb_dir
            sp_label = "Tiền đẩy kèo"
            sp_strength = "STRONG"
            if house_sp_side != "EVEN" and house_sp_side != pb_dir:
                sp_house_badge = "CHIU_RUI_RO"
        # Nhánh 2b: TIEN_DAY_KEO_SP (ngoại lệ duy nhất EX_OVERRIDE khi |dSp| >= 4.0 + Nguồn B >= 65%)
        elif (
            d_sp is not None
            and abs(d_sp) >= 4.0
            and ex_dir is not None
            and move_dir is not None
            and ex_dir == move_dir
        ):
            sp_signal = "TIEN_DAY_KEO_SP"
            sp_trigger = "EX_OVERRIDE"
            sp_pick = move_dir
            sp_label = "Tiền đẩy kèo"
            sp_strength = "STRONG"
            if house_sp_side != "EVEN" and house_sp_side != move_dir:
                sp_house_badge = "CHIU_RUI_RO"
    else:
        # NFL Spread: R1 RLM + R2 Sharp Divergence
        s_gap_h = round(s_mh - s_bh, 2) if (s_mh is not None and s_bh is not None) else None
        if splits_fresh and s_bh is not None and d_sp is not None:
            if s_bh >= 70.0 and d_sp >= 1.0:
                sp_signal, sp_trigger, sp_pick, sp_label, sp_strength = (
                    "NFL_RLM", "PLAYBOOK", "AWAY", "Kèo ngược tiền", "STRONG"
                )
                if house_sp_side == "AWAY":
                    sp_house_badge = "LOI_THE"
            elif (100.0 - s_bh) >= 70.0 and d_sp <= -1.0:
                sp_signal, sp_trigger, sp_pick, sp_label, sp_strength = (
                    "NFL_RLM", "PLAYBOOK", "HOME", "Kèo ngược tiền", "STRONG"
                )
                if house_sp_side == "HOME":
                    sp_house_badge = "LOI_THE"
        if sp_pick is None and splits_fresh and s_gap_h is not None and abs(s_gap_h) >= 20.0:
            side = "HOME" if s_gap_h >= 20.0 else "AWAY"
            sp_signal, sp_trigger, sp_pick, sp_label = ("NFL_SHARP", "PLAYBOOK", side, "Tiền đẩy kèo")
            sp_strength = "STRONG" if abs(s_gap_h) >= 30.0 else "LEAN"

    # ==================== 2. TOTAL ====================
    tot_signal = "NONE"
    tot_pick: Optional[str] = None
    tot_label: Optional[str] = None
    tot_side_legacy: Optional[str] = None
    tot_strength = "NEUTRAL"
    total_conflict_code: Optional[str] = None

    ov_j = more_juice(ov_p, un_p)
    un_j = more_juice(un_p, ov_p)
    has_fresh_tot = splits_fresh and (t_mo is not None) and (t_bo is not None)
    t_mu = round(100.0 - t_mo, 2) if t_mo is not None else None

    if is_nba:
        if d_tot is not None:
            if ((d_tot <= -2.5) or (has_fresh_tot and d_tot <= -1.0 and (t_mu or 0) >= 60.0)) and ov_j:
                tot_signal = "DO_DAY_TAI"
                tot_pick = "AVOID_UNDER"
                tot_label = "Tiền lớn đỡ đáy"
                tot_strength = "CONFLICT"
                total_conflict_code = "BUY_DIP_OVER"
            elif has_fresh_tot and ((d_tot >= 2.5) or (d_tot >= 1.0 and (t_mo or 0) >= 60.0)) and un_j:
                tot_signal = "CHAN_DINH_XIU"
                tot_pick = "AVOID_OVER"
                tot_label = "Tiền lớn chặn đỉnh"
                tot_strength = "CONFLICT"
                total_conflict_code = "FADE_TOP_UNDER"
            elif has_fresh_tot and ((d_tot >= 1.0 and (t_mo or 0) >= 60.0) or (d_tot >= 2.5 and (t_mo or 0) >= 55.0)) and not un_j:
                tot_signal = "TIEN_DAY_TAI"
                tot_pick = "OVER"
                tot_label = "Tiền đẩy kèo"
                tot_side_legacy = "OVER"
                tot_strength = "STRONG"
            elif ((d_tot <= -2.5) or (has_fresh_tot and d_tot <= -1.0 and (t_mu or 0) >= 60.0)) and not ov_j:
                tot_signal = "TIEN_DAY_XIU"
                tot_pick = "UNDER"
                tot_label = "Tiền đẩy kèo"
                tot_side_legacy = "UNDER"
                tot_strength = "STRONG"
    else:
        t_gap_o = round(t_mo - t_bo, 2) if (t_mo is not None and t_bo is not None) else None
        if d_tot is not None and d_tot <= -2.5:
            if ov_j:
                tot_signal, tot_pick, tot_label, tot_strength, total_conflict_code = (
                    "DO_DAY_TAI", "AVOID_UNDER", "Tiền lớn đỡ đáy", "CONFLICT", "BUY_DIP_OVER"
                )
            else:
                tot_signal, tot_pick, tot_label, tot_side_legacy = (
                    "TIEN_DAY_XIU", "UNDER", "Tiền đẩy kèo", "UNDER"
                )
                tot_strength = "STRONG" if d_tot <= -3.5 else "LEAN"
        elif has_fresh_tot and t_gap_o is not None and abs(t_gap_o) >= 20.0:
            side = "OVER" if t_gap_o >= 20.0 else "UNDER"
            tot_signal, tot_pick, tot_label, tot_side_legacy = ("NFL_TOTAL", side, "Tiền đẩy kèo", side)
            tot_strength = "STRONG" if abs(t_gap_o) >= 30.0 else "LEAN"

    div_ab_flag = False
    div_ab_pick: Optional[str] = None
    if s_mh is not None and ex_h is not None:
        if s_mh >= 55.0 and ex_h <= 45.0:
            div_ab_flag, div_ab_pick = True, "AWAY"
        elif s_mh <= 45.0 and ex_h >= 55.0:
            div_ab_flag, div_ab_pick = True, "HOME"

    out: Dict[str, Any] = {
        "spread_side": sp_pick,
        "spread_strength": sp_strength,
        "total_side": tot_side_legacy,
        "total_strength": tot_strength,
        "v21": {
            "rule_version": "v2.1",
            "sp_signal_code": sp_signal,
            "sp_trigger_source": sp_trigger,
            "sp_pick_side": sp_pick,
            "sp_label": sp_label,
            "sp_house_badge": sp_house_badge,
            "tot_signal_code": tot_signal,
            "tot_pick_side": tot_pick,
            "tot_label": tot_label,
            "div_ab_flag": div_ab_flag,
            "div_ab_pick_side": div_ab_pick,
        },
    }
    if total_conflict_code:
        out["total_conflict_code"] = total_conflict_code
    return out
