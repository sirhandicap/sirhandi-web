# Sir Handicap · Captain 3 Points (MVP Phase 1)

Website phân tích thể thao định lượng (Bóng đá, NBA, NFL), chạy bằng Next.js 14 + Tailwind CSS + Supabase, deploy miễn phí trên Vercel.

## Biến môi trường cần đặt trên Vercel
- `NEXT_PUBLIC_SUPABASE_URL` = `https://otgxwxlnpzrbvlodcvvj.supabase.co`
- `SUPABASE_SECRET_KEY` = khóa `sb_secret_...` từ Supabase > Settings > API Keys
- `SYNC_SECRET` = mật khẩu ngẫu nhiên tự đặt (dùng trùng với Apps Script)
- `PAYWALL_ENABLED` = `false` (Phase 1 kiểm tra dữ liệu; đổi `true` ở Phase 3)
