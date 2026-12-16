// Tìm địa điểm DỰ PHÒNG qua backend GET /api/geocode/search (OpenRouteService, có cache, chỉ trả
// địa điểm trong tỉnh). Ô "Tìm địa điểm" tìm trước trong file đóng gói sẵn (utils/diaDiem.ts) —
// chỉ khi bấm Enter mà không có kết quả mới gọi tới đây, để không tiêu hạn mức ORS mỗi lần gõ.
// Lỗi/mất mạng → null (component tự báo), không hiện toast chung.

import { http } from '@/services/http'
import { CONFIG } from '@/config'
import type { DiaDiem } from '@/utils/diaDiem'

interface PhanHoi {
  data: { ten: string; lat: number; lng: number; maXa: string }[]
}

export async function timDiaDiemMayChu(tuKhoa: string): Promise<DiaDiem[] | null> {
  try {
    const { data } = await http.get<PhanHoi>(CONFIG.endpoints.geocodeSearch, {
      params: { q: tuKhoa.trim() },
      khongHienToastLoi: true
    })
    return data.data.map((d) => ({ ...d, loai: 'khac' as const }))
  } catch {
    return null
  }
}
