-- Tùy chọn chạy 1 lần trong Supabase SQL Editor (dự án sirhandi-web) để làm sạch dữ liệu cũ trong public.book_maps:
-- 1) Xóa toàn bộ Kịch bản nhà cái Bóng đá cũ (PA 3A)
DELETE FROM public.book_maps
WHERE sport = 'SOCCER';

-- 2) Xóa các trận NBA/NFL cũ chỉ chứa tiền giả định Hub_Splits hoặc Sample (không có Kalshi/Polymarket)
DELETE FROM public.book_maps
WHERE NOT EXISTS (
  SELECT 1
  FROM jsonb_array_elements(
    CASE
      WHEN jsonb_typeof(matrix_2d->'pregame_snapshot'->'venues') = 'array'
           AND jsonb_array_length(matrix_2d->'pregame_snapshot'->'venues') > 0
      THEN matrix_2d->'pregame_snapshot'->'venues'
      WHEN jsonb_typeof(venues) = 'array'
      THEN venues
      ELSE '[]'::jsonb
    END
  ) AS v
  WHERE COALESCE((v->>'stake_usd')::numeric, 0) > 0
    AND lower(COALESCE(v->>'name', '')) NOT LIKE '%hub_splits%'
    AND lower(COALESCE(v->>'name', '')) NOT LIKE '%sample%'
    AND lower(COALESCE(v->>'name', '')) NOT LIKE '%betfair%'
);

-- 3) Khôi phục total_stake_usd / venues từ pregame_snapshot & xóa ingame_current trên các trận thật còn lại
UPDATE public.book_maps
SET
  total_stake_usd = COALESCE((matrix_2d->'pregame_snapshot'->>'total_stake_usd')::numeric, total_stake_usd),
  venues = CASE
    WHEN jsonb_typeof(matrix_2d->'pregame_snapshot'->'venues') = 'array'
         AND jsonb_array_length(matrix_2d->'pregame_snapshot'->'venues') > 0
    THEN matrix_2d->'pregame_snapshot'->'venues'
    ELSE venues
  END,
  matrix_2d = jsonb_set(matrix_2d, '{ingame_current}', 'null'::jsonb, true),
  summary = summary || jsonb_build_object(
    'is_live', false,
    'snapshot_status', 'PREGAME_ONLY',
    'ingame_updated_at', NULL,
    'ingame_stake_delta', 0
  )
WHERE matrix_2d ? 'pregame_snapshot';
