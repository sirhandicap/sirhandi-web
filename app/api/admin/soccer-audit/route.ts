import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { getSupabaseAdmin } from '@/lib/supabase';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user || !user.isAdmin) {
    return NextResponse.json({ ok: false, error: 'Chỉ Admin mới có quyền truy cập.' }, { status: 403 });
  }

  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return NextResponse.json({ ok: false, error: 'Thiếu cấu hình Supabase.' }, { status: 500 });
  }

  const fixtureId = req.nextUrl.searchParams.get('fixture_id')?.trim();
  if (fixtureId) {
    const { data: snaps, error } = await supabase
      .from('soccer_bf_snapshots')
      .select(
        'id, fixture_id, captured_at, mins_to_ko, market, line, side, bf_price, pin_price, cum_vol, delta_vol, delta_price, flow_type, is_anomaly'
      )
      .eq('fixture_id', fixtureId)
      .order('captured_at', { ascending: false })
      .limit(120);

    if (error) {
      return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
    }
    return NextResponse.json({ ok: true, fixture_id: fixtureId, snapshots: snaps || [] });
  }

  const [{ data: fixtures, error: fixErr }, { data: results, error: resErr }] = await Promise.all([
    supabase
      .from('soccer_fixtures')
      .select('*')
      .order('kickoff_at', { ascending: false })
      .limit(200),
    supabase
      .from('soccer_results')
      .select('*')
      .order('graded_at', { ascending: false })
      .limit(400),
  ]);

  if (fixErr) {
    return NextResponse.json(
      { ok: false, error: `Chưa có bảng soccer_fixtures hoặc lỗi DB: ${fixErr.message}` },
      { status: 500 }
    );
  }
  if (resErr) {
    return NextResponse.json(
      { ok: false, error: `Lỗi đọc soccer_results: ${resErr.message}` },
      { status: 500 }
    );
  }

  const resById = new Map<string, Record<string, unknown>>();
  for (const r of results || []) {
    resById.set(String(r.fixture_id), r as Record<string, unknown>);
  }

  // Tổng hợp KPI Pha 1 (mục tiêu 300 trận)
  let gradedCount = 0;
  let brierBfSum = 0;
  let brierBfN = 0;
  let brierPinSum = 0;
  let brierPinN = 0;
  let backSignalsTotal = 0;
  let backSignalsPosClv = 0;
  let backClvSum = 0;
  let backSignalsWon = 0;

  for (const r of results || []) {
    if (r.match_status !== 'FINISHED') continue;
    gradedCount++;
    if (r.brier_bf !== null && r.brier_bf !== undefined) {
      brierBfSum += Number(r.brier_bf);
      brierBfN++;
    }
    if (r.brier_pin !== null && r.brier_pin !== undefined) {
      brierPinSum += Number(r.brier_pin);
      brierPinN++;
    }
    const sigs = Array.isArray(r.clv_signals) ? r.clv_signals : [];
    for (const s of sigs) {
      const obj = s as Record<string, unknown>;
      if (obj.flow_type !== 'BACK_DRIVEN') continue;
      if (obj.clv_pct === null || obj.clv_pct === undefined) continue;
      const clv = Number(obj.clv_pct);
      if (!Number.isFinite(clv)) continue;
      backSignalsTotal++;
      backClvSum += clv;
      if (clv > 0) backSignalsPosClv++;
      if (obj.won === true) backSignalsWon++;
    }
  }

  const merged = (fixtures || []).map((f) => ({
    ...f,
    result: resById.get(String(f.fixture_id)) || null,
  }));

  const anomalyCount = merged.filter((m) => Boolean(m.has_anomaly)).length;

  return NextResponse.json({
    ok: true,
    kpis: {
      tracked_total: merged.length,
      graded_total: gradedCount,
      target_games: 300,
      anomaly_count: anomalyCount,
      avg_brier_bf: brierBfN > 0 ? Number((brierBfSum / brierBfN).toFixed(4)) : null,
      avg_brier_pin: brierPinN > 0 ? Number((brierPinSum / brierPinN).toFixed(4)) : null,
      back_signals_total: backSignalsTotal,
      back_clv_pos_pct:
        backSignalsTotal > 0 ? Number(((backSignalsPosClv / backSignalsTotal) * 100).toFixed(1)) : null,
      back_clv_avg_pct:
        backSignalsTotal > 0 ? Number((backClvSum / backSignalsTotal).toFixed(2)) : null,
      back_win_rate_pct:
        backSignalsTotal > 0 ? Number(((backSignalsWon / backSignalsTotal) * 100).toFixed(1)) : null,
    },
    fixtures: merged,
  });
}
