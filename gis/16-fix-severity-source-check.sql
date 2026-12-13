-- 16-fix-severity-source-check.sql — sửa ràng buộc severity_source của gis/15 (CLAUDE.md Mục 15.37).
--
-- Lỗi thật (2026-12-13): khi dán gis/15 vào Supabase SQL Editor, dòng CHECK bị ngắt NGAY TRONG chuỗi,
-- nên DB lưu giá trị cho phép là E'\r\ntriage' thay vì 'triage'. Mọi PATCH /api/sos/:id/triage bị DB
-- từ chối và backend trả 500 ("Máy chủ đang gặp sự cố"). File gis/15 trong repo vẫn đúng.
--
-- Chạy lại nhiều lần vẫn an toàn. Mỗi giá trị nằm trên một dòng riêng để lần dán sau không bị ngắt giữa chuỗi.

BEGIN;

ALTER TABLE sos_requests DROP CONSTRAINT IF EXISTS sos_requests_severity_source_check;

ALTER TABLE sos_requests ADD CONSTRAINT sos_requests_severity_source_check CHECK (
  severity_source IN (
    'default',
    'triage',
    'commander'
  )
);

-- Tự kiểm: ràng buộc mới phải nhận đúng 'triage' và không còn ký tự xuống dòng nào trong định nghĩa.
DO $$
DECLARE
  dinh_nghia TEXT;
BEGIN
  SELECT pg_get_constraintdef(oid) INTO dinh_nghia
  FROM pg_constraint
  WHERE conname = 'sos_requests_severity_source_check';

  IF dinh_nghia IS NULL OR dinh_nghia LIKE E'%\n%' OR dinh_nghia LIKE E'%\r%'
     OR dinh_nghia NOT LIKE '%''triage''%' THEN
    RAISE EXCEPTION 'Ràng buộc severity_source vẫn sai: %', dinh_nghia;
  END IF;
END $$;

COMMIT;
