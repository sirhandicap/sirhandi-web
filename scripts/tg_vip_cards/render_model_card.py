"""
Pillow 1080x1080 Square Card Renderer for Sir Handicap — Thẻ 2/2: Mô hình Dự báo (NBA).
Follows all Sir Handicap public-safe rules:
  - 1080x1080 square format (independent standalone card, paired with Thẻ 1/2 via Cách B: sendPhoto x2).
  - Vietnamese UI, VN timezone (Asia/Ho_Chi_Minh), Home vs Away order (Home LEFT, Away RIGHT).
  - ONLY Kèo chấp (no "Spread" word) & Tài / Xỉu (with cover % / Over-Under %). ZERO Moneyline, ZERO win %.
  - Plain Vietnamese margin phrasing: "<Đội> nhỉnh hơn X.X điểm" (zero thắng/thua).
  - Plain Vietnamese B2B phrasing: "<Đội>: Thi đấu 2 ngày liên tiếp".
  - Key Players & Absences: NAMES ONLY (zero minutes, zero projected stats).
  - ZERO internal rule/model/stability names.
  - Selling point: "Mô phỏng diễn biến trận đấu 10.000 lần để tìm ra kịch bản khả dĩ nhất."
"""
from __future__ import annotations

import io
import os
from datetime import datetime
from typing import Any, Dict, List, Optional, Tuple
from zoneinfo import ZoneInfo

from PIL import Image, ImageDraw, ImageFont

VN_TZ = ZoneInfo("Asia/Ho_Chi_Minh")
VN_WEEKDAYS = {
    0: "Thứ Hai", 1: "Thứ Ba", 2: "Thứ Tư", 3: "Thứ Năm",
    4: "Thứ Sáu", 5: "Thứ Bảy", 6: "Chủ Nhật",
}

SELLING_POINT_DEFAULT = "Mô phỏng diễn biến trận đấu 10.000 lần để tìm ra kịch bản khả dĩ nhất."
DISCLAIMER_DEFAULT = "Lưu ý: Nếu đội hình ra sân / vắng mặt thay đổi, điểm số của mô hình có thể bị ảnh hưởng. Hãy kiểm tra lại trước trận đấu."

_FONT_CANDIDATES = {
    "reg": [
        "/usr/share/fonts/truetype/lato/Lato-Regular.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        "/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf",
    ],
    "semi": [
        "/usr/share/fonts/truetype/lato/Lato-Semibold.ttf",
        "/usr/share/fonts/truetype/lato/Lato-Medium.ttf",
        "/usr/share/fonts/truetype/lato/Lato-Bold.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    ],
    "bold": [
        "/usr/share/fonts/truetype/lato/Lato-Bold.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        "/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf",
    ],
}

_FONT_CACHE: Dict[Tuple[str, int], ImageFont.FreeTypeFont] = {}


def _get_font(size: int, weight: str = "reg") -> ImageFont.FreeTypeFont:
    key = (weight, size)
    if key in _FONT_CACHE:
        return _FONT_CACHE[key]
    for path in _FONT_CANDIDATES.get(weight, _FONT_CANDIDATES["reg"]):
        if os.path.exists(path):
            f = ImageFont.truetype(path, size)
            _FONT_CACHE[key] = f
            return f
    f = ImageFont.load_default()
    _FONT_CACHE[key] = f
    return f


def _tw(draw: ImageDraw.ImageDraw, txt: str, fnt: ImageFont.ImageFont) -> float:
    b = draw.textbbox((0, 0), txt, font=fnt)
    return float(b[2] - b[0])


def _th(draw: ImageDraw.ImageDraw, txt: str, fnt: ImageFont.ImageFont) -> float:
    b = draw.textbbox((0, 0), txt, font=fnt)
    return float(b[3] - b[1])


def _fit(draw: ImageDraw.ImageDraw, txt: str, max_w: float, start_sz: int, min_sz: int, weight: str = "bold") -> Tuple[str, ImageFont.ImageFont]:
    for sz in range(start_sz, min_sz - 1, -1):
        f = _get_font(sz, weight)
        if _tw(draw, txt, f) <= max_w:
            return txt, f
    f = _get_font(min_sz, weight)
    t = txt
    while len(t) > 4 and _tw(draw, t + "…", f) > max_w:
        t = t[:-1]
    return (t.rstrip() + "…") if t != txt else t, f


def _rrect(draw: ImageDraw.ImageDraw, box: List[float], r: int, fill: Tuple[int, ...], outline: Optional[Tuple[int, ...]] = None, width: int = 1) -> None:
    draw.rounded_rectangle(box, radius=r, fill=fill, outline=outline, width=width)


def _pill(draw: ImageDraw.ImageDraw, x: float, y: float, txt: str, sz: int, fg: Tuple[int, ...], bg: Tuple[int, ...], border: Optional[Tuple[int, ...]] = None, weight: str = "bold", px: int = 14, py: int = 5, r: int = 8) -> Tuple[float, float]:
    f = _get_font(sz, weight)
    w = _tw(draw, txt, f) + px * 2
    h = _th(draw, txt, f) + py * 2 + 4
    _rrect(draw, [x, y, x + w, y + h], r, bg, outline=border, width=1 if border else 0)
    draw.text((x + w / 2.0, y + h / 2.0), txt, font=f, fill=fg, anchor="mm")
    return w, h


def _wrap_lines(draw: ImageDraw.ImageDraw, text: str, fnt: ImageFont.ImageFont, max_w: float, first_indent_px: float = 0.0, max_lines: int = 3) -> List[str]:
    words = str(text or "").split()
    lines: List[str] = []
    cur = ""
    for w in words:
        cand = (cur + " " + w).strip()
        lim = max_w - (first_indent_px if len(lines) == 0 else 0.0)
        if _tw(draw, cand, fnt) <= lim:
            cur = cand
        else:
            if cur:
                lines.append(cur)
            cur = w
    if cur:
        lines.append(cur)
    if len(lines) > max_lines:
        lines = lines[:max_lines]
        last = lines[-1]
        while len(last) > 4 and _tw(draw, last + "…", fnt) > max_w:
            last = last[:-1]
        lines[-1] = last.rstrip(" ,.;:-") + "…"
    return lines


def _draw_labeled_para(
    draw: ImageDraw.ImageDraw,
    x: float,
    y: float,
    label: str,
    body: str,
    f_lbl: ImageFont.ImageFont,
    f_body: ImageFont.ImageFont,
    col_lbl: Tuple[int, ...],
    col_body: Tuple[int, ...],
    max_w: float,
    line_h: int = 25,
    max_lines: int = 3,
) -> float:
    lbl_w = _tw(draw, label + " ", f_lbl)
    lines = _wrap_lines(draw, body, f_body, max_w, first_indent_px=lbl_w, max_lines=max_lines)
    draw.text((x, y), label, font=f_lbl, fill=col_lbl)
    if lines:
        draw.text((x + lbl_w, y), lines[0], font=f_body, fill=col_body)
        for i, ln in enumerate(lines[1:], 1):
            draw.text((x, y + i * line_h), ln, font=f_body, fill=col_body)
    return y + max(1, len(lines)) * line_h


def _fmt_vn_kickoff(kickoff_iso: Optional[str], slate_date: str) -> str:
    if kickoff_iso:
        try:
            s = str(kickoff_iso).strip().replace("Z", "+00:00")
            dt = datetime.fromisoformat(s).astimezone(VN_TZ)
            wd = VN_WEEKDAYS.get(dt.weekday(), "")
            return f"{wd} {dt.strftime('%d/%m · %H:%M')} giờ VN"
        except Exception:
            pass
    try:
        d = datetime.strptime(str(slate_date)[:10], "%Y-%m-%d")
        return f"Ngày {d.strftime('%d/%m')} (ET)"
    except Exception:
        return str(slate_date or "")


def _fmt_margin_sentence(home_full: str, away_full: str, margin_home: float) -> str:
    m = round(float(margin_home), 1)
    if abs(m) < 0.05:
        return "Hai đội cân bằng điểm số"
    if m > 0:
        return f"{home_full} nhỉnh hơn {m:.1f} điểm"
    return f"{away_full} nhỉnh hơn {abs(m):.1f} điểm"


def _fmt_market_spread_sentence(home_full: str, away_full: str, mkt_spd_home: Optional[float]) -> str:
    if mkt_spd_home is None:
        return "Đang cập nhật kèo thị trường"
    s = round(float(mkt_spd_home), 1)
    if abs(s) < 0.05:
        return "Kèo thị trường: Đồng banh (0)"
    if s < 0:
        return f"Kèo thị trường: {home_full} -{abs(s):g}"
    return f"Kèo thị trường: {away_full} -{abs(s):g}"


def render_model_card_vi(
    card_data: Dict[str, Any],
    stage_label: str = "T-120",
    domain_text: str = "sirhandi-web.vercel.app",
) -> bytes:
    """
    Renders a crisp 1080x1080 PNG for Thẻ 2/2 (Mô hình Dự báo — NBA).
    """
    W, H = 1080, 1080
    PAD = 38
    CW = W - PAD * 2

    img = Image.new("RGBA", (W, H), (8, 11, 18, 255))
    glow = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    gdraw = ImageDraw.Draw(glow)
    for gy in range(240):
        alpha = int(20 * (1.0 - gy / 240.0))
        gdraw.line([(0, gy), (W, gy)], fill=(212, 175, 55, alpha))
    img = Image.alpha_composite(img, glow)
    draw = ImageDraw.Draw(img)
    _rrect(draw, [14, 14, W - 14, H - 14], 28, (10, 14, 22, 255), outline=(38, 48, 66, 255), width=2)

    home_full = str(card_data.get("home_full") or card_data.get("home_code") or "Home")
    away_full = str(card_data.get("away_full") or card_data.get("away_code") or "Away")
    proj_home = float(card_data.get("proj_home") or 0)
    proj_away = float(card_data.get("proj_away") or 0)
    model_total = float(card_data.get("model_total") or (proj_home + proj_away))
    margin_home = float(card_data.get("margin_home") or (proj_home - proj_away))

    mkt_spd = card_data.get("market_spread_home")
    mkt_tot = card_data.get("market_total")
    spd_lean_team = card_data.get("spread_lean_team")
    spd_edge = card_data.get("spread_edge_pts")
    spd_prob = card_data.get("spread_cover_prob")
    tot_lean_side = card_data.get("total_lean_side")
    tot_edge = card_data.get("total_edge_pts")
    tot_prob = card_data.get("total_prob")

    b2b_teams: List[str] = list(card_data.get("b2b_teams") or [])
    kp = card_data.get("key_players") or {}
    ab = card_data.get("absences") or {}
    tact = card_data.get("tactical_notes") or {}

    selling_point = str(card_data.get("selling_point") or SELLING_POINT_DEFAULT)
    disclaimer = str(card_data.get("disclaimer") or DISCLAIMER_DEFAULT)
    ko_txt = _fmt_vn_kickoff(card_data.get("kickoff_at"), str(card_data.get("slate_date") or ""))

    # ==================== 1. HEADER ====================
    y = 36
    tag_lbl = f"THẺ 2/2 · MÔ HÌNH DỰ BÁO ({stage_label})" if stage_label else "THẺ 2/2 · MÔ HÌNH DỰ BÁO"
    w_tag, _ = _pill(draw, PAD, y, tag_lbl, 14, (238, 210, 120), (34, 28, 14, 255), (212, 175, 55, 170), px=13, py=5)
    _pill(draw, PAD + w_tag + 10, y, ko_txt, 14, (203, 213, 225), (20, 28, 42, 255), (51, 65, 85, 255), weight="semi", px=13, py=5)

    if b2b_teams:
        b2b_txt = (
            f"{b2b_teams[0]}: Thi đấu 2 ngày liên tiếp"
            if len(b2b_teams) == 1
            else "Cả 2 đội thi đấu 2 ngày liên tiếp"
        )
        b2b_t, b2b_f = _fit(draw, b2b_txt, 330, 14, 11, "bold")
        bw_b = _tw(draw, b2b_t, b2b_f) + 24
        bh_b = _th(draw, b2b_t, b2b_f) + 14
        _rrect(draw, [W - PAD - bw_b, y, W - PAD, y + bh_b], 8, (67, 36, 16, 255), outline=(194, 65, 12, 255), width=1)
        draw.text((W - PAD - bw_b / 2.0, y + bh_b / 2.0), b2b_t, font=b2b_f, fill=(253, 186, 116), anchor="mm")

    y += 48
    title_t, title_f = _fit(draw, f"{home_full} vs {away_full}", CW, 40, 26, "bold")
    draw.text((PAD, y), title_t, font=title_f, fill=(255, 255, 255))

    y += 52
    sp_t, sp_f = _fit(draw, selling_point, CW, 19, 14, "semi")
    draw.text((PAD, y), sp_t, font=sp_f, fill=(238, 210, 120))

    # ==================== 2. HERO SCORE STRIP ====================
    y += 40
    hy_h = 136
    _rrect(draw, [PAD, y, W - PAD, y + hy_h], 20, (14, 20, 32, 255), outline=(212, 175, 55, 170), width=2)

    h_lbl, h_f = _fit(draw, f"{home_full.upper()} (Chủ nhà)", 295, 14, 11, "bold")
    draw.text((PAD + 38, y + 26), h_lbl, font=h_f, fill=(148, 163, 184))
    draw.text((PAD + 38, y + 54), f"{proj_home:.1f}", font=_get_font(54, "bold"), fill=(255, 255, 255))

    a_lbl, a_f = _fit(draw, f"{away_full.upper()} (Khách)", 295, 14, 11, "bold")
    draw.text((W - PAD - 38, y + 26), a_lbl, font=a_f, fill=(148, 163, 184), anchor="rt")
    draw.text((W - PAD - 38, y + 54), f"{proj_away:.1f}", font=_get_font(54, "bold"), fill=(226, 232, 240), anchor="rt")

    draw.text((W / 2.0, y + 30), f"TỈ SỐ KỲ VỌNG  ·  TỔNG {model_total:.1f}", font=_get_font(15, "bold"), fill=(148, 163, 184), anchor="mm")
    margin_sent = _fmt_margin_sentence(home_full, away_full, margin_home)
    ms_t, ms_f = _fit(draw, margin_sent, 440, 27, 18, "bold")
    draw.text((W / 2.0, y + 80), ms_t, font=ms_f, fill=(238, 210, 120), anchor="mm")

    # ==================== 3. TWO MARKET CARDS: KÈO CHẤP & TÀI / XỈU ====================
    y += hy_h + 18
    th_t = 134
    gap = 16
    tile_w = (CW - gap) // 2

    # Card Left: Kèo chấp
    x1 = PAD
    _rrect(draw, [x1, y, x1 + tile_w, y + th_t], 18, (11, 26, 26, 255), outline=(34, 197, 94, 160), width=2)
    draw.text((x1 + 22, y + 18), "KÈO CHẤP", font=_get_font(16, "bold"), fill=(148, 163, 184))
    if spd_lean_team and spd_prob is not None:
        cov_txt, cov_f = _fit(draw, f"{spd_lean_team} cover chấp {float(spd_prob):.1f}%", tile_w - 145, 15, 11, "bold")
        draw.text((x1 + tile_w - 22, y + 19), cov_txt, font=cov_f, fill=(134, 239, 172), anchor="rt")
        lean_txt = f"{spd_lean_team} có lợi thế (+{float(spd_edge or 0):.1f} điểm)"
    else:
        lean_txt = margin_sent

    mkt_s_t, mkt_s_f = _fit(draw, _fmt_market_spread_sentence(home_full, away_full, mkt_spd), tile_w - 44, 17, 13, "reg")
    draw.text((x1 + 22, y + 52), mkt_s_t, font=mkt_s_f, fill=(203, 213, 225))

    lt_t, lt_f = _fit(draw, lean_txt, tile_w - 44, 23, 16, "bold")
    draw.text((x1 + 22, y + 86), lt_t, font=lt_f, fill=(74, 222, 128))

    # Card Right: Tài / Xỉu
    x2 = x1 + tile_w + gap
    _rrect(draw, [x2, y, x2 + tile_w, y + th_t], 18, (12, 21, 38, 255), outline=(59, 130, 246, 160), width=2)
    draw.text((x2 + 22, y + 18), "TÀI / XỈU", font=_get_font(16, "bold"), fill=(148, 163, 184))
    if tot_lean_side and tot_prob is not None:
        side_disp = "Over" if str(tot_lean_side).upper() == "OVER" else "Under"
        draw.text((x2 + tile_w - 22, y + 18), f"{side_disp} {float(tot_prob):.1f}%", font=_get_font(17, "bold"), fill=(147, 197, 253), anchor="rt")
        t_lean_txt = f"{side_disp} có lợi thế (+{float(tot_edge or 0):.1f} điểm)"
    else:
        t_lean_txt = f"Tổng dự kiến {model_total:.1f} điểm"

    mkt_t_str = f"Kèo thị trường: {float(mkt_tot):g} điểm" if mkt_tot is not None else "Đang cập nhật kèo Tài / Xỉu"
    draw.text((x2 + 22, y + 52), mkt_t_str, font=_get_font(17, "reg"), fill=(203, 213, 225))

    tl_t, tl_f = _fit(draw, t_lean_txt, tile_w - 44, 24, 16, "bold")
    draw.text((x2 + 22, y + 86), tl_t, font=tl_f, fill=(96, 165, 250))

    # ==================== 4. TACTICAL & MATCHUP ANALYSIS BOX ====================
    y += th_t + 18
    ana_h = 354
    _rrect(draw, [PAD, y, W - PAD, y + ana_h], 18, (14, 20, 32, 255), outline=(212, 175, 55, 130), width=2)
    draw.text((PAD + 24, y + 18), "GÓC NHÌN ĐỐI KHÁNG & CHIẾN THUẬT", font=_get_font(16, "bold"), fill=(238, 210, 120))

    bullets: List[Tuple[str, str, Tuple[int, int, int]]] = []
    if tact.get("matchup_line"):
        bullets.append(("Đối kháng & Thể hình:", str(tact["matchup_line"]), (74, 222, 128)))
    if tact.get("pace_line"):
        bullets.append(("Chiến thuật & Nhịp độ:", str(tact["pace_line"]), (147, 197, 253)))
    if tact.get("counter_risk"):
        bullets.append(("Rủi ro ngược:", str(tact["counter_risk"]), (251, 146, 60)))

    if not bullets:
        bullets.append((
            "Bối cảnh trận đấu:",
            f"Dự báo dựa trên đối chiếu nhân sự xuất phát, sức mạnh xoay tua và kịch bản {margin_sent.lower()} với tổng {model_total:.1f} điểm.",
            (203, 213, 225),
        ))

    ay = y + 52
    f_tl = _get_font(17, "bold")
    f_tb = _get_font(17, "reg")
    for idx_b, (lbl, body, lcol) in enumerate(bullets):
        if idx_b > 0:
            draw.line([(PAD + 24, ay - 9), (W - PAD - 24, ay - 9)], fill=(30, 41, 59, 255), width=1)
        ay = _draw_labeled_para(draw, PAD + 24, ay, lbl, body, f_tl, f_tb, lcol, (226, 232, 240), CW - 48, line_h=25, max_lines=3) + 18

    # ==================== 5. ROSTER STRIP (NAMES ONLY — ZERO MINUTES/STATS) ====================
    y += ana_h + 18
    rc_h = 128
    rc_w = (CW - 16) // 2
    home_kp = ", ".join(kp.get("home") or []) or "Đang cập nhật"
    away_kp = ", ".join(kp.get("away") or []) or "Đang cập nhật"
    home_ab = ", ".join(ab.get("home") or []) or "Không có vắng mặt đáng kể"
    away_ab = ", ".join(ab.get("away") or []) or "Không có vắng mặt đáng kể"

    for ci, (tname, leaders, outs) in enumerate([
        (f"{home_full.upper()} (Chủ nhà)", home_kp, home_ab),
        (f"{away_full.upper()} (Khách)", away_kp, away_ab),
    ]):
        rx = PAD + ci * (rc_w + 16)
        _rrect(draw, [rx, y, rx + rc_w, y + rc_h], 16, (12, 18, 30, 255), outline=(36, 48, 68, 255), width=2)
        tn_t, tn_f = _fit(draw, tname, rc_w - 40, 15, 11, "bold")
        draw.text((rx + 20, y + 14), tn_t, font=tn_f, fill=(248, 250, 252))
        draw.line([(rx + 20, y + 40), (rx + rc_w - 20, y + 40)], fill=(28, 38, 54, 255), width=1)

        draw.text((rx + 20, y + 52), "Trụ cột:", font=_get_font(15, "bold"), fill=(74, 222, 128))
        ld_t, ld_f = _fit(draw, leaders, rc_w - 108, 14, 11, "reg")
        draw.text((rx + 88, y + 53), ld_t, font=ld_f, fill=(226, 232, 240))

        draw.text((rx + 20, y + 86), "Vắng:", font=_get_font(15, "bold"), fill=(248, 113, 113))
        ou_t, ou_f = _fit(draw, outs, rc_w - 96, 14, 11, "reg")
        draw.text((rx + 74, y + 87), ou_t, font=ou_f, fill=(203, 213, 225))

    # ==================== 6. FOOTER & DISCLAIMER ====================
    disc_t, disc_f = _fit(draw, disclaimer, CW, 14, 11, "semi")
    draw.text((W / 2.0, H - 56), disc_t, font=disc_f, fill=(148, 163, 184), anchor="mm")
    draw.text((W / 2.0, H - 28), f"SIR HANDICAP  ·  {domain_text}  ·  Báo cáo độc quyền VIP", font=_get_font(14, "bold"), fill=(226, 194, 108), anchor="mm")

    buf = io.BytesIO()
    img.convert("RGB").save(buf, format="PNG", optimize=True)
    return buf.getvalue()


def build_model_caption_vi(
    card_data: Dict[str, Any],
    stage_label: str = "T-120",
    v281_verdict: Optional[Dict[str, Any]] = None,
    mins_to_ko: Optional[int] = None,
) -> str:
    home_full = str(card_data.get("home_full") or card_data.get("home_code") or "")
    away_full = str(card_data.get("away_full") or card_data.get("away_code") or "")
    proj_home = float(card_data.get("proj_home") or 0)
    proj_away = float(card_data.get("proj_away") or 0)
    model_total = float(card_data.get("model_total") or 0)
    margin_sent = _fmt_margin_sentence(home_full, away_full, float(card_data.get("margin_home") or 0))
    ko_txt = _fmt_vn_kickoff(card_data.get("kickoff_at"), str(card_data.get("slate_date") or ""))

    lines = [
        f"🏀 <b>THẺ 2/2 · MÔ HÌNH 10.000 KỊCH BẢN ({stage_label})</b>",
        f"<b>{home_full} vs {away_full}</b> · {ko_txt}",
        f"📊 Tỉ số kỳ vọng: <b>{proj_home:.1f} – {proj_away:.1f}</b> (Tổng <b>{model_total:.1f}</b> · {margin_sent})",
    ]

    footer_lines: List[str] = []
    if isinstance(v281_verdict, dict) and v281_verdict.get("valid"):
        try:
            from v281_filter import format_v281_card2_footer
            footer_lines = format_v281_card2_footer(
                v281_verdict,
                stage_label=stage_label,
                mins_to_ko=mins_to_ko,
            )
        except Exception:
            footer_lines = []

    if footer_lines:
        lines.append("🔒 Sir Handicap · sirhandi-web.vercel.app")
        lines.extend(footer_lines)
    else:
        if card_data.get("spread_lean_team") and card_data.get("spread_cover_prob") is not None:
            lines.append(
                f"• Kèo chấp: <b>{card_data['spread_lean_team']} có lợi thế (+{float(card_data.get('spread_edge_pts') or 0):.1f}đ)</b>"
            )
        if card_data.get("total_lean_side") and card_data.get("total_prob") is not None:
            side = "Tài" if str(card_data["total_lean_side"]).upper() == "OVER" else "Xỉu"
            lines.append(
                f"• Tài / Xỉu: <b>{side} có lợi thế (+{float(card_data.get('total_edge_pts') or 0):.1f}đ)</b>"
            )
        lines.append("")
        lines.append("🔒 Sir Handicap · sirhandi-web.vercel.app")

    return "\n".join(lines)[:1010]
