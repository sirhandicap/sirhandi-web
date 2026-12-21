import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';

export const dynamic = 'force-dynamic';

function getSupaConfig() {
  const url = (process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || '').replace(/\/+$/, '');
  const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  return { url, key };
}

function supaHeaders(key: string) {
  return {
    apikey: key,
    Authorization: `Bearer ${key}`,
    'Content-Type': 'application/json',
  };
}

export async function GET() {
  const user = await getCurrentUser();
  if (!user?.isAdmin) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const { url, key } = getSupaConfig();
  if (!url || !key) {
    return NextResponse.json({ error: 'Thiếu cấu hình SUPABASE_URL hoặc SUPABASE_SECRET_KEY trên Vercel.' }, { status: 500 });
  }

  try {
    const res = await fetch(
      `${url}/rest/v1/sim_jobs?select=*&order=created_at.desc&limit=15`,
      { headers: supaHeaders(key), cache: 'no-store' }
    );
    if (!res.ok) {
      const txt = await res.text();
      return NextResponse.json({ error: `Lỗi đọc sim_jobs (${res.status}): ${txt.slice(0, 200)}` }, { status: 500 });
    }
    const jobs = await res.json();
    return NextResponse.json({ jobs: Array.isArray(jobs) ? jobs : [] });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user?.isAdmin) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const { url, key } = getSupaConfig();
  if (!url || !key) {
    return NextResponse.json({ error: 'Thiếu cấu hình SUPABASE_URL hoặc SUPABASE_SECRET_KEY.' }, { status: 500 });
  }

  const ghToken =
    process.env.GITHUB_PAT2 ||
    process.env.GITHUB_PAT ||
    process.env.GITHUB_TOKEN ||
    '';
  const ghOwner = process.env.EDGE_REPO_OWNER || 'sirhandicap';
  const ghRepo = process.env.EDGE_REPO_NAME || 'edge-repo';
  const ghBranch = process.env.EDGE_REPO_BRANCH || 'main';
  const ghWorkflow = process.env.EDGE_SIM_WORKFLOW || 'nba-batch-sim.yml';

  if (!ghToken) {
    return NextResponse.json(
      { error: 'Thiếu biến môi trường GITHUB_PAT2 (hoặc GITHUB_PAT) trên Vercel. Hãy kiểm tra biến đã bật cho môi trường Production và đã Redeploy.' },
      { status: 500 }
    );
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'JSON body không hợp lệ.' }, { status: 400 });
  }

  const inputPayload = (body.input_payload || body) as Record<string, unknown>;
  const games = Array.isArray(inputPayload.games) ? inputPayload.games : [];
  if (games.length === 0) {
    return NextResponse.json({ error: 'Danh sách games trống.' }, { status: 400 });
  }

  const slateDate = String(inputPayload.slate_date || new Date().toISOString().slice(0, 10));
  const pushBranch = ['rank_base', 'ai_exact_p4', 'ai_exact_raw', 'none'].includes(String(body.push_branch))
    ? String(body.push_branch)
    : 'rank_base';
  const nSimsRaw = Number(body.n_sims || 10000);
  const nSims = Math.min(20000, Math.max(1000, Number.isFinite(nSimsRaw) ? Math.round(nSimsRaw) : 10000));

  // 1) Insert queued job into public.sim_jobs
  const insertRes = await fetch(`${url}/rest/v1/sim_jobs`, {
    method: 'POST',
    headers: { ...supaHeaders(key), Prefer: 'return=representation' },
    body: JSON.stringify({
      slate_date: slateDate,
      sport: 'NBA',
      status: 'queued',
      push_branch: pushBranch,
      n_sims: nSims,
      input_payload: inputPayload,
      created_by: (user as { email?: string; id?: string }).email || (user as { id?: string }).id || 'admin',
    }),
  });

  if (!insertRes.ok) {
    const errTxt = await insertRes.text();
    return NextResponse.json(
      { error: `Không thể ghi bảng sim_jobs (${insertRes.status}). Hãy chắc chắn đã chạy supabase/sim_jobs.sql. Chi tiết: ${errTxt.slice(0, 220)}` },
      { status: 500 }
    );
  }

  const inserted = await insertRes.json();
  const job = Array.isArray(inserted) ? inserted[0] : inserted;
  const jobId = job?.id as string | undefined;
  if (!jobId) {
    return NextResponse.json({ error: 'Không nhận được job_id từ Supabase.' }, { status: 500 });
  }

  // 2) Dispatch GitHub Actions workflow on sirhandicap/edge-repo
  const ghUrl = `https://api.github.com/repos/${ghOwner}/${ghRepo}/actions/workflows/${ghWorkflow}/dispatches`;
  const ghRes = await fetch(ghUrl, {
    method: 'POST',
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${ghToken}`,
      'X-GitHub-Api-Version': '2022-11-28',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      ref: ghBranch,
      inputs: { job_id: jobId },
    }),
  });

  if (!ghRes.ok) {
    const ghErr = await ghRes.text();
    await fetch(`${url}/rest/v1/sim_jobs?id=eq.${jobId}`, {
      method: 'PATCH',
      headers: { ...supaHeaders(key), Prefer: 'return=minimal' },
      body: JSON.stringify({
        status: 'error',
        error_text: `GitHub dispatch HTTP ${ghRes.status}: ${ghErr.slice(0, 300)}`,
        finished_at: new Date().toISOString(),
      }),
    });
    return NextResponse.json(
      { error: `Kích hoạt GitHub Actions thất bại (${ghRes.status}): ${ghErr.slice(0, 260)}`, job_id: jobId },
      { status: 502 }
    );
  }

  return NextResponse.json({ ok: true, job });
}
