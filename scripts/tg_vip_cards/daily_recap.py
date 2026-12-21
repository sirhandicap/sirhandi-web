"""
Automated Daily Market Recap (Post-Game House P/L Treemap PNG) -> Telegram VIP & Archive Channels (v1.4).
Supports:
  - scope: us (NBA,NFL) | soccer (SOCCER only, separate card) | all (both cards separately)
  - mode : pregame | full | both (with side-by-side log comparison)
  - Soccer exact 1X2 + O/U House P/L evaluation (matrix_2d.pl / ou / line from Vegas_SoccerMulti, plus dc_grid fallback)
  - Smart Soccer deduplication (diacritics, German/Polish/Turkish/English aliases, club prefixes/years, kickoff <= 2h)
  - Chunked match_key book_maps lookup (no 500-row cap blind spot)
  - Optional --archive-only mode to test safely inside Archive Channel without touching VIP
"""
from __future__ import annotations

import argparse
import os
import re
import sys
import time
import unicodedata
from datetime import datetime, timedelta, timezone
from difflib import SequenceMatcher
from typing import Any, Dict, List, Optional, Set, Tuple
from zoneinfo import ZoneInfo

import requests

from dispatch import (
    DEFAULT_LOGO,
    REPO_ROOT,
    env_bool,
    env_int,
    env_str,
    parse_iso_utc,
    send_telegram_photo,
    supabase_headers,
)
from render_card import fmt_money_signed, fmt_money_unsigned, norm_col_range, norm_margin_range, round_display_money
from render_recap import render_daily_recap_card_vi
from rules import format_team_full, format_team_short, parse_line_num

VN_TZ = ZoneInfo("Asia/Ho_Chi_Minh")

MODE_META: Dict[str, Dict[str, str]] = {
    "pregame": {
        "db_lang": "vi_recap",
        "file_tag": "pregame",
        "caption_tag": "TRƯỚC TRẬN",
        "summary_note": "Tính theo bản đồ dòng tiền chốt trước giờ bóng lăn.",
    },
    "full": {
        "db_lang": "vi_recap_full",
        "file_tag": "full",
        "caption_tag": "CẢ TRẬN · GỒM IN-GAME",
        "summary_note": "Tính theo tổng dòng tiền cả trận (bao gồm giao dịch in-game).",
    },
}

ESPN_ENDPOINTS = {
    "NBA": "https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard",
    "NFL": "https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard",
    "SOCCER": "https://site.api.espn.com/apis/site/v2/sports/soccer/all/scoreboard",
}

ESPN_SOCCER_FALLBACK_LEAGUES = [
    "eng.1", "eng.2", "eng.3", "eng.4",
    "ger.1", "ger.2", "ita.1", "ita.2",
    "esp.1", "esp.2", "fra.1", "fra.2",
    "ned.1", "ned.2", "bel.1", "tur.1", "tur.2",
    "sco.1", "pol.1", "ksa.1", "aus.1", "jpn.1",
    "uefa.champions", "uefa.europa", "uefa.europa.conf",
]

NBA_CODE_ALIAS: Dict[str, str] = {
    "GS": "GSW", "GOL": "GSW", "NY": "NYK", "NO": "NOP", "NOR": "NOP",
    "SA": "SAS", "SAN": "SAS", "UTAH": "UTA", "WSH": "WAS",
    "BRO": "BKN", "BRK": "BKN", "PHO": "PHX", "CHO": "CHA",
}

NFL_CODE_ALIAS: Dict[str, str] = {
    "WSH": "WAS", "JAC": "JAX", "LA": "LAR", "BLT": "BAL", "CLV": "CLE",
    "HST": "HOU", "ARZ": "ARI", "GNB": "GB", "KAN": "KC", "LVR": "LV",
    "NWE": "NE", "NOR": "NO", "SFO": "SF", "TAM": "TB",
}

# ==================== SOCCER NORMALIZATION & DEDUP ====================
SOCCER_CITY_ALIAS: Dict[str, str] = {
    "nuremberg": "nurnberg",
    "nuernberg": "nurnberg",
    "munich": "munchen",
    "muenchen": "munchen",
    "cologne": "koln",
    "koeln": "koln",
    "duesseldorf": "dusseldorf",
    "gladbach": "monchengladbach",
    "mgladbach": "monchengladbach",
    "bruges": "brugge",
    "florence": "fiorentina",
    "naples": "napoli",
    "rome": "roma",
    "milan": "milano",
    "internazionale": "inter",
    "lisbon": "lisboa",
    "seville": "sevilla",
    "turin": "torino",
    "prague": "praha",
    "warsaw": "warszawa",
    "cracow": "krakow",
    "vienna": "wien",
    "zuerich": "zurich",
    "geneva": "geneve",
    "gothenburg": "goteborg",
    "copenhagen": "kobenhavn",
    "st": "saint",
    "utd": "united",
    "man": "manchester",
    "spurs": "tottenham",
    "wolves": "wolverhampton",
    "hsv": "hamburger",
    "bvb": "borussia dortmund",
    "psg": "paris saint germain",
    "qpr": "queens park rangers",
}

SOCCER_NOISE_TOKENS: Set[str] = {
    "fc", "cf", "sc", "ac", "afc", "sv", "sk", "fk", "nk", "vfl", "vfb", "fsv",
    "ss", "ssc", "us", "ud", "sd", "ad", "cd", "ce", "rcd", "rc", "cfr", "pfc",
    "kks", "sbv", "mvv", "kv", "krc", "kvc", "tsg", "bsc", "rb", "as", "dsc",
    "calcio", "sporting", "sportif", "saudi", "club", "clube", "de", "la", "el",
    "al", "bc", "bk", "if", "ik", "ff", "ec", "ca", "cs", "uc", "spvgg", "sg",
    "bv", "fcs", "sfc", "asc", "hsc", "ssv", "tsv", "wsg", "lask", "pfk", "ks",
    "mks", "rks", "gks", "wks", "zks", "fcv", "vvv", "pec", "nac", "ado", "rkc",
    "nec", "bb", "team",
}

SOCCER_YOUTH_MARKERS: Set[str] = {
    "jong", "u19", "u20", "u21", "u23", "women", "ladies", "reserves", "ii",
}

# Opposing club qualifiers: ONLY block when BOTH names carry a qualifier and they DIFFER
# (so "Newcastle" == "Newcastle United", while "Manchester City" != "Manchester United").
SOCCER_OPPOSING_QUALIFIERS: Set[str] = {
    "united", "city", "victory", "wednesday", "rovers", "wanderers", "albion",
    "athletic", "atletico", "hotspur", "rangers", "celtic", "county", "forest",
    "palace", "villa", "inter",
}

SOCCER_EXACT_CONFLICT_PAIRS: List[Tuple[Set[str], Set[str]]] = [
    ({"manchester", "city"}, {"manchester", "united"}),
    ({"melbourne", "city"}, {"melbourne", "victory"}),
    ({"sheffield", "united"}, {"sheffield", "wednesday"}),
    ({"bristol", "city"}, {"bristol", "rovers"}),
    ({"notts", "county"}, {"nottingham", "forest"}),
    ({"inter", "milano"}, {"milano"}),
    ({"dundee", "united"}, {"dundee"}),
    ({"real", "madrid"}, {"atletico", "madrid"}),
    ({"real", "betis"}, {"sevilla"}),
    ({"real", "sociedad"}, {"real", "madrid"}),
    ({"union", "berlin"}, {"hertha", "berlin"}),
    ({"espanyol"}, {"barcelona"}),
]


def strip_diacritics(s: str) -> str:
    if not s:
        return ""
    s = (
        s.replace("ß", "ss").replace("ẞ", "SS")
        .replace("ł", "l").replace("Ł", "L")
        .replace("ı", "i").replace("İ", "I")
        .replace("ø", "o").replace("Ø", "O")
        .replace("đ", "d").replace("Đ", "D")
        .replace("æ", "ae").replace("Æ", "AE")
        .replace("œ", "oe").replace("Œ", "OE")
        .replace("ð", "d").replace("Ð", "D")
        .replace("þ", "th").replace("Þ", "TH")
    )
    return "".join(c for c in unicodedata.normalize("NFKD", s) if not unicodedata.combining(c))


def normalize_soccer_team(raw: Any) -> Tuple[str, Set[str]]:
    s = strip_diacritics(str(raw or "")).lower()
    s = re.sub(r"\((?!u\d+\)|w\)|women\))[^)]*\)", " ", s)
    s = re.sub(r"[^a-z0-9\s]", " ", s)
    raw_toks = [t for t in s.split() if t]

    markers: List[str] = []
    core: List[str] = []
    for t in raw_toks:
        if t in SOCCER_YOUTH_MARKERS:
            markers.append(t)
            continue
        if re.fullmatch(r"\d{1,2}|18\d{2}|19\d{2}|20\d{2}", t):
            continue
        if t in SOCCER_NOISE_TOKENS:
            continue
        aliased = SOCCER_CITY_ALIAS.get(t, t)
        core.extend(aliased.split())

    if not core:
        for t in raw_toks:
            if not re.fullmatch(r"\d{1,2}|18\d{2}|19\d{2}|20\d{2}", t):
                core.extend(SOCCER_CITY_ALIAS.get(t, t).split())

    all_toks = markers + core
    return " ".join(sorted(set(all_toks))), set(all_toks)


def soccer_team_sim(a: Any, b: Any) -> float:
    sa, ta = normalize_soccer_team(a)
    sb, tb = normalize_soccer_team(b)
    if not sa or not sb:
        return 0.0
    if (ta & SOCCER_YOUTH_MARKERS) != (tb & SOCCER_YOUTH_MARKERS):
        return 0.0
    for p1, p2 in SOCCER_EXACT_CONFLICT_PAIRS:
        if (ta == p1 and tb == p2) or (ta == p2 and tb == p1):
            return 0.0
    qa, qb = ta & SOCCER_OPPOSING_QUALIFIERS, tb & SOCCER_OPPOSING_QUALIFIERS
    if qa and qb and qa != qb:
        return 0.0
    if ("inter" in ta) != ("inter" in tb) and ("milano" in ta and "milano" in tb):
        return 0.0
    if sa == sb:
        return 1.0

    core_a = ta - SOCCER_YOUTH_MARKERS
    core_b = tb - SOCCER_YOUTH_MARKERS
    if core_a and core_b:
        if core_a <= core_b or core_b <= core_a:
            smaller = core_a if len(core_a) <= len(core_b) else core_b
            generic = {"united", "city", "town", "athletic", "atletico", "real", "inter", "dynamo", "dinamo"}
            if not (len(smaller) == 1 and next(iter(smaller)) in generic):
                return 0.94
        jacc = len(core_a & core_b) / max(len(core_a | core_b), 1)
        if jacc >= 0.60:
            return max(0.85, jacc)

    r1 = SequenceMatcher(None, sa, sb).ratio()
    sa_de = sa.replace("ue", "u").replace("oe", "o").replace("ae", "a")
    sb_de = sb.replace("ue", "u").replace("oe", "o").replace("ae", "a")
    r2 = SequenceMatcher(None, sa_de, sb_de).ratio()
    return max(r1, r2)


def canonical_code(sport: str, raw: Any) -> str:
    sp = str(sport or "").upper()
    s = str(raw or "").strip()
    if not s:
        return ""
    if sp == "NBA":
        return NBA_CODE_ALIAS.get(s.upper(), s.upper())
    if sp == "NFL":
        return NFL_CODE_ALIAS.get(s.upper(), s.upper())
    if sp == "SOCCER":
        norm_str, _ = normalize_soccer_team(s)
        toks = [t for t in strip_diacritics(s).upper().split() if re.sub(r"[^A-Z]", "", t)]
        filtered = [re.sub(r"[^A-Z]", "", t) for t in toks if t.lower() not in SOCCER_NOISE_TOKENS and not re.fullmatch(r"\d+", t)]
        if filtered:
            return filtered[0][:3].upper()
        return re.sub(r"[^a-z]", "", norm_str)[:3].upper() or s[:3].upper()
    return s.upper()


def team_matches(sport: str, a: Any, b: Any) -> bool:
    sp = str(sport or "").upper()
    sa = str(a or "").strip()
    sb = str(b or "").strip()
    if not sa or not sb:
        return False
    if sp == "SOCCER":
        return soccer_team_sim(sa, sb) >= 0.80
    ca = canonical_code(sp, sa)
    cb = canonical_code(sp, sb)
    if ca == cb:
        return True
    fa = format_team_full(sp, ca).lower()
    fb = format_team_full(sp, cb).lower()
    if fa and fb and (fa == fb or fa in fb or fb in fa):
        return True
    sha = format_team_short(sp, ca).lower()
    shb = format_team_short(sp, cb).lower()
    return bool(sha and shb and sha == shb)


def _match_rank_for_dedup(m: Dict[str, Any], bm_by_key: Dict[str, Dict[str, Any]]) -> Tuple[int, float, int, str]:
    key = m.get("match_key") or ""
    bm = bm_by_key.get(key)
    has_bm = 1 if bm is not None else 0
    stk = float(bm.get("total_stake_usd") or 0) if bm else 0.0
    st = str(m.get("status") or "").upper()
    done_flag = 1 if st in ("LIVE_OR_DONE", "FINAL", "DONE", "COMPLETED") else 0
    upd = str(m.get("updated_at") or "")
    return (has_bm, stk, done_flag, upd)


def deduplicate_soccer_matches(
    matches: List[Dict[str, Any]], bm_by_key: Dict[str, Dict[str, Any]]
) -> List[Dict[str, Any]]:
    if len(matches) <= 1:
        return matches

    ko_dts = [parse_iso_utc(m.get("kickoff_at")) for m in matches]
    parent = list(range(len(matches)))

    def find(x: int) -> int:
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    def union(a: int, b: int) -> None:
        ra, rb = find(a), find(b)
        if ra != rb:
            parent[rb] = ra

    for i in range(len(matches)):
        for j in range(i + 1, len(matches)):
            t1, t2 = ko_dts[i], ko_dts[j]
            if t1 and t2 and abs((t1 - t2).total_seconds()) > 7200:
                continue
            sh = soccer_team_sim(matches[i].get("home_team"), matches[j].get("home_team"))
            sa = soccer_team_sim(matches[i].get("away_team"), matches[j].get("away_team"))
            if sh >= 0.80 and sa >= 0.80:
                union(i, j)
                continue
            sh_sw = soccer_team_sim(matches[i].get("home_team"), matches[j].get("away_team"))
            sa_sw = soccer_team_sim(matches[i].get("away_team"), matches[j].get("home_team"))
            if sh_sw >= 0.88 and sa_sw >= 0.88:
                union(i, j)

    clusters: Dict[int, List[Dict[str, Any]]] = {}
    for i, m in enumerate(matches):
        clusters.setdefault(find(i), []).append(m)

    kept: List[Dict[str, Any]] = []
    for grp in clusters.values():
        if len(grp) == 1:
            kept.append(grp[0])
            continue
        grp_sorted = sorted(grp, key=lambda x: _match_rank_for_dedup(x, bm_by_key), reverse=True)
        winner = grp_sorted[0]
        dropped_keys = [g.get("match_key") for g in grp_sorted[1:]]
        print(
            f"[DUP_MERGED] Keep {winner.get('match_key')} ({winner.get('home_team')} vs {winner.get('away_team')}) "
            f"| Drop {dropped_keys}"
        )
        kept.append(winner)

    kept.sort(key=lambda m: str(m.get("kickoff_at") or ""))
    return kept


def _safe_team_short_label(sport: str, raw: Any) -> str:
    sp = str(sport or "").upper()
    if sp == "SOCCER":
        s = str(raw or "").strip()
        s = re.sub(r"\b(FC|CF|SC|AC|AFC|SV|SK|FK|NK|VfL|VfB|FSV|SS|SSC|US|UD|SD|AD|CD|CE|RCD|KKS|SBV|MVV|KV|CFR|PFC|DSC|Calcio|Saudi Club|Club)\b", "", s, flags=re.I)
        s = re.sub(r"\b(1\.|04|05|07|1899|1907|1913|1921|1961|1969)\b", "", s)
        s = re.sub(r"\s+", " ", s).strip(" .,-")
        return s or str(raw or "")
    return format_team_short(sp, raw)


# ==================== ESPN FINAL SCORES FETCHER ====================
def _parse_espn_events(sport: str, events: List[Dict[str, Any]], seen_ids: Set[str]) -> List[Dict[str, Any]]:
    out: List[Dict[str, Any]] = []
    for ev in events or []:
        ev_id = str(ev.get("id") or "")
        if ev_id and ev_id in seen_ids:
            continue
        comps = ev.get("competitions") or []
        if not comps:
            continue
        comp = comps[0]
        st_type = (comp.get("status") or {}).get("type") or {}
        completed = bool(st_type.get("completed")) or str(st_type.get("state") or "").lower() == "post"
        if not completed:
            continue

        competitors = comp.get("competitors") or []
        home_c = next((c for c in competitors if c.get("homeAway") == "home"), None)
        away_c = next((c for c in competitors if c.get("homeAway") == "away"), None)
        if not home_c or not away_c:
            continue
        try:
            h_score = int(float(home_c.get("score")))
            a_score = int(float(away_c.get("score")))
        except (TypeError, ValueError):
            continue

        h_team = home_c.get("team") or {}
        a_team = away_c.get("team") or {}
        out.append(
            {
                "sport": sport,
                "event_id": ev_id,
                "kickoff_dt": parse_iso_utc(ev.get("date")),
                "home_abbr": canonical_code(sport, h_team.get("abbreviation")),
                "away_abbr": canonical_code(sport, a_team.get("abbreviation")),
                "home_name": str(h_team.get("displayName") or ""),
                "away_name": str(a_team.get("displayName") or ""),
                "home_short": str(h_team.get("shortDisplayName") or ""),
                "away_short": str(a_team.get("shortDisplayName") or ""),
                "home_score": h_score,
                "away_score": a_score,
            }
        )
        if ev_id:
            seen_ids.add(ev_id)
    return out


def fetch_espn_final_scores(sport: str, yyyymmdd_dates: List[str], soccer_fallback: bool = False) -> List[Dict[str, Any]]:
    url = ESPN_ENDPOINTS.get(sport)
    if not url:
        return []
    out: List[Dict[str, Any]] = []
    seen_ids: Set[str] = set()
    limit_val = "500" if sport == "SOCCER" else "100"

    for d_str in dict.fromkeys(yyyymmdd_dates):
        try:
            resp = requests.get(url, params={"dates": d_str, "limit": limit_val}, timeout=20)
            if resp.status_code != 200:
                print(f"[WARN] ESPN {sport} ({d_str}) HTTP {resp.status_code}", file=sys.stderr)
                continue
            data = resp.json() or {}
            out.extend(_parse_espn_events(sport, data.get("events") or [], seen_ids))
        except Exception as err:
            print(f"[WARN] ESPN {sport} ({d_str}) fetch failed: {err}", file=sys.stderr)

    if sport == "SOCCER" and soccer_fallback:
        for lg in ESPN_SOCCER_FALLBACK_LEAGUES:
            lg_url = f"https://site.api.espn.com/apis/site/v2/sports/soccer/{lg}/scoreboard"
            for d_str in dict.fromkeys(yyyymmdd_dates):
                try:
                    resp = requests.get(lg_url, params={"dates": d_str, "limit": "100"}, timeout=12)
                    if resp.status_code != 200:
                        continue
                    data = resp.json() or {}
                    out.extend(_parse_espn_events("SOCCER", data.get("events") or [], seen_ids))
                except Exception:
                    continue
    return out


def resolve_final_score(
    match: Dict[str, Any], espn_games: List[Dict[str, Any]]
) -> Optional[Tuple[int, int]]:
    sport = str(match.get("sport") or "").upper()
    m_home = str(match.get("home_team") or "")
    m_away = str(match.get("away_team") or "")
    m_ko = parse_iso_utc(match.get("kickoff_at"))
    max_dt = 12 * 3600 if sport == "SOCCER" else 18 * 3600

    for eg in espn_games:
        if eg["sport"] != sport:
            continue
        if sport == "SOCCER":
            same_home = any(soccer_team_sim(m_home, eg.get(k)) >= 0.80 for k in ("home_name", "home_short"))
            same_away = any(soccer_team_sim(m_away, eg.get(k)) >= 0.80 for k in ("away_name", "away_short"))
        else:
            same_home = team_matches(sport, m_home, eg["home_abbr"]) or team_matches(sport, m_home, eg["home_name"])
            same_away = team_matches(sport, m_away, eg["away_abbr"]) or team_matches(sport, m_away, eg["away_name"])

        if same_home and same_away:
            if m_ko and eg["kickoff_dt"] and abs((m_ko - eg["kickoff_dt"]).total_seconds()) > max_dt:
                continue
            return eg["home_score"], eg["away_score"]

        if sport == "SOCCER":
            swap_home = any(soccer_team_sim(m_home, eg.get(k)) >= 0.88 for k in ("away_name", "away_short"))
            swap_away = any(soccer_team_sim(m_away, eg.get(k)) >= 0.88 for k in ("home_name", "home_short"))
        else:
            swap_home = team_matches(sport, m_home, eg["away_abbr"]) or team_matches(sport, m_home, eg["away_name"])
            swap_away = team_matches(sport, m_away, eg["home_abbr"]) or team_matches(sport, m_away, eg["home_name"])

        if swap_home and swap_away:
            if m_ko and eg["kickoff_dt"] and abs((m_ko - eg["kickoff_dt"]).total_seconds()) <= max_dt:
                return eg["away_score"], eg["home_score"]

    res = match.get("result_data") or {}
    if isinstance(res, dict):
        hs = res.get("home_score")
        as_ = res.get("away_score")
        if hs is not None and as_ is not None:
            try:
                return int(float(hs)), int(float(as_))
            except (TypeError, ValueError):
                pass
        score_ft = str(res.get("score_ft") or "").strip()
        m = re.match(r"^(\d+)\s*[-–:]\s*(\d+)$", score_ft)
        if m:
            if sport == "SOCCER":
                return int(m.group(1)), int(m.group(2))
            return int(m.group(2)), int(m.group(1))

    return None


# ==================== STAKE BREAKDOWN & REALIZED HOUSE P/L ====================
def _to_float_opt(val: Any) -> Optional[float]:
    if val is None or val == "":
        return None
    try:
        return float(val)
    except (TypeError, ValueError):
        return None


def extract_stake_breakdown(book_map: Dict[str, Any]) -> Tuple[float, float, float]:
    raw_m2d = book_map.get("matrix_2d") or {}
    raw_sum = book_map.get("summary") or {}
    pre_snap = raw_m2d.get("pregame_snapshot") if isinstance(raw_m2d, dict) else None
    ingame_snap = raw_m2d.get("ingame_current") if isinstance(raw_m2d, dict) else None

    top_stake = float(book_map.get("total_stake_usd") or 0)
    pre_stake = float(
        (pre_snap.get("total_stake_usd") if isinstance(pre_snap, dict) else None)
        or (pre_snap.get("stake") if isinstance(pre_snap, dict) else None)
        or top_stake
        or 0
    )

    ig_cand = None
    if isinstance(ingame_snap, dict):
        ig_cand = ingame_snap.get("total_stake_usd")
        if ig_cand is None:
            ig_cand = ingame_snap.get("stake")
    if ig_cand is not None:
        full_stake = float(ig_cand or 0)
    else:
        full_stake = max(top_stake, pre_stake)

    delta = full_stake - pre_stake
    if delta <= 0 and isinstance(raw_sum, dict) and raw_sum.get("ingame_stake_delta") is not None:
        sum_delta = _to_float_opt(raw_sum.get("ingame_stake_delta"))
        if sum_delta and sum_delta > 0:
            delta = sum_delta
            full_stake = pre_stake + sum_delta

    ingame_stake = max(0.0, delta)
    full_stake = max(full_stake, pre_stake)
    return pre_stake, ingame_stake, full_stake


def _extract_grid(container: Any) -> Optional[Dict[str, Any]]:
    if not isinstance(container, dict):
        return None
    for key in ("grid_4x4", "dynamic", "grid_3x3", "grid"):
        g = container.get(key)
        if isinstance(g, dict) and g.get("rows") and g.get("cols") and g.get("cells"):
            return g
    if container.get("rows") and container.get("cols") and container.get("cells"):
        return container
    return None


def _pick_case_insensitive(d: Dict[str, Any], aliases: Tuple[str, ...]) -> Optional[float]:
    if not isinstance(d, dict):
        return None
    lower_map = {str(k).strip().lower(): v for k, v in d.items()}
    for a in aliases:
        if a in lower_map:
            v = _to_float_opt(lower_map[a])
            if v is not None:
                return v
    return None


def _eval_soccer_container(
    container: Any, home_score: int, away_score: int
) -> Optional[float]:
    """
    Evaluates realized Soccer House P/L from Vegas_SoccerMulti matrix_2d schema:
      { pl: { H, X, A }, ou: { O, U } | null, line: 2.5, type: ..., dc_grid: ... }
    Formula (1:1 with Vegas_SoccerMulti.gs):
      Realized P/L = pl[1X2_outcome] + ou[OU_outcome] (0 on whole-number O/U push or when ou is absent).
    """
    if not isinstance(container, dict):
        return None

    # 1) Primary exact 1X2 + O/U additive matrix (Vegas_SoccerMulti)
    pl_obj = container.get("pl")
    if isinstance(pl_obj, dict):
        pl_h = _pick_case_insensitive(pl_obj, ("h", "home", "1", "home_win"))
        pl_x = _pick_case_insensitive(pl_obj, ("x", "d", "draw", "tie"))
        pl_a = _pick_case_insensitive(pl_obj, ("a", "away", "2", "away_win"))
        if pl_h is not None and pl_x is not None and pl_a is not None:
            if home_score > away_score:
                base_pl = pl_h
            elif home_score == away_score:
                base_pl = pl_x
            else:
                base_pl = pl_a

            ou_pl = 0.0
            ou_obj = container.get("ou")
            if isinstance(ou_obj, dict):
                ou_o = _pick_case_insensitive(ou_obj, ("o", "over", "over_pl"))
                ou_u = _pick_case_insensitive(ou_obj, ("u", "under", "under_pl"))
                line_val = (
                    _to_float_opt(ou_obj.get("line"))
                    or _to_float_opt(container.get("line"))
                    or 2.5
                )
                total_goals = home_score + away_score
                if ou_o is not None and ou_u is not None:
                    if total_goals > line_val:
                        ou_pl = ou_o
                    elif total_goals < line_val:
                        ou_pl = ou_u
                    else:
                        ou_pl = 0.0  # whole-number push (e.g. 2.0 / 3.0)
            return base_pl + ou_pl

    # 2) Fallback: dc_grid scoreline matrix (e.g. 4x4 home_goals x away_goals or rows/cols/cells)
    dc = container.get("dc_grid")
    if isinstance(dc, dict):
        # Case 2a: direct score key like "2-1" or "2:1"
        for sk in (f"{home_score}-{away_score}", f"{home_score}:{away_score}"):
            if sk in dc:
                v = dc[sk]
                if isinstance(v, dict):
                    num = _pick_case_insensitive(v, ("ev_pl", "pl", "house_pl", "net_pl", "val"))
                    if num is not None:
                        return num
                else:
                    num = _to_float_opt(v)
                    if num is not None:
                        return num
        # Case 2b: rows/cols/cells inside dc_grid
        cells = dc.get("cells")
        if isinstance(cells, list) and cells:
            r_idx = min(home_score, len(cells) - 1)
            row = cells[r_idx]
            if isinstance(row, list) and row:
                c_idx = min(away_score, len(row) - 1)
                cell = row[c_idx]
                if isinstance(cell, dict):
                    num = _pick_case_insensitive(cell, ("ev_pl", "pl", "house_pl", "net_pl", "val"))
                    if num is not None:
                        return num
                else:
                    num = _to_float_opt(cell)
                    if num is not None:
                        return num
    elif isinstance(dc, list) and dc and isinstance(dc[0], list):
        r_idx = min(home_score, len(dc) - 1)
        row = dc[r_idx]
        if row:
            c_idx = min(away_score, len(row) - 1)
            cell = row[c_idx]
            if isinstance(cell, dict):
                num = _pick_case_insensitive(cell, ("ev_pl", "pl", "house_pl", "net_pl", "val"))
                if num is not None:
                    return num
            else:
                num = _to_float_opt(cell)
                if num is not None:
                    return num

    return None


def _match_margin_row(rows: List[Dict[str, Any]], fav_margin: int, fav_spread: Optional[float]) -> int:
    for idx, r in enumerate(rows):
        rk = str(r.get("key") or "")
        rng = norm_margin_range(r.get("range"))

        if rk == "DOG_WIN" or re.match(r"^Win$", rng, re.I):
            if fav_margin <= 0:
                return idx
            continue
        if rk == "FAV_COV" and fav_spread is not None:
            if fav_margin + fav_spread > 0:
                return idx
            continue
        if rk == "DOG_COV" and fav_spread is not None:
            if fav_margin + fav_spread <= 0:
                return idx
            continue
        if rk == "FAV_WIN_NO_COV" and fav_spread is not None and not rng:
            if fav_margin > 0 and fav_margin + fav_spread <= 0:
                return idx
            continue

        m_plus = re.match(r"^(\d+)\+$", rng)
        if m_plus:
            if fav_margin >= int(m_plus.group(1)):
                return idx
            continue
        m_band = re.match(r"^(\d+)-(\d+)$", rng)
        if m_band:
            lo, hi = int(m_band.group(1)), int(m_band.group(2))
            if lo <= fav_margin <= hi:
                return idx
            continue
        m_eq = re.match(r"^(\d+)$", rng)
        if m_eq:
            if fav_margin == int(m_eq.group(1)):
                return idx
            continue

    if fav_margin <= 0:
        for idx, r in enumerate(rows):
            if str(r.get("key") or "") in ("DOG_WIN", "DOG_COV"):
                return idx
        return len(rows) - 1
    best_idx = 0
    best_dist = 10**9
    for idx, r in enumerate(rows):
        rng = norm_margin_range(r.get("range"))
        nums = [int(x) for x in re.findall(r"\d+", rng)]
        if not nums:
            continue
        d = min(abs(fav_margin - n) for n in nums)
        if d < best_dist:
            best_dist = d
            best_idx = idx
    return best_idx


def _match_total_col(cols: List[Dict[str, Any]], total_pts: int, total_line: Optional[float]) -> int:
    for idx, c in enumerate(cols):
        rng = norm_col_range(c.get("range"))
        m_le = re.match(r"^≤(\d+(?:\.\d+)?)$", rng)
        if m_le:
            if total_pts <= float(m_le.group(1)):
                return idx
            continue
        m_ge = re.match(r"^≥(\d+(?:\.\d+)?)$", rng)
        if m_ge:
            if total_pts >= float(m_ge.group(1)):
                return idx
            continue
        m_band = re.match(r"^(\d+(?:\.\d+)?)-(\d+(?:\.\d+)?)$", rng)
        if m_band:
            if float(m_band.group(1)) <= total_pts <= float(m_band.group(2)):
                return idx
            continue

    if total_line is not None and len(cols) >= 2:
        want_side = "OVER" if total_pts > total_line else "UNDER"
        for idx, c in enumerate(cols):
            if str(c.get("side") or "").upper() == want_side:
                return idx

    best_idx = 0
    best_dist = 10**9
    for idx, c in enumerate(cols):
        rng = norm_col_range(c.get("range"))
        nums = [float(x) for x in re.findall(r"\d+(?:\.\d+)?", rng)]
        if not nums:
            continue
        d = min(abs(total_pts - n) for n in nums)
        if d < best_dist:
            best_dist = d
            best_idx = idx
    return best_idx


def evaluate_realized_house_pl(
    match: Dict[str, Any],
    book_map: Dict[str, Any],
    home_score: int,
    away_score: int,
    mode: str = "pregame",
) -> Optional[Tuple[float, float, str]]:
    sport = str(book_map.get("sport") or match.get("sport") or "").upper()
    raw_m2d = book_map.get("matrix_2d") or {}
    pre_snap = raw_m2d.get("pregame_snapshot") if isinstance(raw_m2d, dict) else None
    ingame_snap = raw_m2d.get("ingame_current") if isinstance(raw_m2d, dict) else None
    pre_stake, _, full_stake = extract_stake_breakdown(book_map)
    is_full = str(mode).lower() == "full"

    # ---- SOCCER path (1X2 + O/U additive pl/ou/line, plus dc_grid fallback) ----
    if sport == "SOCCER":
        candidates_order = (
            [(ingame_snap, full_stake, "ingame"), (raw_m2d, full_stake, "raw_latest"), (pre_snap, pre_stake, "pregame_fallback")]
            if is_full
            else [(pre_snap, pre_stake, "pregame"), (raw_m2d, pre_stake, "raw_fallback")]
        )
        for container, stk, tag in candidates_order:
            pl_val = _eval_soccer_container(container, home_score, away_score)
            if pl_val is not None:
                return float(pl_val), stk, tag

        # Print rich one-line diagnostic if Soccer schema still couldn't be evaluated
        pre_k = list(pre_snap.keys()) if isinstance(pre_snap, dict) else None
        ig_k = list(ingame_snap.keys()) if isinstance(ingame_snap, dict) else None
        print(
            f"[DEBUG][SOCCER_MATRIX] {match.get('match_key')} unable to eval | "
            f"top_keys={list(raw_m2d.keys()) if isinstance(raw_m2d, dict) else None} | "
            f"pre_keys={pre_k} | ig_keys={ig_k} | pl_sample={str(raw_m2d.get('pl'))[:120] if isinstance(raw_m2d, dict) else ''}"
        )
        return None

    # ---- NBA / NFL path (4x4 / dynamic margin x total grid) ----
    grid: Optional[Dict[str, Any]] = None
    stake: float = 0.0
    source_tag: str = "pregame"

    if is_full:
        ig_grid = _extract_grid(ingame_snap)
        if ig_grid is not None:
            grid, stake, source_tag = ig_grid, full_stake, "ingame"
        else:
            raw_grid = _extract_grid(raw_m2d)
            if raw_grid is not None:
                grid, stake, source_tag = raw_grid, full_stake, "raw_latest"
            else:
                pre_grid = _extract_grid(pre_snap)
                if pre_grid is not None:
                    grid, stake, source_tag = pre_grid, pre_stake, "pregame_fallback"
    else:
        pre_grid = _extract_grid(pre_snap)
        if pre_grid is not None:
            grid, stake, source_tag = pre_grid, pre_stake, "pregame"
        else:
            raw_grid = _extract_grid(raw_m2d)
            if raw_grid is not None:
                grid, stake, source_tag = raw_grid, pre_stake, "raw_fallback"

    if grid is None:
        return None

    home_raw = str(match.get("home_team") or "")
    away_raw = str(match.get("away_team") or "")
    fav_team = str(grid.get("fav_team") or home_raw)
    fav_is_home = team_matches(sport, fav_team, home_raw) or not team_matches(sport, fav_team, away_raw)

    fav_score = home_score if fav_is_home else away_score
    dog_score = away_score if fav_is_home else home_score
    fav_margin = fav_score - dog_score
    total_pts = home_score + away_score

    fav_spread = parse_line_num(grid.get("fav_spread"))
    total_line = parse_line_num(grid.get("total_line"))

    rows = grid["rows"]
    cols = grid["cols"]
    cells = grid["cells"]

    r_idx = _match_margin_row(rows, fav_margin, fav_spread)
    c_idx = _match_total_col(cols, total_pts, total_line)

    if r_idx < len(cells) and c_idx < len(cells[r_idx]):
        cell = cells[r_idx][c_idx]
        if isinstance(cell, dict) and cell.get("valid") and cell.get("ev_pl") is not None:
            return float(cell["ev_pl"]), stake, source_tag

    if r_idx < len(cells):
        for offset in (1, -1, 2, -2):
            nc = c_idx + offset
            if 0 <= nc < len(cells[r_idx]):
                cell = cells[r_idx][nc]
                if isinstance(cell, dict) and cell.get("valid") and cell.get("ev_pl") is not None:
                    return float(cell["ev_pl"]), stake, source_tag
    return None


# ==================== SUPABASE QUERIES ====================
def fetch_slate_data(
    supa_url: str,
    secret_key: str,
    start_utc: datetime,
    end_utc: datetime,
    recap_key: str,
    sports_set: Set[str],
) -> Tuple[List[Dict[str, Any]], Dict[str, Dict[str, Any]], Dict[str, bool]]:
    base = supa_url.rstrip("/") + "/rest/v1"
    headers = supabase_headers(secret_key)
    sp_filter = f"in.({','.join(sorted(sports_set))})"

    r_m = requests.get(
        f"{base}/matches",
        headers=headers,
        params=[
            ("select", "match_key,sport,league,home_team,away_team,kickoff_at,status,result_data,updated_at"),
            ("sport", sp_filter),
            ("kickoff_at", f"gte.{start_utc.strftime('%Y-%m-%dT%H:%M:%SZ')}"),
            ("kickoff_at", f"lte.{end_utc.strftime('%Y-%m-%dT%H:%M:%SZ')}"),
            ("order", "kickoff_at.asc"),
            ("limit", "400"),
        ],
        timeout=25,
    )
    r_m.raise_for_status()
    matches = r_m.json() or []

    # Fetch book_maps directly for the slate's match_keys (chunked to avoid URL length & 500-row cap)
    bm_by_key: Dict[str, Dict[str, Any]] = {}
    all_keys = [m["match_key"] for m in matches if m.get("match_key")]
    chunk_size = 75
    for i in range(0, len(all_keys), chunk_size):
        chunk = all_keys[i : i + chunk_size]
        in_expr = "in.(" + ",".join(chunk) + ")"
        r_bm = requests.get(
            f"{base}/book_maps",
            headers=headers,
            params={
                "select": "match_key,sport,total_stake_usd,matrix_2d,summary,updated_at",
                "match_key": in_expr,
                "limit": str(len(chunk) + 10),
            },
            timeout=25,
        )
        r_bm.raise_for_status()
        for row in r_bm.json() or []:
            if row.get("match_key"):
                bm_by_key[row["match_key"]] = row

    sent_by_mode = {"pregame": False, "full": False}
    r_chk = requests.get(
        f"{base}/tg_dispatches",
        headers=headers,
        params={
            "select": "match_key,lang",
            "match_key": f"eq.{recap_key}",
            "lang": f"in.({MODE_META['pregame']['db_lang']},{MODE_META['full']['db_lang']},vi_recap_soc,vi_recap_soc_full)",
            "limit": "10",
        },
        timeout=15,
    )
    if r_chk.status_code == 200:
        for row in r_chk.json() or []:
            lg = str(row.get("lang") or "")
            if lg in (MODE_META["pregame"]["db_lang"], "vi_recap_soc"):
                sent_by_mode["pregame"] = True
            elif lg in (MODE_META["full"]["db_lang"], "vi_recap_soc_full"):
                sent_by_mode["full"] = True

    return matches, bm_by_key, sent_by_mode


def record_recap_dispatch(
    supa_url: str,
    secret_key: str,
    recap_key: str,
    db_lang: str,
    sport_tag: str,
    channel_id: str,
    message_id: Optional[int],
    total_stake: float,
    target_date_utc: datetime,
) -> None:
    base = supa_url.rstrip("/") + "/rest/v1"
    headers = {
        **supabase_headers(secret_key),
        "Prefer": "resolution=merge-duplicates,return=minimal",
    }
    payload = {
        "match_key": recap_key,
        "lang": db_lang,
        "sport": sport_tag,
        "channel_id": str(channel_id),
        "message_id": message_id,
        "stake_usd": round(float(total_stake or 0), 2),
        "kickoff_at": target_date_utc.isoformat(),
        "sent_at": datetime.now(timezone.utc).isoformat(),
    }
    r = requests.post(f"{base}/tg_dispatches", headers=headers, json=payload, timeout=15)
    if r.status_code not in (200, 201, 204):
        print(f"[WARN] Failed recording {db_lang} recap dispatch {recap_key}: {r.status_code} {r.text[:200]}", file=sys.stderr)


# ==================== TELEGRAM CAPTION ====================
def _fmt_game_vol_note(g: Dict[str, Any]) -> str:
    pre = float(g.get("pregame_stake_usd") or g.get("total_stake_usd") or 0)
    ig = float(g.get("ingame_stake_usd") or 0)
    full = float(g.get("full_stake_usd") or max(pre, pre + ig))
    if full <= 0:
        return ""
    if ig >= 1000:
        return f" (Pre {fmt_money_unsigned(pre)} · In-game +{fmt_money_unsigned(ig)} · Tổng {fmt_money_unsigned(full)})"
    return f" (Tổng {fmt_money_unsigned(full)})"


def build_recap_caption_vi(meta: Dict[str, Any], mode: str, ingame_count: int = 0, is_soccer: bool = False) -> str:
    mm = MODE_META[mode]
    tot_pl = float(meta["total_pl"])
    tot_r = round_display_money(tot_pl)
    tot_pre = float(meta.get("total_pregame_stake") or meta.get("total_stake") or 0)
    tot_ig = float(meta.get("total_ingame_stake") or 0)
    tot_full = float(meta.get("total_full_stake") or max(tot_pre, tot_pre + tot_ig))
    ig_txt = f"+{fmt_money_unsigned(tot_ig)}" if tot_ig >= 1000 else "$0"

    title_prefix = "TỔNG KẾT BÓNG ĐÁ" if is_soccer else "TỔNG KẾT THỊ TRƯỜNG"
    headline = (
        f"Chị cái lời ước tính <b>{fmt_money_signed(tot_r)}</b>"
        if tot_r > 0
        else (f"Chị cái lỗ ước tính <b>{fmt_money_signed(tot_r)}</b>" if tot_r < 0 else "Chị cái hòa <b>$0</b>")
    )

    lines = [
        f"📊 <b>{title_prefix} ({mm['caption_tag']}) · {meta['weekday_str']} {meta['date_str']}</b>",
        f"🏦 {headline} ({meta['house_wins']}/{meta['total_games']} trận Chị cái lời).",
        f"💰 Khối lượng giao dịch: <b>Tổng {fmt_money_unsigned(tot_full)}</b> (Pre-game <b>{fmt_money_unsigned(tot_pre)}</b> · In-game <b>{ig_txt}</b>)",
    ]
    if mode == "full" and ingame_count > 0:
        lines.append(f"⚡ Đã cập nhật dữ liệu in-game cho {ingame_count}/{meta['total_games']} trận.")
    lines.append("")

    for sp in (("SOCCER",) if is_soccer else ("NFL", "NBA")):
        st = meta["sport_stats"].get(sp)
        if not st:
            continue
        icon = "⚽" if sp == "SOCCER" else ("🏈" if sp == "NFL" else "🏀")
        lbl = "Bóng đá" if sp == "SOCCER" else sp
        sp_pre = float(st.get("pregame_stake") or st.get("stake") or 0)
        sp_ig = float(st.get("ingame_stake") or 0)
        sp_full = float(st.get("full_stake") or max(sp_pre, sp_pre + sp_ig))
        sp_ig_txt = f"+{fmt_money_unsigned(sp_ig)}" if sp_ig >= 1000 else "$0"
        lines.append(
            f"{icon} <b>{lbl}:</b> {fmt_money_signed(st['pl'])} ({st['wins']}/{st['count']} lời · "
            f"Pre {fmt_money_unsigned(sp_pre)} · In-game {sp_ig_txt} · Tổng {fmt_money_unsigned(sp_full)})"
        )

    bw = meta.get("biggest_win")
    bl = meta.get("biggest_loss")
    for tag, item, sign_ok in (("🟢 Lời đậm nhất", bw, lambda v: v > 0), ("🔴 Lỗ đậm nhất", bl, lambda v: v < 0)):
        if item and sign_ok(round_display_money(float(item["realized_pl"]))):
            if item["sport"] == "SOCCER":
                t_lbl = f"{_safe_team_short_label('SOCCER', item['home_team'])}–{_safe_team_short_label('SOCCER', item['away_team'])}"
                sc_lbl = f"{item['home_score']}–{item['away_score']}"
            else:
                t_lbl = f"{format_team_short(item['sport'], item['away_team'])}–{format_team_short(item['sport'], item['home_team'])}"
                sc_lbl = f"{item['away_score']}–{item['home_score']}"
            lines.append(
                f"{tag}: <b>{t_lbl}</b> ({sc_lbl}) · <b>{fmt_money_signed(item['realized_pl'])}</b>{_fmt_game_vol_note(item)}"
            )

    lines.append("")
    lines.append(f"💡 {mm['summary_note']} Không phải trận nào nhà cái cũng thắng, nhưng nhìn tổng thể cả ngày sẽ thấy bức tranh dòng tiền rõ nhất.")
    lines.append("🔒 Sir Handicap · sirhandi-web.vercel.app")

    caption = "\n".join(lines)
    if len(caption) > 1010:
        caption = caption[:1005].rstrip() + "…"
    return caption


def run_scope_group(
    scope_name: str,
    sports_set: Set[str],
    target_vn: datetime,
    modes_to_run: List[str],
    dry_run: bool,
    force: bool,
    archive_only: bool,
    supa_url: str,
    supa_secret: str,
    tg_token: str,
    tg_chat_id: str,
    tg_archive_chat_id: str,
    protect_content: bool,
) -> int:
    is_soccer = sports_set == {"SOCCER"}
    if is_soccer:
        slate_start_vn = (target_vn - timedelta(days=1)).replace(hour=12, minute=30, second=0, microsecond=0)
        slate_end_vn = target_vn.replace(hour=12, minute=30, second=0, microsecond=0)
        recap_key = f"RECAP_SOC_{target_vn.strftime('%Y%m%d')}"
        sport_tag = "SOCCER_RECAP"
        file_prefix = "SirHandicap_SoccerRecap"
    else:
        slate_start_vn = (target_vn - timedelta(days=1)).replace(hour=21, minute=0, second=0, microsecond=0)
        slate_end_vn = target_vn.replace(hour=12, minute=30, second=0, microsecond=0)
        recap_key = f"RECAP_{target_vn.strftime('%Y%m%d')}"
        sport_tag = "US_RECAP"
        file_prefix = "SirHandicap_DailyRecap"

    slate_start_utc = slate_start_vn.astimezone(timezone.utc)
    slate_end_utc = slate_end_vn.astimezone(timezone.utc)
    archive_enabled = bool(tg_archive_chat_id and tg_archive_chat_id != tg_chat_id)

    print(
        f"[INFO] Scope={scope_name} ({sorted(sports_set)}) | date={target_vn.strftime('%Y-%m-%d')} | "
        f"modes={modes_to_run} | slate={slate_start_vn.strftime('%d/%m %H:%M')}..{slate_end_vn.strftime('%d/%m %H:%M')} VN | "
        f"dry_run={dry_run} | archive_only={archive_only} | force={force}"
    )

    matches, bm_by_key, sent_by_mode = fetch_slate_data(
        supa_url, supa_secret, slate_start_utc, slate_end_utc, recap_key, sports_set
    )

    if is_soccer:
        before_n = len(matches)
        matches = deduplicate_soccer_matches(matches, bm_by_key)
        print(f"[INFO] Soccer dedup: {before_n} raw rows -> {len(matches)} unique matches.")

    active_modes = [m for m in modes_to_run if dry_run or force or archive_only or not sent_by_mode.get(m)]
    if not active_modes:
        print(f"[INFO] Recap {recap_key} already dispatched for {modes_to_run}. Use --force to re-send.")
        return 0

    candidates = [
        m for m in matches
        if str(m.get("sport") or "").upper() in sports_set and m.get("match_key") in bm_by_key
    ]
    print(f"[INFO] Scope={scope_name}: {len(candidates)} matches have Book Maps in slate window.")
    if not candidates:
        print(f"[INFO] No {scope_name} games with Book Maps to summarize for this date.")
        return 0

    espn_dates = [
        (target_vn - timedelta(days=2)).strftime("%Y%m%d"),
        (target_vn - timedelta(days=1)).strftime("%Y%m%d"),
        target_vn.strftime("%Y%m%d"),
    ]
    espn_scores: List[Dict[str, Any]] = []
    for sp in sorted(sports_set):
        fetched = fetch_espn_final_scores(sp, espn_dates, soccer_fallback=False)
        print(f"[INFO] ESPN completed scores fetched for {sp}: {len(fetched)}")
        espn_scores.extend(fetched)

    scored_candidates: List[Tuple[Dict[str, Any], int, int]] = []
    unmatched_soccer: List[Dict[str, Any]] = []
    skipped_no_score = 0
    for m in candidates:
        score = resolve_final_score(m, espn_scores)
        if score is None:
            if is_soccer:
                unmatched_soccer.append(m)
            else:
                skipped_no_score += 1
                print(f"[SKIP][NO_FINAL_SCORE] {m['match_key']} ({m.get('away_team')} @ {m.get('home_team')})")
            continue
        scored_candidates.append((m, score[0], score[1]))

    if is_soccer and unmatched_soccer:
        print(f"[INFO] Retrying {len(unmatched_soccer)} unmatched soccer fixtures via per-league ESPN endpoints...")
        fallback_scores = fetch_espn_final_scores("SOCCER", espn_dates, soccer_fallback=True)
        espn_scores.extend(fallback_scores)
        for m in unmatched_soccer:
            score = resolve_final_score(m, espn_scores)
            if score is None:
                skipped_no_score += 1
                print(f"[SKIP][NO_FINAL_SCORE] {m['match_key']} ({m.get('league')} | {m.get('home_team')} vs {m.get('away_team')})")
            else:
                scored_candidates.append((m, score[0], score[1]))

    if not scored_candidates:
        print(f"[INFO] Scope={scope_name}: no completed games matched yet.")
        return 0

    graded_by_mode: Dict[str, List[Dict[str, Any]]] = {}
    meta_by_mode: Dict[str, Dict[str, Any]] = {}

    for idx_m, mode in enumerate(active_modes):
        graded_games: List[Dict[str, Any]] = []
        skipped_no_matrix = 0
        ingame_count = 0

        for m, h_score, a_score in scored_candidates:
            key = m["match_key"]
            sp = str(m.get("sport") or "").upper()
            bm = bm_by_key[key]
            pre_stk, ig_stk, full_stk = extract_stake_breakdown(bm)
            eval_res = evaluate_realized_house_pl(m, bm, h_score, a_score, mode=mode)
            if eval_res is None:
                skipped_no_matrix += 1
                print(f"[SKIP][{mode}][NO_MATRIX] {key}")
                continue

            realized_pl, active_stake, src_tag = eval_res
            if src_tag == "ingame" or ig_stk >= 1000:
                ingame_count += 1
            graded_games.append(
                {
                    "match_key": key,
                    "sport": sp,
                    "league": str(m.get("league") or ""),
                    "home_team": m.get("home_team"),
                    "away_team": m.get("away_team"),
                    "home_code": canonical_code(sp, m.get("home_team")),
                    "away_code": canonical_code(sp, m.get("away_team")),
                    "home_score": h_score,
                    "away_score": a_score,
                    "total_stake_usd": active_stake,
                    "pregame_stake_usd": pre_stk,
                    "ingame_stake_usd": ig_stk,
                    "full_stake_usd": full_stk,
                    "realized_pl": realized_pl,
                    "source_tag": src_tag,
                }
            )
            ig_log = f"+{fmt_money_unsigned(ig_stk)}" if ig_stk >= 1000 else "$0"
            if sp == "SOCCER":
                pair_log = f"{m.get('home_team')} {h_score}-{a_score} {m.get('away_team')}"
            else:
                pair_log = f"{m.get('away_team')} {a_score}-{h_score} {m.get('home_team')}"
            print(
                f"[GRADED][{mode}:{src_tag}] {sp} {pair_log} -> "
                f"House {fmt_money_signed(realized_pl)} | "
                f"Vol: Pre {fmt_money_unsigned(pre_stk)}, In-game {ig_log}, Tổng {fmt_money_unsigned(full_stk)}"
            )

        print(
            f"[INFO][{scope_name}][{mode}] Graded {len(graded_games)}/{len(candidates)} games "
            f"(ingame_updated={ingame_count}, skipped_no_score={skipped_no_score}, skipped_no_matrix={skipped_no_matrix})."
        )
        if not graded_games:
            continue

        graded_by_mode[mode] = graded_games
        png_bytes, meta = render_daily_recap_card_vi(
            graded_games, target_vn, logo_path=DEFAULT_LOGO, mode=mode
        )
        meta_by_mode[mode] = meta
        fname = f"{file_prefix}_{target_vn.strftime('%Y%m%d')}_{MODE_META[mode]['file_tag']}_vi.png"
        caption = build_recap_caption_vi(meta, mode=mode, ingame_count=ingame_count, is_soccer=is_soccer)

        if dry_run:
            out_dir = os.path.join(REPO_ROOT, "out_cards")
            os.makedirs(out_dir, exist_ok=True)
            out_path = os.path.join(out_dir, fname)
            with open(out_path, "wb") as f:
                f.write(png_bytes)
            print(
                f"[DRY-RUN][{scope_name}][{mode}] Rendered {fname} ({len(png_bytes)} B) | "
                f"Net House P/L: {fmt_money_signed(meta['total_pl'])} | "
                f"Pre: {fmt_money_unsigned(meta['total_pregame_stake'])} | "
                f"In-game: +{fmt_money_unsigned(meta['total_ingame_stake'])} | "
                f"Tổng: {fmt_money_unsigned(meta['total_full_stake'])}"
            )
            print(f"\n--- Preview Caption ({scope_name}/{mode}, {len(caption)} chars) ---\n{caption}\n")
            continue

        db_lang = (
            ("vi_recap_soc_full" if mode == "full" else "vi_recap_soc")
            if is_soccer
            else MODE_META[mode]["db_lang"]
        )

        if archive_only:
            if not tg_archive_chat_id:
                print("[ERROR] --archive-only requires TELEGRAM_ARCHIVE_CHAT_ID secret.", file=sys.stderr)
                return 1
            arch_thread = env_int("TELEGRAM_ARCHIVE_THREAD_RECAP", 0) or None
            arch_id = send_telegram_photo(
                bot_token=tg_token,
                chat_id=tg_archive_chat_id,
                png_bytes=png_bytes,
                filename=fname,
                caption_html=caption,
                protect_content=False,
                thread_id=arch_thread,
            )
            print(f"[ARCHIVE_ONLY][{scope_name}][{mode}] {recap_key} -> archive_chat={tg_archive_chat_id} msg_id={arch_id}")
        else:
            recap_thread = env_int("TELEGRAM_THREAD_RECAP", 0) or None
            msg_id = send_telegram_photo(
                bot_token=tg_token,
                chat_id=tg_chat_id,
                png_bytes=png_bytes,
                filename=fname,
                caption_html=caption,
                protect_content=protect_content,
                thread_id=recap_thread,
            )
            record_recap_dispatch(
                supa_url=supa_url,
                secret_key=supa_secret,
                recap_key=recap_key,
                db_lang=db_lang,
                sport_tag=sport_tag,
                channel_id=tg_chat_id,
                message_id=msg_id,
                total_stake=meta["total_full_stake"] if mode == "full" else meta["total_pregame_stake"],
                target_date_utc=slate_end_utc,
            )
            print(f"[SENT][{scope_name}][{mode}] {recap_key} -> vip_chat={tg_chat_id} msg_id={msg_id}")

            if archive_enabled:
                time.sleep(0.5)
                try:
                    arch_thread = env_int("TELEGRAM_ARCHIVE_THREAD_RECAP", 0) or None
                    arch_id = send_telegram_photo(
                        bot_token=tg_token,
                        chat_id=tg_archive_chat_id,
                        png_bytes=png_bytes,
                        filename=fname,
                        caption_html=caption,
                        protect_content=False,
                        thread_id=arch_thread,
                    )
                    print(f"[ARCHIVE][{scope_name}][{mode}] {recap_key} -> archive_chat={tg_archive_chat_id} msg_id={arch_id}")
                except Exception as err:
                    print(f"[WARN][ARCHIVE][{mode}] Failed mirroring recap: {err}", file=sys.stderr)

        if idx_m < len(active_modes) - 1:
            time.sleep(1.2)

    if "pregame" in meta_by_mode and "full" in meta_by_mode:
        mp = meta_by_mode["pregame"]
        mf = meta_by_mode["full"]
        print(f"================ SO SÁNH ({scope_name.upper()}) TRƯỚC TRẬN vs CẢ TRẬN ================")
        print(
            f"  TRƯỚC TRẬN : {fmt_money_signed(mp['total_pl'])} "
            f"({mp['house_wins']}/{mp['total_games']} lời) | Pre-game {fmt_money_unsigned(mp['total_pregame_stake'])}"
        )
        print(
            f"  CẢ TRẬN    : {fmt_money_signed(mf['total_pl'])} "
            f"({mf['house_wins']}/{mf['total_games']} lời) | Tổng {fmt_money_unsigned(mf['total_full_stake'])} "
            f"(In-game +{fmt_money_unsigned(mf['total_ingame_stake'])})"
        )
        print(
            f"  CHÊNH LỆCH : ΔP/L {fmt_money_signed(mf['total_pl'] - mp['total_pl'])} "
            f"| Tiền in-game thêm vào: +{fmt_money_unsigned(mf['total_ingame_stake'])}"
        )
        pre_map = {g["match_key"]: g for g in graded_by_mode["pregame"]}
        deltas = []
        for gf in graded_by_mode["full"]:
            gp = pre_map.get(gf["match_key"])
            if gp:
                d_pl = gf["realized_pl"] - gp["realized_pl"]
                lbl = (
                    f"{gf['home_team']} vs {gf['away_team']}"
                    if is_soccer
                    else f"{gf['away_code']}-{gf['home_code']}"
                )
                deltas.append((abs(d_pl), lbl, gp["realized_pl"], gf["realized_pl"], d_pl, gf["pregame_stake_usd"], gf["ingame_stake_usd"], gf["full_stake_usd"]))
        deltas.sort(reverse=True)
        for _, lbl, pl_p, pl_f, d_pl, s_pre, s_ig, s_full in deltas[:8]:
            print(
                f"    • {lbl}: P/L {fmt_money_signed(pl_p)} -> {fmt_money_signed(pl_f)} "
                f"(Δ {fmt_money_signed(d_pl)}) | Vol: Pre {fmt_money_unsigned(s_pre)} + Live {fmt_money_unsigned(s_ig)} = {fmt_money_unsigned(s_full)}"
            )

    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="Sir Handicap Daily House P/L Treemap Recap (VI v1.4).")
    parser.add_argument("--dry-run", action="store_true", help="Render PNG(s) to out_cards/ without sending.")
    parser.add_argument("--archive-only", action="store_true", help="Send test card ONLY to Archive Channel.")
    parser.add_argument("--scope", choices=["us", "soccer", "all"], default="", help="us (NBA+NFL) | soccer | all")
    parser.add_argument("--mode", choices=["pregame", "full", "both"], default="")
    parser.add_argument("--date", default="", help="Target VN recap date YYYY-MM-DD (default: today VN).")
    parser.add_argument("--force", action="store_true")
    parser.add_argument("--sports", default="", help="Optional override, e.g. NBA,NFL or SOCCER")
    args = parser.parse_args()

    supa_url = env_str("SUPABASE_URL") or env_str("NEXT_PUBLIC_SUPABASE_URL")
    supa_secret = env_str("SUPABASE_SECRET_KEY") or env_str("SUPABASE_SERVICE_ROLE_KEY")
    tg_token = env_str("TELEGRAM_BOT_TOKEN")
    tg_chat_id = env_str("TELEGRAM_CHAT_ID")
    tg_archive_chat_id = env_str("TELEGRAM_ARCHIVE_CHAT_ID")
    protect_content = env_bool("TG_PROTECT_CONTENT", True)

    dry_run = args.dry_run or env_bool("DRY_RUN", False)
    archive_only = args.archive_only or env_bool("ARCHIVE_ONLY", False)
    force = args.force or env_bool("FORCE_RESEND", False)
    mode_arg = (args.mode or env_str("RECAP_MODE", "pregame")).strip().lower()
    if mode_arg not in ("pregame", "full", "both"):
        mode_arg = "pregame"
    modes_to_run = ["pregame", "full"] if mode_arg == "both" else [mode_arg]

    scope_arg = (args.scope or env_str("RECAP_SCOPE", "us")).strip().lower()
    if args.sports.strip() and not args.scope:
        sp_set = {s.strip().upper() for s in args.sports.split(",") if s.strip().upper() in ("NBA", "NFL", "SOCCER")}
        if sp_set == {"SOCCER"}:
            scope_arg = "soccer"
        elif "SOCCER" in sp_set:
            scope_arg = "all"
        else:
            scope_arg = "us"

    if not supa_url or not supa_secret:
        print("[ERROR] Missing SUPABASE_URL or SUPABASE_SECRET_KEY.", file=sys.stderr)
        return 1
    if not dry_run and not tg_token:
        print("[ERROR] Missing TELEGRAM_BOT_TOKEN.", file=sys.stderr)
        return 1
    if not dry_run and not archive_only and not tg_chat_id:
        print("[ERROR] Missing TELEGRAM_CHAT_ID.", file=sys.stderr)
        return 1

    now_vn = datetime.now(VN_TZ)
    if args.date.strip():
        target_vn = datetime.strptime(args.date.strip(), "%Y-%m-%d").replace(tzinfo=VN_TZ)
    else:
        target_vn = now_vn.replace(hour=0, minute=0, second=0, microsecond=0)

    scopes_plan: List[Tuple[str, Set[str]]] = []
    if scope_arg in ("us", "all"):
        scopes_plan.append(("us", {"NBA", "NFL"}))
    if scope_arg in ("soccer", "all"):
        scopes_plan.append(("soccer", {"SOCCER"}))

    rc = 0
    for s_name, s_set in scopes_plan:
        rc_s = run_scope_group(
            scope_name=s_name,
            sports_set=s_set,
            target_vn=target_vn,
            modes_to_run=modes_to_run,
            dry_run=dry_run,
            force=force,
            archive_only=archive_only,
            supa_url=supa_url,
            supa_secret=supa_secret,
            tg_token=tg_token,
            tg_chat_id=tg_chat_id,
            tg_archive_chat_id=tg_archive_chat_id,
            protect_content=protect_content,
        )
        if rc_s != 0:
            rc = rc_s
    return rc


if __name__ == "__main__":
    raise SystemExit(main())
