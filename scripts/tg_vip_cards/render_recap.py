"""
Pillow Squarified Treemap PNG renderer for Sir Handicap Daily Market Recap (Vietnamese) — v1.3.
- Fixes pregame mode header pill showing full-game stake instead of pre-game stake.
- Adds clean dedicated full-width Soccer layout (caps visible tiles at top 20 while keeping full daily totals).
"""
from __future__ import annotations

import io
import math
import os
import re
from datetime import datetime
from typing import Any, Dict, List, Optional, Tuple

from PIL import Image, ImageDraw

from render_card import (
    DOMAIN_TEXT,
    draw_text,
    fit_text,
    fmt_money_signed,
    fmt_money_unsigned,
    round_display_money,
    text_width,
)
from rules import format_team_short

VN_WEEKDAYS = {
    0: "THỨ HAI", 1: "THỨ BA", 2: "THỨ TƯ", 3: "THỨ NĂM",
    4: "THỨ SÁU", 5: "THỨ BẢY", 6: "CHỦ NHẬT",
}

SPORT_LABELS = {
    "NFL": "NFL",
    "NBA": "NBA",
    "SOCCER": "BÓNG ĐÁ",
}

SOCCER_SHORT_STRIP = re.compile(
    r"\b(FC|CF|SC|AC|AFC|SV|SK|FK|NK|VfL|VfB|FSV|SS|SSC|US|UD|SD|AD|CD|CE|RCD|KKS|SBV|MVV|KV|CFR|PFC|Calcio|Saudi Club|Club)\b",
    re.I,
)


def _safe_short_name(sport: str, raw: Any) -> str:
    sp = str(sport or "").upper()
    if sp == "SOCCER":
        s = str(raw or "").strip()
        s = SOCCER_SHORT_STRIP.sub("", s)
        s = re.sub(r"\b(1\.|04|05|07|1899|1907|1913|1921|1961|1969)\b", "", s)
        s = re.sub(r"\s+", " ", s).strip(" .,-")
        return s or str(raw or "")
    return format_team_short(sp, raw)


def _squarify_layout(
    items: List[Dict[str, Any]], x: float, y: float, w: float, h: float
) -> List[Tuple[Dict[str, Any], float, float, float, float]]:
    if not items or w <= 0 or h <= 0:
        return []
    total_w = sum(max(1e-6, float(it["weight"])) for it in items)
    area = w * h
    scaled = [{**it, "_area": max(1e-6, float(it["weight"])) / total_w * area} for it in items]

    def worst(row: List[Dict[str, Any]], side: float) -> float:
        if not row or side <= 0:
            return float("inf")
        s = sum(r["_area"] for r in row)
        if s <= 0:
            return float("inf")
        rmax = max(r["_area"] for r in row)
        rmin = min(r["_area"] for r in row)
        s2, side2 = s * s, side * side
        return max((side2 * rmax) / s2, s2 / (side2 * rmin))

    rects: List[Tuple[Dict[str, Any], float, float, float, float]] = []

    def layout_row(row: List[Dict[str, Any]], rx: float, ry: float, rw: float, rh: float) -> Tuple[float, float, float, float]:
        s = sum(r["_area"] for r in row)
        if rw >= rh:
            strip_w = s / rh if rh > 0 else 0.0
            cy = ry
            for r in row:
                ch = r["_area"] / strip_w if strip_w > 0 else 0.0
                rects.append((r, rx, cy, strip_w, ch))
                cy += ch
            return rx + strip_w, ry, max(0.0, rw - strip_w), rh
        strip_h = s / rw if rw > 0 else 0.0
        cx = rx
        for r in row:
            cw = r["_area"] / strip_h if strip_h > 0 else 0.0
            rects.append((r, cx, ry, cw, strip_h))
            cx += cw
        return rx, ry + strip_h, rw, max(0.0, rh - strip_h)

    rem = list(scaled)
    rx, ry, rw, rh = float(x), float(y), float(w), float(h)
    while rem:
        side = min(rw, rh)
        row = [rem[0]]
        idx = 1
        while idx < len(rem):
            cand = row + [rem[idx]]
            if worst(cand, side) <= worst(row, side):
                row = cand
                idx += 1
            else:
                break
        rx, ry, rw, rh = layout_row(row, rx, ry, rw, rh)
        rem = rem[idx:]
    return rects


def _tile_color(pl: float, scale_max: float) -> Tuple[int, int, int, int]:
    r = round_display_money(pl)
    if r == 0:
        return (44, 52, 66, 255)
    t = min(1.0, math.sqrt(abs(r) / max(scale_max, 1.0)))
    if r > 0:
        return (int(24 + (16 - 24) * t), int(88 + (185 - 88) * t), int(60 + (104 - 60) * t), 255)
    return (int(115 + (228 - 115) * t), int(32 + (38 - 32) * t), int(45 + (66 - 45) * t), 255)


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


def _game_stakes(item: Dict[str, Any]) -> Tuple[float, float, float]:
    base_stk = float(item.get("total_stake_usd") or 0)
    pre_stk = float(item.get("pregame_stake_usd") if item.get("pregame_stake_usd") is not None else base_stk)
    full_stk = float(item.get("full_stake_usd") if item.get("full_stake_usd") is not None else max(base_stk, pre_stk))
    ig_stk = float(item.get("ingame_stake_usd") if item.get("ingame_stake_usd") is not None else max(0.0, full_stk - pre_stk))
    return pre_stk, max(0.0, ig_stk), max(full_stk, pre_stk)


def _draw_tile(
    draw: ImageDraw.ImageDraw,
    item: Dict[str, Any],
    x: float,
    y: float,
    w: float,
    h: float,
    scale_max: float,
    is_full_mode: bool,
) -> None:
    gap = 4.0
    x0, y0 = x + gap / 2.0, y + gap / 2.0
    x1, y1 = x + w - gap / 2.0, y + h - gap / 2.0
    tw, th = x1 - x0, y1 - y0
    if tw < 12 or th < 12:
        return

    pl = float(item["realized_pl"])
    pre_stk, ig_stk, full_stk = _game_stakes(item)
    fill = _tile_color(pl, scale_max)
    rad = 10 if (tw >= 90 and th >= 75) else 6
    draw.rounded_rectangle([x0, y0, x1, y1], radius=rad, fill=fill, outline=(10, 14, 22, 255), width=1)

    show_badge = tw >= 82 and th >= 84
    badge_bottom = y0 + 6
    if show_badge:
        b_sz = 10 if tw >= 120 else 9
        b_txt = "FINAL"
        bw = int(text_width(draw, b_txt, b_sz, True)) + 12
        bh = 18 if tw >= 120 else 15
        bx0, by0 = x0 + 8, y0 + 8
        draw.rounded_rectangle([bx0, by0, bx0 + bw, by0 + bh], radius=4, fill=(241, 245, 249, 235))
        draw_text(draw, (bx0 + bw / 2.0, by0 + bh / 2.0), b_txt, b_sz, (12, 16, 26), bold=True, anchor="mm")
        badge_bottom = by0 + bh + 4

        vol_val = full_stk if is_full_mode else pre_stk
        if vol_val > 0 and tw >= 132:
            v_lbl = f"Tổng {fmt_money_unsigned(vol_val)}" if is_full_mode else f"Pre {fmt_money_unsigned(vol_val)}"
            v_sz = 10 if tw >= 165 else 9
            vw = int(text_width(draw, v_lbl, v_sz, True)) + 12
            if bx0 + bw + 8 + vw <= x1 - 8:
                vx0 = x1 - 8 - vw
                draw.rounded_rectangle([vx0, by0, vx0 + vw, by0 + bh], radius=4, fill=(8, 12, 21, 165))
                draw_text(draw, (vx0 + vw / 2.0, by0 + bh / 2.0), v_lbl, v_sz, (238, 210, 120), bold=True, anchor="mm")

    cx = (x0 + x1) / 2.0
    cy_top = badge_bottom if show_badge else (y0 + 4)
    avail_h = max(14.0, y1 - cy_top - 6)
    cy = cy_top + avail_h / 2.0
    pad_x = 12.0 if tw >= 120 else 6.0
    max_w = max(16.0, tw - pad_x * 2)

    sport = str(item.get("sport") or "").upper()
    is_soccer = sport == "SOCCER"
    home_code = str(item.get("home_code") or item.get("home_team") or "").upper()
    away_code = str(item.get("away_code") or item.get("away_team") or "").upper()
    home_short = _safe_short_name(sport, item.get("home_team"))
    away_short = _safe_short_name(sport, item.get("away_team"))

    if is_soccer:
        left_name, right_name = home_short, away_short
        left_code, right_code = home_code, away_code
        score_str = f"{item['home_score']}–{item['away_score']}" if (
            item.get("home_score") is not None and item.get("away_score") is not None
        ) else ""
    else:
        left_name, right_name = away_short, home_short
        left_code, right_code = away_code, home_code
        score_str = f"{item['away_score']}–{item['home_score']}" if (
            item.get("away_score") is not None and item.get("home_score") is not None
        ) else ""

    pl_str = fmt_money_signed(pl)
    vol_split_str = ""
    if pre_stk > 0 and ig_stk >= 1000:
        if is_full_mode:
            vol_split_str = f"Pre {fmt_money_unsigned(pre_stk)} · Live +{fmt_money_unsigned(ig_stk)}"
        else:
            vol_split_str = f"Live +{fmt_money_unsigned(ig_stk)} · Tổng {fmt_money_unsigned(full_stk)}"
    elif full_stk > 0:
        vol_split_str = f"Tổng tiền {fmt_money_unsigned(full_stk)}" if is_full_mode else f"Pre {fmt_money_unsigned(pre_stk)}"

    if tw >= 185 and th >= 145:
        use_two_line = (text_width(draw, f"{left_name}–{right_name}", 22, True) > max_w) and (th >= 175)
        pl_sz_start = 40 if (tw >= 260 and th >= 220) else 32
        pl_t, pl_sz = fit_text(draw, pl_str, max_w, pl_sz_start, 22, bold=True)

        show_vol_split = bool(vol_split_str) and (th >= 172)
        vs_t, vs_sz = fit_text(draw, vol_split_str, max_w, 12, 10, bold=False) if show_vol_split else ("", 10)
        t1_score_line = score_str
        if not show_vol_split and score_str and ig_stk >= 1000:
            t1_score_line = f"{score_str} · Live +{fmt_money_unsigned(ig_stk)}"
        t1_sc_t, t1_sc_sz = fit_text(draw, t1_score_line, max_w, 14, 11, bold=False) if t1_score_line else ("", 11)

        if use_two_line:
            n1, n1_sz = fit_text(draw, f"{left_name}–", max_w, 21, 15, bold=True)
            n2, n2_sz = fit_text(draw, right_name, max_w, 21, 15, bold=True)
            total_h = (n1_sz + n2_sz + 4) + 10 + pl_sz + (22 if score_str else 0) + (18 if show_vol_split else 0)
            y_cur = cy - total_h / 2.0
            draw_text(draw, (cx, y_cur + n1_sz / 2), n1, n1_sz, (248, 250, 252), bold=True, anchor="mm")
            y_cur += n1_sz + 3
            draw_text(draw, (cx, y_cur + n2_sz / 2), n2, n2_sz, (248, 250, 252), bold=True, anchor="mm")
            y_cur += n2_sz + 11
            draw_text(draw, (cx, y_cur + pl_sz / 2), pl_t, pl_sz, (255, 255, 255), bold=True, anchor="mm")
            y_cur += pl_sz + 8
            if score_str:
                draw_text(draw, (cx, y_cur + 7), t1_sc_t, t1_sc_sz, (226, 232, 240), bold=False, anchor="mm")
                y_cur += 20
            if show_vol_split:
                draw_text(draw, (cx, y_cur + 6), vs_t, vs_sz, (238, 226, 185), bold=False, anchor="mm")
        else:
            nm_t, nm_sz = fit_text(draw, f"{left_name}–{right_name}", max_w, 22, 15, bold=True)
            total_h = nm_sz + 10 + pl_sz + (22 if score_str else 0) + (18 if show_vol_split else 0)
            y_cur = cy - total_h / 2.0
            draw_text(draw, (cx, y_cur + nm_sz / 2), nm_t, nm_sz, (248, 250, 252), bold=True, anchor="mm")
            y_cur += nm_sz + 12
            draw_text(draw, (cx, y_cur + pl_sz / 2), pl_t, pl_sz, (255, 255, 255), bold=True, anchor="mm")
            y_cur += pl_sz + 8
            if score_str:
                draw_text(draw, (cx, y_cur + 7), t1_sc_t, t1_sc_sz, (226, 232, 240), bold=False, anchor="mm")
                y_cur += 21
            if show_vol_split:
                draw_text(draw, (cx, y_cur + 6), vs_t, vs_sz, (238, 226, 185), bold=False, anchor="mm")
        return

    if tw >= 105 and th >= 82:
        label_cand = f"{left_name}–{right_name}"
        if text_width(draw, label_cand, 15, True) > max_w:
            label_cand = f"{left_code}–{right_code}"
        nm_t, nm_sz = fit_text(draw, label_cand, max_w, 17, 12, bold=True)
        pl_t, pl_sz = fit_text(draw, pl_str, max_w, 24 if tw >= 145 else 20, 14, bold=True)

        vol_val = full_stk if is_full_mode else pre_stk
        if tw < 132 and score_str and ig_stk >= 1000 and is_full_mode:
            sub_line = f"{score_str} · Live +{fmt_money_unsigned(ig_stk)}"
        elif tw < 132 and vol_val > 0 and score_str:
            sub_line = f"{score_str} · {fmt_money_unsigned(vol_val)}"
        elif score_str and tw >= 132 and ig_stk >= 1000 and avail_h >= (nm_sz + pl_sz + 40):
            sub_line = f"{score_str} · Live +{fmt_money_unsigned(ig_stk)}"
        else:
            sub_line = score_str or (fmt_money_unsigned(vol_val) if vol_val > 0 else "")

        show_sub = bool(sub_line) and avail_h >= (nm_sz + pl_sz + 24)
        sub_t, sub_sz = fit_text(draw, sub_line, max_w, 12, 10, bold=False) if show_sub else ("", 10)
        total_h = nm_sz + 6 + pl_sz + (17 if show_sub else 0)
        y_cur = cy - total_h / 2.0
        draw_text(draw, (cx, y_cur + nm_sz / 2), nm_t, nm_sz, (241, 245, 249), bold=True, anchor="mm")
        y_cur += nm_sz + 7
        draw_text(draw, (cx, y_cur + pl_sz / 2), pl_t, pl_sz, (255, 255, 255), bold=True, anchor="mm")
        if show_sub:
            y_cur += pl_sz + 7
            draw_text(draw, (cx, y_cur + 5), sub_t, sub_sz, (226, 232, 240), bold=False, anchor="mm")
        return

    if tw >= 56 and th >= 44:
        nm_t, nm_sz = fit_text(draw, f"{left_code}–{right_code}", max_w, 12, 9, bold=True)
        pl_t, pl_sz = fit_text(draw, pl_str, max_w, 15, 10, bold=True)
        vol_val = full_stk if is_full_mode else pre_stk
        show_v = (vol_val > 0) and (th >= 72)
        total_h = nm_sz + 4 + pl_sz + (14 if show_v else 0)
        y_cur = cy - total_h / 2.0
        draw_text(draw, (cx, y_cur + nm_sz / 2), nm_t, nm_sz, (241, 245, 249), bold=True, anchor="mm")
        y_cur += nm_sz + 5
        draw_text(draw, (cx, y_cur + pl_sz / 2), pl_t, pl_sz, (255, 255, 255), bold=True, anchor="mm")
        if show_v:
            vt, vsz = fit_text(draw, fmt_money_unsigned(vol_val), max_w, 10, 8, bold=False)
            y_cur += pl_sz + 4
            draw_text(draw, (cx, y_cur + 4), vt, vsz, (238, 226, 185), bold=False, anchor="mm")
        return

    pl_t, pl_sz = fit_text(draw, pl_str, max_w, 11, 8, bold=True)
    draw_text(draw, (cx, cy), pl_t, pl_sz, (255, 255, 255), bold=True, anchor="mm")


def render_daily_recap_card_vi(
    games: List[Dict[str, Any]],
    recap_date_vn: datetime,
    logo_path: Optional[str] = None,
    mode: str = "pregame",
) -> Tuple[bytes, Dict[str, Any]]:
    if not games:
        raise ValueError("Cannot render daily recap with zero games.")

    is_full_mode = str(mode or "pregame").lower() == "full"

    total_pl = sum(float(g["realized_pl"]) for g in games)
    total_stake = sum(float(g.get("total_stake_usd") or 0) for g in games)
    total_pregame_stake = sum(_game_stakes(g)[0] for g in games)
    total_ingame_stake = sum(_game_stakes(g)[1] for g in games)
    total_full_stake = sum(_game_stakes(g)[2] for g in games)

    house_wins = sum(1 for g in games if round_display_money(float(g["realized_pl"])) > 0)
    house_losses = sum(1 for g in games if round_display_money(float(g["realized_pl"])) < 0)
    total_games = len(games)

    sport_order = ["NFL", "NBA", "SOCCER"]
    by_sport: Dict[str, List[Dict[str, Any]]] = {}
    for sp in sport_order:
        grp = [g for g in games if str(g.get("sport") or "").upper() == sp]
        if grp:
            by_sport[sp] = grp

    active_sports = list(by_sport.keys())
    is_soccer_only = active_sports == ["SOCCER"]
    sport_stats: Dict[str, Dict[str, Any]] = {}
    all_abs_pl = [abs(float(g["realized_pl"])) for g in games]
    scale_max = max([50_000.0] + all_abs_pl) if not is_soccer_only else max([10_000.0] + all_abs_pl)

    for sp, grp in by_sport.items():
        sp_pl = sum(float(g["realized_pl"]) for g in grp)
        sp_stake = sum(float(g.get("total_stake_usd") or 0) for g in grp)
        sp_pre = sum(_game_stakes(g)[0] for g in grp)
        sp_ig = sum(_game_stakes(g)[1] for g in grp)
        sp_full = sum(_game_stakes(g)[2] for g in grp)
        sp_wins = sum(1 for g in grp if round_display_money(float(g["realized_pl"])) > 0)

        sorted_grp = sorted(grp, key=lambda x: (-abs(float(x["realized_pl"])), -float(x.get("total_stake_usd") or 0)))
        display_grp = sorted_grp[:20] if (sp == "SOCCER" and len(sorted_grp) > 20) else sorted_grp

        raw_mags = [max(abs(float(g["realized_pl"])), float(g.get("total_stake_usd") or 0) * 0.12) for g in display_grp]
        median_mag = sorted(raw_mags)[len(raw_mags) // 2] if raw_mags else 1.0
        floor_w = max(median_mag * 0.35, 1.0)
        weighted = [{**g, "weight": math.pow(max(mag, floor_w), 0.78)} for g, mag in zip(display_grp, raw_mags)]

        sport_stats[sp] = {
            "games": weighted,
            "shown_count": len(display_grp),
            "pl": sp_pl,
            "stake": sp_stake,
            "pregame_stake": sp_pre,
            "ingame_stake": sp_ig,
            "full_stake": sp_full,
            "wins": sp_wins,
            "count": len(grp),
            "total_weight": sum(x["weight"] for x in weighted),
        }

    # ==================== CANVAS (1080 x 1350) ====================
    W, H = 1080, 1350
    PAD = 42
    CW = W - PAD * 2

    img = Image.new("RGBA", (W, H), (8, 11, 18, 255))
    glow = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    gdraw = ImageDraw.Draw(glow)
    for y in range(260):
        alpha = int(22 * (1.0 - y / 260.0))
        gdraw.line([(0, y), (W, y)], fill=(212, 175, 55, alpha))
    img = Image.alpha_composite(img, glow)
    draw = ImageDraw.Draw(img)

    draw.rounded_rectangle([14, 14, W - 14, H - 14], radius=28, outline=(36, 44, 60, 255), width=2)

    # ==================== 1. HEADER & HERO ====================
    wd_str = VN_WEEKDAYS.get(recap_date_vn.weekday(), "")
    date_str = recap_date_vn.strftime("%d/%m")
    mode_tag_upper = "CẢ TRẬN · GỒM IN-GAME" if is_full_mode else "TRƯỚC TRẬN"
    title_prefix = "KẾT QUẢ ƯỚC TÍNH BÓNG ĐÁ" if is_soccer_only else "KẾT QUẢ ƯỚC TÍNH NHÀ CÁI"
    eyebrow = f"{title_prefix} ({mode_tag_upper})  ·  {wd_str} {date_str}"
    ey_t, ey_sz = fit_text(draw, eyebrow, CW, 20, 14, bold=True)
    draw_text(draw, (W / 2.0, 50), ey_t, ey_sz, (226, 194, 108), bold=True, anchor="mm")

    tot_r = round_display_money(total_pl)
    if tot_r > 0:
        hero_txt = f"CHỊ CÁI LỜI {fmt_money_unsigned(tot_r)}"
        accent_color = (74, 222, 128)
    elif tot_r < 0:
        hero_txt = f"CHỊ CÁI LỖ {fmt_money_unsigned(tot_r)}"
        accent_color = (248, 113, 113)
    else:
        hero_txt = "CHỊ CÁI HÒA $0"
        accent_color = (203, 213, 225)

    hr_t, hr_sz = fit_text(draw, hero_txt, CW, 72, 46, bold=True)
    draw_text(draw, (W / 2.0, 112), hr_t, hr_sz, (248, 250, 252), bold=True, anchor="mm")

    # FIX v1.3: show Pre-game volume in pregame mode, Full volume in full mode
    win_pct = int(round((house_wins / total_games) * 100)) if total_games > 0 else 0
    pill_vol_val = total_full_stake if is_full_mode else total_pregame_stake
    pill_vol_lbl = f"Tổng tiền {fmt_money_unsigned(pill_vol_val)}" if is_full_mode else f"Tiền trước trận {fmt_money_unsigned(pill_vol_val)}"
    sub_pill = f"{house_wins}/{total_games} trận Chị cái lời ({win_pct}%)  ·  {pill_vol_lbl}"
    sp_t, sp_sz = fit_text(draw, sub_pill, CW - 40, 17, 13, bold=True)
    sp_w = int(text_width(draw, sp_t, sp_sz, True)) + 32
    sp_x = (W - sp_w) / 2.0
    draw.rounded_rectangle(
        [sp_x, 156, sp_x + sp_w, 190],
        radius=11,
        fill=(18, 26, 40, 255),
        outline=(accent_color[0], accent_color[1], accent_color[2], 140),
        width=1,
    )
    draw_text(draw, (W / 2.0, 173), sp_t, sp_sz, accent_color, bold=True, anchor="mm")

    ig_lbl = f"+{fmt_money_unsigned(total_ingame_stake)}" if total_ingame_stake >= 1000 else "$0"
    vol_note = (
        f"Khối lượng tiền giao dịch:   Pre-game {fmt_money_unsigned(total_pregame_stake)}"
        f"   ·   In-game {ig_lbl}"
        f"   ·   Cả trận {fmt_money_unsigned(total_full_stake)}"
    )
    vn_t, vn_sz = fit_text(draw, vol_note, CW, 15, 12, bold=True)
    draw_text(draw, (W / 2.0, 212), vn_t, vn_sz, (238, 210, 120), bold=True, anchor="mm")

    # ==================== 2. MAIN TREEMAP PANEL ====================
    panel_y = 236
    panel_h = 824
    draw.rounded_rectangle(
        [PAD, panel_y, W - PAD, panel_y + panel_h],
        radius=20,
        fill=(13, 18, 28, 255),
        outline=(30, 41, 59, 255),
        width=2,
    )

    inner_pad = 16
    tx0, ty0 = PAD + inner_pad, panel_y + inner_pad
    tw_all = CW - inner_pad * 2
    hdr_h = 34
    map_y = ty0 + hdr_h + 6
    map_h = panel_h - inner_pad * 2 - hdr_h - 6 - 52

    sport_boxes: List[Tuple[str, float, float]] = []
    if len(active_sports) == 1:
        sport_boxes.append((active_sports[0], float(tx0), float(tw_all)))
    else:
        col_gap = 14.0
        usable_w = tw_all - col_gap
        w0_raw = sport_stats[active_sports[0]]["total_weight"]
        w1_raw = sport_stats[active_sports[1]]["total_weight"]
        ratio0 = max(0.36, min(0.64, w0_raw / max(w0_raw + w1_raw, 1e-6)))
        w0 = usable_w * ratio0
        sport_boxes.append((active_sports[0], float(tx0), w0))
        sport_boxes.append((active_sports[1], float(tx0) + w0 + col_gap, usable_w - w0))

    for sp, sx, sw in sport_boxes:
        st = sport_stats[sp]
        sp_pl = st["pl"]
        pl_col = (74, 222, 128) if round_display_money(sp_pl) > 0 else (
            (248, 113, 113) if round_display_money(sp_pl) < 0 else (203, 213, 225)
        )
        sp_lbl = SPORT_LABELS.get(sp, sp)
        draw_text(draw, (sx + 4, ty0 + 16), sp_lbl, 19, (241, 245, 249), bold=True, anchor="lm")
        sp_w_txt = text_width(draw, sp_lbl, 19, True)
        pl_lbl = fmt_money_signed(sp_pl)
        draw_text(draw, (sx + 14 + sp_w_txt, ty0 + 16), pl_lbl, 19, pl_col, bold=True, anchor="lm")
        pl_w_txt = text_width(draw, pl_lbl, 19, True)

        sp_vol_disp = st["full_stake"] if is_full_mode else st["pregame_stake"]
        cap_note = f" (top {st['shown_count']})" if st["shown_count"] < st["count"] else ""
        cnt_lbl = f"· {st['wins']}/{st['count']} lời{cap_note} · {fmt_money_unsigned(sp_vol_disp)}"
        rem_hdr = sw - (24 + sp_w_txt + pl_w_txt)
        if rem_hdr >= 95:
            c_t, c_sz = fit_text(draw, cnt_lbl, rem_hdr, 14, 11, bold=False)
            draw_text(draw, (sx + 22 + sp_w_txt + pl_w_txt, ty0 + 16), c_t, c_sz, (148, 163, 184), bold=False, anchor="lm")

        rects = _squarify_layout(st["games"], sx, map_y, sw, map_h)
        for it, rx, ry, rw, rh in rects:
            _draw_tile(draw, it, rx, ry, rw, rh, scale_max, is_full_mode=is_full_mode)

    # ==================== 3. GRADIENT COLOR SCALE BAR ====================
    leg_y = map_y + map_h + 14
    bar_x0, bar_x1 = tx0 + 130, tx0 + tw_all - 130
    bar_w = max(160, int(bar_x1 - bar_x0))
    bar_h = 10

    draw_text(draw, (bar_x0 - 12, leg_y + 5), "← CHỊ CÁI LỖ", 12, (248, 113, 113), bold=True, anchor="rm")
    draw_text(draw, (bar_x1 + 12, leg_y + 5), "CHỊ CÁI LỜI →", 12, (74, 222, 128), bold=True, anchor="lm")

    mid_x = bar_w // 2
    for px in range(bar_w):
        if px < mid_x:
            t = 1.0 - (px / max(mid_x, 1))
            col = _tile_color(-scale_max * (t * t), scale_max)
        elif px == mid_x:
            col = (51, 65, 85, 255)
        else:
            t = (px - mid_x) / max(bar_w - mid_x, 1)
            col = _tile_color(scale_max * (t * t), scale_max)
        draw.line([(bar_x0 + px, leg_y), (bar_x0 + px, leg_y + bar_h)], fill=col)

    tick_hi = fmt_money_unsigned(scale_max)
    tick_mid = fmt_money_unsigned(scale_max * 0.25)
    tick_y = leg_y + 24
    draw_text(draw, (bar_x0, tick_y), f"-{tick_hi}", 11, (148, 163, 184), bold=False, anchor="lm")
    draw_text(draw, (bar_x0 + bar_w * 0.25, tick_y), f"-{tick_mid}", 11, (148, 163, 184), bold=False, anchor="mm")
    draw_text(draw, (bar_x0 + bar_w * 0.50, tick_y), "$0", 11, (203, 213, 225), bold=True, anchor="mm")
    draw_text(draw, (bar_x0 + bar_w * 0.75, tick_y), f"+{tick_mid}", 11, (148, 163, 184), bold=False, anchor="mm")
    draw_text(draw, (bar_x1, tick_y), f"+{tick_hi}", 11, (148, 163, 184), bold=False, anchor="rm")

    # ==================== 4. BOTTOM SUMMARY STRIP ====================
    sum_y = panel_y + panel_h + 20
    sum_h = 118
    draw.rounded_rectangle(
        [PAD, sum_y, W - PAD, sum_y + sum_h],
        radius=16,
        fill=(14, 20, 32, 255),
        outline=(30, 41, 59, 255),
        width=2,
    )

    cols_summary: List[Tuple[str, str, Tuple[int, int, int], str, str]] = []
    for sp in active_sports:
        st = sport_stats[sp]
        v = st["pl"]
        col = (74, 222, 128) if round_display_money(v) > 0 else (
            (248, 113, 113) if round_display_money(v) < 0 else (203, 213, 225)
        )
        sp_ig_txt = f"+{fmt_money_unsigned(st['ingame_stake'])}" if st["ingame_stake"] >= 1000 else "$0"
        vol_line = f"Pre {fmt_money_unsigned(st['pregame_stake'])} · Live {sp_ig_txt}"
        cols_summary.append((SPORT_LABELS.get(sp, sp), fmt_money_signed(v), col, f"{st['wins']}/{st['count']} trận lời", vol_line))

    if len(active_sports) == 1:
        cols_summary.append((
            "TỶ LỆ CHỊ CÁI LỜI",
            f"{win_pct}%",
            (74, 222, 128) if win_pct >= 50 else (248, 113, 113),
            f"{house_wins} lời · {house_losses} lỗ",
            f"{total_games} trận đã chốt",
        ))
        cols_summary.append((
            "TỔNG TIỀN GIAO DỊCH",
            fmt_money_unsigned(total_full_stake) if total_full_stake > 0 else "—",
            (238, 210, 120),
            f"Pre-game {fmt_money_unsigned(total_pregame_stake)}",
            f"In-game {ig_lbl}",
        ))
    else:
        cols_summary.append((
            "TỔNG NGÀY",
            fmt_money_signed(total_pl),
            (74, 222, 128) if tot_r > 0 else ((248, 113, 113) if tot_r < 0 else (203, 213, 225)),
            f"{house_wins} lời · {house_losses} lỗ",
            f"Pre {fmt_money_unsigned(total_pregame_stake)} · Live {ig_lbl}",
        ))

    cell_w = CW / len(cols_summary)
    for i, (lbl, val_str, col, sub1, sub2) in enumerate(cols_summary):
        cx = PAD + i * cell_w + cell_w / 2.0
        if i > 0:
            lx = PAD + i * cell_w
            draw.line([(lx, sum_y + 16), (lx, sum_y + sum_h - 16)], fill=(36, 48, 68, 255), width=1)
        draw_text(draw, (cx, sum_y + 20), lbl, 13, (148, 163, 184), bold=True, anchor="mm")
        vt, vsz = fit_text(draw, val_str, cell_w - 24, 32, 21, bold=True)
        draw_text(draw, (cx, sum_y + 52), vt, vsz, col, bold=True, anchor="mm")
        s1_t, s1_sz = fit_text(draw, sub1, cell_w - 20, 13, 11, bold=False)
        draw_text(draw, (cx, sum_y + 82), s1_t, s1_sz, (203, 213, 225), bold=False, anchor="mm")
        s2_t, s2_sz = fit_text(draw, sub2, cell_w - 20, 12, 10, bold=False)
        draw_text(draw, (cx, sum_y + 101), s2_t, s2_sz, (226, 194, 108), bold=False, anchor="mm")

    # ==================== 5. FOOTER ====================
    fy = sum_y + sum_h + 24
    logo_sz = 44
    brand_txt = f"SIR HANDICAP  ·  {DOMAIN_TEXT}"
    bt_w = text_width(draw, brand_txt, 18, True)
    has_logo = bool(logo_path and os.path.exists(logo_path))
    row_w = (logo_sz + 14 if has_logo else 0) + bt_w
    bx_start = (W - row_w) / 2.0
    if has_logo:
        _paste_rounded_logo(img, logo_path, (int(bx_start), fy), logo_sz, 10)
        draw_text(draw, (bx_start + logo_sz + 14, fy + logo_sz / 2.0), brand_txt, 18, (238, 210, 120), bold=True, anchor="lm")
    else:
        draw_text(draw, (W / 2.0, fy + 16), brand_txt, 18, (238, 210, 120), bold=True, anchor="mm")

    disc = (
        "Ước tính từ dòng tiền cả trận (bao gồm in-game), không phải số liệu chính thức của nhà cái."
        if is_full_mode
        else "Ước tính từ bản đồ dòng tiền trước trận, không phải số liệu chính thức của nhà cái."
    )
    dt, dsz = fit_text(draw, disc, CW, 14, 11, bold=False)
    draw_text(draw, (W / 2.0, fy + 64), dt, dsz, (100, 116, 139), bold=False, anchor="mm")

    buf = io.BytesIO()
    img.convert("RGB").save(buf, format="PNG", optimize=True)

    meta = {
        "mode": "full" if is_full_mode else "pregame",
        "date_str": date_str,
        "weekday_str": wd_str,
        "total_pl": total_pl,
        "total_stake": total_stake,
        "total_pregame_stake": total_pregame_stake,
        "total_ingame_stake": total_ingame_stake,
        "total_full_stake": total_full_stake,
        "house_wins": house_wins,
        "house_losses": house_losses,
        "total_games": total_games,
        "sport_stats": {
            sp: {
                "pl": st["pl"], "wins": st["wins"], "count": st["count"],
                "stake": st["stake"], "pregame_stake": st["pregame_stake"],
                "ingame_stake": st["ingame_stake"], "full_stake": st["full_stake"],
            }
            for sp, st in sport_stats.items()
        },
        "biggest_loss": min(games, key=lambda g: float(g["realized_pl"])),
        "biggest_win": max(games, key=lambda g: float(g["realized_pl"])),
    }
    return buf.getvalue(), meta
