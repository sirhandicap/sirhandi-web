import { NextRequest, NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { getCurrentUser } from '@/lib/auth';
import { getSupabaseAdmin } from '@/lib/supabase';
import { soccerPairSignature } from '@/lib/format';
import { normalizeSoccerLeague } from '@/lib/soccerLeagues';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

function normTeamTokens(name: string): string[] {
  const stop = new Set([
    'fc', 'afc', 'cf', 'sc', 'ac', 'as', 'us', 'rc', 'sv', 'vfb', 'rb',
    'united', 'utd', 'city', 'town', 'athletic', 'rovers', 'wanderers',
    'albion', 'hotspur', 'county', 'club', 'de', 'real', 'sporting',
  ]);
  return String(name || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !stop.has(w));
}

function isSameSoccerTeam(a: string, b: string): boolean {
  const la = String(a || '').toLowerCase().trim();
  const lb = String(b || '').toLowerCase().trim();
  if (!la || !lb) return false;
  if (la === lb || la.includes(lb) || lb.includes(la)) return true;
  const ta = normTeamTokens(la);
  const tb = normTeamTokens(lb);
  return ta.some((t) => tb.includes(t));
}

function slugPart(s: string): string {
  return String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 18);
}

/**
 * POST /api/admin/soccer-publish
 * Đăng thẻ Book Map 4x4 Bóng đá từ /admin/soccer-replay lên bảng public.book_maps (VIP).
 * - Tự khớp đúng match_key của trận đã chấm ở /admin/soccer (bảo toàn 100% vip_data.soccer_eval).
 * - Tự tạo bản ghi matches nếu trận chưa tồn tại trong bảng matches.
 * - Khóa cứng Pregame: không ghi đè sau giờ bóng lăn (kickoff_at).
 */
export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user || !user.isAdmin) {
    return NextResponse.json(
      { ok: false, error: 'Chỉ Admin mới có quyền đăng Book Map Bóng đá.' },
      { status: 403 }
    );
  }

  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return NextResponse.json({ ok: false, error: 'Thiếu cấu hình Supabase Admin.' }, { status: 500 });
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, error: 'Body JSON không hợp lệ.' }, { status: 400 });
  }

  const matchIn = (body.match || {}) as Record<string, unknown>;
  const homeTeam = String(matchIn.homeTeam || '').trim();
  const awayTeam = String(matchIn.awayTeam || '').trim();
  const kickoffIso = String(matchIn.kickoffIso || '').trim();
  const league = normalizeSoccerLeague(String(matchIn.league || ''));

  if (!homeTeam || !awayTeam || !kickoffIso) {
    return NextResponse.json(
      { ok: false, error: 'Thiếu thông tin đội nhà, đội khách hoặc giờ bóng lăn.' },
      { status: 400 }
    );
  }

  const koMs = Date.parse(kickoffIso);
  if (Number.isNaN(koMs)) {
    return NextResponse.json({ ok: false, error: 'Giờ bóng lăn không hợp lệ.' }, { status: 400 });
  }

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const forceAllowAfterKo = Boolean(body.allow_frozen_replay);
  if (nowMs >= koMs && !forceAllowAfterKo) {
    return NextResponse.json(
      { ok: false, error: 'Trận đã tới/quá giờ bóng lăn — hệ thống khóa cứng Pregame, không ghi đè.' },
      { status: 409 }
    );
  }

  const totalStakeUsd = Math.round(Number(body.totalDisplayStakeUsd) || 0);
  if (totalStakeUsd < 5000) {
    return NextResponse.json(
      { ok: false, error: `Thanh khoản tiền thật quá mỏng ($${totalStakeUsd} < $5,000), không đủ chuẩn đăng VIP.` },
      { status: 400 }
    );
  }

  const rawVenues = Array.isArray(body.venues) ? body.venues : [];
  const cleanVenues = rawVenues
    .map((v) => {
      const rec = v as Record<string, unknown>;
      return {
        name: String(rec.name || '').trim(),
        stake_usd: Math.round(Number(rec.stake_usd) || 0),
      };
    })
    .filter((v) => v.name && v.stake_usd > 0);

  // Đảm bảo có ít nhất 1 nguồn USD thực khớp với bộ lọc an toàn trên trang chủ
  const hasUsdVenue = cleanVenues.some((v) => {
    const nm = v.name.toLowerCase();
    return nm.includes('polymarket') || nm.includes('kalshi');
  });
  if (!hasUsdVenue) {
    return NextResponse.json(
      { ok: false, error: 'Trận này chưa có thanh khoản khớp lệnh thật trên sàn USD để đẩy Book Map VIP.' },
      { status: 400 }
    );
  }

  // 1) Tìm trận tương ứng trong public.matches (ưu tiên trận đã chấm soccer_eval)
  const minWindow = new Date(koMs - 24 * 3600000).toISOString();
  const maxWindow = new Date(koMs + 24 * 3600000).toISOString();
  const { data: candidates, error: fetchErr } = await supabase
    .from('matches')
    .select('match_key, league, home_team, away_team, kickoff_at, status, signal_tier, is_public, teaser_data, vip_data')
    .eq('sport', 'SOCCER')
    .gte('kickoff_at', minWindow)
    .lte('kickoff_at', maxWindow);

  if (fetchErr) {
    return NextResponse.json({ ok: false, error: fetchErr.message }, { status: 500 });
  }

  const targetSig = soccerPairSignature(homeTeam, awayTeam, kickoffIso);
  const matchingRows = (candidates || []).filter((r) => {
    const rSig = soccerPairSignature(String(r.home_team || ''), String(r.away_team || ''), r.kickoff_at);
    if (rSig === targetSig) return true;
    return isSameSoccerTeam(String(r.home_team || ''), homeTeam) && isSameSoccerTeam(String(r.away_team || ''), awayTeam);
  });

  // Ưu tiên chọn bản ghi đã có soccer_eval
  matchingRows.sort((a, b) => {
    const aEval = Boolean((a.vip_data as Record<string, unknown> | null)?.soccer_eval) ? 1 : 0;
    const bEval = Boolean((b.vip_data as Record<string, unknown> | null)?.soccer_eval) ? 1 : 0;
    return bEval - aEval;
  });

  const existingMatch = matchingRows[0] || null;
  const dateTag = kickoffIso.slice(0, 10).replace(/-/g, '');
  const matchKey = existingMatch
    ? String(existingMatch.match_key)
    : `SOC_${dateTag}_${slugPart(homeTeam)}_vs_${slugPart(awayTeam)}`;

  const ahHome = Number(body.ahHome ?? 0);
  const ouLine = Number(body.ouLine ?? 2.5);
  const vegasNeeds = String(body.vegasNeeds || '').trim();
  const expectedPl = typeof body.expectedPl === 'number' ? Math.round(body.expectedPl) : null;

  // 2) Nếu chưa có bản ghi matches thì tạo mới; nếu đã có thì chuẩn hóa league + giữ nguyên soccer_eval
  if (!existingMatch) {
    const { error: insMatchErr } = await supabase.from('matches').upsert(
      [
        {
          match_key: matchKey,
          sport: 'SOCCER',
          league,
          home_team: homeTeam,
          away_team: awayTeam,
          kickoff_at: kickoffIso,
          status: 'UPCOMING',
          signal_tier: 'STRONG',
          is_public: false,
          teaser_data: {
            source: 'Soccer_BookMap_V2',
            spd_now: ahHome,
            tot_now: ouLine,
            book_stake_usd: totalStakeUsd,
          },
          vip_data: {},
          result_data: {},
          updated_at: nowIso,
        },
      ],
      { onConflict: 'match_key' }
    );
    if (insMatchErr) {
      return NextResponse.json({ ok: false, stage: 'matches', error: insMatchErr.message }, { status: 500 });
    }
  } else {
    const prevTeaser = (existingMatch.teaser_data || {}) as Record<string, unknown>;
    const { error: updMatchErr } = await supabase
      .from('matches')
      .update({
        league,
        teaser_data: {
          ...prevTeaser,
          spd_now: ahHome,
          tot_now: ouLine,
          book_stake_usd: totalStakeUsd,
        },
        updated_at: nowIso,
      })
      .eq('match_key', matchKey);
    if (updMatchErr) {
      return NextResponse.json({ ok: false, stage: 'matches_update', error: updMatchErr.message }, { status: 500 });
    }
  }

  // 3) Đóng gói payload Book Map 4x4 Bóng đá sạch (ẩn hoàn toàn tên nguồn khỏi phần hiển thị VIP)
  const soccerV2Payload = {
    version: 'v2_4x4',
    league,
    homeTeam,
    awayTeam,
    kickoffIso,
    ahHome,
    ouLine,
    fairAhHome: Number(body.fairAhHome ?? ahHome),
    fairOuLine: Number(body.fairOuLine ?? ouLine),
    totalDisplayStakeUsd: totalStakeUsd,
    hasSideCoverage: Boolean(body.hasSideCoverage ?? true),
    hasTotalCoverage: Boolean(body.hasTotalCoverage ?? true),
    grid4: body.grid4 ?? null,
    topBestScores: Array.isArray(body.topBestScores) ? body.topBestScores : [],
    topWorstScores: Array.isArray(body.topWorstScores) ? body.topWorstScores : [],
    flowBars: body.flowBars ?? null,
    publishedAt: nowIso,
  };

  const summaryPayload = {
    vegas_needs: vegasNeeds,
    spread_needs: String(body.spreadNeeds || ''),
    total_needs: String(body.totalNeeds || ''),
    expected_pl: expectedPl,
    is_live: false,
    snapshot_status: 'PREGAME_ONLY',
    money_changed_at: nowIso,
  };

  const snapPayload = {
    captured_at: nowIso,
    total_stake_usd: totalStakeUsd,
    venues: cleanVenues,
    soccer_v2: soccerV2Payload,
    summary: summaryPayload,
  };

  const { error: bmErr } = await supabase.from('book_maps').upsert(
    [
      {
        match_key: matchKey,
        sport: 'SOCCER',
        total_stake_usd: totalStakeUsd,
        venues: cleanVenues,
        matrix_2d: {
          type: 'SOCCER_4X4_V2',
          soccer_v2: soccerV2Payload,
          pregame_snapshot: snapPayload,
          ingame_current: null,
        },
        summary: summaryPayload,
        updated_at: nowIso,
      },
    ],
    { onConflict: 'match_key' }
  );

  if (bmErr) {
    return NextResponse.json({ ok: false, stage: 'book_maps', error: bmErr.message }, { status: 500 });
  }

  revalidatePath('/');

  return NextResponse.json({
    ok: true,
    match_key: matchKey,
    matched_existing_eval: Boolean((existingMatch?.vip_data as Record<string, unknown> | null)?.soccer_eval),
    league,
    total_stake_usd: totalStakeUsd,
    published_at: nowIso,
  });
}
