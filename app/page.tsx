import { unstable_noStore as noStore } from 'next/cache';
import {
  getSupabaseAdmin,
  isPaywallEnabled,
  type BookMapMatrix2D,
  type BookMapRow,
  type BookMapSnapshot,
  type BookMapSummary,
  type MatchRow,
  type TeaserData,
  type VipData,
} from '@/lib/supabase';
import { getCurrentUser } from '@/lib/auth';
import { soccerPairSignature, tierRank } from '@/lib/format';
import { sanitizeBookmakerNames } from '@/lib/i18n';
import { evaluateMoneyFlowRules } from '@/lib/moneyFlowRules';
import { MatchesDashboard } from '@/components/MatchesDashboard';
import type { PublicModelCardData } from '@/components/NbaModelCard';

export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const fetchCache = 'force-no-store';

function sanitizeSummaryForCustomer(raw: BookMapSummary | null | undefined): BookMapSummary {
  if (!raw) return {};
  const r = raw as unknown as Record<string, unknown>;
  const out: Record<string, unknown> = {
    vegas_needs: raw.vegas_needs ? sanitizeBookmakerNames('vi', raw.vegas_needs) : undefined,
    spread_needs: raw.spread_needs ? sanitizeBookmakerNames('vi', raw.spread_needs) : undefined,
    total_needs: raw.total_needs ? sanitizeBookmakerNames('vi', raw.total_needs) : undefined,
    expected_pl: raw.expected_pl ?? null,
    spd_money_home_pct: raw.spd_money_home_pct ?? null,
    tot_money_over_pct: raw.tot_money_over_pct ?? null,
    spd_bets_home_pct: raw.spd_bets_home_pct ?? null,
    tot_bets_over_pct: raw.tot_bets_over_pct ?? null,
    ml_bets_home_pct: r.ml_bets_home_pct ?? null,
    ml_money_home_pct: r.ml_money_home_pct ?? null,
    ex_spd_money_home_pct: r.ex_spd_money_home_pct ?? null,
    ex_house_sp_side: r.ex_house_sp_side ?? null,
    stake_t120_usd: r.stake_t120_usd ?? null,
    stake_t20_usd: r.stake_t20_usd ?? null,
    pb_spd_open: r.pb_spd_open ?? null,
    pb_spd_now: r.pb_spd_now ?? null,
    pb_tot_open: r.pb_tot_open ?? null,
    pb_tot_now: r.pb_tot_now ?? null,
    best_label: raw.best_label ? sanitizeBookmakerNames('vi', raw.best_label) : undefined,
    best_pl: raw.best_pl ?? null,
    worst_label: raw.worst_label ? sanitizeBookmakerNames('vi', raw.worst_label) : undefined,
    worst_pl: raw.worst_pl ?? null,
    diag_status: raw.diag_status,
    diag_note: raw.diag_note ? sanitizeBookmakerNames('vi', raw.diag_note) : undefined,
    snapshot_status: raw.snapshot_status,
    pregame_frozen_at: raw.pregame_frozen_at ?? null,
    ingame_updated_at: raw.ingame_updated_at ?? null,
    ingame_stake_delta: raw.ingame_stake_delta ?? null,
    money_changed_at: raw.money_changed_at ?? null,
  };
  return out as unknown as BookMapSummary;
}

function stripProbFromGrid4(
  g4: BookMapMatrix2D['grid_4x4']
): BookMapMatrix2D['grid_4x4'] {
  if (!g4) return null;
  return {
    ...g4,
    rows: g4.rows.map((r) => ({ ...r, prob: 0 })),
    cols: g4.cols.map((c) => ({ ...c, prob: 0 })),
    cells: g4.cells.map((row) =>
      row.map((cell) => ({
        valid: cell.valid,
        ev_pl: cell.ev_pl,
        prob: 0,
      }))
    ),
    marginals: {
      under: { ev_pl: g4.marginals.under.ev_pl, prob: 0 },
      over: { ev_pl: g4.marginals.over.ev_pl, prob: 0 },
      fav_cover: { ev_pl: g4.marginals.fav_cover.ev_pl, prob: 0 },
      dog_cover: { ev_pl: g4.marginals.dog_cover.ev_pl, prob: 0 },
      row_totals: g4.marginals.row_totals.map((m) => ({ ev_pl: m.ev_pl, prob: 0 })),
      col_totals: g4.marginals.col_totals.map((m) => ({ ev_pl: m.ev_pl, prob: 0 })),
    },
    best_cell: g4.best_cell ? { ...g4.best_cell, prob: 0 } : null,
    worst_cell: g4.worst_cell ? { ...g4.worst_cell, prob: 0 } : null,
  };
}

function stripProbFromDynamic(
  dyn: BookMapMatrix2D['dynamic']
): BookMapMatrix2D['dynamic'] {
  if (!dyn) return null;
  return {
    ...dyn,
    cells: dyn.cells.map((row) =>
      row.map((cell) => ({
        valid: cell.valid,
        ev_pl: cell.ev_pl,
        prob: 0,
      }))
    ),
    best: dyn.best ? { ...dyn.best, prob: 0 } : null,
    worst: dyn.worst ? { ...dyn.worst, prob: 0 } : null,
  };
}

function sanitizeSoccerV2ForCustomer(
  raw: Record<string, unknown> | null | undefined
): Record<string, unknown> | null {
  if (!raw || typeof raw !== 'object') return null;
  const g4 = raw.grid4 as Record<string, unknown> | null | undefined;
  const cleanGrid4 = g4
    ? {
        ...g4,
        cells: Array.isArray(g4.cells)
          ? (g4.cells as Array<Array<Record<string, unknown>>>).map((row) =>
              Array.isArray(row) ? row.map((c) => ({ ...c, probPct: 0 })) : []
            )
          : [],
      }
    : null;
  const stripScoreProb = (arr: unknown) =>
    Array.isArray(arr)
      ? (arr as Array<Record<string, unknown>>).map((s) => ({ ...s, probPct: 0 }))
      : [];

  return {
    ...raw,
    grid4: cleanGrid4,
    topBestScores: stripScoreProb(raw.topBestScores),
    topWorstScores: stripScoreProb(raw.topWorstScores),
  };
}

function sanitizeSnapshotForCustomer(snap: BookMapSnapshot | null | undefined): BookMapSnapshot | null {
  if (!snap) return null;
  return {
    captured_at: snap.captured_at,
    total_stake_usd: snap.total_stake_usd,
    venues: [],
    grid_4x4: stripProbFromGrid4(snap.grid_4x4),
    dynamic: stripProbFromDynamic(snap.dynamic),
    static_grid: null,
    line: snap.line ?? null,
    pl: snap.pl ?? null,
    ou: snap.ou ?? null,
    dc_grid: null,
    soccer_v2: sanitizeSoccerV2ForCustomer(snap.soccer_v2),
    summary: sanitizeSummaryForCustomer(snap.summary),
  };
}

function sanitizeMatrixForCustomer(m2d: BookMapMatrix2D | null | undefined): BookMapMatrix2D {
  if (!m2d) return {};
  return {
    type: m2d.type,
    fav_team: m2d.fav_team,
    dog_team: m2d.dog_team,
    fav_spread: m2d.fav_spread ?? null,
    total_line: m2d.total_line ?? null,
    has_ml: m2d.has_ml,
    rows: m2d.rows,
    cols: m2d.cols,
    cells: m2d.cells
      ? m2d.cells.map((row) =>
          row.map((cell) => ({ valid: cell.valid, ev_pl: cell.ev_pl, prob: 0 }))
        )
      : undefined,
    best: m2d.best ? { ...m2d.best, prob: 0 } : null,
    worst: m2d.worst ? { ...m2d.worst, prob: 0 } : null,
    grid_4x4: stripProbFromGrid4(m2d.grid_4x4),
    dynamic: stripProbFromDynamic(m2d.dynamic),
    static_grid: null,
    line: m2d.line ?? null,
    pl: m2d.pl ?? null,
    ou: m2d.ou ?? null,
    dc_grid: null,
    soccer_v2: sanitizeSoccerV2ForCustomer(m2d.soccer_v2),
    pregame_snapshot: sanitizeSnapshotForCustomer(m2d.pregame_snapshot),
    ingame_current: null,
  };
}


interface CleanSoccerSharkOrder {
  market: string;
  dir: string;
  label_vi: string;
  label_en: string;
  amount_usd: number;
  max_order_usd?: number;
  odds_dec?: number | null;
}

function normSimpleTeamServer(s: string): string {
  return String(s || '')
    .replace(/[đĐ]/g, 'd')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\b(fc|afc|cf|sc|ac|as|ss|us|rc|rcd|cd|ud|sd|ca|fk|sk|sv|club)\b/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseFallbackSoccerSharkServer(
  rawDetail: string,
  amountUsd: number,
  homeFull: string,
  awayFull: string
): CleanSoccerSharkOrder[] {
  if (!rawDetail || !(amountUsd > 0)) return [];
  let polyPart = '';
  const idx = rawDetail.indexOf('Poly:');
  if (idx !== -1) {
    polyPart = rawDetail.slice(idx + 5).trim();
  } else if (/\[(1X2|O\/U|HDP|SPR|ML)\]/i.test(rawDetail)) {
    polyPart = rawDetail.trim();
  }
  if (!polyPart) return [];

  const parts = polyPart.split(/\s*\|\|\s*|\s*;\s*/).map((p) => p.trim()).filter(Boolean);
  const out: CleanSoccerSharkOrder[] = [];
  const nH = normSimpleTeamServer(homeFull);
  const nA = normSimpleTeamServer(awayFull);

  for (const rawSeg of parts) {
    const seg = rawSeg
      .replace(/^Poly:\s*/i, '')
      .replace(/\s*\[(Strong|Good|Watch|Weak|HEAVY FLOW|WHALE SPIKE)\]/gi, '')
      .trim();
    if (!seg) continue;

    const isNo = /\((NO)\)|\bLAY\b|\bNO\b$/i.test(seg);
    const mOu = seg.match(/\b(Over|Under)\s*(\d+(?:\.\d+)?)/i);
    if (mOu || /\[O\/U\]/i.test(seg)) {
      let dir = mOu && /^under$/i.test(mOu[1]) ? 'UNDER' : 'OVER';
      if (isNo) dir = dir === 'OVER' ? 'UNDER' : 'OVER';
      const line = mOu ? mOu[2] : '2.5';
      const lbl = `${dir === 'OVER' ? 'Over' : 'Under'} ${line}`;
      out.push({ market: 'OU', dir, label_vi: lbl, label_en: lbl, amount_usd: Math.round(amountUsd) });
      continue;
    }

    if (/\bBTTS\b|both teams to score/i.test(seg)) {
      const dir = isNo ? 'BTTS_NO' : 'BTTS_YES';
      out.push({
        market: 'BTTS',
        dir,
        label_vi: isNo ? 'Không cùng ghi bàn' : 'Cả hai đội ghi bàn',
        label_en: isNo ? 'BTTS No' : 'BTTS Yes',
        amount_usd: Math.round(amountUsd),
      });
      continue;
    }

    const mHdp = seg.match(/([+-]\s*\d+(?:\.\d+)?)/);
    if (/\[(HDP|SPR)\]/i.test(seg) && mHdp) {
      const line = mHdp[1].replace(/\s+/g, '');
      const tClean = seg
        .replace(/^\[(1X2|HDP|SPR|ML)\]\s*/i, '')
        .replace(/\((YES|NO)\)/gi, '')
        .replace(/\bLAY\b/gi, '')
        .replace(/([+-]\s*\d+(?:\.\d+)?)/g, '')
        .trim();
      const nT = normSimpleTeamServer(tClean);
      let dir = 'HDP_OTHER';
      let disp = tClean || homeFull;
      if (nT && nH && (nT === nH || nH.includes(nT) || nT.includes(nH))) {
        dir = isNo ? 'HDP_AWAY' : 'HDP_HOME';
        disp = homeFull;
      } else if (nT && nA && (nT === nA || nA.includes(nT) || nT.includes(nA))) {
        dir = isNo ? 'HDP_HOME' : 'HDP_AWAY';
        disp = awayFull;
      }
      const lbl = `${isNo ? 'Chống ' : ''}${disp} ${line}`;
      out.push({ market: 'HDP', dir, label_vi: lbl, label_en: lbl, amount_usd: Math.round(amountUsd) });
      continue;
    }

    const cleanTeam = seg
      .replace(/^\[(1X2|ML|WIN)\]\s*/i, '')
      .replace(/\((YES|NO)\)/gi, '')
      .replace(/\b(LAY|YES|NO)\b/gi, '')
      .replace(/\s+/g, ' ')
      .trim();

    if (/\b(draw|tie|hòa)\b/i.test(cleanTeam)) {
      out.push({
        market: '1X2',
        dir: isNo ? 'DRAW_NO' : 'DRAW_YES',
        label_vi: isNo ? 'Không hòa' : 'Hòa',
        label_en: isNo ? 'No Draw' : 'Draw',
        amount_usd: Math.round(amountUsd),
      });
      continue;
    }

    const nC = normSimpleTeamServer(cleanTeam);
    if (nC && nH && (nC === nH || nH.includes(nC) || nC.includes(nH))) {
      out.push({
        market: '1X2',
        dir: isNo ? 'HOME_NO' : 'HOME_YES',
        label_vi: isNo ? `Chủ nhà (${homeFull}) không thắng` : `Chủ nhà (${homeFull}) thắng`,
        label_en: isNo ? `Home (${homeFull}) No` : `Home (${homeFull}) Win`,
        amount_usd: Math.round(amountUsd),
      });
    } else if (nC && nA && (nC === nA || nA.includes(nC) || nC.includes(nA))) {
      out.push({
        market: '1X2',
        dir: isNo ? 'AWAY_NO' : 'AWAY_YES',
        label_vi: isNo ? `Đội khách (${awayFull}) không thắng` : `Đội khách (${awayFull}) thắng`,
        label_en: isNo ? `Away (${awayFull}) No` : `Away (${awayFull}) Win`,
        amount_usd: Math.round(amountUsd),
      });
    } else if (cleanTeam) {
      const lbl = isNo ? `${cleanTeam} không thắng` : `${cleanTeam} thắng`;
      out.push({ market: 'OTHER', dir: 'OTHER', label_vi: lbl, label_en: lbl, amount_usd: Math.round(amountUsd) });
    }
  }
  return out;
}

function detectSoccerSharkConflictServer(orders: CleanSoccerSharkOrder[]): boolean {
  if (orders.length < 2) return false;
  const dirs = new Set(orders.map((o) => o.dir));
  return (
    (dirs.has('HOME_YES') && dirs.has('HOME_NO')) ||
    (dirs.has('AWAY_YES') && dirs.has('AWAY_NO')) ||
    (dirs.has('DRAW_YES') && dirs.has('DRAW_NO')) ||
    (dirs.has('HOME_YES') && dirs.has('AWAY_YES')) ||
    (dirs.has('OVER') && dirs.has('UNDER')) ||
    (dirs.has('BTTS_YES') && dirs.has('BTTS_NO')) ||
    (dirs.has('HDP_HOME') && dirs.has('HDP_AWAY'))
  );
}

function computeSoccerCustomerSignals(
  rawTeaser: TeaserData | null | undefined,
  rawVip: VipData | null | undefined,
  homeTeam: string,
  awayTeam: string
): {
  o25_suggestion: boolean;
  soccer_sharks: CleanSoccerSharkOrder[];
  soccer_shark_conflict: boolean;
} {
  const t = (rawTeaser || {}) as Record<string, unknown>;
  const v = rawVip || {};
  const sEval = v.soccer_eval || null;

  // 1) Gợi ý Over 2.5 FT (tính trực tiếp trên Server từ dữ liệu gốc trước khi xóa công thức)
  const explicitFail = Boolean(
    sEval &&
      typeof sEval.o25_verdict === 'string' &&
      /FAIL|BỎ|KHÔNG ĐẠT|NO/i.test(sEval.o25_verdict) &&
      !/PASS/i.test(sEval.o25_verdict)
  );
  const passByEval = Boolean(
    sEval && typeof sEval.o25_verdict === 'string' && /PASS/i.test(sEval.o25_verdict)
  );
  const passByQuant = Boolean(v.quant_ou && /PASS/i.test(String(v.quant_ou)));
  const rawLabels = `${v.labels_1x || ''} ${v.labels_pin || ''} ${v.detail || ''} ${String(t.agreement || '')}`;
  const passByFormula =
    /Iddaa1|Tài|BTTS|Tight|Draw thấp nhất|Draw\s*-\s*(Away|Home)|O1\.5|O2\.5|Over\s*2\.5|Ekstraklasa|LaLiga2|UNL|UWCL|SuperLig|SaudiD1/i.test(
      rawLabels
    );
  const srcStr = String(t.source || '');
  const o25Pct = Number(v.o25_implied_1x ?? v.o25_implied_pin ?? 0);
  const passByScannerSource =
    /1X2/i.test(srcStr) &&
    !/\b(Xỉu|Under)\b/i.test(`${v.labels_1x || ''} ${v.labels_pin || ''}`) &&
    (o25Pct >= 54 || Boolean(v.labels_1x || v.labels_pin));

  const o25_suggestion = !explicitFail && (passByEval || passByQuant || passByFormula || passByScannerSource);

  // 2) Lệnh cá mập bóng đá (giấu tên sàn, hỗ trợ nhiều lệnh & phát hiện mâu thuẫn)
  let sharks: CleanSoccerSharkOrder[] = [];
  if (Array.isArray(t.soccer_sharks)) {
    sharks = (t.soccer_sharks as Array<Record<string, unknown>>)
      .filter((x) => x && typeof x.label_vi === 'string' && Number(x.amount_usd || 0) > 0)
      .map((x) => ({
        market: String(x.market || 'OTHER'),
        dir: String(x.dir || 'OTHER'),
        label_vi: String(x.label_vi),
        label_en: String(x.label_en || x.label_vi),
        amount_usd: Math.round(Number(x.amount_usd || 0)),
        max_order_usd: Number(x.max_order_usd || 0) || undefined,
        odds_dec: typeof x.odds_dec === 'number' && Number.isFinite(x.odds_dec) ? x.odds_dec : null,
      }));
  }

  if (sharks.length === 0) {
    const volAmt = Number(t.poly_vol60 || t.poly_max_order || 0);
    if (volAmt > 0 && v.detail) {
      sharks = parseFallbackSoccerSharkServer(String(v.detail), volAmt, homeTeam, awayTeam);
    }
  }

  const soccer_shark_conflict =
    Boolean(t.soccer_shark_conflict) || detectSoccerSharkConflictServer(sharks);

  return { o25_suggestion, soccer_sharks: sharks, soccer_shark_conflict };
}

function sanitizeTeaserForCustomer(
  sport: MatchRow['sport'],
  raw: TeaserData | null | undefined,
  isUnlocked: boolean
): TeaserData {
  if (!raw) return {};
  const rawRec = raw as Record<string, unknown>;
  if (sport === 'SOCCER') {
    // Bóng đá: ẩn sạch odds 1X2, tên sàn, công thức, tỷ lệ gốc khỏi khách/VIP ngay trên Server
    return {
      book_stake_usd: raw.book_stake_usd ?? null,
    };
  }

  // NBA / NFL: giữ kèo chấp/tài xỉu thị trường + Lệnh lớn ẩn tên sàn (chỉ khi đã mở khóa VIP/Free)
  const cleanLineup =
    raw.lineup_status && !/^(chờ|chờ t-90)$/i.test(String(raw.lineup_status).trim())
      ? raw.lineup_status
      : undefined;

  const out: Record<string, unknown> = {
    spd_open: raw.spd_open ?? null,
    spd_now: raw.spd_now ?? null,
    tot_open: raw.tot_open ?? null,
    tot_now: raw.tot_now ?? null,
    book_stake_usd: raw.book_stake_usd ?? null,
    venue_weather: raw.venue_weather,
    lineup_status: cleanLineup,
  };

  if (isUnlocked && typeof rawRec.whale_team === 'string' && Number(rawRec.whale_usd || 0) >= 5000) {
    out.whale_team = rawRec.whale_team;
    out.whale_usd = Number(rawRec.whale_usd);
    if (typeof rawRec.whale_odds === 'number' && Number.isFinite(rawRec.whale_odds)) {
      out.whale_odds = rawRec.whale_odds;
    }
  }
  return out as TeaserData;
}

function sanitizeVipForCustomer(
  sport: MatchRow['sport'],
  rawTeaser: TeaserData | null | undefined,
  rawVip: VipData | null | undefined,
  homeTeam: string,
  awayTeam: string
): VipData {
  if (sport === 'SOCCER') {
    // Chỉ trả đúng kết luận sạch (Over 2.5 FT, nhận định gọn Tầng 1 & Cá mập ẩn tên sàn), xóa sạch xG/xGA/công thức
    const sig = computeSoccerCustomerSignals(rawTeaser, rawVip, homeTeam, awayTeam);
    const ev = rawVip?.soccer_eval;
    const cleanEval = ev
      ? {
          o25_verdict: ev.o25_verdict,
          o25_label: ev.o25_label,
          fair_ah: ev.fair_ah,
          ah_line: ev.ah_line,
          ah_verdict: ev.ah_verdict,
          deep_trap: ev.deep_trap,
        }
      : null;
    return {
      o25_suggestion: sig.o25_suggestion,
      soccer_sharks: sig.soccer_sharks,
      soccer_shark_conflict: sig.soccer_shark_conflict,
      soccer_eval: cleanEval,
    } as unknown as VipData;
  }

  if (!rawVip) return {};
  // NBA / NFL: giữ dự phóng đầu ra & splits tổng hợp, ẩn hoàn toàn sim_id, ghi chú nội bộ và nguồn
  return {
    model_spread: rawVip.model_spread ?? null,
    model_total: rawVip.model_total ?? null,
    proj_away: rawVip.proj_away ?? null,
    proj_home: rawVip.proj_home ?? null,
    home_win_prob: rawVip.home_win_prob ?? null,
    edge_spd: rawVip.edge_spd ?? null,
    edge_tot: rawVip.edge_tot ?? null,
    spd_bets_home: rawVip.spd_bets_home ?? null,
    spd_money_home: rawVip.spd_money_home ?? null,
    tot_bets_over: rawVip.tot_bets_over ?? null,
    tot_money_over: rawVip.tot_money_over ?? null,
    nfl_t90: rawVip.nfl_t90 ?? null,
  };
}

function deduplicateSoccerRows(rows: MatchRow[]): MatchRow[] {
  const out: MatchRow[] = [];
  const soccerIndexBySig = new Map<string, number>();

  const scoreRow = (m: MatchRow): number => {
    let sc = 0;
    const vRec = (m.vip_data || {}) as Record<string, unknown>;
    if (m.is_public) sc += 200;
    if (m.vip_data?.soccer_eval) sc += 100;
    if (vRec.o25_suggestion) sc += 60;
    if (Array.isArray(vRec.soccer_sharks) && vRec.soccer_sharks.length > 0) sc += 40;
    if (m.book_map_stake && m.book_map_stake > 0) sc += 30;
    if (m.teaser_data?.poly_vol60 && m.teaser_data.poly_vol60 > 0) sc += 20;
    if (m.teaser_data?.odds_1x && m.teaser_data?.odds_pin) sc += 10;
    sc += tierRank(m.signal_tier) * 5;
    return sc;
  };

  for (const row of rows) {
    if (row.sport !== 'SOCCER') {
      out.push(row);
      continue;
    }
    const sig = soccerPairSignature(row.home_team, row.away_team, row.kickoff_at);
    const existingIdx = soccerIndexBySig.get(sig);
    if (existingIdx === undefined) {
      soccerIndexBySig.set(sig, out.length);
      out.push(row);
    } else {
      const prev = out[existingIdx];
      const winner = scoreRow(row) > scoreRow(prev) ? row : prev;
      const loser = winner === row ? prev : row;
      if (winner.vip_data && loser.vip_data) {
        const wRec = winner.vip_data as Record<string, unknown>;
        const lRec = loser.vip_data as Record<string, unknown>;
        const mergedVip: Record<string, unknown> = { ...wRec };
        if (!winner.vip_data.soccer_eval && loser.vip_data.soccer_eval) {
          mergedVip.soccer_eval = loser.vip_data.soccer_eval;
        }
        if (!wRec.o25_suggestion && lRec.o25_suggestion) {
          mergedVip.o25_suggestion = true;
        }
        if (Array.isArray(lRec.soccer_sharks) && lRec.soccer_sharks.length > 0) {
          const wList = Array.isArray(wRec.soccer_sharks) ? (wRec.soccer_sharks as CleanSoccerSharkOrder[]) : [];
          const lList = lRec.soccer_sharks as CleanSoccerSharkOrder[];
          const seen = new Set(wList.map((o) => `${o.market}|${o.dir}|${o.label_vi}`));
          const combined = [...wList];
          for (const o of lList) {
            const k = `${o.market}|${o.dir}|${o.label_vi}`;
            if (!seen.has(k)) {
              seen.add(k);
              combined.push(o);
            }
          }
          combined.sort((a, b) => b.amount_usd - a.amount_usd);
          mergedVip.soccer_sharks = combined;
          mergedVip.soccer_shark_conflict =
            Boolean(wRec.soccer_shark_conflict) ||
            Boolean(lRec.soccer_shark_conflict) ||
            detectSoccerSharkConflictServer(combined);
        }
        winner.vip_data = mergedVip as VipData;
      }
      out[existingIdx] = winner;
    }
  }
  return out;
}

export default async function HomePage() {
  noStore();
  const nowMs = Date.now();
  const serverNowIso = new Date(nowMs).toISOString();
  const cutoff24hIso = new Date(nowMs - 24 * 3600 * 1000).toISOString();
  const paywallEnabled = isPaywallEnabled();
  const supabase = getSupabaseAdmin();
  const currentUser = await getCurrentUser();
  const isAdminUser = Boolean(currentUser?.isAdmin);

  if (!supabase) {
    return (
      <MatchesDashboard
        matches={[]}
        bookMaps={[]}
        lastUpdatedIso={null}
        serverNowIso={serverNowIso}
        paywallEnabled={paywallEnabled}
        currentUser={currentUser}
        connected={false}
        errorMessage="Chưa tìm thấy biến môi trường NEXT_PUBLIC_SUPABASE_URL hoặc SUPABASE_SECRET_KEY trên Vercel."
      />
    );
  }

  let schemaWarning: string | null = null;
  let matchData: Array<Record<string, unknown>> | null = null;
  let matchErr: { message: string } | null = null;

  const firstQuery = await supabase
    .from('matches')
    .select(
      'match_key, sport, league, home_team, away_team, kickoff_at, status, signal_tier, is_public, teaser_data, vip_data, result_data, updated_at'
    )
    .or(`kickoff_at.gte.${cutoff24hIso},kickoff_at.is.null`)
    .order('kickoff_at', { ascending: true, nullsFirst: false })
    .limit(250);

  if (firstQuery.error && /is_public/i.test(firstQuery.error.message)) {
    schemaWarning =
      'Cột is_public chưa được tạo trong bảng matches trên Supabase. Hãy chạy đoạn SQL Phase 3A trong Supabase SQL Editor.';
    const fallbackQuery = await supabase
      .from('matches')
      .select(
        'match_key, sport, league, home_team, away_team, kickoff_at, status, signal_tier, teaser_data, vip_data, result_data, updated_at'
      )
      .or(`kickoff_at.gte.${cutoff24hIso},kickoff_at.is.null`)
      .order('kickoff_at', { ascending: true, nullsFirst: false })
      .limit(250);
    matchData = (fallbackQuery.data || []) as Array<Record<string, unknown>>;
    matchErr = fallbackQuery.error;
  } else {
    matchData = (firstQuery.data || []) as Array<Record<string, unknown>>;
    matchErr = firstQuery.error;
  }

  const modelCutoffIso = new Date(nowMs - 4 * 24 * 3600 * 1000).toISOString();
  const { data: mcData } = await supabase
    .from('model_cards')
    .select('match_key, sport, home_team, away_team, card_data, updated_at')
    .eq('sport', 'NBA')
    .gte('updated_at', modelCutoffIso)
    .order('updated_at', { ascending: false })
    .limit(80);

  if (matchErr) {
    return (
      <MatchesDashboard
        matches={[]}
        bookMaps={[]}
        lastUpdatedIso={null}
        serverNowIso={serverNowIso}
        paywallEnabled={paywallEnabled}
        currentUser={currentUser}
        connected={false}
        errorMessage={`Lỗi truy vấn Supabase: ${matchErr.message}`}
      />
    );
  }

  const hasFullAccess = !paywallEnabled || Boolean(currentUser?.isVip);

  const cutoffMs = nowMs - 24 * 3600 * 1000;
  const freshMatchData = (matchData || []).filter((r) => {
    const ko = r.kickoff_at ? Date.parse(String(r.kickoff_at)) : NaN;
    if (!Number.isNaN(ko)) return ko >= cutoffMs;
    const upd = r.updated_at ? Date.parse(String(r.updated_at)) : NaN;
    if (!Number.isNaN(upd) && upd < cutoffMs) return false;
    const keyStr = String(r.match_key || '');
    const dm = keyStr.match(/_(20\d{2})(\d{2})(\d{2})_/);
    if (dm) {
      const keyDayEndMs = Date.parse(`${dm[1]}-${dm[2]}-${dm[3]}T23:59:59+07:00`);
      if (!Number.isNaN(keyDayEndMs) && keyDayEndMs < cutoffMs) return false;
    }
    return true;
  });

  const publicKeySet = new Set<string>();
  const activeKeySet = new Set<string>();
  const rawMatchByKey = new Map<string, Record<string, unknown>>();
  for (const r of freshMatchData) {
    const key = String(r.match_key || '');
    if (!key) continue;
    activeKeySet.add(key);
    rawMatchByKey.set(key, r);
    if (Boolean(r.is_public)) publicKeySet.add(key);
  }

  const activeKeys = Array.from(activeKeySet);
  const bmChunks: string[][] = [];
  for (let i = 0; i < activeKeys.length; i += 100) {
    bmChunks.push(activeKeys.slice(i, i + 100));
  }
  const bmResponses = await Promise.all(
    bmChunks.map((chunk) =>
      supabase
        .from('book_maps')
        .select('match_key, sport, total_stake_usd, venues, matrix_2d, summary, updated_at')
        .in('match_key', chunk)
    )
  );
  const bmData = bmResponses
    .flatMap((res) => res.data || [])
    .sort((a, b) => (Number(b.total_stake_usd) || 0) - (Number(a.total_stake_usd) || 0));

  const hasRealMoneyVenue = (venues: unknown): boolean => {
    if (!Array.isArray(venues) || venues.length === 0) return false;
    return venues.some((v) => {
      const vn = v as { name?: unknown; stake_usd?: unknown };
      const nm = String(vn?.name || '').trim().toLowerCase();
      const stk = Number(vn?.stake_usd) || 0;
      if (!(stk > 0)) return false;
      if (!nm || nm.includes('hub_splits') || nm.includes('sample') || nm.includes('betfair')) return false;
      return true;
    });
  };

  const bookMaps: BookMapRow[] = bmData
    .filter((row) => {
      if (!activeKeySet.has(row.match_key)) return false;
      // Cho phép NBA, NFL và Bóng đá (chỉ khi đạt sàn tiền thật USD ở pregame_snapshot)
      const sp = String(row.sport || '').toUpperCase();
      if (sp !== 'NBA' && sp !== 'NFL' && sp !== 'SOCCER') return false;
      // Chỉ giữ trận có tiền khớp lệnh thật ở bản Trước trận (loại Hub_Splits giả định)
      const m2d = (row.matrix_2d || {}) as BookMapMatrix2D;
      const preVenues = m2d.pregame_snapshot?.venues;
      const effVenues = Array.isArray(preVenues) && preVenues.length > 0 ? preVenues : row.venues;
      return hasRealMoneyVenue(effVenues);
    })
    .map((row) => {
      const isPub = publicKeySet.has(row.match_key);
      const isUnlocked = hasFullAccess || isPub;
      const rawM2dFull = (row.matrix_2d || {}) as BookMapMatrix2D;
      const preSnapTop = rawM2dFull.pregame_snapshot || null;
      const effStake = Number(preSnapTop?.total_stake_usd ?? row.total_stake_usd) || 0;
      const effVenues =
        Array.isArray(preSnapTop?.venues) && preSnapTop.venues.length > 0
          ? preSnapTop.venues
          : Array.isArray(row.venues)
          ? row.venues
          : [];
      const effUpdatedAt = preSnapTop?.captured_at || row.updated_at;

      if (!isUnlocked) {
        return {
          match_key: row.match_key,
          sport: row.sport,
          total_stake_usd: effStake,
          venues: [],
          matrix_2d: {},
          summary: {},
          updated_at: effUpdatedAt,
          is_locked: true,
          is_public: false,
        };
      }

      const mRaw = rawMatchByKey.get(row.match_key);
      const mTeaser = (mRaw?.teaser_data || {}) as TeaserData;
      const mVip = (mRaw?.vip_data || {}) as VipData;
      const rawSum = (preSnapTop?.summary || row.summary || {}) as BookMapSummary;

      // Guardrail #1: Khóa mốc trước giờ bóng lăn (nếu trận đã đá thì dùng pregame_snapshot đã đóng băng)
      const koIso = mRaw?.kickoff_at ? String(mRaw.kickoff_at) : null;
      const koMs = koIso ? Date.parse(koIso) : NaN;
      const hasStarted = !Number.isNaN(koMs) && nowMs >= koMs;
      const preSnap = rawM2dFull.pregame_snapshot || null;
      const preSum = preSnap?.summary || null;
      const preGrid4 = preSnap?.grid_4x4 || null;
      const homeTeamStr = String(mRaw?.home_team || '').trim().toUpperCase();

      const frozenSpdNow: number | string | null | undefined =
        hasStarted && preGrid4 && preGrid4.fav_spread != null && preGrid4.fav_team
          ? preGrid4.fav_team.trim().toUpperCase() === homeTeamStr
            ? preGrid4.fav_spread
            : -preGrid4.fav_spread
          : mTeaser.spd_now;

      const frozenTotNow: number | string | null | undefined =
        hasStarted && preGrid4 && preGrid4.total_line != null
          ? preGrid4.total_line
          : mTeaser.tot_now;

      const rawSumRec = rawSum as unknown as Record<string, unknown>;
      const preSumRec = (preSum || {}) as unknown as Record<string, unknown>;
      const pickSumField = (k: string) =>
        (hasStarted ? preSumRec[k] : undefined) ?? rawSumRec[k];

      // Xác định phía lời của bảng 4x4 (trục Kèo chấp) để khóa điều kiện Lợi thế / Chịu rủi ro
      let exHouseSpSide: 'HOME' | 'AWAY' | 'EVEN' = 'EVEN';
      const sumHouseSide = String(pickSumField('ex_house_sp_side') || '').toUpperCase();
      if (sumHouseSide === 'HOME' || sumHouseSide === 'AWAY') {
        exHouseSpSide = sumHouseSide;
      } else {
        const g4Ref = preGrid4 || rawM2dFull.grid_4x4 || null;
        if (g4Ref?.marginals?.fav_cover && g4Ref?.marginals?.dog_cover) {
          const fPl = g4Ref.marginals.fav_cover.ev_pl;
          const dPl = g4Ref.marginals.dog_cover.ev_pl;
          const favIsHome = String(g4Ref.fav_team || '').trim().toUpperCase() === homeTeamStr;
          if (fPl !== null && dPl !== null) {
            if (fPl > dPl) exHouseSpSide = favIsHome ? 'HOME' : 'AWAY';
            else if (dPl > fPl) exHouseSpSide = favIsHome ? 'AWAY' : 'HOME';
          }
        }
      }

      // Chấm định hướng v2.1 Final hoàn toàn trên Server (Nguồn A thuần Playbook + Juice, tách Nguồn B)
      const pbSpdOpen = (pickSumField('pb_spd_open') as number | string | null | undefined) ?? mTeaser.spd_open;
      const pbSpdNow = (pickSumField('pb_spd_now') as number | string | null | undefined) ?? frozenSpdNow;
      const pbTotOpen = (pickSumField('pb_tot_open') as number | string | null | undefined) ?? mTeaser.tot_open;
      const pbTotNow = (pickSumField('pb_tot_now') as number | string | null | undefined) ?? frozenTotNow;

      // Bảo vệ tương thích ngược: nếu bản ghi cũ chưa có ex_spd_money_home_pct thì ưu tiên mVip (thuần Playbook) cho Rule Engine
      const hasV21Separated = pickSumField('ex_spd_money_home_pct') !== undefined && pickSumField('ex_spd_money_home_pct') !== null;
      const pbSpdMoney = hasV21Separated
        ? (pickSumField('spd_money_home_pct') as number | string | null | undefined) ?? mVip.spd_money_home
        : mVip.spd_money_home ?? (pickSumField('spd_money_home_pct') as number | string | null | undefined);
      const pbTotMoney = hasV21Separated
        ? (pickSumField('tot_money_over_pct') as number | string | null | undefined) ?? mVip.tot_money_over
        : mVip.tot_money_over ?? (pickSumField('tot_money_over_pct') as number | string | null | undefined);

      const splitsDirection = evaluateMoneyFlowRules(
        {
          sport: row.sport as MatchRow['sport'],
          spd_open: pbSpdOpen,
          spd_now: pbSpdNow,
          tot_open: pbTotOpen,
          tot_now: pbTotNow,
          spd_bets_home: (pickSumField('spd_bets_home_pct') as number | string | null | undefined) ?? mVip.spd_bets_home,
          spd_money_home: pbSpdMoney,
          tot_bets_over: (pickSumField('tot_bets_over_pct') as number | string | null | undefined) ?? mVip.tot_bets_over,
          tot_money_over: pbTotMoney,
          spd_home_price: pickSumField('spd_home_price') as number | string | null | undefined,
          spd_away_price: pickSumField('spd_away_price') as number | string | null | undefined,
          over_price: pickSumField('over_price') as number | string | null | undefined,
          under_price: pickSumField('under_price') as number | string | null | undefined,
          ex_spd_money_home: hasV21Separated
            ? (pickSumField('ex_spd_money_home_pct') as number | string | null | undefined)
            : (pickSumField('spd_money_home_pct') as number | string | null | undefined),
          ex_house_sp_side: exHouseSpSide,
          flag_repricing: Boolean(pickSumField('flag_repricing')),
          flag_news_flip: Boolean(pickSumField('flag_news_flip')),
          splits_age_h: pickSumField('splits_age_h') as number | string | null | undefined,
          is_live_without_pregame: hasStarted && !preSnap,
        },
        isAdminUser
      );

      const cleanPreM2d: BookMapMatrix2D = {
        ...rawM2dFull,
        ingame_current: null,
      };

      if (isAdminUser) {
        return {
          match_key: row.match_key,
          sport: row.sport,
          total_stake_usd: effStake,
          venues: effVenues as BookMapRow['venues'],
          matrix_2d: cleanPreM2d,
          summary: { ...rawSum, splits_direction: splitsDirection },
          updated_at: effUpdatedAt,
          is_locked: false,
          is_public: isPub,
        };
      }

      // Khách / VIP: cắt sạch tên nguồn sàn, prob phân phối chuẩn, Dixon-Coles grid và thông số nhà cái gốc ngay trên Server
      return {
        match_key: row.match_key,
        sport: row.sport,
        total_stake_usd: effStake,
        venues: [],
        matrix_2d: sanitizeMatrixForCustomer(cleanPreM2d),
        summary: {
          ...sanitizeSummaryForCustomer(rawSum),
          splits_direction: splitsDirection,
        },
        updated_at: effUpdatedAt,
        is_locked: false,
        is_public: isPub,
      };
    });

  const bmByKey = new Map<string, BookMapRow>();
  for (const bm of bookMaps) {
    bmByKey.set(bm.match_key, bm);
  }

  let latestUpdated: string | null = null;
  const rawRows: MatchRow[] = freshMatchData.map((row) => {
    const updatedAt = String(row.updated_at || '');
    if (!latestUpdated || (updatedAt && updatedAt > latestUpdated)) {
      latestUpdated = updatedAt;
    }
    const key = String(row.match_key || '');
    const sport = row.sport as MatchRow['sport'];
    const isPub = Boolean(row.is_public);
    const isUnlocked = hasFullAccess || isPub;
    const bm = bmByKey.get(key);

    const homeStr = String(row.home_team || '');
    const awayStr = String(row.away_team || '');
    const rawTeaser = (row.teaser_data || {}) as TeaserData;
    const safeTeaser = isAdminUser ? rawTeaser : sanitizeTeaserForCustomer(sport, rawTeaser, isUnlocked);

    let safeVip: VipData | null = null;
    if (isUnlocked) {
      const rawVip = { ...((row.vip_data || {}) as VipData) };
      delete rawVip.soccer_eval_internal;
      safeVip = isAdminUser
        ? rawVip
        : sanitizeVipForCustomer(sport, rawTeaser, rawVip, homeStr, awayStr);
    }

    const rawNeeds = isUnlocked ? bm?.summary?.vegas_needs || bm?.summary?.diag_note || '' : '';

    return {
      match_key: key,
      sport,
      league: row.league ? String(row.league) : null,
      home_team: String(row.home_team || ''),
      away_team: String(row.away_team || ''),
      kickoff_at: row.kickoff_at ? String(row.kickoff_at) : null,
      status: String(row.status || 'UPCOMING'),
      signal_tier: String(row.signal_tier || 'NONE'),
      is_public: isPub,
      is_locked: !isUnlocked,
      teaser_data: safeTeaser,
      vip_data: safeVip,
      result_data: (row.result_data || {}) as MatchRow['result_data'],
      updated_at: updatedAt,
      book_map_stake: bm?.total_stake_usd ?? 0,
      book_map_needs: isAdminUser ? rawNeeds : sanitizeBookmakerNames('vi', rawNeeds),
    };
  });

  const rows = deduplicateSoccerRows(rawRows);

  const CANON_NBA: Record<string, string> = {
    BRO: 'BKN', BRK: 'BKN', CHO: 'CHA', GS: 'GSW', GOL: 'GSW',
    NO: 'NOP', NOR: 'NOP', NY: 'NYK', PHO: 'PHX', SA: 'SAS',
    SAN: 'SAS', UTAH: 'UTA', WSH: 'WAS',
  };
  const normNba = (c: unknown) => {
    const u = String(c || '').trim().toUpperCase();
    return CANON_NBA[u] || u;
  };
  const unlockedNbaPairs = new Set<string>();
  const unlockedKeys = new Set<string>();
  for (const r of rows) {
    if (!r.is_locked) {
      unlockedKeys.add(r.match_key);
      if (r.sport === 'NBA') {
        unlockedNbaPairs.add(`NBA_${normNba(r.home_team)}_${normNba(r.away_team)}`);
      }
    }
  }
  const modelCardsMap: Record<string, PublicModelCardData> = {};
  for (const mc of mcData || []) {
    const cd = mc.card_data as PublicModelCardData | null;
    if (!cd) continue;
    const mk = mc.match_key ? String(mc.match_key) : '';
    const pairKey = `NBA_${normNba(mc.home_team)}_${normNba(mc.away_team)}`;
    const allowed = hasFullAccess || (mk && unlockedKeys.has(mk)) || unlockedNbaPairs.has(pairKey);
    if (!allowed) continue;
    if (mk && !modelCardsMap[mk]) modelCardsMap[mk] = cd;
    if (!modelCardsMap[pairKey]) modelCardsMap[pairKey] = cd;
  }

  return (
    <MatchesDashboard
      matches={rows}
      bookMaps={bookMaps}
      modelCards={modelCardsMap}
      lastUpdatedIso={latestUpdated}
      serverNowIso={serverNowIso}
      paywallEnabled={paywallEnabled}
      currentUser={currentUser}
      connected={true}
      errorMessage={schemaWarning}
    />
  );
}
