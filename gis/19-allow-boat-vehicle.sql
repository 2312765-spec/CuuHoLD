-- 19-allow-boat-vehicle.sql — cho phép đội cứu hộ chọn phương tiện "xuồng/ca nô" (CLAUDE.md Mục 15.46).
--
-- gis/18 chỉ cho 'car' | 'motorcycle' | 'foot'. File này nới ràng buộc thêm 'boat', khớp ROUTE_PROFILES ở
-- backend/src/routing/route-profile.ts. Không đổi dữ liệu nào đang có.
--
-- CHẠY TAY trên Supabase SQL Editor, SAU 18. Chạy lại nhiều lần vẫn an toàn.
-- ⚠️ CHẠY TRƯỚC KHI DEPLOY bản có Mục 15.46: chưa chạy thì đội chọn "Đường biển" sẽ báo lỗi khi lưu lên máy chủ
-- (các phương tiện khác không bị ảnh hưởng).

BEGIN;

-- Tên mặc định Postgres đặt cho CHECK viết kèm cột ở gis/18: <bảng>_<cột>_check.
ALTER TABLE rescue_teams DROP CONSTRAINT IF EXISTS rescue_teams_vehicle_check;
ALTER TABLE rescue_teams
  ADD CONSTRAINT rescue_teams_vehicle_check
  CHECK (vehicle IN ('car', 'motorcycle', 'foot', 'boat'));

COMMIT;

-- Kiểm tra (phải ra đúng 1 dòng và có 'boat'; dán xong nên đọc lại — xem bài học gis/16):
-- SELECT conname, pg_get_constraintdef(oid) FROM pg_constraint
--  WHERE conrelid = 'rescue_teams'::regclass AND contype = 'c' AND conname LIKE '%vehicle%';
