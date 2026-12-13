import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { useGpsLienTuc } from './useGpsLienTuc'

type OkCb = (p: GeolocationPosition) => void
type ErrCb = (e: GeolocationPositionError) => void

function giaGeolocation(): {
  geo: Pick<Geolocation, 'watchPosition' | 'clearWatch'>
  ok: () => OkCb
  err: () => ErrCb
  clearWatch: ReturnType<typeof vi.fn>
  watchPosition: ReturnType<typeof vi.fn>
} {
  let ok: OkCb = () => undefined
  let err: ErrCb = () => undefined
  const watchPosition = vi.fn((s: OkCb, e: ErrCb) => {
    ok = s
    err = e
    return 7
  })
  const clearWatch = vi.fn()
  return {
    geo: { watchPosition, clearWatch } as unknown as Pick<Geolocation, 'watchPosition' | 'clearWatch'>,
    ok: () => ok,
    err: () => err,
    clearWatch,
    watchPosition
  }
}

const viTri = (lat: number, lng: number, accuracy: number): GeolocationPosition =>
  ({ coords: { latitude: lat, longitude: lng, accuracy } }) as GeolocationPosition

describe('useGpsLienTuc', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-13T08:00:00.000Z'))
  })
  afterEach(() => vi.useRealTimers())

  it('bật độ chính xác cao và ghi lại điểm mới nhất kèm thời điểm nhận', () => {
    const g = giaGeolocation()
    const gps = useGpsLienTuc(g.geo)
    gps.batDau()
    expect(g.watchPosition).toHaveBeenCalledTimes(1)
    expect(g.watchPosition.mock.calls[0][2]).toMatchObject({ enableHighAccuracy: true })

    g.ok()(viTri(11.94, 108.44, 8.4))
    expect(gps.diem.value).toEqual({
      lat: 11.94,
      lng: 108.44,
      doChinhXacM: 8,
      luc: Date.now()
    })
  })

  it('diemConMoi(): chỉ trả điểm nhận trong 20 giây gần đây — điểm cũ hơn bị bỏ, không gắn nhầm vị trí cũ vào ảnh mới', () => {
    const g = giaGeolocation()
    const gps = useGpsLienTuc(g.geo)
    gps.batDau()
    g.ok()(viTri(11.94, 108.44, 8))
    expect(gps.diemConMoi()).not.toBeNull()
    vi.advanceTimersByTime(19_000)
    expect(gps.diemConMoi()).not.toBeNull()
    vi.advanceTimersByTime(2_000)
    expect(gps.diemConMoi()).toBeNull()
  })

  it('chưa có điểm nào → diemConMoi() = null', () => {
    const gps = useGpsLienTuc(giaGeolocation().geo)
    gps.batDau()
    expect(gps.diemConMoi()).toBeNull()
  })

  it('lỗi định vị (từ chối quyền…) → đánh dấu loi, KHÔNG ném', () => {
    const g = giaGeolocation()
    const gps = useGpsLienTuc(g.geo)
    gps.batDau()
    g.err()({ code: 1, message: 'denied' } as GeolocationPositionError)
    expect(gps.loi.value).toBe(true)
  })

  it('có điểm mới sau lỗi thì hết báo lỗi', () => {
    const g = giaGeolocation()
    const gps = useGpsLienTuc(g.geo)
    gps.batDau()
    g.err()({ code: 3, message: 'timeout' } as GeolocationPositionError)
    g.ok()(viTri(11.94, 108.44, 8))
    expect(gps.loi.value).toBe(false)
  })

  it('không có API định vị → loi = true, không văng', () => {
    const gps = useGpsLienTuc(undefined)
    gps.batDau()
    expect(gps.loi.value).toBe(true)
  })

  it('dung() gỡ watch; bật hai lần không tạo hai watch', () => {
    const g = giaGeolocation()
    const gps = useGpsLienTuc(g.geo)
    gps.batDau()
    gps.batDau()
    expect(g.watchPosition).toHaveBeenCalledTimes(1)
    gps.dung()
    expect(g.clearWatch).toHaveBeenCalledWith(7)
  })
})
