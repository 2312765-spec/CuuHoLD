// Chụp nhiều góc: ghi đúng hướng/GPS/giờ lúc bấm chụp, chặn chụp trùng góc, xoá ảnh, giới hạn 8 ảnh.
// Camera/la bàn/GPS đều giả lập (jsdom không có).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { nextTick } from 'vue'
import { mount, flushPromises, type VueWrapper } from '@vue/test-utils'

const sensor = vi.hoisted(() => ({
  huong: { value: null as number | null },
  trangThaiLaBan: { value: 'dang_nghe' as string },
  diem: { value: null as { lat: number; lng: number; doChinhXacM: number; luc: number } | null }
}))

vi.mock('@/composables/useLaBan', async () => {
  const { ref: r } = await import('vue')
  sensor.huong = r<number | null>(null) as never
  sensor.trangThaiLaBan = r('dang_nghe') as never
  return {
    useLaBan: () => ({
      huong: sensor.huong,
      trangThai: sensor.trangThaiLaBan,
      batDau: vi.fn().mockResolvedValue(undefined),
      dung: vi.fn()
    })
  }
})
vi.mock('@/composables/useGpsLienTuc', async () => {
  const { ref: r } = await import('vue')
  sensor.diem = r(null) as never
  return {
    useGpsLienTuc: () => ({
      diem: sensor.diem,
      loi: r(false),
      batDau: vi.fn(),
      dung: vi.fn(),
      diemConMoi: () => sensor.diem.value
    })
  }
})
vi.mock('@/utils/image', () => ({
  chupKhungHinhThanhJpeg: vi.fn(async () => new Blob(['jpeg'], { type: 'image/jpeg' }))
}))

import ChupNhieuGoc from './ChupNhieuGoc.vue'
import type { AnhGocChup } from '@/types'

let w: VueWrapper | null = null

function giaStream(): MediaStream {
  const track = { stop: vi.fn(), addEventListener: vi.fn() }
  return { getTracks: () => [track], getVideoTracks: () => [track] } as unknown as MediaStream
}

beforeEach(() => {
  sensor.huong.value = null
  sensor.diem.value = null
  vi.stubGlobal('URL', { ...URL, createObjectURL: vi.fn(() => 'blob:x'), revokeObjectURL: vi.fn() })
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: { getUserMedia: vi.fn(async () => giaStream()) }
  })
  Object.defineProperty(HTMLVideoElement.prototype, 'videoWidth', { configurable: true, get: () => 1280 })
  Object.defineProperty(HTMLVideoElement.prototype, 'videoHeight', { configurable: true, get: () => 720 })
  Object.defineProperty(HTMLMediaElement.prototype, 'play', {
    configurable: true,
    value: vi.fn(async () => undefined)
  })
})
afterEach(() => {
  w?.unmount()
  w = null
  vi.unstubAllGlobals()
})

async function moCamera(): Promise<VueWrapper> {
  w = mount(ChupNhieuGoc)
  await w.find('.camera-open').trigger('click')
  await flushPromises()
  await w.find('video').trigger('playing') // khung hình đầu tiên → cho phép chụp
  return w
}

const nutChup = (v: VueWrapper) => v.find('.camera-shutter')
// Đổi hướng rồi chờ giao diện cập nhật trạng thái nút (nút đang khoá do trùng góc phải mở ra đã).
async function datHuong(h: number | null): Promise<void> {
  sensor.huong.value = h
  await nextTick()
}
async function chup(v: VueWrapper): Promise<void> {
  await nutChup(v).trigger('click')
  await flushPromises()
}
// emitted() trả mảng các lần phát, mỗi lần là mảng đối số → lấy đối số đầu của lần phát cuối.
const lanPhatCuoi = (v: VueWrapper): AnhGocChup[] => {
  const ds = v.emitted('update:photos') as AnhGocChup[][][]
  return ds[ds.length - 1][0]
}

describe('ChupNhieuGoc', () => {
  it('mỗi ảnh ghi hướng la bàn, GPS, sai số và giờ TẠI LÚC bấm chụp', async () => {
    const v = await moCamera()
    sensor.diem.value = { lat: 11.94, lng: 108.44, doChinhXacM: 8, luc: Date.now() }
    await datHuong(90)
    await chup(v)

    const [a] = lanPhatCuoi(v)
    expect(a.headingDeg).toBe(90)
    expect(a.lat).toBe(11.94)
    expect(a.lng).toBe(108.44)
    expect(a.accuracyM).toBe(8)
    expect(Number.isNaN(Date.parse(a.capturedAt))).toBe(false)
    expect(a.blob).toBeInstanceOf(Blob)
  })

  it('camera giữ mở giữa các lần chụp; đủ 4 ảnh từ 4 hướng thì báo đủ và nút đóng thành "Xong"', async () => {
    const v = await moCamera()
    for (const h of [0, 90, 180, 270]) {
      await datHuong(h)
      await chup(v)
    }
    expect(lanPhatCuoi(v).map((x) => x.headingDeg)).toEqual([0, 90, 180, 270])
    expect(v.text()).toContain('Đã đủ 4 ảnh')
    expect(v.text()).toContain('Xong')
    expect(v.findAll('.thumb')).toHaveLength(4)
  })

  it('chặn chụp trùng góc: cùng hướng (< 30°) và cùng chỗ → nút chụp bị khoá + nhắc xoay người; xoay đủ thì mở lại', async () => {
    const v = await moCamera()
    sensor.diem.value = { lat: 11.94, lng: 108.44, doChinhXacM: 8, luc: Date.now() }
    sensor.huong.value = 10
    await chup(v)

    sensor.huong.value = 20
    await flushPromises()
    expect(nutChup(v).attributes('disabled')).toBeDefined()
    expect(v.text()).toContain('cùng hướng')

    sensor.huong.value = 100
    await flushPromises()
    expect(nutChup(v).attributes('disabled')).toBeUndefined()
  })

  it('máy không có la bàn: vẫn chụp được, hướng = null (để server gắn cờ), không chặn trùng góc', async () => {
    const v = await moCamera()
    await chup(v)
    await chup(v)
    expect(lanPhatCuoi(v).map((x) => x.headingDeg)).toEqual([null, null])
  })

  it('không có GPS tươi → lat/lng/sai số null, vẫn chụp được', async () => {
    const v = await moCamera()
    await datHuong(0)
    await chup(v)
    const [a] = lanPhatCuoi(v)
    expect([a.lat, a.lng, a.accuracyM]).toEqual([null, null, null])
  })

  it('xoá một ảnh → danh sách phát ra không còn ảnh đó, chụp lại được góc đó', async () => {
    const v = await moCamera()
    await datHuong(0)
    await chup(v)
    await datHuong(90)
    await chup(v)
    expect(lanPhatCuoi(v)).toHaveLength(2)

    await v.findAll('.thumb-del')[0].trigger('click')
    expect(lanPhatCuoi(v).map((x) => x.headingDeg)).toEqual([90])
  })

  it('tối đa 8 ảnh: ảnh thứ 9 bị khoá', async () => {
    const v = await moCamera()
    for (let i = 0; i < 8; i++) {
      await datHuong((i * 45) % 360)
      await chup(v)
    }
    expect(lanPhatCuoi(v)).toHaveLength(8)
    expect(nutChup(v).attributes('disabled')).toBeDefined()
    expect(nutChup(v).text()).toContain('tối đa 8')
  })

  it('la bàn không dùng được → báo cho người dùng biết hậu quả (bị đánh dấu thiếu hướng)', async () => {
    sensor.trangThaiLaBan.value = 'bi_tu_choi'
    const v = await moCamera()
    expect(v.text()).toContain('thiếu hướng')
  })

  it('reset() xoá hết ảnh và tắt camera', async () => {
    const v = await moCamera()
    await chup(v)
    ;(v.vm as unknown as { reset: () => void }).reset()
    await flushPromises()
    expect(v.findAll('.thumb')).toHaveLength(0)
    expect(v.find('.camera-open').exists()).toBe(true)
  })
})
