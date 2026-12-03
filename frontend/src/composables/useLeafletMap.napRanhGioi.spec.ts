// NF-PERF-02: ranh giới xã/phường (~1 MB) KHÔNG được tải song song với tile nền lúc mở /map, và
// initMap() không được chờ nó — trước đây hai bên tranh băng thông trên 4G chậm, rồi parse + vẽ
// thành tác vụ dài đúng lúc tile vừa về, LCP /map 6,3 s trên PageSpeed. Bản đồ cũng phải mở thẳng
// vào khung tỉnh (không fitBounds lại sau khi ranh giới về).
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import L from 'leaflet'
import { useLeafletMap } from './useLeafletMap'
import { KHUNG_TINH } from '@/utils/khungTinh'

const GEOJSON = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: { ten_xa: 'Phường Thử' },
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [108.4, 11.9],
            [108.5, 11.9],
            [108.5, 12.0],
            [108.4, 11.9]
          ]
        ]
      }
    }
  ]
}

let container: HTMLDivElement
const fetchGia = vi.fn()

// jsdom không có canvas — bản đồ dùng preferCanvas. Context 2D giả: mọi hàm là no-op, chỉ để
// Leaflet vẽ chạy qua (test này kiểm THỜI ĐIỂM tải, không kiểm hình vẽ).
HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement) {
  return new Proxy(
    {},
    { get: (_t, ten) => (ten === 'canvas' ? this : () => undefined) }
  ) as unknown as CanvasRenderingContext2D
} as unknown as typeof HTMLCanvasElement.prototype.getContext

beforeEach(() => {
  setActivePinia(createPinia())
  vi.useFakeTimers()
  container = document.createElement('div')
  container.id = 'ban-do-thu'
  Object.defineProperty(container, 'clientWidth', { value: 400, configurable: true })
  Object.defineProperty(container, 'clientHeight', { value: 700, configurable: true })
  document.body.appendChild(container)
  fetchGia.mockReset()
  fetchGia.mockImplementation((url: string) =>
    Promise.resolve(
      new Response(url.includes('lamdong-wards') ? JSON.stringify(GEOJSON) : '{}', {
        status: url.includes('lamdong-wards') ? 200 : 404,
        headers: { 'content-type': 'application/json' }
      })
    )
  )
  vi.stubGlobal('fetch', fetchGia)
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  container.remove()
})

const goiRanhGioi = (): unknown[][] =>
  fetchGia.mock.calls.filter((c) => String(c[0]).includes('lamdong-wards'))

describe('useLeafletMap — nạp ranh giới sau tile nền', () => {
  it('initMap trả về ngay, chưa tải ranh giới; mở sẵn đúng khung tỉnh', async () => {
    const lm = useLeafletMap()
    const map = await lm.initMap('ban-do-thu', 'ranh-gioi')
    expect(goiRanhGioi()).toHaveLength(0)
    expect(map.getBounds().intersects(L.latLngBounds(KHUNG_TINH))).toBe(true)
    // Ranh giới chưa về → khung chặn ghim (báo hộ) vẫn có: lùi về khung tỉnh tính sẵn.
    expect(lm.layKhungTinh()?.equals(L.latLngBounds(KHUNG_TINH))).toBe(true)
    lm.destroyMap()
  })

  it('tile không báo xong → chậm nhất 1,5 s sau mới tải ranh giới (đúng 1 lần)', async () => {
    const lm = useLeafletMap()
    await lm.initMap('ban-do-thu', 'ranh-gioi')
    await vi.advanceTimersByTimeAsync(1499)
    expect(goiRanhGioi()).toHaveLength(0)
    await vi.advanceTimersByTimeAsync(1)
    expect(goiRanhGioi()).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(5000)
    expect(goiRanhGioi()).toHaveLength(1)
    lm.destroyMap()
  })

  it('rời trang trước khi ranh giới về → không vẽ lên bản đồ đã huỷ', async () => {
    const lm = useLeafletMap()
    await lm.initMap('ban-do-thu', 'ranh-gioi')
    lm.destroyMap()
    await vi.advanceTimersByTimeAsync(2000)
    expect(lm.boundaryError.value).toBeNull()
  })
})
