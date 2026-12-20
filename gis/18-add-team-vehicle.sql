-- 18-add-team-vehicle.sql — phương tiện di chuyển của từng đội cứu hộ (CLAUDE.md Mục 15.44).
--
-- Trước đây backend luôn coi mọi đội đi Ô TÔ khi chọn đội tự động và khi vẽ đường đội → nạn nhân,
-- vì chưa lưu đội đi bằng gì. Cột này lưu lựa chọn mà trưởng đội đặt ở màn hình nhiệm vụ
-- (PATCH /api/rescue-teams/:id/vehicle).
--
-- Giá trị khớp danh sách trắng ROUTE_PROFILES ở backend/src/routing/route-profile.ts:
--   'car' (ô tô, mặc định) | 'motorcycle' (xe máy) | 'foot' (đi bộ).
--
-- CHẠY TAY trên Supabase SQL Editor, SAU 17. An toàn khi chạy lại (IF NOT EXISTS), không đổi dữ liệu cũ:
-- mọi đội hiện có nhận 'car' = đúng hành vi trước đây.
--
-- ⚠️ CHẠY TRƯỚC KHI DEPLOY backend bản có Mục 15.44: câu SQL chọn đội và danh sách đội đọc cột này.
-- (Tạo SOS vẫn không bị mất nếu quên: bước chọn đội tự động đã được bọc lỗi, SOS giữ 'pending' cho
-- commander phân công tay — nhưng gợi ý đội của commander sẽ lỗi cho tới khi chạy file này.)

BEGIN;

ALTER TABLE rescue_teams
  ADD COLUMN IF NOT EXISTS vehicle VARCHAR(12) NOT NULL DEFAULT 'car'
  CHECK (vehicle IN ('car', 'motorcycle', 'foot'));

COMMIT;

-- Kiểm tra:
-- SELECT name, vehicle FROM rescue_teams ORDER BY name;
