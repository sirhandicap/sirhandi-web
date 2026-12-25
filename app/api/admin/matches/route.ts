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
      'match_key, sport, league, home_team, away_team, kickoff_at, status, signal_tier, is_public, teaser_data, vip_data, updated_at'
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

interface NflT90PayloadItem {
  match_key?: string;
  away?: string;
  home?: string;
  model_spread?: number | string | null;
  model_total?: number | string | null;
  total_lean?: string | null;
  total_note?: string | null;
  spread_note?: string | null;
  weather?: string | null;
  qb_matchup?: string | null;
}

function normNflCode(raw?: string): string {
  const c = String(raw || '').trim().toUpperCase();
  const alias: Record<string, string> = {
    LA: 'LAR',
    WSH: 'WAS',
    JAC: 'JAX',
    OAK: 'LV',
    SD: 'LAC',
    STL: 'LAR',
  };
  return alias[c] || c;
}

export async function POST(req: NextRequest) {
  let body: {
    action?: string;
    match_key?: string;
    is_public?: boolean;
    secret?: string;
    items?: NflT90PayloadItem[];
  };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ ok: false, error: 'JSON không hợp lệ.' }, { status: 400 });
  }

  const auth = await isAuthorizedAdmin(req.headers.get('x-sync-secret'), body.secret);
  if (!auth.ok) {
    return NextResponse.json({ ok: false, error: 'Chỉ tài khoản Admin mới được thay đổi.' }, { status: 401 });
  }

  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return NextResponse.json({ ok: false, error: 'Thiếu cấu hình Supabase.' }, { status: 500 });
  }

  // Chế độ mới: Lưu dữ liệu NFL T-90 (Tổng điểm & nhận định từ Gemini) vào matches.vip_data
  if (body.action === 'update_nfl_t90') {
    const rawItems = Array.isArray(body.items) ? body.items : [];
    if (rawItems.length === 0) {
      return NextResponse.json({ ok: false, error: 'Danh sách trận NFL cần cập nhật đang trống.' }, { status: 400 });
    }

    const cutoffIso = new Date(Date.now() - 48 * 3600 * 1000).toISOString();
    const { data: nflRows, error: fetchErr } = await supabase
      .from('matches')
      .select('match_key, home_team, away_team, vip_data')
      .eq('sport', 'NFL')
      .gte('kickoff_at', cutoffIso)
      .order('kickoff_at', { ascending: true })
      .limit(60);

    if (fetchErr) {
      return NextResponse.json({ ok: false, error: fetchErr.message }, { status: 500 });
    }

    const rows = (nflRows || []) as Array<{
      match_key: string;
      home_team: string;
      away_team: string;
      vip_data: Record<string, unknown> | null;
    }>;

    const updatedKeys: string[] = [];
    const notFound: string[] = [];
    const nowIso = new Date().toISOString();

    for (const it of rawItems) {
      const mk = String(it.match_key || '').trim();
      const aw = normNflCode(it.away);
      const hm = normNflCode(it.home);

      let target = mk ? rows.find((r) => r.match_key === mk) : undefined;
      if (!target && aw && hm) {
        target = rows.find(
          (r) => normNflCode(r.away_team) === aw && normNflCode(r.home_team) === hm
        );
      }

      if (!target) {
        notFound.push(mk || `${aw}@${hm}` || '(không rõ trận)');
        continue;
      }

      const prevVip =
        target.vip_data && typeof target.vip_data === 'object'
          ? { ...target.vip_data }
          : {};

      const parseNumOrNull = (val: unknown): number | null => {
        if (val === null || val === undefined || val === '') return null;
        const n = Number(val);
        return Number.isFinite(n) ? Number(n.toFixed(1)) : null;
      };

      const mdlTot = parseNumOrNull(it.model_total);
      const mdlSpd = parseNumOrNull(it.model_spread);
      const leanRaw = String(it.total_lean || '').trim().toUpperCase();
      const totalLean: 'OVER' | 'UNDER' | 'EVEN' | null =
        leanRaw === 'OVER' || leanRaw === 'TAI' || leanRaw === 'TÀI'
          ? 'OVER'
          : leanRaw === 'UNDER' || leanRaw === 'XIU' || leanRaw === 'XỈU'
          ? 'UNDER'
          : leanRaw === 'EVEN'
          ? 'EVEN'
          : null;

      const prevT90 =
        prevVip.nfl_t90 && typeof prevVip.nfl_t90 === 'object'
          ? (prevVip.nfl_t90 as Record<string, unknown>)
          : {};

      const nextT90 = {
        ...prevT90,
        model_total: mdlTot !== null ? mdlTot : (prevT90.model_total ?? null),
        total_lean: totalLean !== null ? totalLean : (prevT90.total_lean ?? null),
        total_note:
          it.total_note !== undefined ? String(it.total_note || '').trim().slice(0, 260) : (prevT90.total_note ?? null),
        spread_note:
          it.spread_note !== undefined ? String(it.spread_note || '').trim().slice(0, 260) : (prevT90.spread_note ?? null),
        weather:
          it.weather !== undefined ? String(it.weather || '').trim().slice(0, 120) : (prevT90.weather ?? null),
        qb_matchup:
          it.qb_matchup !== undefined ? String(it.qb_matchup || '').trim().slice(0, 120) : (prevT90.qb_matchup ?? null),
        updated_at: nowIso,
      };

      prevVip.nfl_t90 = nextT90;
      if (mdlTot !== null) prevVip.model_total = mdlTot;
      if (mdlSpd !== null) prevVip.model_spread = mdlSpd;

      const { error: updErr } = await supabase
        .from('matches')
        .update({ vip_data: prevVip })
        .eq('match_key', target.match_key);

      if (updErr) {
        return NextResponse.json({ ok: false, error: `Lỗi lưu ${target.match_key}: ${updErr.message}` }, { status: 500 });
      }
      updatedKeys.push(target.match_key);
    }

    revalidatePath('/');
    return NextResponse.json({
      ok: true,
      action: 'update_nfl_t90',
      updated: updatedKeys,
      not_found: notFound,
    });
  }

  // Mặc định: Bật / tắt Public cho 1 trận
  const matchKey = String(body.match_key || '').trim();
  const isPublic = Boolean(body.is_public);
  if (!matchKey) {
    return NextResponse.json({ ok: false, error: 'Thiếu match_key.' }, { status: 400 });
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
