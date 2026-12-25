#!/usr/bin/env python3
"""
Sir Handicap — Bản Tin Đêm NBA (22:15 VN · Cách 2: Album 2 ảnh Tâm điểm + Rút gọn)
- Chạy sau khi chốt Mô hình đội hình dự kiến (21:30 VN) + kéo Splits (22:00 VN).
- Tự động điều chỉnh bố cục theo số trận NBA sáng hôm sau (giờ VN):
    * <= 5 trận: 1 ảnh chi tiết duy nhất (chia 2 nhóm Sớm ≤ 08:00 VN & Muộn > 08:00 VN).
    * >= 6 trận: Album đúng 2 ảnh (sendMediaGroup, chỉ rung chuông 1 lần):
        - Trang 1/2: Top 4 trận tâm điểm (thẻ chi tiết đầy đủ: Kèo 22h, Tỉ số kỳ vọng,
          Lợi thế Chấp/O-U, Splits 22h, Lệnh lớn ẩn tên sàn nếu có).
        - Trang 2/2: Toàn bộ các trận còn lại (dạng 1 hàng rút gọn/trận, giữ đủ thông tin).
- Chống gửi trùng qua bảng `tg_dispatches` (match_key = NIGHT_PREVIEW_NBA_YYYYMMDD, lang = vi_night_preview).
- Hỗ trợ: --dry-run, --archive-only, --target-date YYYY-MM-DD, --force.
"""
from __future__ import annotations

import argparse
import io
import json
import os
import sys
import time
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple

import requests
from PIL import Image, ImageDraw, ImageFont

NBA_TEAMS_FULL: Dict[str, str] = {
    "ATL": "Atlanta Hawks", "BOS": "Boston Celtics", "BKN": "Brooklyn Nets", "CHA": "Charlotte Hornets",
    "CHI": "Chicago Bulls", "CLE": "Cleveland Cavaliers", "DAL": "Dallas Mavericks", "DEN": "Denver Nuggets",
    "DET": "Detroit Pistons", "GSW": "Golden State Warriors", "HOU": "Houston Rockets", "IND": "Indiana Pacers",
    "LAC": "LA Clippers", "LAL": "Los Angeles Lakers", "MEM": "Memphis Grizzlies", "MIA": "Miami Heat",
    "MIL": "Milwaukee Bucks", "MIN": "Minnesota Timberwolves", "NOP": "New Orleans Pelicans", "NYK": "New York Knicks",
    "OKC": "Oklahoma City Thunder", "ORL": "Orlando Magic", "PHI": "Philadelphia 76ers", "PHX": "Phoenix Suns",
    "POR": "Portland Trail Blazers", "SAC": "Sacramento Kings", "SAS": "San Antonio Spurs", "TOR": "Toronto Raptors",
    "UTA": "Utah Jazz", "WAS": "Washington Wizards",
}

NBA_TEAMS_SHORT: Dict[str, str] = {
    "ATL": "Hawks", "BOS": "Celtics", "BKN": "Nets", "CHA": "Hornets", "CHI": "Bulls", "CLE": "Cavaliers",
    "DAL": "Mavericks", "DEN": "Nuggets", "DET": "Pistons", "GSW": "Warriors", "HOU": "Rockets", "IND": "Pacers",
    "LAC": "Clippers", "LAL": "Lakers", "MEM": "Grizzlies", "MIA": "Heat", "MIL": "Bucks", "MIN": "Timberwolves",
    "NOP": "Pelicans", "NYK": "Knicks", "OKC": "Thunder", "ORL": "Magic", "PHI": "76ers", "PHX": "Suns",
    "POR": "Blazers", "SAC": "Kings", "SAS": "Spurs", "TOR": "Raptors", "UTA": "Jazz", "WAS": "Wizards",
}

_RESOLVED_FONTS: Optional[Tuple[str, str, bool]] = None


def _discover_fonts() -> Tuple[str, str, bool]:
    global _RESOLVED_FONTS
    if _RESOLVED_FONTS is not None:
        return _RESOLVED_FONTS
    candidates = [
        ("/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf", "/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf", False),
        ("/usr/share/fonts/truetype/lato/Lato-Regular.ttf", "/usr/share/fonts/truetype/lato/Lato-Bold.ttf", False),
        ("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", False),
    ]
    for reg, bld, faux in candidates:
        if os.path.exists(reg) and os.path.exists(bld):
            _RESOLVED_FONTS = (reg, bld, faux)
            return _RESOLVED_FONTS
    raise RuntimeError("No Vietnamese-capable TrueType fonts found.")


def format_team_full(_sport: str, raw: str) -> str:
    code = str(raw or "").strip().upper()
    return NBA_TEAMS_FULL.get(code, str(raw or "").strip())


def format_team_short(_sport: str, raw: str) -> str:
    code = str(raw or "").strip().upper()
    if code in NBA_TEAMS_SHORT:
        return NBA_TEAMS_SHORT[code]
    s = str(raw or "").strip()
    return s.split()[-1] if s else ""


def parse_iso_dt(iso: Optional[str]) -> Optional[datetime]:
    if not iso:
        return None
    try:
        return datetime.fromisoformat(str(iso).replace("Z", "+00:00"))
    except ValueError:
        return None


def fmt_money_unsigned(val: float) -> str:
    a = abs(float(val or 0))
    if a >= 1_000_000:
        return f"${a / 1_000_000:.2f}".rstrip("0").rstrip(".") + "M"
    if a >= 10_000:
        return f"${round(a / 1000)}K"
    if a >= 1000:
        return f"${a / 1000:.1f}K"
    return f"${round(a)}"


def text_width(draw: ImageDraw.ImageDraw, txt: str, size: int, bold: bool = False) -> float:
    bb = draw.textbbox((0, 0), txt, font=_get_font(size, bold=bold))
    return float(bb[2] - bb[0])


def fit_text(
    draw: ImageDraw.ImageDraw,
    txt: str,
    max_w: float,
    max_sz: int,
    min_sz: int,
    bold: bool = False,
) -> Tuple[str, int]:
    for sz in range(max_sz, min_sz - 1, -1):
        if text_width(draw, txt, sz, bold) <= max_w:
            return txt, sz
    s = txt
    while len(s) > 4 and text_width(draw, s + "…", min_sz, bold) > max_w:
        s = s[:-1]
    return s + "…", min_sz

VN_TZ = timezone(timedelta(hours=7))
DOMAIN_TEXT = "sirhandi-web.vercel.app"
DB_LANG_VIP = "vi_night_preview"
DB_LANG_ARCHIVE = "vi_night_preview_arch"

VN_WEEKDAYS = ["Thứ Hai", "Thứ Ba", "Thứ Tư", "Thứ Năm", "Thứ Sáu", "Thứ Bảy", "Chủ Nhật"]


def env_str(name: str, default: str = "") -> str:
    return (os.getenv(name) or default).strip()


def env_bool(name: str, default: bool) -> bool:
    raw = env_str(name, "").lower()
    if raw in ("1", "true", "yes", "on"):
        return True
    if raw in ("0", "false", "no", "off"):
        return False
    return default


def _supa_headers(secret_key: str) -> Dict[str, str]:
    return {
        "apikey": secret_key,
        "Authorization": f"Bearer {secret_key}",
        "Content-Type": "application/json",
    }


def _get_font(size: int, bold: bool = False) -> ImageFont.FreeTypeFont:
    reg, bld, _ = _discover_fonts()
    path = bld if bold else reg
    return ImageFont.truetype(path, size)


def _draw_text(
    draw: ImageDraw.ImageDraw,
    xy: Tuple[float, float],
    text: str,
    size: int,
    fill: Tuple[int, int, int],
    bold: bool = False,
    anchor: Optional[str] = None,
) -> None:
    kwargs: Dict[str, Any] = {"font": _get_font(size, bold=bold), "fill": fill}
    if anchor:
        kwargs["anchor"] = anchor
    draw.text(xy, text, **kwargs)


def _draw_pill(
    draw: ImageDraw.ImageDraw,
    x: float,
    y: float,
    txt: str,
    size: int,
    bg: Tuple[int, int, int, int],
    bd: Tuple[int, int, int, int],
    fg: Tuple[int, int, int],
    pad_x: int = 10,
    h: int = 26,
    bold: bool = True,
) -> int:
    w = int(text_width(draw, txt, size, bold)) + pad_x * 2
    draw.rounded_rectangle([x, y, x + w, y + h], radius=7, fill=bg, outline=bd, width=1)
    _draw_text(draw, (x + w / 2, y + h / 2), txt, size, fg, bold=bold, anchor="mm")
    return w


def _num(val: Any) -> Optional[float]:
    if val is None or val == "":
        return None
    if isinstance(val, (int, float)):
        return float(val)
    s = str(val).replace("%", "").replace("$", "").replace(",", "").strip()
    if not s or s in ("-", "—", "–"):
        return None
    try:
        return float(s)
    except ValueError:
        return None


def _fmt_spread_line(home_short: str, away_short: str, spd_home: Optional[float]) -> str:
    if spd_home is None:
        return "Đang cập nhật"
    if abs(spd_home) < 0.05:
        return "PK (0)"
    if spd_home < 0:
        return f"{home_short} -{abs(spd_home):g}"
    return f"{away_short} -{abs(spd_home):g}"


def _parse_splits_pair(bets_raw: Any, money_raw: Any) -> Tuple[Optional[int], Optional[int]]:
    b = _num(bets_raw)
    m = _num(money_raw)
    return (int(round(b)) if b is not None else None, int(round(m)) if m is not None else None)


def build_night_game_entry(
    match: Dict[str, Any],
    model_card: Optional[Dict[str, Any]],
) -> Optional[Dict[str, Any]]:
    ko_dt = parse_iso_dt(match.get("kickoff_at"))
    if not ko_dt:
        return None
    ko_vn = ko_dt.astimezone(VN_TZ)

    home_raw = str(match.get("home_team") or "").strip()
    away_raw = str(match.get("away_team") or "").strip()
    if not home_raw or not away_raw:
        return None

    home_full = format_team_full("NBA", home_raw)
    away_full = format_team_full("NBA", away_raw)
    home_short = format_team_short("NBA", home_raw)
    away_short = format_team_short("NBA", away_raw)

    t = match.get("teaser_data") or {}
    v = match.get("vip_data") or {}
    cd = (model_card or {}).get("card_data") if isinstance(model_card, dict) else None
    if not isinstance(cd, dict):
        cd = None

    spd_now = _num(t.get("spd_now"))
    spd_open = _num(t.get("spd_open"))
    tot_now = _num(t.get("tot_now"))
    tot_open = _num(t.get("tot_open"))
    agreement = str(t.get("agreement") or "").strip()
    splits_flag = str(t.get("splits_flag") or "").strip()
    lineup_status = str(t.get("lineup_status") or "").strip()

    # Splits 22:00
    spd_b, spd_m = _parse_splits_pair(v.get("spd_bets_home"), v.get("spd_money_home"))
    tot_b, tot_m = _parse_splits_pair(v.get("tot_bets_over"), v.get("tot_money_over"))

    spd_diff = (spd_m - spd_b) if (spd_b is not None and spd_m is not None) else 0
    tot_diff = (tot_m - tot_b) if (tot_b is not None and tot_m is not None) else 0

    spd_shark_side = "HOME" if spd_diff >= 10 else ("AWAY" if spd_diff <= -10 else "")
    tot_shark_side = "OVER" if tot_diff >= 10 else ("UNDER" if tot_diff <= -10 else "")

    if spd_b is not None and spd_m is not None:
        if spd_shark_side == "HOME":
            splits_spd_txt = f"Chấp ({home_short}): {spd_b}% vé / {spd_m}% tiền · Cá mập +{abs(spd_diff)}% {home_short}"
            splits_spd_compact = f"Splits +{abs(spd_diff)}% {home_short}"
        elif spd_shark_side == "AWAY":
            splits_spd_txt = f"Chấp ({home_short}): {spd_b}% vé / {spd_m}% tiền · Cá mập +{abs(spd_diff)}% {away_short}"
            splits_spd_compact = f"Splits +{abs(spd_diff)}% {away_short}"
        else:
            splits_spd_txt = f"Chấp ({home_short}): {spd_b}% vé / {spd_m}% tiền · Cân bằng"
            splits_spd_compact = ""
    else:
        splits_spd_txt = "Chấp: Chưa có dữ liệu Splits"
        splits_spd_compact = ""

    if tot_b is not None and tot_m is not None:
        if tot_shark_side == "OVER":
            splits_ou_txt = f"Tài/Xỉu (Over): {tot_b}% vé / {tot_m}% tiền · Cá mập +{abs(tot_diff)}% Over"
            splits_ou_compact = f"Splits +{abs(tot_diff)}% Over"
        elif tot_shark_side == "UNDER":
            splits_ou_txt = f"Tài/Xỉu (Over): {tot_b}% vé / {tot_m}% tiền · Cá mập +{abs(tot_diff)}% Under"
            splits_ou_compact = f"Splits +{abs(tot_diff)}% Under"
        else:
            splits_ou_txt = f"Tài/Xỉu (Over): {tot_b}% vé / {tot_m}% tiền · Cân bằng"
            splits_ou_compact = ""
    else:
        splits_ou_txt = "Tài/Xỉu: Chưa có dữ liệu Splits"
        splits_ou_compact = ""

    splits_compact = splits_spd_compact or splits_ou_compact or "Cân bằng"

    # Model card (21:30) or fallback to vip_data model_spread/model_total
    proj_score_txt = ""
    spd_edge_txt = "Chờ chạy mô hình"
    spd_edge_compact = "Chờ mô hình"
    ou_edge_txt = "Chờ chạy mô hình"
    ou_edge_compact = "Chờ mô hình"
    spd_edge_pts = 0.0
    ou_edge_pts = 0.0
    model_spd_side = ""
    model_ou_side = ""
    b2b_note = ""
    flag_tag = ""

    if cd:
        ph = _num(cd.get("proj_home"))
        pa = _num(cd.get("proj_away"))
        mh = _num(cd.get("margin_home"))
        mt = _num(cd.get("model_total"))
        if ph is not None and pa is not None and mh is not None:
            if abs(mh) < 0.05:
                m_str = "Cân bằng điểm số"
            elif mh > 0:
                m_str = f"{home_short} nhỉnh hơn {mh:.1f} điểm"
            else:
                m_str = f"{away_short} nhỉnh hơn {abs(mh):.1f} điểm"
            proj_score_txt = f"TỈ SỐ KỲ VỌNG: {home_short} {ph:.1f} – {pa:.1f} {away_short} ({m_str})"

        s_team = str(cd.get("spread_lean_team") or "").strip()
        s_side = str(cd.get("spread_lean_side") or "").upper()
        s_edge = _num(cd.get("spread_edge_pts"))
        s_prob = _num(cd.get("spread_cover_prob"))
        if s_team and s_edge is not None:
            s_short = home_short if s_side == "HOME" else (away_short if s_side == "AWAY" else format_team_short("NBA", s_team))
            spd_edge_pts = abs(s_edge)
            if spd_edge_pts >= 1.5:
                model_spd_side = s_side
                prob_s = f" · {s_prob:.0f}%" if s_prob is not None else ""
                spd_edge_txt = f"{s_short} có lợi thế (+{spd_edge_pts:.1f}đ{prob_s})"
                spd_edge_compact = f"{s_short} (+{spd_edge_pts:.1f}đ{prob_s})"
            else:
                spd_edge_txt = f"Cân bằng (+{spd_edge_pts:.1f}đ)"
                spd_edge_compact = f"Cân bằng (+{spd_edge_pts:.1f}đ)"

        t_side = str(cd.get("total_lean_side") or "").upper()
        t_edge = _num(cd.get("total_edge_pts"))
        t_prob = _num(cd.get("total_prob"))
        if t_side in ("OVER", "UNDER") and t_edge is not None:
            side_disp = "Over" if t_side == "OVER" else "Under"
            ou_edge_pts = abs(t_edge)
            if ou_edge_pts >= 2.0:
                model_ou_side = t_side
                prob_s = f" · {t_prob:.0f}%" if t_prob is not None else ""
                ou_edge_txt = f"{side_disp} có lợi thế (+{ou_edge_pts:.1f}đ{prob_s})"
                ou_edge_compact = f"{side_disp} (+{ou_edge_pts:.1f}đ{prob_s})"
            else:
                ou_edge_txt = f"Tổng dự kiến {mt:.1f} (Cân bằng)" if mt is not None else "Tổng cân bằng"
                ou_edge_compact = "Tổng cân bằng"

        b2b_list = cd.get("b2b_teams") or []
        if isinstance(b2b_list, list) and b2b_list:
            b2b_names = ", ".join(format_team_short("NBA", str(x)) for x in b2b_list)
            b2b_note = f"{b2b_names}: Thi đấu 2 ngày liên tiếp"
            flag_tag = "B2B"
    else:
        m_spd = _num(v.get("model_spread"))
        m_tot = _num(v.get("model_total"))
        if m_spd is not None:
            m_str = (
                f"{home_short} nhỉnh hơn {abs(m_spd):.1f} điểm"
                if m_spd < 0
                else (f"{away_short} nhỉnh hơn {abs(m_spd):.1f} điểm" if m_spd > 0 else "Hai đội cân bằng")
            )
            proj_score_txt = f"MÔ HÌNH DỰ KIẾN: {m_str}"
            if spd_now is not None:
                diff = spd_now - m_spd
                spd_edge_pts = abs(diff)
                if spd_edge_pts >= 1.5:
                    model_spd_side = "HOME" if diff > 0 else "AWAY"
                    s_short = home_short if diff > 0 else away_short
                    spd_edge_txt = f"{s_short} có lợi thế (+{spd_edge_pts:.1f}đ)"
                    spd_edge_compact = f"{s_short} (+{spd_edge_pts:.1f}đ)"
                else:
                    spd_edge_txt = f"Cân bằng (+{spd_edge_pts:.1f}đ)"
                    spd_edge_compact = f"Cân bằng (+{spd_edge_pts:.1f}đ)"
        if m_tot is not None and tot_now is not None:
            tdiff = m_tot - tot_now
            ou_edge_pts = abs(tdiff)
            if ou_edge_pts >= 2.0:
                model_ou_side = "OVER" if tdiff > 0 else "UNDER"
                side_disp = "Over" if tdiff > 0 else "Under"
                ou_edge_txt = f"{side_disp} có lợi thế (+{ou_edge_pts:.1f}đ)"
                ou_edge_compact = f"{side_disp} (+{ou_edge_pts:.1f}đ)"
            else:
                ou_edge_txt = f"Tổng dự kiến {m_tot:.1f} (Cân bằng)"
                ou_edge_compact = "Tổng cân bằng"

    if not b2b_note and "ques" in lineup_status.lower():
        b2b_note = "Có trụ cột QUES (chờ chốt đội hình sáng mai)"
        flag_tag = "QUES"
    elif not flag_tag and "ques" in lineup_status.lower():
        flag_tag = "QUES"

    # Brand-hidden Large Order peak (from NBA_Polymarket -> WEB_SYNC_HUB v3.0)
    w_team_raw = str(t.get("whale_team") or "").strip()
    w_usd = _num(t.get("whale_usd")) or 0.0
    w_odds = _num(t.get("whale_odds"))
    whale_txt = ""
    if w_team_raw and w_usd >= 5000:
        wt_low = w_team_raw.lower()
        if wt_low in home_full.lower() or wt_low == home_raw.lower() or home_short.lower() in wt_low:
            w_disp = home_short
        elif wt_low in away_full.lower() or wt_low == away_raw.lower() or away_short.lower() in wt_low:
            w_disp = away_short
        else:
            w_disp = format_team_short("NBA", w_team_raw)
        odds_s = f" @{w_odds:.2f}" if (w_odds and 1.01 <= w_odds <= 50.0) else ""
        whale_txt = f"{w_disp} thắng · {fmt_money_unsigned(w_usd)}{odds_s}"

    # Agreement check (Model + Splits 22:00)
    spd_agree = bool(model_spd_side and spd_shark_side and model_spd_side == spd_shark_side)
    ou_agree = bool(model_ou_side and tot_shark_side and model_ou_side == tot_shark_side)
    is_early = ko_vn.hour < 8 or (ko_vn.hour == 8 and ko_vn.minute <= 15)

    # Priority score for Top 4 Featured selection on big slates (Cách 2)
    priority = 0.0
    if whale_txt:
        priority += 50.0
    if spd_agree:
        priority += 30.0
    if ou_agree:
        priority += 25.0
    if "Đồng thuận" in agreement:
        priority += 15.0
    priority += min(15.0, spd_edge_pts * 2.5) + min(12.0, ou_edge_pts * 1.8)
    if is_early:
        priority += 8.0

    # Status pill
    if whale_txt:
        status_pill = ("ĐIỂM NÓNG · LỆNH LỚN", (120, 53, 15, 235), (245, 158, 11, 240), (254, 243, 199))
    elif spd_agree and ou_agree:
        status_pill = ("ĐỒNG THUẬN KÉP", (20, 83, 45, 230), (74, 222, 128, 230), (187, 247, 208))
    elif spd_agree:
        status_pill = ("ĐỒNG THUẬN KÈO CHẤP", (20, 83, 45, 220), (74, 222, 128, 220), (187, 247, 208))
    elif ou_agree:
        status_pill = ("ĐỒNG THUẬN TÀI / XỈU", (14, 55, 95, 225), (56, 189, 248, 225), (186, 230, 253))
    elif spd_edge_pts >= 3.0 or ou_edge_pts >= 4.0:
        status_pill = ("LỢI THẾ MÔ HÌNH RÕ", (20, 60, 55, 220), (52, 211, 153, 200), (167, 243, 208))
    else:
        status_pill = ("THEO DÕI · CHỜ SÁNG MAI", (30, 41, 59, 230), (100, 116, 139, 200), (203, 213, 225))

    mkt_spd_str = _fmt_spread_line(home_short, away_short, spd_now)
    if spd_open is not None and spd_now is not None and abs(spd_now - spd_open) >= 0.5:
        mkt_spd_str += f" (mở {spd_open:+g})" if spd_open != 0 else " (mở PK)"
    mkt_ou_str = f"{tot_now:g}" if tot_now is not None else "—"
    if tot_open is not None and tot_now is not None and abs(tot_now - tot_open) >= 0.5:
        mkt_ou_str += f" (mở {tot_open:g})"

    mkt_compact_spd = _fmt_spread_line(home_raw, away_raw, spd_now)
    mkt_compact = f"{mkt_compact_spd} · {tot_now:g}" if tot_now is not None else mkt_compact_spd

    return {
        "match_key": match.get("match_key"),
        "ko_vn": ko_vn,
        "time_str": ko_vn.strftime("%H:%M"),
        "is_early": is_early,
        "home_full": home_full,
        "away_full": away_full,
        "home_short": home_short,
        "away_short": away_short,
        "mkt_spd": mkt_spd_str,
        "mkt_ou": mkt_ou_str,
        "mkt_compact": mkt_compact,
        "proj_score": proj_score_txt or "Đang chờ cập nhật tỉ số kỳ vọng",
        "spd_edge": spd_edge_txt,
        "spd_edge_compact": spd_edge_compact,
        "spd_hl": spd_edge_pts >= 2.0,
        "ou_edge": ou_edge_txt,
        "ou_edge_compact": ou_edge_compact,
        "ou_hl": ou_edge_pts >= 2.5,
        "splits_spd": splits_spd_txt,
        "splits_ou": splits_ou_txt,
        "splits_compact": splits_compact,
        "has_splits_hl": bool(spd_shark_side or tot_shark_side),
        "whale": whale_txt,
        "b2b_note": b2b_note,
        "flag_tag": flag_tag,
        "status_pill": status_pill,
        "spd_agree": spd_agree,
        "ou_agree": ou_agree,
        "priority": priority,
    }


def _render_detailed_page(
    games: List[Dict[str, Any]],
    date_label: str,
    total_slate_count: int,
    page_badge: str,
    subtitle: str,
    split_early_late: bool,
) -> bytes:
    W = 1080
    PAD = 40
    CW = W - PAD * 2

    if split_early_late:
        early = [g for g in games if g["is_early"]]
        late = [g for g in games if not g["is_early"]]
        groups = []
        if early:
            groups.append(("NHÓM TRẬN SỚM (≤ 08:00 VN) · ƯU TIÊN ĐỌC TRƯỚC KHI NGỦ", (251, 191, 36), early))
        if late:
            groups.append(("NHÓM TRẬN MUỘN (SAU 08:00 VN) · THAM KHẢO SỚM", (148, 163, 184), late))
    else:
        groups = [("TOP TRẬN TÂM ĐIỂM ĐÊM NAY (ƯU TIÊN LỆNH LỚN · ĐỒNG THUẬN · LỢI THẾ CAO)", (251, 191, 36), games)]

    # Dynamic height
    cur_y = 32 + 104 + 14 + 64 + 20
    for _, _, glist in groups:
        cur_y += 32
        for g in glist:
            cur_y += (224 if g["whale"] else 184) + 14
        cur_y += 8
    footer_h = 84
    H = cur_y + footer_h + 24

    img = Image.new("RGBA", (W, H), (8, 12, 21, 255))
    glow = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glow)
    for gy in range(180):
        gd.line([(0, gy), (W, gy)], fill=(212, 175, 55, int(22 * (1 - gy / 180))))
    img = Image.alpha_composite(img, glow)
    d = ImageDraw.Draw(img)

    # Header
    y = 32
    d.rounded_rectangle([PAD, y + 6, PAD + 66, y + 72], radius=14, fill=(24, 21, 14, 255), outline=(212, 175, 55, 220), width=2)
    _draw_text(d, (PAD + 33, y + 39), "SH", 26, (238, 210, 120), bold=True, anchor="mm")
    _draw_text(d, (PAD + 82, y + 8), "SIR HANDICAP", 24, (238, 210, 120), bold=True)
    _draw_text(d, (PAD + 82, y + 40), subtitle, 15, (203, 213, 225), bold=True)
    now_vn_str = datetime.now(VN_TZ).strftime("%H:%M")
    early_cnt = sum(1 for g in games if g["is_early"])
    sub_meta = f"{date_label} · Cập nhật {now_vn_str} giờ VN · Tổng {total_slate_count} trận"
    _draw_text(d, (PAD + 82, y + 64), sub_meta, 13, (148, 163, 184), bold=False)

    bw = int(text_width(d, page_badge, 15, True)) + 34
    bx = W - PAD - bw
    d.rounded_rectangle([bx, y + 14, W - PAD, y + 56], radius=12, fill=(32, 27, 16, 255), outline=(212, 175, 55, 220), width=2)
    _draw_text(d, (bx + bw / 2, y + 35), page_badge, 15, (238, 210, 120), bold=True, anchor="mm")

    y += 104 + 14

    # Highlights strip
    hl_items = []
    for g in games:
        if g["whale"]:
            hl_items.append(f"{g['home_short']} vs {g['away_short']} (Lệnh lớn)")
        elif g["spd_agree"] or g["ou_agree"]:
            hl_items.append(f"{g['home_short']} vs {g['away_short']} (Đồng thuận)")
    hl_text = (
        "Tâm điểm: " + "  ·  ".join(hl_items[:3])
        if hl_items
        else f"Loạt {total_slate_count} trận NBA ({early_cnt} trận sớm ≤ 08:00 VN) — dữ liệu Mô hình 21:30 & Splits 22:00"
    )
    d.rounded_rectangle([PAD, y, W - PAD, y + 64], radius=14, fill=(14, 22, 38, 255), outline=(51, 65, 85, 255), width=1)
    _draw_text(d, (PAD + 18, y + 11), "ĐIỂM NỔI BẬT ĐÊM NAY (MÔ HÌNH 21:30 + SPLITS 22:00)", 12, (238, 210, 120), bold=True)
    ht, hsz = fit_text(d, hl_text, CW - 36, 14, 11, bold=True)
    _draw_text(d, (PAD + 18, y + 33), ht, hsz, (226, 232, 240), bold=True)

    y += 64 + 20

    # Match cards
    for lbl, accent, glist in groups:
        d.rounded_rectangle([PAD, y + 6, PAD + 6, y + 18], radius=2, fill=accent)
        _draw_text(d, (PAD + 16, y + 2), lbl, 13, accent, bold=True)
        y += 32

        for g in glist:
            has_w = bool(g["whale"])
            ch = 224 if has_w else 184
            bd_col = (245, 158, 11, 200) if has_w else ((52, 211, 153, 150) if (g["spd_agree"] or g["ou_agree"]) else (51, 65, 85, 230))
            d.rounded_rectangle([PAD, y, W - PAD, y + ch], radius=16, fill=(13, 20, 34, 255), outline=bd_col, width=2)

            rx = PAD + 18
            ry = y + 14
            t_w = _draw_pill(d, rx, ry, f"{g['time_str']} VN", 13, (30, 41, 59, 255), (71, 85, 105, 255), (248, 250, 252), pad_x=10, h=28)

            sp_txt, sp_bg, sp_bd, sp_fg = g["status_pill"]
            sp_w = int(text_width(d, sp_txt, 12, True)) + 24
            _draw_pill(d, W - PAD - 18 - sp_w, ry + 1, sp_txt, 12, sp_bg, sp_bd, sp_fg, pad_x=12, h=26)

            max_title_w = CW - 36 - t_w - 12 - sp_w - 16
            mt_t, mt_sz = fit_text(d, f"{g['home_full']} vs {g['away_full']}", max_title_w, 20, 14, bold=True)
            _draw_text(d, (rx + t_w + 12, ry + 1), mt_t, mt_sz, (248, 250, 252), bold=True)

            sub_y = y + 48
            mkt_str = f"Kèo 22:00:  {g['mkt_spd']}  ·  Tài/Xỉu {g['mkt_ou']}"
            _draw_text(d, (rx, sub_y), mkt_str, 13, (203, 213, 225), bold=True)
            if g["b2b_note"]:
                mw = int(text_width(d, mkt_str, 13, True))
                bn_t, bn_sz = fit_text(d, f"·  {g['b2b_note']}", CW - 36 - mw - 16, 13, 10, bold=False)
                _draw_text(d, (rx + mw + 16, sub_y), bn_t, bn_sz, (251, 146, 60), bold=False)

            d.line([(PAD + 18, y + 74), (W - PAD - 18, y + 74)], fill=(30, 41, 59, 255), width=1)

            col_y = y + 84
            col_gap = 14
            col_w = (CW - 36 - col_gap) // 2
            c1x = PAD + 18
            c2x = c1x + col_w + col_gap
            box_h = 86

            # Left box: Model
            d.rounded_rectangle([c1x, col_y, c1x + col_w, col_y + box_h], radius=10, fill=(10, 17, 29, 255), outline=(30, 58, 95, 170), width=1)
            ps_t, ps_sz = fit_text(d, g["proj_score"], col_w - 24, 11, 9, bold=True)
            _draw_text(d, (c1x + 12, col_y + 8), ps_t, ps_sz, (148, 163, 184), bold=True)
            se_t, se_sz = fit_text(d, f"Kèo chấp:  {g['spd_edge']}", col_w - 24, 14, 11, bold=True)
            _draw_text(d, (c1x + 12, col_y + 31), se_t, se_sz, (74, 222, 128) if g["spd_hl"] else (203, 213, 225), bold=True)
            oe_t, oe_sz = fit_text(d, f"Tài / Xỉu:  {g['ou_edge']}", col_w - 24, 14, 11, bold=True)
            _draw_text(d, (c1x + 12, col_y + 56), oe_t, oe_sz, (96, 165, 250) if g["ou_hl"] else (148, 163, 184), bold=True)

            # Right box: Splits 22:00
            d.rounded_rectangle([c2x, col_y, c2x + col_w, col_y + box_h], radius=10, fill=(10, 17, 29, 255), outline=(51, 65, 85, 170), width=1)
            _draw_text(d, (c2x + 12, col_y + 8), "THỊ TRƯỜNG & SPLITS LÚC 22:00", 11, (148, 163, 184), bold=True)
            ss_t, ss_sz = fit_text(d, g["splits_spd"], col_w - 24, 13, 10, bold=True)
            _draw_text(d, (c2x + 12, col_y + 31), ss_t, ss_sz, (224, 242, 254) if "Cá mập" in g["splits_spd"] else (148, 163, 184), bold=True)
            so_t, so_sz = fit_text(d, g["splits_ou"], col_w - 24, 13, 10, bold=True)
            _draw_text(d, (c2x + 12, col_y + 56), so_t, so_sz, (224, 242, 254) if "Cá mập" in g["splits_ou"] else (148, 163, 184), bold=True)

            if has_w:
                wy = col_y + box_h + 10
                d.rounded_rectangle([c1x, wy, W - PAD - 18, wy + 32], radius=8, fill=(58, 30, 12, 230), outline=(245, 158, 11, 220), width=1)
                pw = _draw_pill(d, c1x + 8, wy + 4, "LỆNH LỚN", 11, (245, 158, 11, 255), (251, 191, 36, 255), (15, 23, 42), pad_x=9, h=24)
                wt, wsz = fit_text(d, g["whale"], CW - 36 - pw - 26, 13, 11, bold=True)
                _draw_text(d, (c1x + 8 + pw + 10, wy + 6), wt, wsz, (254, 243, 199), bold=True)

            y += ch + 14
        y += 8

    # Footer
    d.rounded_rectangle([PAD, y, W - PAD, y + footer_h], radius=12, fill=(15, 23, 42, 200), outline=(30, 41, 59, 255), width=1)
    _draw_text(d, (W / 2, y + 22), "Dựa trên đội hình dự kiến 21:30 & Splits 22:00 (chưa gồm Ma trận Chị cái do tiền thật vào sát giờ).", 13, (148, 163, 184), bold=False, anchor="mm")
    _draw_text(d, (W / 2, y + 44), "Bản chốt đội hình chính thức & Kịch bản lời/lỗ Chị cái tự động cập nhật ở mốc T-120 và T-20 sáng mai.", 13, (203, 213, 225), bold=True, anchor="mm")
    _draw_text(d, (W / 2, y + 68), f"SIR HANDICAP  ·  {DOMAIN_TEXT}  ·  Bản tin độc quyền VIP", 13, (238, 210, 120), bold=True, anchor="mm")

    buf = io.BytesIO()
    img.convert("RGB").save(buf, format="PNG", optimize=True)
    return buf.getvalue()


def _render_compact_page2(
    games: List[Dict[str, Any]],
    date_label: str,
    total_slate_count: int,
    featured_count: int,
) -> bytes:
    W = 1080
    PAD = 36
    header_h = 94
    col_hdr_h = 34
    row_h = 74
    row_gap = 8
    footer_h = 68

    H = 28 + header_h + 16 + col_hdr_h + 8 + len(games) * (row_h + row_gap) + 12 + footer_h + 24

    img = Image.new("RGBA", (W, H), (8, 12, 21, 255))
    glow = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glow)
    for gy in range(160):
        gd.line([(0, gy), (W, gy)], fill=(212, 175, 55, int(20 * (1 - gy / 160))))
    img = Image.alpha_composite(img, glow)
    d = ImageDraw.Draw(img)

    # Header
    y = 28
    d.rounded_rectangle([PAD, y + 6, PAD + 60, y + 66], radius=12, fill=(24, 21, 14, 255), outline=(212, 175, 55, 220), width=2)
    _draw_text(d, (PAD + 30, y + 36), "SH", 24, (238, 210, 120), bold=True, anchor="mm")
    _draw_text(d, (PAD + 74, y + 6), "SIR HANDICAP · BẢN TIN ĐÊM NBA", 21, (238, 210, 120), bold=True)
    _draw_text(d, (PAD + 74, y + 36), f"TOÀN BỘ {len(games)} TRẬN CÒN LẠI (XEM NHANH TRƯỚC KHI NGỦ)", 14, (203, 213, 225), bold=True)
    now_vn_str = datetime.now(VN_TZ).strftime("%H:%M")
    _draw_text(d, (PAD + 74, y + 58), f"{date_label} · Ngày {total_slate_count} trận · Top {featured_count} tâm điểm ở Ảnh 1/2 · Cập nhật {now_vn_str} VN", 12, (148, 163, 184), bold=False)

    badge_txt = "TRANG 2/2 · TỔNG HỢP"
    bw = int(text_width(d, badge_txt, 14, True)) + 30
    bx = W - PAD - bw
    d.rounded_rectangle([bx, y + 12, W - PAD, y + 52], radius=11, fill=(30, 41, 59, 255), outline=(148, 163, 184, 180), width=2)
    _draw_text(d, (bx + bw / 2, y + 32), badge_txt, 14, (226, 232, 240), bold=True, anchor="mm")

    y += header_h + 16

    # Column header
    c_time = PAD + 14
    c_match = PAD + 94
    c_model = PAD + 414
    c_splits = PAD + 774

    d.rounded_rectangle([PAD, y, W - PAD, y + col_hdr_h], radius=9, fill=(18, 26, 44, 255), outline=(51, 65, 85, 220), width=1)
    _draw_text(d, (c_time, y + 9), "GIỜ VN", 11, (148, 163, 184), bold=True)
    _draw_text(d, (c_match, y + 9), "TRẬN ĐẤU & KÈO 22:00", 11, (148, 163, 184), bold=True)
    _draw_text(d, (c_model, y + 9), "LỢI THẾ MÔ HÌNH (CHẤP / TÀI XỈU)", 11, (148, 163, 184), bold=True)
    _draw_text(d, (c_splits, y + 9), "SPLITS 22:00", 11, (148, 163, 184), bold=True)
    y += col_hdr_h + 8

    for idx, g in enumerate(games):
        bg = (14, 21, 36, 255) if idx % 2 == 0 else (11, 17, 30, 255)
        bd = (56, 189, 248, 130) if g["has_splits_hl"] else (30, 41, 59, 255)
        d.rounded_rectangle([PAD, y, W - PAD, y + row_h], radius=11, fill=bg, outline=bd, width=1)

        t_bg = (45, 34, 14, 240) if g["is_early"] else (24, 34, 52, 240)
        t_bd = (212, 175, 55, 190) if g["is_early"] else (71, 85, 105, 180)
        t_fg = (254, 243, 199) if g["is_early"] else (203, 213, 225)
        _draw_pill(d, c_time - 2, y + 14, g["time_str"], 13, t_bg, t_bd, t_fg, pad_x=10, h=28)
        _draw_text(d, (c_time + 28, y + 49), "Sớm" if g["is_early"] else "Muộn", 10, (217, 194, 130) if g["is_early"] else (100, 116, 139), bold=True, anchor="mm")

        matchup = f"{g['home_short']} vs {g['away_short']}"
        m_t, m_sz = fit_text(d, matchup, 250, 16, 12, bold=True)
        _draw_text(d, (c_match, y + 12), m_t, m_sz, (248, 250, 252), bold=True)
        mk_t, mk_sz = fit_text(d, f"Kèo 22h: {g['mkt_compact']}", 305, 13, 10, bold=False)
        _draw_text(d, (c_match, y + 40), mk_t, mk_sz, (148, 163, 184), bold=False)

        if g["flag_tag"]:
            mw = int(text_width(d, m_t, m_sz, True))
            is_b2b = g["flag_tag"] == "B2B"
            _draw_pill(
                d,
                c_match + mw + 10,
                y + 13,
                g["flag_tag"],
                10,
                (124, 45, 18, 220) if is_b2b else (51, 65, 85, 220),
                (251, 146, 60, 200) if is_b2b else (148, 163, 184, 180),
                (254, 215, 170) if is_b2b else (226, 232, 240),
                pad_x=7,
                h=20,
            )

        sc_t, sc_sz = fit_text(d, f"Chấp: {g['spd_edge_compact']}", 345, 14, 11, bold=True)
        _draw_text(d, (c_model, y + 13), sc_t, sc_sz, (74, 222, 128) if g["spd_hl"] else (148, 163, 184), bold=True)
        oc_t, oc_sz = fit_text(d, f"O/U:  {g['ou_edge_compact']}", 345, 14, 11, bold=True)
        _draw_text(d, (c_model, y + 40), oc_t, oc_sz, (96, 165, 250) if g["ou_hl"] else (148, 163, 184), bold=True)

        sp_t, sp_sz = fit_text(d, g["splits_compact"], W - PAD - 16 - c_splits, 14, 11, bold=g["has_splits_hl"])
        _draw_text(d, (c_splits, y + 25), sp_t, sp_sz, (125, 211, 252) if g["has_splits_hl"] else (100, 116, 139), bold=g["has_splits_hl"])

        y += row_h + row_gap

    y += 10
    d.rounded_rectangle([PAD, y, W - PAD, y + footer_h], radius=12, fill=(15, 23, 42, 200), outline=(30, 41, 59, 255), width=1)
    _draw_text(d, (W / 2, y + 22), "Bản chốt đội hình chính thức & Ma trận Chị cái tự động cập nhật ở mốc T-120 và T-20 sáng mai.", 13, (148, 163, 184), bold=False, anchor="mm")
    _draw_text(d, (W / 2, y + 47), f"SIR HANDICAP  ·  {DOMAIN_TEXT}  ·  Bản tin độc quyền VIP", 13, (238, 210, 120), bold=True, anchor="mm")

    buf = io.BytesIO()
    img.convert("RGB").save(buf, format="PNG", optimize=True)
    return buf.getvalue()


def render_night_preview_album(entries: List[Dict[str, Any]], date_label: str) -> Tuple[List[Tuple[str, bytes]], List[Dict[str, Any]]]:
    """Cách 2: <= 5 games -> 1 detailed PNG; >= 6 games -> 2 PNGs (Top 4 Featured + Compact Page 2)."""
    total = len(entries)
    entries_by_time = sorted(entries, key=lambda x: x["ko_vn"])

    if total <= 5:
        png = _render_detailed_page(
            entries_by_time,
            date_label=date_label,
            total_slate_count=total,
            page_badge="NBA · BẢN ĐÊM 22:15",
            subtitle="BẢN TIN ĐÊM NBA · ĐỌC TRƯỚC GIỜ NGỦ",
            split_early_late=True,
        )
        return [("night_preview_page1.png", png)], entries_by_time

    # >= 6 games -> pick Top 4 featured by priority, keep chronological order inside each page
    ranked = sorted(entries, key=lambda x: (-x["priority"], x["ko_vn"]))
    featured_keys = {g["match_key"] for g in ranked[:4]}
    featured = [g for g in entries_by_time if g["match_key"] in featured_keys]
    remaining = [g for g in entries_by_time if g["match_key"] not in featured_keys]

    png1 = _render_detailed_page(
        featured,
        date_label=date_label,
        total_slate_count=total,
        page_badge="TRANG 1/2 · TÂM ĐIỂM",
        subtitle="BẢN TIN ĐÊM NBA · TOP 4 TRẬN TÂM ĐIỂM",
        split_early_late=False,
    )
    png2 = _render_compact_page2(
        remaining,
        date_label=date_label,
        total_slate_count=total,
        featured_count=len(featured),
    )
    return [("night_preview_page1_featured.png", png1), ("night_preview_page2_compact.png", png2)], featured


def build_night_caption_vi(
    date_label: str,
    total_count: int,
    featured: List[Dict[str, Any]],
    is_album: bool,
    entries: Optional[List[Dict[str, Any]]] = None,
) -> str:
    lines = [
        f"🌙 <b>[BẢN TIN ĐÊM NBA · 22:15 VN]</b> {date_label} ({total_count} trận)",
        "Tổng hợp từ Mô hình đội hình dự kiến + Thị trường & Splits.",
    ]
    if is_album:
        lines.append("📎 <i>Album 2 ảnh: Trang 1/2 Top 4 tâm điểm · Trang 2/2 Tổng hợp các trận còn lại.</i>")
    lines.append(f"🔒 Sir Handicap · {DOMAIN_TEXT}")

    v281_lines: List[str] = []
    try:
        from v281_filter import format_v281_night_summary_lines
        v281_lines = format_v281_night_summary_lines(entries if entries is not None else featured)
    except Exception:
        v281_lines = []

    if v281_lines:
        lines.extend(v281_lines)
        txt = "\n".join(lines)
        if len(txt) > 1015:
            try:
                from v281_filter import format_v281_night_summary_lines
                base_lines = lines[: -len(v281_lines)]
                for cap_n in (5, 4, 3):
                    cand = "\n".join(
                        base_lines + format_v281_night_summary_lines(entries if entries is not None else featured, max_pick_games=cap_n)
                    )
                    if len(cand) <= 1015:
                        return cand
            except Exception:
                pass
        return txt[:1015]

    lines.append("")
    lines.append("⏳ Bản chốt đội hình chính thức & Kịch bản lời/lỗ Chị cái tự động gửi ở mốc <b>T-120</b> và <b>T-20</b>.")
    return "\n".join(lines)[:1015]


def send_telegram_album(
    bot_token: str,
    chat_id: str,
    images: List[Tuple[str, bytes]],
    caption_html: str,
    protect_content: bool = True,
    disable_notification: bool = False,
    thread_id: Optional[int] = None,
) -> Optional[int]:
    if len(images) == 1:
        fname, png = images[0]
        data: Dict[str, Any] = {
            "chat_id": str(chat_id),
            "caption": caption_html,
            "parse_mode": "HTML",
            "protect_content": "true" if protect_content else "false",
            "disable_notification": "true" if disable_notification else "false",
        }
        if thread_id:
            data["message_thread_id"] = str(thread_id)
        r = requests.post(
            f"https://api.telegram.org/bot{bot_token}/sendPhoto",
            data=data,
            files={"photo": (fname, png, "image/png")},
            timeout=40,
        )
        r.raise_for_status()
        res = r.json() or {}
        if not res.get("ok"):
            raise RuntimeError(f"Telegram sendPhoto error: {res}")
        return (res.get("result") or {}).get("message_id")

    media = []
    files: Dict[str, Tuple[str, bytes, str]] = {}
    for i, (fname, png) in enumerate(images):
        att = f"photo{i}"
        item: Dict[str, Any] = {"type": "photo", "media": f"attach://{att}"}
        if i == 0:
            item["caption"] = caption_html
            item["parse_mode"] = "HTML"
        media.append(item)
        files[att] = (fname, png, "image/png")

    data = {
        "chat_id": str(chat_id),
        "media": json.dumps(media, ensure_ascii=False),
        "protect_content": "true" if protect_content else "false",
        "disable_notification": "true" if disable_notification else "false",
    }
    if thread_id:
        data["message_thread_id"] = str(thread_id)
    r = requests.post(
        f"https://api.telegram.org/bot{bot_token}/sendMediaGroup",
        data=data,
        files=files,
        timeout=50,
    )
    r.raise_for_status()
    res = r.json() or {}
    if not res.get("ok"):
        raise RuntimeError(f"Telegram sendMediaGroup error: {res}")
    msgs = res.get("result") or []
    return msgs[0].get("message_id") if isinstance(msgs, list) and msgs else None


def main() -> int:
    parser = argparse.ArgumentParser(description="Sir Handicap NBA Night Preview (22:15 VN · Cách 2).")
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--archive-only", action="store_true")
    parser.add_argument("--target-date", default="", help="YYYY-MM-DD (VN date of games; default = tomorrow VN if >=18h else today VN)")
    parser.add_argument("--force", action="store_true")
    parser.add_argument("--out-dir", default="out_night_preview")
    args = parser.parse_args()

    supa_url = env_str("SUPABASE_URL") or env_str("NEXT_PUBLIC_SUPABASE_URL")
    supa_secret = env_str("SUPABASE_SECRET_KEY") or env_str("SUPABASE_SERVICE_ROLE_KEY")
    tg_token = env_str("TELEGRAM_BOT_TOKEN")
    tg_chat_id = env_str("TELEGRAM_CHAT_ID")
    tg_archive_chat_id = env_str("TELEGRAM_ARCHIVE_CHAT_ID")
    protect = env_bool("TG_PROTECT_CONTENT", True)
    vip_tid_raw = env_str("TELEGRAM_VIP_THREAD_ID")
    arch_tid_raw = env_str("TELEGRAM_ARCHIVE_THREAD_ID")
    vip_thread_id = int(vip_tid_raw) if vip_tid_raw.isdigit() else None
    arch_thread_id = int(arch_tid_raw) if arch_tid_raw.isdigit() else None

    dry_run = args.dry_run or env_bool("DRY_RUN", False)
    archive_only = args.archive_only or env_bool("ARCHIVE_ONLY", False)
    force = args.force or env_bool("FORCE_RESEND", False)

    if not supa_url or not supa_secret:
        print("[ERROR] Missing SUPABASE_URL or SUPABASE_SECRET_KEY", file=sys.stderr)
        return 1

    now_vn = datetime.now(VN_TZ)
    if args.target_date.strip():
        target_date_str = args.target_date.strip()
        target_dt = datetime.strptime(target_date_str, "%Y-%m-%d").replace(tzinfo=VN_TZ)
    else:
        target_dt = (now_vn + timedelta(days=1)) if now_vn.hour >= 18 else now_vn
        target_date_str = target_dt.strftime("%Y-%m-%d")

    date_label = f"{VN_WEEKDAYS[target_dt.weekday()]} {target_dt.strftime('%d/%m')}"
    dispatch_key = f"NIGHT_PREVIEW_NBA_{target_date_str.replace('-', '')}"
    db_lang = DB_LANG_ARCHIVE if archive_only else DB_LANG_VIP

    base = supa_url.rstrip("/") + "/rest/v1"
    headers = _supa_headers(supa_secret)

    # 1) Idempotency check
    if not dry_run and not force:
        chk = requests.get(
            f"{base}/tg_dispatches",
            headers=headers,
            params={"select": "match_key", "match_key": f"eq.{dispatch_key}", "lang": f"eq.{db_lang}", "limit": "1"},
            timeout=15,
        )
        if chk.status_code == 200 and chk.json():
            print(f"[SKIP] Already dispatched {dispatch_key} ({db_lang}). Use --force to resend.")
            return 0

    # 2) Fetch NBA matches for target VN date (00:00..23:59 VN)
    day_start_utc = target_dt.replace(hour=0, minute=0, second=0, microsecond=0).astimezone(timezone.utc)
    day_end_utc = day_start_utc + timedelta(hours=24)
    r_m = requests.get(
        f"{base}/matches",
        headers=headers,
        params={
            "select": "match_key,sport,league,home_team,away_team,kickoff_at,status,teaser_data,vip_data",
            "sport": "eq.NBA",
            "kickoff_at": f"gte.{day_start_utc.isoformat()}",
            "order": "kickoff_at.asc",
            "limit": "40",
        },
        timeout=20,
    )
    r_m.raise_for_status()
    raw_matches = [
        m for m in (r_m.json() or [])
        if parse_iso_dt(m.get("kickoff_at")) and parse_iso_dt(m.get("kickoff_at")) < day_end_utc
    ]

    if not raw_matches:
        print(f"[INFO] No NBA matches found for {target_date_str} VN. Skipping Night Preview.")
        return 0

    # 3) Fetch recent model_cards (last 36h) & book_maps for v2.8.1 preliminary evaluation
    since_iso = (datetime.now(timezone.utc) - timedelta(hours=36)).isoformat()
    r_mc = requests.get(
        f"{base}/model_cards",
        headers=headers,
        params={"select": "*", "sport": "eq.NBA", "updated_at": f"gte.{since_iso}", "order": "updated_at.desc", "limit": "50"},
        timeout=20,
    )
    mc_rows: List[Dict[str, Any]] = r_mc.json() if (r_mc.status_code == 200 and isinstance(r_mc.json(), list)) else []
    mc_by_key: Dict[str, Dict[str, Any]] = {}
    mc_by_pair: Dict[str, List[Dict[str, Any]]] = {}
    for row in mc_rows:
        mk = str(row.get("match_key") or "").strip()
        if mk and mk not in mc_by_key:
            mc_by_key[mk] = row
        pair = f"{str(row.get('home_team') or '').upper()}_{str(row.get('away_team') or '').upper()}"
        mc_by_pair.setdefault(pair, []).append(row)

    bm_by_key: Dict[str, Dict[str, Any]] = {}
    m_keys = [str(m.get("match_key") or "").strip() for m in raw_matches if m.get("match_key")]
    if m_keys:
        in_list = ",".join(f'"{k}"' for k in m_keys[:60])
        try:
            r_bm = requests.get(
                f"{base}/book_maps",
                headers=headers,
                params={
                    "select": "match_key,sport,total_stake_usd,venues,matrix_2d,summary,updated_at",
                    "match_key": f"in.({in_list})",
                    "limit": str(len(m_keys[:60])),
                },
                timeout=20,
            )
            if r_bm.status_code == 200:
                for row in r_bm.json() or []:
                    bmk = str(row.get("match_key") or "").strip()
                    if bmk:
                        bm_by_key[bmk] = row
        except Exception as err:
            print(f"[WARN] Night preview book_maps fetch failed: {err}", file=sys.stderr)

    try:
        from v281_filter import evaluate_v281_nba
    except Exception:
        evaluate_v281_nba = None  # type: ignore[assignment]

    now_utc_eval = datetime.now(timezone.utc)
    entries: List[Dict[str, Any]] = []
    for m in raw_matches:
        mk = str(m.get("match_key") or "")
        pair = f"{str(m.get('home_team') or '').upper()}_{str(m.get('away_team') or '').upper()}"
        ko_m = parse_iso_dt(m.get("kickoff_at"))

        # Strict date-aligned lookup so rematches within 48h never pull an older model_card
        mc: Optional[Dict[str, Any]] = None
        cand_list = ([mc_by_key[mk]] if mk in mc_by_key else []) + mc_by_pair.get(pair, [])
        for cand in cand_list:
            cd_c = cand.get("card_data") if isinstance(cand.get("card_data"), dict) else {}
            ko_c = parse_iso_dt(cand.get("kickoff_at") or cd_c.get("kickoff_at"))
            if ko_m and ko_c:
                if abs((ko_c - ko_m).total_seconds()) <= 12 * 3600:
                    mc = cand
                    break
            else:
                mc = cand
                break

        ent = build_night_game_entry(m, mc)
        if ent:
            mins_to_ko: Optional[int] = None
            if ko_m is not None:
                diff_m = int(round((ko_m - now_utc_eval).total_seconds() / 60.0))
                if diff_m > 0:
                    mins_to_ko = diff_m
            ent["mins_to_ko"] = mins_to_ko

            cd_eval = (mc or {}).get("card_data") if isinstance(mc, dict) else None
            if evaluate_v281_nba is not None and isinstance(cd_eval, dict):
                try:
                    ent["v281"] = evaluate_v281_nba(m, bm_by_key.get(mk), cd_eval, stage_label="NIGHT")
                except Exception as err:
                    print(f"[WARN] v281 night eval failed for {mk}: {err}", file=sys.stderr)
            entries.append(ent)

    if not entries:
        print(f"[INFO] No valid NBA entries built for {target_date_str} VN.")
        return 0

    images, featured = render_night_preview_album(entries, date_label=date_label)
    caption = build_night_caption_vi(date_label, len(entries), featured, is_album=(len(images) > 1), entries=entries)

    if dry_run:
        os.makedirs(args.out_dir, exist_ok=True)
        for fname, png in images:
            p = os.path.join(args.out_dir, fname)
            with open(p, "wb") as f:
                f.write(png)
            print(f"[DRY-RUN] Saved {p} ({len(png)} bytes)")
        print("--- Caption Preview ---")
        print(caption)
        return 0

    if not tg_token:
        print("[ERROR] Missing TELEGRAM_BOT_TOKEN", file=sys.stderr)
        return 1

    target_chat = tg_archive_chat_id if archive_only else tg_chat_id
    target_tid = arch_thread_id if archive_only else vip_thread_id
    if not target_chat:
        print("[ERROR] Missing target Telegram chat_id", file=sys.stderr)
        return 1

    msg_id = send_telegram_album(
        bot_token=tg_token,
        chat_id=target_chat,
        images=images,
        caption_html=caption,
        protect_content=(False if archive_only else protect),
        disable_notification=archive_only,
        thread_id=target_tid,
    )
    print(f"[SENT] {dispatch_key} ({len(images)} img, {len(entries)} games) -> chat={target_chat} msg_id={msg_id}")

    # Record idempotency
    rec_headers = {**headers, "Prefer": "resolution=merge-duplicates,return=minimal"}
    requests.post(
        f"{base}/tg_dispatches",
        headers=rec_headers,
        json={
            "match_key": dispatch_key,
            "lang": db_lang,
            "sport": "NBA",
            "channel_id": str(target_chat),
            "message_id": msg_id,
            "stake_usd": 0,
            "kickoff_at": day_start_utc.isoformat(),
            "sent_at": datetime.now(timezone.utc).isoformat(),
        },
        timeout=15,
    )

    # Mirror to archive if sent to VIP
    if not archive_only and tg_archive_chat_id and tg_archive_chat_id != tg_chat_id:
        time.sleep(0.5)
        try:
            send_telegram_album(
                bot_token=tg_token,
                chat_id=tg_archive_chat_id,
                images=images,
                caption_html=caption,
                protect_content=False,
                disable_notification=True,
                thread_id=arch_thread_id,
            )
            print(f"[ARCHIVE] Mirrored {dispatch_key} -> archive_chat={tg_archive_chat_id}")
        except Exception as err:
            print(f"[WARN][ARCHIVE] Mirror failed: {err}", file=sys.stderr)

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
