import { getSupabaseAdmin, isPaywallEnabled, type MatchRow } from '@/lib/supabase';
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
        lastUpdatedIso={null}
        serverNowIso={serverNowIso}
        paywallEnabled={paywallEnabled}
        connected={false}
        bookMapCount={0}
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
      .limit(200),
    supabase.from('book_maps').select('match_key, total_stake_usd, summary'),
  ]);

  if (matchErr) {
    return (
      <MatchesDashboard
        matches={[]}
        lastUpdatedIso={null}
        serverNowIso={serverNowIso}
        paywallEnabled={paywallEnabled}
        connected={false}
        bookMapCount={0}
        errorMessage={`Lỗi truy vấn Supabase: ${matchErr.message}`}
      />
    );
  }

  const bmByKey = new Map<string, { stake: number; needs: string }>();
  for (const row of bmData || []) {
    const summary = (row.summary || {}) as Record<string, unknown>;
    const needs = String(summary.vegas_needs || '');
    bmByKey.set(row.match_key, {
      stake: Number(row.total_stake_usd) || 0,
      needs,
    });
  }

  let latestUpdated: string | null = null;
  const rows: MatchRow[] = (matchData || []).map((row) => {
    if (!latestUpdated || (row.updated_at && row.updated_at > latestUpdated)) {
      latestUpdated = row.updated_at;
    }
    const bm = bmByKey.get(row.match_key);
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
      // Nếu bật paywall: cắt bỏ hoàn toàn vip_data ngay tại server trước khi gửi xuống trình duyệt
      vip_data: paywallEnabled ? null : ((row.vip_data || {}) as MatchRow['vip_data']),
      result_data: (row.result_data || {}) as MatchRow['result_data'],
      updated_at: row.updated_at,
      book_map_stake: bm?.stake ?? 0,
      book_map_needs: bm?.needs ?? '',
    };
  });

  return (
    <MatchesDashboard
      matches={rows}
      lastUpdatedIso={latestUpdated}
      serverNowIso={serverNowIso}
      paywallEnabled={paywallEnabled}
      connected={true}
      bookMapCount={bmData?.length ?? 0}
    />
  );
}
