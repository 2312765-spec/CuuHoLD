// Sắp xếp SOS cho Bảng điều phối: ca nguy kịch chưa ai nhận lên đầu, ca đã kết thúc luôn ở cuối.
import { describe, it, expect } from 'vitest'
import { ref } from 'vue'
import { sapXepSos, mucDoSos, capHienThi, capSos } from './sosMucDo'
import { useSosDashboard } from '@/composables/useSosDashboard'
import { SOS_TYPE_LABEL, SOS_STATUS_LABEL } from './sosLabels'
import type { SosListItem } from '@/types'

function sos(id: string, type: SosListItem['type'], status: SosListItem['status'], phut: number, xa = '24778'): SosListItem {
  return {
    id, type, status, ward_code: xa,
    created_at: new Date(Date.UTC(2026, 10, 8, 14, phut)).toISOString(),
    lat: 11.9, lng: 108.4, location_estimated: false, victim_name: id, victim_phone: '0900000001'
  }
}

// Mốc 'bây giờ' cố định để test không phụ thuộc đồng hồ máy (cấp được nâng khi ca chờ lâu).
const NOW = Date.UTC(2026, 10, 8, 14, 51)

const DS = [
  sos('tai-nan-moi', 'accident', 'pending', 30),
  sos('duoi-nuoc-da-xong', 'drowning', 'resolved', 50),
  sos('lac-cu', 'lost', 'pending', 5),
  sos('chay-da-giao', 'fire', 'assigned', 20),
  sos('chay-cho', 'fire', 'pending', 10),
  sos('khac', 'other', 'pending', 40)
]

describe('sapXepSos', () => {
  it('khẩn cấp: theo mức độ, cùng mức thì ca chờ xử lý trước, đã kết thúc xuống cuối', () => {
    expect(sapXepSos(DS, 'khan-cap', NOW).map((s) => s.id)).toEqual([
      'chay-cho', 'chay-da-giao', 'tai-nan-moi', 'lac-cu', 'khac', 'duoi-nuoc-da-xong'
    ])
  })

  it('mới nhất / chờ lâu nhất — vẫn đẩy ca đã kết thúc xuống cuối', () => {
    expect(sapXepSos(DS, 'moi-nhat', NOW).map((s) => s.id)[0]).toBe('khac')
    expect(sapXepSos(DS, 'cho-lau-nhat', NOW).map((s) => s.id)[0]).toBe('lac-cu')
    expect(sapXepSos(DS, 'moi-nhat', NOW).at(-1)?.id).toBe('duoi-nuoc-da-xong')
  })

  it('không sắp xếp tại chỗ mảng gốc (socket còn sửa mảng đó)', () => {
    const goc = [...DS]
    sapXepSos(DS, 'khan-cap', NOW)
    expect(DS).toEqual(goc)
  })

  it('mọi loại SOS đều có mức độ', () => {
    for (const loai of Object.keys(SOS_TYPE_LABEL) as SosListItem['type'][]) {
      expect(['nguy-kich', 'nang', 'vua', 'nhe']).toContain(mucDoSos({ ...sos('x', loai, 'assigned', 0) }, NOW))
    }
  })
})

describe('cấp từ server và nâng cấp khi chờ lâu', () => {
  it('dùng severity của server; thiếu thì lấy cấp mặc định theo loại', () => {
    expect(capSos({ type: 'fire', severity: 1 })).toBe(1)
    expect(capSos({ type: 'fire' })).toBe(4)
    expect(capSos({ type: 'fire', severity: null })).toBe(4)
  })

  it('ca cháy đã tắt (cấp 1) xếp SAU ca lũ có người bị nước cuốn (cấp 4)', () => {
    const chayDaTat = { ...sos('chay', 'fire', 'pending', 50), severity: 1 as const }
    const luNguyKich = { ...sos('lu', 'flood', 'pending', 40), severity: 4 as const }
    expect(sapXepSos([chayDaTat, luNguyKich], 'khan-cap', NOW).map((s) => s.id)).toEqual(['lu', 'chay'])
  })

  it('cấp 1 chờ ≥ 60 phút, cấp 2 chờ ≥ 30 phút chưa có đội → hiển thị như cấp trên', () => {
    const t = (phut: number) => Date.UTC(2026, 10, 8, 14, 0) + phut * 60_000
    const cap1 = { ...sos('a', 'other', 'pending', 0) }
    expect(capHienThi(cap1, t(59))).toEqual({ cap: 1, daNangDoChoLau: false })
    expect(capHienThi(cap1, t(60))).toEqual({ cap: 2, daNangDoChoLau: true })
    const cap2 = { ...sos('b', 'lost', 'pending', 0) }
    expect(capHienThi(cap2, t(30))).toEqual({ cap: 3, daNangDoChoLau: true })
  })

  it('không nâng khi đã có đội, và không nâng cấp 3–4', () => {
    const t = Date.UTC(2026, 10, 8, 18, 0)
    expect(capHienThi(sos('a', 'other', 'assigned', 0), t).cap).toBe(1)
    expect(capHienThi(sos('b', 'flood', 'pending', 0), t).cap).toBe(3)
  })
})

describe('useSosDashboard — lọc theo xã', () => {
  it('chỉ giữ SOS của xã đã chọn, "Xoá lọc" bỏ cả lọc xã', () => {
    const list = ref([sos('a', 'flood', 'pending', 1, '24778'), sos('b', 'flood', 'pending', 2, '24781')])
    const d = useSosDashboard(list, SOS_TYPE_LABEL, SOS_STATUS_LABEL)
    d.locXa.value = '24781'
    expect(d.danhSachLoc.value.map((s) => s.id)).toEqual(['b'])
    expect(d.dangLoc.value).toBe(true)
    d.xoaLoc()
    expect(d.locXa.value).toBe('')
    expect(d.danhSachLoc.value).toHaveLength(2)
  })
})
