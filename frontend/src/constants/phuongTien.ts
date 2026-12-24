// Phương tiện di chuyển của rescuer khi xem đường tới nạn nhân (CLAUDE.md Mục 15.43).
// `id` trùng ROUTE_PROFILES của backend (backend/src/routing/route-profile.ts) — đổi một bên phải đổi bên kia.

import type { RouteProfile } from '@/types'

export interface ThongTinPhuongTien {
  id: RouteProfile
  nhan: string
  // Cụm dùng trong câu "≈ 5,2 km <cụm này> · ~12 phút".
  nhanTuyen: string
  // Tốc độ giả định khi KHÔNG có tuyến thật (đường chim bay dự phòng). Ô tô 40 km/h khớp backend
  // GisService.findNearestTeams (SRS F-GIS-01); xe máy/đi bộ là ước lượng thô, giao diện luôn ghi "ước tính".
  tocDoUocTinhKmh: number
  // true khi tuyến/thời gian chỉ là xấp xỉ: xe máy (có thể phải dùng đường ô tô tránh cao tốc), xuồng (bản đồ không
  // biết mực nước, dòng chảy, ghềnh đá, cầu thấp).
  uocTinh: boolean
  // Giá trị `travelmode` của Google Maps URL (link dự phòng); null = để mặc định (lái xe).
  googleTravelMode: 'two-wheeler' | 'walking' | null
}

export const DANH_SACH_PHUONG_TIEN: readonly ThongTinPhuongTien[] = [
  {
    id: 'car',
    nhan: 'Ô tô',
    nhanTuyen: 'theo đường ô tô',
    tocDoUocTinhKmh: 40,
    uocTinh: false,
    googleTravelMode: null
  },
  {
    id: 'motorcycle',
    nhan: 'Xe máy',
    nhanTuyen: 'đi xe máy (ước tính)',
    tocDoUocTinhKmh: 35,
    uocTinh: true,
    googleTravelMode: 'two-wheeler'
  },
  {
    id: 'foot',
    nhan: 'Đi bộ',
    nhanTuyen: 'đi bộ',
    tocDoUocTinhKmh: 5,
    uocTinh: false,
    googleTravelMode: 'walking'
  },
  {
    id: 'boat',
    nhan: 'Đường biển',
    nhanTuyen: 'đường biển (ước tính)',
    tocDoUocTinhKmh: 15,
    uocTinh: true,
    // Google Maps không dẫn đường thuỷ. Chỉ dùng khi app không có GPS (RescuerView) → mở chỉ đường bộ mặc định.
    googleTravelMode: null
  }
]

export const PHUONG_TIEN_MAC_DINH: RouteProfile = 'car'

// Khoá localStorage nhớ phương tiện đã chọn — chỉ là tuỳ chọn giao diện (CLAUDE.md Mục 4), qua utils/khoLuuTru.ts.
export const KHOA_LUU_PHUONG_TIEN = 'rescue.phuongTien'

export function laPhuongTien(giaTri: unknown): giaTri is RouteProfile {
  return DANH_SACH_PHUONG_TIEN.some((p) => p.id === giaTri)
}

export function thongTinPhuongTien(id: RouteProfile): ThongTinPhuongTien {
  return DANH_SACH_PHUONG_TIEN.find((p) => p.id === id) ?? DANH_SACH_PHUONG_TIEN[0]
}

// Cụm đứng trước "còn ~X km" trên thẻ theo dõi SOS của NẠN NHÂN, nói đúng đội đang đi bằng gì. Ô tô (và dữ liệu cũ
// không có profile) giữ nguyên "Theo đường bộ" như trước; đi bộ/xe máy phải ghi rõ vì "đường bộ" dễ bị hiểu là đi bộ.
export function nhanDuongDiCuaDoi(profile: RouteProfile | undefined, uocTinh: boolean): string {
  if (profile === 'foot') return 'Đội đi bộ'
  if (profile === 'motorcycle') return uocTinh ? 'Đội đi xe máy (ước tính)' : 'Đội đi xe máy'
  if (profile === 'boat') return 'Đội đi đường biển (ước tính)'
  return 'Theo đường bộ'
}
