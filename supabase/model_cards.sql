-- Bảng lưu dữ liệu công khai (đã lọc sạch bí mật công thức) cho Thẻ 2/2 (Telegram) & Khối Mô hình trên Web
-- Tách riêng khỏi matches.vip_data để luồng /api/sync từ Quant_Master_Hub KHÔNG BAO GIỜ ghi đè mất.
-- Chạy 1 lần trong Supabase SQL Editor của dự án sirhandi-web.

CREATE TABLE IF NOT EXISTS public.model_cards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sport text NOT NULL DEFAULT 'NBA',
  slate_date text NOT NULL,              -- YYYY-MM-DD (ngày ET)
  home_team text NOT NULL,               -- Mã chuẩn 3 chữ (vd: DAL)
  away_team text NOT NULL,               -- Mã chuẩn 3 chữ (vd: CHI)
  match_key text,                        -- Khớp với public.matches.match_key nếu tìm thấy
  kickoff_at timestamptz,                -- Giờ bóng lăn UTC (hiển thị sang giờ VN trên card/web)
  source_branch text NOT NULL DEFAULT 'rank_base', -- rank_base | ai_exact_p4 | ai_exact_raw
  job_id uuid REFERENCES public.sim_jobs(id) ON DELETE SET NULL,
  card_data jsonb NOT NULL,              -- Đã lọc sạch: KHÔNG Moneyline, KHÔNG % thắng, KHÔNG phút/chỉ số cầu thủ
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_model_cards_game UNIQUE (sport, slate_date, home_team, away_team)
);

CREATE INDEX IF NOT EXISTS idx_model_cards_slate ON public.model_cards (sport, slate_date DESC);
CREATE INDEX IF NOT EXISTS idx_model_cards_match_key ON public.model_cards (match_key);

ALTER TABLE public.model_cards ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.model_cards FROM PUBLIC;
REVOKE ALL ON TABLE public.model_cards FROM anon;
REVOKE ALL ON TABLE public.model_cards FROM authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.model_cards TO service_role;
