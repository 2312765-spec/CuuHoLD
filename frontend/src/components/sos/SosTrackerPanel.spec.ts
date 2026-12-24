// TDD cho CLAUDE.md kế hoạch "#2 — payload/UI thiếu ETA đội cứu hộ" (SRS Phụ lục A +
// F-RT-01 3.4.1, áp dụng cho victim). SosTrackerPanel.vue đã có teamLat/teamLng qua props
// (lấy từ poll 20s — Mục 15.11 Fix #2), nhưng CHƯA tính/hiện khoảng cách + ETA. Test này
// mô tả hành vi MONG MUỐN sau khi sửa — phải ĐỎ cho tới khi component tự tính bằng
// khoangCachMet()/etaPhut() (frontend/src/utils/geo.ts, đã có sẵn, dùng chung công thức
// với RescuerView + backend GisService) và hiện ra template.

import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import SosTrackerPanel from './SosTrackerPanel.vue'
import { khoangCachMet, etaPhut, dinhDangKhoangCach } from '@/utils/geo'
import type { ActiveSos } from '@/composables/useSos'
import type { RouteResult } from '@/types'

function buildActiveSos(overrides: Partial<ActiveSos> = {}): ActiveSos {
  return {
    id: 'sos-1',
    type: 'flood',
    status: 'assigned',
    lat: 11.9465,
    lng: 108.4419,
    locationEstimated: false,
    createdAt: '2026-09-17T10:00:00Z',
    cancelDeadline: '2026-09-17T10:03:00Z',
    assignedTeamId: 'team-1',
    teamDangDiChuyen: true,
    ...overrides
  }
}

describe('SosTrackerPanel — khoảng cách/ETA đội cứu hộ', () => {
  it('có teamLat/teamLng → hiện khoảng cách + ETA tính đúng bằng khoangCachMet/etaPhut', () => {
    const activeSos = buildActiveSos({ teamLat: 11.95, teamLng: 108.45 })
    const metMongDoi = khoangCachMet(
      { lat: activeSos.teamLat!, lng: activeSos.teamLng! },
      { lat: activeSos.lat, lng: activeSos.lng }
    )
    const phutMongDoi = etaPhut(metMongDoi)

    const wrapper = mount(SosTrackerPanel, {
      props: { activeSos, dangHoatDong: true, dangHuy: false }
    })

    const text = wrapper.text()
    expect(text).toContain(`ETA ~${phutMongDoi} phút`)
    expect(text).toContain(`~${dinhDangKhoangCach(metMongDoi)}`)
  })

  it('khoảng cách < 1km → hiện đơn vị mét', () => {
    // ~111m theo hướng bắc (0.001 độ vĩ ≈ 111m)
    const activeSos = buildActiveSos({ teamLat: 11.9475, teamLng: 108.4419 })
    const wrapper = mount(SosTrackerPanel, {
      props: { activeSos, dangHoatDong: true, dangHuy: false }
    })
    expect(wrapper.text()).toContain('Cách bạn ~111 m')
  })

  it('khoảng cách >= 1km → hiện đơn vị km với 1 chữ số thập phân', () => {
    // ~2.0km về phía đông bắc
    const activeSos = buildActiveSos({ teamLat: 11.96, teamLng: 108.45 })
    const wrapper = mount(SosTrackerPanel, {
      props: { activeSos, dangHoatDong: true, dangHuy: false }
    })
    expect(wrapper.text()).toMatch(/Cách bạn ~\d+\.\d km/)
  })

  it('chưa có teamLat/teamLng (đội chưa gửi GPS lần nào) → không hiện khoảng cách/ETA, giữ nguyên dòng "Đã có đội cứu hộ được phân công"', () => {
    const activeSos = buildActiveSos({
      teamLat: null,
      teamLng: null,
      teamDangDiChuyen: false
    })
    const wrapper = mount(SosTrackerPanel, {
      props: { activeSos, dangHoatDong: true, dangHuy: false }
    })
    const text = wrapper.text()
    expect(text).not.toMatch(/ETA/)
    expect(text).toContain('Đã có đội cứu hộ được phân công')
  })

  it('chưa được phân công đội (assignedTeamId rỗng) → không hiện khoảng cách/ETA', () => {
    const activeSos = buildActiveSos({
      assignedTeamId: undefined,
      teamLat: null,
      teamLng: null
    })
    const wrapper = mount(SosTrackerPanel, {
      props: { activeSos, dangHoatDong: true, dangHuy: false }
    })
    expect(wrapper.text()).not.toMatch(/ETA/)
  })
})

// Có tuyến đường bộ thật (backend tính bằng ORS) thì hiện số theo đường bộ thay cho ước tính chim bay.
describe('SosTrackerPanel — đường bộ thật của đội đang tới', () => {
  const TUYEN: RouteResult = {
    distance_meters: 3100,
    duration_seconds: 228,
    geometry: [
      [11.95, 108.45],
      [11.9465, 108.4419]
    ],
    instructions: []
  }
  const mo = (tuyenDoi: RouteResult | null, dangHoatDong = true) =>
    mount(SosTrackerPanel, {
      props: {
        activeSos: buildActiveSos({ teamLat: 11.95, teamLng: 108.45, tuyenDoi }),
        dangHoatDong,
        dangHuy: false
      }
    })

  it('có tuyến → hiện khoảng cách + thời gian THEO ĐƯỜNG BỘ, không còn dòng ước tính chim bay', () => {
    const text = mo(TUYEN).text()

    expect(text).toContain('Theo đường bộ')
    expect(text).toContain(dinhDangKhoangCach(3100))
    expect(text).toContain('~4 phút') // 228 giây ≈ 3,8 phút → làm tròn 4
    expect(text).not.toContain('đường chim bay')
    expect(text).not.toMatch(/ETA/)
  })

  it('tuyến buộc phải đi xuyên vùng cảnh báo → báo rõ đội có thể đến chậm hơn', () => {
    const text = mo({
      ...TUYEN,
      crosses_hazard: true,
      hazards_crossed: [{ id: 'h1', type: 'landslide', radius_meters: 200 }]
    }).text()

    expect(text).toContain('Theo đường bộ')
    expect(text).toContain('xuyên qua vùng cảnh báo')
  })

  it('tuyến đã tránh được cảnh báo → không có dòng cảnh báo', () => {
    expect(mo(TUYEN).text()).not.toContain('xuyên qua vùng cảnh báo')
  })

  it('chưa có tuyến → giữ nguyên ước tính chim bay như trước', () => {
    const text = mo(null).text()

    expect(text).toContain('đường chim bay')
    expect(text).toMatch(/ETA/)
    expect(text).not.toContain('Theo đường bộ')
  })

  // Đội có thể đi xe máy / đi bộ (rescue_teams.vehicle, CLAUDE.md Mục 15.44): nhãn phải nói đúng đội đi bằng gì,
  // không để nạn nhân tưởng đội chạy ô tô.
  it('đội đi bộ → ghi "Đội đi bộ", không ghi "Theo đường bộ" (dễ nhầm với đi bộ)', () => {
    const text = mo({ ...TUYEN, profile: 'foot' }).text()

    expect(text).toContain('Đội đi bộ')
    expect(text).not.toContain('Theo đường bộ')
    expect(text).toContain(dinhDangKhoangCach(3100))
  })

  it('đội đi đường biển → ghi rõ và là ước tính', () => {
    const text = mo({ ...TUYEN, profile: 'boat', profile_approximate: true }).text()
    expect(text).not.toContain('Theo đường bộ')
    expect(text).toContain('Đội đi đường biển (ước tính)')
  })

  it('đội đi xe máy → ghi "Đội đi xe máy"; còn xấp xỉ thì ghi rõ (ước tính), có tuyến đúng xe máy thì không', () => {
    expect(
      mo({ ...TUYEN, profile: 'motorcycle', profile_approximate: true }).text()
    ).toContain('Đội đi xe máy (ước tính)')

    const dung = mo({ ...TUYEN, profile: 'motorcycle' }).text()
    expect(dung).toContain('Đội đi xe máy')
    expect(dung).not.toContain('ước tính')
  })

  it('tuyến ô tô (hoặc dữ liệu cũ không có profile) → giữ nguyên "Theo đường bộ"', () => {
    expect(mo({ ...TUYEN, profile: 'car' }).text()).toContain('Theo đường bộ')
    expect(mo(TUYEN).text()).toContain('Theo đường bộ')
  })

  it('SOS đã kết thúc → không hiện đường bộ dù còn tuyến cũ trong state', () => {
    expect(mo(TUYEN, false).text()).not.toContain('Theo đường bộ')
  })
})
