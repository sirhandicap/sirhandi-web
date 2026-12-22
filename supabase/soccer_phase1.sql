-- ============================================================================
-- SIR HANDICAP · SOCCER PHASE 1 AUDIT SCHEMA (Betfair + Pinnacle, Admin-only)
-- Chạy 1 lần trong Supabase (sirhandi-web) -> SQL Editor -> New query -> Run.
-- ============================================================================

-- 1) Danh mục trận chuẩn hóa (1 trận = 1 mã duy nhất, hết trùng SOC_BM_ / SOC_2026)
CREATE TABLE IF NOT EXISTS public.soccer_fixtures (
  fixture_id TEXT PRIMARY KEY,
  oddspapi_id TEXT,
  league TEXT,
  home_team TEXT NOT NULL,
  away_team TEXT NOT NULL,
  kickoff_at TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'UPCOMING',
  currency TEXT NOT NULL DEFAULT 'EUR',
  latest_bf_vol_1x2 NUMERIC NOT NULL DEFAULT 0,
  latest_bf_vol_ou NUMERIC NOT NULL DEFAULT 0,
  snapshot_count INTEGER NOT NULL DEFAULT 0,
  has_anomaly BOOLEAN NOT NULL DEFAULT FALSE,
  anomaly_note TEXT,
  closing_pin_h NUMERIC,
  closing_pin_x NUMERIC,
  closing_pin_a NUMERIC,
  closing_tot_line NUMERIC,
  closing_pin_over NUMERIC,
  closing_pin_under NUMERIC,
  closing_bf_h NUMERIC,
  closing_bf_x NUMERIC,
  closing_bf_a NUMERIC,
  closing_captured_at TIMESTAMPTZ,
  signal_summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_soccer_fixtures_ko
  ON public.soccer_fixtures (kickoff_at DESC);
CREATE INDEX IF NOT EXISTS idx_soccer_fixtures_status
  ON public.soccer_fixtures (status, kickoff_at DESC);

-- 2) Lát cắt thời gian Betfair + Pinnacle (CHỈ THÊM, KHÔNG GHI ĐÈ, chỉ lưu trước giờ đá)
CREATE TABLE IF NOT EXISTS public.soccer_bf_snapshots (
  id BIGSERIAL PRIMARY KEY,
  fixture_id TEXT NOT NULL REFERENCES public.soccer_fixtures(fixture_id) ON DELETE CASCADE,
  captured_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  mins_to_ko INTEGER NOT NULL,
  market TEXT NOT NULL,         -- '1X2' | 'OU'
  line NUMERIC,                 -- NULL cho 1X2; 1.5 / 2.5 / 3.5... cho OU
  side TEXT NOT NULL,           -- 'H' | 'X' | 'A' | 'O' | 'U'
  bf_price NUMERIC,             -- Giá Betfair tại thời điểm kéo
  pin_price NUMERIC,            -- Giá Pinnacle cùng thời điểm
  cum_vol NUMERIC NOT NULL,     -- Volume tích lũy (tiền gốc EUR)
  delta_vol NUMERIC NOT NULL,   -- Volume tăng thêm trong đoạn (V_t - V_{t-1})
  delta_price NUMERIC,          -- Biến động giá trong đoạn (p_t - p_{t-1})
  flow_type TEXT NOT NULL DEFAULT 'NEUTRAL', -- 'BACK_DRIVEN' | 'LAY_DRIVEN' | 'NEUTRAL' | 'ANOMALY_DROP'
  is_anomaly BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE INDEX IF NOT EXISTS idx_soccer_bf_snaps_fix_time
  ON public.soccer_bf_snapshots (fixture_id, captured_at DESC);
CREATE INDEX IF NOT EXISTS idx_soccer_bf_snaps_captured
  ON public.soccer_bf_snapshots (captured_at DESC);

-- 3) Kết quả 90 phút & Chấm kiểm chứng Pha 1 (Calibration Brier + CLV so với Pinnacle đóng cửa)
CREATE TABLE IF NOT EXISTS public.soccer_results (
  fixture_id TEXT PRIMARY KEY REFERENCES public.soccer_fixtures(fixture_id) ON DELETE CASCADE,
  home_goals_90 INTEGER,
  away_goals_90 INTEGER,
  ht_home INTEGER,
  ht_away INTEGER,
  match_status TEXT NOT NULL DEFAULT 'FINISHED', -- 'FINISHED' | 'POSTPONED' | 'CANCELLED'
  source TEXT NOT NULL DEFAULT 'ESPN',
  brier_bf NUMERIC,             -- Brier score của giá Betfair cuối (càng thấp càng chuẩn)
  brier_pin NUMERIC,            -- Brier score của giá Pinnacle đóng cửa (mốc đối chuẩn)
  clv_signals JSONB NOT NULL DEFAULT '[]'::jsonb,
  avg_clv_pct NUMERIC,          -- CLV trung bình (%) của các nhịp Back-driven trên trận này
  graded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Khóa RLS tuyệt đối: khách/VIP không đọc được; chỉ server (service_role) & Admin API truy cập
ALTER TABLE public.soccer_fixtures ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.soccer_bf_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.soccer_results ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.soccer_fixtures TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.soccer_bf_snapshots TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.soccer_results TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.soccer_bf_snapshots_id_seq TO service_role;
