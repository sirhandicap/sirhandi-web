import { revalidatePath } from 'next/cache';
import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase';
import { isAuthorizedAdmin } from '@/lib/auth';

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

  const { data, error } = await supabase
    .from('profiles')
    .select('id, email, role, vip_expires_at, created_at')
    .order('created_at', { ascending: false })
    .limit(200);

  if (error) {
    return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  }

  return NextResponse.json({ ok: true, users: data || [] });
}

export async function POST(req: NextRequest) {
  let body: {
    user_id?: string;
    action?: 'grant_vip' | 'revoke_vip' | 'set_role';
    days?: number;
    role?: 'USER' | 'ADMIN';
    secret?: string;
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

  const userId = String(body.user_id || '').trim();
  if (!userId) {
    return NextResponse.json({ ok: false, error: 'Thiếu user_id.' }, { status: 400 });
  }

  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return NextResponse.json({ ok: false, error: 'Thiếu cấu hình Supabase.' }, { status: 500 });
  }

  const { data: target, error: fetchErr } = await supabase
    .from('profiles')
    .select('id, email, role, vip_expires_at')
    .eq('id', userId)
    .single();

  if (fetchErr || !target) {
    return NextResponse.json({ ok: false, error: 'Không tìm thấy người dùng.' }, { status: 404 });
  }

  if (body.action === 'grant_vip') {
    const days = Math.max(1, Math.min(365, Math.floor(Number(body.days) || 1)));
    const nowMs = Date.now();
    const curExpMs = target.vip_expires_at ? Date.parse(target.vip_expires_at) : NaN;
    const baseMs = !Number.isNaN(curExpMs) && curExpMs > nowMs ? curExpMs : nowMs;
    const nextIso = new Date(baseMs + days * 86400000).toISOString();

    const { error: updErr } = await supabase
      .from('profiles')
      .update({ vip_expires_at: nextIso })
      .eq('id', userId);

    if (updErr) return NextResponse.json({ ok: false, error: updErr.message }, { status: 500 });
    revalidatePath('/');
    return NextResponse.json({ ok: true, user_id: userId, vip_expires_at: nextIso });
  }

  if (body.action === 'revoke_vip') {
    const { error: updErr } = await supabase
      .from('profiles')
      .update({ vip_expires_at: null })
      .eq('id', userId);

    if (updErr) return NextResponse.json({ ok: false, error: updErr.message }, { status: 500 });
    revalidatePath('/');
    return NextResponse.json({ ok: true, user_id: userId, vip_expires_at: null });
  }

  if (body.action === 'set_role') {
    const nextRole = body.role === 'ADMIN' ? 'ADMIN' : 'USER';
    if (auth.user && auth.user.id === userId && nextRole !== 'ADMIN') {
      return NextResponse.json(
        { ok: false, error: 'Không thể tự hạ quyền Admin của chính bạn.' },
        { status: 400 }
      );
    }
    const { error: updErr } = await supabase
      .from('profiles')
      .update({ role: nextRole })
      .eq('id', userId);

    if (updErr) return NextResponse.json({ ok: false, error: updErr.message }, { status: 500 });
    revalidatePath('/');
    return NextResponse.json({ ok: true, user_id: userId, role: nextRole });
  }

  return NextResponse.json({ ok: false, error: 'Hành động không hợp lệ.' }, { status: 400 });
}
