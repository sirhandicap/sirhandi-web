"""
Automated Supabase -> Python Pillow -> Telegram VIP Channel dispatcher (Vietnamese).
Optimized for NBA & NFL only (SOCCER excluded) with 2 report checkpoints per game:
  - Stage T60 (Báo cáo sớm ~60 phút trước trận): window T-68..T-46m -> saved in tg_dispatches as lang='vi_t60'
  - Stage T5  (Chốt cuối sát giờ bóng lăn):      window T-15..T+3m  -> saved in tg_dispatches as lang='vi_t5'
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

LANG_BASE = "vi"
REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
DEFAULT_LOGO = os.path.join(REPO_ROOT, "public", "logo.png")

STAGE_META: Dict[str, Dict[str, str]] = {
    "T60": {
        "db_lang": f"{LANG_BASE}_t60",
        "card_badge": "Báo cáo T-60",
        "caption_tag": "📊 <b>[T-60]</b>",
        "caption_footer": "⏱ Báo cáo sớm trước trận (~60p) · Sir Handicap VIP",
        "file_tag": "T60",
    },
    "T5": {
        "db_lang": f"{LANG_BASE}_t5",
        "card_badge": "Chốt T-5",
        "caption_tag": "🔒 <b>[CHỐT T-5]</b>",
        "caption_footer": "🔒 Snapshot chốt sát giờ bóng lăn · Sir Handicap VIP",
        "file_tag": "T5",
    },
}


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
) -> Tuple[List[Dict[str, Any]], Dict[str, Dict[str, Any]], Dict[str, Set[str]]]:
    base = supa_url.rstrip("/") + "/rest/v1"
    headers = supabase_headers(secret_key)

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

    # Fetch already-dispatched match keys per stage (vi_t60 & vi_t5)
    sent_by_stage: Dict[str, Set[str]] = {"T60": set(), "T5": set()}
    r_sent = requests.get(
        f"{base}/tg_dispatches",
        headers=headers,
        params={
            "select": "match_key,lang",
            "lang": f"in.({STAGE_META['T60']['db_lang']},{STAGE_META['T5']['db_lang']})",
            "limit": "2000",
            "order": "sent_at.desc",
        },
        timeout=20,
    )
    if r_sent.status_code == 200:
        for row in r_sent.json() or []:
            mk = row.get("match_key")
            lg = row.get("lang")
            if not mk:
                continue
            if lg == STAGE_META["T60"]["db_lang"]:
                sent_by_stage["T60"].add(mk)
            elif lg == STAGE_META["T5"]["db_lang"]:
                sent_by_stage["T5"].add(mk)
    else:
        print(
            f"[WARN] Could not read tg_dispatches (HTTP {r_sent.status_code}): {r_sent.text[:200]}.",
            file=sys.stderr,
        )

    return matches, bm_by_key, sent_by_stage


def record_dispatch(
    supa_url: str,
    secret_key: str,
    match_key: str,
    stage: str,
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
        "lang": STAGE_META[stage]["db_lang"],
        "sport": sport,
        "channel_id": str(channel_id),
        "message_id": message_id,
        "stake_usd": round(float(stake_usd or 0), 2),
        "kickoff_at": kickoff_at,
        "sent_at": datetime.now(timezone.utc).isoformat(),
    }
    r = requests.post(f"{base}/tg_dispatches", headers=headers, json=payload, timeout=15)
    if r.status_code not in (200, 201, 204):
        print(f"[WARN] Failed recording {stage} dispatch for {match_key}: {r.status_code} {r.text[:200]}", file=sys.stderr)


def build_caption_vi(meta: Dict[str, Any], stage: str) -> str:
    st = STAGE_META[stage]
    icon = "🏀" if meta["sport"] == "NBA" else "🏈"
    lines = [
        f"{st['caption_tag']} {icon} <b>{meta['match_title']}</b>",
        f"⏰ {meta['kickoff_vn']}",
    ]
    if meta.get("house_needs"):
        lines.append(f"🏦 Phe Chị cái muốn: <b>{meta['house_needs']}</b>")
    if meta.get("shark_pick"):
        lines.append(f"🦈 Dòng tiền cá mập chọn: <b>{meta['shark_pick']}</b>")
    lines.append(st["caption_footer"])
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


def resolve_thread_id(sport: str, prefix: str = "TELEGRAM_THREAD") -> Optional[int]:
    key = f"{prefix}_{sport.upper()}"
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
    bm_upd_dt = parse_iso_utc(raw_sum.get("synced_at") or bm.get("updated_at"))
    match_status = str(match.get("status") or "").strip().upper()
    summary_is_live = bool(raw_sum.get("is_live") is True)
    has_started = bool((ko_dt and now_utc >= ko_dt) or summary_is_live or match_status == "LIVE_OR_DONE")

    pre_snap = raw_m2d.get("pregame_snapshot") if isinstance(raw_m2d, dict) else None
    pre_sum = (pre_snap.get("summary") or {}) if isinstance(pre_snap, dict) else {}
    pre_g4 = (pre_snap.get("grid_4x4") or {}) if isinstance(pre_snap, dict) else None
    home_up = str(match.get("home_team") or "").strip().upper()

    # Guardrail #1: nếu trận đã bắt đầu mà không có pregame_snapshot và dữ liệu đã bị ghi đè live
    data_overwritten_live = bool(
        has_started
        and not isinstance(pre_snap, dict)
        and (
            summary_is_live
            or (ko_dt is not None and bm_upd_dt is not None and bm_upd_dt > ko_dt)
        )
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
    parser = argparse.ArgumentParser(description="Dispatch Sir Handicap NBA/NFL VIP Snapshot Cards (T-60 & T-5) to Telegram (VI).")
    parser.add_argument("--dry-run", action="store_true", help="Render cards to out_cards/ without sending to Telegram.")
    parser.add_argument("--stage", choices=["T60", "T5"], default=None, help="Force a specific stage (T60 or T5) when testing.")
    parser.add_argument("--force-match-key", default="", help="Render/send a specific match_key immediately.")
    parser.add_argument("--test-latest-n", type=int, default=0, help="Send/render next N upcoming matches ignoring time window.")
    parser.add_argument("--sports", default="", help="Comma-separated sports filter (default: NBA,NFL).")
    parser.add_argument("--t60-min", type=int, default=env_int("T60_WINDOW_MIN", 46))
    parser.add_argument("--t60-max", type=int, default=env_int("T60_WINDOW_MAX", 68))
    parser.add_argument("--t5-min", type=int, default=env_int("T5_WINDOW_MIN", -3))
    parser.add_argument("--t5-max", type=int, default=env_int("T5_WINDOW_MAX", 15))
    parser.add_argument("--min-stake", type=float, default=float(env_str("MIN_STAKE_USD", "0") or 0))
    args = parser.parse_args()

    supa_url = env_str("SUPABASE_URL") or env_str("NEXT_PUBLIC_SUPABASE_URL")
    supa_secret = env_str("SUPABASE_SECRET_KEY") or env_str("SUPABASE_SERVICE_ROLE_KEY")
    tg_token = env_str("TELEGRAM_BOT_TOKEN")
    tg_chat_id = env_str("TELEGRAM_CHAT_ID")
    tg_archive_chat_id = env_str("TELEGRAM_ARCHIVE_CHAT_ID")
    protect_content = env_bool("TG_PROTECT_CONTENT", True)

    dry_run = args.dry_run or env_bool("DRY_RUN", False)
    force_key = args.force_match_key.strip() or env_str("FORCE_MATCH_KEY", "")
    test_n = args.test_latest_n or env_int("TEST_LATEST_N", 0)
    sports_raw = args.sports.strip() or env_str("ALLOWED_SPORTS", "NBA,NFL")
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
    archive_enabled = bool(tg_archive_chat_id and tg_archive_chat_id != tg_chat_id)
    print(
        f"[INFO] Starting VIP Card Dispatch (VI) at {now_utc.isoformat()} | dry_run={dry_run} | "
        f"archive={archive_enabled} | sports={sorted(allowed_sports)} | "
        f"T60=T-{args.t60_max}..T-{args.t60_min}m | T5=T-{args.t5_max}..T{-args.t5_min:+d}m"
    )

    matches, bm_by_key, sent_by_stage = fetch_supabase_data(supa_url, supa_secret, now_utc)
    candidates = [m for m in matches if m.get("match_key") in bm_by_key]
    print(
        f"[INFO] Loaded {len(matches)} NBA/NFL matches, {len(bm_by_key)} book_maps, "
        f"sent(T60={len(sent_by_stage['T60'])}, T5={len(sent_by_stage['T5'])})."
    )

    # Queue of (stage, match_dict)
    jobs: List[Tuple[str, Dict[str, Any]]] = []
    manual_stage = args.stage or "T60"

    if force_key:
        matched = [m for m in candidates if m["match_key"] == force_key]
        if not matched:
            print(f"[WARN] force_match_key={force_key} not found with NBA/NFL Book Map data.")
        else:
            jobs = [(manual_stage, m) for m in matched]
    elif test_n > 0:
        upcoming = []
        for m in candidates:
            sp = str(m.get("sport") or "").upper()
            if sp not in allowed_sports:
                continue
            ko_dt = parse_iso_utc(m.get("kickoff_at"))
            if ko_dt and ko_dt >= now_utc:
                upcoming.append(m)
        jobs = [(manual_stage, m) for m in upcoming[:test_n]]
    else:
        stages_to_check = [args.stage] if args.stage else ["T5", "T60"]
        for m in candidates:
            key = m["match_key"]
            sp = str(m.get("sport") or "").upper()
            if sp not in allowed_sports:
                continue
            stake = float(bm_by_key[key].get("total_stake_usd") or 0)
            if stake < args.min_stake:
                continue
            ko_dt = parse_iso_utc(m.get("kickoff_at"))
            if not ko_dt:
                continue
            mins_to_ko = (ko_dt - now_utc).total_seconds() / 60.0

            if "T5" in stages_to_check and key not in sent_by_stage["T5"]:
                if args.t5_min <= mins_to_ko <= args.t5_max:
                    jobs.append(("T5", m))
                    continue

            if "T60" in stages_to_check and key not in sent_by_stage["T60"]:
                if args.t60_min <= mins_to_ko <= args.t60_max:
                    jobs.append(("T60", m))

    if not jobs:
        print("[INFO] No eligible NBA/NFL matches for T-60 or T-5 in this run.")
        return 0

    # Priority: T5 (imminent kickoff) first, then kickoff time, then highest market volume
    jobs.sort(
        key=lambda item: (
            0 if item[0] == "T5" else 1,
            item[1].get("kickoff_at") or "",
            -float(bm_by_key[item[1]["match_key"]].get("total_stake_usd") or 0),
        )
    )

    out_dir = os.path.join(REPO_ROOT, "out_cards")
    if dry_run:
        os.makedirs(out_dir, exist_ok=True)

    pause_sec = 2.0 if len(jobs) >= 5 else 1.2
    sent_count = 0

    for idx, (stage, m) in enumerate(jobs):
        key = m["match_key"]
        bm = bm_by_key[key]
        st = STAGE_META[stage]
        flow_dir = compute_flow_direction(m, bm, now_utc)
        png_bytes, meta = render_vip_card_vi(
            m,
            bm,
            flow_direction=flow_dir,
            logo_path=DEFAULT_LOGO,
            stage_badge=st["card_badge"],
        )
        stamp = now_utc.strftime("%Y%m%d-%H%M")
        fname = f"SirHandicap_{key}_{LANG_BASE}_{st['file_tag']}_{stamp}.png"

        bm_sum = bm.get("summary") or {}
        upd_dt = parse_iso_utc(bm_sum.get("synced_at") or bm.get("updated_at"))
        age_min = int((now_utc - upd_dt).total_seconds() // 60) if upd_dt else -1
        live_flag = "live" if bm_sum.get("is_live") is True else "pre"
        age_note = f"data_age={age_min}m,{live_flag}" if age_min >= 0 else f"data_age=unknown,{live_flag}"

        if dry_run:
            out_path = os.path.join(out_dir, fname)
            with open(out_path, "wb") as f:
                f.write(png_bytes)
            print(f"[DRY-RUN][{stage}] Rendered {fname} ({len(png_bytes)} B, {age_note}) -> {meta['match_title']}")
            sent_count += 1
            continue

        caption = build_caption_vi(meta, stage)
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
                stage=stage,
                sport=meta["sport"],
                channel_id=tg_chat_id,
                message_id=msg_id,
                stake_usd=meta["total_stake_usd"],
                kickoff_at=m.get("kickoff_at"),
            )
        print(f"[SENT][{stage}] {key} -> vip_chat={tg_chat_id} msg_id={msg_id} ({age_note}) ({meta['match_title']})")

        # Gửi song song 1 bản KHÔNG khóa lưu/chuyển tiếp sang Kho lưu trữ riêng (không làm lỗi luồng VIP nếu kho lỗi)
        if archive_enabled:
            time.sleep(0.5)
            try:
                archive_thread_id = resolve_thread_id(meta["sport"], prefix="TELEGRAM_ARCHIVE_THREAD")
                arch_msg_id = send_telegram_photo(
                    bot_token=tg_token,
                    chat_id=tg_archive_chat_id,
                    png_bytes=png_bytes,
                    filename=fname,
                    caption_html=caption,
                    protect_content=False,
                    thread_id=archive_thread_id,
                )
                print(f"[ARCHIVE][{stage}] {key} -> archive_chat={tg_archive_chat_id} msg_id={arch_msg_id} (unlocked)")
            except Exception as arch_err:
                print(
                    f"[WARN][ARCHIVE][{stage}] Failed mirroring {key} to {tg_archive_chat_id}: {arch_err}",
                    file=sys.stderr,
                )

        sent_count += 1
        if idx < len(jobs) - 1:
            time.sleep(pause_sec)

    print(f"[DONE] Processed {sent_count}/{len(jobs)} NBA/NFL cards successfully.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
