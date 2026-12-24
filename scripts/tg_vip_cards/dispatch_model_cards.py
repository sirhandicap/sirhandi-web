"""
Independent Dispatcher for Thẻ 2/2 — Mô hình Dự báo (NBA) using Cách B (sendPhoto x2, silent 2nd ping).
Can be used in TWO ways:
  1) Imported by `dispatch.py` to fire Thẻ 2/2 immediately right after Thẻ 1/2 for the SAME match (0.5s delay, silent).
  2) Executed standalone (`python3 scripts/tg_vip_cards/dispatch_model_cards.py --stage t60`) to send any newly-ready
     Thẻ 2/2 cards independently (e.g., after a 05:30 VN lineup/QUES re-sim) without re-sending Thẻ 1/2.
v1.1: Strict game-date / kickoff_at verification on both exact match_key and (home, away) fallback
      so rematches within 24-48 hours (e.g. Heat vs Bulls 22/12 vs 24/12) NEVER pull an older card.
"""
from __future__ import annotations

import argparse
import os
import re
import sys
import time
from datetime import date, datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple

try:
    from zoneinfo import ZoneInfo

    ET_TZ = ZoneInfo("America/New_York")
except Exception:
    ET_TZ = timezone(timedelta(hours=-5))

VN_TZ = timezone(timedelta(hours=7))

import requests

from render_model_card import build_model_caption_vi, render_model_card_vi


def _env(k: str, default: str = "") -> str:
    return (os.getenv(k) or default).strip()


def _supa_headers(secret_key: str) -> Dict[str, str]:
    return {
        "apikey": secret_key,
        "Authorization": f"Bearer {secret_key}",
        "Content-Type": "application/json",
    }


def _parse_iso_utc(raw: Any) -> Optional[datetime]:
    if not raw:
        return None
    try:
        dt = datetime.fromisoformat(str(raw).replace("Z", "+00:00"))
        return dt if dt.tzinfo is not None else dt.replace(tzinfo=timezone.utc)
    except ValueError:
        return None


def _extract_key_date_vn(match_key: Optional[str]) -> Optional[date]:
    if not match_key:
        return None
    m = re.search(r"_(\d{4})(\d{2})(\d{2})_", str(match_key))
    if not m:
        return None
    try:
        return date(int(m.group(1)), int(m.group(2)), int(m.group(3)))
    except ValueError:
        return None


def _row_matches_target_game(
    row: Dict[str, Any],
    target_kickoff_at: Optional[str] = None,
    target_match_key: Optional[str] = None,
) -> bool:
    """
    Verifies a `public.model_cards` row belongs to the exact target game date (not a rematch 24-48h earlier).
    """
    card_data = row.get("card_data") if isinstance(row.get("card_data"), dict) else {}
    row_ko = _parse_iso_utc(row.get("kickoff_at") or card_data.get("kickoff_at"))
    tgt_ko = _parse_iso_utc(target_kickoff_at)

    # 1) Best check: both kickoff timestamps exist -> must be within 12 hours of each other
    if tgt_ko is not None and row_ko is not None:
        return abs((row_ko - tgt_ko).total_seconds()) <= 12 * 3600

    # 2) Target kickoff exists, row only has slate_date (stored as US Eastern game date)
    row_slate_raw = str(row.get("slate_date") or card_data.get("slate_date") or "")[:10]
    row_slate: Optional[date] = None
    if row_slate_raw:
        try:
            row_slate = date.fromisoformat(row_slate_raw)
        except ValueError:
            row_slate = None

    if tgt_ko is not None and row_slate is not None:
        tgt_et_date = tgt_ko.astimezone(ET_TZ).date()
        return row_slate == tgt_et_date

    # 3) Fallback using YYYYMMDD embedded in match_key (VN date) when kickoff_at wasn't supplied
    tgt_vn_d = _extract_key_date_vn(target_match_key)
    if tgt_vn_d is not None:
        if row_ko is not None:
            return row_ko.astimezone(VN_TZ).date() == tgt_vn_d
        row_mk_d = _extract_key_date_vn(row.get("match_key"))
        if row_mk_d is not None:
            return row_mk_d == tgt_vn_d
        if row_slate is not None:
            # NBA games in VN morning (tgt_vn_d) correspond to US Eastern date (tgt_vn_d - 1 day)
            return row_slate == (tgt_vn_d - timedelta(days=1))

    # If caller provided neither kickoff_at nor a dated match_key, allow match
    return tgt_ko is None and tgt_vn_d is None


def send_telegram_photo_silent(
    bot_token: str,
    chat_id: str,
    png_bytes: bytes,
    filename: str,
    caption_html: str,
    protect_content: bool = True,
    disable_notification: bool = True,
    thread_id: Optional[int] = None,
) -> Optional[int]:
    url = f"https://api.telegram.org/bot{bot_token}/sendPhoto"
    data: Dict[str, Any] = {
        "chat_id": str(chat_id),
        "caption": caption_html,
        "parse_mode": "HTML",
        "protect_content": "true" if protect_content else "false",
        "disable_notification": "true" if disable_notification else "false",
    }
    if thread_id:
        data["message_thread_id"] = str(thread_id)
    files = {"photo": (filename, png_bytes, "image/png")}
    r = requests.post(url, data=data, files=files, timeout=30)
    r.raise_for_status()
    res = r.json() or {}
    if not res.get("ok"):
        raise RuntimeError(f"Telegram sendPhoto error: {res}")
    return (res.get("result") or {}).get("message_id")


def fetch_model_card_for_match(
    supa_url: str,
    secret_key: str,
    home_team: str,
    away_team: str,
    match_key: Optional[str] = None,
    kickoff_at: Optional[str] = None,
) -> Optional[Dict[str, Any]]:
    base = supa_url.rstrip("/") + "/rest/v1/model_cards"
    headers = _supa_headers(secret_key)

    # 1) Try exact match_key first (still verified against kickoff_at when available)
    if match_key:
        r = requests.get(
            base,
            headers=headers,
            params={"select": "*", "match_key": f"eq.{match_key}", "order": "updated_at.desc", "limit": "5"},
            timeout=15,
        )
        if r.status_code == 200 and r.json():
            for row in r.json():
                if _row_matches_target_game(row, target_kickoff_at=kickoff_at, target_match_key=match_key):
                    return row

    # 2) Fallback: match by (sport=NBA, home_team, away_team) within recent 5 days,
    #    STRICTLY filtered to the same game date (never returns an older rematch card)
    since_iso = (datetime.now(timezone.utc) - timedelta(days=5)).isoformat()
    r = requests.get(
        base,
        headers=headers,
        params={
            "select": "*",
            "sport": "eq.NBA",
            "home_team": f"eq.{str(home_team).strip().upper()}",
            "away_team": f"eq.{str(away_team).strip().upper()}",
            "updated_at": f"gte.{since_iso}",
            "order": "updated_at.desc",
            "limit": "5",
        },
        timeout=15,
    )
    if r.status_code == 200 and r.json():
        for row in r.json():
            if _row_matches_target_game(row, target_kickoff_at=kickoff_at, target_match_key=match_key):
                return row
    return None


def is_model_card_sent(supa_url: str, secret_key: str, match_key: str, lang_tag: str) -> bool:
    base = supa_url.rstrip("/") + "/rest/v1/tg_dispatches"
    r = requests.get(
        base,
        headers=_supa_headers(secret_key),
        params={"select": "match_key", "match_key": f"eq.{match_key}", "lang": f"eq.{lang_tag}", "limit": "1"},
        timeout=15,
    )
    return r.status_code == 200 and bool(r.json())


def record_model_dispatch(
    supa_url: str,
    secret_key: str,
    match_key: str,
    lang_tag: str,
    channel_id: str,
    message_id: Optional[int],
    kickoff_at: Optional[str],
) -> None:
    base = supa_url.rstrip("/") + "/rest/v1/tg_dispatches"
    headers = {**_supa_headers(secret_key), "Prefer": "resolution=merge-duplicates,return=minimal"}
    payload = {
        "match_key": match_key,
        "lang": lang_tag,
        "sport": "NBA",
        "channel_id": str(channel_id),
        "message_id": message_id,
        "stake_usd": 0,
        "kickoff_at": kickoff_at or datetime.now(timezone.utc).isoformat(),
        "sent_at": datetime.now(timezone.utc).isoformat(),
    }
    r = requests.post(base, headers=headers, json=payload, timeout=15)
    if r.status_code not in (200, 201, 204):
        print(f"[WARN] record_model_dispatch failed ({r.status_code}): {r.text[:180]}", file=sys.stderr)


def dispatch_single_model_card(
    supa_url: str,
    supa_secret: str,
    tg_token: str,
    tg_chat_id: str,
    tg_archive_chat_id: str,
    match_key: str,
    home_team: str,
    away_team: str,
    stage: str = "t120",
    protect_content: bool = True,
    disable_notification: bool = True,
    dry_run: bool = False,
    force: bool = False,
    record_db: bool = True,
    out_dir: str = "out_cards",
    vip_thread_id: Optional[int] = None,
    archive_thread_id: Optional[int] = None,
    kickoff_at: Optional[str] = None,
) -> Tuple[bool, str]:
    """
    Sends Thẻ 2/2 (1080x1080) independently for a single NBA match.
    Tracks dispatch under `vi_{stage}_mod` in `tg_dispatches`.
    """
    st_raw = str(stage).lower().strip()
    if st_raw in ("t25", "25", "t20", "20", "t5", "5"):
        st_low = "t25"
        stage_label = "T-20"
    else:
        st_low = "t120"
        stage_label = "T-120"
    lang_tag = f"vi_{st_low}_mod"

    if not dry_run and not force and is_model_card_sent(supa_url, supa_secret, match_key, lang_tag):
        return False, f"already_sent ({lang_tag})"

    row = fetch_model_card_for_match(
        supa_url,
        supa_secret,
        home_team,
        away_team,
        match_key=match_key,
        kickoff_at=kickoff_at,
    )
    if not row or not isinstance(row.get("card_data"), dict):
        return False, "no_model_card"

    card_data = row["card_data"]
    png_bytes = render_model_card_vi(card_data, stage_label=stage_label)
    caption = build_model_caption_vi(card_data, stage_label=stage_label)
    d_compact = str(card_data.get("slate_date") or "").replace("-", "")
    fname = f"SirHandicap_{card_data.get('home_code', home_team)}_{card_data.get('away_code', away_team)}_{d_compact}_{stage_label}_model_vi.png"

    if dry_run:
        os.makedirs(out_dir, exist_ok=True)
        out_path = os.path.join(out_dir, fname)
        with open(out_path, "wb") as f:
            f.write(png_bytes)
        return True, f"dry_run:{out_path}"

    msg_id = send_telegram_photo_silent(
        bot_token=tg_token,
        chat_id=tg_chat_id,
        png_bytes=png_bytes,
        filename=fname,
        caption_html=caption,
        protect_content=protect_content,
        disable_notification=disable_notification,
        thread_id=vip_thread_id,
    )
    if record_db:
        record_model_dispatch(
            supa_url=supa_url,
            secret_key=supa_secret,
            match_key=match_key,
            lang_tag=lang_tag,
            channel_id=tg_chat_id,
            message_id=msg_id,
            kickoff_at=kickoff_at or row.get("kickoff_at") or card_data.get("kickoff_at"),
        )

    if tg_archive_chat_id and tg_archive_chat_id != tg_chat_id:
        time.sleep(0.4)
        try:
            send_telegram_photo_silent(
                bot_token=tg_token,
                chat_id=tg_archive_chat_id,
                png_bytes=png_bytes,
                filename=fname,
                caption_html=caption,
                protect_content=False,
                disable_notification=True,
                thread_id=archive_thread_id,
            )
        except Exception as err:
            print(f"[WARN][ARCHIVE] model card {match_key} mirror failed: {err}", file=sys.stderr)

    return True, f"sent:msg_id={msg_id}"


def main() -> int:
    parser = argparse.ArgumentParser(description="Standalone dispatcher for NBA Thẻ 2/2 (Model Cards).")
    parser.add_argument("--stage", choices=["t120", "t20", "t25", "t60", "t5"], default="t120")
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--force", action="store_true")
    parser.add_argument("--slate-date", default="", help="Optional YYYY-MM-DD filter (default: last 24h updates)")
    args = parser.parse_args()

    supa_url = _env("SUPABASE_URL") or _env("NEXT_PUBLIC_SUPABASE_URL")
    supa_secret = _env("SUPABASE_SECRET_KEY") or _env("SUPABASE_SERVICE_ROLE_KEY")
    tg_token = _env("TELEGRAM_BOT_TOKEN")
    tg_chat_id = _env("TELEGRAM_CHAT_ID")
    tg_archive_chat_id = _env("TELEGRAM_ARCHIVE_CHAT_ID")
    protect = _env("TG_PROTECT_CONTENT", "true").lower() in ("1", "true", "yes")

    if not supa_url or not supa_secret:
        print("[ERROR] Missing SUPABASE_URL or SUPABASE_SECRET_KEY", file=sys.stderr)
        return 1

    base = supa_url.rstrip("/") + "/rest/v1/model_cards"
    params: Dict[str, str] = {"select": "*", "sport": "eq.NBA", "order": "updated_at.desc", "limit": "30"}
    if args.slate_date:
        params["slate_date"] = f"eq.{args.slate_date}"
    else:
        since = (datetime.now(timezone.utc) - timedelta(hours=24)).isoformat()
        params["updated_at"] = f"gte.{since}"

    r = requests.get(base, headers=_supa_headers(supa_secret), params=params, timeout=20)
    r.raise_for_status()
    cards = r.json() or []
    print(f"[INFO] Found {len(cards)} NBA model_cards candidates (stage={args.stage}, dry_run={args.dry_run}).")

    sent_cnt = 0
    for c in cards:
        mk = c.get("match_key") or f"NBA_{str(c.get('slate_date','')).replace('-','')}_{c.get('away_team')}_{c.get('home_team')}"
        ok, info = dispatch_single_model_card(
            supa_url=supa_url,
            supa_secret=supa_secret,
            tg_token=tg_token,
            tg_chat_id=tg_chat_id,
            tg_archive_chat_id=tg_archive_chat_id,
            match_key=mk,
            home_team=c.get("home_team") or "",
            away_team=c.get("away_team") or "",
            stage=args.stage,
            protect_content=protect,
            disable_notification=True,
            dry_run=args.dry_run,
            force=args.force,
            kickoff_at=c.get("kickoff_at"),
        )
        print(f"  - {mk}: ok={ok} ({info})")
        if ok:
            sent_cnt += 1
            if not args.dry_run:
                time.sleep(0.6)

    print(f"[DONE] Processed {sent_cnt}/{len(cards)} model cards.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
