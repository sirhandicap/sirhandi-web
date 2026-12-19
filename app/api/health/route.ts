import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin, isPaywallEnabled } from '@/lib/supabase';
import { isAuthorizedAdmin } from '@/lib/auth';

export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const fetchCache = 'force-no-store';

export async function GET(req: NextRequest) {
  const auth = await isAuthorizedAdmin(req.headers.get('x-sync-secret'));
  const supabase = getSupabaseAdmin();

  if (!auth.ok) {
    // Ẩn cấu hình môi trường và số lượng bản ghi đối với khách ngoài
    return NextResponse.json({
      ok: Boolean(supabase),
      status: supabase ? 'healthy' : 'degraded',
    });
  }

  const envStatus = {
    supabase_url: Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL),
    supabase_secret: Boolean(
      process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY
    ),
    sync_secret: Boolean(process.env.SYNC_SECRET),
    publishable_key: Boolean(
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
    ),
    admin_email_configured: Boolean(process.env.ADMIN_EMAIL),
    paywall_enabled: isPaywallEnabled(),
  };

  if (!supabase) {
    return NextResponse.json(
      { ok: false, message: 'Thiếu biến môi trường Supabase trên Vercel.', env: envStatus },
      { status: 500 }
    );
  }

  const [{ count: matchCount, error: matchErr }, { count: bmCount, error: bmErr }] =
    await Promise.all([
      supabase.from('matches').select('*', { count: 'exact', head: true }),
      supabase.from('book_maps').select('*', { count: 'exact', head: true }),
    ]);

  if (matchErr || bmErr) {
    return NextResponse.json(
      {
        ok: false,
        message: 'Không kết nối được bảng Supabase.',
        error: matchErr?.message || bmErr?.message,
        env: envStatus,
      },
      { status: 500 }
    );
  }

  return NextResponse.json({
    ok: true,
    env: envStatus,
    counts: {
      matches: matchCount ?? 0,
      book_maps: bmCount ?? 0,
    },
    server_time: new Date().toISOString(),
  });
}
