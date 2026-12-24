// Modal khi commander bấm 1 SOS: chỉ SOS đang CHỜ mới "Phân công đội". SOS đã có đội / đã kết
// thúc trước đây vẫn mở modal phân công + gọi tìm đội gần nhất — backend chỉ trả đội đang RẢNH,
// đội được giao đang bận nên luôn ra "Không có đội nào sẵn sàng" dù thẻ ghi "Đã phân công".
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import type { NearestTeam, SosListItem, SosRequest } from '@/types'

vi.mock('@/services/sosService', () => ({
  layDanhSachSos: vi.fn(),
  phanCongDoi: vi.fn(),
  xemChiTietSos: vi.fn(),
  taiAnhSos: vi.fn()
}))
vi.mock('@/services/gisService', () => ({ timDoiGanNhat: vi.fn(), layHeatmapSos: vi.fn() }))
vi.mock('@/services/rescueTeamsService', () => ({ fetchRescueTeams: vi.fn(async () => []) }))
vi.mock('@/composables/useSocket', () => ({
  useSocket: () => ({ connect: vi.fn(), disconnect: vi.fn(), isConnected: { value: true } })
}))

import { layDanhSachSos, xemChiTietSos } from '@/services/sosService'
import { timDoiGanNhat } from '@/services/gisService'
import DashboardView from './DashboardView.vue'
import ViTriCuaToi from '@/components/map/ViTriCuaToi.vue'

function sos(id: string, status: SosListItem['status']): SosListItem {
  return {
    id, type: 'landslide', status, ward_code: '24778', created_at: '2026-09-29T08:01:00Z',
    lat: 11.9, lng: 108.4, location_estimated: false, victim_name: 'cứu tôi', victim_phone: '0912345679'
  }
}

async function gan(ds: SosListItem[]) {
  vi.mocked(layDanhSachSos).mockResolvedValue(ds)
  const w = mount(DashboardView, {
    global: { stubs: { RescueMap: true, RouterLink: { template: '<a><slot /></a>' } } }
  })
  await flushPromises()
  return w
}

beforeEach(() => {
  setActivePinia(createPinia())
  vi.clearAllMocks()
})

describe('DashboardView — modal khi bấm SOS', () => {
  it('SOS đang chờ → modal phân công, tìm đội gần nhất', async () => {
    vi.mocked(timDoiGanNhat).mockResolvedValue([])
    vi.mocked(xemChiTietSos).mockResolvedValue({ id: 'a' } as SosRequest)
    const w = await gan([sos('a', 'pending')])

    await w.find('.sos-item').trigger('click')
    await flushPromises()

    expect(w.find('.modal-card h3').text()).toBe('Phân công đội cứu hộ')
    expect(timDoiGanNhat).toHaveBeenCalled()
    expect(w.find('.modal-card').text()).toContain('đội đang làm nhiệm vụ không được tính')
  })

  it('modal phân công ghi PHƯƠNG TIỆN của từng đội cạnh khoảng cách + ETA (ETA do backend tính theo phương tiện)', async () => {
    const doi = (id: string, ten: string, vehicle: NearestTeam['vehicle'], eta: number): NearestTeam => ({
      id, name: ten, status: 'available', specialties: [], vehicle,
      lat: 11.9, lng: 108.4, distance_meters: 1600, eta_minutes: eta,
      leader_name: 'Trưởng đội', leader_phone: '0900000222'
    })
    vi.mocked(timDoiGanNhat).mockResolvedValue([
      doi('t1', 'Đội ô tô', 'car', 2),
      doi('t2', 'Đội xe máy', 'motorcycle', 3),
      doi('t3', 'Đội đi bộ', 'foot', 19)
    ])
    vi.mocked(xemChiTietSos).mockResolvedValue({ id: 'a' } as SosRequest)
    const w = await gan([sos('a', 'pending')])

    await w.find('.sos-item').trigger('click')
    await flushPromises()

    const dong = w.findAll('.team-item').map((li) => li.find('.team-meta').text())
    expect(dong).toHaveLength(3)
    expect(dong[0]).toContain('Ô tô')
    expect(dong[0]).toContain('~2 phút')
    expect(dong[1]).toContain('Xe máy')
    expect(dong[2]).toContain('Đi bộ')
    expect(dong[2]).toContain('~19 phút')
  })

  it('backend cũ chưa trả vehicle → không ghi phương tiện (không bịa), vẫn hiện khoảng cách + ETA', async () => {
    vi.mocked(timDoiGanNhat).mockResolvedValue([
      {
        id: 't1', name: 'Đội cũ', status: 'available', specialties: [],
        lat: 11.9, lng: 108.4, distance_meters: 1600, eta_minutes: 2,
        leader_name: 'Trưởng đội', leader_phone: '0900000222'
      }
    ])
    vi.mocked(xemChiTietSos).mockResolvedValue({ id: 'a' } as SosRequest)
    const w = await gan([sos('a', 'pending')])

    await w.find('.sos-item').trigger('click')
    await flushPromises()

    const meta = w.find('.team-item .team-meta').text()
    expect(meta).toContain('1.6 km')
    expect(meta).toContain('~2 phút')
    expect(meta).not.toMatch(/Ô tô|Xe máy|Đi bộ/)
  })

  it('SOS đã phân công → modal chi tiết, hiện đội phụ trách, KHÔNG tìm đội', async () => {
    vi.mocked(xemChiTietSos).mockResolvedValue({ id: 'b', team_name: 'Đội Xuân Hương 2' } as SosRequest)
    const w = await gan([sos('b', 'assigned')])

    await w.find('.sos-item').trigger('click')
    await flushPromises()

    const modal = w.find('.modal-card')
    expect(modal.find('h3').text()).toBe('Chi tiết yêu cầu SOS')
    expect(modal.text()).toContain('Đã phân công')
    expect(modal.text()).toContain('Đội Xuân Hương 2')
    expect(modal.text()).not.toContain('Không có đội nào')
    expect(timDoiGanNhat).not.toHaveBeenCalled()
  })

  it('SOS đã huỷ → modal chi tiết, không có đội, không tìm đội', async () => {
    vi.mocked(xemChiTietSos).mockResolvedValue({ id: 'c', team_name: null } as SosRequest)
    const w = await gan([sos('c', 'cancelled')])

    await w.find('.sos-item').trigger('click')
    await flushPromises()

    expect(w.find('.modal-card h3').text()).toBe('Chi tiết yêu cầu SOS')
    expect(w.find('.modal-card').text()).toContain('Đã huỷ')
    expect(timDoiGanNhat).not.toHaveBeenCalled()
  })
})

describe('DashboardView — nút Vị trí của tôi', () => {
  it('có gắn ViTriCuaToi (tự xin vị trí, commander không có watcher GPS sẵn)', async () => {
    const w = await gan([])
    const nut = w.findComponent(ViTriCuaToi)
    expect(nut.exists()).toBe(true)
    expect(nut.props('nguonNgoai')).toBeUndefined()
  })
})
