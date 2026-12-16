// Tìm địa điểm DỰ PHÒNG qua backend GET /api/geocode/search (OpenRouteService) — chỉ gọi khi bấm
// Enter mà file địa điểm trên máy không có kết quả. Lỗi → null (component báo "không tìm được
// lúc này"), không toast chung.
import { describe, it, expect, vi, beforeEach } from 'vitest'

const httpGet = vi.fn()
vi.mock('@/services/http', () => ({ http: { get: (...a: unknown[]) => httpGet(...a) } }))

import { timDiaDiemMayChu } from './diaDiemService'

beforeEach(() => httpGet.mockReset())

describe('timDiaDiemMayChu', () => {
  it('gọi /geocode/search kèm khongHienToastLoi, đổi kết quả sang dạng DiaDiem', async () => {
    httpGet.mockResolvedValueOnce({
      data: { success: true, data: [{ ten: 'Chợ Đà Lạt', lat: 11.9432, lng: 108.4368, maXa: '24781' }] }
    })
    expect(await timDiaDiemMayChu('  Chợ Đà Lạt ')).toEqual([
      { ten: 'Chợ Đà Lạt', lat: 11.9432, lng: 108.4368, maXa: '24781', loai: 'khac' }
    ])
    const [url, opts] = httpGet.mock.calls[0]
    expect(url).toBe('/geocode/search')
    expect(opts).toMatchObject({ params: { q: 'Chợ Đà Lạt' }, khongHienToastLoi: true })
  })

  it('lỗi mạng / máy chủ → null', async () => {
    httpGet.mockRejectedValueOnce(new Error('503'))
    expect(await timDiaDiemMayChu('Chợ Đà Lạt')).toBeNull()
  })
})
