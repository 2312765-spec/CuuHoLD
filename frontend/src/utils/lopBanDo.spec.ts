// 3 tab trên /map (?layer=...): "Địa điểm" (tìm địa điểm), "Cảnh báo đường" (danh sách cảnh báo
// đã duyệt + báo cáo của tôi), "Đội cứu hộ" — CHỈ rescuer/commander (GET /api/rescue-teams chặn
// role khác, trước đây khách/nạn nhân thấy tab "Điểm cứu trợ" luôn rỗng).
import { describe, it, expect } from 'vitest'
import { cacTabBanDo, lopHopLe } from './lopBanDo'

describe('cacTabBanDo', () => {
  it('khách và nạn nhân: 2 tab, không có Đội cứu hộ', () => {
    for (const role of [null, 'victim'] as const) {
      expect(cacTabBanDo(role)).toEqual([
        { key: 'ranh-gioi', label: 'Địa điểm' },
        { key: 'bao-cao', label: 'Cảnh báo đường' }
      ])
    }
  })

  it('rescuer/commander: thêm tab Đội cứu hộ', () => {
    for (const role of ['rescuer', 'commander'] as const) {
      expect(cacTabBanDo(role).map((t) => t.label)).toEqual(['Địa điểm', 'Cảnh báo đường', 'Đội cứu hộ'])
    }
  })
})

describe('lopHopLe', () => {
  it('giá trị lạ / thiếu → Địa điểm; tab Đội cứu hộ với khách/nạn nhân → Địa điểm', () => {
    expect(lopHopLe(undefined, null)).toBe('ranh-gioi')
    expect(lopHopLe('abc', 'victim')).toBe('ranh-gioi')
    expect(lopHopLe('diem-cuutro', 'victim')).toBe('ranh-gioi')
    expect(lopHopLe('diem-cuutro', 'rescuer')).toBe('diem-cuutro')
    expect(lopHopLe('bao-cao', null)).toBe('bao-cao')
  })
})
