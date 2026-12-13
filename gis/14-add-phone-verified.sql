-- gis/14-add-phone-verified.sql
-- Đánh dấu số điện thoại đã xác minh hay chưa (CLAUDE.md Mục 15.36). Đăng ký công khai chưa có
-- OTP nên ai cũng nhập được số của người khác → tài khoản tự đăng ký là false; chỉ huy thấy nhãn
-- "SĐT chưa xác minh" trên thẻ SOS để gọi lại xác nhận. KHÔNG chặn gửi SOS.
--
-- ⚠️ Chạy file này TRƯỚC khi deploy backend có cột phone_verified trong entity User: TypeORM
-- SELECT mọi cột của entity, thiếu cột là MỌI truy vấn users lỗi 500 (đăng nhập hỏng hết).
-- Chạy SAU 01-13. Chạy lại nhiều lần không sao.

BEGIN;

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS phone_verified BOOLEAN NOT NULL DEFAULT false;

-- Tài khoản đội cứu hộ / chỉ huy do nhóm tạo tay (seed, trang Người dùng) → coi như đã xác minh.
-- Tài khoản người dân đã có từ trước giữ false: không biết ai đã đăng ký bằng số của ai.
UPDATE public.users
   SET phone_verified = true
 WHERE role IN ('rescuer', 'commander')
   AND phone_verified = false;

COMMIT;
