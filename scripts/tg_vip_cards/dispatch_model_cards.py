"""
Independent Dispatcher for Thẻ 2/2 — Mô hình Dự báo (NBA) using Cách B (sendPhoto x2, silent 2nd ping).
Can be used in TWO ways:
  1) Imported by `dispatch.py` to fire Thẻ 2/2 immediately right after Thẻ 1/2 for the SAME match (0.5s delay, silent).
  2) Executed standalone (`python3 scripts/tg_vip_cards/dispatch_model_cards.py --stage t60`) to send any newly-ready
     Thẻ 2/2 cards independently (e.g., after a 05:30 VN lineup/QUES re-sim) without re-sending Thẻ 1/2.
v1.1: Strict game-date / kickoff_at verification on both exact match_key and (home, away) fallback
      so rematches within 24-48 hours (e.g. Heat vs Bulls 22/12 vs 24/12) NEVER pull an older card.
v1.2: Runs deterministic NBA v2.8.1 consensus filter (`v281_filter.py`) and places the clean bottom
      conclusion block on Card 2/2 caption (T-120 preliminary "Nghiêng" + mins reminder; T-20 final 🟢/🟡).
"""
from __future__ import annotations

import argparse
import math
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

try:
    from v281_filter import _extract_market_context, evaluate_v281_nba
except Exception:
    evaluate_v281_nba = None  # type: ignore[assignment]
    _extract_market_context = None  # type: ignore[assignment]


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

    if tgt_ko is not None and row_ko is not None:
        return abs((row_ko - tgt_ko).total_seconds()) <= 12 * 3600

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

    tgt_vn_d = _extract_key_date_vn(target_match_key)
    if tgt_vn_d is not None:
        if row_ko is not None:
            return row_ko.astimezone(VN_TZ).date() == tgt_vn_d
        row_mk_d = _extract_key_date_vn(row.get("match_key"))
        if row_mk_d is not None:
            return row_mk_d == tgt_vn_d
        if row_slate is not None:
            return row_slate == (tgt_vn_d - timedelta(days=1))

    return tgt_ko is None and tgt_vn_d is None


def _fetch_match_and_bookmap(
    supa_url: str, secret_key: str, match_key: str
) -> Tuple[Optional[Dict[str, Any]], Optional[Dict[str, Any]]]:
    """Fetches `matches` + `book_maps` rows by match_key when caller didn't pass them (e.g. standalone CLI)."""
    if not match_key:
        return None, None
    base = supa_url.rstrip("/") + "/rest/v1"
    headers = _supa_headers(secret_key)
    match_row: Optional[Dict[str, Any]] = None
    bm_row: Optional[Dict[str, Any]] = None
    try:
        rm = requests.get(
            f"{base}/matches",
            headers=headers,
            params={
                "select": "match_key,sport,league,home_team,away_team,kickoff_at,status,teaser_data,vip_data,updated_at",
                "match_key": f"eq.{match_key}",
                "limit": "1",
            },
            timeout=15,
        )
        if rm.status_code == 200 and rm.json():
            match_row = rm.json()[0]
    except Exception:
        pass
    try:
        rb = requests.get(
            f"{base}/book_maps",
            headers=headers,
            params={
                "select": "match_key,sport,total_stake_usd,venues,matrix_2d,summary,updated_at",
                "match_key": f"eq.{match_key}",
                "limit": "1",
            },
            timeout=15,
        )
        if rb.status_code == 200 and rb.json():
            bm_row = rb.json()[0]
    except Exception:
        pass
    return match_row, bm_row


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

def _extract_line_from_pick_text(pick_text: str) -> Optional[float]:
    m = re.search(r"([+-]?\d+(?:\.\d+)?)\s*$", str(pick_text or "").strip())
    if not m:
        return None
    try:
        return float(m.group(1))
    except ValueError:
        return None


def record_v281_picks_to_history(
    supa_url: str,
    secret_key: str,
    match_key: str,
    home_team: str,
    away_team: str,
    kickoff_at: Optional[str],
    v281_verdict: Optional[Dict[str, Any]],
    stage_label: str = "T-20",
) -> int:
    """
    Tự động ghi các lựa chọn chốt ở mốc T-20 (v2.8.1) vào bảng `public.pick_history`.
    - Quy ước vốn: CAO = 1.5u, THAP = 0.5u, Odds mặc định = 1.90.
    - Upsert theo `pick_key` để tuyệt đối không ghi trùng nếu chạy lại.
    """
    if str(stage_label or "").upper().strip() != "T-20":
        return 0
    if not isinstance(v281_verdict, dict) or not v281_verdict.get("valid"):
        return 0

    ko_dt = _parse_iso_utc(kickoff_at)
    slate_vn = (ko_dt.astimezone(VN_TZ) if ko_dt else datetime.now(VN_TZ)).strftime("%Y-%m-%d")
    home_u = str(home_team or "").strip().upper()
    away_u = str(away_team or "").strip().upper()

    rows_to_upsert: List[Dict[str, Any]] = []
    for market_key, v_key in (("SPREAD", "spread"), ("TOTAL", "total")):
        item = v281_verdict.get(v_key) or {}
        if item.get("action") != "PICK" or not item.get("pick_text"):
            continue
        tier = "CAO" if str(item.get("tier") or "").upper() == "CAO" else "THAP"
        units = 1.0 if tier == "CAO" else 0.5
        pick_text = str(item["pick_text"]).strip()
        rows_to_upsert.append(
            {
                "pick_key": f"{match_key}__{market_key}",
                "match_key": match_key,
                "sport": "NBA",
                "slate_date": slate_vn,
                "kickoff_at": kickoff_at or datetime.now(timezone.utc).isoformat(),
                "home_team": home_u,
                "away_team": away_u,
                "market": market_key,
                "pick_side": str(item.get("side") or "").upper() or None,
                "line": _extract_line_from_pick_text(pick_text),
                "pick_text": pick_text,
                "tier": tier,
                "units": units,
                "odds": 1.9,
                "stage": "T-20",
                "status": "PENDING",
                "pnl_units": 0.0,
                "source": "AUTO_V281",
                "is_public": False,
            }
        )

    if not rows_to_upsert:
        return 0

    base = supa_url.rstrip("/") + "/rest/v1/pick_history"
    headers = {**_supa_headers(secret_key), "Prefer": "resolution=merge-duplicates,return=minimal"}
    r = requests.post(base, headers=headers, params={"on_conflict": "pick_key"}, json=rows_to_upsert, timeout=15)
    if r.status_code not in (200, 201, 204):
        print(f"[WARN] record_v281_picks_to_history failed ({r.status_code}): {r.text[:180]}", file=sys.stderr)
        return 0
    return len(rows_to_upsert)

def _sync_card_data_to_live_lines(
    card_data: Dict[str, Any],
    match: Optional[Dict[str, Any]],
    book_map: Optional[Dict[str, Any]],
) -> Dict[str, Any]:
    """Đồng bộ kèo thị trường, điểm lợi thế & % cover trên ảnh Thẻ 2/2 theo đúng kèo live của Thẻ 1/2."""
    if not isinstance(card_data, dict) or match is None or _extract_market_context is None:
        return card_data
    try:
        ctx = _extract_market_context(match, book_map)
    except Exception:
        return card_data

    synced = dict(card_data)
    home_full = str(synced.get("home_full") or synced.get("home_code") or "Home")
    away_full = str(synced.get("away_full") or synced.get("away_code") or "Away")

    close_sp = ctx.get("close_sp")
    if close_sp is not None:
        raw_mh = synced.get("margin_home")
        if raw_mh is None:
            raw_mh = float(synced.get("proj_home") or 0) - float(synced.get("proj_away") or 0)
        margin_h = float(raw_mh)
        sp_val = round(float(close_sp), 1)
        edge_home = margin_h + sp_val
        p_home = 0.5 * (1.0 + math.erf((edge_home / 13.78) / math.sqrt(2.0))) * 100.0
        if edge_home >= 0:
            s_side, s_team, s_edge, s_prob = "HOME", home_full, edge_home, p_home
        else:
            s_side, s_team, s_edge, s_prob = "AWAY", away_full, abs(edge_home), 100.0 - p_home
        synced["market_spread_home"] = sp_val
        synced["spread_lean_side"] = s_side
        synced["spread_lean_team"] = s_team
        synced["spread_edge_pts"] = round(s_edge, 1)
        synced["spread_cover_prob"] = round(max(0.1, min(99.9, s_prob)), 1)

    close_tot = ctx.get("close_tot")
    if close_tot is not None:
        raw_mt = synced.get("model_total")
        if raw_mt is None:
            raw_mt = float(synced.get("proj_home") or 0) + float(synced.get("proj_away") or 0)
        model_tot = float(raw_mt)
        tot_val = round(float(close_tot), 1)
        diff_ov = model_tot - tot_val
        p_ov = 0.5 * (1.0 + math.erf((diff_ov / 18.80) / math.sqrt(2.0))) * 100.0
        if diff_ov >= 0:
            t_side, t_edge, t_prob = "OVER", diff_ov, p_ov
        else:
            t_side, t_edge, t_prob = "UNDER", abs(diff_ov), 100.0 - p_ov
        synced["market_total"] = tot_val
        synced["total_lean_side"] = t_side
        synced["total_edge_pts"] = round(t_edge, 1)
        synced["total_prob"] = round(max(0.1, min(99.9, t_prob)), 1)

    return synced
  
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
    match: Optional[Dict[str, Any]] = None,
    book_map: Optional[Dict[str, Any]] = None,
    flow_direction: Optional[Dict[str, Any]] = None,
) -> Tuple[bool, str]:
    """
    Sends Thẻ 2/2 (1080x1080) independently for a single NBA match.
    Computes deterministic NBA v2.8.1 verdict and renders the clean bottom conclusion block on Card 2/2.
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
    eff_kickoff = kickoff_at or row.get("kickoff_at") or card_data.get("kickoff_at")

    # Compute exact minutes before tip-off for pre-T20 reminder line
    mins_to_ko: Optional[int] = None
    ko_dt = _parse_iso_utc(eff_kickoff)
    if ko_dt is not None:
        diff_m = int(round((ko_dt - datetime.now(timezone.utc)).total_seconds() / 60.0))
        if diff_m > 0:
            mins_to_ko = diff_m

    # Run deterministic v2.8.1 filter (fetch match/book_map if invoked standalone)
    v281_verdict: Optional[Dict[str, Any]] = None
    if evaluate_v281_nba is not None:
        try:
            m_obj = match
            bm_obj = book_map
            if m_obj is None:
                m_obj, bm_fetched = _fetch_match_and_bookmap(supa_url, supa_secret, match_key)
                if bm_obj is None:
                    bm_obj = bm_fetched

    # Run deterministic v2.8.1 filter
    v281_verdict: Optional[Dict[str, Any]] = None
    if evaluate_v281_nba is not None and m_obj is not None:
        try:
            v281_verdict = evaluate_v281_nba(
                m_obj,
                bm_obj,
                card_data,
                stage_label=stage_label,
                flow_direction=flow_direction,
            )
        except Exception as err:
            print(f"[WARN] v281_filter failed for {match_key}: {err}", file=sys.stderr)

    render_card = _sync_card_data_to_live_lines(card_data, m_obj, bm_obj)
    png_bytes = render_model_card_vi(render_card, stage_label=stage_label)
    caption = build_model_caption_vi(
        render_card,
        stage_label=stage_label,
        v281_verdict=v281_verdict,
        mins_to_ko=mins_to_ko,
    )

    png_bytes = render_model_card_vi(card_data, stage_label=stage_label)
    caption = build_model_caption_vi(
        card_data,
        stage_label=stage_label,
        v281_verdict=v281_verdict,
        mins_to_ko=mins_to_ko,
    )
    d_compact = str(card_data.get("slate_date") or "").replace("-", "")
    fname = f"SirHandicap_{card_data.get('home_code', home_team)}_{card_data.get('away_code', away_team)}_{d_compact}_{stage_label}_model_vi.png"

    if dry_run:
        os.makedirs(out_dir, exist_ok=True)
        out_path = os.path.join(out_dir, fname)
        with open(out_path, "wb") as f:
            f.write(png_bytes)
        print(f"--- [DRY-RUN][2/2] Caption {match_key} ({stage_label}) ---\n{caption}\n")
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
            kickoff_at=eff_kickoff,
        )
        logged_n = record_v281_picks_to_history(
            supa_url=supa_url,
            secret_key=supa_secret,
            match_key=match_key,
            home_team=home_team,
            away_team=away_team,
            kickoff_at=eff_kickoff,
            v281_verdict=v281_verdict,
            stage_label=stage_label,
        )
        if logged_n:
            print(f"[HISTORY] Auto-logged {logged_n} T-20 pick(s) for {match_key}")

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
