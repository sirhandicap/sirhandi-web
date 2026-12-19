import { revalidatePath } from 'next/cache';
import { NextRequest, NextResponse } from 'next/server';
import { isAuthorizedAdmin } from '@/lib/auth';
import { getSupabaseAdmin } from '@/lib/supabase';
import {
  evaluateSoccerFormula,
  parseMakeYourStatsText,
  type SoccerFormulaInput,
} from '@/lib/soccerFormula';
import { soccerPairSignature } from '@/lib/format';

export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const fetchCache = 'force-no-store';

function parseFormulaInput(rawInputs: Record<string, unknown>): SoccerFormulaInput {
  const toNum = (v: unknown): number => {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  };
  const ahRaw = rawInputs.ah_line;
  const ahParsed =
    ahRaw !== undefined &&
    ahRaw !== null &&
    String(ahRaw).trim() !== '' &&
    Number.isFinite(Number(ahRaw))
      ? Number(ahRaw)
      : null;

  return {
    h_gs: toNum(rawInputs.h_gs),
    h_xg: toNum(rawInputs.h_xg),
    h_xga: toNum(rawInputs.h_xga),
    h_cs: toNum(rawInputs.h_cs),
    h_fts: toNum(rawInputs.h_fts),
    a_gs: toNum(rawInputs.a_gs),
    a_xg: toNum(rawInputs.a_xg),
    a_xga: toNum(rawInputs.a_xga),
    a_cs: toNum(rawInputs.a_cs),
    a_fts: toNum(rawInputs.a_fts),
    ah_line: ahParsed,
    filter_note:
      typeof rawInputs.filter_note === 'string'
        ? rawInputs.filter_note
        : 'Home Last 5 vs Away Last 5',
  };
}

export async function GET(req: NextRequest) {
  const auth = await isAuthorizedAdmin(req.headers.get('x-sync-secret'));
  if (!auth.ok) {
    return NextResponse.json({ ok: false, error: 'Chỉ tài khoản Admin mới được truy cập.' }, { status: 401 });
  }
  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return NextResponse.json({ ok: false, error: 'Thiếu cấu hình Supabase.' }, { status: 500 });
  }

  const includePast = req.nextUrl.searchParams.get('include_past') === '1';
  const nowMs = Date.now();
  // Mặc định chỉ lấy các trận chưa đá (đệm 15 phút); nếu bật include_past thì lấy trong 48h gần nhất
  const cutoffIso = new Date(nowMs - (includePast ? 48 * 3600000 : 15 * 60000)).toISOString();

  const { data, error } = await supabase
    .from('matches')
    .select(
      'match_key, league, home_team, away_team, kickoff_at, status, signal_tier, teaser_data, vip_data, updated_at'
    )
    .eq('sport', 'SOCCER')
    .gte('kickoff_at', cutoffIso)
    .order('kickoff_at', { ascending: true, nullsFirst: false })
    .limit(150);

  if (error) {
    return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  }

  const deduped: Array<Record<string, unknown>> = [];
  const seenSig = new Map<string, number>();
  for (const row of data || []) {
    const sig = soccerPairSignature(
      String(row.home_team || ''),
      String(row.away_team || ''),
      row.kickoff_at ? String(row.kickoff_at) : null
    );
    const idx = seenSig.get(sig);
    if (idx === undefined) {
      seenSig.set(sig, deduped.length);
      deduped.push(row as Record<string, unknown>);
    } else {
      const prev = deduped[idx];
      const prevHasEval = Boolean((prev.vip_data as Record<string, unknown> | null)?.soccer_eval);
      const curHasEval = Boolean((row.vip_data as Record<string, unknown> | null)?.soccer_eval);
      if (curHasEval && !prevHasEval) {
        deduped[idx] = row as Record<string, unknown>;
      }
    }
  }
  return NextResponse.json({ ok: true, matches: deduped });
}

export async function POST(req: NextRequest) {
  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, error: 'JSON không hợp lệ.' }, { status: 400 });
  }

  const auth = await isAuthorizedAdmin(
    req.headers.get('x-sync-secret'),
    typeof body.secret === 'string' ? body.secret : ''
  );
  if (!auth.ok) {
    return NextResponse.json({ ok: false, error: 'Chỉ tài khoản Admin mới được truy cập.' }, { status: 401 });
  }

  const action = String(body.action || 'save').toLowerCase();

  // Mode 1: Parse raw stats text strictly on server
  if (action === 'parse') {
    const rawText = String(body.raw_text || '');
    const extracted = parseMakeYourStatsText(rawText);
    return NextResponse.json({ ok: true, extracted });
  }

  // Mode 2: Server-only preview calculation (zero formula code shipped to browser)
  if (action === 'preview') {
    const rawInputs = (body.inputs || {}) as Record<string, unknown>;
    const inputs = parseFormulaInput(rawInputs);
    const homeTeam = String(body.home_team || 'Đội nhà');
    const awayTeam = String(body.away_team || 'Đội khách');
    const result = evaluateSoccerFormula(inputs, homeTeam, awayTeam);
    return NextResponse.json({
      ok: true,
      public_eval: result.public_eval,
      internal_eval: result.internal_eval,
    });
  }

  // Mode 3: Save & Publish to Supabase
  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return NextResponse.json({ ok: false, error: 'Thiếu cấu hình Supabase.' }, { status: 500 });
  }

  const matchKey = String(body.match_key || '').trim();
  const rawInputs = (body.inputs || {}) as Record<string, unknown>;
  if (!matchKey) {
    return NextResponse.json({ ok: false, error: 'Thiếu match_key.' }, { status: 400 });
  }

  const { data: row, error: fetchErr } = await supabase
    .from('matches')
    .select('match_key, home_team, away_team, signal_tier, vip_data')
    .eq('match_key', matchKey)
    .single();

  if (fetchErr || !row) {
    return NextResponse.json(
      { ok: false, error: 'Không tìm thấy trận đấu trong Supabase.' },
      { status: 404 }
    );
  }

  const inputs = parseFormulaInput(rawInputs);
  const result = evaluateSoccerFormula(inputs, row.home_team, row.away_team);
  const nowIso = new Date().toISOString();
  result.public_eval.approved_at = nowIso;

  const prevVip = (row.vip_data || {}) as Record<string, unknown>;
  const nextVip = {
    ...prevVip,
    soccer_eval: result.public_eval,
    soccer_eval_internal: result.internal_eval,
  };

  let nextTier = String(row.signal_tier || 'NONE');
  const hasStrongAh =
    result.public_eval.ah_edge !== null &&
    result.public_eval.ah_edge !== undefined &&
    Math.abs(result.public_eval.ah_edge) >= 0.25 &&
    !result.public_eval.deep_trap;

  if (result.public_eval.o25_verdict === 'PASS' || hasStrongAh) {
    nextTier = 'SHARP';
  } else if (result.public_eval.o25_verdict === 'PASS LỎNG' && nextTier !== 'SHARP') {
    nextTier = 'GOOD';
  }

  const { error: updErr } = await supabase
    .from('matches')
    .update({
      vip_data: nextVip,
      signal_tier: nextTier,
      updated_at: nowIso,
    })
    .eq('match_key', matchKey);

  if (updErr) {
    return NextResponse.json({ ok: false, error: updErr.message }, { status: 500 });
  }

  revalidatePath('/');

  return NextResponse.json({
    ok: true,
    match_key: matchKey,
    signal_tier: nextTier,
    public_eval: result.public_eval,
    internal_eval: result.internal_eval,
  });
}
