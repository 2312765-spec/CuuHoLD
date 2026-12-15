-- gis/15-add-sos-severity.sql
-- Mức độ khẩn cấp của SOS, cấp 1–4 (docs/phan-loai-muc-do-sos.md, CLAUDE.md Mục 15.37).
-- Chạy SAU 01-14, và TRƯỚC khi deploy backend có tính năng này: backend mới INSERT cột severity,
-- thiếu cột là mọi lượt gửi SOS lỗi 500.
--
-- severity để NULL được (không NOT NULL) có chủ đích: backend CŨ không ghi cột này, nếu chạy
-- migration trước khi deploy backend mới thì SOS vẫn tạo được. NULL = chưa phân loại, backend và
-- frontend tự lấy cấp mặc định theo loại sự cố.
--   severity_source: 'default'   = cấp mặc định theo loại (lúc tạo SOS)
--                    'triage'    = tính từ câu trả lời của nạn nhân
--                    'commander' = người điều phối chỉnh tay (thắng câu trả lời của nạn nhân)
--   triage_answers:  câu trả lời của nạn nhân, để người điều phối xem lại lý do

ALTER TABLE public.sos_requests
  ADD COLUMN IF NOT EXISTS severity SMALLINT
    CHECK (severity BETWEEN 1 AND 4),
  ADD COLUMN IF NOT EXISTS severity_source VARCHAR(10) NOT NULL DEFAULT 'default'
    CHECK (severity_source IN (
      'default',
      'triage',
      'commander'
    )),
  ADD COLUMN IF NOT EXISTS people_count SMALLINT
    CHECK (people_count BETWEEN 1 AND 500),
  ADD COLUMN IF NOT EXISTS triage_answers JSONB;

-- SOS đã có: cấp mặc định theo loại, cùng bảng DEFAULT_SEVERITY trong backend/src/sos/triage/sos-triage.ts.
UPDATE public.sos_requests
SET severity = CASE type
    WHEN 'drowning'     THEN 4
    WHEN 'fire'         THEN 4
    WHEN 'landslide'    THEN 4
    WHEN 'flood'        THEN 3
    WHEN 'medical'      THEN 3
    WHEN 'accident'     THEN 3
    WHEN 'adventure'    THEN 2
    WHEN 'lost'         THEN 2
    ELSE 1
  END
WHERE severity IS NULL;
