import { revalidatePath } from 'next/cache';
import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase';
import { isAuthorizedAdmin } from '@/lib/auth';
import { soccerPairSignature } from '@/lib/format';

export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const fetchCache = 'force-no-store';

export async function GET(req: NextRequest) {
  const auth = await isAuthorizedAdmin(req.headers.get('x-sync-secret'));
  if (!auth.ok) {
    return NextResponse.json({ ok: false, error: 'Chỉ tài khoản Admin mới được truy cập.' }, { status: 401 });
  }

  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return NextResponse.json({ ok: false, error: 'Thiếu cấu hình Supabase.' }, { status: 500 });
  }

  const cutoff24hIso = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const { data, error } = await supabase
    .from('matches')
    .select(
      'match_key, sport, league, home_team, away_team, kickoff_at, status, signal_tier, is_public, teaser_data, updated_at'
    )
    .or(`kickoff_at.gte.${cutoff24hIso},kickoff_at.is.null`)
    .order('kickoff_at', { ascending: true, nullsFirst: false })
    .limit(250);

  if (error) {
    return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  }

  // Gộp trùng trận bóng đá (giữ bản đang mở public nếu 1 trong 2 bản đang public)
  const deduped: Array<Record<string, unknown>> = [];
  const soccerIdx = new Map<string, number>();
  for (const row of data || []) {
    if (row.sport !== 'SOCCER') {
      deduped.push(row as Record<string, unknown>);
      continue;
    }
    const sig = soccerPairSignature(
      String(row.home_team || ''),
      String(row.away_team || ''),
      row.kickoff_at ? String(row.kickoff_at) : null
    );
    const prevI = soccerIdx.get(sig);
    if (prevI === undefined) {
      soccerIdx.set(sig, deduped.length);
      deduped.push(row as Record<string, unknown>);
    } else if (row.is_public && !deduped[prevI].is_public) {
      deduped[prevI] = row as Record<string, unknown>;
    }
  }

  return NextResponse.json({ ok: true, matches: deduped });
}

export async function POST(req: NextRequest) {
  let body: { match_key?: string; is_public?: boolean; secret?: string };
  try {
    body = (await req.json()) as { match_key?: string; is_public?: boolean; secret?: string };
  } catch {
    return NextResponse.json({ ok: false, error: 'JSON không hợp lệ.' }, { status: 400 });
  }

  const auth = await isAuthorizedAdmin(req.headers.get('x-sync-secret'), body.secret);
  if (!auth.ok) {
    return NextResponse.json({ ok: false, error: 'Chỉ tài khoản Admin mới được thay đổi.' }, { status: 401 });
  }

  const matchKey = String(body.match_key || '').trim();
  const isPublic = Boolean(body.is_public);
  if (!matchKey) {
    return NextResponse.json({ ok: false, error: 'Thiếu match_key.' }, { status: 400 });
  }

  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return NextResponse.json({ ok: false, error: 'Thiếu cấu hình Supabase.' }, { status: 500 });
  }

  const { error } = await supabase
    .from('matches')
    .update({ is_public: isPublic })
    .eq('match_key', matchKey);

  if (error) {
    return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  }

  revalidatePath('/');
  return NextResponse.json({ ok: true, match_key: matchKey, is_public: isPublic });
}
