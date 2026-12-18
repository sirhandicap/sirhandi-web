import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin, getSupabasePublic } from '@/lib/supabase';
import { isAdminEmail, setAuthCookies } from '@/lib/auth';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function POST(req: NextRequest) {
  let body: { email?: string; password?: string };
  try {
    body = (await req.json()) as { email?: string; password?: string };
  } catch {
    return NextResponse.json({ ok: false, error: 'Dữ liệu không hợp lệ.' }, { status: 400 });
  }

  const email = String(body.email || '').trim().toLowerCase();
  const password = String(body.password || '');

  if (!email || !password) {
    return NextResponse.json(
      { ok: false, error: 'Vui lòng nhập đầy đủ email và mật khẩu.' },
      { status: 400 }
    );
  }

  const adminClient = getSupabaseAdmin();
  const pubClient = getSupabasePublic();
  if (!adminClient || !pubClient) {
    return NextResponse.json(
      { ok: false, error: 'Server thiếu cấu hình Supabase.' },
      { status: 500 }
    );
  }

  const { data, error } = await pubClient.auth.signInWithPassword({
    email,
    password,
  });

  if (error || !data?.session || !data?.user) {
    return NextResponse.json(
      { ok: false, error: 'Email hoặc mật khẩu không đúng.' },
      { status: 401 }
    );
  }

  const envAdmin = isAdminEmail(email);
  const { data: profile } = await adminClient
    .from('profiles')
    .select('id, role, vip_expires_at')
    .eq('id', data.user.id)
    .maybeSingle();

  let role: 'ADMIN' | 'USER' =
    profile?.role === 'ADMIN' || envAdmin ? 'ADMIN' : 'USER';
  const vipExpiresAt: string | null = profile?.vip_expires_at || null;

  if (!profile) {
    await adminClient.from('profiles').upsert(
      { id: data.user.id, email, role, vip_expires_at: null },
      { onConflict: 'id' }
    );
  } else if (envAdmin && profile.role !== 'ADMIN') {
    await adminClient
      .from('profiles')
      .update({ role: 'ADMIN', email })
      .eq('id', data.user.id);
    role = 'ADMIN';
  }

  const isAdmin = role === 'ADMIN';
  const isVip =
    isAdmin || Boolean(vipExpiresAt && Date.parse(vipExpiresAt) > Date.now());

  const res = NextResponse.json({
    ok: true,
    user: {
      id: data.user.id,
      email,
      role,
      isAdmin,
      isVip,
      vipExpiresAt,
    },
  });

  setAuthCookies(res, data.session.access_token, data.session.refresh_token);
  return res;
}
