import crypto from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase';

export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const fetchCache = 'force-no-store';

const VALID_SPORTS = new Set(['SOCCER', 'NBA', 'NFL']);

const REAL_BM_SPORTS = new Set(['NBA', 'NFL', 'SOCCER']);
const SOCCER_BM_MIN_STAKE_USD = 5000;

/** Kiểm tra danh sách venues có ít nhất 1 nguồn tiền khớp lệnh thật (Kalshi/Polymarket), loại Hub_Splits/Sample/Betfair ước tính */
function hasRealMoneyVenue(venues: unknown): boolean {
  if (!Array.isArray(venues) || venues.length === 0) return false;
  return venues.some((v) => {
    const vn = v as { name?: unknown; stake_usd?: unknown };
    const nm = String(vn?.name || '').trim().toLowerCase();
    const stk = Number(vn?.stake_usd) || 0;
    if (!(stk > 0)) return false;
    if (!nm || nm.includes('hub_splits') || nm.includes('sample') || nm.includes('betfair')) return false;
    return true;
  });
}


function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a, 'utf8');
  const bb = Buffer.from(b, 'utf8');
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

function toIsoOrNull(val: unknown): string | null {
  if (!val) return null;
  if (typeof val === 'number' && Number.isFinite(val)) {
    const d = new Date(val);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  const s = String(val).trim();
  if (!s) return null;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function normName(s: string): string {
  return String(s || '')
    .replace(/[đĐ]/g, 'd')
    .replace(/[łŁ]/g, 'l')
    .replace(/[øØ]/g, 'o')
    .replace(/ß/g, 'ss')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\b(fc|sc|cf|ac|afc|club|kks|pfc|sk|utd|united|city)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function teamsClose(a: string, b: string): boolean {
  const na = normName(a);
  const nb = normName(b);
  if (!na || !nb) return false;
  if (na === nb || na.includes(nb) || nb.includes(na)) return true;
  const wa = na.split(' ').filter((w) => w.length >= 4);
  return wa.length > 0 && wa.every((w) => nb.includes(w));
}

/** Tạo bản snapshot phẳng (không chứa lồng pregame_snapshot / ingame_current) */
function makeFlatSnapshot(
  capturedAt: string,
  totalStake: number,
  venues: unknown[],
  matrix2d: Record<string, unknown>,
  summary: Record<string, unknown>
): Record<string, unknown> {
  const cleanSummary = { ...summary };
  delete cleanSummary.snapshot_status;
  delete cleanSummary.pregame_frozen_at;
  delete cleanSummary.ingame_updated_at;
  delete cleanSummary.ingame_stake_delta;

  return {
    captured_at: capturedAt,
    total_stake_usd: Number(totalStake) || 0,
    venues: Array.isArray(venues) ? venues : [],
    grid_4x4: matrix2d.grid_4x4 ?? null,
    dynamic: matrix2d.dynamic ?? null,
    static_grid: matrix2d.static_grid ?? null,
    line: matrix2d.line ?? null,
    pl: matrix2d.pl ?? null,
    ou: matrix2d.ou ?? null,
    dc_grid: matrix2d.dc_grid ?? null,
    summary: cleanSummary,
  };
}

export async function POST(req: NextRequest) {
  const expectedSecret = (process.env.SYNC_SECRET || '').trim();
  if (!expectedSecret) {
    return NextResponse.json(
      { ok: false, error: 'Server thiếu SYNC_SECRET.' },
      { status: 500 }
    );
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json(
      { ok: false, error: 'JSON không hợp lệ.' },
      { status: 400 }
    );
  }

  const headerSecret = (req.headers.get('x-sync-secret') || '').trim();
  const bodySecret = typeof body.secret === 'string' ? body.secret.trim() : '';
  const provided = headerSecret || bodySecret;

  if (!provided || !safeEqual(provided, expectedSecret)) {
    return NextResponse.json(
      { ok: false, error: 'Sai mã SYNC_SECRET.' },
      { status: 401 }
    );
  }

  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return NextResponse.json(
      { ok: false, error: 'Server thiếu cấu hình Supabase.' },
      { status: 500 }
    );
  }

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  // Chế độ phụ: cập nhật Top 2 Check từ project Odds_o25 mà không tạo trận trùng
  if (body.action === 'enrich_top2' && Array.isArray(body.items)) {
    const { data: soccerRows, error: fetchErr } = await supabase
      .from('matches')
      .select('match_key, home_team, away_team, kickoff_at, teaser_data, vip_data')
      .eq('sport', 'SOCCER')
      .limit(500);

    if (fetchErr) {
      return NextResponse.json({ ok: false, error: fetchErr.message }, { status: 500 });
    }

    let updated = 0;
    for (const rawItem of body.items) {
      const it = rawItem as Record<string, unknown>;
      const home = String(it.home_team || '').trim();
      const away = String(it.away_team || '').trim();
      const summary = String(it.top2_summary || '').trim();
      const detail = String(it.top2_detail || summary).trim();
      const koIso = toIsoOrNull(it.kickoff_at);
      if (!home || !away || !summary) continue;

      const match = (soccerRows || []).find((row) => {
        const samePair =
          (teamsClose(row.home_team, home) && teamsClose(row.away_team, away)) ||
          (teamsClose(row.home_team, away) && teamsClose(row.away_team, home));
        if (!samePair) return false;
        if (koIso && row.kickoff_at) {
          const diffH = Math.abs(Date.parse(koIso) - Date.parse(row.kickoff_at)) / 3600000;
          if (diffH > 12) return false;
        }
        return true;
      });

      if (!match) continue;
      const newTeaser = { ...((match.teaser_data as Record<string, unknown>) || {}), top2_summary: summary };
      const newVip = { ...((match.vip_data as Record<string, unknown>) || {}), top2_detail: detail };

      const { error: updErr } = await supabase
        .from('matches')
        .update({ teaser_data: newTeaser, vip_data: newVip, updated_at: nowIso })
        .eq('match_key', match.match_key);

      if (!updErr) updated++;
    }

    revalidatePath('/');
    return NextResponse.json({ ok: true, action: 'enrich_top2', updated });
  }


  // Chế độ phụ 2: Thu dữ liệu ngầm Pha 1 Bóng đá (Betfair + Pinnacle lát cắt trước trận)
  if (body.action === 'soccer_phase1') {
    const rawFixtures = Array.isArray(body.fixtures) ? body.fixtures : [];
    const rawSnapshots = Array.isArray(body.snapshots) ? body.snapshots : [];

    const validKoById = new Map<string, number>();
    const cleanFixtures: Array<Record<string, unknown>> = [];

    for (const rawF of rawFixtures) {
      const f = rawF as Record<string, unknown>;
      const fid = String(f.fixture_id || '').trim();
      const home = String(f.home_team || '').trim();
      const away = String(f.away_team || '').trim();
      const koIso = toIsoOrNull(f.kickoff_at);
      if (!fid || !home || !away || !koIso) continue;
      const koMs = Date.parse(koIso);
      if (Number.isNaN(koMs) || koMs <= nowMs) continue; // Khóa cứng trước trận
      validKoById.set(fid, koMs);

      const isClosing = Boolean(f.is_closing_window) || (koMs - nowMs) <= 20 * 60000;
      const numOrNull = (v: unknown) => {
        if (v === null || v === undefined || v === '') return null;
        const n = Number(v);
        return Number.isFinite(n) ? n : null;
      };

      const rowObj: Record<string, unknown> = {
        fixture_id: fid,
        oddspapi_id: f.oddspapi_id ? String(f.oddspapi_id).trim() : null,
        league: f.league ? String(f.league).trim() : 'Soccer',
        home_team: home,
        away_team: away,
        kickoff_at: koIso,
        status: 'UPCOMING',
        currency: String(f.currency || 'EUR').trim().toUpperCase(),
        latest_bf_vol_1x2: Number(f.latest_bf_vol_1x2) || 0,
        latest_bf_vol_ou: Number(f.latest_bf_vol_ou) || 0,
        has_anomaly: Boolean(f.has_anomaly),
        anomaly_note: f.anomaly_note ? String(f.anomaly_note).slice(0, 300) : null,
        signal_summary:
          f.signal_summary && typeof f.signal_summary === 'object' ? f.signal_summary : {},
        updated_at: nowIso,
      };
      if (isClosing || numOrNull(f.pin_h) !== null) {
        rowObj.closing_pin_h = numOrNull(f.pin_h);
        rowObj.closing_pin_x = numOrNull(f.pin_x);
        rowObj.closing_pin_a = numOrNull(f.pin_a);
        rowObj.closing_tot_line = numOrNull(f.tot_line);
        rowObj.closing_pin_over = numOrNull(f.pin_over);
        rowObj.closing_pin_under = numOrNull(f.pin_under);
        rowObj.closing_bf_h = numOrNull(f.bf_h);
        rowObj.closing_bf_x = numOrNull(f.bf_x);
        rowObj.closing_bf_a = numOrNull(f.bf_a);
        rowObj.closing_captured_at = nowIso;
      }
      cleanFixtures.push(rowObj);
    }

    // Đọc snapshot_count cũ để cộng dồn chính xác
    const fixIds = cleanFixtures.map((f) => String(f.fixture_id));
    const prevCountMap = new Map<string, number>();
    const prevAnomalyMap = new Map<string, boolean>();
    if (fixIds.length > 0) {
      const { data: prevFix } = await supabase
        .from('soccer_fixtures')
        .select('fixture_id, snapshot_count, has_anomaly')
        .in('fixture_id', fixIds);
      for (const pf of prevFix || []) {
        prevCountMap.set(String(pf.fixture_id), Number(pf.snapshot_count) || 0);
        prevAnomalyMap.set(String(pf.fixture_id), Boolean(pf.has_anomaly));
      }
    }

    const cleanSnapshots: Array<Record<string, unknown>> = [];
    const addedCountByFix = new Map<string, number>();
    for (const rawS of rawSnapshots) {
      const s = rawS as Record<string, unknown>;
      const fid = String(s.fixture_id || '').trim();
      const koMs = validKoById.get(fid);
      if (!fid || !koMs) continue;
      const capIso = toIsoOrNull(s.captured_at) || nowIso;
      const capMs = Date.parse(capIso);
      if (Number.isNaN(capMs) || capMs >= koMs) continue; // Tuyệt đối không nhận lát cắt sau giờ đá

      const market = String(s.market || '').trim().toUpperCase();
      const side = String(s.side || '').trim().toUpperCase();
      if (!market || !side) continue;

      const numOrNull = (v: unknown) => {
        if (v === null || v === undefined || v === '') return null;
        const n = Number(v);
        return Number.isFinite(n) ? n : null;
      };

      cleanSnapshots.push({
        fixture_id: fid,
        captured_at: capIso,
        mins_to_ko: Math.max(1, Math.floor((koMs - capMs) / 60000)),
        market,
        line: numOrNull(s.line),
        side,
        bf_price: numOrNull(s.bf_price),
        pin_price: numOrNull(s.pin_price),
        cum_vol: Number(s.cum_vol) || 0,
        delta_vol: Number(s.delta_vol) || 0,
        delta_price: numOrNull(s.delta_price),
        flow_type: String(s.flow_type || 'NEUTRAL').trim().toUpperCase(),
        is_anomaly: Boolean(s.is_anomaly),
      });
      addedCountByFix.set(fid, (addedCountByFix.get(fid) || 0) + 1);
    }

    for (const f of cleanFixtures) {
      const fid = String(f.fixture_id);
      f.snapshot_count = (prevCountMap.get(fid) || 0) + (addedCountByFix.get(fid) || 0);
      f.has_anomaly = Boolean(f.has_anomaly) || Boolean(prevAnomalyMap.get(fid));
    }

    let fixturesUpserted = 0;
    for (let i = 0; i < cleanFixtures.length; i += 50) {
      const chunk = cleanFixtures.slice(i, i + 50);
      const { error } = await supabase
        .from('soccer_fixtures')
        .upsert(chunk, { onConflict: 'fixture_id' });
      if (error) {
        return NextResponse.json(
          { ok: false, stage: 'soccer_fixtures', error: error.message },
          { status: 500 }
        );
      }
      fixturesUpserted += chunk.length;
    }

    let snapshotsInserted = 0;
    for (let i = 0; i < cleanSnapshots.length; i += 100) {
      const chunk = cleanSnapshots.slice(i, i + 100);
      const { error } = await supabase.from('soccer_bf_snapshots').insert(chunk);
      if (error) {
        return NextResponse.json(
          { ok: false, stage: 'soccer_bf_snapshots', error: error.message },
          { status: 500 }
        );
      }
      snapshotsInserted += chunk.length;
    }

    return NextResponse.json({
      ok: true,
      action: 'soccer_phase1',
      fixtures_upserted: fixturesUpserted,
      snapshots_inserted: snapshotsInserted,
      synced_at: nowIso,
    });
  }

  // Chế độ chính: upsert matches + book_maps (có đóng băng Snapshot Trước trận)
  const rawMatches = Array.isArray(body.matches) ? body.matches : [];
  const rawBookMaps = Array.isArray(body.book_maps) ? body.book_maps : [];

  const cleanMatches = rawMatches
    .map((m) => {
      const item = m as Record<string, unknown>;
      const matchKey = String(item.match_key || '').trim();
      const sport = String(item.sport || '').trim().toUpperCase();
      const home = String(item.home_team || '').trim();
      const away = String(item.away_team || '').trim();
      if (!matchKey || !VALID_SPORTS.has(sport) || !home || !away) return null;

      return {
        match_key: matchKey,
        sport,
        league: item.league ? String(item.league).trim() : null,
        home_team: home,
        away_team: away,
        kickoff_at: toIsoOrNull(item.kickoff_at),
        status: String(item.status || 'UPCOMING').trim().toUpperCase(),
        signal_tier: String(item.signal_tier || 'NONE').trim().toUpperCase(),
        teaser_data:
          item.teaser_data && typeof item.teaser_data === 'object' ? item.teaser_data : {},
        vip_data:
          item.vip_data && typeof item.vip_data === 'object' ? item.vip_data : {},
        result_data:
          item.result_data && typeof item.result_data === 'object' ? item.result_data : {},
        updated_at: nowIso,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  // Bảo toàn giờ đá (kickoff_at) đã lưu và kết quả soccer_eval đã duyệt ở /admin/soccer
  const incomingKeys = cleanMatches.map((m) => m.match_key);
  const existingPrevMap = new Map<
    string,
    { teaser: Record<string, unknown>; vip: Record<string, unknown>; tier: string; kickoff_at: string | null }
  >();
  for (let i = 0; i < incomingKeys.length; i += 100) {
    const keyChunk = incomingKeys.slice(i, i + 100);
    const { data: prevRows } = await supabase
      .from('matches')
      .select('match_key, kickoff_at, teaser_data, vip_data, signal_tier')
      .in('match_key', keyChunk);
    for (const pr of prevRows || []) {
      const pt = (pr.teaser_data || {}) as Record<string, unknown>;
      const pv = (pr.vip_data || {}) as Record<string, unknown>;
      existingPrevMap.set(pr.match_key, {
        teaser: pt,
        vip: pv,
        tier: String(pr.signal_tier || 'NONE'),
        kickoff_at: pr.kickoff_at ? String(pr.kickoff_at) : null,
      });
    }
  }

  const mergedMatches = cleanMatches.map((m) => {
    const prev = existingPrevMap.get(m.match_key);
    if (!prev) return m;

    // Không bao giờ để kickoff_at = null ghi đè mất giờ đá đã biết trước đó
    const finalKickoff = m.kickoff_at || prev.kickoff_at;
    const koMs = finalKickoff ? Date.parse(finalKickoff) : NaN;
    const finalStatus =
      m.status === 'FINISHED'
        ? 'FINISHED'
        : !Number.isNaN(koMs) && koMs <= nowMs
        ? 'LIVE_OR_DONE'
        : m.status;

    const matchStarted = !Number.isNaN(koMs) && koMs <= nowMs;
    const nextTeaser = { ...(m.teaser_data as Record<string, unknown>) };
    if (matchStarted && (m.sport === 'NBA' || m.sport === 'NFL')) {
      // Khóa cứng mốc kèo trước trận: tuyệt đối không cho kèo live ghi đè lên teaser_data sau giờ bóng lăn
      if (prev.teaser.spd_open !== undefined && prev.teaser.spd_open !== null) nextTeaser.spd_open = prev.teaser.spd_open;
      if (prev.teaser.spd_now !== undefined && prev.teaser.spd_now !== null) nextTeaser.spd_now = prev.teaser.spd_now;
      if (prev.teaser.tot_open !== undefined && prev.teaser.tot_open !== null) nextTeaser.tot_open = prev.teaser.tot_open;
      if (prev.teaser.tot_now !== undefined && prev.teaser.tot_now !== null) nextTeaser.tot_now = prev.teaser.tot_now;
    }

    const nextVip = { ...(m.vip_data as Record<string, unknown>) };
    if (matchStarted && (m.sport === 'NBA' || m.sport === 'NFL')) {
      if (prev.vip.spd_bets_home !== undefined && prev.vip.spd_bets_home !== null) nextVip.spd_bets_home = prev.vip.spd_bets_home;
      if (prev.vip.spd_money_home !== undefined && prev.vip.spd_money_home !== null) nextVip.spd_money_home = prev.vip.spd_money_home;
      if (prev.vip.tot_bets_over !== undefined && prev.vip.tot_bets_over !== null) nextVip.tot_bets_over = prev.vip.tot_bets_over;
      if (prev.vip.tot_money_over !== undefined && prev.vip.tot_money_over !== null) nextVip.tot_money_over = prev.vip.tot_money_over;
    }
    if (prev.vip.soccer_eval) nextVip.soccer_eval = prev.vip.soccer_eval;
    if (prev.vip.soccer_eval_internal) nextVip.soccer_eval_internal = prev.vip.soccer_eval_internal;
    if (prev.vip.nfl_t90) {
      nextVip.nfl_t90 = prev.vip.nfl_t90;
      const t90Rec = prev.vip.nfl_t90 as Record<string, unknown>;
      if (
        (nextVip.model_total === null || nextVip.model_total === undefined || nextVip.model_total === '') &&
        t90Rec.model_total !== undefined &&
        t90Rec.model_total !== null
      ) {
        nextVip.model_total = t90Rec.model_total;
      }
    }
    const rank = (t: string) => (t === 'SHARP' ? 3 : t === 'GOOD' ? 2 : t === 'WATCH' ? 1 : 0);
    const bestTier =
      (prev.vip.soccer_eval || prev.vip.soccer_eval_internal) &&
      rank(prev.tier) > rank(m.signal_tier)
        ? prev.tier
        : m.signal_tier;

    return {
      ...m,
      kickoff_at: finalKickoff,
      status: finalStatus,
      teaser_data: nextTeaser,
      vip_data: nextVip,
      signal_tier: bestTier,
    };
  });

  let matchesUpserted = 0;
  for (let i = 0; i < mergedMatches.length; i += 100) {
    const chunk = mergedMatches.slice(i, i + 100);
    const { error } = await supabase
      .from('matches')
      .upsert(chunk, { onConflict: 'match_key' });
    if (error) {
      return NextResponse.json(
        { ok: false, stage: 'matches', error: error.message },
        { status: 500 }
      );
    }
    matchesUpserted += chunk.length;
  }

  let bookMapsUpserted = 0;
  let bookMapsSkippedTotal = 0;
  if (rawBookMaps.length > 0) {
    const candidateKeys = Array.from(
      new Set(
        rawBookMaps
          .map((bm) => String((bm as Record<string, unknown>).match_key || '').trim())
          .filter(Boolean)
      )
    );

    const [{ data: existingMatchRows }, { data: existingBmRows }] = await Promise.all([
      supabase.from('matches').select('match_key, kickoff_at').in('match_key', candidateKeys),
      supabase
        .from('book_maps')
        .select('match_key, total_stake_usd, venues, matrix_2d, summary, updated_at')
        .in('match_key', candidateKeys),
    ]);

    const kickoffByKey = new Map<string, number | null>();
    for (const r of existingMatchRows || []) {
      const ms = r.kickoff_at ? Date.parse(r.kickoff_at) : NaN;
      kickoffByKey.set(r.match_key, Number.isNaN(ms) ? null : ms);
    }

    const prevBmByKey = new Map<string, Record<string, unknown>>();
    for (const r of existingBmRows || []) {
      prevBmByKey.set(r.match_key, r as Record<string, unknown>);
    }

    let bookMapsSkipped = 0;
    const cleanBookMaps = rawBookMaps
      .map((bm) => {
        const item = bm as Record<string, unknown>;
        const matchKey = String(item.match_key || '').trim();
        const sport = String(item.sport || '').trim().toUpperCase();
        // PA 3A: chỉ nhận Book Map tiền thật cho NBA & NFL (loại SOCCER)
        if (!matchKey || !REAL_BM_SPORTS.has(sport) || !kickoffByKey.has(matchKey)) {
          bookMapsSkipped++;
          return null;
        }

        const koMs = kickoffByKey.get(matchKey);
        const hasStarted = koMs !== null && koMs !== undefined && nowMs >= koMs;
        // KHÓA CỨNG PREGAME: khi đã tới/quá giờ bóng lăn thì TUYỆT ĐỐI không ghi đè hoặc tạo mới book_map
        if (hasStarted) {
          bookMapsSkipped++;
          return null;
        }

        const incomingStake = Number(item.total_stake_usd) || 0;
        const incomingVenues = Array.isArray(item.venues) ? item.venues : [];
        // CHỈ NHẬN TIỀN THẬT: chặn Hub_Splits, Sample, hoặc dữ liệu rỗng
        if (!(incomingStake > 0) || !hasRealMoneyVenue(incomingVenues)) {
          bookMapsSkipped++;
          return null;
        }
        // Riêng Bóng đá: bắt buộc đạt sàn thanh khoản tiền thật USD tối thiểu (chống giải nhỏ méo tín hiệu)
        if (sport === 'SOCCER' && incomingStake < SOCCER_BM_MIN_STAKE_USD) {
          bookMapsSkipped++;
          return null;
        }

        const incomingMatrix =
          item.matrix_2d && typeof item.matrix_2d === 'object'
            ? { ...(item.matrix_2d as Record<string, unknown>) }
            : {};
        const incomingSummary =
          item.summary && typeof item.summary === 'object'
            ? { ...(item.summary as Record<string, unknown>) }
            : {};

        // Loại bỏ trường snapshot lồng nếu client vô tình gửi
        delete incomingMatrix.pregame_snapshot;
        delete incomingMatrix.ingame_current;

        const prevRow = prevBmByKey.get(matchKey);
        const prevSummary =
          prevRow && prevRow.summary && typeof prevRow.summary === 'object'
            ? (prevRow.summary as Record<string, unknown>)
            : null;
        const prevStake = prevRow ? Number(prevRow.total_stake_usd) || 0 : null;
        const prevEv = prevSummary ? prevSummary.expected_pl ?? null : null;
        const incEv = incomingSummary.expected_pl ?? null;
        const prevVenuesSig = prevRow ? JSON.stringify(prevRow.venues || []) : '';
        const incVenuesSig = JSON.stringify(incomingVenues || []);
        const moneyMoved =
          !prevRow ||
          prevStake !== incomingStake ||
          prevEv !== incEv ||
          prevVenuesSig !== incVenuesSig;
        const moneyChangedAt = moneyMoved
          ? nowIso
          : String(prevSummary?.money_changed_at || prevRow.updated_at || nowIso);

        // Lưu vết bước nhảy thanh khoản T-120 & T-20 trước giờ bóng lăn (không lộ tên sàn)
        let stakeT120: number | null =
          prevSummary && typeof prevSummary.stake_t120_usd === 'number' && prevSummary.stake_t120_usd > 0
            ? prevSummary.stake_t120_usd
            : null;
        let stakeT20: number | null =
          prevSummary && typeof prevSummary.stake_t20_usd === 'number' && prevSummary.stake_t20_usd > 0
            ? prevSummary.stake_t20_usd
            : null;
        if (koMs !== null && koMs !== undefined) {
          const minsToKo = (koMs - nowMs) / 60000;
          if (minsToKo >= 95 && minsToKo <= 155 && stakeT120 === null) {
            stakeT120 = Math.round(incomingStake);
          } else if (minsToKo >= 14 && minsToKo <= 35) {
            stakeT20 = Math.round(incomingStake);
          }
        }

        const enrichedSummary: Record<string, unknown> = {
          ...incomingSummary,
          money_changed_at: moneyChangedAt,
          stake_t120_usd: stakeT120,
          stake_t20_usd: stakeT20,
        };

        const incomingSnap = makeFlatSnapshot(
          nowIso,
          incomingStake,
          incomingVenues,
          incomingMatrix,
          enrichedSummary
        );

        // Chế độ Pregame-only: không ghi ingame_current
        const finalMatrix: Record<string, unknown> = {
          ...incomingMatrix,
          pregame_snapshot: incomingSnap,
          ingame_current: null,
        };
        const finalSummary: Record<string, unknown> = {
          ...enrichedSummary,
          is_live: false,
          snapshot_status: 'PREGAME_ONLY',
          pregame_frozen_at: null,
          ingame_updated_at: null,
          ingame_stake_delta: 0,
        };

        return {
          match_key: matchKey,
          sport,
          total_stake_usd: incomingStake,
          venues: incomingVenues,
          matrix_2d: finalMatrix,
          summary: finalSummary,
          updated_at: nowIso,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    for (let i = 0; i < cleanBookMaps.length; i += 50) {
      const chunk = cleanBookMaps.slice(i, i + 50);
      const { error } = await supabase
        .from('book_maps')
        .upsert(chunk, { onConflict: 'match_key' });
      if (error) {
        return NextResponse.json(
          { ok: false, stage: 'book_maps', error: error.message },
          { status: 500 }
        );
      }
      bookMapsUpserted += chunk.length;
    }
    bookMapsSkippedTotal = bookMapsSkipped;
  }

  revalidatePath('/');

  return NextResponse.json({
    ok: true,
    source: body.source || 'unknown',
    matches_upserted: matchesUpserted,
    book_maps_upserted: bookMapsUpserted,
    book_maps_skipped: bookMapsSkippedTotal,
    synced_at: nowIso,
  });
}
