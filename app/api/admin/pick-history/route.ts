import { revalidatePath } from 'next/cache';
import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase';
import { isAuthorizedAdmin } from '@/lib/auth';

export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const fetchCache = 'force-no-store';

export interface PickHistoryRow {
  id: string;
  pick_key: string;
  match_key: string;
  sport: 'NBA' | 'NFL' | 'SOCCER';
  slate_date: string;
  kickoff_at: string | null;
  home_team: string;
  away_team: string;
  market: 'SPREAD' | 'TOTAL' | 'ML' | 'AH' | 'OU' | 'OTHER';
  pick_side: 'HOME' | 'AWAY' | 'OVER' | 'UNDER' | null;
  line: number | null;
  pick_text: string;
  tier: 'CAO' | 'THAP';
  units: number;
  odds: number;
  stage: string;
  status: 'PENDING' | 'WIN' | 'LOSS' | 'PUSH' | 'VOID';
  home_score: number | null;
  away_score: number | null;
  pnl_units: number;
  source: string;
  is_public: boolean;
  note: string | null;
  created_at: string;
  settled_at: string | null;
}

function calcPnl(status: string, units: number, odds: number): number {
  const st = status.toUpperCase();
  const u = Number(units) || 0;
  const o = Number(odds) > 1 ? Number(odds) : 1.9;
  if (st === 'WIN') return Number((u * (o - 1)).toFixed(2));
  if (st === 'LOSS') return Number((-u).toFixed(2));
  return 0;
}

const TEAM_NORM: Record<string, string> = {
  GS: 'GSW',
  NY: 'NYK',
  NO: 'NOP',
  SA: 'SAS',
  PHO: 'PHX',
  WSH: 'WAS',
  UTAH: 'UTA',
  BRK: 'BKN',
  CHO: 'CHA',
  LA: 'LAR',
  JAC: 'JAX',
  OAK: 'LV',
  SD: 'LAC',
  STL: 'LAR',
};

function normCode(raw?: string | null): string {
  const c = String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  return TEAM_NORM[c] || c;
}

function extractLineFromText(txt: string): number | null {
  const m = String(txt || '')
    .trim()
    .match(/([+-]?\d+(?:\.\d+)?)\s*$/);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) ? n : null;
}

function isoToVnDate(iso: string): string | null {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return null;
  return new Date(ms + 7 * 3600 * 1000).toISOString().slice(0, 10);
}

interface EspnFinalGame {
  sport: 'NBA' | 'NFL';
  home: string;
  away: string;
  homeScore: number;
  awayScore: number;
  dateIso: string;
  vnDate: string | null;
}

async function fetchEspnFinalsForDate(
  sport: 'NBA' | 'NFL',
  yyyymmdd: string
): Promise<EspnFinalGame[]> {
  const path = sport === 'NBA' ? 'basketball/nba' : 'football/nfl';
  const url = `https://site.api.espn.com/apis/site/v2/sports/${path}/scoreboard?dates=${yyyymmdd}`;
  try {
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) return [];
    const data = (await res.json()) as { events?: Array<Record<string, unknown>> };
    const out: EspnFinalGame[] = [];
    for (const ev of data.events || []) {
      const comps = (ev.competitions as Array<Record<string, unknown>>) || [];
      const comp = comps[0];
      if (!comp) continue;
      const stObj = (comp.status as Record<string, unknown>) || {};
      const stType = (stObj.type as Record<string, unknown>) || {};
      if (!stType.completed) continue;

      const competitors = (comp.competitors as Array<Record<string, unknown>>) || [];
      const hObj = competitors.find((c) => c.homeAway === 'home');
      const aObj = competitors.find((c) => c.homeAway === 'away');
      if (!hObj || !aObj) continue;

      const hTeam = (hObj.team as Record<string, unknown>) || {};
      const aTeam = (aObj.team as Record<string, unknown>) || {};
      const hScore = Number(hObj.score);
      const aScore = Number(aObj.score);
      if (!Number.isFinite(hScore) || !Number.isFinite(aScore)) continue;

      const dateIso = String(ev.date || comp.date || '');
      out.push({
        sport,
        home: normCode(String(hTeam.abbreviation || '')),
        away: normCode(String(aTeam.abbreviation || '')),
        homeScore: hScore,
        awayScore: aScore,
        dateIso,
        vnDate: isoToVnDate(dateIso),
      });
    }
    return out;
  } catch {
    return [];
  }
}

function findMatchingFinal(
  row: PickHistoryRow,
  finals: EspnFinalGame[]
): EspnFinalGame | null {
  const aw = normCode(row.away_team);
  const hm = normCode(row.home_team);
  const rowKoMs = row.kickoff_at ? Date.parse(row.kickoff_at) : NaN;

  for (const g of finals) {
    if (g.sport !== row.sport || g.away !== aw || g.home !== hm) continue;
    const gMs = g.dateIso ? Date.parse(g.dateIso) : NaN;
    if (!Number.isNaN(rowKoMs) && !Number.isNaN(gMs)) {
      if (Math.abs(gMs - rowKoMs) <= 16 * 3600 * 1000) return g;
    } else if (g.vnDate && g.vnDate === row.slate_date) {
      return g;
    }
  }
  return null;
}

function gradePick(
  row: PickHistoryRow,
  homeScore: number,
  awayScore: number
): 'WIN' | 'LOSS' | 'PUSH' | null {
  const mkt = String(row.market || '').toUpperCase();
  const side = String(row.pick_side || '').toUpperCase();
  const line =
    row.line !== null && row.line !== undefined
      ? Number(row.line)
      : extractLineFromText(row.pick_text);

  if (mkt === 'SPREAD' || mkt === 'AH') {
    if (line === null || (side !== 'HOME' && side !== 'AWAY')) return null;
    const diff = side === 'HOME' ? homeScore - awayScore + line : awayScore - homeScore + line;
    if (Math.abs(diff) < 1e-6) return 'PUSH';
    return diff > 0 ? 'WIN' : 'LOSS';
  }

  if (mkt === 'TOTAL' || mkt === 'OU') {
    if (line === null || (side !== 'OVER' && side !== 'UNDER')) return null;
    const tot = homeScore + awayScore;
    if (Math.abs(tot - line) < 1e-6) return 'PUSH';
    if (side === 'OVER') return tot > line ? 'WIN' : 'LOSS';
    return tot < line ? 'WIN' : 'LOSS';
  }

  if (mkt === 'ML') {
    if (side !== 'HOME' && side !== 'AWAY') return null;
    if (homeScore === awayScore) return 'PUSH';
    if (side === 'HOME') return homeScore > awayScore ? 'WIN' : 'LOSS';
    return awayScore > homeScore ? 'WIN' : 'LOSS';
  }

  return null;
}

export async function GET(req: NextRequest) {
  const auth = await isAuthorizedAdmin(req.headers.get('x-sync-secret'));
  if (!auth.ok) {
    return NextResponse.json(
      { ok: false, error: 'Chỉ tài khoản Admin mới được truy cập Nhật ký lựa chọn.' },
      { status: 401 }
    );
  }

  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return NextResponse.json({ ok: false, error: 'Thiếu cấu hình Supabase.' }, { status: 500 });
  }

  const { data, error } = await supabase
    .from('pick_history')
    .select('*')
    .order('slate_date', { ascending: false })
    .order('kickoff_at', { ascending: false, nullsFirst: false })
    .order('created_at', { ascending: false })
    .limit(1000);

  if (error) {
    return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  }

  return NextResponse.json({ ok: true, picks: (data || []) as PickHistoryRow[] });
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
    typeof body.secret === 'string' ? body.secret : undefined
  );
  if (!auth.ok) {
    return NextResponse.json({ ok: false, error: 'Chỉ tài khoản Admin mới được thao tác.' }, { status: 401 });
  }

  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return NextResponse.json({ ok: false, error: 'Thiếu cấu hình Supabase.' }, { status: 500 });
  }

  const action = String(body.action || '').trim();

  // 1) Tự động chấm điểm toàn bộ lệnh PENDING (NBA & NFL) từ ESPN (khớp đúng ngày giờ, chống nhầm trận lặp)
  if (action === 'auto_settle') {
    const { data: pending, error: pErr } = await supabase
      .from('pick_history')
      .select('*')
      .eq('status', 'PENDING')
      .in('sport', ['NBA', 'NFL'])
      .limit(200);

    if (pErr) {
      return NextResponse.json({ ok: false, error: pErr.message }, { status: 500 });
    }

    const pendingRows = (pending || []) as PickHistoryRow[];
    if (pendingRows.length === 0) {
      return NextResponse.json({ ok: true, settled: 0, message: 'Không có lệnh NBA/NFL nào đang chờ chấm.' });
    }

    const datesToFetch = new Set<string>();
    for (const r of pendingRows) {
      const sp = r.sport as 'NBA' | 'NFL';
      const baseMs = Date.parse(`${r.slate_date}T12:00:00Z`);
      if (!Number.isNaN(baseMs)) {
        for (const offsetDays of [-1, 0, 1]) {
          const d = new Date(baseMs + offsetDays * 86400000);
          const ymd = d.toISOString().slice(0, 10).replace(/-/g, '');
          datesToFetch.add(`${sp}:${ymd}`);
        }
      }
    }

    const allFinals: EspnFinalGame[] = [];
    const seenGame = new Set<string>();
    await Promise.all(
      Array.from(datesToFetch).map(async (token) => {
        const [sp, ymd] = token.split(':') as ['NBA' | 'NFL', string];
        const games = await fetchEspnFinalsForDate(sp, ymd);
        for (const g of games) {
          const sig = `${g.sport}:${g.away}:${g.home}:${g.dateIso}`;
          if (!seenGame.has(sig)) {
            seenGame.add(sig);
            allFinals.push(g);
          }
        }
      })
    );

    let settledCount = 0;
    const nowIso = new Date().toISOString();
    const details: string[] = [];

    for (const r of pendingRows) {
      const fin = findMatchingFinal(r, allFinals);
      if (!fin) continue;

      const verdict = gradePick(r, fin.homeScore, fin.awayScore);
      if (!verdict) continue;

      const pnl = calcPnl(verdict, Number(r.units), Number(r.odds || 1.9));
      const { error: uErr } = await supabase
        .from('pick_history')
        .update({
          status: verdict,
          home_score: fin.homeScore,
          away_score: fin.awayScore,
          pnl_units: pnl,
          settled_at: nowIso,
        })
        .eq('id', r.id);

      if (!uErr) {
        settledCount += 1;
        details.push(`${r.pick_text} -> ${verdict} (${pnl >= 0 ? '+' : ''}${pnl}u)`);
      }
    }

    revalidatePath('/admin/history');
    return NextResponse.json({
      ok: true,
      settled: settledCount,
      checked: pendingRows.length,
      details,
    });
  }

  // 2) Chấm tay 1 kèo (WIN / LOSS / PUSH / VOID / PENDING)
  if (action === 'settle') {
    const id = String(body.id || '').trim();
    const status = String(body.status || '').trim().toUpperCase();
    if (!id || !['WIN', 'LOSS', 'PUSH', 'VOID', 'PENDING'].includes(status)) {
      return NextResponse.json({ ok: false, error: 'Thiếu id hoặc trạng thái không hợp lệ.' }, { status: 400 });
    }

    const { data: existing, error: fErr } = await supabase
      .from('pick_history')
      .select('units, odds')
      .eq('id', id)
      .single();

    if (fErr || !existing) {
      return NextResponse.json({ ok: false, error: 'Không tìm thấy lựa chọn này.' }, { status: 404 });
    }

    const pnl = status === 'PENDING' ? 0 : calcPnl(status, Number(existing.units), Number(existing.odds || 1.9));
    const upd: Record<string, unknown> = {
      status,
      pnl_units: pnl,
      settled_at: status === 'PENDING' ? null : new Date().toISOString(),
    };
    if (body.home_score !== undefined && body.home_score !== null && body.home_score !== '') {
      upd.home_score = Number(body.home_score);
    }
    if (body.away_score !== undefined && body.away_score !== null && body.away_score !== '') {
      upd.away_score = Number(body.away_score);
    }

    const { error: uErr } = await supabase.from('pick_history').update(upd).eq('id', id);
    if (uErr) {
      return NextResponse.json({ ok: false, error: uErr.message }, { status: 500 });
    }

    revalidatePath('/admin/history');
    return NextResponse.json({ ok: true, id, status, pnl_units: pnl });
  }

  // 3) Thêm nhanh 1 kèo thủ công (NFL / Bóng đá / NBA)
  if (action === 'create') {
    const sport = String(body.sport || 'NBA').trim().toUpperCase();
    const slateDate = String(body.slate_date || '').trim();
    const homeTeam = String(body.home_team || '').trim();
    const awayTeam = String(body.away_team || '').trim();
    const market = String(body.market || 'SPREAD').trim().toUpperCase();
    const pickSide = body.pick_side ? String(body.pick_side).trim().toUpperCase() : null;
    const pickText = String(body.pick_text || '').trim();
    const tier = String(body.tier || 'CAO').trim().toUpperCase() === 'THAP' ? 'THAP' : 'CAO';
    const units =
      body.units !== undefined && body.units !== null && body.units !== ''
        ? Number(body.units)
        : tier === 'CAO'
        ? 1.0
        : 0.5;
    const odds =
      body.odds !== undefined && body.odds !== null && body.odds !== '' ? Number(body.odds) : 1.9;
    const status = ['WIN', 'LOSS', 'PUSH', 'VOID', 'PENDING'].includes(
      String(body.status || 'PENDING').toUpperCase()
    )
      ? String(body.status || 'PENDING').toUpperCase()
      : 'PENDING';

    if (!slateDate || !homeTeam || !awayTeam || !pickText) {
      return NextResponse.json(
        { ok: false, error: 'Cần nhập đủ Ngày, Đội nhà, Đội khách và Lựa chọn.' },
        { status: 400 }
      );
    }

    const line =
      body.line !== undefined && body.line !== null && body.line !== ''
        ? Number(body.line)
        : extractLineFromText(pickText);
    const pnl = status === 'PENDING' ? 0 : calcPnl(status, units, odds);
    const dateCompact = slateDate.replace(/-/g, '');
    const matchKey =
      String(body.match_key || '').trim() ||
      `${sport}_${dateCompact}_${normCode(awayTeam)}_${normCode(homeTeam)}`;
    const pickKey = `${matchKey}__${market}__${Date.now().toString(36)}`;

    const row = {
      pick_key: pickKey,
      match_key: matchKey,
      sport,
      slate_date: slateDate,
      kickoff_at: body.kickoff_at ? String(body.kickoff_at) : null,
      home_team: homeTeam,
      away_team: awayTeam,
      market,
      pick_side: pickSide,
      line: Number.isFinite(line) ? line : null,
      pick_text: pickText,
      tier,
      units,
      odds,
      stage: String(body.stage || 'T-20').trim(),
      status,
      home_score:
        body.home_score !== undefined && body.home_score !== null && body.home_score !== ''
          ? Number(body.home_score)
          : null,
      away_score:
        body.away_score !== undefined && body.away_score !== null && body.away_score !== ''
          ? Number(body.away_score)
          : null,
      pnl_units: pnl,
      source: 'MANUAL',
      is_public: false,
      note: body.note ? String(body.note).trim().slice(0, 240) : null,
      settled_at: status === 'PENDING' ? null : new Date().toISOString(),
    };

    const { data: inserted, error: iErr } = await supabase
      .from('pick_history')
      .insert(row)
      .select('*')
      .single();

    if (iErr) {
      return NextResponse.json({ ok: false, error: iErr.message }, { status: 500 });
    }

    revalidatePath('/admin/history');
    return NextResponse.json({ ok: true, pick: inserted });
  }

  // 4) Xóa 1 kèo nhập nhầm
  if (action === 'delete') {
    const id = String(body.id || '').trim();
    if (!id) {
      return NextResponse.json({ ok: false, error: 'Thiếu id cần xóa.' }, { status: 400 });
    }
    const { error: dErr } = await supabase.from('pick_history').delete().eq('id', id);
    if (dErr) {
      return NextResponse.json({ ok: false, error: dErr.message }, { status: 500 });
    }
    revalidatePath('/admin/history');
    return NextResponse.json({ ok: true, deleted: id });
  }

  return NextResponse.json({ ok: false, error: `Hành động không hợp lệ: ${action}` }, { status: 400 });
}
