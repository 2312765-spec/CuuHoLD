// Service routing (OpenRouteService qua backend, CLAUDE.md Mục 15.13).
// GET /api/routing/route — role rescuer.
//
// Nuốt lỗi, trả null thay vì throw: đường chim bay (utils/geo.ts) đã vẽ sẵn làm fallback ở
// RescuerView.vue ngay khi chưa/không có route thật (thiếu ORS_API_KEY, ORS lỗi, mất mạng...)
// — đây là tính năng NÂNG CAO, không nên hiện toast lỗi mỗi lần gọi thất bại.

import { http } from './http'
import { CONFIG } from '@/config'
import type { RouteProfile, RouteResult } from '@/types'
import type { ToaDo } from '@/utils/geo'

// profile: phương tiện (mặc định ô tô). Backend chỉ nhận car | motorcycle | foot | boat, giá trị khác bị 400.
export async function layTuyenDuongThat(
  from: ToaDo,
  to: ToaDo,
  profile: RouteProfile = 'car'
): Promise<RouteResult | null> {
  try {
    const { data } = await http.get(CONFIG.endpoints.routing, {
      params: { fromLat: from.lat, fromLng: from.lng, toLat: to.lat, toLng: to.lng, profile },
      khongHienToastLoi: true
    })
    return data.data as RouteResult
  } catch {
    return null
  }
}
