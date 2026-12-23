"""
Pillow PNG renderer for Sir Handicap Telegram VIP Snapshot Cards (Vietnamese).
Visual layout & plain-language rules mirror lib/exportCard.ts (v3.0.7) 1:1.
"""
from __future__ import annotations

import io
import math
import os
import re
from datetime import datetime
from typing import Any, Dict, List, Optional, Tuple
from zoneinfo import ZoneInfo

from PIL import Image, ImageDraw, ImageFont

from rules import (
    format_team_full,
    format_team_short,
    parse_line_num,
    parse_pct_number,
    sanitize_bookmaker_names,
)

DOMAIN_TEXT = "sirhandi-web.vercel.app"
VN_TZ = ZoneInfo("Asia/Ho_Chi_Minh")

# Font discovery (prefers true Bold + Regular Noto Sans / DejaVu / Liberation on Ubuntu)
_FONT_CACHE: Dict[Tuple[int, bool], Tuple[ImageFont.FreeTypeFont, bool]] = {}
_RESOLVED_FONTS: Optional[Tuple[str, str, bool]] = None  # (regular_path, bold_path, needs_faux_bold)


def _font_has_required_glyphs(font_path: str) -> bool:
    """Verify font supports BOTH Vietnamese diacritics AND math symbols (≤, ≥, ·)."""
    try:
        f = ImageFont.truetype(font_path, 20)
        bad_mask = list(f.getmask("￾"))
        for ch in ("≤", "≥", "·", "ế", "ự", "Đ"):
            m = f.getmask(ch)
            if m.size[0] == 0 or list(m) == bad_mask:
                return False
        return True
    except Exception:
        return False


def _discover_fonts() -> Tuple[str, str, bool]:
    global _RESOLVED_FONTS
    if _RESOLVED_FONTS is not None:
        return _RESOLVED_FONTS

    candidates = [
        # Lato (modern geometric sans, true Bold+Regular, full Vietnamese + ≤≥)
        (
            "/usr/share/fonts/truetype/lato/Lato-Regular.ttf",
            "/usr/share/fonts/truetype/lato/Lato-Bold.ttf",
            False,
        ),
        # DejaVu Sans (universal Linux fallback, true Bold+Regular, full Vietnamese + ≤≥)
        (
            "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
            "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
            False,
        ),
        # Google Sans fallback
        (
            "/usr/share/fonts/GoogleSans-Regular.ttf",
            "/usr/share/fonts/GoogleSans-Regular.ttf",
            True,
        ),
    ]
    for reg, bold, faux in candidates:
        if os.path.exists(reg) and os.path.exists(bold):
            if _font_has_required_glyphs(reg) and _font_has_required_glyphs(bold):
                _RESOLVED_FONTS = (reg, bold, faux)
                return _RESOLVED_FONTS

    # Last-resort scan verifying glyph support
    for root in ("/usr/share/fonts", "/System/Library/Fonts"):
        if not os.path.isdir(root):
            continue
        for dirpath, _, filenames in os.walk(root):
            for fn in sorted(filenames):
                if fn.lower().endswith(".ttf") and _font_has_required_glyphs(os.path.join(dirpath, fn)):
                    p = os.path.join(dirpath, fn)
                    _RESOLVED_FONTS = (p, p, True)
                    return _RESOLVED_FONTS

    raise RuntimeError("No TrueType font with Vietnamese + ≤≥ glyphs found. Install fonts-lato and fonts-dejavu-core.")


def get_font(size: int, bold: bool = False) -> Tuple[ImageFont.FreeTypeFont, bool]:
    key = (size, bold)
    if key not in _FONT_CACHE:
        reg, bld, needs_faux = _discover_fonts()
        path = bld if bold else reg
        _FONT_CACHE[key] = (ImageFont.truetype(path, size), bold and needs_faux)
    return _FONT_CACHE[key]


def text_width(draw: ImageDraw.ImageDraw, txt: str, size: int, bold: bool = False) -> float:
    f, _ = get_font(size, bold)
    return float(draw.textlength(txt, font=f))


def draw_text(
    draw: ImageDraw.ImageDraw,
    xy: Tuple[float, float],
    txt: str,
    size: int,
    fill: Tuple[int, int, int],
    bold: bool = False,
    anchor: str = "la",
) -> None:
    f, faux = get_font(size, bold)
    if faux:
        draw.text(xy, txt, font=f, fill=fill, anchor=anchor, stroke_width=1, stroke_fill=fill)
    else:
        draw.text(xy, txt, font=f, fill=fill, anchor=anchor)


def fit_text(
    draw: ImageDraw.ImageDraw,
    txt: str,
    max_width: float,
    start_size: int,
    min_size: int,
    bold: bool = True,
) -> Tuple[str, int]:
    sz = start_size
    while sz > min_size:
        if text_width(draw, txt, sz, bold) <= max_width:
            return txt, sz
        sz -= 1
    trimmed = txt
    while len(trimmed) > 4 and text_width(draw, trimmed + "…", min_size, bold) > max_width:
        trimmed = trimmed[:-1]
    return (txt if trimmed == txt else trimmed.rstrip() + "…"), min_size


def wrap_two_lines(
    draw: ImageDraw.ImageDraw, txt: str, max_width: float, size: int, bold: bool = False
) -> List[str]:
    if text_width(draw, txt, size, bold) <= max_width:
        return [txt]
    if " · " in txt:
        a, b = txt.split(" · ", 1)
        if text_width(draw, a, size, bold) <= max_width and text_width(draw, b, size, bold) <= max_width:
            return [a, b]
    words = txt.split(" ")
    if len(words) <= 1:
        t, _ = fit_text(draw, txt, max_width, size, max(12, size - 3), bold)
        return [t]
    line1 = ""
    idx = 0
    while idx < len(words):
        cand = f"{line1} {words[idx]}" if line1 else words[idx]
        if text_width(draw, cand, size, bold) <= max_width:
            line1 = cand
            idx += 1
        else:
            break
    if not line1:
        line1 = words[0]
        idx = 1
    rest = " ".join(words[idx:])
    line2, _ = fit_text(draw, rest, max_width, size, size, bold)
    return [line1, line2]


# ==================== MONEY & LINE FORMATTING ====================
def round_display_money(val: float) -> int:
    av = abs(val)
    sign = -1 if val < 0 else 1
    if av < 0.5:
        return 0
    if av < 1000:
        return sign * int(round(av))
    if av < 1_000_000:
        k = int(round(av / 1000.0))
        if k >= 1000:
            return sign * 1_000_000
        return sign * k * 1000
    return sign * int(round((av / 1_000_000.0) * 10.0)) * 100_000


def fmt_money_unsigned(val: float) -> str:
    r = abs(round_display_money(val))
    if r == 0:
        return "$0"
    if r < 1000:
        return f"${r}"
    if r < 1_000_000:
        return f"${r // 1000}K"
    m = f"{r / 1_000_000.0:.1f}"
    if m.endswith(".0"):
        m = m[:-2]
    return f"${m}M"


def fmt_money_signed(val: float) -> str:
    r = round_display_money(val)
    if r == 0:
        return "$0"
    return ("+" if r > 0 else "-") + fmt_money_unsigned(r)


def fmt_house_pl_phrase(val: float) -> str:
    r = round_display_money(val)
    if r > 0:
        return f"Nhà cái lời {fmt_money_signed(r)}"
    if r < 0:
        return f"Nhà cái lỗ {fmt_money_unsigned(r)}"
    return "Nhà cái hòa $0"


def is_half_line(line: float) -> bool:
    return abs((abs(line) % 1.0) - 0.5) < 0.01


def fmt_signed_line(line: float) -> str:
    if abs(line) < 1e-9:
        return "0"
    s = f"{line:g}"
    return f"+{s}" if line > 0 else s


def fmt_plain_margin_vi(team_short: str, line: float, compact: bool = False) -> str:
    if is_half_line(line):
        if line < 0:
            n = math.ceil(abs(line))
            return f"{team_short} thắng {n}+" if compact else f"{team_short} thắng từ {n} điểm"
        n = math.floor(abs(line))
        return f"{team_short} không thua quá {n}" if compact else f"{team_short} không thua quá {n} điểm"
    if abs(line) < 1e-9:
        return f"{team_short} thắng"
    return f"{team_short} {fmt_signed_line(line)}"


def fmt_plain_total_bound(side: str, line: float) -> str:
    if is_half_line(line):
        return f"≤{math.floor(line)}" if side == "LOW" else f"≥{math.ceil(line)}"
    s = f"{line:g}"
    return f"≤{s}" if side == "LOW" else f"≥{s}"


def norm_col_range(raw: Any) -> str:
    s = str(raw or "").strip()
    s = re.sub(r"[–—]", "-", s)
    s = re.sub(r"≤\s+", "≤", s)
    s = re.sub(r"≥\s+", "≥", s)
    return re.sub(r"\s*-\s*", "-", s)


def norm_margin_range(raw: Any) -> str:
    s = str(raw or "").strip()
    s = re.sub(r"[–—]", "-", s)
    s = re.sub(r"\s*-\s*", "-", s)
    m = re.match(r"^(\d+)-(\d+)$", s)
    if m and m.group(1) == m.group(2):
        return m.group(1)
    return s


def parse_iso_dt(iso: Optional[str]) -> Optional[datetime]:
    if not iso:
        return None
    try:
        return datetime.fromisoformat(str(iso).replace("Z", "+00:00"))
    except ValueError:
        return None



def fmt_money_flow_pace_vi(
    sport: str, kickoff_iso: Optional[str], updated_iso: Optional[str]
) -> str:
    """Ước lượng lượng tiền vào trận cộng dồn theo mốc T-x (chỉ áp dụng cho NBA & NFL trước giờ bóng lăn)."""
    if str(sport or "").upper() not in ("NBA", "NFL"):
        return ""
    ko = parse_iso_dt(kickoff_iso)
    if not ko:
        return ""
    ref = parse_iso_dt(updated_iso) or datetime.now(VN_TZ)
    mins_to_ko = (ko - ref).total_seconds() / 60.0
    if mins_to_ko <= 0:
        return ""
    if mins_to_ko > 70:
        return "Tiền vào ~5-25% (giai đoạn sớm)"
    if mins_to_ko > 40:
        return "Tiền vào ~25-45% (chờ chốt đội hình)"
    if mins_to_ko > 25:
        return "Tiền vào ~45-70% (nhịp tiền sau lineups)"
    if mins_to_ko > 15:
        return "Tiền vào ~70-90% (gần chốt)"
    return "Tiền vào ~90-100% (sát giờ đá)"


def fmt_time_line_vi(
    sport_label: str,
    kickoff_iso: Optional[str],
    updated_iso: Optional[str],
    sport_code: str = "",
) -> str:
    segs = [sport_label]
    ko = parse_iso_dt(kickoff_iso)
    upd = parse_iso_dt(updated_iso)
    if ko:
        k_vn = ko.astimezone(VN_TZ)
        segs.append(k_vn.strftime("%d/%m"))
        segs.append(f"{k_vn.strftime('%H:%M')} giờ VN")
    if upd:
        u_vn = upd.astimezone(VN_TZ)
        segs.append(f"Cập nhật {u_vn.strftime('%H:%M')}")
    pace = fmt_money_flow_pace_vi(sport_code, kickoff_iso, updated_iso) if sport_code else ""
    if pace:
        segs.append(pace)
    return " · ".join(segs)


def _resolve_team_short_from_text(sport: str, raw_team: str, home_code: str, away_code: str) -> str:
    clean = raw_team.strip()
    if not clean:
        return ""
    low = clean.lower()
    h_full = format_team_full(sport, home_code)
    h_short = format_team_short(sport, home_code)
    a_full = format_team_full(sport, away_code)
    a_short = format_team_short(sport, away_code)
    if low in (home_code.lower(), h_full.lower(), h_short.lower()) or low in h_full.lower():
        return h_short
    if low in (away_code.lower(), a_full.lower(), a_short.lower()) or low in a_full.lower():
        return a_short
    return format_team_short(sport, clean)


def build_house_needs_line_vi(match: Dict[str, Any], summary: Dict[str, Any], sport: str) -> str:
    raw_needs = sanitize_bookmaker_names(summary.get("vegas_needs") or "")
    out: List[str] = []
    if sport == "SOCCER":
        h_short = format_team_short("SOCCER", match.get("home_team"))
        a_short = format_team_short("SOCCER", match.get("away_team"))
        if raw_needs:
            for p in [x.strip() for x in raw_needs.split("|") if x.strip()]:
                tm = re.search(r"(?:Under|Xỉu|Over|Tài)\s*(\d+(?:\.\d+)?)", p, re.I)
                if tm:
                    is_low = bool(re.match(r"^(?:Under|Xỉu)", tm.group(0), re.I))
                    out.append(f"Tổng {fmt_plain_total_bound('LOW' if is_low else 'HIGH', float(tm.group(1)))}")
                    continue
                cleaned = re.sub(r"^(?:1X2|Result|Kết quả|赛果)\s*:\s*", "", p, flags=re.I)
                cleaned = re.sub(r"\b(?:Chủ|Home)\b", f"{h_short} thắng", cleaned, flags=re.I)
                cleaned = re.sub(r"\b(?:Khách|Away)\b", f"{a_short} thắng", cleaned, flags=re.I)
                cleaned = re.sub(r"\b(?:Hòa|Draw)\b", "Hòa", cleaned, flags=re.I)
                cleaned = re.sub(r"\((?:H|A|X)\)", "", cleaned, flags=re.I)
                cleaned = re.sub(r"\s{2,}", " ", cleaned).strip()
                if cleaned:
                    out.append(cleaned)
        return " · ".join(out)

    if raw_needs:
        sm = re.search(r"(?:Spd|Spread)\s*:\s*([^|]+)", raw_needs, re.I)
        if sm:
            seg = sm.group(1).strip()
            if re.match(r"^(?:Cân bằng|Balanced)$", seg, re.I):
                out.append("Cân bằng")
            elif not re.match(r"^(?:None|Không có)$", seg, re.I):
                m = re.match(r"^(.+?)\s*([+-]?\d+(?:\.\d+)?)\s*$", seg)
                if m:
                    t_short = _resolve_team_short_from_text(
                        sport, m.group(1), str(match.get("home_team") or ""), str(match.get("away_team") or "")
                    )
                    line = float(m.group(2))
                    if t_short:
                        out.append(fmt_plain_margin_vi(t_short, line, compact=True))

        tm = re.search(r"(?:Tot|Total)\s*:\s*([^|]+)", raw_needs, re.I)
        if tm:
            seg = tm.group(1).strip()
            m2 = re.search(r"(Under|Xỉu|Over|Tài)\s*(\d+(?:\.\d+)?)", seg, re.I)
            if m2:
                is_low = bool(re.match(r"^(?:Under|Xỉu)$", m2.group(1), re.I))
                out.append(f"Tổng {fmt_plain_total_bound('LOW' if is_low else 'HIGH', float(m2.group(2)))}")

    return " · ".join(out)


def _build_us_row_spec_vi(row_key: str, raw_range: Any, fav_short: str, dog_short: str) -> Dict[str, Any]:
    rng = norm_margin_range(raw_range)
    if row_key == "DOG_WIN" or re.match(r"^Win$", rng, re.I):
        return {
            "line1": f"{dog_short} thắng",
            "line2": "mọi cách biệt",
            "line2_muted": True,
            "inline_desc": f"{dog_short} thắng mọi cách biệt",
        }
    pm = re.match(r"^(\d+)\+$", rng)
    if pm or row_key == "FAV_BLOWOUT":
        n = pm.group(1) if pm else (re.sub(r"\D", "", rng) or "10")
        return {
            "line1": f"{fav_short} thắng {n}+",
            "line2": None,
            "line2_muted": False,
            "inline_desc": f"{fav_short} thắng từ {n} điểm",
        }
    return {
        "line1": f"{fav_short} thắng {rng}",
        "line2": None,
        "line2_muted": False,
        "inline_desc": f"{fav_short} thắng {rng} điểm",
    }


def _parse_col_bounds(rng: str) -> Optional[Tuple[Optional[int], Optional[int]]]:
    s = norm_col_range(rng)
    m = re.match(r"^≤(\d+)$", s)
    if m:
        return (None, int(m.group(1)))
    m = re.match(r"^≥(\d+)$", s)
    if m:
        return (int(m.group(1)), None)
    m = re.match(r"^(\d+)-(\d+)$", s)
    if m:
        return (int(m.group(1)), int(m.group(2)))
    return None


def _merge_contiguous_ranges(col_ranges: List[str], col_indices: List[int]) -> Optional[str]:
    if not col_indices:
        return None
    if len(col_indices) == 1:
        return norm_col_range(col_ranges[col_indices[0]])
    s = sorted(col_indices)
    for k in range(1, len(s)):
        if s[k] != s[k - 1] + 1:
            return None
    first = _parse_col_bounds(col_ranges[s[0]])
    last = _parse_col_bounds(col_ranges[s[-1]])
    if not first or not last:
        return None
    if first[0] is None and last[1] is not None:
        return f"≤{last[1]}"
    if first[0] is not None and last[1] is None:
        return f"≥{first[0]}"
    if first[0] is not None and last[1] is not None:
        return f"{first[0]}-{last[1]}"
    return ""


def _build_extreme_desc_vi(
    matched: List[Tuple[int, int]], row_specs: List[Dict[str, Any]], col_ranges: List[str]
) -> str:
    if not matched:
        return ""
    r0 = matched[0][0]
    same_row = all(r == r0 for r, _ in matched)
    cset = sorted(set(c for _, c in matched))
    merged = _merge_contiguous_ranges(col_ranges, cset) if (same_row and len(cset) > 1) else None
    chosen_r = r0
    if merged is None:
        chosen_r = matched[0][0]
        merged = norm_col_range(col_ranges[matched[0][1]]) if col_ranges[matched[0][1]] else ""
    rdesc = row_specs[chosen_r]["inline_desc"]
    if not merged:
        return rdesc
    return f"{rdesc} · Tổng {merged}" if rdesc else f"Tổng {merged}"


# ==================== PALETTES ====================
def _box_palette(val: Optional[float]) -> Tuple[Tuple[int, int, int, int], Tuple[int, int, int, int], Tuple[int, int, int], Tuple[int, int, int]]:
    if val is None or round_display_money(val) == 0:
        return ((30, 37, 51, 255), (71, 85, 105, 255), (203, 213, 225), (203, 213, 225))
    if val > 0:
        return ((14, 40, 32, 255), (34, 197, 94, 255), (74, 222, 128), (187, 247, 208))
    return ((46, 19, 27, 255), (239, 68, 68, 255), (248, 113, 113), (254, 202, 202))


def _heat_fill(val: Optional[float], max_abs: float) -> Tuple[int, int, int, int]:
    if val is None:
        return (19, 24, 36, 255)
    r = round_display_money(val)
    if r == 0:
        return (42, 50, 65, 255)
    ratio = min(1.0, abs(r) / max_abs) if max_abs > 0 else 1.0
    if r > 0:
        a = 0.30 + 0.50 * ratio
        return (int(8 * (1 - a) + 22 * a), int(12 * (1 - a) + 163 * a), int(21 * (1 - a) + 74 * a), 255)
    a = 0.36 + 0.48 * ratio
    return (int(8 * (1 - a) + 195 * a), int(12 * (1 - a) + 32 * a), int(21 * (1 - a) + 42 * a), 255)


def _paste_rounded_logo(canvas: Image.Image, logo_path: Optional[str], xy: Tuple[int, int], size: int, radius: int) -> None:
    if not logo_path or not os.path.exists(logo_path):
        return
    try:
        lg = Image.open(logo_path).convert("RGBA").resize((size, size), Image.LANCZOS)
        mask = Image.new("L", (size, size), 0)
        ImageDraw.Draw(mask).rounded_rectangle([0, 0, size, size], radius=radius, fill=255)
        rounded = Image.new("RGBA", (size, size), (0, 0, 0, 0))
        rounded.paste(lg, (0, 0), mask)
        canvas.paste(rounded, xy, rounded)
    except Exception:
        pass


# ==================== MAIN RENDERER ====================
def render_vip_card_vi(
    match: Dict[str, Any],
    book_map: Dict[str, Any],
    flow_direction: Optional[Dict[str, Any]] = None,
    logo_path: Optional[str] = None,
    stage_badge: str = "Trước trận",
    has_model_card: bool = False,
) -> Tuple[bytes, Dict[str, Any]]:
    """
    Renders a Vietnamese VIP Snapshot PNG card.
    Returns (png_bytes, meta_dict) where meta_dict holds safe summary info for Telegram caption.
    """
    sport = str(book_map.get("sport") or match.get("sport") or "").upper()
    is_soccer = sport == "SOCCER"

    raw_m2d = book_map.get("matrix_2d") or {}
    pre_snap = raw_m2d.get("pregame_snapshot") if isinstance(raw_m2d, dict) else None
    active_m2d = pre_snap if isinstance(pre_snap, dict) else raw_m2d

    raw_sum = book_map.get("summary") or {}
    snap_sum = (pre_snap.get("summary") or {}) if isinstance(pre_snap, dict) else {}
    summary = {**raw_sum, **snap_sum}

    total_stake = float(
        (pre_snap.get("total_stake_usd") if isinstance(pre_snap, dict) else None)
        or book_map.get("total_stake_usd")
        or 0
    )
    updated_iso = (
        (pre_snap.get("captured_at") if isinstance(pre_snap, dict) else None)
        or summary.get("synced_at")
        or book_map.get("updated_at")
    )

    home_raw = str(match.get("home_team") or "")
    away_raw = str(match.get("away_team") or "")
    home_full = format_team_full(sport, home_raw)
    away_full = format_team_full(sport, away_raw)
    home_short = format_team_short(sport, home_raw)
    away_short = format_team_short(sport, away_raw)

    grid4 = active_m2d.get("grid_4x4") if not is_soccer else None
    dyn = (active_m2d.get("dynamic") or (active_m2d if active_m2d.get("rows") else None)) if not is_soccer else None

    row_specs: List[Dict[str, Any]] = []
    col_ranges: List[str] = []
    norm_cells: List[List[Dict[str, Any]]] = []
    total_boxes: List[Tuple[str, float]] = []
    bottom_bars: List[Tuple[str, float]] = []

    if not is_soccer and isinstance(grid4, dict) and grid4.get("rows") and grid4.get("cols"):
        fav_code = str(grid4.get("fav_team") or home_raw)
        dog_code = str(grid4.get("dog_team") or (away_raw if fav_code == home_raw else home_raw))
        fav_short = format_team_short(sport, fav_code)
        dog_short = format_team_short(sport, dog_code)

        g4_rows = grid4["rows"]
        g4_cols = grid4["cols"]
        g4_cells = grid4.get("cells") or []

        row_specs = [_build_us_row_spec_vi(str(r.get("key") or ""), r.get("range"), fav_short, dog_short) for r in g4_rows]
        col_ranges = [norm_col_range(c.get("range")) for c in g4_cols]
        for i in range(len(g4_rows)):
            row_out = []
            for j in range(len(g4_cols)):
                cell = g4_cells[i][j] if (i < len(g4_cells) and j < len(g4_cells[i])) else None
                if not cell or not cell.get("valid") or cell.get("ev_pl") is None:
                    row_out.append({"valid": False, "disp": None, "txt": ""})
                else:
                    v = float(cell["ev_pl"])
                    row_out.append({"valid": True, "disp": round_display_money(v), "txt": fmt_money_signed(v)})
            norm_cells.append(row_out)

        margs = grid4.get("marginals") or {}
        t_line = parse_line_num(grid4.get("total_line"))
        if t_line is not None and isinstance(margs.get("under"), dict) and isinstance(margs.get("over"), dict):
            u_ev = margs["under"].get("ev_pl")
            o_ev = margs["over"].get("ev_pl")
            if u_ev is not None and o_ev is not None:
                total_boxes = [
                    (fmt_plain_total_bound("LOW", t_line), float(u_ev)),
                    (fmt_plain_total_bound("HIGH", t_line), float(o_ev)),
                ]

        f_spd = parse_line_num(grid4.get("fav_spread"))
        if f_spd is not None and isinstance(margs.get("fav_cover"), dict) and isinstance(margs.get("dog_cover"), dict):
            f_ev = margs["fav_cover"].get("ev_pl")
            d_ev = margs["dog_cover"].get("ev_pl")
            if f_ev is not None and d_ev is not None:
                bottom_bars = [
                    (fmt_plain_margin_vi(fav_short, f_spd, compact=False), float(f_ev)),
                    (fmt_plain_margin_vi(dog_short, -f_spd, compact=False), float(d_ev)),
                ]

    elif is_soccer and isinstance(active_m2d.get("pl"), dict):
        pl = active_m2d["pl"]
        ou = active_m2d.get("ou")
        line = parse_line_num(active_m2d.get("line")) or 2.5
        keys = ["H", "X", "A"]
        row_specs = [
            {"line1": f"{home_short} thắng", "line2": None, "line2_muted": False, "inline_desc": f"{home_short} thắng"},
            {"line1": "Hòa", "line2": None, "line2_muted": False, "inline_desc": "Hòa"},
            {"line1": f"{away_short} thắng", "line2": None, "line2_muted": False, "inline_desc": f"{away_short} thắng"},
        ]
        if isinstance(ou, dict) and ou.get("U") is not None and ou.get("O") is not None:
            lb = fmt_plain_total_bound("LOW", line)
            hb = fmt_plain_total_bound("HIGH", line)
            col_ranges = [lb, hb]
            for k in keys:
                base_v = float(pl.get(k, 0))
                v_u = base_v + float(ou["U"])
                v_o = base_v + float(ou["O"])
                norm_cells.append(
                    [
                        {"valid": True, "disp": round_display_money(v_u), "txt": fmt_money_signed(v_u)},
                        {"valid": True, "disp": round_display_money(v_o), "txt": fmt_money_signed(v_o)},
                    ]
                )
            total_boxes = [(lb, float(ou["U"])), (hb, float(ou["O"]))]
            bottom_bars = [(row_specs[idx]["inline_desc"], float(pl.get(k, 0))) for idx, k in enumerate(keys)]
        else:
            col_ranges = [""]
            for k in keys:
                v = float(pl.get(k, 0))
                norm_cells.append([{"valid": True, "disp": round_display_money(v), "txt": fmt_money_signed(v)}])

    elif isinstance(dyn, dict) and dyn.get("rows") and dyn.get("cols") and dyn.get("cells"):
        fav_code = str(dyn.get("fav_team") or home_raw)
        dog_code = str(dyn.get("dog_team") or (away_raw if fav_code == home_raw else home_raw))
        fav_short = format_team_short(sport, fav_code)
        dog_short = format_team_short(sport, dog_code)
        fav_line = parse_line_num(dyn.get("fav_spread"))

        for r in dyn["rows"]:
            rk = str(r.get("key") or "")
            if rk == "FAV_COV" and fav_line is not None:
                c = fmt_plain_margin_vi(fav_short, fav_line, compact=True)
                row_specs.append({"line1": c, "line2": None, "line2_muted": False, "inline_desc": c})
            elif rk == "DOG_COV" and fav_line is not None:
                c = fmt_plain_margin_vi(dog_short, -fav_line, compact=True)
                row_specs.append({"line1": c, "line2": None, "line2_muted": False, "inline_desc": c})
            elif rk == "FAV_WIN_NO_COV" and fav_line is not None:
                m_nc = max(1, math.floor(abs(fav_line)))
                rng = "1" if m_nc == 1 else f"1-{m_nc}"
                row_specs.append(_build_us_row_spec_vi(rk, rng, fav_short, dog_short))
            elif rk == "DOG_WIN":
                row_specs.append(_build_us_row_spec_vi(rk, "Win", fav_short, dog_short))
            else:
                fb = sanitize_bookmaker_names(r.get("short") or r.get("label") or "")
                row_specs.append({"line1": fb, "line2": None, "line2_muted": False, "inline_desc": fb})

        col_ranges = [norm_col_range(c.get("range")) for c in dyn["cols"]]
        d_cells = dyn["cells"]
        for i in range(len(dyn["rows"])):
            row_out = []
            for j in range(len(dyn["cols"])):
                c = d_cells[i][j] if (i < len(d_cells) and j < len(d_cells[i])) else None
                if not c or not c.get("valid") or c.get("ev_pl") is None:
                    row_out.append({"valid": False, "disp": None, "txt": ""})
                else:
                    v = float(c["ev_pl"])
                    row_out.append({"valid": True, "disp": round_display_money(v), "txt": fmt_money_signed(v)})
            norm_cells.append(row_out)

    # Dream & Nightmare from rounded displayed values
    all_disp = [c["disp"] for r in norm_cells for c in r if c["valid"] and c["disp"] is not None]
    has_matrix = bool(all_disp) and len(col_ranges) > 0
    max_disp = max(all_disp) if all_disp else None
    min_disp = min(all_disp) if all_disp else None
    max_abs = max([1] + [abs(v) for v in all_disp])

    dream_cells: List[Tuple[int, int]] = []
    night_cells: List[Tuple[int, int]] = []
    if max_disp is not None and min_disp is not None:
        for i, row in enumerate(norm_cells):
            for j, c in enumerate(row):
                if not c["valid"] or c["disp"] is None:
                    continue
                if c["disp"] == max_disp:
                    dream_cells.append((i, j))
                if c["disp"] == min_disp and min_disp != max_disp:
                    night_cells.append((i, j))

    dream_desc = _build_extreme_desc_vi(dream_cells, row_specs, col_ranges)
    night_desc = _build_extreme_desc_vi(night_cells, row_specs, col_ranges)

    # Splits & Shark Money Pick
    teaser = match.get("teaser_data") or {}
    vip = match.get("vip_data") or {}
    spd_bets = None if is_soccer else parse_pct_number(summary.get("spd_bets_home_pct") if summary.get("spd_bets_home_pct") is not None else vip.get("spd_bets_home"))
    spd_money = None if is_soccer else parse_pct_number(summary.get("spd_money_home_pct") if summary.get("spd_money_home_pct") is not None else vip.get("spd_money_home"))
    tot_bets = None if is_soccer else parse_pct_number(summary.get("tot_bets_over_pct") if summary.get("tot_bets_over_pct") is not None else vip.get("tot_bets_over"))
    tot_money = None if is_soccer else parse_pct_number(summary.get("tot_money_over_pct") if summary.get("tot_money_over_pct") is not None else vip.get("tot_money_over"))
    has_spd_split = spd_bets is not None or spd_money is not None
    has_tot_split = tot_bets is not None or tot_money is not None

    spd_now = parse_line_num(teaser.get("spd_now"))
    tot_now = parse_line_num(teaser.get("tot_now"))
    if spd_now is None and isinstance(grid4, dict) and grid4.get("fav_spread") is not None:
        fs = parse_line_num(grid4.get("fav_spread"))
        if fs is not None:
            spd_now = fs if str(grid4.get("fav_team") or "").upper() == home_raw.upper() else -fs
    if tot_now is None and isinstance(grid4, dict):
        tot_now = parse_line_num(grid4.get("total_line"))

    house_needs_line = build_house_needs_line_vi(match, summary, sport)

    # Guardrail Xung đột 2 chiều Tài/Xỉu (Bắt đáy Tài / Chặn đỉnh Xỉu) — đồng bộ 100% với lib/moneyFlowRules.ts
    tot_open = parse_line_num(teaser.get("tot_open"))
    tot_delta = round(tot_now - tot_open, 2) if (tot_open is not None and tot_now is not None) else None
    tot_gap_over = round(tot_money - tot_bets, 2) if (tot_money is not None and tot_bets is not None) else None
    tot_conflict_code = str((flow_direction or {}).get("total_conflict_code") or "").strip().upper()
    if not is_soccer and not tot_conflict_code and tot_delta is not None:
        if tot_delta <= -2.5 and ((tot_money is not None and tot_money >= 70) or (tot_gap_over is not None and tot_gap_over >= 20)):
            tot_conflict_code = "BUY_DIP_OVER"
        elif tot_delta >= 2.5 and ((tot_money is not None and tot_money <= 30) or (tot_gap_over is not None and tot_gap_over <= -20)):
            tot_conflict_code = "FADE_TOP_UNDER"

    shark_parts: List[str] = []
    if not is_soccer and (flow_direction or tot_conflict_code):
        if flow_direction and flow_direction.get("spread_side"):
            st = home_short if flow_direction["spread_side"] == "HOME" else away_short
            if spd_now is not None:
                l_side = spd_now if flow_direction["spread_side"] == "HOME" else -spd_now
                shark_parts.append(fmt_plain_margin_vi(st, l_side, compact=True))
            else:
                shark_parts.append(st)
        elif flow_direction and flow_direction.get("spread_strength") == "CONFLICT":
            shark_parts.append("Cách biệt: Dòng tiền trái chiều")

        if tot_conflict_code == "BUY_DIP_OVER":
            shark_parts.append("Xung đột: Có tiền bắt đáy Tài")
        elif tot_conflict_code == "FADE_TOP_UNDER":
            shark_parts.append("Xung đột: Có tiền chặn đỉnh Xỉu")
        elif flow_direction and flow_direction.get("total_side"):
            if tot_now is not None:
                b = fmt_plain_total_bound("LOW" if flow_direction["total_side"] == "UNDER" else "HIGH", tot_now)
                shark_parts.append(f"Tổng {b}")
            else:
                shark_parts.append("Tổng Trên" if flow_direction["total_side"] == "OVER" else "Tổng Dưới")
        elif flow_direction and flow_direction.get("total_strength") == "CONFLICT":
            shark_parts.append("Tổng điểm: Dòng tiền trái chiều")

    # Optional brand-hidden Large Order peak (Mẫu A — ẩn hoàn toàn tên sàn, chỉ hiện đội + số tiền + Decimal odds)
    whale_team_raw = str(teaser.get("whale_team") or summary.get("whale_team") or "").strip()
    whale_usd_raw = teaser.get("whale_usd") if teaser.get("whale_usd") is not None else summary.get("whale_usd")
    whale_odds_raw = teaser.get("whale_odds") if teaser.get("whale_odds") is not None else summary.get("whale_odds")
    whale_order_line = ""
    try:
        w_usd = float(whale_usd_raw) if whale_usd_raw is not None else 0.0
    except (TypeError, ValueError):
        w_usd = 0.0
    if not is_soccer and whale_team_raw and w_usd >= 5000:
        w_team_disp = whale_team_raw
        wt_low = whale_team_raw.lower()
        if wt_low in home_full.lower() or wt_low == home_raw.lower() or home_short.lower() in wt_low:
            w_team_disp = home_short
        elif wt_low in away_full.lower() or wt_low == away_raw.lower() or away_short.lower() in wt_low:
            w_team_disp = away_short
        w_usd_str = fmt_money_unsigned(w_usd)
        w_odds_str = ""
        try:
            w_od = float(whale_odds_raw) if whale_odds_raw is not None else 0.0
            if 1.01 <= w_od <= 50.0:
                w_odds_str = f" @{w_od:.2f}"
        except (TypeError, ValueError):
            pass
        whale_order_line = f"{w_team_disp} thắng · {w_usd_str}{w_odds_str}"

    has_whale_order = bool(whale_order_line)
    has_shark_pick = (not is_soccer) and ((flow_direction is not None) or has_whale_order or bool(tot_conflict_code))
    has_shark_active = len(shark_parts) > 0
    shark_line = " · ".join(shark_parts) if has_shark_active else "Cân bằng — chưa có tín hiệu lệch"

    has_house_box = bool(house_needs_line)
    has_top_compare = has_house_box or has_shark_pick
    has_extremes = (max_disp is not None) and (min_disp is not None) and (len(night_cells) > 0)
    has_total_boxes = len(total_boxes) == 2
    has_bottom_bars = len(bottom_bars) >= 2
    has_splits_sec = (not is_soccer) and (has_spd_split or has_tot_split)

    # ==================== DYNAMIC LAYOUT CALCULATION ====================
    W = 1080
    PAD = 44
    CW = W - PAD * 2
    half_gap = 18
    half_w = (CW - half_gap) // 2

    cur_y = 28
    header_y = cur_y
    header_h = 94
    cur_y += header_h + 24

    title_y = cur_y
    cur_y += 78

    compare_y = cur_y
    compare_h = 122 if has_whale_order else 96
    if has_top_compare:
        cur_y += compare_h + 26

    sec1_y = cur_y
    if has_extremes or has_matrix:
        cur_y += 32

    extreme_y = cur_y
    extreme_h = 104
    if has_extremes:
        cur_y += extreme_h + 18

    table_y = cur_y
    in_pad = 18
    top_pill_h = 54
    has_col_headers = any(bool(r) for r in col_ranges)
    cell_h = 92
    row_gap = 14
    bot_bar_h = 64

    t_in = in_pad
    top_pill_off = t_in
    if has_total_boxes:
        t_in += top_pill_h + 16
    col_hdr_off = t_in
    t_in += 36 if has_col_headers else 24
    rows_off = t_in
    if has_matrix:
        t_in += len(row_specs) * cell_h + max(0, len(row_specs) - 1) * row_gap + 18
    bot_bar_off = t_in
    if has_bottom_bars:
        t_in += bot_bar_h + in_pad
    else:
        t_in += in_pad - 4
    table_h = t_in
    if has_matrix:
        cur_y += table_h + 26

    sec2_y = cur_y
    splits_y = sec2_y + 30
    splits_h = 158
    if has_splits_sec:
        cur_y = splits_y + splits_h + 24

    leadin_y = cur_y
    leadin_h = 46 if has_model_card else 0
    footer_y = (leadin_y + leadin_h + 14) if has_model_card else (cur_y + 2)
    H = footer_y + 58

    # Canvas & subtle gold ambient top glow
    img = Image.new("RGBA", (W, H), (8, 12, 21, 255))
    glow = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    gdraw = ImageDraw.Draw(glow)
    for y in range(min(280, H)):
        alpha = int(20 * (1.0 - y / 280.0))
        gdraw.line([(0, y), (W, y)], fill=(212, 175, 55, alpha))
    img = Image.alpha_composite(img, glow)
    draw = ImageDraw.Draw(img)

    # ==================== 1. HEADER ====================
    draw.rounded_rectangle(
        [PAD, header_y, W - PAD, header_y + header_h],
        radius=20,
        fill=(15, 22, 36, 255),
        outline=(120, 100, 42, 255),
        width=2,
    )
    _paste_rounded_logo(img, logo_path, (PAD + 18, header_y + 15), 64, 14)

    brand_x = PAD + 98
    draw_text(draw, (brand_x, header_y + 20), "SIR HANDICAP", 28, (238, 210, 120), bold=True)
    sub_str = "Kịch bản lời/lỗ Chị cái & Dòng tiền"
    draw_text(draw, (brand_x, header_y + 55), sub_str, 17, (148, 163, 184), bold=False)
    sub_right = brand_x + text_width(draw, sub_str, 17, False)

    sport_lbl = "Bóng đá" if is_soccer else sport
    badge_parts = (
        [sport_lbl, "Thẻ 1/2", stage_badge or "Trước trận"]
        if has_model_card
        else [sport_lbl, stage_badge or "Trước trận"]
    )
    if total_stake > 0:
        badge_parts.append(fmt_money_unsigned(total_stake))
    badge_raw = " · ".join(badge_parts)
    max_bw = max(200.0, (W - PAD - 18) - (sub_right + 20))
    badge_txt, badge_sz = fit_text(draw, badge_raw, max_bw - 28, 16, 12, bold=True)
    bw = int(text_width(draw, badge_txt, badge_sz, True)) + 28
    bx = W - PAD - 18 - bw
    by = header_y + 26
    draw.rounded_rectangle(
        [bx, by, bx + bw, by + 42],
        radius=12,
        fill=(38, 35, 22, 255),
        outline=(180, 148, 52, 255),
        width=2,
    )
    draw_text(draw, (bx + bw / 2, by + 21), badge_txt, badge_sz, (238, 210, 120), bold=True, anchor="mm")

    # ==================== 2. MATCH TITLE & TIME ====================
    match_title = f"{home_full} vs {away_full}"
    t_txt, t_sz = fit_text(draw, match_title, CW, 36, 24, bold=True)
    draw_text(draw, (PAD + 2, title_y), t_txt, t_sz, (248, 250, 252), bold=True)

    time_line = fmt_time_line_vi(sport_lbl, match.get("kickoff_at"), updated_iso, sport_code=sport)
    tm_txt, tm_sz = fit_text(draw, time_line, CW, 18, 14, bold=False)
    draw_text(draw, (PAD + 2, title_y + 46), tm_txt, tm_sz, (148, 163, 184), bold=False)

    # ==================== 3. TOP 2-SIDE COMPARISON ====================
    if has_top_compare:
        def _draw_side_card(
            x: int,
            w: int,
            title: str,
            sub: str,
            body: str,
            theme: str,
            whale_sub: str = "",
            footer_note: str = "",
        ) -> None:
            fill_c = (28, 25, 16, 255) if theme == "gold" else ((14, 28, 46, 255) if theme == "sky" else (20, 26, 41, 255))
            bd_c = (190, 155, 55, 255) if theme == "gold" else ((56, 189, 248, 255) if theme == "sky" else (51, 65, 85, 255))
            ttl_c = (238, 210, 120) if theme == "gold" else ((125, 211, 252) if theme == "sky" else (148, 163, 184))
            body_c = (254, 243, 199) if theme == "gold" else ((224, 242, 254) if theme == "sky" else (148, 163, 184))
            draw.rounded_rectangle([x, compare_y, x + w, compare_y + compare_h], radius=16, fill=fill_c, outline=bd_c, width=2)
            draw_text(draw, (x + 20, compare_y + 16), title, 14, ttl_c, bold=True)
            tw = text_width(draw, title, 14, True)
            rem_w = w - 40 - tw - 10
            if rem_w > 60:
                s_t, s_sz = fit_text(draw, sub, rem_w, 13, 11, bold=False)
                draw_text(draw, (x + 20 + tw + 8, compare_y + 16), s_t, s_sz, (148, 163, 184), bold=False)
            body_y = compare_y + (44 if (whale_sub or footer_note) else 48)
            b_t, b_sz = fit_text(draw, body, w - 40, 21 if whale_sub else 23, 14, bold=True)
            draw_text(draw, (x + 20, body_y), b_t, b_sz, body_c, bold=True)

            if whale_sub:
                div_y = compare_y + 78
                draw.line([(x + 20, div_y), (x + w - 20, div_y)], fill=(56, 189, 248, 70), width=1)
                pill_txt = "LỆNH LỚN"
                pw = int(text_width(draw, pill_txt, 11, True)) + 18
                py = compare_y + 87
                draw.rounded_rectangle([x + 20, py, x + 20 + pw, py + 23], radius=6, fill=(120, 53, 15, 235), outline=(245, 158, 11, 255), width=1)
                draw_text(draw, (x + 20 + pw / 2, py + 11.5), pill_txt, 11, (253, 230, 138), bold=True, anchor="mm")
                wt, wsz = fit_text(draw, whale_sub, w - 40 - pw - 10, 15, 11, bold=True)
                draw_text(draw, (x + 20 + pw + 10, py + 2), wt, wsz, (253, 230, 138), bold=True)
            elif footer_note:
                ft, fsz = fit_text(draw, footer_note, w - 40, 13, 11, bold=False)
                draw_text(draw, (x + 20, compare_y + 86), ft, fsz, (217, 194, 130), bold=False)

        house_footer = f"Tổng tiền ghi nhận: {fmt_money_unsigned(total_stake)}" if (has_whale_order and total_stake and total_stake > 0) else ""
        shark_theme = "sky" if (has_shark_active or has_whale_order) else "muted"

        if has_house_box and has_shark_pick:
            _draw_side_card(PAD, half_w, "PHE CHỊ CÁI MUỐN", "(để nhà cái có lời)", house_needs_line, "gold", footer_note=house_footer)
            _draw_side_card(
                PAD + half_w + half_gap,
                half_w,
                "DÒNG TIỀN CÁ MẬP CHỌN",
                "(phe người chơi)",
                shark_line,
                shark_theme,
                whale_sub=whale_order_line,
            )
        elif has_house_box:
            _draw_side_card(PAD, CW, "PHE CHỊ CÁI MUỐN", "(để nhà cái có lời)", house_needs_line, "gold", footer_note=house_footer)
        elif has_shark_pick:
            _draw_side_card(
                PAD,
                CW,
                "DÒNG TIỀN CÁ MẬP CHỌN",
                "(phe người chơi)",
                shark_line,
                shark_theme,
                whale_sub=whale_order_line,
            )

    # ==================== 4. SECTION 1 HEADER + INLINE LEGEND ====================
    if has_extremes or has_matrix:
        leg_g = "Xanh (+) Chị cái lời"
        leg_r = "Đỏ (-) Chị cái lỗ"
        wg = text_width(draw, leg_g, 15, False)
        wr = text_width(draw, leg_r, 15, False)
        leg_total_w = 10 + 7 + wg + 24 + 10 + 7 + wr
        s1_t, s1_sz = fit_text(draw, "1. KỊCH BẢN LỜI / LỖ CỦA CHỊ CÁI", max(240.0, CW - leg_total_w - 16), 16, 13, bold=True)
        draw_text(draw, (PAD + 2, sec1_y), s1_t, s1_sz, (226, 232, 240), bold=True)

        lx = W - PAD - 2 - leg_total_w
        draw.ellipse([lx, sec1_y + 4, lx + 10, sec1_y + 14], fill=(34, 197, 94, 255))
        draw_text(draw, (lx + 17, sec1_y), leg_g, 15, (203, 213, 225), bold=False)
        lx += 17 + wg + 24
        draw.ellipse([lx, sec1_y + 4, lx + 10, sec1_y + 14], fill=(239, 68, 68, 255))
        draw_text(draw, (lx + 17, sec1_y), leg_r, 15, (203, 213, 225), bold=False)

    # ==================== 5. EXTREME BOXES ====================
    if has_extremes and max_disp is not None and min_disp is not None:
        def _draw_extreme(x: int, title: str, val: int, desc: str) -> None:
            bg, bd, nc, _ = _box_palette(val)
            draw.rounded_rectangle([x, extreme_y, x + half_w, extreme_y + extreme_h], radius=14, fill=bg, outline=bd, width=2)
            draw_text(draw, (x + 20, extreme_y + 14), title, 15, (148, 163, 184), bold=True)
            num_s = fmt_money_signed(val)
            draw_text(draw, (x + 20, extreme_y + 38), num_s, 30, nc, bold=True)
            nw = text_width(draw, num_s, 30, True)
            inline_space = half_w - 40 - nw - 16
            if text_width(draw, desc, 16, False) <= inline_space:
                draw_text(draw, (x + 20 + nw + 16, extreme_y + 48), desc, 16, (203, 213, 225), bold=False)
            else:
                lines = wrap_two_lines(draw, desc, half_w - 40, 15, bold=False)
                draw_text(draw, (x + 20, extreme_y + 74), lines[0], 15, (203, 213, 225), bold=False)
                if len(lines) > 1:
                    draw_text(draw, (x + 20, extreme_y + 92), lines[1], 14, (203, 213, 225), bold=False)

        _draw_extreme(PAD, "Chị cái thích nhất", max_disp, dream_desc)
        _draw_extreme(PAD + half_w + half_gap, "Chị cái sợ nhất", min_disp, night_desc)

    # ==================== 6. FRAMED HEATMAP TABLE CARD ====================
    if has_matrix:
        draw.rounded_rectangle([PAD, table_y, W - PAD, table_y + table_h], radius=18, fill=(12, 18, 30, 255), outline=(30, 41, 59, 255), width=2)
        gx0 = PAD + in_pad
        iw = CW - in_pad * 2
        lbl_w = 216
        grid_x = gx0 + lbl_w + 12
        grid_w = iw - lbl_w - 12
        col_gap = 10
        col_count = len(col_ranges)
        col_w = (grid_w - col_gap * (col_count - 1)) / col_count

        # 6A. Top 2 Total Summary Pills
        if has_total_boxes:
            tp_y = table_y + top_pill_off
            tp_w = (grid_w - 10) / 2
            unit_word = "bàn" if is_soccer else "điểm"
            for idx, (rng_s, tv) in enumerate(total_boxes):
                px = grid_x + idx * (tp_w + 10)
                bg, bd, nc, tc = _box_palette(tv)
                draw.rounded_rectangle([px, tp_y, px + tp_w, tp_y + top_pill_h], radius=10, fill=bg, outline=bd, width=2)
                c_txt, c_sz = fit_text(draw, f"Nếu tổng {rng_s} {unit_word}", tp_w - 20, 13, 11, bold=False)
                draw_text(draw, (px + tp_w / 2, tp_y + 15), c_txt, c_sz, tc, bold=False, anchor="mm")
                p_txt, p_sz = fit_text(draw, fmt_house_pl_phrase(tv), tp_w - 20, 19, 14, bold=True)
                draw_text(draw, (px + tp_w / 2, tp_y + 38), p_txt, p_sz, nc, bold=True, anchor="mm")

        # 6B. Column Header Row
        ch_y = table_y + col_hdr_off
        draw_text(draw, (gx0 + 10, ch_y + 4), "KẾT QUẢ TRẬN", 13, (148, 163, 184), bold=True)
        if has_col_headers:
            for j, rng_s in enumerate(col_ranges):
                cx_m = grid_x + j * (col_w + col_gap) + col_w / 2
                r_txt, r_sz = fit_text(draw, rng_s, col_w - 8, 20, 15, bold=True)
                draw_text(draw, (cx_m, ch_y), r_txt, r_sz, (241, 245, 249), bold=True, anchor="ma")

        # 6C. Matrix Rows & Cells
        dset = set(dream_cells)
        nset = set(night_cells)
        start_y = table_y + rows_off
        for i, rspec in enumerate(row_specs):
            y = start_y + i * (cell_h + row_gap)
            draw.rounded_rectangle([gx0, y, gx0 + lbl_w, y + cell_h], radius=12, fill=(21, 31, 51, 255))
            if rspec.get("line2"):
                l1, s1 = fit_text(draw, rspec["line1"], lbl_w - 28, 19, 14, bold=True)
                draw_text(draw, (gx0 + 16, y + (28 if rspec.get("line2_muted") else 26)), l1, s1, (241, 245, 249), bold=True)
                muted = bool(rspec.get("line2_muted"))
                l2, s2 = fit_text(draw, rspec["line2"], lbl_w - 28, 14 if muted else 18, 12, bold=not muted)
                draw_text(draw, (gx0 + 16, y + 54), l2, s2, (148, 163, 184) if muted else (226, 232, 240), bold=not muted)
            else:
                l1, s1 = fit_text(draw, rspec["line1"], lbl_w - 28, 19, 14, bold=True)
                draw_text(draw, (gx0 + 16, y + cell_h / 2), l1, s1, (241, 245, 249), bold=True, anchor="lm")

            for j in range(col_count):
                cell = norm_cells[i][j]
                x = grid_x + j * (col_w + col_gap)
                is_d = (i, j) in dset
                is_n = (i, j) in nset
                if not cell["valid"] or cell["disp"] is None:
                    draw.rounded_rectangle([x, y, x + col_w, y + cell_h], radius=12, fill=(19, 24, 36, 255))
                else:
                    oc = (250, 204, 21, 255) if (is_d or is_n) else (255, 255, 255, 16)
                    draw.rounded_rectangle(
                        [x, y, x + col_w, y + cell_h],
                        radius=12,
                        fill=_heat_fill(cell["disp"], max_abs),
                        outline=oc,
                        width=3 if (is_d or is_n) else 1,
                    )
                    if is_d or is_n:
                        b_raw = "CHỊ CÁI THÍCH" if is_d else "CHỊ CÁI SỢ"
                        b_txt, b_sz = fit_text(draw, b_raw, col_w - 16, 12, 9, bold=True)
                        tbw = min(col_w - 6, text_width(draw, b_txt, b_sz, True) + 16)
                        tbx = x + (col_w - tbw) / 2
                        draw.rounded_rectangle([tbx, y - 11, tbx + tbw, y + 11], radius=8, fill=(250, 204, 21, 255))
                        draw_text(draw, (x + col_w / 2, y), b_txt, b_sz, (8, 12, 21), bold=True, anchor="mm")
                    n_txt, n_sz = fit_text(draw, cell["txt"], col_w - 14, 26, 19, bold=True)
                    draw_text(
                        draw,
                        (x + col_w / 2, y + cell_h / 2 + (4 if (is_d or is_n) else 0)),
                        n_txt,
                        n_sz,
                        (255, 255, 255),
                        bold=True,
                        anchor="mm",
                    )

        # 6D. Bottom Margin Summary Bars
        if has_bottom_bars:
            mb_y = table_y + bot_bar_off
            mb_gap = 14
            mb_w = (iw - mb_gap * (len(bottom_bars) - 1)) / len(bottom_bars)
            for idx, (cond, bv) in enumerate(bottom_bars):
                px = gx0 + idx * (mb_w + mb_gap)
                bg, bd, nc, tc = _box_palette(bv)
                draw.rounded_rectangle([px, mb_y, px + mb_w, mb_y + bot_bar_h], radius=12, fill=bg, outline=bd, width=2)
                l1, s1 = fit_text(draw, f"{cond}:", mb_w - 24, 15, 12, bold=False)
                draw_text(draw, (px + mb_w / 2, mb_y + 20), l1, s1, tc, bold=False, anchor="mm")
                l2, s2 = fit_text(draw, fmt_house_pl_phrase(bv), mb_w - 24, 20, 15, bold=True)
                draw_text(draw, (px + mb_w / 2, mb_y + 45), l2, s2, nc, bold=True, anchor="mm")

    # ==================== 7. SECTION 2: BETTORS SIDE ====================
    if has_splits_sec:
        s2_t, s2_sz = fit_text(draw, "2. GÓC NHÌN NGƯỜI CHƠI: SỐ NGƯỜI CHỌN vs LƯỢNG TIỀN", CW, 16, 13, bold=True)
        draw_text(draw, (PAD + 2, sec2_y), s2_t, s2_sz, (125, 211, 252), bold=True)

        draw.rounded_rectangle([PAD, splits_y, W - PAD, splits_y + splits_h], radius=16, fill=(14, 22, 38, 255), outline=(36, 54, 82, 255), width=2)
        sp_pad = 20
        sp_x = PAD + sp_pad
        sp_iw = CW - sp_pad * 2
        sp_gap = 30
        both = has_spd_split and has_tot_split
        sp_col_w = (sp_iw - sp_gap) / 2 if both else sp_iw

        def _draw_split_col(cx: float, col_title: str, l_lbl: str, r_lbl: str, b_pct: Optional[float], m_pct: Optional[float]) -> None:
            cy = splits_y + 18
            ct, csz = fit_text(draw, col_title, sp_col_w, 18, 14, bold=True)
            draw_text(draw, (cx, cy), ct, csz, (241, 245, 249), bold=True)
            cy += 32
            for row_lbl, pct, fill_rgb in [
                ("Số người", b_pct, (56, 189, 248, 255)),
                ("Lượng tiền", m_pct, (234, 179, 8, 255)),
            ]:
                lp = int(round(pct)) if pct is not None else None
                rp = (100 - lp) if lp is not None else None
                lt = f"{row_lbl}: {l_lbl} ({lp}%)" if lp is not None else f"{row_lbl}: {l_lbl} —"
                rt = f"{r_lbl} ({rp}%)" if rp is not None else f"{r_lbl} —"
                draw_text(draw, (cx, cy), lt, 15, (203, 213, 225), bold=False)
                rw = text_width(draw, rt, 15, False)
                draw_text(draw, (cx + sp_col_w - rw, cy), rt, 15, (203, 213, 225), bold=False)
                cy += 22
                draw.rounded_rectangle([cx, cy, cx + sp_col_w, cy + 10], radius=5, fill=(30, 41, 59, 255))
                ratio = max(0.02, min(1.0, lp / 100.0)) if lp is not None else 0.5
                draw.rounded_rectangle([cx, cy, cx + max(10.0, sp_col_w * ratio), cy + 10], radius=5, fill=fill_rgb)
                cy += 22

        nx = float(sp_x)
        if has_spd_split:
            sc = fmt_plain_margin_vi(home_short, spd_now, compact=True) if spd_now is not None else f"{home_short} vs {away_short}"
            _draw_split_col(nx, f"Kèo cách biệt ({sc})", home_short, away_short, spd_bets, spd_money)
            nx += sp_col_w + sp_gap

        if has_tot_split:
            if tot_now is not None:
                ts = f"{tot_now:g}"
                _draw_split_col(nx, f"Tổng điểm (mốc {ts} điểm)", f"Trên {ts}", f"Dưới {ts}", tot_bets, tot_money)
            else:
                _draw_split_col(nx, "Tổng điểm", "Trên", "Dưới", tot_bets, tot_money)

    # ==================== 7B. THẺ 2/2 LEAD-IN BAR (Cách B) ====================
    if has_model_card:
        draw.rounded_rectangle(
            [PAD, leadin_y, W - PAD, leadin_y + leadin_h],
            radius=12,
            fill=(30, 26, 14, 255),
            outline=(196, 160, 56, 255),
            width=2,
        )
        lead_str = "Xem tiếp Thẻ 2/2 bên dưới: Mô hình 10.000 kịch bản & Góc nhìn đối kháng →"
        l_txt, l_sz = fit_text(draw, lead_str, CW - 36, 17, 13, bold=True)
        draw_text(draw, (W / 2, leadin_y + leadin_h / 2), l_txt, l_sz, (238, 210, 120), bold=True, anchor="mm")

    # ==================== 8. FOOTER ====================
    d_txt, d_sz = fit_text(draw, "Ước tính từ thị trường, không phải số liệu chính thức của nhà cái.", CW, 14, 12, bold=False)
    draw_text(draw, (PAD + 2, footer_y), d_txt, d_sz, (148, 163, 184), bold=False)
    b_txt, b_sz = fit_text(draw, f"{DOMAIN_TEXT} · Sir Handicap · Kịch bản nhà cái", CW, 15, 12, bold=True)
    draw_text(draw, (PAD + 2, footer_y + 24), b_txt, b_sz, (100, 116, 139), bold=True)

    buf = io.BytesIO()
    img.convert("RGB").save(buf, format="PNG", optimize=True)

    meta = {
        "sport": sport,
        "sport_label": sport_lbl,
        "match_title": match_title,
        "league": str(match.get("league") or sport_lbl),
        "kickoff_vn": fmt_time_line_vi(sport_lbl, match.get("kickoff_at"), None),
        "house_needs": house_needs_line,
        "shark_pick": shark_line if has_shark_active else "",
        "whale_order": whale_order_line,
        "total_stake_usd": total_stake,
    }
    return buf.getvalue(), meta
