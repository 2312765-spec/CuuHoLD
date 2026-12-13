// Mức độ trong modal SOS của Bảng điều phối (CLAUDE.md Mục 15.37): đọc lại câu trả lời, chỉnh cấp.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'

vi.mock('@/services/sosService', () => ({ chinhMucDoSos: vi.fn() }))

import { chinhMucDoSos } from '@/services/sosService'
import MucDoSosPanel from './MucDoSosPanel.vue'
import type { SosListItem, SosRequest } from '@/types'

const SOS: SosListItem = {
  id: 'sos-1', type: 'fire', status: 'pending', ward_code: '24778',
  created_at: '2026-11-08T14:00:00.000Z', lat: 11.9, lng: 108.4, location_estimated: false,
  victim_name: 'A', victim_phone: '0900000001', severity: 4, severity_source: 'triage', people_count: 2
}
const BAY_GIO = Date.parse('2026-11-08T14:05:00.000Z')

function chiTiet(triage: SosRequest['triage_answers']): SosRequest {
  return { ...SOS, triage_answers: triage } as unknown as SosRequest
}

beforeEach(() => {
  setActivePinia(createPinia())
  vi.mocked(chinhMucDoSos).mockReset()
})

describe('MucDoSosPanel', () => {
  it('hiện cấp, nguồn và câu trả lời của nạn nhân bằng câu chữ', () => {
    const w = mount(MucDoSosPanel, {
      props: {
        sos: SOS,
        chiTiet: chiTiet({ fireLocation: 'forest', items: ['mac_ket'], peopleCount: 2, answeredAt: 'x' }),
        bayGio: BAY_GIO
      }
    })
    expect(w.text()).toContain('Cấp 4 · Nguy kịch')
    expect(w.text()).toContain('theo nạn nhân khai')
    expect(w.text()).toContain('Cháy ở: Rừng, nương rẫy')
    expect(w.text()).toContain('Có người mắc kẹt trong hoặc gần đám cháy')
    expect(w.text()).toContain('Số người cần cứu: 2')
  })

  it('chưa trả lời thì nói rõ', () => {
    const w = mount(MucDoSosPanel, { props: { sos: SOS, chiTiet: chiTiet(null), bayGio: BAY_GIO } })
    expect(w.text()).toContain('chưa trả lời')
  })

  it('ca cấp thấp chờ lâu: báo đang được xếp ưu tiên như cấp trên', () => {
    const w = mount(MucDoSosPanel, {
      props: { sos: { ...SOS, type: 'other', severity: 1 }, chiTiet: null, bayGio: Date.parse('2026-11-08T15:01:00.000Z') }
    })
    expect(w.text()).toContain('Chờ quá 60 phút')
    expect(w.text()).toContain('Cấp 2 · Trung bình')
  })

  it('chỉnh cấp: gọi API với lý do và phát da-chinh', async () => {
    const ketQua = { sosId: 'sos-1', severity: 2 as const, severitySource: 'commander' as const, peopleCount: 2 }
    vi.mocked(chinhMucDoSos).mockResolvedValue(ketQua)
    const w = mount(MucDoSosPanel, { props: { sos: SOS, chiTiet: null, bayGio: BAY_GIO } })

    expect(w.find('button[type="submit"]').attributes('disabled')).toBeDefined()
    await w.find('select').setValue('2')
    await w.find('input[type="text"]').setValue('  Đã gọi, lửa nhỏ  ')
    await w.find('form').trigger('submit')
    await flushPromises()

    expect(chinhMucDoSos).toHaveBeenCalledWith('sos-1', 2, 'Đã gọi, lửa nhỏ')
    expect(w.emitted('da-chinh')?.[0]).toEqual([ketQua])
  })

  it('SOS đã kết thúc thì không cho chỉnh', () => {
    const w = mount(MucDoSosPanel, { props: { sos: { ...SOS, status: 'resolved' }, chiTiet: null, bayGio: BAY_GIO } })
    expect(w.find('form').exists()).toBe(false)
  })
})
