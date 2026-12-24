// Báo cáo cộng đồng nhiều ảnh — khoá cấu hình request (CLAUDE.md Mục 15.42):
// http.ts đặt mặc định Content-Type: application/json; axios 1.x gặp FormData + header JSON sẽ tự đổi
// FormData thành JSON → mọi ảnh biến mất mà KHÔNG báo lỗi. Nên phải ghi rõ multipart.
import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('./http', () => ({ http: { post: vi.fn(), get: vi.fn() } }))

import { http } from './http'
import { guiBaoCaoCongDong, taiAnhBaoCao } from './hazardReportsService'
import type { AnhGocChup } from '@/types'

const post = vi.mocked(http.post)
const get = vi.mocked(http.get)

const anh = (n: number, huong: number | null): AnhGocChup => ({
  blob: new Blob([new Uint8Array([0xff, 0xd8, 0xff, n])], { type: 'image/jpeg' }),
  capturedAt: `2026-12-13T08:00:0${n}.000Z`,
  headingDeg: huong,
  lat: 11.94,
  lng: 108.44,
  accuracyM: 8
})

beforeEach(() => {
  post.mockReset()
  get.mockReset()
})

describe('guiBaoCaoCongDong', () => {
  it('gửi multipart: nhiều file "images" đúng thứ tự + photosMeta (chuỗi JSON) cùng thứ tự, timeout dài', async () => {
    post.mockResolvedValueOnce({ data: { data: { id: 'r1' } } })

    await guiBaoCaoCongDong({
      type: 'landslide',
      description: 'Đá lăn',
      lat: 11.94,
      lng: 108.44,
      accuracyMeters: 9,
      locationEstimated: false,
      photos: [anh(1, 0), anh(2, 90), anh(3, null), anh(4, 270)]
    })

    const [url, body, cauHinh] = post.mock.calls[0]
    expect(url).toBe('/hazard-reports')
    expect(body).toBeInstanceOf(FormData)
    const form = body as FormData

    const files = form.getAll('images')
    expect(files).toHaveLength(4)
    files.forEach((f) => expect(f).toBeInstanceOf(Blob))
    // không còn trường "image" cũ của bản một ảnh
    expect(form.get('image')).toBeNull()

    const meta = JSON.parse(form.get('photosMeta') as string) as Record<string, unknown>[]
    expect(meta).toHaveLength(4)
    expect(meta.map((m) => m.headingDeg)).toEqual([0, 90, null, 270])
    expect(meta[0]).toEqual({
      capturedAt: '2026-12-13T08:00:01.000Z',
      headingDeg: 0,
      lat: 11.94,
      lng: 108.44,
      accuracyM: 8
    })
    // blob KHÔNG được lọt vào JSON
    expect(Object.keys(meta[0])).not.toContain('blob')

    expect(form.get('type')).toBe('landslide')
    expect(form.get('lat')).toBe('11.94')
    expect(form.get('locationEstimated')).toBe('false')
    expect(cauHinh?.headers).toEqual({ 'Content-Type': 'multipart/form-data' })
    expect(cauHinh?.timeout).toBeGreaterThanOrEqual(60000)
  })
})

describe('taiAnhBaoCao', () => {
  it('mặc định tải ảnh số 1 theo đường dẫn theo vị trí, dạng blob (cần JWT nên không dùng <img src>)', async () => {
    const createObjectURL = vi.fn().mockReturnValue('blob:x')
    vi.stubGlobal('URL', { ...URL, createObjectURL })
    get.mockResolvedValueOnce({ data: new Blob(['x']) })

    expect(await taiAnhBaoCao('abc')).toBe('blob:x')
    expect(get.mock.calls[0][0]).toBe('/hazard-reports/abc/photos/1')
    expect(get.mock.calls[0][1]?.responseType).toBe('blob')
    vi.unstubAllGlobals()
  })

  it('tải đúng ảnh theo vị trí', async () => {
    vi.stubGlobal('URL', { ...URL, createObjectURL: vi.fn().mockReturnValue('blob:y') })
    get.mockResolvedValueOnce({ data: new Blob(['x']) })
    await taiAnhBaoCao('abc', 4)
    expect(get.mock.calls[0][0]).toBe('/hazard-reports/abc/photos/4')
    vi.unstubAllGlobals()
  })
})
