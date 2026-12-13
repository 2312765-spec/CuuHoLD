// Nhãn hiển thị cho cảnh báo/chặn đường và báo cáo cộng đồng — dùng chung cho form báo cáo,
// bảng kiểm duyệt và Dashboard (trước đây mỗi nơi tự định nghĩa lại cùng một bảng).

import type {
  AiSignal,
  HazardType,
  HazardSeverity,
  ReportStatus,
  VerificationFlag,
  VerificationLevel
} from '@/types'

export const HAZARD_TYPES: HazardType[] = ['landslide', 'fallen_tree', 'flood', 'danger', 'other']

export const HAZARD_TYPE_LABEL: Record<HazardType, string> = {
  landslide: 'Sạt lở',
  fallen_tree: 'Cây đổ',
  flood: 'Ngập lụt',
  danger: 'Nguy hiểm',
  other: 'Cảnh báo khác'
}

// 'blocked' = ĐỎ (chặn đường, tuyến đi né), 'caution' = VÀNG (cẩn trọng, chỉ hiển thị).
export const HAZARD_SEVERITY_LABEL: Record<HazardSeverity, string> = {
  blocked: 'Đỏ',
  caution: 'Vàng'
}

export const REPORT_STATUS_LABEL: Record<ReportStatus, string> = {
  pending: 'Chờ duyệt',
  approved: 'Đã duyệt',
  rejected: 'Không được duyệt'
}

// ---- Đối chiếu bộ ảnh của báo cáo (chỉ commander thấy) ----
// Ngưỡng trong câu chữ khớp backend/src/hazard-reports/verification/capture-set.ts.
export const VERIFICATION_LEVEL_LABEL: Record<VerificationLevel, string> = {
  ok: 'Khớp',
  warn: 'Cần xem kỹ',
  risk: 'Nghi ngờ'
}

export const VERIFICATION_FLAG_LABEL: Record<VerificationFlag, string> = {
  heading_missing: 'Thiếu hướng chụp (máy không đọc được la bàn hoặc không cấp quyền)',
  views_not_distinct: 'Các ảnh không đủ 4 góc nhìn khác nhau',
  gps_missing: 'Có ảnh không ghi được vị trí GPS lúc chụp',
  gps_far_from_report: 'Có ảnh chụp cách vị trí báo cáo hơn 300 m',
  time_missing: 'Có ảnh không có giờ chụp',
  time_stale: 'Giờ chụp lệch giờ gửi báo cáo hơn 30 phút',
  time_spread: 'Các ảnh chụp cách nhau hơn 10 phút (không liền mạch)',
  duplicate_photo: 'Có ảnh giống hệt nhau trong cùng báo cáo',
  reused_photo: 'Có ảnh đã xuất hiện trong báo cáo khác',
  desktop_device: 'Gửi từ máy tính, không phải điện thoại',
  ai_metadata: 'Metadata ảnh khai báo do AI tạo hoặc do công cụ tạo ảnh AI',
  ai_suspected: 'Bộ phát hiện AI nghi ảnh do AI tạo'
}

export const AI_SIGNAL_LABEL: Record<AiSignal, string> = {
  iptc_ai_source: 'Metadata khai nguồn ảnh là "do AI tạo"',
  ai_generator_name: 'Metadata ghi tên công cụ tạo ảnh AI',
  png_generation_params: 'Có tham số sinh ảnh (Stable Diffusion, ComfyUI…)'
}
