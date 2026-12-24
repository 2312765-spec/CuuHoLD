import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { useLaBan } from './useLaBan'

// jsdom không có DeviceOrientationEvent → mỗi test tự dựng bản giả.
function phatSuKien(
  ten: 'deviceorientation' | 'deviceorientationabsolute',
  du: Record<string, unknown>
): void {
  window.dispatchEvent(Object.assign(new Event(ten), du))
}

describe('useLaBan', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.stubGlobal('DeviceOrientationEvent', class {})
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('Android: nghe sự kiện TUYỆT ĐỐI → cập nhật hướng; sự kiện tương đối KHÔNG ghi đè bằng null', async () => {
    const lb = useLaBan()
    await lb.batDau()
    expect(lb.trangThai.value).toBe('dang_nghe')

    phatSuKien('deviceorientationabsolute', { alpha: 270, beta: 90, gamma: 0, absolute: true })
    expect(lb.huong.value).toBe(90)

    // Chrome Android vẫn bắn thêm `deviceorientation` (tương đối) — không phải la bàn, bỏ qua.
    phatSuKien('deviceorientation', { alpha: 12, beta: 90, gamma: 0, absolute: false })
    expect(lb.huong.value).toBe(90)
    lb.dung()
  })

  it('iOS: xin quyền (requestPermission) rồi dùng webkitCompassHeading', async () => {
    const requestPermission = vi.fn().mockResolvedValue('granted')
    vi.stubGlobal('DeviceOrientationEvent', Object.assign(class {}, { requestPermission }))
    const lb = useLaBan()
    await lb.batDau()
    expect(requestPermission).toHaveBeenCalledTimes(1)

    phatSuKien('deviceorientation', { alpha: 0, absolute: false, webkitCompassHeading: 200 })
    expect(lb.huong.value).toBe(200)
    lb.dung()
  })

  it('iOS: người dùng từ chối quyền → bi_tu_choi, không lắng nghe', async () => {
    vi.stubGlobal(
      'DeviceOrientationEvent',
      Object.assign(class {}, { requestPermission: vi.fn().mockResolvedValue('denied') })
    )
    const lb = useLaBan()
    await lb.batDau()
    expect(lb.trangThai.value).toBe('bi_tu_choi')
    phatSuKien('deviceorientation', { alpha: 0, absolute: false, webkitCompassHeading: 200 })
    expect(lb.huong.value).toBeNull()
  })

  it('iOS: requestPermission ném lỗi (không có thao tác người dùng) → bi_tu_choi, không văng lỗi', async () => {
    vi.stubGlobal(
      'DeviceOrientationEvent',
      Object.assign(class {}, { requestPermission: vi.fn().mockRejectedValue(new Error('x')) })
    )
    const lb = useLaBan()
    await expect(lb.batDau()).resolves.toBeUndefined()
    expect(lb.trangThai.value).toBe('bi_tu_choi')
  })

  it('trình duyệt không có DeviceOrientationEvent → khong_ho_tro', async () => {
    vi.unstubAllGlobals()
    vi.stubGlobal('DeviceOrientationEvent', undefined)
    const lb = useLaBan()
    await lb.batDau()
    expect(lb.trangThai.value).toBe('khong_ho_tro')
  })

  it('bật nghe nhưng sau 3 giây vẫn không có hướng hợp lệ nào (máy không có la bàn) → khong_ho_tro', async () => {
    const lb = useLaBan()
    await lb.batDau()
    expect(lb.trangThai.value).toBe('dang_nghe')
    vi.advanceTimersByTime(3100)
    expect(lb.trangThai.value).toBe('khong_ho_tro')
    lb.dung()
  })

  it('có hướng trước hạn 3 giây thì KHÔNG bị chuyển sang khong_ho_tro', async () => {
    const lb = useLaBan()
    await lb.batDau()
    phatSuKien('deviceorientationabsolute', { alpha: 0, beta: 90, gamma: 0, absolute: true })
    vi.advanceTimersByTime(5000)
    expect(lb.trangThai.value).toBe('dang_nghe')
    lb.dung()
  })

  it('dung() gỡ lắng nghe: sự kiện sau đó không đổi hướng nữa', async () => {
    const lb = useLaBan()
    await lb.batDau()
    phatSuKien('deviceorientationabsolute', { alpha: 270, beta: 90, gamma: 0, absolute: true })
    lb.dung()
    phatSuKien('deviceorientationabsolute', { alpha: 180, beta: 90, gamma: 0, absolute: true })
    expect(lb.huong.value).toBe(90)
  })

  it('bật hai lần không nhân đôi bộ lắng nghe', async () => {
    const lb = useLaBan()
    const them = vi.spyOn(window, 'addEventListener')
    await lb.batDau()
    await lb.batDau()
    const soLan = them.mock.calls.filter(([t]) => t === 'deviceorientationabsolute').length
    expect(soLan).toBe(1)
    lb.dung()
    them.mockRestore()
  })
})
