// F-SOS-06 (CLAUDE.md Mục 15.21) — khoá cấu hình request ảnh:
// http.ts đặt mặc định Content-Type: application/json; axios 1.x gặp FormData + header JSON
// sẽ tự đổi FormData thành JSON → file biến mất mà KHÔNG báo lỗi. Nên phải ghi rõ multipart.
import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('./http', () => ({ http: { post: vi.fn(), get: vi.fn(), patch: vi.fn() } }))

import { http } from './http'
import {
  dinhKemAnhSos,
  taiAnhSos,
  layLichSuSosCuaToi,
  layTuyenDoiToiNanNhan,
  doiDoiCuuHo
} from './sosService'

const post = vi.mocked(http.post)
const get = vi.mocked(http.get)

beforeEach(() => {
  post.mockReset()
  get.mockReset()
})

describe('sosService — ảnh hiện trường', () => {
  it('dinhKemAnhSos gửi multipart field "image" tới /sos/:id/image, timeout dài', async () => {
    post.mockResolvedValueOnce({ data: { data: { imageUrl: '/api/sos/abc/image' } } })
    const anh = new Blob([new Uint8Array([0xff, 0xd8, 0xff])], { type: 'image/jpeg' })

    const kq = await dinhKemAnhSos('abc', anh)

    expect(kq).toEqual({ imageUrl: '/api/sos/abc/image' })
    const [url, body, cauHinh] = post.mock.calls[0]
    expect(url).toBe('/sos/abc/image')
    expect(body).toBeInstanceOf(FormData)
    expect((body as FormData).get('image')).toBeInstanceOf(Blob)
    expect(cauHinh?.headers).toEqual({ 'Content-Type': 'multipart/form-data' })
    expect(cauHinh?.timeout).toBeGreaterThanOrEqual(30000)
  })

  it('taiAnhSos lấy ảnh dạng blob (để gửi được Bearer token, không dùng <img src>)', async () => {
    const blob = new Blob(['x'], { type: 'image/jpeg' })
    get.mockResolvedValueOnce({ data: blob })

    expect(await taiAnhSos('abc')).toBe(blob)
    expect(get.mock.calls[0][0]).toBe('/sos/abc/image')
    expect(get.mock.calls[0][1]?.responseType).toBe('blob')
  })
})

describe('sosService — lịch sử SOS (F-UI-02)', () => {
  it('gọi GET /sos/mine/history với page/limit và trả nguyên trang dữ liệu', async () => {
    const trang = { items: [], total: 0, page: 2, limit: 10 }
    get.mockResolvedValueOnce({ data: { data: trang } })

    expect(await layLichSuSosCuaToi(2, 10)).toEqual(trang)
    expect(get.mock.calls[0][0]).toBe('/sos/mine/history')
    expect(get.mock.calls[0][1]?.params).toEqual({ page: 2, limit: 10 })
  })
})

// Nạn nhân xem đường đội đang tới (kiểu Grab). Chỉ là thông tin PHỤ: chưa có tuyến / ORS lỗi / mất mạng đều
// phải ra null — màn theo dõi SOS vẫn còn trạng thái + chấm vị trí đội, không được toast lỗi cho việc này.
describe('sosService — đường đội cứu hộ đang tới (nạn nhân)', () => {
  const TUYEN = {
    distance_meters: 3100,
    duration_seconds: 228,
    geometry: [
      [11.9559, 108.4466],
      [11.9669, 108.4531]
    ],
    instructions: []
  }

  it('gọi GET /sos/:id/team-route, tắt toast lỗi, trả tuyến', async () => {
    get.mockResolvedValueOnce({ data: { data: TUYEN } })

    expect(await layTuyenDoiToiNanNhan('abc')).toEqual(TUYEN)
    expect(get.mock.calls[0][0]).toBe('/sos/abc/team-route')
    expect(get.mock.calls[0][1]).toMatchObject({ khongHienToastLoi: true })
  })

  it('server trả data:null (chưa có tuyến để vẽ) → null', async () => {
    get.mockResolvedValueOnce({ data: { data: null } })

    expect(await layTuyenDoiToiNanNhan('abc')).toBeNull()
  })

  it('lỗi mạng/ORS → nuốt lỗi và trả null, không ném', async () => {
    get.mockRejectedValueOnce(new Error('Network Error'))

    await expect(layTuyenDoiToiNanNhan('abc')).resolves.toBeNull()
  })
})

describe('sosService — đổi đội (Mục 15.40)', () => {
  it('PATCH /sos/:id/reassign với teamId + lý do (bỏ khoảng trắng); lý do trống thì không gửi', async () => {
    const patch = vi.mocked(http.patch)
    patch.mockResolvedValue({ data: { data: { sosId: 's1', teamId: 't2', previousTeamId: 't1', status: 'assigned' } } })

    const kq = await doiDoiCuuHo('s1', 't2', '  Đường sạt lở  ')
    expect(kq).toMatchObject({ teamId: 't2', previousTeamId: 't1' })
    expect(patch.mock.calls[0][0]).toBe('/sos/s1/reassign')
    expect(patch.mock.calls[0][1]).toEqual({ teamId: 't2', reason: 'Đường sạt lở' })

    await doiDoiCuuHo('s1', 't2', '   ')
    expect(patch.mock.calls[1][1]).toEqual({ teamId: 't2' })
  })
})
