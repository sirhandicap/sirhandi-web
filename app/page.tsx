import { unstable_noStore as noStore } from 'next/cache';
import {
  getSupabaseAdmin,
  isPaywallEnabled,
  type BookMapRow,
  type MatchRow,
  type VipData,
} from '@/lib/supabase';
import { getCurrentUser } from '@/lib/auth';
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

  const { data: bmData } = await supabase
    .from('book_maps')
    .select('match_key, sport, total_stake_usd, venues, matrix_2d, summary, updated_at')
    .order('total_stake_usd', { ascending: false })
    .limit(150);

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

  // Admin hoặc VIP còn hạn -> mở toàn bộ; Guest / Free -> chỉ mở các trận Admin gắn is_public = true
  const hasFullAccess = !paywallEnabled || Boolean(currentUser?.isVip);

  const cutoffMs = nowMs - 24 * 3600 * 1000;
  // Loại bỏ các trận trống giờ đá đã cũ quá 24h (theo updated_at) hoặc mang ngày quá khứ trong match_key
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
  for (const r of freshMatchData) {
    const key = String(r.match_key || '');
    if (!key) continue;
    activeKeySet.add(key);
    if (Boolean(r.is_public)) publicKeySet.add(key);
  }

  const bookMaps: BookMapRow[] = (bmData || [])
    .filter((row) => activeKeySet.has(row.match_key))
    .map((row) => {
      const isPub = publicKeySet.has(row.match_key);
      const isUnlocked = hasFullAccess || isPub;

      if (!isUnlocked) {
        // Cắt bỏ toàn bộ ma trận 2D, Vegas Needs, Expected P/L ngay tại máy chủ (chống F12 đọc trộm)
        return {
          match_key: row.match_key,
          sport: row.sport,
          total_stake_usd: Number(row.total_stake_usd) || 0,
          venues: [],
          matrix_2d: {},
          summary: {},
          updated_at: row.updated_at,
          is_locked: true,
          is_public: false,
        };
      }

      const isAdminUser = Boolean(currentUser?.isAdmin);
      const rawM2d = { ...((row.matrix_2d || {}) as BookMapRow['matrix_2d']) };
      if (!isAdminUser) {
        // Ẩn tên sàn / nguồn dữ liệu ngay tại máy chủ đối với khách & VIP để giữ bí mật nguồn
        if (rawM2d.pregame_snapshot) {
          rawM2d.pregame_snapshot = { ...rawM2d.pregame_snapshot, venues: [] };
        }
        if (rawM2d.ingame_current) {
          rawM2d.ingame_current = { ...rawM2d.ingame_current, venues: [] };
        }
      }

      return {
        match_key: row.match_key,
        sport: row.sport,
        total_stake_usd: Number(row.total_stake_usd) || 0,
        venues: isAdminUser
          ? ((Array.isArray(row.venues) ? row.venues : []) as BookMapRow['venues'])
          : [],
        matrix_2d: rawM2d,
        summary: (row.summary || {}) as BookMapRow['summary'],
        updated_at: row.updated_at,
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
    const isPub = Boolean(row.is_public);
    const isUnlocked = hasFullAccess || isPub;
    const bm = bmByKey.get(key);

    let safeVip: VipData | null = null;
    if (isUnlocked) {
      const rawVip = { ...((row.vip_data || {}) as VipData) };
      delete rawVip.soccer_eval_internal;
      safeVip = rawVip;
    }

    return {
      match_key: key,
      sport: row.sport as MatchRow['sport'],
      league: row.league ? String(row.league) : null,
      home_team: String(row.home_team || ''),
      away_team: String(row.away_team || ''),
      kickoff_at: row.kickoff_at ? String(row.kickoff_at) : null,
      status: String(row.status || 'UPCOMING'),
      signal_tier: String(row.signal_tier || 'NONE'),
      is_public: isPub,
      is_locked: !isUnlocked,
      teaser_data: (row.teaser_data || {}) as MatchRow['teaser_data'],
      vip_data: safeVip,
      result_data: (row.result_data || {}) as MatchRow['result_data'],
      updated_at: updatedAt,
      book_map_stake: bm?.total_stake_usd ?? 0,
      book_map_needs: isUnlocked ? (bm?.summary?.vegas_needs || bm?.summary?.diag_note || '') : '',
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
      currentUser={currentUser}
      connected={true}
      errorMessage={schemaWarning}
    />
  );
}
