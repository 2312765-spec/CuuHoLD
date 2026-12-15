import { describe, it, expect, beforeEach } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { useMapDataStore } from './mapData'

// Bản đồ không còn marker minh hoạ (điểm tiếp nhận, báo cáo giả) — chỉ dữ liệu thật từ API.
describe('mapData store', () => {
  beforeEach(() => setActivePinia(createPinia()))

  it('ban đầu không có điểm cứu trợ hay báo cáo minh hoạ nào', () => {
    const store = useMapDataStore()
    expect(store.diemCuuTro).toEqual([])
    expect(store.baoCaoSuCo).toEqual([])
    expect(store.soDiemTheoLop('ranh-gioi')).toBe(0)
  })
})
