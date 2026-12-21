"""
Automated Daily Market Recap (Post-Game House P/L Treemap PNG) -> Telegram VIP & Archive Channels.
Pipeline:
  1. Reads finished NBA & NFL matches + frozen pregame_snapshot Book Maps from Supabase
     for the target VN recap date (slate window: prev day 21:00 VN -> target day 12:30 VN).
  2. Fetches official final scores from ESPN's free public scoreboard API (fallback: Supabase result_data).
  3. Maps actual (fav_margin, total_points) onto the frozen 2D pregame Book Map to calculate
     each game's estimated realized House Profit/Loss.
  4. Renders a 1080x1350 Squarified Treemap PNG (Vietnamese) via render_recap.py.
  5. Sends to Telegram VIP Channel (protect_content=true) + mirrors to Archive Channel (unlocked),
     and logs RECAP_YYYYMMDD (lang='vi_recap') in public.tg_dispatches to prevent duplicates.
"""
from __future__ import annotations

import argparse
import os
import re
import sys
import time
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple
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
RECAP_DB_LANG = "vi_recap"

ESPN_ENDPOINTS = {
    "NBA": "https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard",
    "NFL": "https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard",
}

# Normalize ESPN / third-party team abbreviations to canonical codes used in rules.py
NBA_CODE_ALIAS: Dict[str, str] = {
    "GS": "GSW",
    "GOL": "GSW",
    "NY": "NYK",
    "NO": "NOP",
    "NOR": "NOP",
    "SA": "SAS",
    "SAN": "SAS",
    "UTAH": "UTA",
    "WSH": "WAS",
    "BRO": "BKN",
    "BRK": "BKN",
    "PHO": "PHX",
    "CHO": "CHA",
}

NFL_CODE_ALIAS: Dict[str, str] = {
    "WSH": "WAS",
    "JAC": "JAX",
    "LA": "LAR",
    "BLT": "BAL",
    "CLV": "CLE",
    "HST": "HOU",
    "ARZ": "ARI",
    "GNB": "GB",
    "KAN": "KC",
    "LVR": "LV",
    "NWE": "NE",
    "NOR": "NO",
    "SFO": "SF",
    "TAM": "TB",
}


def canonical_code(sport: str, raw: Any) -> str:
    s = str(raw or "").strip().upper()
    if not s:
        return ""
    if sport == "NBA":
        return NBA_CODE_ALIAS.get(s, s)
    if sport == "NFL":
        return NFL_CODE_ALIAS.get(s, s)
    return s


def team_matches(sport: str, a: Any, b: Any) -> bool:
    sa = str(a or "").strip()
    sb = str(b or "").strip()
    if not sa or not sb:
        return False
    ca = canonical_code(sport, sa)
    cb = canonical_code(sport, sb)
    if ca == cb:
        return True
    fa = format_team_full(sport, ca).lower()
    fb = format_team_full(sport, cb).lower()
    if fa and fb and (fa == fb or fa in fb or fb in fa):
        return True
    sha = format_team_short(sport, ca).lower()
    shb = format_team_short(sport, cb).lower()
    return bool(sha and shb and sha == shb)


# ==================== ESPN FINAL SCORES FETCHER ====================
def fetch_espn_final_scores(sport: str, yyyymmdd_dates: List[str]) -> List[Dict[str, Any]]:
    url = ESPN_ENDPOINTS.get(sport)
    if not url:
        return []
    out: List[Dict[str, Any]] = []
    seen_ids = set()
    for d_str in dict.fromkeys(yyyymmdd_dates):
        try:
            resp = requests.get(url, params={"dates": d_str, "limit": "100"}, timeout=15)
            if resp.status_code != 200:
                print(f"[WARN] ESPN {sport} ({d_str}) HTTP {resp.status_code}", file=sys.stderr)
                continue
            data = resp.json() or {}
        except Exception as err:
            print(f"[WARN] ESPN {sport} ({d_str}) fetch failed: {err}", file=sys.stderr)
            continue

        for ev in data.get("events") or []:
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
                    "home_score": h_score,
                    "away_score": a_score,
                }
            )
            if ev_id:
                seen_ids.add(ev_id)
    return out


def resolve_final_score(
    match: Dict[str, Any], espn_games: List[Dict[str, Any]]
) -> Optional[Tuple[int, int]]:
    """Returns (home_score, away_score) from ESPN first, then Supabase result_data fallback."""
    sport = str(match.get("sport") or "").upper()
    m_home = str(match.get("home_team") or "")
    m_away = str(match.get("away_team") or "")
    m_ko = parse_iso_utc(match.get("kickoff_at"))

    # 1. Match against ESPN official completed games
    for eg in espn_games:
        if eg["sport"] != sport:
            continue
        same_home = team_matches(sport, m_home, eg["home_abbr"]) or team_matches(sport, m_home, eg["home_name"])
        same_away = team_matches(sport, m_away, eg["away_abbr"]) or team_matches(sport, m_away, eg["away_name"])
        if same_home and same_away:
            if m_ko and eg["kickoff_dt"]:
                if abs((m_ko - eg["kickoff_dt"]).total_seconds()) > 18 * 3600:
                    continue
            return eg["home_score"], eg["away_score"]

        # Guard against rare neutral-site home/away swap
        swap_home = team_matches(sport, m_home, eg["away_abbr"]) or team_matches(sport, m_home, eg["away_name"])
        swap_away = team_matches(sport, m_away, eg["home_abbr"]) or team_matches(sport, m_away, eg["home_name"])
        if swap_home and swap_away:
            if m_ko and eg["kickoff_dt"] and abs((m_ko - eg["kickoff_dt"]).total_seconds()) <= 18 * 3600:
                return eg["away_score"], eg["home_score"]

    # 2. Fallback to Supabase result_data (if already populated)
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
            # US convention in MatchesDashboard is Away @ Home; if unsure, only use if numeric fields absent
            return int(m.group(2)), int(m.group(1))

    return None


# ==================== REALIZED HOUSE P/L EVALUATION ====================
def _match_margin_row(rows: List[Dict[str, Any]], fav_margin: int, fav_spread: Optional[float]) -> int:
    """Finds the row index matching actual fav_margin = fav_score - dog_score."""
    # First pass: exact range match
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

    # Fallback: closest row by distance to range bounds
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
    """Finds the column index matching actual total_pts = home_score + away_score."""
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

    # Fallback using side / line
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
    match: Dict[str, Any], book_map: Dict[str, Any], home_score: int, away_score: int
) -> Optional[Tuple[float, float]]:
    """
    Maps final score (home_score, away_score) into frozen pregame_snapshot Book Map.
    Returns (realized_pl_usd, pregame_total_stake_usd) or None if matrix unavailable.
    """
    sport = str(book_map.get("sport") or match.get("sport") or "").upper()
    raw_m2d = book_map.get("matrix_2d") or {}
    pre_snap = raw_m2d.get("pregame_snapshot") if isinstance(raw_m2d, dict) else None
    active_m2d = pre_snap if isinstance(pre_snap, dict) else raw_m2d

    stake = float(
        (pre_snap.get("total_stake_usd") if isinstance(pre_snap, dict) else None)
        or book_map.get("total_stake_usd")
        or 0
    )

    grid = active_m2d.get("grid_4x4") if isinstance(active_m2d, dict) else None
    if not (isinstance(grid, dict) and grid.get("rows") and grid.get("cols") and grid.get("cells")):
        grid = active_m2d.get("dynamic") if isinstance(active_m2d, dict) else None
    if not (isinstance(grid, dict) and grid.get("rows") and grid.get("cols") and grid.get("cells")):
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
            return float(cell["ev_pl"]), stake

    # If exact cell was marked invalid (rare), try nearest valid cell in same row
    if r_idx < len(cells):
        for offset in (1, -1, 2, -2):
            nc = c_idx + offset
            if 0 <= nc < len(cells[r_idx]):
                cell = cells[r_idx][nc]
                if isinstance(cell, dict) and cell.get("valid") and cell.get("ev_pl") is not None:
                    return float(cell["ev_pl"]), stake
    return None


# ==================== SUPABASE QUERIES ====================
def fetch_slate_data(
    supa_url: str, secret_key: str, start_utc: datetime, end_utc: datetime, recap_key: str
) -> Tuple[List[Dict[str, Any]], Dict[str, Dict[str, Any]], bool]:
    base = supa_url.rstrip("/") + "/rest/v1"
    headers = supabase_headers(secret_key)

    r_m = requests.get(
        f"{base}/matches",
        headers=headers,
        params=[
            ("select", "match_key,sport,league,home_team,away_team,kickoff_at,status,result_data,updated_at"),
            ("sport", "in.(NBA,NFL)"),
            ("kickoff_at", f"gte.{start_utc.strftime('%Y-%m-%dT%H:%M:%SZ')}"),
            ("kickoff_at", f"lte.{end_utc.strftime('%Y-%m-%dT%H:%M:%SZ')}"),
            ("order", "kickoff_at.asc"),
            ("limit", "250"),
        ],
        timeout=20,
    )
    r_m.raise_for_status()
    matches = r_m.json() or []

    r_bm = requests.get(
        f"{base}/book_maps",
        headers=headers,
        params={
            "select": "match_key,sport,total_stake_usd,matrix_2d,summary,updated_at",
            "sport": "in.(NBA,NFL)",
            "order": "total_stake_usd.desc",
            "limit": "250",
        },
        timeout=20,
    )
    r_bm.raise_for_status()
    bm_by_key = {row["match_key"]: row for row in (r_bm.json() or []) if row.get("match_key")}

    already_sent = False
    r_chk = requests.get(
        f"{base}/tg_dispatches",
        headers=headers,
        params={
            "select": "match_key",
            "match_key": f"eq.{recap_key}",
            "lang": f"eq.{RECAP_DB_LANG}",
            "limit": "1",
        },
        timeout=15,
    )
    if r_chk.status_code == 200 and (r_chk.json() or []):
        already_sent = True

    return matches, bm_by_key, already_sent


def record_recap_dispatch(
    supa_url: str,
    secret_key: str,
    recap_key: str,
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
        "lang": RECAP_DB_LANG,
        "sport": "US_RECAP",
        "channel_id": str(channel_id),
        "message_id": message_id,
        "stake_usd": round(float(total_stake or 0), 2),
        "kickoff_at": target_date_utc.isoformat(),
        "sent_at": datetime.now(timezone.utc).isoformat(),
    }
    r = requests.post(f"{base}/tg_dispatches", headers=headers, json=payload, timeout=15)
    if r.status_code not in (200, 201, 204):
        print(f"[WARN] Failed recording recap dispatch {recap_key}: {r.status_code} {r.text[:200]}", file=sys.stderr)


# ==================== TELEGRAM CAPTION ====================
def build_recap_caption_vi(meta: Dict[str, Any]) -> str:
    tot_pl = float(meta["total_pl"])
    tot_r = round_display_money(tot_pl)
    headline = (
        f"Chị cái lời ước tính <b>{fmt_money_signed(tot_r)}</b>"
        if tot_r > 0
        else (f"Chị cái lỗ ước tính <b>{fmt_money_signed(tot_r)}</b>" if tot_r < 0 else "Chị cái hòa <b>$0</b>")
    )

    lines = [
        f"📊 <b>TỔNG KẾT THỊ TRƯỜNG · {meta['weekday_str']} {meta['date_str']}</b>",
        f"🏦 {headline} ({meta['house_wins']}/{meta['total_games']} trận Chị cái lời).",
        "",
    ]

    for sp in ("NFL", "NBA"):
        st = meta["sport_stats"].get(sp)
        if not st:
            continue
        icon = "🏈" if sp == "NFL" else "🏀"
        lines.append(f"{icon} <b>{sp}:</b> {fmt_money_signed(st['pl'])} ({st['wins']}/{st['count']} trận lời)")

    bw = meta.get("biggest_win")
    bl = meta.get("biggest_loss")
    if bw and round_display_money(float(bw["realized_pl"])) > 0:
        a_sh = format_team_short(bw["sport"], bw["away_team"])
        h_sh = format_team_short(bw["sport"], bw["home_team"])
        lines.append(
            f"🟢 Lời đậm nhất: <b>{a_sh}–{h_sh}</b> ({bw['away_score']}–{bw['home_score']}) · <b>{fmt_money_signed(bw['realized_pl'])}</b>"
        )
    if bl and round_display_money(float(bl["realized_pl"])) < 0:
        a_sh = format_team_short(bl["sport"], bl["away_team"])
        h_sh = format_team_short(bl["sport"], bl["home_team"])
        lines.append(
            f"🔴 Lỗ đậm nhất: <b>{a_sh}–{h_sh}</b> ({bl['away_score']}–{bl['home_score']}) · <b>{fmt_money_signed(bl['realized_pl'])}</b>"
        )

    lines.append("")
    lines.append("💡 Không phải trận nào nhà cái cũng thắng, nhưng nhìn tổng thể cả ngày sẽ thấy bức tranh dòng tiền rõ nhất.")
    lines.append("🔒 Sir Handicap · sirhandi-web.vercel.app")
    return "\n".join(lines)


def main() -> int:
    parser = argparse.ArgumentParser(description="Generate & dispatch Sir Handicap Daily House P/L Treemap Recap (VI).")
    parser.add_argument("--dry-run", action="store_true", help="Render PNG to out_cards/ without sending to Telegram.")
    parser.add_argument("--date", default="", help="Target VN recap date YYYY-MM-DD (default: today VN).")
    parser.add_argument("--force", action="store_true", help="Re-send even if recap for this date was already recorded.")
    parser.add_argument("--sports", default="", help="Comma-separated sports filter (default: NBA,NFL).")
    args = parser.parse_args()

    supa_url = env_str("SUPABASE_URL") or env_str("NEXT_PUBLIC_SUPABASE_URL")
    supa_secret = env_str("SUPABASE_SECRET_KEY") or env_str("SUPABASE_SERVICE_ROLE_KEY")
    tg_token = env_str("TELEGRAM_BOT_TOKEN")
    tg_chat_id = env_str("TELEGRAM_CHAT_ID")
    tg_archive_chat_id = env_str("TELEGRAM_ARCHIVE_CHAT_ID")
    protect_content = env_bool("TG_PROTECT_CONTENT", True)

    dry_run = args.dry_run or env_bool("DRY_RUN", False)
    force = args.force or env_bool("FORCE_RESEND", False)
    sports_raw = args.sports.strip() or env_str("ALLOWED_SPORTS", "NBA,NFL")
    allowed_sports = {s.strip().upper() for s in sports_raw.split(",") if s.strip().upper() in ("NBA", "NFL")}
    if not allowed_sports:
        allowed_sports = {"NBA", "NFL"}

    if not supa_url or not supa_secret:
        print("[ERROR] Missing SUPABASE_URL or SUPABASE_SECRET_KEY.", file=sys.stderr)
        return 1
    if not dry_run and (not tg_token or not tg_chat_id):
        print("[ERROR] Missing TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID.", file=sys.stderr)
        return 1

    now_vn = datetime.now(VN_TZ)
    if args.date.strip():
        target_vn = datetime.strptime(args.date.strip(), "%Y-%m-%d").replace(tzinfo=VN_TZ)
    else:
        target_vn = now_vn.replace(hour=0, minute=0, second=0, microsecond=0)

    # Slate window for target VN date: prev day 21:00 VN -> target day 12:30 VN
    slate_start_vn = (target_vn - timedelta(days=1)).replace(hour=21, minute=0, second=0, microsecond=0)
    slate_end_vn = target_vn.replace(hour=12, minute=30, second=0, microsecond=0)
    slate_start_utc = slate_start_vn.astimezone(timezone.utc)
    slate_end_utc = slate_end_vn.astimezone(timezone.utc)

    recap_key = f"RECAP_{target_vn.strftime('%Y%m%d')}"
    archive_enabled = bool(tg_archive_chat_id and tg_archive_chat_id != tg_chat_id)

    print(
        f"[INFO] Daily Recap (VI) for {target_vn.strftime('%Y-%m-%d')} | "
        f"slate={slate_start_vn.strftime('%d/%m %H:%M')}..{slate_end_vn.strftime('%d/%m %H:%M')} VN | "
        f"dry_run={dry_run} | force={force} | archive={archive_enabled}"
    )

    matches, bm_by_key, already_sent = fetch_slate_data(
        supa_url, supa_secret, slate_start_utc, slate_end_utc, recap_key
    )
    if already_sent and not dry_run and not force:
        print(f"[INFO] Recap {recap_key} already dispatched. Use --force to re-send.")
        return 0

    candidates = [
        m for m in matches
        if str(m.get("sport") or "").upper() in allowed_sports and m.get("match_key") in bm_by_key
    ]
    print(f"[INFO] Found {len(candidates)} NBA/NFL matches with Book Maps in slate window.")
    if not candidates:
        print("[INFO] No games with Book Maps to summarize for this date.")
        return 0

    # Fetch ESPN completed scores across US prev date, target date, and prev-2 (safety for late/early slates)
    espn_dates = [
        (target_vn - timedelta(days=2)).strftime("%Y%m%d"),
        (target_vn - timedelta(days=1)).strftime("%Y%m%d"),
        target_vn.strftime("%Y%m%d"),
    ]
    espn_scores: List[Dict[str, Any]] = []
    for sp in sorted(allowed_sports):
        fetched = fetch_espn_final_scores(sp, espn_dates)
        print(f"[INFO] ESPN completed scores fetched for {sp}: {len(fetched)}")
        espn_scores.extend(fetched)

    graded_games: List[Dict[str, Any]] = []
    skipped_no_score = 0
    skipped_no_matrix = 0

    for m in candidates:
        key = m["match_key"]
        sp = str(m.get("sport") or "").upper()
        bm = bm_by_key[key]
        score = resolve_final_score(m, espn_scores)
        if score is None:
            skipped_no_score += 1
            print(f"[SKIP][NO_FINAL_SCORE] {key} ({m.get('away_team')} @ {m.get('home_team')})")
            continue

        h_score, a_score = score
        eval_res = evaluate_realized_house_pl(m, bm, h_score, a_score)
        if eval_res is None:
            skipped_no_matrix += 1
            print(f"[SKIP][NO_MATRIX] {key}")
            continue

        realized_pl, pregame_stake = eval_res
        graded_games.append(
            {
                "match_key": key,
                "sport": sp,
                "home_team": m.get("home_team"),
                "away_team": m.get("away_team"),
                "home_code": canonical_code(sp, m.get("home_team")),
                "away_code": canonical_code(sp, m.get("away_team")),
                "home_score": h_score,
                "away_score": a_score,
                "total_stake_usd": pregame_stake,
                "realized_pl": realized_pl,
            }
        )
        print(
            f"[GRADED] {sp} {m.get('away_team')} {a_score}-{h_score} {m.get('home_team')} -> "
            f"House {fmt_money_signed(realized_pl)} (stake {fmt_money_unsigned(pregame_stake)})"
        )

    print(
        f"[INFO] Graded {len(graded_games)}/{len(candidates)} games "
        f"(skipped_no_score={skipped_no_score}, skipped_no_matrix={skipped_no_matrix})."
    )
    if not graded_games:
        print("[INFO] No completed games graded yet. Exiting cleanly.")
        return 0

    png_bytes, meta = render_daily_recap_card_vi(graded_games, target_vn, logo_path=DEFAULT_LOGO)
    fname = f"SirHandicap_DailyRecap_{target_vn.strftime('%Y%m%d')}_vi.png"

    if dry_run:
        out_dir = os.path.join(REPO_ROOT, "out_cards")
        os.makedirs(out_dir, exist_ok=True)
        out_path = os.path.join(out_dir, fname)
        with open(out_path, "wb") as f:
            f.write(png_bytes)
        print(f"[DRY-RUN] Rendered {fname} ({len(png_bytes)} B) | Net House P/L: {fmt_money_signed(meta['total_pl'])}")
        print("\n--- Preview Caption ---\n" + build_recap_caption_vi(meta))
        return 0

    caption = build_recap_caption_vi(meta)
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
        channel_id=tg_chat_id,
        message_id=msg_id,
        total_stake=meta["total_stake"],
        target_date_utc=slate_end_utc,
    )
    print(f"[SENT] {recap_key} -> vip_chat={tg_chat_id} msg_id={msg_id} (net={fmt_money_signed(meta['total_pl'])})")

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
            print(f"[ARCHIVE] {recap_key} -> archive_chat={tg_archive_chat_id} msg_id={arch_id} (unlocked)")
        except Exception as err:
            print(f"[WARN][ARCHIVE] Failed mirroring recap to {tg_archive_chat_id}: {err}", file=sys.stderr)

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
