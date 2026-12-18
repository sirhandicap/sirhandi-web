import { unstable_noStore as noStore } from 'next/cache';
import {
  getSupabaseAdmin,
  isPaywallEnabled,
  type BookMapRow,
  type MatchRow,
  type VipData,
} from '@/lib/supabase';
import { soccerPairSignature, tierRank } from '@/lib/format';
import { MatchesDashboard } from '@/components/MatchesDashboard';

export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const fetchCache = 'force-no-store';

function deduplicateSoccerRows(rows: MatchRow[]): MatchRow[] {
  const out: MatchRow[] = [];
  const soccerIndexBySig = new Map<string, number>();

  const scoreRow = (m: MatchRow): number => {
    let sc = 0;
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
  // Giữ trận từ 24 giờ trước trở đi để đối chiếu kết quả, tự động loại trận quá cũ
  const cutoff24hIso = new Date(nowMs - 24 * 3600 * 1000).toISOString();
  const paywallEnabled = isPaywallEnabled();
  const supabase = getSupabaseAdmin();

  if (!supabase) {
    return (
      <MatchesDashboard
        matches={[]}
        bookMaps={[]}
        lastUpdatedIso={null}
        serverNowIso={serverNowIso}
        paywallEnabled={paywallEnabled}
        connected={false}
        errorMessage="Chưa tìm thấy biến môi trường NEXT_PUBLIC_SUPABASE_URL hoặc SUPABASE_SECRET_KEY trên Vercel."
      />
    );
  }

  const [{ data: matchData, error: matchErr }, { data: bmData }] = await Promise.all([
    supabase
      .from('matches')
      .select(
        'match_key, sport, league, home_team, away_team, kickoff_at, status, signal_tier, teaser_data, vip_data, result_data, updated_at'
      )
      .or(`kickoff_at.gte.${cutoff24hIso},kickoff_at.is.null`)
      .order('kickoff_at', { ascending: true, nullsFirst: false })
      .limit(250),
    supabase
      .from('book_maps')
      .select('match_key, sport, total_stake_usd, venues, matrix_2d, summary, updated_at')
      .order('total_stake_usd', { ascending: false })
      .limit(150),
  ]);

  if (matchErr) {
    return (
      <MatchesDashboard
        matches={[]}
        bookMaps={[]}
        lastUpdatedIso={null}
        serverNowIso={serverNowIso}
        paywallEnabled={paywallEnabled}
        connected={false}
        errorMessage={`Lỗi truy vấn Supabase: ${matchErr.message}`}
      />
    );
  }

  const activeKeySet = new Set((matchData || []).map((r) => r.match_key));
  const bookMaps: BookMapRow[] = (bmData || [])
    .filter((row) => activeKeySet.has(row.match_key))
    .map((row) => ({
      match_key: row.match_key,
      sport: row.sport,
      total_stake_usd: Number(row.total_stake_usd) || 0,
      venues: (Array.isArray(row.venues) ? row.venues : []) as BookMapRow['venues'],
      matrix_2d: (row.matrix_2d || {}) as BookMapRow['matrix_2d'],
      summary: (row.summary || {}) as BookMapRow['summary'],
      updated_at: row.updated_at,
    }));

  const bmByKey = new Map<string, BookMapRow>();
  for (const bm of bookMaps) {
    bmByKey.set(bm.match_key, bm);
  }

  let latestUpdated: string | null = null;
  const rawRows: MatchRow[] = (matchData || []).map((row) => {
    if (!latestUpdated || (row.updated_at && row.updated_at > latestUpdated)) {
      latestUpdated = row.updated_at;
    }
    const bm = bmByKey.get(row.match_key);

    let safeVip: VipData | null = null;
    if (!paywallEnabled) {
      const rawVip = { ...((row.vip_data || {}) as VipData) };
      delete rawVip.soccer_eval_internal;
      safeVip = rawVip;
    }

    return {
      match_key: row.match_key,
      sport: row.sport,
      league: row.league,
      home_team: row.home_team,
      away_team: row.away_team,
      kickoff_at: row.kickoff_at,
      status: row.status,
      signal_tier: row.signal_tier,
      teaser_data: (row.teaser_data || {}) as MatchRow['teaser_data'],
      vip_data: safeVip,
      result_data: (row.result_data || {}) as MatchRow['result_data'],
      updated_at: row.updated_at,
      book_map_stake: bm?.total_stake_usd ?? 0,
      book_map_needs: bm?.summary?.vegas_needs || bm?.summary?.diag_note || '',
    };
  });

  const rows = deduplicateSoccerRows(rawRows);

  return (
    <MatchesDashboard
      matches={rows}
      bookMaps={bookMaps}
      lastUpdatedIso={latestUpdated}
      serverNowIso={serverNowIso}
      paywallEnabled={paywallEnabled}
      connected={true}
    />
  );
}
