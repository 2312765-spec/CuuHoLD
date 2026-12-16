// Pinia store — nguồn dữ liệu cho bản đồ. Phase 5.3: nguồn dữ liệu điểm cứu hộ giờ lấy từ
// API rescue-teams thật (RescueTeam), nhưng vẫn ÁNH XẠ về dạng UI cũ (DiemCuuTro) để lớp
// vẽ marker (useLeafletMap) chưa phải viết lại — sẽ refactor triệt để ở Phase 5.4.

import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import type { DiemCuuTro, BaoCaoSuCo, MapLayerKey, RescueTeam } from '@/types'
import { fetchRescueTeams } from '@/services/rescueTeamsService'

// Chuyển RescueTeam (shape backend) → DiemCuuTro (shape UI marker hiện tại).
// Bỏ qua đội chưa có toạ độ (lat/lng null — api-contract cho phép null).
function rescueTeamToDiem(t: RescueTeam): DiemCuuTro | null {
  if (t.lat == null || t.lng == null) return null
  const mau = t.status === 'available' ? '#1f3d2e' : t.status === 'busy' ? '#d99a35' : '#8a8780'
  return { ten: t.name, lat: t.lat, lng: t.lng, loai: `Đội cứu hộ · ${t.status}`, mau }
}

export const useMapDataStore = defineStore('mapData', () => {
  // Không còn dữ liệu minh hoạ: chỉ hiện đội cứu hộ thật từ API (rescuer/commander).
  // doiCuuHo = dữ liệu gốc (bảng "Đội cứu hộ" trên /map — Mục 15.41); marker suy ra từ đó.
  const doiCuuHo = ref<RescueTeam[]>([])
  const diemCuuTro = computed<DiemCuuTro[]>(() =>
    doiCuuHo.value.map(rescueTeamToDiem).filter((d): d is DiemCuuTro => d !== null)
  )
  const dangTaiDiemCuuTro = ref(false)

  // Socket team:location-updated → đổi toạ độ ngay, không chờ lượt tải lại.
  function capNhatViTriDoi(teamId: string, lat: number, lng: number): void {
    const i = doiCuuHo.value.findIndex((d) => d.id === teamId)
    if (i < 0) return
    const ds = [...doiCuuHo.value]
    ds[i] = { ...ds[i], lat, lng }
    doiCuuHo.value = ds
  }

  async function taiDiemCuuTroTuServer() {
    dangTaiDiemCuuTro.value = true
    try {
      doiCuuHo.value = await fetchRescueTeams()
    } catch {
      // Interceptor http.ts đã hiện toast — giữ nguyên dữ liệu cũ làm fallback.
    } finally {
      dangTaiDiemCuuTro.value = false
    }
  }

  // Báo cáo sự cố thật hiện qua cảnh báo đã duyệt (road_hazards), không còn mảng minh hoạ.
  const baoCaoSuCo = ref<BaoCaoSuCo[]>([])

  const soDiemTheoLop = computed(() => {
    return (layer: MapLayerKey): number => {
      if (layer === 'diem-cuutro') return diemCuuTro.value.length
      if (layer === 'bao-cao') return baoCaoSuCo.value.length
      return diemCuuTro.value.length + baoCaoSuCo.value.length
    }
  })

  function themBaoCao(baoCao: BaoCaoSuCo) {
    baoCaoSuCo.value.push(baoCao)
  }

  function xacNhanDaXuLy(baoCao: BaoCaoSuCo) {
    baoCaoSuCo.value = baoCaoSuCo.value.filter((b) => b !== baoCao)
  }

  return {
    diemCuuTro, doiCuuHo, baoCaoSuCo, soDiemTheoLop, capNhatViTriDoi,
    themBaoCao, xacNhanDaXuLy,
    dangTaiDiemCuuTro, taiDiemCuuTroTuServer
  }
})