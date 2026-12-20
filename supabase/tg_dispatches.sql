-- ============================================================================
-- Sir Handicap — Bảng nhật ký gửi ảnh Telegram VIP (chống gửi trùng)
-- + Khóa bảo mật tầng gốc cho profiles & handle_new_user
-- Chạy 1 lần trong Supabase SQL Editor
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.tg_dispatches (
  match_key   TEXT NOT NULL,
  lang        TEXT NOT NULL DEFAULT 'vi',
  sport       TEXT NOT NULL,
  channel_id  TEXT NOT NULL,
  message_id  BIGINT,
  stake_usd   NUMERIC DEFAULT 0,
  kickoff_at  TIMESTAMPTZ,
  sent_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (match_key, lang)
);

CREATE INDEX IF NOT EXISTS idx_tg_dispatches_sent_at
  ON public.tg_dispatches (sent_at DESC);

-- Bật RLS và khóa hoàn toàn quyền truy cập công khai (chỉ SUPABASE_SECRET_KEY đọc/ghi được)
ALTER TABLE public.tg_dispatches ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.tg_dispatches FROM PUBLIC, anon, authenticated;

-- Khóa quyền ghi trực tiếp từ phía trình duyệt lên bảng profiles (web quản lý qua Secret Key trên server)
REVOKE INSERT, UPDATE, DELETE ON TABLE public.profiles FROM anon, authenticated;

-- Khóa quyền gọi công khai hàm trigger handle_new_user (nếu tồn tại)
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'handle_new_user'
  ) THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated';
  END IF;
END $$;
