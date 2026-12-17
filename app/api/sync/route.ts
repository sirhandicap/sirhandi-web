import crypto from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase';

export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const fetchCache = 'force-no-store';

const VALID_SPORTS = new Set(['SOCCER', 'NBA', 'NFL']);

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
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\b(fc|sc|cf|ac|afc|club|utd|united|city)\b/g, ' ')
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

  const nowIso = new Date().toISOString();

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
      const newTeaser = { ...(match.teaser_data as Record<string, unknown> || {}), top2_summary: summary };
      const newVip = { ...(match.vip_data as Record<string, unknown> || {}), top2_detail: detail };

      const { error: updErr } = await supabase
        .from('matches')
        .update({ teaser_data: newTeaser, vip_data: newVip, updated_at: nowIso })
        .eq('match_key', match.match_key);

      if (!updErr) updated++;
    }

    return NextResponse.json({ ok: true, action: 'enrich_top2', updated });
  }

  // Chế độ chính: upsert matches + book_maps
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

  // Giữ nguyên kết quả chấm công thức bóng đá (soccer_eval) đã duyệt trên /admin/soccer
  const incomingKeys = cleanMatches.map((m) => m.match_key);
  const existingEvalMap = new Map<string, { vip: Record<string, unknown>; tier: string }>();
  for (let i = 0; i < incomingKeys.length; i += 100) {
    const keyChunk = incomingKeys.slice(i, i + 100);
    const { data: prevRows } = await supabase
      .from('matches')
      .select('match_key, vip_data, signal_tier')
      .in('match_key', keyChunk);
    for (const pr of prevRows || []) {
      const pv = (pr.vip_data || {}) as Record<string, unknown>;
      if (pv.soccer_eval || pv.soccer_eval_internal) {
        existingEvalMap.set(pr.match_key, { vip: pv, tier: String(pr.signal_tier || 'NONE') });
      }
    }
  }

  const mergedMatches = cleanMatches.map((m) => {
    const prev = existingEvalMap.get(m.match_key);
    if (!prev) return m;
    const nextVip = { ...(m.vip_data as Record<string, unknown>) };
    if (prev.vip.soccer_eval) nextVip.soccer_eval = prev.vip.soccer_eval;
    if (prev.vip.soccer_eval_internal) nextVip.soccer_eval_internal = prev.vip.soccer_eval_internal;
    const rank = (t: string) => (t === 'SHARP' ? 3 : t === 'GOOD' ? 2 : t === 'WATCH' ? 1 : 0);
    const bestTier = rank(prev.tier) > rank(m.signal_tier) ? prev.tier : m.signal_tier;
    return { ...m, vip_data: nextVip, signal_tier: bestTier };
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
  if (rawBookMaps.length > 0) {
    // Chỉ ghi book_maps cho những match_key đang tồn tại trong matches (tránh lỗi khóa ngoại)
    const candidateKeys = Array.from(
      new Set(
        rawBookMaps
          .map((bm) => String((bm as Record<string, unknown>).match_key || '').trim())
          .filter(Boolean)
      )
    );

    const { data: existingRows } = await supabase
      .from('matches')
      .select('match_key')
      .in('match_key', candidateKeys);

    const validKeySet = new Set((existingRows || []).map((r) => r.match_key));

    const cleanBookMaps = rawBookMaps
      .map((bm) => {
        const item = bm as Record<string, unknown>;
        const matchKey = String(item.match_key || '').trim();
        const sport = String(item.sport || '').trim().toUpperCase();
        if (!matchKey || !VALID_SPORTS.has(sport) || !validKeySet.has(matchKey)) return null;
        return {
          match_key: matchKey,
          sport,
          total_stake_usd: Number(item.total_stake_usd) || 0,
          venues: Array.isArray(item.venues) ? item.venues : [],
          matrix_2d:
            item.matrix_2d && typeof item.matrix_2d === 'object' ? item.matrix_2d : {},
          summary:
            item.summary && typeof item.summary === 'object' ? item.summary : {},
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
  }

  revalidatePath('/');

  return NextResponse.json({
    ok: true,
    source: body.source || 'unknown',
    matches_upserted: matchesUpserted,
    book_maps_upserted: bookMapsUpserted,
    synced_at: nowIso,
  });
}
