// NF-PERF-02: danh sách tên xã (file ~1 MB) KHÔNG được tải ngay lúc component gọi useXaPhuong()
// (bộ lọc xã gắn vào /map lúc mở trang) — chỉ tải sau khi trang đã tải xong, lúc rảnh.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const taiDanhSachXa = vi.fn()
vi.mock('@/utils/xaPhuong', async (goc) => ({
  ...(await goc<typeof import('@/utils/xaPhuong')>()),
  taiDanhSachXa: () => taiDanhSachXa()
}))

beforeEach(() => {
  vi.resetModules()
  vi.useFakeTimers()
  taiDanhSachXa.mockReset()
  taiDanhSachXa.mockResolvedValue([
    { ma: '24778', ten: 'Lâm Viên - Đà Lạt', loai: 'Phường', khung: [[11.9, 108.4], [12, 108.5]] }
  ])
})
afterEach(() => vi.useRealTimers())

describe('useXaPhuong — tải danh sách xã khi trang rảnh', () => {
  it('chưa tải ngay lúc gọi; sau khi trang rảnh mới tải (đúng 1 lần), tên xã hiện đúng', async () => {
    const { useXaPhuong } = await import('./useXaPhuong')
    const { tenXa } = useXaPhuong()
    useXaPhuong()
    expect(taiDanhSachXa).not.toHaveBeenCalled()
    expect(tenXa('24778')).toBe('Xã/phường 24778')

    await vi.advanceTimersByTimeAsync(300)
    expect(taiDanhSachXa).toHaveBeenCalledTimes(1)
    expect(tenXa('24778')).toBe('Phường Lâm Viên - Đà Lạt')
  })
})
