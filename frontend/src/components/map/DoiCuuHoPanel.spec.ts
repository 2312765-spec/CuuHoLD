// Tab "Đội cứu hộ" trên /map (Mục 15.41): bảng danh sách đội — trạng thái, cách bao xa, đang làm
// nhiệm vụ nào. Trước đây tab này chỉ có chấm trên bản đồ.
import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import type { RescueTeam } from '@/types'
import DoiCuuHoPanel from './DoiCuuHoPanel.vue'

function doi(id: string, lat: number | null, lng: number | null, extra: Partial<RescueTeam> = {}): RescueTeam {
  return {
    id, name: `Đội ${id}`, status: 'available', specialties: ['flood'], ward_code: '24781',
    lat, lng, leader_id: 'u1', leader_name: 'Anh A', leader_phone: '0900000002',
    ...extra
  }
}

const GOC = { lat: 11.94, lng: 108.44 }

describe('DoiCuuHoPanel', () => {
  it('xếp đội gần nhất trước, ghi khoảng cách; đội chưa có GPS xuống cuối', () => {
    const w = mount(DoiCuuHoPanel, {
      props: {
        teams: [doi('xa', 12.04, 108.44), doi('khong-gps', null, null), doi('gan', 11.95, 108.44)],
        goc: GOC,
        gocLaViTriCuaToi: true
      }
    })
    const ten = w.findAll('.dch__ten').map((e) => e.text())
    expect(ten[0]).toContain('Đội gan')
    expect(ten[1]).toContain('Đội xa')
    expect(ten[2]).toContain('Đội khong-gps')
    expect(w.text()).toContain('Cách bạn')
    expect(w.text()).toContain('Chưa có vị trí GPS')
  })

  it('đếm số đội sẵn sàng / đang bận', () => {
    const w = mount(DoiCuuHoPanel, {
      props: {
        teams: [doi('a', 11.9, 108.4), doi('b', 11.9, 108.4, { status: 'busy' }), doi('c', 11.9, 108.4)],
        goc: null
      }
    })
    expect(w.text()).toContain('2 sẵn sàng')
    expect(w.text()).toContain('1 đang bận')
  })

  it('đội đang làm nhiệm vụ → ghi loại sự cố và tiến độ', () => {
    const w = mount(DoiCuuHoPanel, {
      props: {
        teams: [
          doi('a', 11.9, 108.4, {
            status: 'busy',
            active_sos_id: 's1',
            active_sos_type: 'drowning',
            active_sos_status: 'in_progress'
          })
        ],
        goc: null
      }
    })
    expect(w.text()).toContain('Đuối nước')
    expect(w.text()).toContain('Đang thực hiện')
    expect(w.find('.dch__trang-thai').text()).toContain('Đang bận')
  })

  it('bấm đội có GPS → phát sự kiện chọn; đội chưa có GPS không bấm được', async () => {
    const coGps = doi('a', 11.9, 108.4)
    const w = mount(DoiCuuHoPanel, { props: { teams: [coGps, doi('b', null, null)], goc: null } })
    const nut = w.findAll('button.dch__muc')
    await nut[0].trigger('click')
    expect(w.emitted('chon')?.[0]).toEqual([coGps])
    expect(nut[1].attributes('disabled')).toBeDefined()
  })

  it('không có đội nào → câu báo rỗng', () => {
    const w = mount(DoiCuuHoPanel, { props: { teams: [], goc: null } })
    expect(w.text()).toContain('Chưa có đội cứu hộ nào')
  })
})
