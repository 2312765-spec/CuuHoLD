// Tab "Cảnh báo đường" trên /map: danh sách cảnh báo sạt lở/chặn đường ĐÃ DUYỆT (gần tâm bản đồ
// nhất trước) + "Báo cáo của tôi". Khách: mời đăng nhập (GET /api/hazards cần JWT).
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises, RouterLinkStub } from '@vue/test-utils'
import type { Hazard, HazardReport } from '@/types'

const layBaoCaoCuaToi = vi.fn()
vi.mock('@/services/hazardReportsService', () => ({
  layBaoCaoCuaToi: (...a: unknown[]) => layBaoCaoCuaToi(...a)
}))

import CanhBaoDuongPanel from './CanhBaoDuongPanel.vue'

function hz(id: string, lat: number, lng: number, extra: Partial<Hazard> = {}): Hazard {
  return {
    id,
    type: 'landslide',
    description: null,
    lat,
    lng,
    radius_meters: 200,
    severity: 'blocked',
    ward_code: '24781',
    is_active: true,
    created_at: '2026-12-10T03:00:00Z',
    resolved_at: null,
    ...extra
  }
}

function baoCao(extra: Partial<HazardReport> = {}): HazardReport {
  return {
    id: 'r1',
    type: 'fallen_tree',
    description: 'Cây đổ chắn đường',
    lat: 11.9,
    lng: 108.4,
    accuracy_m: 10,
    location_estimated: false,
    has_image: true,
    status: 'rejected',
    ward_code: null,
    created_at: '2026-12-11T03:00:00Z',
    reviewed_at: null,
    review_note: 'Đã thông đường',
    hazard_id: null,
    duplicate_of: null,
    ...extra
  } as HazardReport
}

function gan(
  props: Partial<{
    hazards: Hazard[]
    dangNhap: boolean
    goc: { lat: number; lng: number } | null
    gocLaViTriCuaToi: boolean
  }>
) {
  return mount(CanhBaoDuongPanel, {
    props: { hazards: [], dangNhap: true, goc: { lat: 11.94, lng: 108.44 }, ...props },
    global: { stubs: { RouterLink: RouterLinkStub } },
    attachTo: document.body
  })
}

beforeEach(() => {
  layBaoCaoCuaToi.mockReset()
  layBaoCaoCuaToi.mockResolvedValue([])
  document.body.innerHTML = ''
})

describe('CanhBaoDuongPanel', () => {
  it('khách: mời đăng nhập, không gọi API báo cáo', async () => {
    const w = gan({ dangNhap: false })
    await flushPromises()
    expect(w.text()).toContain('Đăng nhập để xem')
    await w.find('button.cbd__dang-nhap').trigger('click')
    expect(w.emitted('dang-nhap')).toHaveLength(1)
    expect(layBaoCaoCuaToi).not.toHaveBeenCalled()
  })

  it('xếp cảnh báo gần tâm bản đồ nhất trước, ghi loại + mức + khoảng cách; bấm → phát chon', async () => {
    const xa = hz('xa', 11.5, 107.8)
    const gan1 = hz('gan', 11.941, 108.441, { type: 'flood', severity: 'caution', description: 'Ngập 0,5 m' })
    const w = gan({ hazards: [xa, gan1] })
    await flushPromises()
    const muc = w.findAll('button.cbd__muc')
    expect(muc).toHaveLength(2)
    expect(muc[0].text()).toContain('Ngập lụt')
    expect(muc[0].text()).toContain('Vàng')
    expect(muc[0].text()).toContain('Ngập 0,5 m')
    expect(muc[0].text()).toMatch(/\d+ m/)
    expect(muc[1].text()).toContain('Sạt lở')
    expect(muc[1].text()).toContain('km')
    await muc[1].trigger('click')
    expect(w.emitted('chon')?.[0]).toEqual([xa])
  })

  it('đo từ vị trí của bạn → ghi "Cách bạn", không còn chú thích tâm bản đồ', async () => {
    const w = gan({ hazards: [hz('a', 11.95, 108.45)], gocLaViTriCuaToi: true })
    await flushPromises()
    expect(w.find('button.cbd__muc').text()).toContain('Cách bạn')
    expect(w.text()).not.toContain('tâm bản đồ')
  })

  it('chưa có vị trí → ghi "Cách tâm bản đồ" và gợi ý bật vị trí', async () => {
    const w = gan({ hazards: [hz('a', 11.95, 108.45)], gocLaViTriCuaToi: false })
    await flushPromises()
    expect(w.find('button.cbd__muc').text()).toContain('Cách tâm bản đồ')
    expect(w.text()).toContain('Vị trí của tôi')
  })

  it('không có cảnh báo → câu báo rõ ràng', async () => {
    const w = gan({ hazards: [] })
    await flushPromises()
    expect(w.text()).toContain('Hiện không có cảnh báo')
  })

  it('báo cáo của tôi: trạng thái + ghi chú của người duyệt', async () => {
    layBaoCaoCuaToi.mockResolvedValueOnce([baoCao()])
    const w = gan({})
    await flushPromises()
    expect(layBaoCaoCuaToi).toHaveBeenCalledTimes(1)
    const bc = w.find('.cbd__bao-cao')
    expect(bc.text()).toContain('Cây đổ')
    expect(bc.text()).toContain('Không được duyệt')
    expect(bc.text()).toContain('Đã thông đường')
  })

  it('thu gọn / mở lại', async () => {
    const w = gan({ hazards: [hz('a', 11.94, 108.44)] })
    await flushPromises()
    await w.find('button.cbd__thu-gon').trigger('click')
    expect(w.find('.cbd__than').isVisible()).toBe(false)
    await w.find('button.cbd__thu-gon').trigger('click')
    expect(w.find('.cbd__than').isVisible()).toBe(true)
  })
})
