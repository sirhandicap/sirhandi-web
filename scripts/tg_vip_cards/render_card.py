"""
Pillow PNG renderer for Sir Handicap Telegram VIP Snapshot Cards (Vietnamese, v2.1 Final).
- Fixed Home-top -> Away-bottom 4x4 axis (never flips when favorite switches between T-120 and T-20).
- Unified 1 anchor line across header move pill, top 2-force boxes, 4x4 grid, and Section 2.
- Top 2-force boxes: "PHE CHỊ CÁI" vs "PHE NGƯỜI CHƠI" (no parenthetical subtitles),
  each split into 2 independent rows (Chấp / Tổng).
  - RED warning tone for negative alerts ("Chịu rủi ro", "Tránh Xỉu [mốc]" / "Tránh Tài [mốc]").
  - House Total row ALWAYS blank badge.
- Removes redundant Best/Worst boxes above 4x4 grid (keeps CHỊ CÁI THÍCH / CHỊ CÁI SỢ inside grid).
- Section 2 ("2. TỔNG QUAN THỊ TRƯỜNG LỆNH"):
  - "THỊ TRƯỜNG CHUNG": 3 balanced dual-force bars (Chấp / Tổng / ML, 100% pure Playbook, NO juice cue).
  - "NHỊP TIỀN LỚN": 1 balanced dual-force bar (Chấp / ML ONLY — Total bar removed) + liquidity progression.
- Optional Section 3 ("3. DẤU VẾT LỆNH LỚN") at bottom ONLY when whale_usd >= $5,000.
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
    evaluate_money_flow_rules,
    format_team_full,
    format_team_short,
    parse_line_num,
    parse_pct_number,
    sanitize_bookmaker_names,
)

DOMAIN_TEXT = "sirhandi-web.vercel.app"
VN_TZ = ZoneInfo("Asia/Ho_Chi_Minh")

_FONT_CACHE: Dict[Tuple[int, bool], Tuple[ImageFont.FreeTypeFont, bool]] = {}
_RESOLVED_FONTS: Optional[Tuple[str, str, bool]] = None


def _font_has_required_glyphs(font_path: str) -> bool:
    try:
        f = ImageFont.truetype(font_path, 20)
        bad_mask = list(f.getmask("\ufffd"))
        for ch in ("≤", "≥", "·", "→", "ế", "ự", "Đ"):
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
        (
            "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
            "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
            False,
        ),
        (
            "/usr/share/fonts/truetype/lato/Lato-Regular.ttf",
            "/usr/share/fonts/truetype/lato/Lato-Bold.ttf",
            False,
        ),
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

    for root in ("/usr/share/fonts", "/System/Library/Fonts"):
        if not os.path.isdir(root):
            continue
        for dirpath, _, filenames in os.walk(root):
            for fn in sorted(filenames):
                if fn.lower().endswith(".ttf") and _font_has_required_glyphs(os.path.join(dirpath, fn)):
                    p = os.path.join(dirpath, fn)
                    _RESOLVED_FONTS = (p, p, True)
                    return _RESOLVED_FONTS

    raise RuntimeError("No TrueType font with Vietnamese + ≤≥→ glyphs found.")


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


def draw_pill_left(
    draw: ImageDraw.ImageDraw,
    x: float,
    y: float,
    txt: str,
    size: int,
    fg: Tuple[int, int, int],
    bg: Tuple[int, int, int, int],
    border: Tuple[int, int, int, int],
    px: int = 10,
    h: int = 24,
    r: int = 6,
) -> float:
    w = text_width(draw, txt, size, True) + px * 2
    draw.rounded_rectangle([x, y, x + w, y + h], radius=r, fill=bg, outline=border, width=1)
    draw_text(draw, (x + w / 2, y + h / 2), txt, size, fg, bold=True, anchor="mm")
    return w


def draw_pill_right(
    draw: ImageDraw.ImageDraw,
    right_x: float,
    y: float,
    txt: str,
    size: int,
    fg: Tuple[int, int, int],
    bg: Tuple[int, int, int, int],
    border: Tuple[int, int, int, int],
    px: int = 10,
    h: int = 24,
    r: int = 6,
) -> float:
    w = text_width(draw, txt, size, True) + px * 2
    draw_pill_left(draw, right_x - w, y, txt, size, fg, bg, border, px=px, h=h, r=r)
    return w


def draw_dual_force_bar(
    draw: ImageDraw.ImageDraw,
    x: float,
    y: float,
    w: float,
    h: int,
    left_pct: Optional[float],
    left_col: Tuple[int, int, int, int] = (56, 189, 248, 255),
    right_col: Tuple[int, int, int, int] = (245, 158, 11, 255),
) -> None:
    """Balanced 2-force tug-of-war bar with center 50% tick and clean split gap."""
    gap = 4.0
    pct = 50.0 if left_pct is None else max(4.0, min(96.0, float(left_pct)))
    avail = max(20.0, w - gap)
    lw = max(float(h), avail * pct / 100.0)
    rw = max(float(h), avail - lw)
    if lw + rw + gap > w:
        lw = w - gap - rw

    r_rad = h // 2
    draw.rounded_rectangle([x, y, x + lw, y + h], radius=r_rad, fill=left_col)
    if lw > h:
        draw.rectangle([x + lw - r_rad, y, x + lw, y + h], fill=left_col)

    rx0 = x + lw + gap
    draw.rounded_rectangle([rx0, y, x + w, y + h], radius=r_rad, fill=right_col)
    if rw > h:
        draw.rectangle([rx0, y, rx0 + r_rad, y + h], fill=right_col)

    mid_x = x + w / 2.0
    draw.line([(mid_x, y - 3), (mid_x, y + h + 3)], fill=(100, 116, 139, 255), width=1)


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
        return sign * (1_000_000 if k >= 1000 else k * 1000)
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


def fmt_money_chain_item(val: float) -> str:
    av = abs(float(val))
    if av < 1000:
        return f"${int(round(av))}"
    if av < 1_000_000:
        return f"${int(round(av / 1000.0))}K"
    return f"${av / 1_000_000.0:.2f}M"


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
        if n == 0:
            return f"{team_short} thắng"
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


def fmt_time_line_compact_vi(
    sport_label: str, kickoff_iso: Optional[str], updated_iso: Optional[str]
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
        segs.append(f"Chốt {u_vn.strftime('%H:%M')}")
    return " · ".join(segs)


# ==================== PALETTES ====================
def _box_palette(val: Optional[float]) -> Tuple[Tuple[int, int, int, int], Tuple[int, int, int, int], Tuple[int, int, int], Tuple[int, int, int]]:
    if val is None or round_display_money(val) == 0:
        return ((30, 37, 51, 255), (71, 85, 105, 255), (203, 213, 225), (203, 213, 225))
    if val > 0:
        return ((14, 40, 32, 255), (22, 163, 74, 255), (74, 222, 128), (187, 247, 208))
    return ((46, 19, 27, 255), (220, 38, 38, 255), (248, 113, 113), (254, 202, 202))


def _heat_fill(val: Optional[float], max_abs: float) -> Tuple[int, int, int, int]:
    if val is None:
        return (19, 24, 36, 255)
    r = round_display_money(val)
    if r == 0:
        return (42, 50, 65, 255)
    ratio = min(1.0, abs(r) / max_abs) if max_abs > 0 else 1.0
    if r > 0:
        a = 0.30 + 0.52 * ratio
        return (int(12 * (1 - a) + 22 * a), int(18 * (1 - a) + 163 * a), int(30 * (1 - a) + 74 * a), 255)
    a = 0.36 + 0.48 * ratio
    return (int(12 * (1 - a) + 195 * a), int(18 * (1 - a) + 32 * a), int(30 * (1 - a) + 42 * a), 255)


def _paste_rounded_logo(canvas: Image.Image, logo_path: Optional[str], xy: Tuple[int, int], size: int, radius: int) -> None:
    if logo_path and os.path.exists(logo_path):
        try:
            lg = Image.open(logo_path).convert("RGBA").resize((size, size), Image.LANCZOS)
            mask = Image.new("L", (size, size), 0)
            ImageDraw.Draw(mask).rounded_rectangle([0, 0, size, size], radius=radius, fill=255)
            rounded = Image.new("RGBA", (size, size), (0, 0, 0, 0))
            rounded.paste(lg, (0, 0), mask)
            canvas.paste(rounded, xy, rounded)
            return
        except Exception:
            pass
    # Minimal gold emblem fallback if logo asset missing
    d = ImageDraw.Draw(canvas)
    x, y = xy
    d.rounded_rectangle([x, y, x + size, y + size], radius=radius, fill=(29, 25, 16, 255), outline=(212, 175, 55, 255), width=2)
    draw_text(d, (x + size / 2, y + size / 2), "SH", 22, (238, 210, 120), bold=True, anchor="mm")


def _build_home_top_grid4(
    grid4: Dict[str, Any], home_raw: str, home_short: str, away_short: str
) -> Tuple[List[Dict[str, Any]], List[str], List[List[Dict[str, Any]]], bool, str, str]:
    """Always order 4x4 rows Home-on-top -> Away-at-bottom so T-120 & T-20 never flip."""
    fav_code = str(grid4.get("fav_team") or home_raw)
    fav_is_home = fav_code.strip().upper() == home_raw.strip().upper()
    fav_s = home_short if fav_is_home else away_short
    dog_s = away_short if fav_is_home else home_short

    g4_rows = grid4.get("rows") or []
    g4_cols = grid4.get("cols") or []
    g4_cells = grid4.get("cells") or []

    parsed_rows: List[Tuple[Dict[str, Any], List[Dict[str, Any]]]] = []
    for i, r in enumerate(g4_rows):
        rk = str(r.get("key") or "")
        rng = norm_margin_range(r.get("range"))
        if rk == "DOG_WIN" or re.match(r"^Win$", rng, re.I):
            rspec = {
                "line1": f"{dog_s} thắng",
                "line2": ("Chủ" if not fav_is_home else "Khách") + " · mọi cách biệt",
            }
        elif rk == "FAV_BLOWOUT" or rng.endswith("+"):
            digits_only = re.sub(r"\D", "", rng) or "10"
            n_str = rng if rng.endswith("+") else f"{digits_only}+"
            rspec = {
                "line1": f"{fav_s} thắng {n_str}",
                "line2": ("Chủ" if fav_is_home else "Khách") + " · cách biệt sâu",
            }
        else:
            rspec = {"line1": f"{fav_s} thắng {rng}", "line2": None}

        row_cells = []
        for j in range(len(g4_cols)):
            cell = g4_cells[i][j] if (i < len(g4_cells) and j < len(g4_cells[i])) else None
            if not cell or not cell.get("valid") or cell.get("ev_pl") is None:
                row_cells.append({"valid": False, "disp": None, "txt": ""})
            else:
                v = float(cell["ev_pl"])
                row_cells.append({"valid": True, "disp": round_display_money(v), "txt": fmt_money_signed(v)})
        parsed_rows.append((rspec, row_cells))

    # Home is FAV -> already [Home blowout, Home cov, Home win no cov, Away win]
    # Home is DOG -> reverse to [Home win, Away win no cov, Away cov, Away blowout]
    ordered = parsed_rows if fav_is_home else list(reversed(parsed_rows))
    row_specs = [p[0] for p in ordered]
    norm_cells = [p[1] for p in ordered]
    col_ranges = [norm_col_range(c.get("range")) for c in g4_cols]
    return row_specs, col_ranges, norm_cells, fav_is_home, fav_s, dog_s


# ==================== MAIN RENDERER (v2.1 FINAL) ====================
def render_vip_card_vi(
    match: Dict[str, Any],
    book_map: Dict[str, Any],
    flow_direction: Optional[Dict[str, Any]] = None,
    logo_path: Optional[str] = None,
    stage_badge: str = "Trước trận",
    has_model_card: bool = False,
) -> Tuple[bytes, Dict[str, Any]]:
    """
    Renders the finalized Vietnamese VIP Snapshot PNG card (v2.1 Final).
    Returns (png_bytes, meta_dict).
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

    teaser = match.get("teaser_data") or {}
    vip = match.get("vip_data") or {}

    grid4 = active_m2d.get("grid_4x4") if not is_soccer else None

    row_specs: List[Dict[str, Any]] = []
    col_ranges: List[str] = []
    norm_cells: List[List[Dict[str, Any]]] = []
    total_boxes: List[Tuple[str, float]] = []
    bottom_bars: List[Tuple[str, float]] = []
    house_want_sp_side = "EVEN"
    house_sp_text = ""
    house_tot_text = ""
    anchor_sp_home: Optional[float] = None
    anchor_tot: Optional[float] = None

    if not is_soccer and isinstance(grid4, dict) and grid4.get("rows") and grid4.get("cols"):
        row_specs, col_ranges, norm_cells, fav_is_home, fav_s, dog_s = _build_home_top_grid4(
            grid4, home_raw, home_short, away_short
        )
        f_spd = parse_line_num(grid4.get("fav_spread"))
        t_line = parse_line_num(grid4.get("total_line"))
        if f_spd is not None:
            anchor_sp_home = f_spd if fav_is_home else -f_spd
        if t_line is not None:
            anchor_tot = t_line

        margs = grid4.get("marginals") or {}
        if t_line is not None and isinstance(margs.get("under"), dict) and isinstance(margs.get("over"), dict):
            u_ev = margs["under"].get("ev_pl")
            o_ev = margs["over"].get("ev_pl")
            if u_ev is not None and o_ev is not None:
                total_boxes = [
                    (fmt_plain_total_bound("LOW", t_line), float(u_ev)),
                    (fmt_plain_total_bound("HIGH", t_line), float(o_ev)),
                ]
                house_tot_text = f"Tổng {fmt_plain_total_bound('LOW' if float(u_ev) >= float(o_ev) else 'HIGH', t_line)}"

        if f_spd is not None and isinstance(margs.get("fav_cover"), dict) and isinstance(margs.get("dog_cover"), dict):
            f_ev = margs["fav_cover"].get("ev_pl")
            d_ev = margs["dog_cover"].get("ev_pl")
            if f_ev is not None and d_ev is not None:
                bottom_bars = [
                    (fmt_plain_margin_vi(fav_s, f_spd, compact=False), float(f_ev)),
                    (fmt_plain_margin_vi(dog_s, -f_spd, compact=False), float(d_ev)),
                ]
                if float(f_ev) >= float(d_ev):
                    house_want_sp_side = "HOME" if fav_is_home else "AWAY"
                    house_sp_text = fmt_plain_margin_vi(fav_s, f_spd, compact=True)
                else:
                    house_want_sp_side = "AWAY" if fav_is_home else "HOME"
                    house_sp_text = fmt_plain_margin_vi(dog_s, -f_spd, compact=True)

    # Fallback anchor lines from Playbook if grid4 missing
    if anchor_sp_home is None:
        anchor_sp_home = parse_line_num(summary.get("pb_spd_now") if summary.get("pb_spd_now") is not None else teaser.get("spd_now"))
    if anchor_tot is None:
        anchor_tot = parse_line_num(summary.get("pb_tot_now") if summary.get("pb_tot_now") is not None else teaser.get("tot_now"))

    open_sp = parse_line_num(summary.get("pb_spd_open") if summary.get("pb_spd_open") is not None else teaser.get("spd_open"))
    open_tot = parse_line_num(summary.get("pb_tot_open") if summary.get("pb_tot_open") is not None else teaser.get("tot_open"))

    # Strictly separated Source A (Playbook) & Source B (Exchange Chấp/ML only)
    has_v21_ex = summary.get("ex_spd_money_home_pct") is not None
    pb_spd_bets = None if is_soccer else parse_pct_number(summary.get("spd_bets_home_pct") if summary.get("spd_bets_home_pct") is not None else vip.get("spd_bets_home"))
    pb_spd_money = None if is_soccer else parse_pct_number(
        (summary.get("spd_money_home_pct") if summary.get("spd_money_home_pct") is not None else vip.get("spd_money_home"))
        if has_v21_ex
        else (vip.get("spd_money_home") if vip.get("spd_money_home") is not None else summary.get("spd_money_home_pct"))
    )
    pb_tot_bets = None if is_soccer else parse_pct_number(summary.get("tot_bets_over_pct") if summary.get("tot_bets_over_pct") is not None else vip.get("tot_bets_over"))
    pb_tot_money = None if is_soccer else parse_pct_number(
        (summary.get("tot_money_over_pct") if summary.get("tot_money_over_pct") is not None else vip.get("tot_money_over"))
        if has_v21_ex
        else (vip.get("tot_money_over") if vip.get("tot_money_over") is not None else summary.get("tot_money_over_pct"))
    )
    pb_ml_bets = None if is_soccer else parse_pct_number(summary.get("ml_bets_home_pct"))
    pb_ml_money = None if is_soccer else parse_pct_number(summary.get("ml_money_home_pct"))
    ex_spd_money = None if is_soccer else parse_pct_number(
        summary.get("ex_spd_money_home_pct") if has_v21_ex else summary.get("spd_money_home_pct")
    )

    # Always ensure v2.1 rules are evaluated with full separated inputs (even if caller passed legacy flow_direction)
    v21_dir = flow_direction if (isinstance(flow_direction, dict) and isinstance(flow_direction.get("v21"), dict)) else None
    if not is_soccer and v21_dir is None:
        v21_dir = evaluate_money_flow_rules(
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
        )
    v21 = (v21_dir or {}).get("v21") or {}

    # Dream & Nightmare inside the 4x4 grid (NO redundant boxes above!)
    all_disp = [c["disp"] for r in norm_cells for c in r if c["valid"] and c["disp"] is not None]
    has_matrix = bool(all_disp) and len(col_ranges) > 0
    max_disp = max(all_disp) if all_disp else None
    min_disp = min(all_disp) if all_disp else None
    max_abs = max([1] + [abs(v) for v in all_disp])
    dream_set = set()
    night_set = set()
    if max_disp is not None and min_disp is not None:
        for i, row in enumerate(norm_cells):
            for j, c in enumerate(row):
                if not c["valid"] or c["disp"] is None:
                    continue
                if c["disp"] == max_disp:
                    dream_set.add((i, j))
                if c["disp"] == min_disp and min_disp != max_disp:
                    night_set.add((i, j))

    # Optional bottom Section 3: Large Whale Order (ONLY when present >= $5,000)
    whale_team_raw = str(teaser.get("whale_team") or summary.get("whale_team") or "").strip()
    whale_usd_raw = teaser.get("whale_usd") if teaser.get("whale_usd") is not None else summary.get("whale_usd")
    whale_odds_raw = teaser.get("whale_odds") if teaser.get("whale_odds") is not None else summary.get("whale_odds")
    whale_order_line = ""
    try:
        w_usd = float(whale_usd_raw) if whale_usd_raw is not None else 0.0
    except (TypeError, ValueError):
        w_usd = 0.0
    if not is_soccer and whale_team_raw and w_usd >= 5000:
        w_disp = whale_team_raw
        wt_low = whale_team_raw.lower()
        if wt_low in home_full.lower() or wt_low == home_raw.lower() or home_short.lower() in wt_low:
            w_disp = home_short
        elif wt_low in away_full.lower() or wt_low == away_raw.lower() or away_short.lower() in wt_low:
            w_disp = away_short
        w_od_s = ""
        try:
            w_od = float(whale_odds_raw) if whale_odds_raw is not None else 0.0
            if 1.01 <= w_od <= 50.0:
                w_od_s = f" @ {w_od:.2f}"
        except (TypeError, ValueError):
            pass
        whale_order_line = f"{w_disp} thắng (ML) · {fmt_money_unsigned(w_usd)}{w_od_s}"

    has_whale_sec = bool(whale_order_line)
    has_pb_splits = (not is_soccer) and any(x is not None for x in (pb_spd_bets, pb_spd_money, pb_tot_bets, pb_tot_money))
    has_ex_bar = (not is_soccer) and (ex_spd_money is not None)
    has_sec2 = has_pb_splits or has_ex_bar

    # Build top 2 boxes items (PHE CHỊ CÁI & PHE NGƯỜI CHƠI — NO parentheticals!)
    sp_house_badge = str(v21.get("sp_house_badge") or "NONE")
    sp_pick_side = v21.get("sp_pick_side")
    sp_pick_label = v21.get("sp_label")
    tot_signal_code = str(v21.get("tot_signal_code") or "NONE")
    tot_pick_side = v21.get("tot_pick_side")
    tot_pick_label = v21.get("tot_label")

    # Color tokens (RED for negative warnings!)
    PILL_GREEN = ((187, 247, 208), (13, 46, 32, 255), (34, 197, 94, 255))
    PILL_RED = ((254, 202, 202), (69, 15, 22, 255), (239, 68, 68, 255))
    PILL_SKY = ((186, 230, 253), (12, 45, 72, 255), (2, 132, 199, 255))

    ROW_GREEN = ((16, 42, 32, 255), (30, 107, 71, 255))
    ROW_RED = ((56, 16, 23, 255), (185, 28, 28, 255))
    ROW_SKY = ((13, 36, 58, 255), (29, 94, 142, 255))

    if sp_house_badge == "LOI_THE":
        house_sp_item = {
            "text": house_sp_text or "—", "fg": (254, 243, 199), "bold": True,
            "pill": ("Lợi thế", *PILL_GREEN), "row_style": ROW_GREEN,
        }
    elif sp_house_badge == "CHIU_RUI_RO":
        house_sp_item = {
            "text": house_sp_text or "—", "fg": (254, 226, 226), "bold": True,
            "pill": ("Chịu rủi ro", *PILL_RED), "row_style": ROW_RED,
        }
    else:
        house_sp_item = {
            "text": house_sp_text or "—", "fg": (203, 213, 225), "bold": False,
            "pill": None, "row_style": None,
        }

    house_tot_item = {
        "text": house_tot_text or "—", "fg": (148, 163, 184), "bold": False,
        "pill": None, "row_style": None,
    }

    if sp_pick_side in ("HOME", "AWAY"):
        st = home_short if sp_pick_side == "HOME" else away_short
        if anchor_sp_home is not None:
            l_s = anchor_sp_home if sp_pick_side == "HOME" else -anchor_sp_home
            sp_txt = fmt_plain_margin_vi(st, l_s, compact=True)
        else:
            sp_txt = st
        player_sp_item = {
            "text": sp_txt, "fg": (224, 242, 254), "bold": True,
            "pill": (sp_pick_label or "Dòng tiền", *PILL_SKY), "row_style": ROW_SKY,
        }
    else:
        player_sp_item = {
            "text": "Chưa rõ hướng", "fg": (100, 116, 139), "bold": False,
            "pill": None, "row_style": None,
        }

    tot_line_s = f" {anchor_tot:g}" if anchor_tot is not None else ""
    if tot_signal_code == "DO_DAY_TAI" or tot_pick_side == "AVOID_UNDER":
        player_tot_item = {
            "text": f"Tránh Xỉu{tot_line_s}", "fg": (254, 226, 226), "bold": True,
            "pill": (tot_pick_label or "Tiền lớn đỡ đáy", *PILL_RED), "row_style": ROW_RED,
        }
    elif tot_signal_code == "CHAN_DINH_XIU" or tot_pick_side == "AVOID_OVER":
        player_tot_item = {
            "text": f"Tránh Tài{tot_line_s}", "fg": (254, 226, 226), "bold": True,
            "pill": (tot_pick_label or "Tiền lớn chặn đỉnh", *PILL_RED), "row_style": ROW_RED,
        }
    elif tot_pick_side == "OVER":
        player_tot_item = {
            "text": f"Tài{tot_line_s}", "fg": (209, 250, 229), "bold": True,
            "pill": (tot_pick_label or "Tiền đẩy kèo", *PILL_GREEN), "row_style": ROW_GREEN,
        }
    elif tot_pick_side == "UNDER":
        player_tot_item = {
            "text": f"Xỉu{tot_line_s}", "fg": (209, 250, 229), "bold": True,
            "pill": (tot_pick_label or "Tiền đẩy kèo", *PILL_GREEN), "row_style": ROW_GREEN,
        }
    else:
        player_tot_item = {
            "text": "Cân bằng", "fg": (100, 116, 139), "bold": False,
            "pill": None, "row_style": None,
        }

    # Explicit team move pill
    mv_parts: List[str] = []
    d_sp = round(anchor_sp_home - open_sp, 1) if (anchor_sp_home is not None and open_sp is not None) else 0.0
    d_tot = round(anchor_tot - open_tot, 1) if (anchor_tot is not None and open_tot is not None) else 0.0
    if anchor_sp_home is not None:
        if open_sp is not None and abs(d_sp) >= 0.01:
            flip_s = f" (Lật {abs(d_sp):g}đ)" if abs(d_sp) >= 3.0 else ""
            mv_parts.append(f"{home_short} {fmt_signed_line(open_sp)} → {fmt_signed_line(anchor_sp_home)}{flip_s}")
        else:
            mv_parts.append(f"{home_short} đứng {fmt_signed_line(anchor_sp_home)}")
    if anchor_tot is not None:
        if open_tot is not None and abs(d_tot) >= 0.01:
            mv_parts.append(f"Tổng {open_tot:g} → {anchor_tot:g}")
        else:
            mv_parts.append(f"Tổng đứng {anchor_tot:g}")
    move_pill_txt = " · ".join(mv_parts)
    if sp_house_badge == "LOI_THE":
        move_pill_style = PILL_GREEN
    elif sp_house_badge == "CHIU_RUI_RO" or abs(d_sp) >= 3.0 or tot_signal_code in ("DO_DAY_TAI", "CHAN_DINH_XIU"):
        move_pill_style = PILL_RED
    else:
        move_pill_style = ((203, 213, 225), (30, 41, 59, 255), (71, 85, 105, 255))

    # Stake liquidity progression string (T-120 -> T-20 -> Now)
    vol_chain: List[str] = []
    for sv in (summary.get("stake_t120_usd"), summary.get("stake_t20_usd"), total_stake):
        try:
            fv = float(sv) if sv is not None else 0.0
        except (TypeError, ValueError):
            fv = 0.0
        if fv > 0:
            s_it = fmt_money_chain_item(fv)
            if not vol_chain or vol_chain[-1] != s_it:
                vol_chain.append(s_it)
    vol_label = (
        ("Thanh khoản: " if len(vol_chain) > 1 else "Tổng tiền ghi nhận: ") + " → ".join(vol_chain)
        if vol_chain
        else ""
    )

    # ==================== DYNAMIC LAYOUT CALCULATION ====================
    W = 1080
    PAD = 42
    CW = W - PAD * 2
    half_gap = 18
    half_w = (CW - half_gap) // 2

    y = 26
    header_y, header_h = y, 80
    y += header_h + 20

    title_y = y
    y += 70

    compare_y, compare_h = y, 134
    y += compare_h + 22

    sec1_y = y
    table_y = sec1_y + 28
    in_pad = 18
    top_pill_h = 50
    cell_h = 65
    row_gap = 10
    bot_bar_h = 54
    has_total_boxes = len(total_boxes) == 2
    has_bottom_bars = len(bottom_bars) >= 2

    t_in = in_pad
    top_pill_off = t_in
    if has_total_boxes:
        t_in += top_pill_h + 14
    col_hdr_off = t_in
    t_in += 30
    rows_off = t_in
    if has_matrix:
        t_in += len(row_specs) * cell_h + max(0, len(row_specs) - 1) * row_gap + 14
    bot_bar_off = t_in
    if has_bottom_bars:
        t_in += bot_bar_h + in_pad
    else:
        t_in += in_pad - 4
    table_h = t_in
    if has_matrix:
        y = table_y + table_h + 24

    sec2_y = y
    splits_a_y = sec2_y + 28
    splits_a_h = 174 if has_pb_splits else 0
    splits_b_y = splits_a_y + (splits_a_h + 12 if has_pb_splits else 0)
    splits_b_h = 88 if has_ex_bar else 0
    if has_sec2:
        y = (splits_b_y + splits_b_h if has_ex_bar else splits_a_y + splits_a_h) + 20

    sec3_y = y
    whale_box_y = sec3_y + 26
    whale_box_h = 62 if has_whale_sec else 0
    if has_whale_sec:
        y = whale_box_y + whale_box_h + 20

    cta_y = y
    cta_h = 48 if has_model_card else 0
    footer_y = (cta_y + cta_h + 14) if has_model_card else (y + 2)
    H = footer_y + 48

    # Canvas & subtle gold ambient glow
    img = Image.new("RGBA", (W, H), (8, 12, 21, 255))
    glow = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    gdraw = ImageDraw.Draw(glow)
    for gy in range(min(220, H)):
        alpha = int(16 * (1.0 - gy / 220.0))
        gdraw.line([(0, gy), (W, gy)], fill=(212, 175, 55, alpha))
    img = Image.alpha_composite(img, glow)
    draw = ImageDraw.Draw(img)

    # ==================== 1. HEADER ====================
    draw.rounded_rectangle(
        [PAD, header_y, W - PAD, header_y + header_h],
        radius=18,
        fill=(15, 22, 36, 255),
        outline=(139, 115, 42, 255),
        width=2,
    )
    _paste_rounded_logo(img, logo_path, (PAD + 16, header_y + 12), 56, 12)
    draw_text(draw, (PAD + 88, header_y + 13), "SIR HANDICAP", 24, (238, 210, 120), bold=True)
    draw_text(draw, (PAD + 88, header_y + 46), "Kịch bản lời/lỗ Chị cái & Dòng tiền", 14, (148, 163, 184), bold=False)

    sport_lbl = "Bóng đá" if is_soccer else sport
    badge_parts = [sport_lbl, "Thẻ 1/2", stage_badge or "Trước trận"] if has_model_card else [sport_lbl, stage_badge or "Trước trận"]
    if total_stake > 0:
        badge_parts.append(fmt_money_unsigned(total_stake))
    badge_txt, badge_sz = fit_text(draw, " · ".join(badge_parts), 420.0, 14, 11, bold=True)
    draw_pill_right(
        draw, W - PAD - 16, header_y + 20, badge_txt, badge_sz,
        (238, 210, 120), (34, 28, 15, 255), (190, 155, 55, 255), px=14, h=40, r=11
    )

    # ==================== 2. TITLE + MOVE PILL ====================
    match_title = f"{home_full} vs {away_full}"
    t_txt, t_sz = fit_text(draw, match_title, CW, 30, 22, bold=True)
    draw_text(draw, (PAD + 2, title_y), t_txt, t_sz, (248, 250, 252), bold=True)

    time_line = fmt_time_line_compact_vi(sport_lbl, match.get("kickoff_at"), updated_iso)
    draw_text(draw, (PAD + 2, title_y + 42), time_line, 14, (148, 163, 184), bold=False)
    tw_time = text_width(draw, time_line, 14, False)
    if move_pill_txt:
        mp_max = max(140.0, CW - tw_time - 24)
        mp_t, mp_sz = fit_text(draw, move_pill_txt, mp_max - 20, 12, 10, bold=True)
        draw_pill_left(
            draw, PAD + 14 + tw_time, title_y + 37, mp_t, mp_sz,
            move_pill_style[0], move_pill_style[1], move_pill_style[2], px=10, h=24, r=7
        )

    # ==================== 3. TOP 2 BOXES: PHE CHỊ CÁI vs PHE NGƯỜI CHƠI ====================
    def _draw_force_box(
        x: int,
        title: str,
        bg: Tuple[int, int, int, int],
        border: Tuple[int, int, int, int],
        title_col: Tuple[int, int, int],
        row_sp: Dict[str, Any],
        row_tot: Dict[str, Any],
    ) -> None:
        draw.rounded_rectangle([x, compare_y, x + half_w, compare_y + compare_h], radius=16, fill=bg, outline=border, width=2)
        draw_text(draw, (x + 18, compare_y + 12), title, 13, title_col, bold=True)
        draw.line([(x + 18, compare_y + 36), (x + half_w - 18, compare_y + 36)], fill=(36, 48, 68, 255), width=1)

        def _draw_row(ry: int, lbl: str, item: Dict[str, Any]) -> None:
            if item.get("row_style"):
                r_bg, r_bd = item["row_style"]
                draw.rounded_rectangle([x + 12, ry - 4, x + half_w - 12, ry + 32], radius=8, fill=r_bg, outline=r_bd, width=1)
            draw_text(draw, (x + 20, ry + 7), lbl, 12, (148, 163, 184), bold=True)
            lbl_col_w = 56
            pill_w = 0.0
            if item.get("pill"):
                ptxt, pfg, pbg, pbd = item["pill"]
                pill_w = draw_pill_right(draw, x + half_w - 18, ry + 2, ptxt, 11, pfg, pbg, pbd, px=9, h=23, r=6) + 10
            max_tw = max(80.0, half_w - 20 - lbl_col_w - 18 - pill_w)
            t_s, t_sz_r = fit_text(draw, item["text"], max_tw, 16, 12, bold=bool(item.get("bold", True)))
            draw_text(draw, (x + 20 + lbl_col_w, ry + 5), t_s, t_sz_r, item["fg"], bold=bool(item.get("bold", True)))

        _draw_row(compare_y + 48, "Chấp", row_sp)
        _draw_row(compare_y + 91, "Tổng", row_tot)

    _draw_force_box(
        PAD, "PHE CHỊ CÁI",
        (23, 21, 15, 255), (190, 155, 55, 255), (238, 210, 120),
        house_sp_item, house_tot_item
    )
    _draw_force_box(
        PAD + half_w + half_gap, "PHE NGƯỜI CHƠI",
        (14, 25, 41, 255), (56, 189, 248, 255), (125, 211, 252),
        player_sp_item, player_tot_item
    )

    # ==================== 4. SECTION 1: 4x4 HEATMAP DIRECTLY ====================
    if has_matrix:
        draw_text(draw, (PAD + 2, sec1_y + 3), "1. KỊCH BẢN LỜI / LỖ CỦA CHỊ CÁI", 15, (226, 232, 240), bold=True)
        leg_g, leg_r = "Xanh (+) Chị cái lời", "Đỏ (-) Chị cái lỗ"
        wg, wr = text_width(draw, leg_g, 13, False), text_width(draw, leg_r, 13, False)
        lx = W - PAD - wg - wr - 54
        draw.ellipse([lx, sec1_y + 7, lx + 10, sec1_y + 17], fill=(34, 197, 94, 255))
        draw_text(draw, (lx + 16, sec1_y + 4), leg_g, 13, (203, 213, 225), bold=False)
        lx2 = lx + 16 + wg + 22
        draw.ellipse([lx2, sec1_y + 7, lx2 + 10, sec1_y + 17], fill=(239, 68, 68, 255))
        draw_text(draw, (lx2 + 16, sec1_y + 4), leg_r, 13, (203, 213, 225), bold=False)

        draw.rounded_rectangle([PAD, table_y, W - PAD, table_y + table_h], radius=18, fill=(12, 18, 30, 255), outline=(30, 41, 59, 255), width=2)
        gx0 = PAD + in_pad
        iw = CW - in_pad * 2
        lbl_w = 216
        grid_x = gx0 + lbl_w + 14
        grid_w = iw - lbl_w - 14
        col_gap = 10
        col_count = len(col_ranges)
        col_w = (grid_w - col_gap * (col_count - 1)) / col_count

        if has_total_boxes:
            tp_y = table_y + top_pill_off
            tp_w = (grid_w - 12) / 2
            for idx, (rng_s, tv) in enumerate(total_boxes):
                px = grid_x + idx * (tp_w + 12)
                bg, bd, nc, tc = _box_palette(tv)
                draw.rounded_rectangle([px, tp_y, px + tp_w, tp_y + top_pill_h], radius=10, fill=bg, outline=bd, width=1)
                draw_text(draw, (px + tp_w / 2, tp_y + 15), f"Nếu tổng {rng_s} điểm", 12, tc, bold=False, anchor="mm")
                draw_text(draw, (px + tp_w / 2, tp_y + 35), fmt_house_pl_phrase(tv), 16, nc, bold=True, anchor="mm")

        ch_y = table_y + col_hdr_off
        draw_text(draw, (gx0 + 10, ch_y + 3), "KẾT QUẢ (CHỦ → KHÁCH)", 11, (148, 163, 184), bold=True)
        for j, cr in enumerate(col_ranges):
            draw_text(draw, (grid_x + j * (col_w + col_gap) + col_w / 2, ch_y + 10), cr, 17, (241, 245, 249), bold=True, anchor="mm")

        start_y = table_y + rows_off
        for i, rspec in enumerate(row_specs):
            ry = start_y + i * (cell_h + row_gap)
            draw.rounded_rectangle([gx0, ry, gx0 + lbl_w, ry + cell_h], radius=10, fill=(21, 31, 51, 255))
            l1, s1 = fit_text(draw, rspec["line1"], lbl_w - 24, 15, 12, bold=True)
            if rspec.get("line2"):
                draw_text(draw, (gx0 + 14, ry + 13), l1, s1, (241, 245, 249), bold=True)
                draw_text(draw, (gx0 + 14, ry + 38), rspec["line2"], 11, (148, 163, 184), bold=False)
            else:
                draw_text(draw, (gx0 + 14, ry + cell_h / 2), l1, s1, (241, 245, 249), bold=True, anchor="lm")

            for j in range(col_count):
                cell = norm_cells[i][j]
                cx = grid_x + j * (col_w + col_gap)
                is_d = (i, j) in dream_set
                is_n = (i, j) in night_set
                if not cell["valid"] or cell["disp"] is None:
                    draw.rounded_rectangle([cx, ry, cx + col_w, ry + cell_h], radius=10, fill=(19, 24, 36, 255))
                else:
                    oc = (250, 204, 21, 255) if (is_d or is_n) else None
                    draw.rounded_rectangle(
                        [cx, ry, cx + col_w, ry + cell_h],
                        radius=10,
                        fill=_heat_fill(cell["disp"], max_abs),
                        outline=oc,
                        width=3 if (is_d or is_n) else 1,
                    )
                    if is_d or is_n:
                        btxt = "CHỊ CÁI THÍCH" if is_d else "CHỊ CÁI SỢ"
                        bw_tag = text_width(draw, btxt, 10, True) + 14
                        tx0 = cx + (col_w - bw_tag) / 2
                        draw.rounded_rectangle([tx0, ry - 9, tx0 + bw_tag, ry + 9], radius=6, fill=(250, 204, 21, 255))
                        draw_text(draw, (cx + col_w / 2, ry), btxt, 10, (8, 12, 21), bold=True, anchor="mm")
                    n_txt, n_sz = fit_text(draw, cell["txt"], col_w - 14, 19, 15, bold=True)
                    draw_text(draw, (cx + col_w / 2, ry + cell_h / 2 + (4 if (is_d or is_n) else 0)), n_txt, n_sz, (255, 255, 255), bold=True, anchor="mm")

        if has_bottom_bars:
            by = table_y + bot_bar_off
            bw2 = (iw - 14) / 2
            for idx, (cond, bv) in enumerate(bottom_bars[:2]):
                bx_c = gx0 + idx * (bw2 + 14)
                bg, bd, nc, tc = _box_palette(bv)
                draw.rounded_rectangle([bx_c, by, bx_c + bw2, by + bot_bar_h], radius=11, fill=bg, outline=bd, width=1)
                c_t, c_sz = fit_text(draw, f"{cond}:", bw2 - 20, 13, 11, bold=False)
                draw_text(draw, (bx_c + bw2 / 2, by + 16), c_t, c_sz, tc, bold=False, anchor="mm")
                p_t, p_sz = fit_text(draw, fmt_house_pl_phrase(bv), bw2 - 20, 17, 14, bold=True)
                draw_text(draw, (bx_c + bw2 / 2, by + 37), p_t, p_sz, nc, bold=True, anchor="mm")

    # ==================== 5. SECTION 2: TỔNG QUAN THỊ TRƯỜNG LỆNH ====================
    if has_sec2:
        draw_text(draw, (PAD + 2, sec2_y + 3), "2. TỔNG QUAN THỊ TRƯỜNG LỆNH", 15, (125, 211, 252), bold=True)
        l_t1, l_t2 = "Bên trái (Chủ / Tài)", "Bên phải (Khách / Xỉu)"
        wl1, wl2 = text_width(draw, l_t1, 12, False), text_width(draw, l_t2, 12, False)
        llx = W - PAD - wl1 - wl2 - 50
        draw.rounded_rectangle([llx, sec2_y + 6, llx + 12, sec2_y + 16], radius=3, fill=(56, 189, 248, 255))
        draw_text(draw, (llx + 18, sec2_y + 4), l_t1, 12, (203, 213, 225), bold=False)
        llx2 = llx + 18 + wl1 + 18
        draw.rounded_rectangle([llx2, sec2_y + 6, llx2 + 12, sec2_y + 16], radius=3, fill=(245, 158, 11, 255))
        draw_text(draw, (llx2 + 18, sec2_y + 4), l_t2, 12, (203, 213, 225), bold=False)

        if has_pb_splits:
            draw.rounded_rectangle([PAD, splits_a_y, W - PAD, splits_a_y + splits_a_h], radius=16, fill=(14, 22, 38, 255), outline=(36, 54, 82, 255), width=2)
            draw_text(draw, (PAD + 18, splits_a_y + 13), "THỊ TRƯỜNG CHUNG", 12, (148, 163, 184), bold=True)
            sync_parts = []
            if anchor_sp_home is not None:
                sync_parts.append(f"{home_short} {fmt_signed_line(anchor_sp_home)}")
            if anchor_tot is not None:
                sync_parts.append(f"Tổng {anchor_tot:g}")
            sync_lbl = f"Mốc: {' · '.join(sync_parts)}" if sync_parts else ""
            if sync_lbl:
                draw_text(draw, (W - PAD - 18 - text_width(draw, sync_lbl, 12, False), splits_a_y + 13), sync_lbl, 12, (100, 116, 139), bold=False)

            cols_a = [
                {
                    "title": f"Kèo chấp ({home_short} {fmt_signed_line(anchor_sp_home)})" if anchor_sp_home is not None else "Kèo chấp",
                    "ll": home_short, "rl": away_short, "bets_l": pb_spd_bets, "money_l": pb_spd_money,
                },
                {
                    "title": f"Tổng điểm ({anchor_tot:g})" if anchor_tot is not None else "Tổng điểm",
                    "ll": "Tài", "rl": "Xỉu", "bets_l": pb_tot_bets, "money_l": pb_tot_money,
                },
            ]
            if pb_ml_bets is not None or pb_ml_money is not None:
                cols_a.append({
                    "title": "Thắng / Thua (ML)",
                    "ll": home_short, "rl": away_short, "bets_l": pb_ml_bets, "money_l": pb_ml_money,
                })

            c_gap = 24
            c_w = (CW - 36 - c_gap * (len(cols_a) - 1)) / len(cols_a)
            c_y = splits_a_y + 41
            for idx, col in enumerate(cols_a):
                cx = PAD + 18 + idx * (c_w + c_gap)
                ct, csz = fit_text(draw, col["title"], c_w, 14, 12, bold=True)
                draw_text(draw, (cx, c_y), ct, csz, (241, 245, 249), bold=True)

                by1 = c_y + 27
                bp = int(round(col["bets_l"])) if col["bets_l"] is not None else None
                ls1 = f"Vé · {col['ll']} {bp}%" if bp is not None else f"Vé · {col['ll']} —"
                rs1 = f"{100 - bp}% {col['rl']}" if bp is not None else f"— {col['rl']}"
                draw_text(draw, (cx, by1), ls1, 11, (186, 230, 253), bold=False)
                draw_text(draw, (cx + c_w - text_width(draw, rs1, 11, False), by1), rs1, 11, (253, 230, 138), bold=False)
                draw_dual_force_bar(draw, cx, by1 + 19, c_w, 10, bp, (96, 165, 250, 255), (251, 146, 60, 255))

                by2 = by1 + 47
                mpv = int(round(col["money_l"])) if col["money_l"] is not None else None
                ls2 = f"Tiền · {col['ll']} {mpv}%" if mpv is not None else f"Tiền · {col['ll']} —"
                rs2 = f"{100 - mpv}% {col['rl']}" if mpv is not None else f"— {col['rl']}"
                draw_text(draw, (cx, by2), ls2, 11, (125, 211, 252), bold=True)
                draw_text(draw, (cx + c_w - text_width(draw, rs2, 11, True), by2), rs2, 11, (252, 211, 77), bold=True)
                draw_dual_force_bar(draw, cx, by2 + 19, c_w, 10, mpv, (56, 189, 248, 255), (245, 158, 11, 255))

        if has_ex_bar and ex_spd_money is not None:
            draw.rounded_rectangle([PAD, splits_b_y, W - PAD, splits_b_y + splits_b_h], radius=16, fill=(17, 23, 38, 255), outline=(51, 65, 85, 255), width=1)
            draw_text(draw, (PAD + 18, splits_b_y + 12), "NHỊP TIỀN LỚN (CHẤP / ML)", 12, (238, 210, 120), bold=True)
            if vol_label:
                draw_text(draw, (W - PAD - 18 - text_width(draw, vol_label, 12, True), splits_b_y + 12), vol_label, 12, (203, 213, 225), bold=True)

            bx0, bw_full, bar_y = PAD + 18, CW - 36, splits_b_y + 39
            ex_l = int(round(ex_spd_money))
            l_ex = f"{home_short} {ex_l}%"
            r_ex = f"{100 - ex_l}% {away_short}"
            draw_text(draw, (bx0, bar_y), l_ex, 13, (125, 211, 252), bold=True)
            draw_text(draw, (bx0 + bw_full / 2, bar_y + 7), "Kèo chấp / Thắng-Thua (ML)", 11, (148, 163, 184), bold=False, anchor="mm")
            draw_text(draw, (bx0 + bw_full - text_width(draw, r_ex, 13, True), bar_y), r_ex, 13, (252, 211, 77), bold=True)
            draw_dual_force_bar(draw, bx0, bar_y + 23, bw_full, 13, ex_spd_money, (56, 189, 248, 255), (245, 158, 11, 255))

    # ==================== 6. OPTIONAL SECTION 3: LỆNH LỚN (BOTTOM ONLY WHEN PRESENT) ====================
    if has_whale_sec:
        draw_text(draw, (PAD + 2, sec3_y + 2), "3. DẤU VẾT LỆNH LỚN", 14, (238, 210, 120), bold=True)
        draw.rounded_rectangle([PAD, whale_box_y, W - PAD, whale_box_y + whale_box_h], radius=14, fill=(22, 29, 46, 255), outline=(180, 148, 52, 255), width=1)
        pw_w = draw_pill_left(draw, PAD + 16, whale_box_y + 18, "LỆNH LỚN", 11, (253, 230, 138), (69, 35, 10, 255), (245, 158, 11, 255), px=10, h=26, r=6)
        wt, wsz = fit_text(draw, whale_order_line, CW - pw_w - 50, 16, 13, bold=True)
        draw_text(draw, (PAD + 28 + pw_w, whale_box_y + 31), wt, wsz, (254, 243, 199), bold=True, anchor="lm")

    # ==================== 7. LEAD-IN CTA BAR & FOOTER ====================
    if has_model_card:
        draw.rounded_rectangle([PAD, cta_y, W - PAD, cta_y + cta_h], radius=13, fill=(20, 19, 13, 255), outline=(139, 115, 42, 255), width=1)
        draw_text(draw, (W / 2, cta_y + cta_h / 2), "Xem tiếp Thẻ 2/2 bên dưới: Mô hình 10.000 kịch bản & Góc nhìn đối kháng →", 14, (238, 210, 120), bold=True, anchor="mm")

    draw_text(draw, (PAD + 2, footer_y + 2), "Ước tính từ thị trường, không phải số liệu chính thức của nhà cái.", 12, (148, 163, 184), bold=False)
    draw_text(draw, (PAD + 2, footer_y + 22), f"{DOMAIN_TEXT} · Sir Handicap · Kịch bản nhà cái", 12, (100, 116, 139), bold=True)

    buf = io.BytesIO()
    img.convert("RGB").save(buf, format="PNG", optimize=True)

    # Meta summary for Telegram caption
    cap_shark_parts = []
    if sp_pick_side in ("HOME", "AWAY"):
        cap_shark_parts.append(f"{player_sp_item['text']} ({sp_pick_label})")
    if tot_pick_side:
        cap_shark_parts.append(f"{player_tot_item['text']} ({tot_pick_label})")

    meta = {
        "sport": sport,
        "sport_label": sport_lbl,
        "match_title": match_title,
        "league": str(match.get("league") or sport_lbl),
        "kickoff_vn": fmt_time_line_compact_vi(sport_lbl, match.get("kickoff_at"), None),
        "house_needs": " · ".join([x for x in (house_sp_text, house_tot_text) if x]),
        "shark_pick": " · ".join(cap_shark_parts),
        "whale_order": whale_order_line,
        "total_stake_usd": total_stake,
    }
    return buf.getvalue(), meta
