"""
Automated Daily Market Recap (Post-Game House P/L Treemap PNG) -> Telegram VIP & Archive Channels (v1.2).
Supports 2 calculation modes (or both side-by-side) with full per-game & daily Pre-game vs In-game volume tracking:
  - pregame : Realized House P/L against frozen pre-game snapshot (matrix_2d.pregame_snapshot)
  - full    : Realized House P/L against full-game cumulative book (matrix_2d.ingame_current, incl. in-game money)
  - both    : Generates & compares both modes in a single run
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
}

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

        swap_home = team_matches(sport, m_home, eg["away_abbr"]) or team_matches(sport, m_home, eg["away_name"])
        swap_away = team_matches(sport, m_away, eg["home_abbr"]) or team_matches(sport, m_away, eg["home_name"])
        if swap_home and swap_away:
            if m_ko and eg["kickoff_dt"] and abs((m_ko - eg["kickoff_dt"]).total_seconds()) <= 18 * 3600:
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
            return int(m.group(2)), int(m.group(1))

    return None


# ==================== STAKE BREAKDOWN & REALIZED HOUSE P/L ====================
def extract_stake_breakdown(book_map: Dict[str, Any]) -> Tuple[float, float, float]:
    """
    Extracts (pregame_stake_usd, ingame_delta_usd, full_stake_usd) for a single match.
    Guarantees non-negative ingame_delta_usd and full_stake_usd >= pregame_stake_usd.
    """
    raw_m2d = book_map.get("matrix_2d") or {}
    raw_sum = book_map.get("summary") or {}
    pre_snap = raw_m2d.get("pregame_snapshot") if isinstance(raw_m2d, dict) else None
    ingame_snap = raw_m2d.get("ingame_current") if isinstance(raw_m2d, dict) else None

    top_stake = float(book_map.get("total_stake_usd") or 0)
    pre_stake = float(
        (pre_snap.get("total_stake_usd") if isinstance(pre_snap, dict) else None)
        or top_stake
        or 0
    )

    if isinstance(ingame_snap, dict) and ingame_snap.get("total_stake_usd") is not None:
        full_stake = float(ingame_snap.get("total_stake_usd") or 0)
    else:
        full_stake = max(top_stake, pre_stake)

    delta = full_stake - pre_stake
    if delta <= 0 and isinstance(raw_sum, dict) and raw_sum.get("ingame_stake_delta") is not None:
        try:
            sum_delta = float(raw_sum.get("ingame_stake_delta") or 0)
            if sum_delta > 0:
                delta = sum_delta
                full_stake = pre_stake + sum_delta
        except (TypeError, ValueError):
            pass

    ingame_stake = max(0.0, delta)
    full_stake = max(full_stake, pre_stake)
    return pre_stake, ingame_stake, full_stake


def _extract_grid(container: Any) -> Optional[Dict[str, Any]]:
    if not isinstance(container, dict):
        return None
    for key in ("grid_4x4", "dynamic"):
        g = container.get(key)
        if isinstance(g, dict) and g.get("rows") and g.get("cols") and g.get("cells"):
            return g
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
    """
    Maps final score (home_score, away_score) into Book Map matrix.
    - mode='pregame': uses matrix_2d.pregame_snapshot (fallback: top-level matrix_2d)
    - mode='full'   : uses matrix_2d.ingame_current (fallback: top-level matrix_2d -> pregame_snapshot)
    Returns (realized_pl_usd, active_stake_usd, source_tag) or None if matrix unavailable.
    """
    sport = str(book_map.get("sport") or match.get("sport") or "").upper()
    raw_m2d = book_map.get("matrix_2d") or {}
    pre_snap = raw_m2d.get("pregame_snapshot") if isinstance(raw_m2d, dict) else None
    ingame_snap = raw_m2d.get("ingame_current") if isinstance(raw_m2d, dict) else None
    pre_stake, _, full_stake = extract_stake_breakdown(book_map)

    grid: Optional[Dict[str, Any]] = None
    stake: float = 0.0
    source_tag: str = "pregame"

    if str(mode).lower() == "full":
        ig_grid = _extract_grid(ingame_snap)
        if ig_grid is not None:
            grid = ig_grid
            stake = full_stake
            source_tag = "ingame"
        else:
            raw_grid = _extract_grid(raw_m2d)
            if raw_grid is not None:
                grid = raw_grid
                stake = full_stake
                source_tag = "raw_latest"
            else:
                pre_grid = _extract_grid(pre_snap)
                if pre_grid is not None:
                    grid = pre_grid
                    stake = pre_stake
                    source_tag = "pregame_fallback"
    else:
        pre_grid = _extract_grid(pre_snap)
        if pre_grid is not None:
            grid = pre_grid
            stake = pre_stake
            source_tag = "pregame"
        else:
            raw_grid = _extract_grid(raw_m2d)
            if raw_grid is not None:
                grid = raw_grid
                stake = pre_stake
                source_tag = "raw_fallback"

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
    supa_url: str, secret_key: str, start_utc: datetime, end_utc: datetime, recap_key: str
) -> Tuple[List[Dict[str, Any]], Dict[str, Dict[str, Any]], Dict[str, bool]]:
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

    sent_by_mode = {"pregame": False, "full": False}
    r_chk = requests.get(
        f"{base}/tg_dispatches",
        headers=headers,
        params={
            "select": "match_key,lang",
            "match_key": f"eq.{recap_key}",
            "lang": f"in.({MODE_META['pregame']['db_lang']},{MODE_META['full']['db_lang']})",
            "limit": "5",
        },
        timeout=15,
    )
    if r_chk.status_code == 200:
        for row in r_chk.json() or []:
            lg = row.get("lang")
            if lg == MODE_META["pregame"]["db_lang"]:
                sent_by_mode["pregame"] = True
            elif lg == MODE_META["full"]["db_lang"]:
                sent_by_mode["full"] = True

    return matches, bm_by_key, sent_by_mode


def record_recap_dispatch(
    supa_url: str,
    secret_key: str,
    recap_key: str,
    mode: str,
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
        "lang": MODE_META[mode]["db_lang"],
        "sport": "US_RECAP",
        "channel_id": str(channel_id),
        "message_id": message_id,
        "stake_usd": round(float(total_stake or 0), 2),
        "kickoff_at": target_date_utc.isoformat(),
        "sent_at": datetime.now(timezone.utc).isoformat(),
    }
    r = requests.post(f"{base}/tg_dispatches", headers=headers, json=payload, timeout=15)
    if r.status_code not in (200, 201, 204):
        print(f"[WARN] Failed recording {mode} recap dispatch {recap_key}: {r.status_code} {r.text[:200]}", file=sys.stderr)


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


def build_recap_caption_vi(meta: Dict[str, Any], mode: str, ingame_count: int = 0) -> str:
    mm = MODE_META[mode]
    tot_pl = float(meta["total_pl"])
    tot_r = round_display_money(tot_pl)
    tot_pre = float(meta.get("total_pregame_stake") or meta.get("total_stake") or 0)
    tot_ig = float(meta.get("total_ingame_stake") or 0)
    tot_full = float(meta.get("total_full_stake") or max(tot_pre, tot_pre + tot_ig))
    ig_txt = f"+{fmt_money_unsigned(tot_ig)}" if tot_ig >= 1000 else "$0"

    headline = (
        f"Chị cái lời ước tính <b>{fmt_money_signed(tot_r)}</b>"
        if tot_r > 0
        else (f"Chị cái lỗ ước tính <b>{fmt_money_signed(tot_r)}</b>" if tot_r < 0 else "Chị cái hòa <b>$0</b>")
    )

    lines = [
        f"📊 <b>TỔNG KẾT THỊ TRƯỜNG ({mm['caption_tag']}) · {meta['weekday_str']} {meta['date_str']}</b>",
        f"🏦 {headline} ({meta['house_wins']}/{meta['total_games']} trận Chị cái lời).",
        f"💰 Khối lượng giao dịch: <b>Tổng {fmt_money_unsigned(tot_full)}</b> (Pre-game <b>{fmt_money_unsigned(tot_pre)}</b> · In-game <b>{ig_txt}</b>)",
    ]
    if mode == "full" and ingame_count > 0:
        lines.append(f"⚡ Đã cập nhật dữ liệu in-game cho {ingame_count}/{meta['total_games']} trận.")
    lines.append("")

    for sp in ("NFL", "NBA"):
        st = meta["sport_stats"].get(sp)
        if not st:
            continue
        icon = "🏈" if sp == "NFL" else "🏀"
        sp_pre = float(st.get("pregame_stake") or st.get("stake") or 0)
        sp_ig = float(st.get("ingame_stake") or 0)
        sp_full = float(st.get("full_stake") or max(sp_pre, sp_pre + sp_ig))
        sp_ig_txt = f"+{fmt_money_unsigned(sp_ig)}" if sp_ig >= 1000 else "$0"
        lines.append(
            f"{icon} <b>{sp}:</b> {fmt_money_signed(st['pl'])} ({st['wins']}/{st['count']} lời · "
            f"Pre {fmt_money_unsigned(sp_pre)} · In-game {sp_ig_txt} · Tổng {fmt_money_unsigned(sp_full)})"
        )

    bw = meta.get("biggest_win")
    bl = meta.get("biggest_loss")
    if bw and round_display_money(float(bw["realized_pl"])) > 0:
        a_sh = format_team_short(bw["sport"], bw["away_team"])
        h_sh = format_team_short(bw["sport"], bw["home_team"])
        lines.append(
            f"🟢 Lời đậm nhất: <b>{a_sh}–{h_sh}</b> ({bw['away_score']}–{bw['home_score']}) · "
            f"<b>{fmt_money_signed(bw['realized_pl'])}</b>{_fmt_game_vol_note(bw)}"
        )
    if bl and round_display_money(float(bl["realized_pl"])) < 0:
        a_sh = format_team_short(bl["sport"], bl["away_team"])
        h_sh = format_team_short(bl["sport"], bl["home_team"])
        lines.append(
            f"🔴 Lỗ đậm nhất: <b>{a_sh}–{h_sh}</b> ({bl['away_score']}–{bl['home_score']}) · "
            f"<b>{fmt_money_signed(bl['realized_pl'])}</b>{_fmt_game_vol_note(bl)}"
        )

    lines.append("")
    lines.append(f"💡 {mm['summary_note']} Không phải trận nào nhà cái cũng thắng, nhưng nhìn tổng thể cả ngày sẽ thấy bức tranh dòng tiền rõ nhất.")
    lines.append("🔒 Sir Handicap · sirhandi-web.vercel.app")

    caption = "\n".join(lines)
    # Telegram sendPhoto caption hard limit is 1024 characters
    if len(caption) > 1010:
        caption = caption[:1005].rstrip() + "…"
    return caption


def main() -> int:
    parser = argparse.ArgumentParser(description="Generate & dispatch Sir Handicap Daily House P/L Treemap Recap (VI).")
    parser.add_argument("--dry-run", action="store_true", help="Render PNG(s) to out_cards/ without sending to Telegram.")
    parser.add_argument(
        "--mode",
        choices=["pregame", "full", "both"],
        default="",
        help="Calculation mode: pregame (before tipoff), full (including in-game), or both.",
    )
    parser.add_argument("--date", default="", help="Target VN recap date YYYY-MM-DD (default: today VN).")
    parser.add_argument("--force", action="store_true", help="Re-send even if recap for this date/mode was already recorded.")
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
    mode_arg = (args.mode or env_str("RECAP_MODE", "pregame")).strip().lower()
    if mode_arg not in ("pregame", "full", "both"):
        mode_arg = "pregame"
    modes_to_run = ["pregame", "full"] if mode_arg == "both" else [mode_arg]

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

    slate_start_vn = (target_vn - timedelta(days=1)).replace(hour=21, minute=0, second=0, microsecond=0)
    slate_end_vn = target_vn.replace(hour=12, minute=30, second=0, microsecond=0)
    slate_start_utc = slate_start_vn.astimezone(timezone.utc)
    slate_end_utc = slate_end_vn.astimezone(timezone.utc)

    recap_key = f"RECAP_{target_vn.strftime('%Y%m%d')}"
    archive_enabled = bool(tg_archive_chat_id and tg_archive_chat_id != tg_chat_id)

    print(
        f"[INFO] Daily Recap (VI v1.2) for {target_vn.strftime('%Y-%m-%d')} | modes={modes_to_run} | "
        f"slate={slate_start_vn.strftime('%d/%m %H:%M')}..{slate_end_vn.strftime('%d/%m %H:%M')} VN | "
        f"dry_run={dry_run} | force={force} | archive={archive_enabled}"
    )

    matches, bm_by_key, sent_by_mode = fetch_slate_data(
        supa_url, supa_secret, slate_start_utc, slate_end_utc, recap_key
    )
    active_modes = [m for m in modes_to_run if dry_run or force or not sent_by_mode.get(m)]
    if not active_modes:
        print(f"[INFO] Recap {recap_key} already dispatched for {modes_to_run}. Use --force to re-send.")
        return 0

    candidates = [
        m for m in matches
        if str(m.get("sport") or "").upper() in allowed_sports and m.get("match_key") in bm_by_key
    ]
    print(f"[INFO] Found {len(candidates)} NBA/NFL matches with Book Maps in slate window.")
    if not candidates:
        print("[INFO] No games with Book Maps to summarize for this date.")
        return 0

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

    scored_candidates: List[Tuple[Dict[str, Any], int, int]] = []
    skipped_no_score = 0
    for m in candidates:
        score = resolve_final_score(m, espn_scores)
        if score is None:
            skipped_no_score += 1
            print(f"[SKIP][NO_FINAL_SCORE] {m['match_key']} ({m.get('away_team')} @ {m.get('home_team')})")
            continue
        scored_candidates.append((m, score[0], score[1]))

    if not scored_candidates:
        print("[INFO] No completed games graded yet. Exiting cleanly.")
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
            print(
                f"[GRADED][{mode}:{src_tag}] {sp} {m.get('away_team')} {a_score}-{h_score} {m.get('home_team')} -> "
                f"House {fmt_money_signed(realized_pl)} | "
                f"Vol: Pre {fmt_money_unsigned(pre_stk)}, In-game {ig_log}, Tổng {fmt_money_unsigned(full_stk)}"
            )

        print(
            f"[INFO][{mode}] Graded {len(graded_games)}/{len(candidates)} games "
            f"(ingame_updated={ingame_count}, skipped_no_score={skipped_no_score}, skipped_no_matrix={skipped_no_matrix})."
        )
        if not graded_games:
            continue

        graded_by_mode[mode] = graded_games
        png_bytes, meta = render_daily_recap_card_vi(
            graded_games, target_vn, logo_path=DEFAULT_LOGO, mode=mode
        )
        meta_by_mode[mode] = meta
        fname = f"SirHandicap_DailyRecap_{target_vn.strftime('%Y%m%d')}_{MODE_META[mode]['file_tag']}_vi.png"
        caption = build_recap_caption_vi(meta, mode=mode, ingame_count=ingame_count)

        if dry_run:
            out_dir = os.path.join(REPO_ROOT, "out_cards")
            os.makedirs(out_dir, exist_ok=True)
            out_path = os.path.join(out_dir, fname)
            with open(out_path, "wb") as f:
                f.write(png_bytes)
            print(
                f"[DRY-RUN][{mode}] Rendered {fname} ({len(png_bytes)} B) | "
                f"Net House P/L: {fmt_money_signed(meta['total_pl'])} | "
                f"Pre: {fmt_money_unsigned(meta['total_pregame_stake'])} | "
                f"In-game: +{fmt_money_unsigned(meta['total_ingame_stake'])} | "
                f"Tổng: {fmt_money_unsigned(meta['total_full_stake'])}"
            )
            print(f"\n--- Preview Caption ({mode}, {len(caption)} chars) ---\n{caption}\n")
            continue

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
            mode=mode,
            channel_id=tg_chat_id,
            message_id=msg_id,
            total_stake=meta["total_full_stake"] if mode == "full" else meta["total_pregame_stake"],
            target_date_utc=slate_end_utc,
        )
        print(
            f"[SENT][{mode}] {recap_key} -> vip_chat={tg_chat_id} msg_id={msg_id} "
            f"(net={fmt_money_signed(meta['total_pl'])}, pre={fmt_money_unsigned(meta['total_pregame_stake'])}, "
            f"ingame=+{fmt_money_unsigned(meta['total_ingame_stake'])}, total={fmt_money_unsigned(meta['total_full_stake'])})"
        )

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
                print(f"[ARCHIVE][{mode}] {recap_key} -> archive_chat={tg_archive_chat_id} msg_id={arch_id} (unlocked)")
            except Exception as err:
                print(f"[WARN][ARCHIVE][{mode}] Failed mirroring recap to {tg_archive_chat_id}: {err}", file=sys.stderr)

        if idx_m < len(active_modes) - 1:
            time.sleep(1.5)

    # Print side-by-side comparison summary when both modes ran
    if "pregame" in meta_by_mode and "full" in meta_by_mode:
        mp = meta_by_mode["pregame"]
        mf = meta_by_mode["full"]
        print("================ SO SÁNH TRƯỚC TRẬN vs CẢ TRẬN (IN-GAME) ================")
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
                deltas.append((
                    abs(d_pl),
                    gf["away_code"],
                    gf["home_code"],
                    gp["realized_pl"],
                    gf["realized_pl"],
                    d_pl,
                    gf["pregame_stake_usd"],
                    gf["ingame_stake_usd"],
                    gf["full_stake_usd"],
                ))
        deltas.sort(reverse=True)
        for _, aw, hm, pl_p, pl_f, d_pl, s_pre, s_ig, s_full in deltas[:8]:
            print(
                f"    • {aw}-{hm}: P/L {fmt_money_signed(pl_p)} -> {fmt_money_signed(pl_f)} "
                f"(Δ {fmt_money_signed(d_pl)}) | Vol: Pre {fmt_money_unsigned(s_pre)} + Live {fmt_money_unsigned(s_ig)} = {fmt_money_unsigned(s_full)}"
            )

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
