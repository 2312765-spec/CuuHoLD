// Trình bày kết quả đối chiếu bộ ảnh (cờ xác minh + dấu hiệu ảnh do AI tạo) cho commander. Chỉ là
// thông tin tham khảo để quyết định nhanh hơn — không thay cho việc xem ảnh và không tự duyệt/từ chối.

import { tenHuong } from '@/utils/huongLaBan'
import type { ReportPhotoInfo, ReportVerification } from '@/types'

// Ngưỡng của mô hình đang dùng (ml/ai-detector/lite/model/head.json), cũng là AI_IMAGE_DETECTOR_THRESHOLD đặt
// trên máy chủ. Lệch nhau thì báo cáo bị gắn cờ mà không ảnh nào hiện đỏ. 0.4 = mức "nên xem kỹ".
export const NGUONG_AI_CAO = 0.626
const NGUONG_AI_VUA = 0.4

export type MucAi = 'chua' | 'thap' | 'vua' | 'cao'

// 'chua' (chưa chấm / không chấm được) TÁCH RIÊNG với 'thap': thiếu điểm KHÔNG có nghĩa là ảnh thật.
export function mucAiCuaAnh(p: ReportPhotoInfo): MucAi {
  if (p.ai_signals.length > 0) return 'cao'
  if (p.ai_score === null) return 'chua'
  if (p.ai_score >= NGUONG_AI_CAO) return 'cao'
  if (p.ai_score >= NGUONG_AI_VUA) return 'vua'
  return 'thap'
}

export function coDauHieuAi(photos: readonly ReportPhotoInfo[]): boolean {
  return photos.some((p) => mucAiCuaAnh(p) === 'cao')
}

export function moTaAnh(p: ReportPhotoInfo): string {
  const phan: string[] = []
  phan.push(p.heading_deg === null ? 'không rõ hướng' : `${tenHuong(p.heading_deg)} (${p.heading_deg}°)`)
  if (p.captured_at !== null) {
    phan.push(
      new Date(p.captured_at).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })
    )
  }
  if (p.accuracy_m !== null) phan.push(`GPS ±${p.accuracy_m} m`)
  phan.push(p.ai_score === null ? 'chưa kiểm tra AI' : `AI ${Math.round(p.ai_score * 100)}%`)
  return phan.join(' · ')
}

export function tomTatXacMinh(v: ReportVerification): { nhan: string; lop: string } {
  switch (v.level) {
    case 'ok':
      return { nhan: 'Khớp: bộ ảnh nhất quán', lop: 'ver--ok' }
    case 'warn':
      return { nhan: 'Cần xem kỹ', lop: 'ver--warn' }
    case 'risk':
      return { nhan: 'Nghi ngờ: có dấu hiệu bất thường', lop: 'ver--risk' }
    default:
      return { nhan: 'Chưa đối chiếu (báo cáo cũ)', lop: 'ver--none' }
  }
}
