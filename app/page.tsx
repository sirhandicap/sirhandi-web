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
  return {
    vegas_needs: raw.vegas_needs ? sanitizeBookmakerNames('vi', raw.vegas_needs) : undefined,
    spread_needs: raw.spread_needs ? sanitizeBookmakerNames('vi', raw.spread_needs) : undefined,
    total_needs: raw.total_needs ? sanitizeBookmakerNames('vi', raw.total_needs) : undefined,
    expected_pl: raw.expected_pl ?? null,
    spd_money_home_pct: raw.spd_money_home_pct ?? null,
    tot_money_over_pct: raw.tot_money_over_pct ?? null,
    spd_bets_home_pct: raw.spd_bets_home_pct ?? null,
    tot_bets_over_pct: raw.tot_bets_over_pct ?? null,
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
    pregame_snapshot: sanitizeSnapshotForCustomer(m2d.pregame_snapshot),
    ingame_current: null,
  };
}

function sanitizeTeaserForCustomer(raw: TeaserData | null | undefined): TeaserData {
  if (!raw) return {};
  const mergedOdds = raw.odds_1x || raw.odds_pin || null;
  return {
    spd_open: raw.spd_open ?? null,
    spd_now: raw.spd_now ?? null,
    tot_open: raw.tot_open ?? null,
    tot_now: raw.tot_now ?? null,
    splits_flag: raw.splits_flag ? sanitizeBookmakerNames('vi', raw.splits_flag) : undefined,
    line_move: raw.line_move ? sanitizeBookmakerNames('vi', raw.line_move) : undefined,
    odds_1x: mergedOdds,
    book_stake_usd: raw.book_stake_usd ?? null,
    venue_weather: raw.venue_weather,
    lineup_status: raw.lineup_status,
  };
}

function sanitizeVipForCustomer(
  sport: MatchRow['sport'],
  raw: VipData | null | undefined
): VipData {
  if (!raw) return {};
  if (sport === 'SOCCER') {
    const cleanEval = raw.soccer_eval
      ? {
          o25_verdict: raw.soccer_eval.o25_verdict,
          o25_label: raw.soccer_eval.o25_label,
          ah_line: raw.soccer_eval.ah_line,
          ah_verdict: sanitizeBookmakerNames('vi', raw.soccer_eval.ah_verdict),
          deep_trap: raw.soccer_eval.deep_trap,
          approved_at: raw.soccer_eval.approved_at,
        }
      : null;
    return {
      o25_implied_1x: raw.o25_implied_1x ?? raw.o25_implied_pin ?? null,
      soccer_eval: cleanEval,
    };
  }

  // NBA / NFL: giữ dự phóng đầu ra & splits tổng hợp, ẩn hoàn toàn sim_id, ghi chú nội bộ và nguồn
  return {
    model_spread: raw.model_spread ?? null,
    model_total: raw.model_total ?? null,
    proj_away: raw.proj_away ?? null,
    proj_home: raw.proj_home ?? null,
    home_win_prob: raw.home_win_prob ?? null,
    edge_spd: raw.edge_spd ?? null,
    edge_tot: raw.edge_tot ?? null,
    spd_bets_home: raw.spd_bets_home ?? null,
    spd_money_home: raw.spd_money_home ?? null,
    tot_bets_over: raw.tot_bets_over ?? null,
    tot_money_over: raw.tot_money_over ?? null,
  };
}

function deduplicateSoccerRows(rows: MatchRow[]): MatchRow[] {
  const out: MatchRow[] = [];
  const soccerIndexBySig = new Map<string, number>();

  const scoreRow = (m: MatchRow): number => {
    let sc = 0;
    if (m.is_public) sc += 200;
    if (m.vip_data?.soccer_eval) sc += 100;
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
      if (winner.vip_data && !winner.vip_data.soccer_eval && loser.vip_data?.soccer_eval) {
        winner.vip_data = { ...winner.vip_data, soccer_eval: loser.vip_data.soccer_eval };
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
      // PA 3A: ẩn hoàn toàn Bóng đá khỏi mục Kịch bản nhà cái
      const sp = String(row.sport || '').toUpperCase();
      if (sp !== 'NBA' && sp !== 'NFL') return false;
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

      // Chấm định hướng Betting Splits hoàn toàn trên Server (không lộ rule/ngưỡng cho trình duyệt khách)
      const splitsDirection = evaluateMoneyFlowRules(
        {
          sport: row.sport as MatchRow['sport'],
          spd_open: mTeaser.spd_open,
          spd_now: frozenSpdNow,
          tot_open: mTeaser.tot_open,
          tot_now: frozenTotNow,
          spd_bets_home: (hasStarted ? preSum?.spd_bets_home_pct : undefined) ?? rawSum.spd_bets_home_pct ?? mVip.spd_bets_home,
          spd_money_home: (hasStarted ? preSum?.spd_money_home_pct : undefined) ?? rawSum.spd_money_home_pct ?? mVip.spd_money_home,
          tot_bets_over: (hasStarted ? preSum?.tot_bets_over_pct : undefined) ?? rawSum.tot_bets_over_pct ?? mVip.tot_bets_over,
          tot_money_over: (hasStarted ? preSum?.tot_money_over_pct : undefined) ?? rawSum.tot_money_over_pct ?? mVip.tot_money_over,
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

    const rawTeaser = (row.teaser_data || {}) as TeaserData;
    const safeTeaser = isAdminUser ? rawTeaser : sanitizeTeaserForCustomer(rawTeaser);

    let safeVip: VipData | null = null;
    if (isUnlocked) {
      const rawVip = { ...((row.vip_data || {}) as VipData) };
      delete rawVip.soccer_eval_internal;
      safeVip = isAdminUser ? rawVip : sanitizeVipForCustomer(sport, rawVip);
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
