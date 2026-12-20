"""
Automated Supabase -> Python Pillow -> Telegram VIP Channel dispatcher (Vietnamese).
Optimized for NBA & NFL only (SOCCER excluded):
- Runs every 15 minutes during NBA/NFL active hours (16:00-03:59 UTC = 23:10-10:55 VN)
- Captures the tightest pre-game snapshot right at T-30 to T-15 minutes before kickoff
- Handles multi-game slates (e.g. 8 NFL games at 01:00 VN) with Telegram 429 retry protection
"""
from __future__ import annotations

import argparse
import os
import sys
import time
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Set, Tuple

import requests

from render_card import render_vip_card_vi
from rules import evaluate_money_flow_rules, parse_line_num

LANG = "vi"
REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
DEFAULT_LOGO = os.path.join(REPO_ROOT, "public", "logo.png")


def env_str(name: str, default: str = "") -> str:
    return str(os.environ.get(name, default) or "").strip()


def env_int(name: str, default: int) -> int:
    raw = env_str(name, "")
    if not raw:
        return default
    try:
        return int(raw)
    except ValueError:
        return default


def env_bool(name: str, default: bool) -> bool:
    raw = env_str(name, "").lower()
    if not raw:
        return default
    return raw in ("1", "true", "yes", "on")


def parse_iso_utc(raw: Any) -> Optional[datetime]:
    if not raw:
        return None
    try:
        dt = datetime.fromisoformat(str(raw).replace("Z", "+00:00"))
        return dt if dt.tzinfo is not None else dt.replace(tzinfo=timezone.utc)
    except ValueError:
        return None


def supabase_headers(secret_key: str) -> Dict[str, str]:
    return {
        "apikey": secret_key,
        "Authorization": f"Bearer {secret_key}",
        "Content-Type": "application/json",
    }


def fetch_supabase_data(
    supa_url: str, secret_key: str, now_utc: datetime
) -> Tuple[List[Dict[str, Any]], Dict[str, Dict[str, Any]], Set[str]]:
    base = supa_url.rstrip("/") + "/rest/v1"
    headers = supabase_headers(secret_key)

    # Fetch upcoming & recent NBA/NFL matches (from 6h ago up to 48h ahead)
    since_iso = (now_utc - timedelta(hours=6)).strftime("%Y-%m-%dT%H:%M:%SZ")
    r_m = requests.get(
        f"{base}/matches",
        headers=headers,
        params={
            "select": "match_key,sport,league,home_team,away_team,kickoff_at,status,signal_tier,teaser_data,vip_data,updated_at",
            "sport": "in.(NBA,NFL)",
            "kickoff_at": f"gte.{since_iso}",
            "order": "kickoff_at.asc",
            "limit": "250",
        },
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
            "limit": "200",
        },
        timeout=20,
    )
    r_bm.raise_for_status()
    bm_by_key = {row["match_key"]: row for row in (r_bm.json() or []) if row.get("match_key")}

    # Fetch already-dispatched match keys for lang='vi'
    sent_keys: Set[str] = set()
    r_sent = requests.get(
        f"{base}/tg_dispatches",
        headers=headers,
        params={
            "select": "match_key",
            "lang": f"eq.{LANG}",
            "limit": "1000",
            "order": "sent_at.desc",
        },
        timeout=20,
    )
    if r_sent.status_code == 200:
        sent_keys = {row["match_key"] for row in (r_sent.json() or []) if row.get("match_key")}
    else:
        print(
            f"[WARN] Could not read tg_dispatches (HTTP {r_sent.status_code}): {r_sent.text[:200]}. "
            "Have you executed supabase/tg_dispatches.sql?",
            file=sys.stderr,
        )

    return matches, bm_by_key, sent_keys


def record_dispatch(
    supa_url: str,
    secret_key: str,
    match_key: str,
    sport: str,
    channel_id: str,
    message_id: Optional[int],
    stake_usd: float,
    kickoff_at: Optional[str],
) -> None:
    base = supa_url.rstrip("/") + "/rest/v1"
    headers = {
        **supabase_headers(secret_key),
        "Prefer": "resolution=merge-duplicates,return=minimal",
    }
    payload = {
        "match_key": match_key,
        "lang": LANG,
        "sport": sport,
        "channel_id": str(channel_id),
        "message_id": message_id,
        "stake_usd": round(float(stake_usd or 0), 2),
        "kickoff_at": kickoff_at,
        "sent_at": datetime.now(timezone.utc).isoformat(),
    }
    r = requests.post(f"{base}/tg_dispatches", headers=headers, json=payload, timeout=15)
    if r.status_code not in (200, 201, 204):
        print(f"[WARN] Failed recording dispatch for {match_key}: {r.status_code} {r.text[:200]}", file=sys.stderr)


def build_caption_vi(meta: Dict[str, Any]) -> str:
    icon = "🏀" if meta["sport"] == "NBA" else "🏈"
    lines = [
        f"{icon} <b>{meta['match_title']}</b>",
        f"⏰ {meta['kickoff_vn']}",
    ]
    if meta.get("house_needs"):
        lines.append(f"🏦 Phe Chị cái muốn: <b>{meta['house_needs']}</b>")
    if meta.get("shark_pick"):
        lines.append(f"🦈 Dòng tiền cá mập chọn: <b>{meta['shark_pick']}</b>")
    lines.append("🔒 Snapshot chốt trước trận · Sir Handicap VIP")
    return "\n".join(lines)


def send_telegram_photo(
    bot_token: str,
    chat_id: str,
    png_bytes: bytes,
    filename: str,
    caption_html: str,
    protect_content: bool = True,
    thread_id: Optional[int] = None,
    max_retries: int = 3,
) -> Optional[int]:
    url = f"https://api.telegram.org/bot{bot_token}/sendPhoto"
    data: Dict[str, Any] = {
        "chat_id": chat_id,
        "caption": caption_html,
        "parse_mode": "HTML",
        "protect_content": "true" if protect_content else "false",
    }
    if thread_id:
        data["message_thread_id"] = thread_id

    for attempt in range(1, max_retries + 1):
        files = {"photo": (filename, png_bytes, "image/png")}
        resp = requests.post(url, data=data, files=files, timeout=30)
        if resp.status_code == 200:
            body = resp.json()
            if not body.get("ok"):
                raise RuntimeError(f"Telegram API error: {body}")
            return body.get("result", {}).get("message_id")
        if resp.status_code == 429 and attempt < max_retries:
            retry_after = 5
            try:
                retry_after = int(resp.json().get("parameters", {}).get("retry_after", 5)) + 1
            except Exception:
                pass
            print(f"[WARN] Telegram 429 rate limit; waiting {retry_after}s before retry {attempt+1}...")
            time.sleep(min(retry_after, 35))
            continue
        raise RuntimeError(f"Telegram sendPhoto failed ({resp.status_code}): {resp.text[:300]}")
    return None


def resolve_thread_id(sport: str) -> Optional[int]:
    key = f"TELEGRAM_THREAD_{sport.upper()}"
    val = env_int(key, 0)
    return val if val > 0 else None


def compute_flow_direction(match: Dict[str, Any], bm: Dict[str, Any], now_utc: datetime) -> Optional[Dict[str, Any]]:
    sport = str(bm.get("sport") or match.get("sport") or "").upper()
    if sport not in ("NBA", "NFL"):
        return None
    teaser = match.get("teaser_data") or {}
    vip = match.get("vip_data") or {}
    raw_sum = bm.get("summary") or {}
    raw_m2d = bm.get("matrix_2d") or {}

    ko_dt = parse_iso_utc(match.get("kickoff_at"))
    bm_upd_dt = parse_iso_utc(bm.get("updated_at"))
    has_started = bool(ko_dt and now_utc >= ko_dt)

    pre_snap = raw_m2d.get("pregame_snapshot") if isinstance(raw_m2d, dict) else None
    pre_sum = (pre_snap.get("summary") or {}) if isinstance(pre_snap, dict) else {}
    pre_g4 = (pre_snap.get("grid_4x4") or {}) if isinstance(pre_snap, dict) else None
    home_up = str(match.get("home_team") or "").strip().upper()

    # Only flag as live-contaminated if game has started, no pregame_snapshot exists, AND book_map was overwritten after kickoff
    data_overwritten_live = bool(
        has_started
        and not isinstance(pre_snap, dict)
        and ko_dt is not None
        and bm_upd_dt is not None
        and bm_upd_dt > ko_dt
    )

    frozen_spd_now = teaser.get("spd_now")
    frozen_tot_now = teaser.get("tot_now")
    if has_started and isinstance(pre_g4, dict):
        fs = parse_line_num(pre_g4.get("fav_spread"))
        ft = str(pre_g4.get("fav_team") or "").strip().upper()
        if fs is not None and ft:
            frozen_spd_now = fs if ft == home_up else -fs
        tl = parse_line_num(pre_g4.get("total_line"))
        if tl is not None:
            frozen_tot_now = tl

    def _pick(pre_k: str, raw_k: str, vip_k: str) -> Any:
        if has_started and pre_sum.get(pre_k) is not None:
            return pre_sum.get(pre_k)
        if raw_sum.get(raw_k) is not None:
            return raw_sum.get(raw_k)
        return vip.get(vip_k)

    return evaluate_money_flow_rules(
        sport=sport,
        spd_open=teaser.get("spd_open"),
        spd_now=frozen_spd_now,
        tot_open=teaser.get("tot_open"),
        tot_now=frozen_tot_now,
        spd_bets_home=_pick("spd_bets_home_pct", "spd_bets_home_pct", "spd_bets_home"),
        spd_money_home=_pick("spd_money_home_pct", "spd_money_home_pct", "spd_money_home"),
        tot_bets_over=_pick("tot_bets_over_pct", "tot_bets_over_pct", "tot_bets_over"),
        tot_money_over=_pick("tot_money_over_pct", "tot_money_over_pct", "tot_money_over"),
        is_live_without_pregame=data_overwritten_live,
    )


def main() -> int:
    parser = argparse.ArgumentParser(description="Dispatch Sir Handicap NBA/NFL VIP Snapshot Cards to Telegram (VI).")
    parser.add_argument("--dry-run", action="store_true", help="Render cards to out_cards/ without sending to Telegram.")
    parser.add_argument("--force-match-key", default="", help="Render/send a specific match_key immediately.")
    parser.add_argument("--test-latest-n", type=int, default=0, help="Send/render next N upcoming matches ignoring time window.")
    parser.add_argument("--sports", default="", help="Comma-separated sports filter (default: NBA,NFL).")
    parser.add_argument("--window-min", type=int, default=env_int("WINDOW_MIN_MINUTES", -5))
    parser.add_argument("--window-max", type=int, default=env_int("WINDOW_MAX_MINUTES", 30))
    parser.add_argument("--min-stake", type=float, default=float(env_str("MIN_STAKE_USD", "0") or 0))
    args = parser.parse_args()

    supa_url = env_str("SUPABASE_URL") or env_str("NEXT_PUBLIC_SUPABASE_URL")
    supa_secret = env_str("SUPABASE_SECRET_KEY") or env_str("SUPABASE_SERVICE_ROLE_KEY")
    tg_token = env_str("TELEGRAM_BOT_TOKEN")
    tg_chat_id = env_str("TELEGRAM_CHAT_ID")
    protect_content = env_bool("TG_PROTECT_CONTENT", True)

    dry_run = args.dry_run or env_bool("DRY_RUN", False)
    force_key = args.force_match_key.strip() or env_str("FORCE_MATCH_KEY", "")
    test_n = args.test_latest_n or env_int("TEST_LATEST_N", 0)
    sports_raw = args.sports.strip() or env_str("ALLOWED_SPORTS", "NBA,NFL")
    # Enforce NBA/NFL only (SOCCER disabled)
    allowed_sports = {s.strip().upper() for s in sports_raw.split(",") if s.strip().upper() in ("NBA", "NFL")}
    if not allowed_sports:
        allowed_sports = {"NBA", "NFL"}

    if not supa_url or not supa_secret:
        print("[ERROR] Missing SUPABASE_URL or SUPABASE_SECRET_KEY environment variables.", file=sys.stderr)
        return 1
    if not dry_run and (not tg_token or not tg_chat_id):
        print("[ERROR] Missing TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID (or run with --dry-run).", file=sys.stderr)
        return 1

    now_utc = datetime.now(timezone.utc)
    print(
        f"[INFO] Starting VIP Card Dispatch (VI) at {now_utc.isoformat()} | "
        f"dry_run={dry_run} | sports={sorted(allowed_sports)} | window=T-{args.window_max}..T{-args.window_min:+d}m"
    )

    matches, bm_by_key, sent_keys = fetch_supabase_data(supa_url, supa_secret, now_utc)
    candidates = [m for m in matches if m.get("match_key") in bm_by_key]
    print(f"[INFO] Loaded {len(matches)} NBA/NFL matches, {len(bm_by_key)} book_maps, {len(sent_keys)} already sent.")

    selected: List[Dict[str, Any]] = []
    if force_key:
        selected = [m for m in candidates if m["match_key"] == force_key]
        if not selected:
            print(f"[WARN] force_match_key={force_key} not found with NBA/NFL Book Map data.")
    elif test_n > 0:
        upcoming = []
        for m in candidates:
            sp = str(m.get("sport") or "").upper()
            if sp not in allowed_sports:
                continue
            ko_dt = parse_iso_utc(m.get("kickoff_at"))
            if ko_dt and ko_dt >= now_utc:
                upcoming.append(m)
        selected = upcoming[:test_n]
    else:
        for m in candidates:
            key = m["match_key"]
            sp = str(m.get("sport") or "").upper()
            if sp not in allowed_sports:
                continue
            if key in sent_keys:
                continue
            stake = float(bm_by_key[key].get("total_stake_usd") or 0)
            if stake < args.min_stake:
                continue
            ko_dt = parse_iso_utc(m.get("kickoff_at"))
            if not ko_dt:
                continue
            mins_to_ko = (ko_dt - now_utc).total_seconds() / 60.0
            if args.window_min <= mins_to_ko <= args.window_max:
                selected.append(m)

    if not selected:
        print("[INFO] No eligible NBA/NFL matches to dispatch in this run.")
        return 0

    # Sort multi-game slates by kickoff time, then highest market volume first
    selected.sort(key=lambda m: (m.get("kickoff_at") or "", -float(bm_by_key[m["match_key"]].get("total_stake_usd") or 0)))

    out_dir = os.path.join(REPO_ROOT, "out_cards")
    if dry_run:
        os.makedirs(out_dir, exist_ok=True)

    pause_sec = 2.0 if len(selected) >= 5 else 1.2
    sent_count = 0

    for idx, m in enumerate(selected):
        key = m["match_key"]
        bm = bm_by_key[key]
        flow_dir = compute_flow_direction(m, bm, now_utc)
        png_bytes, meta = render_vip_card_vi(m, bm, flow_direction=flow_dir, logo_path=DEFAULT_LOGO)
        stamp = now_utc.strftime("%Y%m%d-%H%M")
        fname = f"SirHandicap_{key}_{LANG}_{stamp}.png"

        upd_dt = parse_iso_utc(bm.get("updated_at"))
        age_min = int((now_utc - upd_dt).total_seconds() // 60) if upd_dt else -1
        age_note = f"data_age={age_min}m" if age_min >= 0 else "data_age=unknown"

        if dry_run:
            out_path = os.path.join(out_dir, fname)
            with open(out_path, "wb") as f:
                f.write(png_bytes)
            print(f"[DRY-RUN] Rendered {fname} ({len(png_bytes)} B, {age_note}) -> {meta['match_title']}")
            sent_count += 1
            continue

        caption = build_caption_vi(meta)
        thread_id = resolve_thread_id(meta["sport"])
        msg_id = send_telegram_photo(
            bot_token=tg_token,
            chat_id=tg_chat_id,
            png_bytes=png_bytes,
            filename=fname,
            caption_html=caption,
            protect_content=protect_content,
            thread_id=thread_id,
        )
        if not force_key and test_n == 0:
            record_dispatch(
                supa_url=supa_url,
                secret_key=supa_secret,
                match_key=key,
                sport=meta["sport"],
                channel_id=tg_chat_id,
                message_id=msg_id,
                stake_usd=meta["total_stake_usd"],
                kickoff_at=m.get("kickoff_at"),
            )
        print(f"[SENT] {key} -> chat={tg_chat_id} msg_id={msg_id} ({age_note}) ({meta['match_title']})")
        sent_count += 1
        if idx < len(selected) - 1:
            time.sleep(pause_sec)

    print(f"[DONE] Processed {sent_count}/{len(selected)} NBA/NFL cards successfully.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
