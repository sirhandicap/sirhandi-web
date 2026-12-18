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

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return NextResponse.json({ ok: false, error: 'Email không hợp lệ.' }, { status: 400 });
  }
  if (password.length < 6) {
    return NextResponse.json(
      { ok: false, error: 'Mật khẩu cần tối thiểu 6 ký tự.' },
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

  // Tạo tài khoản xác nhận luôn để không bị giới hạn 2 email/giờ trên gói Supabase Free
  const { data: created, error: createErr } = await adminClient.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });

  if (createErr || !created?.user) {
    const msg = String(createErr?.message || '');
    if (/already|registered|exists/i.test(msg)) {
      return NextResponse.json(
        { ok: false, error: 'Email này đã được đăng ký. Hãy chuyển sang tab Đăng nhập.' },
        { status: 409 }
      );
    }
    return NextResponse.json(
      { ok: false, error: msg || 'Không thể tạo tài khoản.' },
      { status: 400 }
    );
  }

  const role = isAdminEmail(email) ? 'ADMIN' : 'USER';
  await adminClient.from('profiles').upsert(
    {
      id: created.user.id,
      email,
      role,
      vip_expires_at: null,
    },
    { onConflict: 'id' }
  );

  const { data: signedIn, error: signInErr } = await pubClient.auth.signInWithPassword({
    email,
    password,
  });

  if (signInErr || !signedIn?.session) {
    return NextResponse.json(
      {
        ok: false,
        error:
          'Tạo tài khoản thành công nhưng chưa đăng nhập được tự động. Hãy kiểm tra biến NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY trên Vercel.',
      },
      { status: 500 }
    );
  }

  const res = NextResponse.json({
    ok: true,
    user: {
      id: created.user.id,
      email,
      role,
      isAdmin: role === 'ADMIN',
      isVip: role === 'ADMIN',
      vipExpiresAt: null,
    },
  });

  setAuthCookies(res, signedIn.session.access_token, signedIn.session.refresh_token);
  return res;
}
