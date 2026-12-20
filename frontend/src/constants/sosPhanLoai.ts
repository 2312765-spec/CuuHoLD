// Câu hỏi phân loại mức độ khẩn cấp SOS (docs/phan-loai-muc-do-sos.md mục 5, CLAUDE.md Mục 15.37).
// BẢN SAO của backend/src/sos/triage/sos-triage.ts — backend mới là nơi TÍNH cấp; ở đây chỉ để hiện câu
// hỏi và đọc lại câu trả lời. sosPhanLoai.spec.ts import thẳng file backend để khoá hai bên trùng khít:
// sửa một bên mà quên bên kia là test đỏ.

import type { SosType } from '@/types'
import type { SosSeverity } from '@/shared/socket-events.types'

export type NoiChay = 'building' | 'forest'
export type NhomCauHoi = Exclude<SosType, 'fire'> | 'fire_building' | 'fire_forest'

export interface CauHoiPhanLoai {
  id: string
  label: string
  level?: SosSeverity
  plus?: true
}

export interface NhomPhanLoai {
  defaultLevel: SosSeverity
  items: readonly CauHoiPhanLoai[]
}

export const CAP_MAC_DINH: Record<SosType, SosSeverity> = {
  drowning: 4,
  fire: 4,
  landslide: 4,
  flood: 3,
  medical: 3,
  accident: 3,
  adventure: 2,
  lost: 2,
  agricultural: 1,
  other: 1
}

const CAU_Y_TE: readonly CauHoiPhanLoai[] = [
  { id: 'bat_tinh', label: 'Người bị nạn bất tỉnh, không trả lời được', level: 4 },
  { id: 'kho_tho', label: 'Không thở hoặc thở rất khó', level: 4 },
  { id: 'chay_mau', label: 'Chảy máu nhiều không cầm được, hoặc co giật', level: 4 },
  { id: 'khong_di_duoc', label: 'Tỉnh táo nhưng không tự đi lại được (gãy xương, đau dữ dội)', level: 3 },
  { id: 'tu_di_duoc', label: 'Tỉnh táo và tự đi lại được', level: 2 }
]

const CAU_TAI_NAN: readonly CauHoiPhanLoai[] = [
  ...CAU_Y_TE,
  { id: 'bi_ket', label: 'Có người bị kẹt trong xe hoặc dưới vật nặng', level: 3 },
  { id: 'kho_tiep_can', label: 'Nơi xảy ra khó tiếp cận (vực, suối, rừng sâu)', plus: true }
]

export const NHOM_PHAN_LOAI: Record<NhomCauHoi, NhomPhanLoai> = {
  drowning: {
    defaultLevel: 4,
    items: [{ id: 'da_len_bo', label: 'Người đó đã được đưa lên bờ, tỉnh táo và thở bình thường', level: 3 }]
  },
  fire_building: {
    defaultLevel: 4,
    items: [
      { id: 'mac_ket', label: 'Có người còn mắc kẹt bên trong', level: 4 },
      { id: 'bong_ngat', label: 'Có người bị bỏng hoặc ngạt khói', level: 3 },
      { id: 'lan_nha_ben', label: 'Lửa đang lan sang nhà bên cạnh', level: 3 },
      { id: 'chay_nho_an_toan', label: 'Đám cháy nhỏ, mọi người đã ra ngoài an toàn', level: 2 },
      { id: 'da_tat', label: 'Lửa đã tắt, chỉ cần kiểm tra', level: 1 }
    ]
  },
  fire_forest: {
    defaultLevel: 3,
    items: [
      { id: 'mac_ket', label: 'Có người mắc kẹt trong hoặc gần đám cháy', level: 4 },
      { id: 'tien_ve_khu_dan_cu', label: 'Lửa đang tiến về phía nhà dân, khu dân cư', level: 4 },
      { id: 'lan_nhanh', label: 'Đám cháy đang lan rộng nhanh', level: 3 },
      { id: 'chay_nho_xa_dan', label: 'Đám cháy nhỏ, xa khu dân cư', level: 2 }
    ]
  },
  landslide: {
    defaultLevel: 4,
    items: [
      { id: 'vui_lap', label: 'Có người bị vùi lấp', level: 4 },
      { id: 'nha_sap_mac_ket', label: 'Nhà bị sập, hư hỏng, hoặc có người mắc kẹt, bị cô lập', level: 3 },
      { id: 'dang_sat_tiep', label: 'Đất đá vẫn đang tiếp tục sạt, có vết nứt mới', plus: true },
      { id: 'chi_chan_duong', label: 'Chỉ chặn đường, không ai gặp nguy hiểm', level: 1 }
    ]
  },
  flood: {
    defaultLevel: 3,
    items: [
      { id: 'duoi_nuoc', label: 'Có người đang ở dưới nước hoặc bị nước cuốn', level: 4 },
      { id: 'khong_len_cao', label: 'Nước đang dâng và không lên được chỗ cao hơn', level: 4 },
      { id: 'can_di_doi', label: 'Có người già, trẻ nhỏ, người bệnh cần di dời', level: 3 },
      { id: 'an_toan_co_lap', label: 'Đang ở chỗ cao an toàn, chỉ bị cô lập, cần lương thực, nước uống', level: 2 }
    ]
  },
  medical: { defaultLevel: 3, items: CAU_Y_TE },
  accident: { defaultLevel: 3, items: CAU_TAI_NAN },
  adventure: { defaultLevel: 2, items: CAU_TAI_NAN },
  lost: {
    defaultLevel: 2,
    items: [
      { id: 'nguoi_yeu', label: 'Có trẻ nhỏ, người già, người bệnh hoặc người bị thương', level: 3 },
      { id: 'troi_toi', label: 'Trời sắp tối, mưa lớn hoặc rét', plus: true },
      { id: 'gan_vuc_suoi', label: 'Đang ở gần vực, suối, khu vực nguy hiểm', plus: true },
      { id: 'an_toan', label: 'Người lớn khoẻ mạnh, đang an toàn, còn pin điện thoại', level: 2 }
    ]
  },
  agricultural: {
    defaultLevel: 1,
    items: [...CAU_Y_TE, { id: 'chi_tai_san', label: 'Chỉ thiệt hại cây trồng, vật nuôi, tài sản', level: 1 }]
  },
  other: {
    defaultLevel: 1,
    items: [...CAU_Y_TE, { id: 'chi_tai_san', label: 'Chỉ thiệt hại tài sản, không ai bị thương', level: 1 }]
  }
}

export const NHAN_NOI_CHAY: Record<NoiChay, string> = {
  building: 'Nhà, công trình',
  forest: 'Rừng, nương rẫy'
}

export function nhomCauHoi(type: SosType, noiChay?: NoiChay): NhomCauHoi {
  if (type !== 'fire') return type
  return noiChay === 'forest' ? 'fire_forest' : 'fire_building'
}

// Đọc lại câu trả lời đã lưu (triage_answers) thành câu chữ cho điều phối xem.
export function nhanCauTraLoi(type: SosType, noiChay: NoiChay | undefined, ids: readonly string[]): string[] {
  const cauHoi = NHOM_PHAN_LOAI[nhomCauHoi(type, noiChay)].items
  return ids.map((id) => cauHoi.find((c) => c.id === id)?.label ?? id)
}
