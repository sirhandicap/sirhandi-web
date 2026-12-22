"""
Phase 1 Automated Soccer Grader & CLV Auditor (Betfair + Pinnacle).
Runs via GitHub Actions every 2 hours (0 OddsPapi credits — uses free ESPN Scoreboard API).
What it does:
  1. Finds finished `soccer_fixtures` (kickoff_at <= now - 115 min) missing from `soccer_results`.
  2. Fetches regulation 90-minute scores from ESPN (explicitly excluding extra-time / penalty shootout goals).
  3. Computes:
       - Power no-vig 1X2 Brier score for Betfair closing vs Pinnacle closing.
       - CLV (%) for every significant pregame slice (|delta_vol| >= €2,000, BACK_DRIVEN or LAY_DRIVEN)
         comparing entry Betfair implied prob vs Pinnacle closing no-vig prob.
  4. Saves results to `public.soccer_results` & updates `soccer_fixtures.status = 'FINISHED'`.
  5. Prunes raw `soccer_bf_snapshots` older than 30 days (keeps fixtures & results indefinitely for 90+ day audit).
"""
from __future__ import annotations

import argparse
import math
import os
import sys
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple

import requests

from daily_recap import (
    ESPN_SOCCER_FALLBACK_LEAGUES,
    parse_iso_utc,
    soccer_team_sim,
    supabase_headers,
)
from dispatch import env_str


def power_novig_probs(odds_list: List[float]) -> Optional[List[float]]:
    """Power-method vig removal: finds k >= 1 such that sum((1/o_i)^k) = 1."""
    if not odds_list or any(o is None or o <= 1.0 for o in odds_list):
        return None
    qs = [1.0 / float(o) for o in odds_list]
    s = sum(qs)
    if s <= 1.0:
        return [q / s for q in qs]
    lo, hi = 1.0, 5.0
    for _ in range(40):
        mid = 0.5 * (lo + hi)
        if sum(q ** mid for q in qs) > 1.0:
            lo = mid
        else:
            hi = mid
    k = 0.5 * (lo + hi)
    ps = [q ** k for q in qs]
    tot = sum(ps)
    return [p / tot for p in ps] if tot > 0 else None


def calc_brier_1x2(probs: Optional[List[float]], home_g: int, away_g: int) -> Optional[float]:
    if not probs or len(probs) != 3:
        return None
    actual = [
        1.0 if home_g > away_g else 0.0,
        1.0 if home_g == away_g else 0.0,
        1.0 if home_g < away_g else 0.0,
    ]
    return round(sum((p - y) ** 2 for p, y in zip(probs, actual)), 4)


def _extract_90min_score(comp: Dict[str, Any], home_c: Dict[str, Any], away_c: Dict[str, Any]) -> Tuple[Optional[int], Optional[int], Optional[int], Optional[int]]:
    """
    Returns (home_90, away_90, ht_home, ht_away).
    Excludes extra-time / penalty shootout goals when linescores or details indicate AET/PEN.
    """
    try:
        ft_h = int(float(home_c.get("score")))
        ft_a = int(float(away_c.get("score")))
    except (TypeError, ValueError):
        return None, None, None, None

    st_type = (comp.get("status") or {}).get("type") or {}
    short_det = str(st_type.get("shortDetail") or st_type.get("detail") or "").upper()
    is_aet_or_pen = any(tok in short_det for tok in ("AET", "PEN", "ET", "SO"))

    ht_h: Optional[int] = None
    ht_a: Optional[int] = None
    ls_h = home_c.get("linescores") or []
    ls_a = away_c.get("linescores") or []
    if len(ls_h) >= 1 and len(ls_a) >= 1:
        try:
            ht_h = int(float(ls_h[0].get("value")))
            ht_a = int(float(ls_a[0].get("value")))
        except (TypeError, ValueError):
            ht_h = ht_a = None

    if is_aet_or_pen and len(ls_h) >= 2 and len(ls_a) >= 2:
        try:
            g90_h = int(float(ls_h[0].get("value"))) + int(float(ls_h[1].get("value")))
            g90_a = int(float(ls_a[0].get("value"))) + int(float(ls_a[1].get("value")))
            return g90_h, g90_a, ht_h, ht_a
        except (TypeError, ValueError):
            pass

    return ft_h, ft_a, ht_h, ht_a


def fetch_espn_soccer_90(dates_yyyymmdd: List[str], fallback_leagues: bool = False) -> List[Dict[str, Any]]:
    urls = ["https://site.api.espn.com/apis/site/v2/sports/soccer/all/scoreboard"]
    if fallback_leagues:
        urls = [f"https://site.api.espn.com/apis/site/v2/sports/soccer/{lg}/scoreboard" for lg in ESPN_SOCCER_FALLBACK_LEAGUES]

    out: List[Dict[str, Any]] = []
    seen = set()
    for url in urls:
        for d in dict.fromkeys(dates_yyyymmdd):
            try:
                r = requests.get(url, params={"dates": d, "limit": "500"}, timeout=15)
                if r.status_code != 200:
                    continue
                events = (r.json() or {}).get("events") or []
                for ev in events:
                    eid = str(ev.get("id") or "")
                    if eid and eid in seen:
                        continue
                    comps = ev.get("competitions") or []
                    if not comps:
                        continue
                    comp = comps[0]
                    st_type = (comp.get("status") or {}).get("type") or {}
                    st_name = str(st_type.get("name") or "").upper()
                    completed = bool(st_type.get("completed")) or str(st_type.get("state") or "").lower() == "post"
                    is_postponed = "POSTPONED" in st_name or "CANCEL" in st_name
                    if not completed and not is_postponed:
                        continue

                    competitors = comp.get("competitors") or []
                    hc = next((c for c in competitors if c.get("homeAway") == "home"), None)
                    ac = next((c for c in competitors if c.get("homeAway") == "away"), None)
                    if not hc or not ac:
                        continue

                    h90, a90, hth, hta = (None, None, None, None)
                    if completed:
                        h90, a90, hth, hta = _extract_90min_score(comp, hc, ac)
                        if h90 is None or a90 is None:
                            continue

                    ht = hc.get("team") or {}
                    at = ac.get("team") or {}
                    out.append({
                        "kickoff_dt": parse_iso_utc(ev.get("date")),
                        "home_name": str(ht.get("displayName") or ""),
                        "home_short": str(ht.get("shortDisplayName") or ""),
                        "away_name": str(at.get("displayName") or ""),
                        "away_short": str(at.get("shortDisplayName") or ""),
                        "home_90": h90,
                        "away_90": a90,
                        "ht_home": hth,
                        "ht_away": hta,
                        "status": "POSTPONED" if is_postponed else "FINISHED",
                    })
                    if eid:
                        seen.add(eid)
            except Exception:
                continue
    return out


def match_espn_result(fixture: Dict[str, Any], espn_rows: List[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
    mh = str(fixture.get("home_team") or "")
    ma = str(fixture.get("away_team") or "")
    ko = parse_iso_utc(fixture.get("kickoff_at"))
    for eg in espn_rows:
        if ko and eg["kickoff_dt"] and abs((ko - eg["kickoff_dt"]).total_seconds()) > 12 * 3600:
            continue
        sh = max(soccer_team_sim(mh, eg["home_name"]), soccer_team_sim(mh, eg["home_short"]))
        sa = max(soccer_team_sim(ma, eg["away_name"]), soccer_team_sim(ma, eg["away_short"]))
        if sh >= 0.80 and sa >= 0.80:
            return eg
    return None


def grade_clv_signals(
    fixture: Dict[str, Any],
    snapshots: List[Dict[str, Any]],
    home_90: int,
    away_90: int,
    min_signal_eur: float = 2000.0,
) -> Tuple[List[Dict[str, Any]], Optional[float]]:
    """
    Evaluates CLV of significant Betfair delta slices against Pinnacle closing no-vig probability.
    CLV % = (pin_close_prob - (1 / entry_bf_price)) * 100
      - Positive CLV means entering at Betfair price beat Pinnacle closing fair line!
    """
    pin_1x2 = power_novig_probs([
        fixture.get("closing_pin_h"),
        fixture.get("closing_pin_x"),
        fixture.get("closing_pin_a"),
    ])
    pin_ou = power_novig_probs([
        fixture.get("closing_pin_over"),
        fixture.get("closing_pin_under"),
    ])
    close_tot_line = fixture.get("closing_tot_line")

    evaluated: List[Dict[str, Any]] = []
    back_clvs: List[float] = []

    for s in snapshots:
        ft = str(s.get("flow_type") or "NEUTRAL").upper()
        if ft not in ("BACK_DRIVEN", "LAY_DRIVEN"):
            continue
        dvol = float(s.get("delta_vol") or 0)
        if dvol < min_signal_eur:
            continue
        bf_p = s.get("bf_price")
        if bf_p is None or float(bf_p) <= 1.01:
            continue
        entry_p = float(bf_p)
        market = str(s.get("market") or "").upper()
        side = str(s.get("side") or "").upper()
        line = s.get("line")

        pin_prob: Optional[float] = None
        won: Optional[bool] = None
        if market == "1X2" and pin_1x2:
            idx_map = {"H": 0, "X": 1, "A": 2}
            if side in idx_map:
                pin_prob = pin_1x2[idx_map[side]]
                if side == "H":
                    won = home_90 > away_90
                elif side == "X":
                    won = home_90 == away_90
                else:
                    won = home_90 < away_90
        elif market == "OU" and pin_ou and line is not None and close_tot_line is not None:
            if abs(float(line) - float(close_tot_line)) < 0.05:
                pin_prob = pin_ou[0] if side == "O" else pin_ou[1]
                tot_g = home_90 + away_90
                if side == "O":
                    won = tot_g > float(line)
                else:
                    won = tot_g < float(line)

        clv_pct: Optional[float] = None
        if pin_prob is not None:
            entry_imp = 1.0 / entry_p
            clv_pct = round((pin_prob - entry_imp) * 100.0, 2)
            if ft == "BACK_DRIVEN":
                back_clvs.append(clv_pct)

        evaluated.append({
            "market": market,
            "line": float(line) if line is not None else None,
            "side": side,
            "flow_type": ft,
            "delta_vol": round(dvol, 2),
            "entry_price": round(entry_p, 3),
            "pin_close_prob": round(pin_prob, 4) if pin_prob is not None else None,
            "clv_pct": clv_pct,
            "won": won,
            "mins_to_ko": s.get("mins_to_ko"),
        })

    avg_clv = round(sum(back_clvs) / len(back_clvs), 2) if back_clvs else None
    return evaluated, avg_clv


def prune_old_snapshots(supa_url: str, secret_key: str, retention_days: int = 30) -> int:
    cutoff = (datetime.now(timezone.utc) - timedelta(days=retention_days)).isoformat()
    base = supa_url.rstrip("/") + "/rest/v1/soccer_bf_snapshots"
    headers = {**supabase_headers(secret_key), "Prefer": "count=exact"}
    r = requests.delete(base, headers=headers, params={"captured_at": f"lt.{cutoff}"}, timeout=25)
    if r.status_code in (200, 204):
        cr = r.headers.get("Content-Range", "")
        print(f"[PRUNE] Deleted raw snapshots older than {retention_days}d (Content-Range={cr}).")
        return 0
    print(f"[WARN] Prune snapshots HTTP {r.status_code}: {r.text[:160]}", file=sys.stderr)
    return 1


def main() -> int:
    parser = argparse.ArgumentParser(description="Grade finished Phase 1 Soccer fixtures & compute CLV/Brier.")
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--retention-days", type=int, default=30)
    args = parser.parse_args()

    supa_url = env_str("SUPABASE_URL") or env_str("NEXT_PUBLIC_SUPABASE_URL")
    supa_secret = env_str("SUPABASE_SECRET_KEY") or env_str("SUPABASE_SERVICE_ROLE_KEY")
    if not supa_url or not supa_secret:
        print("[ERROR] Missing SUPABASE_URL or SUPABASE_SECRET_KEY.", file=sys.stderr)
        return 1

    base = supa_url.rstrip("/") + "/rest/v1"
    headers = supabase_headers(supa_secret)
    now_utc = datetime.now(timezone.utc)
    ready_before = (now_utc - timedelta(minutes=115)).strftime("%Y-%m-%dT%H:%M:%SZ")
    lookback = (now_utc - timedelta(days=5)).strftime("%Y-%m-%dT%H:%M:%SZ")

    r_fix = requests.get(
        f"{base}/soccer_fixtures",
        headers=headers,
        params=[
            ("select", "*"),
            ("status", "neq.FINISHED"),
            ("kickoff_at", f"lte.{ready_before}"),
            ("kickoff_at", f"gte.{lookback}"),
            ("order", "kickoff_at.asc"),
            ("limit", "100"),
        ],
        timeout=20,
    )
    r_fix.raise_for_status()
    pending = r_fix.json() or []
    print(f"[INFO] Found {len(pending)} finished Phase 1 soccer fixtures awaiting grading.")

    if pending:
        dates_needed = sorted({
            (parse_iso_utc(f["kickoff_at"]) + timedelta(days=d)).strftime("%Y%m%d")
            for f in pending if parse_iso_utc(f.get("kickoff_at"))
            for d in (-1, 0, 1)
        })
        espn_rows = fetch_espn_soccer_90(dates_needed, fallback_leagues=False)
        print(f"[INFO] Fetched {len(espn_rows)} ESPN soccer results (main feed).")

        unmatched: List[Dict[str, Any]] = []
        matched_pairs: List[Tuple[Dict[str, Any], Dict[str, Any]]] = []
        for f in pending:
            hit = match_espn_result(f, espn_rows)
            if hit:
                matched_pairs.append((f, hit))
            else:
                unmatched.append(f)

        if unmatched:
            print(f"[INFO] Retrying {len(unmatched)} unmatched fixtures via per-league ESPN endpoints...")
            espn_fb = fetch_espn_soccer_90(dates_needed, fallback_leagues=True)
            for f in unmatched:
                hit = match_espn_result(f, espn_fb)
                if hit:
                    matched_pairs.append((f, hit))
                else:
                    print(f"[SKIP] No ESPN score yet for {f['fixture_id']} ({f['home_team']} vs {f['away_team']})")

        graded_ok = 0
        for f, hit in matched_pairs:
            fid = f["fixture_id"]
            if hit["status"] != "FINISHED":
                res_payload = {
                    "fixture_id": fid,
                    "match_status": hit["status"],
                    "source": "ESPN",
                    "graded_at": now_utc.isoformat(),
                }
            else:
                h90, a90 = int(hit["home_90"]), int(hit["away_90"])
                r_sn = requests.get(
                    f"{base}/soccer_bf_snapshots",
                    headers=headers,
                    params={"select": "*", "fixture_id": f"eq.{fid}", "order": "captured_at.asc", "limit": "500"},
                    timeout=20,
                )
                snaps = r_sn.json() if r_sn.status_code == 200 else []
                pin_p = power_novig_probs([f.get("closing_pin_h"), f.get("closing_pin_x"), f.get("closing_pin_a")])
                bf_p = power_novig_probs([f.get("closing_bf_h"), f.get("closing_bf_x"), f.get("closing_bf_a")])
                brier_pin = calc_brier_1x2(pin_p, h90, a90)
                brier_bf = calc_brier_1x2(bf_p, h90, a90)
                clv_sigs, avg_clv = grade_clv_signals(f, snaps, h90, a90)

                res_payload = {
                    "fixture_id": fid,
                    "home_goals_90": h90,
                    "away_goals_90": a90,
                    "ht_home": hit.get("ht_home"),
                    "ht_away": hit.get("ht_away"),
                    "match_status": "FINISHED",
                    "source": "ESPN",
                    "brier_bf": brier_bf,
                    "brier_pin": brier_pin,
                    "clv_signals": clv_sigs,
                    "avg_clv_pct": avg_clv,
                    "graded_at": now_utc.isoformat(),
                }

            print(
                f"[GRADE] {fid}: {hit.get('home_90')}-{hit.get('away_90')} ({hit['status']}) | "
                f"Brier BF={res_payload.get('brier_bf')} Pin={res_payload.get('brier_pin')} | "
                f"CLV_avg={res_payload.get('avg_clv_pct')}% ({len(res_payload.get('clv_signals') or [])} sigs)"
            )
            if not args.dry_run:
                up_h = {**headers, "Prefer": "resolution=merge-duplicates,return=minimal"}
                r1 = requests.post(f"{base}/soccer_results", headers=up_h, json=res_payload, timeout=15)
                r1.raise_for_status()
                r2 = requests.patch(
                    f"{base}/soccer_fixtures",
                    headers={**headers, "Prefer": "return=minimal"},
                    params={"fixture_id": f"eq.{fid}"},
                    json={"status": hit["status"], "updated_at": now_utc.isoformat()},
                    timeout=15,
                )
                r2.raise_for_status()
                graded_ok += 1
        print(f"[DONE] Graded {graded_ok}/{len(matched_pairs)} fixtures.")

    if not args.dry_run:
        prune_old_snapshots(supa_url, supa_secret, retention_days=args.retention_days)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
