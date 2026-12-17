import {
  getSupabaseAdmin,
  isPaywallEnabled,
  type BookMapRow,
  type MatchRow,
  type VipData,
} from '@/lib/supabase';
import { MatchesDashboard } from '@/components/MatchesDashboard';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  const serverNowIso = new Date().toISOString();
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
      .order('kickoff_at', { ascending: true, nullsFirst: false })
      .limit(250),
    supabase
      .from('book_maps')
      .select('match_key, sport, total_stake_usd, venues, matrix_2d, summary, updated_at')
      .order('total_stake_usd', { ascending: false })
      .limit(120),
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

  const bookMaps: BookMapRow[] = (bmData || []).map((row) => ({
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
  const rows: MatchRow[] = (matchData || []).map((row) => {
    if (!latestUpdated || (row.updated_at && row.updated_at > latestUpdated)) {
      latestUpdated = row.updated_at;
    }
    const bm = bmByKey.get(row.match_key);

    // Luôn tách bỏ lớp đánh giá nội bộ trước khi gửi xuống trang khách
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
