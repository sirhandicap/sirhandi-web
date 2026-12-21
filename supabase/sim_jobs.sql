-- Bảng hàng đợi & lưu đối chiếu song song giữa nhánh Rank Gốc vs AI Exact Minutes
-- Chạy 1 lần trong Supabase SQL Editor của dự án sirhandi-web

CREATE TABLE IF NOT EXISTS public.sim_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slate_date text NOT NULL,
  sport text NOT NULL DEFAULT 'NBA',
  status text NOT NULL DEFAULT 'queued', -- queued | running | done | error
  push_branch text NOT NULL DEFAULT 'rank_base', -- rank_base | ai_exact_p4 | ai_exact_raw | none
  n_sims integer NOT NULL DEFAULT 10000,
  input_payload jsonb NOT NULL,
  results jsonb,
  summary jsonb,
  error_text text,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  started_at timestamptz,
  finished_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_sim_jobs_created_at ON public.sim_jobs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sim_jobs_slate_sport ON public.sim_jobs (slate_date, sport);

-- Khóa chặt RLS giống bảng tg_dispatches: chỉ service_role (Next.js server + GitHub Actions) được đọc/ghi
ALTER TABLE public.sim_jobs ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.sim_jobs FROM PUBLIC;
REVOKE ALL ON TABLE public.sim_jobs FROM anon;
REVOKE ALL ON TABLE public.sim_jobs FROM authenticated;
