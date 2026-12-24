// Bảng kiểm duyệt: hiện bộ ảnh nhiều góc của từng người báo, kết quả đối chiếu và cảnh báo ảnh AI.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises, type VueWrapper } from '@vue/test-utils'

vi.mock('@/services/hazardReportsService', () => ({
  layBaoCaoDeKiemDuyet: vi.fn(async () => []),
  taiAnhBaoCao: vi.fn(async (id: string, vt: number) => `blob:${id}-${vt}`),
  duyetBaoCao: vi.fn(),
  tuChoiBaoCao: vi.fn()
}))

import ReportModerationPanel from './ReportModerationPanel.vue'
import { taiAnhBaoCao } from '@/services/hazardReportsService'
import type { HazardReportAdmin, ReportFollower, ReportPhotoInfo } from '@/types'

const anh = (position: number, over: Partial<ReportPhotoInfo> = {}): ReportPhotoInfo => ({
  position,
  heading_deg: (position - 1) * 90,
  captured_at: '2026-12-13T08:00:00.000Z',
  accuracy_m: 8,
  ai_score: null,
  ai_signals: [],
  ...over
})

const baoCao = (over: Partial<HazardReportAdmin> = {}): HazardReportAdmin =>
  ({
    id: 'r1',
    type: 'landslide',
    description: 'Đá lăn',
    lat: 11.94,
    lng: 108.44,
    accuracy_m: 8,
    location_estimated: false,
    has_image: true,
    photo_count: 4,
    status: 'pending',
    ward_code: '24781',
    created_at: '2026-12-13T08:01:00.000Z',
    reviewed_at: null,
    review_note: null,
    hazard_id: null,
    duplicate_of: null,
    reporter_id: 'u1',
    reporter_name: 'Nguyễn Văn A',
    reporter_phone: '0900000001',
    reviewed_by_name: null,
    hazard_severity: null,
    hazard_is_active: null,
    duplicate_count: 0,
    reporter_count: 1,
    nearby_hazard: null,
    duplicates: [],
    verification: { level: 'ok', flags: [] },
    photos: [anh(1), anh(2), anh(3), anh(4)],
    ...over
  }) as HazardReportAdmin

let w: VueWrapper | null = null
const mo = (r: HazardReportAdmin): VueWrapper =>
  mount(ReportModerationPanel, {
    props: { pending: [r], loadingPending: false, selectedId: r.id, historyVersion: 0 }
  })

beforeEach(() => {
  vi.mocked(taiAnhBaoCao).mockClear()
  // jsdom không có URL.revokeObjectURL; panel gọi nó khi huỷ để giải phóng ảnh đã tải.
  URL.revokeObjectURL = vi.fn()
})
afterEach(() => {
  w?.unmount()
  w = null
})

describe('ReportModerationPanel — bộ ảnh nhiều góc', () => {
  it('tải và hiện ĐÚNG từng ảnh theo số thứ tự, kèm hướng chụp', async () => {
    w = mo(baoCao())
    await flushPromises()

    const goi = vi.mocked(taiAnhBaoCao).mock.calls.map(([id, vt]) => `${id}:${vt}`)
    expect(goi).toEqual(['r1:1', 'r1:2', 'r1:3', 'r1:4'])
    expect(w.findAll('.mod-photo img')).toHaveLength(4)
    const chuThich = w.findAll('.mod-photo figcaption').map((f) => f.text())
    expect(chuThich[0]).toContain('Bắc')
    expect(chuThich[1]).toContain('Đông')
    expect(chuThich[2]).toContain('Nam')
    expect(chuThich[3]).toContain('Tây')
  })

  it('bộ ảnh nhất quán → huy hiệu "Khớp", không liệt kê cờ', async () => {
    w = mo(baoCao())
    await flushPromises()
    expect(w.find('.mod-member .ver--ok').exists()).toBe(true)
    expect(w.find('.ver-flags').exists()).toBe(false)
  })

  it('có cờ bất thường → liệt kê bằng tiếng Việt, huy hiệu theo mức', async () => {
    w = mo(
      baoCao({
        verification: { level: 'risk', flags: ['reused_photo', 'desktop_device'] }
      })
    )
    await flushPromises()
    const cac = w.findAll('.ver-flags li').map((l) => l.text())
    expect(cac).toEqual([
      'Có ảnh đã xuất hiện trong báo cáo khác',
      'Gửi từ máy tính, không phải điện thoại'
    ])
    expect(w.find('.mod-member .ver--risk').exists()).toBe(true)
  })

  it('ảnh nghi do AI (điểm cao) → cảnh báo đỏ ở đầu mục và ở thành viên, viền đỏ quanh ảnh đó', async () => {
    w = mo(baoCao({ photos: [anh(1), anh(2, { ai_score: 0.93 }), anh(3), anh(4)] }))
    await flushPromises()

    expect(w.find('.mod-head .warn--ai').text()).toContain('nghi do AI')
    const canhBao = w.find('.mod-member .warn--ai').text()
    expect(canhBao).toContain('ảnh 2')
    expect(canhBao).toContain('93%')
    expect(w.findAll('.mod-photo--ai-cao')).toHaveLength(1)
  })

  it('metadata khai do AI tạo → cảnh báo kể rõ dấu hiệu', async () => {
    w = mo(
      baoCao({
        photos: [anh(1, { ai_signals: ['iptc_ai_source'] }), anh(2), anh(3), anh(4)]
      })
    )
    await flushPromises()
    expect(w.find('.mod-member .warn--ai').text()).toContain('do AI tạo')
  })

  it('chưa chấm AI → nói rõ "chưa kiểm tra", KHÔNG khẳng định ảnh thật', async () => {
    w = mo(baoCao())
    await flushPromises()
    const t = w.find('.mod-member').text()
    expect(t).toContain('Chưa kiểm tra AI')
    expect(t).toContain('KHÔNG có nghĩa ảnh là thật')
    expect(w.find('.warn--ai').exists()).toBe(false)
  })

  it('đã chấm điểm thấp → không còn dòng "chưa kiểm tra" và không cảnh báo', async () => {
    w = mo(baoCao({ photos: [1, 2, 3, 4].map((n) => anh(n, { ai_score: 0.05 })) }))
    await flushPromises()
    expect(w.find('.mod-member').text()).not.toContain('Chưa kiểm tra AI')
    expect(w.find('.warn--ai').exists()).toBe(false)
  })

  it('báo cáo gộp: mỗi người một nhóm ảnh riêng, tải ảnh của cả báo cáo gộp', async () => {
    const follower: ReportFollower = {
      id: 'f1',
      reporter_id: 'u2',
      reporter_name: 'Trần Thị B',
      reporter_phone: '0900000002',
      description: null,
      accuracy_m: 9,
      has_image: true,
      photo_count: 4,
      created_at: '2026-12-13T08:03:00.000Z',
      verification: { level: 'warn', flags: ['heading_missing'] },
      photos: [anh(1), anh(2), anh(3), anh(4)]
    }
    w = mo(baoCao({ reporter_count: 2, duplicate_count: 1, duplicates: [follower] }))
    await flushPromises()

    expect(w.findAll('.mod-member')).toHaveLength(2)
    expect(w.findAll('.mod-member')[1].text()).toContain('Trần Thị B')
    expect(w.findAll('.mod-photo img')).toHaveLength(8)
    expect(vi.mocked(taiAnhBaoCao).mock.calls.some(([id]) => id === 'f1')).toBe(true)
  })

  it('báo cáo cũ (1 ảnh, chưa đối chiếu) vẫn xem được', async () => {
    w = mo(
      baoCao({
        photo_count: 1,
        verification: { level: null, flags: [] },
        photos: [anh(1, { heading_deg: null, captured_at: null, accuracy_m: null })]
      })
    )
    await flushPromises()
    expect(w.findAll('.mod-photo img')).toHaveLength(1)
    expect(w.find('.mod-member .ver--none').exists()).toBe(true)
  })

  it('báo cáo không kèm ảnh → báo "Không kèm ảnh"', async () => {
    w = mo(baoCao({ photo_count: 0, has_image: false, photos: [] }))
    await flushPromises()
    expect(w.find('.mod-member').text()).toContain('Không kèm ảnh')
  })
})
