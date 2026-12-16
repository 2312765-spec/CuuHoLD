import { describe, it, expect, beforeEach, vi } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { useMapDataStore } from './mapData'
import type { RescueTeam } from '@/types'

const fetchRescueTeams = vi.fn()
vi.mock('@/services/rescueTeamsService', () => ({
  fetchRescueTeams: (...a: unknown[]) => fetchRescueTeams(...a)
}))

function doi(extra: Partial<RescueTeam> = {}): RescueTeam {
  return {
    id: 't1', name: 'Đội A', status: 'available', specialties: [], ward_code: '24781',
    lat: 11.9, lng: 108.4, leader_id: 'u1', leader_name: 'Anh A', leader_phone: '0900000002',
    ...extra
  }
}

// Bản đồ không còn marker minh hoạ (điểm tiếp nhận, báo cáo giả) — chỉ dữ liệu thật từ API.
describe('mapData store', () => {
  beforeEach(() => setActivePinia(createPinia()))

  it('ban đầu không có điểm cứu trợ hay báo cáo minh hoạ nào', () => {
    const store = useMapDataStore()
    expect(store.diemCuuTro).toEqual([])
    expect(store.baoCaoSuCo).toEqual([])
    expect(store.soDiemTheoLop('ranh-gioi')).toBe(0)
  })

  // Mục 15.41: bảng "Đội cứu hộ" cần dữ liệu gốc của đội (trạng thái, nhiệm vụ), không chỉ marker.
  it('giữ danh sách đội gốc và marker suy ra từ đó (bỏ đội chưa có GPS)', async () => {
    fetchRescueTeams.mockResolvedValueOnce([doi(), doi({ id: 't2', lat: null, lng: null })])
    const store = useMapDataStore()
    await store.taiDiemCuuTroTuServer()
    expect(store.doiCuuHo.map((d) => d.id)).toEqual(['t1', 't2'])
    expect(store.diemCuuTro).toHaveLength(1)
  })

  it('socket báo vị trí mới → đổi toạ độ đội (bảng + marker) không cần tải lại', async () => {
    fetchRescueTeams.mockResolvedValueOnce([doi()])
    const store = useMapDataStore()
    await store.taiDiemCuuTroTuServer()
    store.capNhatViTriDoi('t1', 12, 108.5)
    expect(store.doiCuuHo[0]).toMatchObject({ lat: 12, lng: 108.5 })
    expect(store.diemCuuTro[0]).toMatchObject({ lat: 12, lng: 108.5 })
    store.capNhatViTriDoi('khong-co', 1, 1) // đội không có trong danh sách → bỏ qua, không lỗi
    expect(store.doiCuuHo).toHaveLength(1)
  })
})
