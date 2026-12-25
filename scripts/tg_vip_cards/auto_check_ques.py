#!/usr/bin/env python3
"""
Sir Handicap — Auto T-30 QUES Checker & Auto Re-Sim (0 usage Gemini)
- Chỉ cần `requests` (dùng sẵn môi trường Python của GitHub Actions, không cần cài thêm bs4).
- Đọc `sim_jobs` mới nhất trên Supabase (giữ trạng thái `ques_state` mới nhất mỗi trận để chống chạy trùng).
- Kiểm tra các trận NBA sắp đá trong khung [T-50p .. T-18p] (ngay trước mốc bắn thẻ VIP T-20).
- Cào trực tiếp `rotowire.com/basketball/nba-lineups.php` (kèm dự phòng tự động ESPN JSON API nếu RotoWire chặn IP):
    * OUT / DOUBT   -> gạt `ques_state` sang "OUT"
    * Confirmed IN  -> gạt `ques_state` sang "IN" (nếu trước đó là "OUT")
    * Còn GTD/QUES  -> giữ nguyên, không đoán bừa
- Đồng thời cảnh báo ngay nếu phát sinh ca OUT bất ngờ ở cầu thủ rotation (>= 20 phút) chưa có trong danh sách QUES.
- Khi có ca QUES đổi trạng thái:
    * Nếu đã cài `SIM_GH_TOKEN` + `SIM_GH_REPO` + `SIM_GH_WORKFLOW`: tự tạo job `sim_jobs` cho ĐÚNG các trận
      bị đổi và tự kích hoạt GitHub Actions chạy lại mô phỏng.
    * Luôn gửi thông báo gọn vào nhóm Telegram Admin/Archive (`TELEGRAM_ARCHIVE_CHAT_ID`).
"""
from __future__ import annotations

import argparse
import os
import re
import sys
import unicodedata
from datetime import datetime, timedelta, timezone
from html.parser import HTMLParser
from typing import Any, Dict, List, Optional, Tuple

import requests

ROTOWIRE_URL = "https://www.rotowire.com/basketball/nba-lineups.php"
ESPN_NBA_SCOREBOARD = "https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard"
ESPN_NBA_SUMMARY = "https://site.api.espn.com/apis/site/v2/sports/basketball/nba/summary"

VOID_TAGS = {
    "area", "base", "br", "col", "embed", "hr", "img",
    "input", "link", "meta", "param", "source", "track", "wbr",
}

TEAM_ALIAS: Dict[str, str] = {
    "GS": "GSW", "GSW": "GSW",
    "NY": "NYK", "NYK": "NYK",
    "NO": "NOP", "NOP": "NOP",
    "SA": "SAS", "SAS": "SAS",
    "PHO": "PHX", "PHX": "PHX",
    "WSH": "WAS", "WAS": "WAS",
    "UTAH": "UTA", "UTA": "UTA",
    "BRK": "BKN", "BKN": "BKN",
    "CHO": "CHA", "CHA": "CHA",
}

PLAYER_ALIASES: List[Tuple[str, str]] = [
    ("Alexandre Sarr", "Alex Sarr"),
    ("Goga Bitadze", "ga Bitadze"),
    ("Hansen Yang", "Yang Hansen"),
    ("Yang Hangsen", "Yang Hansen"),
    ("Jimmy Butler III", "Jimmy Butler"),
    ("Nicolas Claxton", "Nic Claxton"),
    ("Carlton Carrington", "Bub Carrington"),
    ("Ronald Holland II", "Ron Holland"),
    ("Herbert Jones", "Herb Jones"),
    ("Cameron Thomas", "Cam Thomas"),
    ("Cameron Johnson", "Cam Johnson"),
    ("Kenyon Martin Jr.", "KJ Martin"),
    ("Robert Williams III", "Robert Williams"),
    ("Dereck Lively II", "Dereck Lively"),
    ("Trey Murphy III", "Trey Murphy"),
]
NAME_SUFFIXES = {"jr", "sr", "ii", "iii", "iv"}


def _env(key: str, default: str = "") -> str:
    return (os.getenv(key) or default).strip()


def norm_team(raw: str) -> str:
    c = re.sub(r"[^A-Z]", "", str(raw or "").upper())
    return TEAM_ALIAS.get(c, c)


def norm_name(raw: str) -> str:
    s = unicodedata.normalize(
        "NFD",
        str(raw or "").lower().replace("_", " ").replace(".", "").replace("'", "").replace("-", " "),
    )
    return " ".join("".join(ch for ch in s if unicodedata.category(ch) != "Mn").split())


def strip_suffix(raw: str) -> str:
    return " ".join(w for w in norm_name(raw).split() if w not in NAME_SUFFIXES)


def compact_key(raw: str) -> str:
    return "".join(ch for ch in strip_suffix(raw) if ch.isalnum())


def name_variants(raw: str) -> set:
    k = compact_key(raw)
    out = {k} if k else set()
    for a, b in PLAYER_ALIASES:
        ka, kb = compact_key(a), compact_key(b)
        if k == ka:
            out.add(kb)
        elif k == kb:
            out.add(ka)
    return out


def same_player(full_name: str, candidate_name: str) -> bool:
    """Khớp họ tên đầy đủ với tên trên RotoWire/ESPN (hỗ trợ alias, lệch hậu tố Jr/III và viết tắt kiểu 'K. Towns')."""
    if not full_name or not candidate_name:
        return False
    if name_variants(full_name) & name_variants(candidate_name):
        return True

    fw = [w for w in norm_name(full_name).split() if w not in NAME_SUFFIXES]
    cw = [w for w in norm_name(candidate_name).split() if w not in NAME_SUFFIXES]
    if len(fw) >= 2 and len(cw) >= 2 and fw[-1] == cw[-1]:
        if len(cw[0]) == 1 and fw[0].startswith(cw[0]):
            return True
        if len(fw[0]) == 1 and cw[0].startswith(fw[0]):
            return True
    return False


def parse_iso_utc(raw: Any) -> Optional[datetime]:
    if not raw:
        return None
    try:
        dt = datetime.fromisoformat(str(raw).replace("Z", "+00:00"))
        return dt if dt.tzinfo is not None else dt.replace(tzinfo=timezone.utc)
    except ValueError:
        return None


def _supa_headers(secret_key: str) -> Dict[str, str]:
    return {
        "apikey": secret_key,
        "Authorization": f"Bearer {secret_key}",
        "Content-Type": "application/json",
    }


class _RotoWireParser(HTMLParser):
    """Lightweight stdlib HTML parser for `rotowire.com/basketball/nba-lineups.php` (bỏ qua thẻ void HTML5)."""

    def __init__(self) -> None:
        super().__init__()
        self.games: Dict[Tuple[str, str], Dict[str, Any]] = {}
        self._in_card = False
        self._card_depth = 0
        self._abbrs: List[str] = []
        self._lists: Dict[str, Dict[str, Any]] = {}

        self._cur_side: Optional[str] = None
        self._ul_depth = 0
        self._in_inj_section = False

        self._in_abbr = False
        self._in_status = False
        self._status_buf: List[str] = []

        self._in_player = False
        self._player_classes = ""
        self._player_name = ""
        self._player_inj_buf: List[str] = []
        self._in_player_a = False
        self._in_player_inj = False

    def flush_card(self) -> None:
        if self._in_card and len(self._abbrs) >= 2:
            aw, hm = self._abbrs[0], self._abbrs[1]
            self.games[(aw, hm)] = {
                "source": "ROTOWIRE",
                "status": {aw: self._lists["visit"]["status"], hm: self._lists["home"]["status"]},
                "players": {aw: self._lists["visit"]["players"], hm: self._lists["home"]["players"]},
            }
        self._in_card = False
        self._card_depth = 0
        self._cur_side = None
        self._ul_depth = 0
        self._in_inj_section = False
        self._in_abbr = False
        self._in_status = False
        self._in_player = False
        self._in_player_a = False
        self._in_player_inj = False

    def handle_starttag(self, tag: str, attrs: List[Tuple[str, Optional[str]]]) -> None:
        tag_l = tag.lower()
        amap = dict(attrs)
        cls_set = set((amap.get("class") or "").split())

        if tag_l == "div" and {"lineup", "is-nba"}.issubset(cls_set):
            if self._in_card:
                self.flush_card()
            self._in_card = True
            self._card_depth = 1
            self._abbrs = []
            self._lists = {
                "visit": {"status": "EXPECTED", "players": []},
                "home": {"status": "EXPECTED", "players": []},
            }
            return

        if not self._in_card:
            return

        is_void = tag_l in VOID_TAGS
        if not is_void:
            self._card_depth += 1

        if "lineup__abbr" in cls_set:
            self._in_abbr = True
        elif tag_l == "ul" and "lineup__list" in cls_set:
            if "is-visit" in cls_set:
                self._cur_side = "visit"
            elif "is-home" in cls_set:
                self._cur_side = "home"
            else:
                self._cur_side = None
            if self._cur_side:
                self._ul_depth = 1
                self._in_inj_section = False
        elif self._cur_side:
            if not is_void:
                self._ul_depth += 1
            if tag_l == "li" and "lineup__status" in cls_set:
                self._in_status = True
                self._status_buf = []
            elif tag_l == "li" and "lineup__title" in cls_set:
                self._in_inj_section = True
            elif tag_l == "li" and "lineup__player" in cls_set:
                self._in_player = True
                self._player_classes = (amap.get("class") or "").lower()
                self._player_name = ""
                self._player_inj_buf = []
            elif self._in_player and tag_l == "a":
                self._in_player_a = True
                if amap.get("title"):
                    self._player_name = str(amap.get("title") or "").strip()
            elif self._in_player and "lineup__inj" in cls_set:
                self._in_player_inj = True

    def handle_data(self, data: str) -> None:
        if not self._in_card:
            return
        if self._in_abbr:
            code = norm_team(data)
            if code and code not in self._abbrs:
                self._abbrs.append(code)
        elif self._in_status:
            self._status_buf.append(data)
        elif self._in_player_a and not self._player_name:
            txt = data.strip()
            if txt:
                self._player_name = txt
        elif self._in_player_inj:
            self._player_inj_buf.append(data)

    def handle_endtag(self, tag: str) -> None:
        if not self._in_card:
            return
        tag_l = tag.lower()
        if tag_l in VOID_TAGS:
            return

        if self._in_abbr:
            self._in_abbr = False

        if self._cur_side:
            if self._in_player_a and tag_l == "a":
                self._in_player_a = False
            elif self._in_player_inj and tag_l == "span":
                self._in_player_inj = False
            elif self._in_status and tag_l == "li":
                st_txt = " ".join(self._status_buf).upper()
                if "CONFIRMED" in st_txt:
                    self._lists[self._cur_side]["status"] = "CONFIRMED"
                self._in_status = False
            elif self._in_player and tag_l == "li":
                if self._player_name:
                    inj_txt = " ".join(self._player_inj_buf).strip().upper()
                    cls = self._player_classes
                    if "is-pct-play-0" in cls or inj_txt in ("OUT", "OFS"):
                        st = "OUT"
                    elif "is-pct-play-25" in cls or inj_txt in ("DOUBT", "D"):
                        st = "DOUBT"
                    elif "is-pct-play-50" in cls or inj_txt in ("GTD", "QUES", "Q"):
                        st = "QUES"
                    elif "is-pct-play-75" in cls or inj_txt in ("PROB", "P"):
                        st = "PROB"
                    elif self._in_inj_section:
                        st = "QUES"
                    else:
                        st = "STARTER"
                    self._lists[self._cur_side]["players"].append(
                        {"name": self._player_name, "status": st}
                    )
                self._in_player = False

            self._ul_depth -= 1
            if self._ul_depth <= 0:
                self._cur_side = None
                self._in_inj_section = False

        self._card_depth -= 1
        if self._card_depth <= 0:
            self.flush_card()


def parse_rotowire_html(html: str) -> Dict[Tuple[str, str], Dict[str, Any]]:
    parser = _RotoWireParser()
    parser.feed(html)
    parser.flush_card()
    return parser.games


def fetch_rotowire_lineups() -> Dict[Tuple[str, str], Dict[str, Any]]:
    headers = {
        "User-Agent": (
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
            "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
        ),
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.9",
        "Referer": "https://www.rotowire.com/basketball/",
    }
    try:
        r = requests.get(ROTOWIRE_URL, headers=headers, timeout=20)
        html = r.text or ""
        n_markers = html.count("lineup is-nba")
        print(f"[INFO] RotoWire HTTP {r.status_code} | HTML={len(html)} bytes | cards_marker={n_markers}")
        if r.status_code != 200:
            return {}
        return parse_rotowire_html(html)
    except Exception as exc:
        print(f"[WARN] Lỗi tải RotoWire: {exc}", file=sys.stderr)
        return {}


def _map_espn_inj_status(raw_status: str) -> str:
    s = str(raw_status or "").strip().upper()
    if "OUT" in s or "INJURED RESERVE" in s or "SUSPENSION" in s:
        return "OUT"
    if "DOUBT" in s:
        return "DOUBT"
    if "PROB" in s:
        return "PROB"
    if "QUES" in s or "DAY-TO-DAY" in s or "GTD" in s:
        return "QUES"
    return "QUES"


def fetch_espn_nba_injuries(needed_pairs: List[Tuple[str, str]]) -> Dict[Tuple[str, str], Dict[str, Any]]:
    """Nguồn dự phòng ESPN JSON API (không bị chặn IP trên GitHub Actions)."""
    needed = set(needed_pairs)
    now_utc = datetime.now(timezone.utc)
    dates = sorted({
        (now_utc + timedelta(days=d)).strftime("%Y%m%d")
        for d in (-1, 0, 1)
    })

    event_ids: Dict[Tuple[str, str], str] = {}
    for ymd in dates:
        try:
            r = requests.get(ESPN_NBA_SCOREBOARD, params={"dates": ymd}, timeout=15)
            if r.status_code != 200:
                continue
            for ev in (r.json().get("events") or []):
                ev_id = str(ev.get("id") or "")
                comps = ev.get("competitions") or []
                if not ev_id or not comps:
                    continue
                competitors = comps[0].get("competitors") or []
                h_obj = next((c for c in competitors if c.get("homeAway") == "home"), None)
                a_obj = next((c for c in competitors if c.get("homeAway") == "away"), None)
                if not h_obj or not a_obj:
                    continue
                hm = norm_team((h_obj.get("team") or {}).get("abbreviation") or "")
                aw = norm_team((a_obj.get("team") or {}).get("abbreviation") or "")
                if (aw, hm) in needed and (aw, hm) not in event_ids:
                    event_ids[(aw, hm)] = ev_id
        except Exception:
            continue

    out: Dict[Tuple[str, str], Dict[str, Any]] = {}
    for (aw, hm), ev_id in event_ids.items():
        try:
            r = requests.get(ESPN_NBA_SUMMARY, params={"event": ev_id}, timeout=15)
            if r.status_code != 200:
                continue
            data = r.json() or {}
            players_by_team: Dict[str, List[Dict[str, str]]] = {aw: [], hm: []}

            for inj_block in (data.get("injuries") or []):
                tm = norm_team((inj_block.get("team") or {}).get("abbreviation") or "")
                if tm not in players_by_team:
                    continue
                for item in (inj_block.get("injuries") or []):
                    ath = item.get("athlete") or {}
                    nm = str(ath.get("displayName") or ath.get("shortName") or "").strip()
                    st = _map_espn_inj_status(str(item.get("status") or ""))
                    if nm:
                        players_by_team[tm].append({"name": nm, "status": st})

            out[(aw, hm)] = {
                "source": "ESPN",
                "status": {aw: "EXPECTED", hm: "EXPECTED"},
                "players": players_by_team,
            }
        except Exception:
            continue

    return out


def lookup_rw_player_status(
    rw_game: Dict[str, Any], team: str, player_name: str
) -> Tuple[str, str]:
    """Trả về (trạng thái: 'OUT'|'IN'|'QUES'|'UNKNOWN', chi tiết)."""
    src = str(rw_game.get("source") or "ROTOWIRE")
    lineup_state = rw_game.get("status", {}).get(team, "EXPECTED")
    plist = rw_game.get("players", {}).get(team, [])
    matched = [p["status"] for p in plist if same_player(player_name, p["name"])]

    if "OUT" in matched:
        return "OUT", f"OUT ({src})"
    if "DOUBT" in matched:
        return "OUT", f"DOUBT ({src})"
    if "QUES" in matched:
        return "QUES", f"GTD/QUES ({src})"
    if "STARTER" in matched:
        return ("IN", "Confirmed Starter" if lineup_state == "CONFIRMED" else "Expected Starter")
    if "PROB" in matched:
        return "IN", f"PROB ({src})"

    if src == "ROTOWIRE" and lineup_state == "CONFIRMED" and len(plist) >= 5:
        return "IN", "Cleared (Confirmed)"
    return "UNKNOWN", f"Chưa thấy trên {src}"


def load_latest_sim_games(
    supa_url: str, supa_secret: str
) -> Tuple[str, str, int, Dict[Tuple[str, str], Dict[str, Any]]]:
    """Đọc các sim_jobs 30h gần nhất và gộp theo từng trận (ưu tiên trạng thái mới nhất)."""
    base = supa_url.rstrip("/") + "/rest/v1/sim_jobs"
    since_iso = (datetime.now(timezone.utc) - timedelta(hours=30)).isoformat()
    r = requests.get(
        base,
        headers=_supa_headers(supa_secret),
        params={
            "select": "id,slate_date,status,push_branch,n_sims,input_payload,created_at",
            "created_at": f"gte.{since_iso}",
            "order": "created_at.desc",
            "limit": "15",
        },
        timeout=20,
    )
    r.raise_for_status()
    rows = r.json() or []

    latest_slate = ""
    latest_branch = "rank_base"
    latest_nsims = 10000
    merged: Dict[Tuple[str, str], Dict[str, Any]] = {}

    for job in rows:
        if str(job.get("status") or "").lower() == "failed":
            continue
        payload = job.get("input_payload")
        if not isinstance(payload, dict) or not isinstance(payload.get("games"), list):
            continue
        if not latest_slate:
            latest_slate = str(payload.get("slate_date") or job.get("slate_date") or "")
            latest_branch = str(job.get("push_branch") or "rank_base")
            latest_nsims = int(job.get("n_sims") or 10000)

        for g in payload["games"]:
            if not isinstance(g, dict) or g.get("selected") is False:
                continue
            aw = norm_team(str(g.get("away") or ""))
            hm = norm_team(str(g.get("home") or ""))
            if aw and hm and (aw, hm) not in merged:
                merged[(aw, hm)] = g

    return latest_slate, latest_branch, latest_nsims, merged


def load_upcoming_nba_kickoffs(
    supa_url: str, supa_secret: str
) -> Dict[Tuple[str, str], Tuple[str, datetime]]:
    base = supa_url.rstrip("/") + "/rest/v1/matches"
    now = datetime.now(timezone.utc)
    r = requests.get(
        base,
        headers=_supa_headers(supa_secret),
        params={
            "select": "match_key,home_team,away_team,kickoff_at",
            "sport": "eq.NBA",
            "kickoff_at": f"gte.{(now - timedelta(minutes=5)).isoformat()}",
            "order": "kickoff_at.asc",
            "limit": "30",
        },
        timeout=20,
    )
    r.raise_for_status()
    out: Dict[Tuple[str, str], Tuple[str, datetime]] = {}
    for m in r.json() or []:
        ko = parse_iso_utc(m.get("kickoff_at"))
        if not ko or ko > now + timedelta(hours=16):
            continue
        aw = norm_team(str(m.get("away_team") or ""))
        hm = norm_team(str(m.get("home_team") or ""))
        if aw and hm and (aw, hm) not in out:
            out[(aw, hm)] = (str(m.get("match_key") or ""), ko)
    return out


def trigger_resim_job(
    supa_url: str,
    supa_secret: str,
    slate_date: str,
    push_branch: str,
    n_sims: int,
    changed_games: List[Dict[str, Any]],
) -> Tuple[bool, str]:
    """Tạo job mới trong `sim_jobs` và kích hoạt GitHub Actions chạy lại Sim cho riêng các trận bị đổi."""
    gh_token = _env("SIM_GH_TOKEN") or _env("GH_DISPATCH_TOKEN")
    gh_repo = _env("SIM_GH_REPO") or _env("GITHUB_REPOSITORY")
    gh_wf = _env("SIM_GH_WORKFLOW", "batch_sim.yml")
    gh_ref = _env("SIM_GH_REF", "main")

    if not gh_token or not gh_repo:
        return False, "chưa cài SIM_GH_TOKEN (chế độ chỉ báo Telegram)"

    payload = {
        "slate_date": slate_date or datetime.now(timezone.utc).strftime("%Y-%m-%d"),
        "games": changed_games,
    }
    insert_url = supa_url.rstrip("/") + "/rest/v1/sim_jobs"
    headers = {**_supa_headers(supa_secret), "Prefer": "return=representation"}
    r_ins = requests.post(
        insert_url,
        headers=headers,
        json={
            "slate_date": payload["slate_date"],
            "status": "queued",
            "push_branch": push_branch,
            "n_sims": n_sims,
            "input_payload": payload,
        },
        timeout=20,
    )
    if r_ins.status_code not in (200, 201):
        return False, f"Lỗi tạo sim_jobs ({r_ins.status_code}): {r_ins.text[:160]}"

    rows = r_ins.json() if r_ins.text else []
    job_id = str(rows[0]["id"]) if isinstance(rows, list) and rows and rows[0].get("id") else ""
    if not job_id:
        return False, "Không lấy được job_id sau khi tạo sim_jobs"

    disp_url = f"https://api.github.com/repos/{gh_repo}/actions/workflows/{gh_wf}/dispatches"
    r_gh = requests.post(
        disp_url,
        headers={
            "Authorization": f"Bearer {gh_token}",
            "Accept": "application/vnd.github+json",
            "X-GitHub-Api-Version": "2022-11-28",
        },
        json={"ref": gh_ref, "inputs": {"job_id": job_id}},
        timeout=20,
    )
    if r_gh.status_code not in (200, 201, 204):
        return False, f"Lỗi kích hoạt workflow ({r_gh.status_code}): {r_gh.text[:160]}"

    return True, f"job_id={job_id} ({len(changed_games)} trận)"


def send_admin_telegram(bot_token: str, chat_id: str, text_html: str, thread_id: Optional[int] = None) -> None:
    if not bot_token or not chat_id:
        print("[WARN] Thiếu TELEGRAM_BOT_TOKEN hoặc TELEGRAM_ARCHIVE_CHAT_ID.")
        return
    data: Dict[str, Any] = {
        "chat_id": str(chat_id),
        "text": text_html[:4000],
        "parse_mode": "HTML",
        "disable_web_page_preview": "true",
    }
    if thread_id:
        data["message_thread_id"] = str(thread_id)
    r = requests.post(f"https://api.telegram.org/bot{bot_token}/sendMessage", data=data, timeout=20)
    if r.status_code != 200:
        print(f"[WARN] Gửi Telegram báo Admin lỗi ({r.status_code}): {r.text[:160]}", file=sys.stderr)


def main() -> int:
    parser = argparse.ArgumentParser(description="Auto-check RotoWire QUES at T-30m & trigger re-sim.")
    parser.add_argument("--window-min", type=int, default=18, help="Số phút tối thiểu trước trận (mặc định: 18)")
    parser.add_argument("--window-max", type=int, default=50, help="Số phút tối đa trước trận (mặc định: 50)")
    parser.add_argument("--check-all", action="store_true", help="Bỏ qua khung giờ, kiểm tra tất cả trận trong sim_jobs")
    parser.add_argument("--dry-run", action="store_true", help="Chỉ in kết quả kiểm tra, không chạy lại Sim hay gửi TG")
    args = parser.parse_args()

    supa_url = _env("SUPABASE_URL") or _env("NEXT_PUBLIC_SUPABASE_URL")
    supa_secret = _env("SUPABASE_SECRET_KEY") or _env("SUPABASE_SERVICE_ROLE_KEY")
    tg_token = _env("TELEGRAM_BOT_TOKEN")
    tg_admin_chat = _env("TELEGRAM_ARCHIVE_CHAT_ID") or _env("TELEGRAM_ADMIN_CHAT_ID")
    tg_thread_raw = _env("TELEGRAM_ARCHIVE_THREAD_NBA")
    tg_thread = int(tg_thread_raw) if tg_thread_raw.isdigit() else None

    if not supa_url or not supa_secret:
        print("[ERROR] Missing SUPABASE_URL or SUPABASE_SECRET_KEY", file=sys.stderr)
        return 1

    now = datetime.now(timezone.utc)
    slate_date, push_branch, n_sims, sim_games = load_latest_sim_games(supa_url, supa_secret)
    if not sim_games:
        print("[INFO] Không có sim_jobs NBA nào trong 30h gần đây.")
        return 0

    kickoffs = load_upcoming_nba_kickoffs(supa_url, supa_secret)
    target_pairs: List[Tuple[Tuple[str, str], Optional[int]]] = []
    for pair in sim_games:
        ko_info = kickoffs.get(pair)
        if args.check_all:
            mins = int(round((ko_info[1] - now).total_seconds() / 60.0)) if ko_info else None
            target_pairs.append((pair, mins))
        elif ko_info:
            mins = int(round((ko_info[1] - now).total_seconds() / 60.0))
            if args.window_min <= mins <= args.window_max:
                target_pairs.append((pair, mins))

    if not target_pairs:
        print(f"[INFO] Không có trận nào trong khung T-{args.window_max}..T-{args.window_min} phút.")
        return 0

    print(f"[INFO] Đang quét RotoWire cho {len(target_pairs)} trận...")
    rw_games = fetch_rotowire_lineups()
    print(f"[INFO] Đọc được {len(rw_games)} trận từ RotoWire.")

    missing_pairs = [pair for pair, _ in target_pairs if pair not in rw_games]
    if missing_pairs:
        print(f"[INFO] Dự phòng ESPN cho {len(missing_pairs)} trận chưa có trên RotoWire...")
        espn_games = fetch_espn_nba_injuries(missing_pairs)
        print(f"[INFO] Đọc được {len(espn_games)} trận từ ESPN.")
        for k, v in espn_games.items():
            rw_games.setdefault(k, v)

    changed_games: List[Dict[str, Any]] = []
    flip_lines: List[str] = []
    surprise_lines: List[str] = []

    for (aw, hm), mins in target_pairs:
        g = sim_games[(aw, hm)]
        rw = rw_games.get((aw, hm))
        if not rw:
            print(f"  - {aw}@{hm}: chưa thấy trên RotoWire hay ESPN.")
            continue

        src = rw.get("source", "ROTOWIRE")
        q_list = g.get("ques") or []
        q_state = dict(g.get("ques_state") or {})
        game_flips: List[str] = []

        if not q_list:
            print(f"  - {aw}@{hm} (T-{mins}p | {src}): không có ca QUES trong sim_jobs.")

        for q in q_list:
            tm = norm_team(str(q.get("team") or ""))
            pl = str(q.get("player") or "").strip()
            if not tm or not pl:
                continue
            q_key = f"{tm}:{pl}"
            cur_st = str(q_state.get(q_key) or q.get("status") or "IN").upper()
            rw_st, detail = lookup_rw_player_status(rw, tm, pl)
            print(f"  - {aw}@{hm} (T-{mins}p | {src}) | QUES {pl} ({tm}): hiện tại={cur_st} -> {rw_st} ({detail})")

            if rw_st in ("OUT", "IN") and rw_st != cur_st:
                q_state[q_key] = rw_st
                game_flips.append(f"{pl} ({tm}): <b>{cur_st} → {rw_st}</b> ({detail})")

        # Cảnh báo OUT bất ngờ ngoài danh sách QUES (cầu thủ >= 20 phút)
        out_known = [str(x) for x in (g.get("out") or [])]
        ques_known = [str(q.get("player") or "") for q in q_list]
        for tm_key, mp in (g.get("minutes") or {}).items():
            tm = norm_team(tm_key)
            if not isinstance(mp, dict):
                continue
            for pl, m_val in mp.items():
                if float(m_val or 0) < 20.0:
                    continue
                if any(same_player(pl, k) for k in out_known + ques_known):
                    continue
                rw_st, detail = lookup_rw_player_status(rw, tm, pl)
                if rw_st == "OUT":
                    surprise_lines.append(
                        f"• <b>{aw}@{hm}</b> (T-{mins}p): <b>{pl} ({tm})</b> bất ngờ {detail} (dự kiến {float(m_val):g}p)"
                    )

        if game_flips:
            updated_g = dict(g)
            updated_g["selected"] = True
            updated_g["ques_state"] = q_state
            changed_games.append(updated_g)
            m_txt = f"T-{mins}p" if mins is not None else "Sắp đá"
            flip_lines.append(f"• <b>{aw}@{hm}</b> ({m_txt}): " + "; ".join(game_flips))

    if not changed_games and not surprise_lines:
        print("[INFO] Không có ca QUES nào đổi trạng thái hay OUT bất ngờ.")
        return 0

    status_note = "DRY-RUN (chưa chạy lại Sim)"
    if changed_games and not args.dry_run:
        ok, info = trigger_resim_job(supa_url, supa_secret, slate_date, push_branch, n_sims, changed_games)
        status_note = f"✅ Đã tự gạt & chạy lại Sim ({info})" if ok else f"⚠️ Chế độ nhắc tay ({info}) — vào /admin/sim gạt công tắc"
        print(f"[ACTION] {status_note}")

    msg_lines = ["⚡ <b>[AUTO T-30 · CẬP NHẬT ĐỘI HÌNH NBA]</b>"]
    if flip_lines:
        msg_lines.append("🔄 <b>Ca QUES đổi trạng thái:</b>")
        msg_lines.extend(flip_lines)
        msg_lines.append(f"👉 {status_note}")
    if surprise_lines:
        msg_lines.append("")
        msg_lines.append("🚨 <b>Cảnh báo OUT bất ngờ ngoài danh sách QUES:</b>")
        msg_lines.extend(surprise_lines)
        msg_lines.append("👉 <i>Vào /admin/sim điều chỉnh phút cho trận này nếu cần.</i>")

    final_msg = "\n".join(msg_lines)
    if args.dry_run:
        print("\n--- DRY-RUN TELEGRAM MESSAGE ---")
        print(final_msg)
    else:
        send_admin_telegram(tg_token, tg_admin_chat, final_msg, thread_id=tg_thread)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
