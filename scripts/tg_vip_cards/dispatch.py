"""
Automated Supabase -> Python Pillow -> Telegram VIP Channel dispatcher (Vietnamese, v1.7).
Optimized for NBA & NFL only (SOCCER excluded) with 2 report checkpoints per game:
  - Stage T120 (Báo cáo sớm ~2 giờ trước trận): window T-132..T-105m -> saved in tg_dispatches as lang='vi_t120'
  - Stage T25  (Chốt trước trận ~20p giờ Hub ≈ T-10p giờ lịch): window T-24..T-5m -> saved in tg_dispatches as lang='vi_t25'
Cách B (2 independent square-ish cards for NBA):
  - Thẻ 1/2 (Book Map + Splits): rings notification normally, displays lead-in banner when Thẻ 2/2 exists.
  - Thẻ 2/2 (Mô hình 10.000 kịch bản): sent 0.5s right after Thẻ 1/2 with disable_notification=True,
    tracked independently under lang='vi_t120_mod' / 'vi_t25_mod'.
  - Independent catch-up pass: if Thẻ 1/2 already went out before /admin/sim finished, sends Thẻ 2/2 automatically
    on the next trigger once `public.model_cards` has the game ready.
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

try:
    from dispatch_model_cards import dispatch_single_model_card, fetch_model_card_for_match
except Exception:
    dispatch_single_model_card = None  # type: ignore[assignment]
    fetch_model_card_for_match = None  # type: ignore[assignment]

LANG_BASE = "vi"
REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
DEFAULT_LOGO = os.path.join(REPO_ROOT, "public", "logo.png")

STAGE_META: Dict[str, Dict[str, str]] = {
    "T120": {
        "db_lang": f"{LANG_BASE}_t120",
        "mod_db_lang": f"{LANG_BASE}_t120_mod",
        "card_badge": "Báo cáo T-120",
        "caption_tag": "📊 <b>[T-120]</b>",
        "caption_footer": "⏱ Báo cáo sớm trước trận (~2 giờ) · Sir Handicap VIP",
        "file_tag": "T120",
    },
    "T25": {
        "db_lang": f"{LANG_BASE}_t25",
        "mod_db_lang": f"{LANG_BASE}_t25_mod",
        "card_badge": "Chốt T-20",
        "caption_tag": "🔒 <b>[CHỐT T-20]</b>",
        "caption_footer": "🔒 Snapshot chốt trước giờ bóng lăn (~25p) · Sir Handicap VIP",
        "file_tag": "T25",
    },
}

STAGE_ALIAS: Dict[str, str] = {"T60": "T120", "T5": "T25", "T20": "T25", "T120": "T120", "T25": "T25"}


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
) -> Tuple[List[Dict[str, Any]], Dict[str, Dict[str, Any]], Dict[str, Set[str]], Dict[str, Set[str]]]:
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

    match_keys = [str(m["match_key"]) for m in matches if m.get("match_key")]
    bm_by_key: Dict[str, Dict[str, Any]] = {}
    for i in range(0, len(match_keys), 80):
        chunk = match_keys[i : i + 80]
        in_list = ",".join(f'"{k}"' for k in chunk)
        r_bm = requests.get(
            f"{base}/book_maps",
            headers=headers,
            params={
                "select": "match_key,sport,total_stake_usd,venues,matrix_2d,summary,updated_at",
                "match_key": f"in.({in_list})",
                "limit": str(len(chunk)),
            },
            timeout=20,
        )
        r_bm.raise_for_status()
        for row in r_bm.json() or []:
            mk = row.get("match_key")
            if not mk:
                continue
            m2d = row.get("matrix_2d") or {}
            pre_v = (m2d.get("pregame_snapshot") or {}).get("venues") if isinstance(m2d, dict) else None
            eff_venues = pre_v if (isinstance(pre_v, list) and len(pre_v) > 0) else (row.get("venues") or [])
            has_real = False
            for vn in eff_venues if isinstance(eff_venues, list) else []:
                nm = str((vn or {}).get("name") or "").strip().lower()
                stk = float((vn or {}).get("stake_usd") or 0)
                if stk > 0 and nm and "hub_splits" not in nm and "sample" not in nm and "betfair" not in nm:
                    has_real = True
                    break
            if has_real:
                bm_by_key[mk] = row

    # Fetch already-dispatched match keys per stage (Thẻ 1/2 + Thẻ 2/2)
    sent_by_stage: Dict[str, Set[str]] = {"T120": set(), "T25": set()}
    sent_mod_by_stage: Dict[str, Set[str]] = {"T120": set(), "T25": set()}
    all_langs = ",".join(
        [
            STAGE_META["T120"]["db_lang"],
            STAGE_META["T25"]["db_lang"],
            STAGE_META["T120"]["mod_db_lang"],
            STAGE_META["T25"]["mod_db_lang"],
        ]
    )
    r_sent = requests.get(
        f"{base}/tg_dispatches",
        headers=headers,
        params={
            "select": "match_key,lang",
            "lang": f"in.({all_langs})",
            "limit": "3000",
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
            if lg == STAGE_META["T120"]["db_lang"]:
                sent_by_stage["T120"].add(mk)
            elif lg == STAGE_META["T25"]["db_lang"]:
                sent_by_stage["T25"].add(mk)
            elif lg == STAGE_META["T120"]["mod_db_lang"]:
                sent_mod_by_stage["T120"].add(mk)
            elif lg == STAGE_META["T25"]["mod_db_lang"]:
                sent_mod_by_stage["T25"].add(mk)
    else:
        print(
            f"[WARN] Could not read tg_dispatches (HTTP {r_sent.status_code}): {r_sent.text[:200]}.",
            file=sys.stderr,
        )

    return matches, bm_by_key, sent_by_stage, sent_mod_by_stage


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


def build_caption_vi(meta: Dict[str, Any], stage: str, has_model_card: bool = False) -> str:
    st = STAGE_META[stage]
    icon = "🏀" if meta["sport"] == "NBA" else "🏈"
    part_tag = " · Thẻ 1/2" if has_model_card else ""
    lines = [
        f"{st['caption_tag']} {icon} <b>{meta['match_title']}</b>{part_tag}",
        f"⏰ {meta['kickoff_vn']}",
    ]
    if meta.get("house_needs"):
        lines.append(f"🏦 Phe Chị cái muốn: <b>{meta['house_needs']}</b>")
    if meta.get("shark_pick"):
        lines.append(f"🦈 Dòng tiền cá mập chọn: <b>{meta['shark_pick']}</b>")
    if meta.get("whale_order"):
        lines.append(f"🔥 Lệnh lớn ghi nhận: <b>{meta['whale_order']}</b>")
    if has_model_card:
        lines.append("👇 <b>Xem tiếp Thẻ 2/2 bên dưới:</b> Mô hình 10.000 kịch bản & Góc nhìn đối kháng")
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
    disable_notification: bool = False,
) -> Optional[int]:
    url = f"https://api.telegram.org/bot{bot_token}/sendPhoto"
    data: Dict[str, Any] = {
        "chat_id": chat_id,
        "caption": caption_html,
        "parse_mode": "HTML",
        "protect_content": "true" if protect_content else "false",
    }
    if disable_notification:
        data["disable_notification"] = "true"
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
    active_m2d = pre_snap if isinstance(pre_snap, dict) else raw_m2d
    pre_sum = (pre_snap.get("summary") or {}) if isinstance(pre_snap, dict) else {}
    summary = {**raw_sum, **pre_sum}
    grid4 = active_m2d.get("grid_4x4") if isinstance(active_m2d, dict) else None
    home_up = str(match.get("home_team") or "").strip().upper()

    data_overwritten_live = bool(
        has_started
        and not isinstance(pre_snap, dict)
        and (
            summary_is_live
            or (ko_dt is not None and bm_upd_dt is not None and bm_upd_dt > ko_dt)
        )
    )

    anchor_sp_home: Optional[float] = None
    anchor_tot: Optional[float] = None
    house_want_sp_side = "EVEN"

    if isinstance(grid4, dict):
        fav_code = str(grid4.get("fav_team") or home_up).strip().upper()
        fav_is_home = fav_code == home_up
        f_spd = parse_line_num(grid4.get("fav_spread"))
        t_line = parse_line_num(grid4.get("total_line"))
        if f_spd is not None:
            anchor_sp_home = f_spd if fav_is_home else -f_spd
        if t_line is not None:
            anchor_tot = t_line

        margs = grid4.get("marginals") or {}
        if isinstance(margs.get("fav_cover"), dict) and isinstance(margs.get("dog_cover"), dict):
            f_ev = margs["fav_cover"].get("ev_pl")
            d_ev = margs["dog_cover"].get("ev_pl")
            if f_ev is not None and d_ev is not None:
                if float(f_ev) >= float(d_ev):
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

    # Strictly separated Source A (Playbook) & Source B (Exchange Chấp/ML only) — mirrors render_card.py 1:1
    has_v21_ex = summary.get("ex_spd_money_home_pct") is not None
    pb_spd_bets = summary.get("spd_bets_home_pct") if summary.get("spd_bets_home_pct") is not None else vip.get("spd_bets_home")
    pb_spd_money = (
        (summary.get("spd_money_home_pct") if summary.get("spd_money_home_pct") is not None else vip.get("spd_money_home"))
        if has_v21_ex
        else (vip.get("spd_money_home") if vip.get("spd_money_home") is not None else summary.get("spd_money_home_pct"))
    )
    pb_tot_bets = summary.get("tot_bets_over_pct") if summary.get("tot_bets_over_pct") is not None else vip.get("tot_bets_over")
    pb_tot_money = (
        (summary.get("tot_money_over_pct") if summary.get("tot_money_over_pct") is not None else vip.get("tot_money_over"))
        if has_v21_ex
        else (vip.get("tot_money_over") if vip.get("tot_money_over") is not None else summary.get("tot_money_over_pct"))
    )
    ex_spd_money = summary.get("ex_spd_money_home_pct") if has_v21_ex else summary.get("spd_money_home_pct")

    return evaluate_money_flow_rules(
        sport=sport,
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
        is_live_without_pregame=data_overwritten_live,
    )


def _has_nba_model_card(supa_url: str, supa_secret: str, match: Dict[str, Any]) -> bool:
    if fetch_model_card_for_match is None:
        return False
    if str(match.get("sport") or "").upper() != "NBA":
        return False
    try:
        row = fetch_model_card_for_match(
            supa_url,
            supa_secret,
            str(match.get("home_team") or ""),
            str(match.get("away_team") or ""),
            match_key=str(match.get("match_key") or ""),
            kickoff_at=match.get("kickoff_at"),
        )
        return bool(row and isinstance(row.get("card_data"), dict))
    except Exception as err:
        print(f"[WARN] model_cards lookup failed for {match.get('match_key')}: {err}", file=sys.stderr)
        return False


def main() -> int:
    parser = argparse.ArgumentParser(description="Dispatch Sir Handicap NBA/NFL VIP Snapshot Cards (T-120 & T-25) to Telegram (VI v1.7).")
    parser.add_argument("--dry-run", action="store_true", help="Render cards to out_cards/ without sending to Telegram.")
    parser.add_argument("--stage", choices=["T120", "T20", "T25", "T60", "T5"], default=None, help="Force a specific stage when testing.")
    parser.add_argument("--force-match-key", default="", help="Render/send a specific match_key immediately.")
    parser.add_argument("--test-latest-n", type=int, default=0, help="Send/render next N upcoming matches ignoring time window.")
    parser.add_argument("--sports", default="", help="Comma-separated sports filter (default: NBA,NFL).")
    parser.add_argument("--t120-min", type=int, default=env_int("T120_WINDOW_MIN", 105))
    parser.add_argument("--t120-max", type=int, default=env_int("T120_WINDOW_MAX", 132))
    parser.add_argument("--t25-min", type=int, default=env_int("T25_WINDOW_MIN", 5))
    parser.add_argument("--t25-max", type=int, default=env_int("T25_WINDOW_MAX", 24))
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
        f"[INFO] Starting VIP Card Dispatch (VI v1.7 · PA 3 T-20) at {now_utc.isoformat()} | dry_run={dry_run} | "
        f"archive={archive_enabled} | sports={sorted(allowed_sports)} | "
        f"T120=T-{args.t120_max}..T-{args.t120_min}m | T25=T-{args.t25_max}..T-{args.t25_min}m"
    )

    matches, bm_by_key, sent_by_stage, sent_mod_by_stage = fetch_supabase_data(supa_url, supa_secret, now_utc)
    candidates = [m for m in matches if m.get("match_key") in bm_by_key]
    print(
        f"[INFO] Loaded {len(matches)} NBA/NFL matches, {len(bm_by_key)} book_maps, "
        f"sent_1/2(T120={len(sent_by_stage['T120'])}, T25={len(sent_by_stage['T25'])}), "
        f"sent_2/2(T120={len(sent_mod_by_stage['T120'])}, T25={len(sent_mod_by_stage['T25'])})."
    )

    jobs: List[Tuple[str, Dict[str, Any]]] = []
    norm_stage = STAGE_ALIAS.get(args.stage, args.stage) if args.stage else None
    manual_stage = norm_stage or "T120"
    is_manual_run = bool(force_key or test_n > 0)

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
        stages_to_check = [norm_stage] if norm_stage else ["T25", "T120"]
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

            if "T25" in stages_to_check and key not in sent_by_stage["T25"]:
                if args.t25_min <= mins_to_ko <= args.t25_max:
                    jobs.append(("T25", m))
                    continue

            if "T120" in stages_to_check and key not in sent_by_stage["T120"]:
                if args.t120_min <= mins_to_ko <= args.t120_max:
                    jobs.append(("T120", m))

    jobs.sort(
        key=lambda item: (
            0 if item[0] == "T25" else 1,
            item[1].get("kickoff_at") or "",
            -float(bm_by_key[item[1]["match_key"]].get("total_stake_usd") or 0),
        )
    )

    out_dir = os.path.join(REPO_ROOT, "out_cards")
    if dry_run:
        os.makedirs(out_dir, exist_ok=True)

    pause_sec = 2.0 if len(jobs) >= 5 else 1.2
    sent_count = 0
    mod_sent_count = 0
    just_processed_mod: Set[Tuple[str, str]] = set()

    # ==================== PASS 1: THẺ 1/2 (+ PAIRED THẺ 2/2 VIA CÁCH B) ====================
    for idx, (stage, m) in enumerate(jobs):
        key = m["match_key"]
        bm = bm_by_key[key]
        st = STAGE_META[stage]
        has_mod = _has_nba_model_card(supa_url, supa_secret, m)

        flow_dir = compute_flow_direction(m, bm, now_utc)
        png_bytes, meta = render_vip_card_vi(
            m,
            bm,
            flow_direction=flow_dir,
            logo_path=DEFAULT_LOGO,
            stage_badge=st["card_badge"],
            has_model_card=has_mod,
        )
        stamp = now_utc.strftime("%Y%m%d-%H%M")
        fname = f"SirHandicap_{key}_{LANG_BASE}_{st['file_tag']}_market_{stamp}.png"

        bm_sum = bm.get("summary") or {}
        upd_dt = parse_iso_utc(bm_sum.get("synced_at") or bm.get("updated_at"))
        age_min = int((now_utc - upd_dt).total_seconds() // 60) if upd_dt else -1
        live_flag = "live" if bm_sum.get("is_live") is True else "pre"
        age_note = f"data_age={age_min}m,{live_flag}" if age_min >= 0 else f"data_age=unknown,{live_flag}"

        if dry_run:
            out_path = os.path.join(out_dir, fname)
            with open(out_path, "wb") as f:
                f.write(png_bytes)
            print(f"[DRY-RUN][{stage}][1/2] Rendered {fname} ({len(png_bytes)} B, {age_note}, has_mod={has_mod}) -> {meta['match_title']}")
            sent_count += 1
            if has_mod and dispatch_single_model_card is not None:
                ok_m, info_m = dispatch_single_model_card(
                    supa_url=supa_url,
                    supa_secret=supa_secret,
                    tg_token=tg_token,
                    tg_chat_id=tg_chat_id,
                    tg_archive_chat_id=tg_archive_chat_id if archive_enabled else "",
                    match_key=key,
                    home_team=str(m.get("home_team") or ""),
                    away_team=str(m.get("away_team") or ""),
                    kickoff_at=m.get("kickoff_at"),
                    match=m,
                    book_map=bm,
                    flow_direction=flow_dir,
                    stage=stage.lower(),
                    protect_content=protect_content,
                    disable_notification=True,
                    dry_run=True,
                    force=True,
                    record_db=False,
                    out_dir=out_dir,
                )
                print(f"[DRY-RUN][{stage}][2/2] {key}: ok={ok_m} ({info_m})")
                if ok_m:
                    mod_sent_count += 1
                    just_processed_mod.add((stage, key))
            continue

        caption = build_caption_vi(meta, stage, has_model_card=has_mod)
        thread_id = resolve_thread_id(meta["sport"])
        archive_thread_id = resolve_thread_id(meta["sport"], prefix="TELEGRAM_ARCHIVE_THREAD") if archive_enabled else None

        # 1) Send Thẻ 1/2 to VIP
        msg_id = send_telegram_photo(
            bot_token=tg_token,
            chat_id=tg_chat_id,
            png_bytes=png_bytes,
            filename=fname,
            caption_html=caption,
            protect_content=protect_content,
            thread_id=thread_id,
        )
        if not is_manual_run:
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
            sent_by_stage[stage].add(key)
        print(f"[SENT][{stage}][1/2] {key} -> vip_chat={tg_chat_id} msg_id={msg_id} ({age_note}) ({meta['match_title']})")

        # 2) Mirror Thẻ 1/2 to Archive (unlocked)
        if archive_enabled:
            time.sleep(0.45)
            try:
                arch_msg_id = send_telegram_photo(
                    bot_token=tg_token,
                    chat_id=tg_archive_chat_id,
                    png_bytes=png_bytes,
                    filename=fname,
                    caption_html=caption,
                    protect_content=False,
                    thread_id=archive_thread_id,
                )
                print(f"[ARCHIVE][{stage}][1/2] {key} -> archive_chat={tg_archive_chat_id} msg_id={arch_msg_id} (unlocked)")
            except Exception as arch_err:
                print(f"[WARN][ARCHIVE][{stage}][1/2] Failed mirroring {key}: {arch_err}", file=sys.stderr)

        # 3) Cách B: immediately send paired Thẻ 2/2 (silent 2nd ping) right underneath Thẻ 1/2
        if has_mod and dispatch_single_model_card is not None:
            time.sleep(0.5)
            try:
                ok_m, info_m = dispatch_single_model_card(
                    supa_url=supa_url,
                    supa_secret=supa_secret,
                    tg_token=tg_token,
                    tg_chat_id=tg_chat_id,
                    tg_archive_chat_id=tg_archive_chat_id if archive_enabled else "",
                    match_key=key,
                    home_team=str(m.get("home_team") or ""),
                    away_team=str(m.get("away_team") or ""),
                    kickoff_at=m.get("kickoff_at"),
                    match=m,
                    book_map=bm,
                    flow_direction=flow_dir,
                    stage=stage.lower(),
                    protect_content=protect_content,
                    disable_notification=True,
                    dry_run=False,
                    force=is_manual_run,
                    record_db=not is_manual_run,
                    vip_thread_id=thread_id,
                    archive_thread_id=archive_thread_id,
                )
                print(f"[SENT][{stage}][2/2] {key}: ok={ok_m} ({info_m}) (silent)")
                if ok_m:
                    mod_sent_count += 1
                    just_processed_mod.add((stage, key))
                    if not is_manual_run:
                        sent_mod_by_stage[stage].add(key)
            except Exception as mod_err:
                print(f"[WARN][{stage}][2/2] Failed sending model card for {key}: {mod_err}", file=sys.stderr)

        sent_count += 1
        if idx < len(jobs) - 1:
            time.sleep(pause_sec)

    # ==================== PASS 2: INDEPENDENT THẺ 2/2 CATCH-UP ====================
    # If Thẻ 1/2 went out earlier before /admin/sim ran, deliver Thẻ 2/2 independently once model_cards is ready.
    if not is_manual_run and "NBA" in allowed_sports and dispatch_single_model_card is not None:
        for m in candidates:
            if str(m.get("sport") or "").upper() != "NBA":
                continue
            key = m["match_key"]
            ko_dt = parse_iso_utc(m.get("kickoff_at"))
            if not ko_dt:
                continue
            mins_to_ko = (ko_dt - now_utc).total_seconds() / 60.0
            if mins_to_ko < 0:
                continue

            catchup_stage: Optional[str] = None
            if key in sent_by_stage["T25"] and key not in sent_mod_by_stage["T25"]:
                catchup_stage = "T25"
            elif key in sent_by_stage["T120"] and key not in sent_mod_by_stage["T120"] and mins_to_ko > args.t25_max:
                catchup_stage = "T120"

            if not catchup_stage or (catchup_stage, key) in just_processed_mod:
                continue
            if not _has_nba_model_card(supa_url, supa_secret, m):
                continue

            thread_id = resolve_thread_id("NBA")
            archive_thread_id = resolve_thread_id("NBA", prefix="TELEGRAM_ARCHIVE_THREAD") if archive_enabled else None
            try:
                bm_catch = bm_by_key.get(key)
                flow_catch = compute_flow_direction(m, bm_catch, now_utc) if bm_catch else None
                ok_m, info_m = dispatch_single_model_card(
                    supa_url=supa_url,
                    supa_secret=supa_secret,
                    tg_token=tg_token,
                    tg_chat_id=tg_chat_id,
                    tg_archive_chat_id=tg_archive_chat_id if archive_enabled else "",
                    match_key=key,
                    home_team=str(m.get("home_team") or ""),
                    away_team=str(m.get("away_team") or ""),
                    kickoff_at=m.get("kickoff_at"),
                    match=m,
                    book_map=bm_catch,
                    flow_direction=flow_catch,
                    stage=catchup_stage.lower(),
                    protect_content=protect_content,
                    disable_notification=True,
                    dry_run=dry_run,
                    force=False,
                    record_db=not dry_run,
                    out_dir=out_dir,
                    vip_thread_id=thread_id,
                    archive_thread_id=archive_thread_id,
                )
                print(f"[CATCHUP][{catchup_stage}][2/2] {key}: ok={ok_m} ({info_m})")
                if ok_m:
                    mod_sent_count += 1
                    if not dry_run:
                        time.sleep(0.8)
            except Exception as err:
                print(f"[WARN][CATCHUP][{catchup_stage}][2/2] {key} failed: {err}", file=sys.stderr)

    if sent_count == 0 and mod_sent_count == 0:
        print("[INFO] No eligible NBA/NFL cards (1/2 or 2/2) to dispatch in this run.")
    else:
        print(f"[DONE] Processed {sent_count} Thẻ 1/2 cards and {mod_sent_count} Thẻ 2/2 model cards.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
