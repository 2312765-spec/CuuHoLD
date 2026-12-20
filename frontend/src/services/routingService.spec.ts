import { describe, it, expect, vi, beforeEach } from 'vitest'
import { http } from './http'
import { layTuyenDuongThat } from './routingService'

const TU = { lat: 11.94, lng: 108.44 }
const DEN = { lat: 11.95, lng: 108.45 }
const TUYEN = { distance_meters: 1000, duration_seconds: 100, geometry: [], instructions: [], profile: 'foot' }

describe('layTuyenDuongThat', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it('gửi phương tiện được chọn trong query (profile)', async () => {
    const get = vi.spyOn(http, 'get').mockResolvedValue({ data: { data: TUYEN } })

    const r = await layTuyenDuongThat(TU, DEN, 'foot')

    expect(r).toEqual(TUYEN)
    expect(get).toHaveBeenCalledWith(
      '/routing/route',
      expect.objectContaining({
        params: { fromLat: 11.94, fromLng: 108.44, toLat: 11.95, toLng: 108.45, profile: 'foot' }
      })
    )
  })

  it('không truyền phương tiện → mặc định ô tô (car)', async () => {
    const get = vi.spyOn(http, 'get').mockResolvedValue({ data: { data: TUYEN } })

    await layTuyenDuongThat(TU, DEN)

    expect(get.mock.calls[0][1]).toMatchObject({ params: { profile: 'car' } })
  })

  it('lỗi mạng/503 → nuốt lỗi, trả null và không hiện toast (đường chim bay đã vẽ sẵn)', async () => {
    const get = vi.spyOn(http, 'get').mockRejectedValue(new Error('503'))

    expect(await layTuyenDuongThat(TU, DEN, 'motorcycle')).toBeNull()
    expect(get.mock.calls[0][1]).toMatchObject({ khongHienToastLoi: true })
  })
})
