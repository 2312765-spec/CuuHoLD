// Mức độ khẩn cấp của SOS — để Bảng điều phối xếp ca gấp nhất lên đầu và tô màu thẻ.
// Từ CLAUDE.md Mục 15.37 backend lưu cấp 1–4 (sos_requests.severity): cấp mặc định theo loại lúc tạo,
// rồi tính lại từ câu trả lời của nạn nhân, hoặc điều phối chỉnh tay (docs/phan-loai-muc-do-sos.md).
// Backend cũ / SOS cũ chưa có cấp (severity null/thiếu) → lấy cấp mặc định theo loại, y như bảng cũ.
//   4 Nguy kịch:    đe doạ tính mạng ngay (bất tỉnh, bị nước cuốn, vùi lấp, mắc kẹt trong đám cháy)
//   3 Nghiêm trọng: có người bị thương/mắc kẹt, tình hình đang xấu đi
//   2 Trung bình:   cần hỗ trợ, đang an toàn tạm thời
//   1 Thấp:         không ai gặp nguy hiểm trực tiếp

import type { SosListItem, SosStatus, SosType } from '@/types'
import type { SosSeverity } from '@/shared/socket-events.types'
import { CAP_MAC_DINH } from './sosPhanLoai'

export type MucDoSos = 'nguy-kich' | 'nang' | 'vua' | 'nhe'

export const MUC_DO_THEO_CAP: Record<SosSeverity, MucDoSos> = {
  4: 'nguy-kich',
  3: 'nang',
  2: 'vua',
  1: 'nhe'
}

export const NHAN_MUC_DO: Record<MucDoSos, string> = {
  'nguy-kich': 'Nguy kịch',
  nang: 'Nghiêm trọng',
  vua: 'Trung bình',
  nhe: 'Thấp'
}

export const NHAN_NGUON_MUC_DO = {
  default: 'theo loại sự cố',
  triage: 'theo nạn nhân khai',
  commander: 'điều phối đã xác minh'
} as const

// Chống bỏ quên ca cấp thấp (docs/phan-loai-muc-do-sos.md mục 6.2): ca CHƯA có đội chờ quá lâu thì
// HIỂN THỊ và XẾP như cấp trên — cấp lưu trên server không đổi. Chỉ nâng 1 bậc.
export const PHUT_NANG_CAP_CHO_LAU: Partial<Record<SosSeverity, number>> = { 1: 60, 2: 30 }

// SOS đã kết thúc không cần ai xử lý nữa — luôn xuống cuối dù loại nghiêm trọng tới đâu.
const DA_KET_THUC: ReadonlySet<SosStatus> = new Set(['resolved', 'cancelled', 'false_alarm'])

interface CoMucDo {
  type: SosType
  severity?: SosSeverity | null
}

export function capSos(s: CoMucDo): SosSeverity {
  return s.severity ?? CAP_MAC_DINH[s.type] ?? 1
}

export interface CapHienThi {
  cap: SosSeverity
  // true khi cap đã được nâng 1 bậc vì ca chờ quá lâu chưa có đội.
  daNangDoChoLau: boolean
}

export function capHienThi(
  s: CoMucDo & Pick<SosListItem, 'status' | 'created_at'>,
  nowMs: number = Date.now()
): CapHienThi {
  const cap = capSos(s)
  const nguong = PHUT_NANG_CAP_CHO_LAU[cap]
  const taoLuc = new Date(s.created_at).getTime()
  if (s.status === 'pending' && nguong !== undefined && Number.isFinite(taoLuc) && nowMs - taoLuc >= nguong * 60_000) {
    return { cap: (cap + 1) as SosSeverity, daNangDoChoLau: true }
  }
  return { cap, daNangDoChoLau: false }
}

export function mucDoSos(s: CoMucDo & Pick<SosListItem, 'status' | 'created_at'>, nowMs?: number): MucDoSos {
  return MUC_DO_THEO_CAP[capHienThi(s, nowMs).cap]
}

export function laSosDaKetThuc(status: SosStatus): boolean {
  return DA_KET_THUC.has(status)
}

export type CachSapXepSos = 'khan-cap' | 'moi-nhat' | 'cho-lau-nhat'

export const NHAN_CACH_SAP_XEP: Record<CachSapXepSos, string> = {
  'khan-cap': 'Khẩn cấp nhất',
  'moi-nhat': 'Mới nhất',
  'cho-lau-nhat': 'Chờ lâu nhất'
}

function thoiGian(s: SosListItem): number {
  return new Date(s.created_at).getTime() || 0
}

// Trả MẢNG MỚI (không sắp xếp tại chỗ danh sách gốc mà socket đang cập nhật).
export function sapXepSos(
  ds: readonly SosListItem[],
  cach: CachSapXepSos,
  nowMs: number = Date.now()
): SosListItem[] {
  return [...ds].sort((a, b) => {
    // Ca chưa kết thúc luôn đứng trước ca đã kết thúc, với mọi cách sắp xếp.
    const ketThuc = Number(laSosDaKetThuc(a.status)) - Number(laSosDaKetThuc(b.status))
    if (ketThuc !== 0) return ketThuc
    if (cach === 'moi-nhat') return thoiGian(b) - thoiGian(a)
    if (cach === 'cho-lau-nhat') return thoiGian(a) - thoiGian(b)
    const mucDo = capHienThi(b, nowMs).cap - capHienThi(a, nowMs).cap
    if (mucDo !== 0) return mucDo
    // Cùng mức độ: ca chưa có đội nhận (pending) lên trước, rồi tới ca mới nhất.
    const choXuLy = Number(b.status === 'pending') - Number(a.status === 'pending')
    if (choXuLy !== 0) return choXuLy
    return thoiGian(b) - thoiGian(a)
  })
}
