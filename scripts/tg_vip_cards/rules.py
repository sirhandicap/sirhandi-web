"""
Server-side business logic for Telegram VIP Snapshot Cards (Vietnamese).
Mirrors lib/teams.ts, lib/moneyFlowRules.ts (v3.0.6), and lib/i18n.ts sanitizer 1:1.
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
    "CHA": ("Charlotte Hornets", "Hornets"),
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
    "LAC": ("LA Clippers", "Clippers"),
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
    s = (
        s.replace("ł", "l")
        .replace("đ", "d")
        .replace("ø", "o")
        .replace("ß", "ss")
    )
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


def _resolve_votes(votes: List[Tuple[str, float]]) -> Tuple[Optional[str], str]:
    if not votes:
        return None, "NEUTRAL"
    sides = list(dict.fromkeys(side for side, _ in votes))
    if len(sides) > 1:
        return None, "CONFLICT"
    total_w = sum(w for _, w in votes)
    return sides[0], ("STRONG" if total_w >= 2.0 else "LEAN")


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
) -> Optional[Dict[str, Any]]:
    """
    Exact Python port of lib/moneyFlowRules.ts (v3.0.6):
    - NBA (Bot 11-14 books): Official R1 Spread, R3 Spread, R3 Total, R5 Total.
      Suppressed (negative/weak): R1 Total, R2 Spread, R2 Total, T1.
    - NFL: Official R1 Spread, R1 Total, R2 Spread, R2 Total, R5 Total.
      Suppressed (weak): R3 Spread, R3 Total, T1.
    - Guardrail #1: Live without pre-game snapshot -> None.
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

    has_any_split = any(x is not None for x in (s_bh, s_mh, t_bo, t_mo))
    has_any_move = (so is not None and sn is not None) or (to is not None and tn is not None)
    if not has_any_split and not has_any_move:
        return None

    is_nba = sport == "NBA"
    is_nfl = sport == "NFL"

    spd_votes: List[Tuple[str, float]] = []
    tot_votes: List[Tuple[str, float]] = []

    # ---- SPREAD (HOME PERSPECTIVE) ----
    spd_delta = round(sn - so, 2) if (so is not None and sn is not None) else None
    s_ba = round(100.0 - s_bh, 2) if s_bh is not None else None
    s_gap_home = round(s_mh - s_bh, 2) if (s_mh is not None and s_bh is not None) else None

    # R1 Spread (NBA + NFL)
    if s_bh is not None and s_ba is not None and spd_delta is not None:
        if s_bh >= 70.0 and spd_delta > 0:
            spd_votes.append(("AWAY", 2.0 if is_nba else 1.5))
        elif s_ba >= 70.0 and spd_delta < 0:
            spd_votes.append(("HOME", 2.0 if is_nba else 1.5))

    # R2 Spread (NFL only; NBA suppressed)
    if is_nfl and s_gap_home is not None:
        if s_gap_home >= 20.0:
            spd_votes.append(("HOME", 2.0 if s_gap_home >= 30.0 else 1.5))
        elif s_gap_home <= -20.0:
            spd_votes.append(("AWAY", 2.0 if abs(s_gap_home) >= 30.0 else 1.5))

    # R3 Spread (NBA only; NFL suppressed)
    if (
        is_nba
        and s_bh is not None
        and s_ba is not None
        and spd_delta is not None
        and abs(spd_delta) < 0.01
    ):
        if s_bh >= 70.0:
            spd_votes.append(("AWAY", 1.5))
        elif s_ba >= 70.0:
            spd_votes.append(("HOME", 1.5))

    # ---- TOTAL ----
    tot_delta = round(tn - to, 2) if (to is not None and tn is not None) else None
    t_bu = round(100.0 - t_bo, 2) if t_bo is not None else None
    t_gap_over = round(t_mo - t_bo, 2) if (t_mo is not None and t_bo is not None) else None

    # R1 Total (NFL only; NBA suppressed)
    if is_nfl and t_bo is not None and t_bu is not None and tot_delta is not None:
        if t_bo >= 70.0 and tot_delta < 0:
            tot_votes.append(("UNDER", 1.5))
        elif t_bu >= 70.0 and tot_delta > 0:
            tot_votes.append(("OVER", 1.5))

    # R2 Total (NFL only; NBA suppressed)
    if is_nfl and t_gap_over is not None:
        if t_gap_over >= 20.0:
            tot_votes.append(("OVER", 2.0 if t_gap_over >= 30.0 else 1.5))
        elif t_gap_over <= -20.0:
            tot_votes.append(("UNDER", 2.0 if abs(t_gap_over) >= 30.0 else 1.5))

    # R3 Total (NBA only; NFL suppressed)
    if (
        is_nba
        and t_bo is not None
        and t_bu is not None
        and tot_delta is not None
        and abs(tot_delta) < 0.01
    ):
        if t_bo >= 70.0:
            tot_votes.append(("UNDER", 1.0))
        elif t_bu >= 70.0:
            tot_votes.append(("OVER", 1.0))

    # R5 Total (NBA + NFL)
    if tot_delta is not None and tot_delta <= -2.5:
        r5_w = (2.0 if tot_delta <= -3.5 else 1.5) if is_nfl else 2.0
        tot_votes.append(("UNDER", r5_w))

    spd_side, spd_strength = _resolve_votes(spd_votes)
    tot_side, tot_strength = _resolve_votes(tot_votes)

    return {
        "spread_side": spd_side,
        "spread_strength": spd_strength,
        "total_side": tot_side,
        "total_strength": tot_strength,
    }
