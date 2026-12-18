import crypto from 'node:crypto';
import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { getSupabaseAdmin, getSupabasePublic } from './supabase';

export const ACCESS_COOKIE = 'sh_at';
export const REFRESH_COOKIE = 'sh_rt';

export interface SessionUser {
  id: string;
  email: string;
  role: 'ADMIN' | 'USER';
  isAdmin: boolean;
  isVip: boolean;
  vipExpiresAt: string | null;
}

export function isAdminEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  const raw = String(process.env.ADMIN_EMAIL || '').trim();
  if (!raw) return false;
  const target = email.trim().toLowerCase();
  return raw
    .split(/[,;\s]+/)
    .map((x) => x.trim().toLowerCase())
    .filter(Boolean)
    .includes(target);
}

export function setAuthCookies(
  res: NextResponse,
  accessToken: string,
  refreshToken: string
) {
  const isProd = process.env.NODE_ENV === 'production';
  res.cookies.set(ACCESS_COOKIE, accessToken, {
    httpOnly: true,
    secure: isProd,
    sameSite: 'lax',
    path: '/',
    maxAge: 60 * 60 * 24 * 7,
  });
  res.cookies.set(REFRESH_COOKIE, refreshToken, {
    httpOnly: true,
    secure: isProd,
    sameSite: 'lax',
    path: '/',
    maxAge: 60 * 60 * 24 * 30,
  });
}

export function clearAuthCookies(res: NextResponse) {
  const isProd = process.env.NODE_ENV === 'production';
  res.cookies.set(ACCESS_COOKIE, '', {
    httpOnly: true,
    secure: isProd,
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
  });
  res.cookies.set(REFRESH_COOKIE, '', {
    httpOnly: true,
    secure: isProd,
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
  });
}

export function safeSecretMatch(provided: string | null | undefined): boolean {
  const expected = (process.env.SYNC_SECRET || '').trim();
  const prov = (provided || '').trim();
  if (!expected || !prov) return false;
  const ba = Buffer.from(prov, 'utf8');
  const bb = Buffer.from(expected, 'utf8');
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

export async function getCurrentUser(): Promise<SessionUser | null> {
  const cookieStore = cookies();
  const accessToken = cookieStore.get(ACCESS_COOKIE)?.value || '';
  const refreshToken = cookieStore.get(REFRESH_COOKIE)?.value || '';
  if (!accessToken && !refreshToken) return null;

  const adminClient = getSupabaseAdmin();
  if (!adminClient) return null;

  let authUser: { id: string; email?: string | null } | null = null;

  if (accessToken) {
    const { data, error } = await adminClient.auth.getUser(accessToken);
    if (!error && data?.user) {
      authUser = data.user;
    }
  }

  // Fallback: dùng refresh token nếu access token đã hết hạn
  if (!authUser && refreshToken) {
    const pubClient = getSupabasePublic();
    if (pubClient) {
      const { data, error } = await pubClient.auth.refreshSession({
        refresh_token: refreshToken,
      });
      if (!error && data?.user) {
        authUser = data.user;
      }
    }
  }

  if (!authUser) return null;

  const email = String(authUser.email || '').trim().toLowerCase();
  const envIsAdmin = isAdminEmail(email);

  const { data: profile } = await adminClient
    .from('profiles')
    .select('id, email, role, vip_expires_at')
    .eq('id', authUser.id)
    .maybeSingle();

  let role: 'ADMIN' | 'USER' =
    profile?.role === 'ADMIN' || envIsAdmin ? 'ADMIN' : 'USER';
  let vipExpiresAt: string | null = profile?.vip_expires_at || null;

  // Tự động tạo profile nếu chưa có, hoặc nâng quyền ADMIN nếu khớp ADMIN_EMAIL
  if (!profile) {
    await adminClient.from('profiles').upsert(
      {
        id: authUser.id,
        email,
        role,
        vip_expires_at: null,
      },
      { onConflict: 'id' }
    );
  } else if (envIsAdmin && profile.role !== 'ADMIN') {
    await adminClient
      .from('profiles')
      .update({ role: 'ADMIN', email })
      .eq('id', authUser.id);
    role = 'ADMIN';
  }

  const nowMs = Date.now();
  const vipMs = vipExpiresAt ? Date.parse(vipExpiresAt) : NaN;
  const isAdmin = role === 'ADMIN';
  const isVip = isAdmin || (!Number.isNaN(vipMs) && vipMs > nowMs);

  return {
    id: authUser.id,
    email,
    role,
    isAdmin,
    isVip,
    vipExpiresAt,
  };
}

export async function isAuthorizedAdmin(
  headerSecret?: string | null,
  bodySecret?: string | null
): Promise<{ ok: boolean; user: SessionUser | null }> {
  const user = await getCurrentUser();
  if (user?.isAdmin) return { ok: true, user };
  if (safeSecretMatch(headerSecret) || safeSecretMatch(bodySecret)) {
    return { ok: true, user };
  }
  return { ok: false, user };
}
