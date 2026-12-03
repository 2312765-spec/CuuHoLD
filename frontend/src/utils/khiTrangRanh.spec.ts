import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { khiBanDoDaVe, khiTrangRanh, SU_KIEN_BAN_DO_DA_VE } from './khiTrangRanh'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe('khiTrangRanh', () => {
  it('trang đã tải xong → chạy sau khi rảnh, không chạy ngay', () => {
    const viec = vi.fn()
    khiTrangRanh(viec)
    expect(viec).not.toHaveBeenCalled()
    vi.advanceTimersByTime(250)
    expect(viec).toHaveBeenCalledTimes(1)
  })
})

describe('khiBanDoDaVe — việc không gấp ở trang bản đồ chờ tile nền', () => {
  it('chưa có sự kiện bản đồ đã vẽ → chưa chạy dù trang đã rảnh', () => {
    const viec = vi.fn()
    khiBanDoDaVe(viec)
    vi.advanceTimersByTime(1000)
    expect(viec).not.toHaveBeenCalled()
  })

  it('bản đồ báo đã vẽ → chạy khi rảnh, đúng 1 lần kể cả hết hạn chờ sau đó', () => {
    const viec = vi.fn()
    khiBanDoDaVe(viec)
    window.dispatchEvent(new Event(SU_KIEN_BAN_DO_DA_VE))
    vi.advanceTimersByTime(250)
    expect(viec).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(5000)
    expect(viec).toHaveBeenCalledTimes(1)
  })

  it('bản đồ không bao giờ báo (lỗi tile) → vẫn chạy sau thời hạn tối đa', () => {
    const viec = vi.fn()
    khiBanDoDaVe(viec, 4000)
    vi.advanceTimersByTime(4300)
    expect(viec).toHaveBeenCalledTimes(1)
  })
})
