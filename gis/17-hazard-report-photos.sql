-- gis/17-hazard-report-photos.sql
-- Báo cáo sạt lở/chặn đường: từ 1 ảnh → NHIỀU ảnh (≥ 4 góc) kèm dữ liệu đo lúc chụp và kết quả
-- xác minh. Chạy SAU 11-hazard-reports-dedupe.sql. Chỉ THÊM (IF NOT EXISTS) — không đổi/xoá dữ liệu
-- cũ: báo cáo cũ vẫn giữ ảnh trong hazard_reports.image_data và vẫn xem được bình thường.

-- 1) Mỗi ảnh một dòng. Báo cáo mới KHÔNG ghi image_data nữa (tránh nhân đôi dung lượng); báo cáo cũ
--    không có dòng nào ở đây và backend tự lùi về image_data cho "ảnh số 1".
CREATE TABLE IF NOT EXISTS public.hazard_report_images (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  report_id    UUID NOT NULL REFERENCES public.hazard_reports(id) ON DELETE CASCADE,
  -- Thứ tự chụp (1 = ảnh đầu). Tối đa 8 ảnh/báo cáo (MAX_PHOTOS ở backend).
  position     SMALLINT NOT NULL CHECK (position BETWEEN 1 AND 8),
  mime_type    VARCHAR(20) NOT NULL CHECK (mime_type IN ('image/jpeg','image/png','image/webp')),
  -- Ảnh lưu thẳng trong DB (đã nén ở trình duyệt, ≤ 2MB) — cùng cách làm với sos_images.
  -- Không bao giờ SELECT cột này trong truy vấn danh sách, chỉ đọc qua GET /:id/photos/:position.
  data         BYTEA NOT NULL,
  size_bytes   INTEGER NOT NULL CHECK (size_bytes BETWEEN 1 AND 2097152),
  -- SHA-256 (hex) của file — phát hiện ảnh bị dùng lại ở báo cáo khác.
  sha256       CHAR(64) NOT NULL,
  -- Dữ liệu đo lúc chụp do trình duyệt báo (CÓ THỂ BỊ BỊA nếu gọi thẳng API — chỉ để người duyệt
  -- tham khảo, xem backend/src/hazard-reports/verification/capture-set.ts).
  captured_at  TIMESTAMPTZ,
  heading_deg  SMALLINT CHECK (heading_deg BETWEEN 0 AND 359),   -- hướng la bàn, 0 = Bắc
  location     GEOMETRY(Point, 4326),
  accuracy_m   INTEGER,
  -- Dấu hiệu ảnh do AI tạo đọc từ metadata (xem ai-detection.ts), và điểm của bộ phát hiện bên
  -- ngoài nếu có cấu hình (NULL = chưa kiểm tra — KHÔNG có nghĩa là ảnh sạch).
  ai_signals   TEXT[] NOT NULL DEFAULT '{}',
  ai_score     NUMERIC(4,3) CHECK (ai_score BETWEEN 0 AND 1),
  ai_provider  VARCHAR(30),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (report_id, position)
);

CREATE INDEX IF NOT EXISTS hazard_report_images_sha256_idx
  ON public.hazard_report_images (sha256);

-- RLS bật, không policy (cùng cách làm với các bảng khác): chỉ backend (DATABASE_URL) truy cập được.
ALTER TABLE public.hazard_report_images ENABLE ROW LEVEL SECURITY;

-- 2) Kết quả xác minh bộ ảnh, tính lúc gửi (và cập nhật khi bộ phát hiện AI chấm xong).
--    verification_level: 'ok' | 'warn' | 'risk'; NULL = báo cáo cũ chưa áp dụng xác minh.
ALTER TABLE public.hazard_reports
  ADD COLUMN IF NOT EXISTS verification_level VARCHAR(5)
    CHECK (verification_level IN ('ok', 'warn', 'risk')),
  ADD COLUMN IF NOT EXISTS verification_flags TEXT[] NOT NULL DEFAULT '{}';
