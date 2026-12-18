# Sir Handicap — Phase 3A (Auth + Role-Based VIP Paywall + Admin Public/VIP Control)

- Đăng nhập / Đăng ký tài khoản (Email + Mật khẩu, cookie HttpOnly an toàn phía máy chủ).
- Phân quyền 3 cấp: **Admin** (toàn quyền + mở `/admin`), **VIP** (mở khóa toàn bộ trận & Book Map theo hạn `vip_expires_at`), **Guest / Free** (chỉ xem được trận Admin chủ động mở `is_public = true`).
- Cắt bỏ dữ liệu VIP & Ma trận 2D hoàn toàn trên máy chủ trước khi gửi xuống trình duyệt (chống F12 xem trộm).
- Trung tâm Quản trị `/admin`: bật/tắt `Public (Free)` ↔ `Chỉ VIP` cho từng trận trong 1 chạm, cấp/gỡ VIP (+1/+7/+30 ngày) cho tài khoản người dùng, và nối thẳng sang bảng duyệt Bóng đá `/admin/soccer`.
