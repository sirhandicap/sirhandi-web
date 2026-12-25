import { getSupabaseAdmin } from '@/lib/supabase';
import { PublicPickHistory, type PublicPickItem } from '@/components/PublicPickHistory';

export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const fetchCache = 'force-no-store';

export default async function PublicHistoryPage() {
  const supabase = getSupabaseAdmin();
  let picks: PublicPickItem[] = [];

  if (supabase) {
    // Chỉ lấy các lựa chọn ĐÃ CÓ KẾT QUẢ từ 22/12/2026 (tuyệt đối không lộ kèo PENDING của VIP)
    const { data } = await supabase
      .from('pick_history')
      .select(
        'id, sport, slate_date, kickoff_at, home_team, away_team, market, pick_text, tier, units, odds, stage, status, home_score, away_score, pnl_units'
      )
      .in('status', ['WIN', 'LOSS', 'PUSH'])
      .gte('slate_date', '2026-12-22')
      .order('slate_date', { ascending: false })
      .order('kickoff_at', { ascending: false, nullsFirst: false })
      .order('created_at', { ascending: false })
      .limit(1000);

    if (Array.isArray(data)) {
      picks = data as PublicPickItem[];
    }
  }

  return <PublicPickHistory picks={picks} />;
}
