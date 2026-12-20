// Composable theo dõi + huỷ yêu cầu SOS của victim sau khi gửi (CLAUDE.md Mục 5 — useSos.ts).
// Trước đây MapView gọi thẳng guiSos() rồi quên luôn kết quả — victim không có cách nào xem
// trạng thái hay huỷ SOS vừa gửi (CLAUDE.md Mục 10: "Victim có 3 phút hủy miễn phạt").
//
// activeSos vẫn chỉ là ref trong RAM (mất khi F5) — nhưng giờ có khoiPhucSosDangHoatDong()
// gọi GET /api/sos/mine/active để hỏi lại server lúc mount, nên không còn mất dấu SOS thật
// đang tồn tại trong DB nữa (xem CLAUDE.md Mục 15.4 — bug marker biến mất sau reload).

import { ref, computed, onUnmounted } from 'vue'
import {
  guiSos as apiGuiSos,
  huySos as apiHuySos,
  xemChiTietSos,
  xemSosDangHoatDongCuaToi,
  layTuyenDoiToiNanNhan,
  guiPhanLoaiSos
} from '@/services/sosService'
import { docLocal, ghiLocal } from '@/utils/khoLuuTru'
import type { CreateSosResult, CancelSosResult, SosStatus, SosType, RouteResult, TriageSosBody } from '@/types'
import type { SosUpdatedPayload } from '@/shared/socket-events.types'

const TERMINAL_STATUSES: readonly SosStatus[] = ['resolved', 'cancelled', 'false_alarm']
// Đã có đội trong tay (còn đang chạy) — SOS ở trạng thái này thì lấy NGAY vị trí đội, không đợi lượt poll.
const DA_CO_DOI_STATUSES: readonly SosStatus[] = ['assigned', 'in_progress', 'arrived']
// Đội đang TRÊN ĐƯỜNG tới nạn nhân → mới có tuyến để vẽ ('arrived' = đã tới nơi, hết đường để đi).
const CO_TUYEN_STATUSES: readonly SosStatus[] = ['assigned', 'in_progress']

// Nạn nhân bấm 'Bỏ qua' câu hỏi phân loại → nhớ theo id SOS để F5 không hỏi lại (CLAUDE.md Mục 15.37).
// Chỉ là mã SOS — không phải PII; mất đi thì chỉ bị hỏi lại 1 lần.
const KHOA_BO_QUA_PHAN_LOAI = 'sos-phan-loai-bo-qua:'

export interface ActiveSos {
  id: string
  type: SosType
  status: SosStatus
  lat: number
  lng: number
  // true nếu toạ độ chỉ là ước tính (GPS thất bại/bị từ chối quyền lúc gửi) — dùng hiện
  // cảnh báo cho victim ở SosTrackerPanel (fix P0 an toàn, xem CLAUDE.md Mục 15).
  locationEstimated: boolean
  createdAt: string
  cancelDeadline: string
  // Vị trí đội cứu hộ được giao — lấy từ GET /api/sos/:id (lúc khôi phục + mỗi lượt poll 20s).
  // undefined/null khi chưa giao đội hoặc đội chưa gửi GPS. Không cập nhật qua socket: GPS đội
  // chỉ mới mỗi 30s nên poll 20s sẵn có là đủ (Fix #2, CLAUDE.md Mục 15.11).
  teamLat?: number | null
  teamLng?: number | null
  // Đường đi + thời gian đến của đội tới nạn nhân (kiểu Grab) — backend tính bằng OpenRouteService, lấy qua
  // GET /api/sos/:id/team-route. null/undefined = chưa có tuyến (chưa giao đội, đội chưa gửi GPS, ORS lỗi...).
  tuyenDoi?: RouteResult | null
  // Có giá trị CHỈ khi SOS này đang nằm trong hàng đợi offline, chưa từng tới server
  // (id lúc này là id tạm trên máy, không tra cứu/huỷ qua API được — xem MapView.vue).
  localId?: string
  // Id đội cứu hộ được phân công (có khi status = assigned trở đi). Backend chỉ gửi id,
  // không gửi tên/ETA trong payload hiện tại — nên UI chỉ báo "đã có đội", không bịa ETA.
  assignedTeamId?: string
  // true khi đã nhận được ít nhất 1 cập nhật vị trí đội qua team:location-updated —
  // dùng để báo victim "đội đang di chuyển tới" thay vì chỉ "đã phân công".
  teamDangDiChuyen?: boolean
}

export function useSos() {
  const activeSos = ref<ActiveSos | null>(null)
  const dangGui = ref(false)
  const dangHuy = ref(false)
  // Câu hỏi phân loại mức độ: false = chưa trả lời và chưa bỏ qua → MapView hiện SosPhanLoaiPanel.
  const daXongPhanLoai = ref(true)
  const dangGuiPhanLoai = ref(false)

  // true khi đang có SOS chưa kết thúc — dùng để ẩn nút gửi SOS mới, tránh gửi chồng.
  const dangHoatDong = computed(
    () => activeSos.value !== null && !TERMINAL_STATUSES.includes(activeSos.value.status)
  )

  let pollId: ReturnType<typeof setInterval> | null = null
  // Đếm số lần socket đã cập nhật SOS. Lượt tải chi tiết bắt đầu trước một lần cập nhật socket thì
  // kết quả của nó đã cũ — bỏ đi, không ghi đè trạng thái socket vừa báo.
  let soLanSocket = 0

  function dungTheoDoi(): void {
    if (pollId !== null) {
      clearInterval(pollId)
      pollId = null
    }
  }

  // Hỏi lại server trạng thái + vị trí đội của SOS đang theo dõi rồi tải đường đội → nạn nhân. Dùng cho cả
  // lượt poll 20 giây lẫn các lúc cần cập nhật NGAY (vừa gửi mà đã được tự động giao đội, socket báo vừa giao
  // đội, F5 khôi phục). Từng chỉ chờ lượt poll nên SOS vừa gửi phải đợi tới 20 giây mới thấy đội — người dùng
  // thấy bản đồ "không hiện gì" (bản deploy 11/2026).
  async function lamMoiTheoDoi(id: string): Promise<void> {
    const lanSocketLucGoi = soLanSocket
    try {
      const detail = await xemChiTietSos(id)
      const sos = activeSos.value
      if (!sos || sos.id !== id || soLanSocket !== lanSocketLucGoi) return
      sos.status = detail.status
      // Từng bị bỏ quên ở đây — chỉ gán qua socket 'sos:updated', nên nếu victim bỏ lỡ
      // socket đó (F5 ngay sau lúc giao đội, mất kết nối...), "đã có đội" không bao giờ
      // hiện dù poll này vẫn nhận đủ dữ liệu từ server.
      if (detail.assigned_team_id) sos.assignedTeamId = detail.assigned_team_id
      sos.teamLat = detail.team_lat ?? null
      sos.teamLng = detail.team_lng ?? null
      if (TERMINAL_STATUSES.includes(detail.status)) {
        dungTheoDoi()
        sos.tuyenDoi = null
        return
      }
      await taiTuyenDoi(id)
    } catch {
      // Lỗi mạng tạm thời — vòng lặp sau tự thử lại, không cần xử lý ở đây.
    }
  }

  // Tải đường đội → nạn nhân. service tự nuốt lỗi (trả null), nên ở đây chỉ cần quyết định giữ hay xoá.
  async function taiTuyenDoi(id: string): Promise<void> {
    const sos = activeSos.value
    if (!sos || sos.id !== id) return
    if (
      !CO_TUYEN_STATUSES.includes(sos.status) ||
      !sos.assignedTeamId ||
      sos.teamLat == null ||
      sos.teamLng == null
    ) {
      sos.tuyenDoi = null // đội tới nơi / chưa có đội / đội chưa gửi GPS → không có đường để vẽ
      return
    }
    const tuyen = await layTuyenDoiToiNanNhan(id)
    // Lần tải thất bại (null — ORS chập chờn, mất mạng thoáng qua) thì GIỮ tuyến cũ: đường biến mất rồi hiện lại
    // mỗi chu kỳ trông như hỏng. Tuyến cũ chỉ bị xoá khi điều kiện ở trên không còn đúng.
    if (tuyen && activeSos.value?.id === id) activeSos.value.tuyenDoi = tuyen
  }

  // Dự phòng khi socket không tới (VD: tài khoản tự đăng ký không có ward_code nên
  // không ở trong room ward:* để nhận 'sos:updated') — hỏi lại trạng thái mỗi 20 giây.
  function batDauTheoDoi(id: string): void {
    dungTheoDoi()
    pollId = setInterval(() => {
      void lamMoiTheoDoi(id)
    }, 20000)
  }

  async function guiYeuCauSos(payload: {
    lat: number
    lng: number
    type: SosType
    description?: string
    imageUrl?: string
    locationEstimated?: boolean
  }): Promise<CreateSosResult> {
    dangGui.value = true
    try {
      const res = await apiGuiSos(payload)
      activeSos.value = {
        id: res.id,
        type: res.type,
        status: res.status,
        // Backend không trả lại lat/lng trong CreateSosResult — lấy từ đúng toạ độ vừa gửi
        // (server lưu y hệt, chỉ suy thêm ward_code từ đó qua trigger PostGIS).
        lat: payload.lat,
        lng: payload.lng,
        locationEstimated: res.location_estimated,
        createdAt: res.created_at,
        cancelDeadline: res.cancel_deadline
      }
      daXongPhanLoai.value = false
      batDauTheoDoi(res.id)
      // Backend tự động giao đội NGAY lúc tạo SOS (đồng bộ) → res.status đã là 'assigned': lấy luôn vị trí đội
      // + đường đi, không chờ lượt poll đầu tiên (20 giây).
      if (DA_CO_DOI_STATUSES.includes(res.status)) void lamMoiTheoDoi(res.id)
      return res
    } finally {
      dangGui.value = false
    }
  }

  // Gọi ngay khi guiSos() thất bại vì MẤT MẠNG (không phải lỗi nghiệp vụ) và MapView đã
  // lưu SOS vào hàng đợi IndexedDB — hiện ngay thẻ theo dõi + marker ở trạng thái "đang
  // chờ mạng" thay vì để màn hình trống như thể chưa gửi gì (dù thực ra đã lưu lại).
  //
  // taoLuc optional — CHỈ truyền khi khôi phục lại 1 item đã có sẵn trong IndexedDB từ
  // trước (VD: F5 ngay lúc vẫn mất mạng, xem MapView.vue onMounted). Không truyền = coi
  // như vừa lưu lúc này (đúng hành vi gốc). Nếu không phân biệt 2 trường hợp, mỗi lần
  // component remount sẽ tính lại cancelDeadline = now+3phút, vô tình kéo dài hạn huỷ miễn
  // phạt so với hạn thật tính từ lúc gửi ban đầu.
  function datSosChoGui(local: {
    localId: string
    lat: number
    lng: number
    type: SosType
    locationEstimated: boolean
    taoLuc?: string
  }): void {
    const createdAt = local.taoLuc ?? new Date().toISOString()
    activeSos.value = {
      id: local.localId,
      type: local.type,
      status: 'pending',
      lat: local.lat,
      lng: local.lng,
      locationEstimated: local.locationEstimated,
      createdAt,
      // Hạn huỷ miễn phạt tính tạm từ lúc lưu — sẽ được thay bằng giá trị thật của server
      // ngay khi hàng đợi gửi thành công (ghiNhanKetQuaThatTuHangDoi).
      cancelDeadline: new Date(new Date(createdAt).getTime() + 3 * 60000).toISOString(),
      localId: local.localId
    }
  }

  // Gọi khi offlineQueueStore gửi lại thành công một SOS đã lưu — thay thẻ "đang chờ mạng"
  // bằng dữ liệu THẬT từ server (id thật, cancel_deadline thật) và bắt đầu theo dõi bình
  // thường. Không cần activeSos đã tồn tại từ trước: nếu victim tải lại trang trong lúc
  // SOS còn nằm chờ, khi gửi thành công vẫn hiện lại đúng thẻ theo dõi.
  function ghiNhanKetQuaThatTuHangDoi(res: CreateSosResult, lat: number, lng: number): void {
    activeSos.value = {
      id: res.id,
      type: res.type,
      status: res.status,
      lat,
      lng,
      locationEstimated: res.location_estimated,
      createdAt: res.created_at,
      cancelDeadline: res.cancel_deadline
    }
    daXongPhanLoai.value = false
    batDauTheoDoi(res.id)
    if (DA_CO_DOI_STATUSES.includes(res.status)) void lamMoiTheoDoi(res.id)
  }

  // Gọi lúc MapView mount (chỉ khi victim đã đăng nhập) — hỏi lại server xem có SOS nào
  // chưa kết thúc không, để dựng lại đúng marker + thẻ theo dõi sau khi F5. Không gọi nếu
  // đã có activeSos rồi (VD: vừa gửi xong trong cùng phiên) để khỏi ghi đè state mới hơn.
  async function khoiPhucSosDangHoatDong(): Promise<void> {
    if (activeSos.value) return
    try {
      const detail = await xemSosDangHoatDongCuaToi()
      if (!detail) return
      activeSos.value = {
        id: detail.id,
        type: detail.type,
        status: detail.status,
        lat: detail.lat,
        lng: detail.lng,
        locationEstimated: detail.location_estimated,
        createdAt: detail.created_at,
        cancelDeadline: detail.cancel_deadline,
        teamLat: detail.team_lat ?? null,
        teamLng: detail.team_lng ?? null,
        assignedTeamId: detail.assigned_team_id ?? undefined
      }
      daXongPhanLoai.value = detail.triage_answers != null || docLocal(KHOA_BO_QUA_PHAN_LOAI + detail.id) === '1'
      batDauTheoDoi(detail.id)
      void taiTuyenDoi(detail.id) // F5 giữa lúc đội đang tới → vẽ lại đường ngay, không đợi lượt poll
    } catch {
      // "Không có SOS active" trả về data:null bình thường (đã return ở trên, không rơi vào
      // đây) — catch này chỉ bắt lỗi thật (mất mạng/401 token hết hạn), interceptor http.ts
      // đã tự hiện toast/logout nếu cần, im lặng bỏ qua là đủ.
    }
  }

  const canHoiPhanLoai = computed(
    () => !daXongPhanLoai.value && !!activeSos.value && !activeSos.value.localId && dangHoatDong.value
  )

  // Lỗi (mất mạng...) → giữ nguyên để nạn nhân thử lại hoặc bỏ qua; http.ts đã hiện toast. Không bao giờ
  // đụng tới SOS: câu trả lời chỉ giúp xếp ưu tiên, SOS đã tới trung tâm từ trước.
  async function guiPhanLoai(body: TriageSosBody): Promise<void> {
    const id = activeSos.value?.id
    if (!id || activeSos.value?.localId || dangGuiPhanLoai.value) return
    dangGuiPhanLoai.value = true
    try {
      await guiPhanLoaiSos(id, body)
      daXongPhanLoai.value = true
    } catch {
      // Xem comment trên hàm.
    } finally {
      dangGuiPhanLoai.value = false
    }
  }

  function boQuaPhanLoai(): void {
    const id = activeSos.value?.id
    if (id) ghiLocal(KHOA_BO_QUA_PHAN_LOAI + id, '1')
    daXongPhanLoai.value = true
  }

  async function huyYeuCauSos(
    reason: 'mistake' | 'resolved_myself' | 'other'
  ): Promise<CancelSosResult | null> {
    if (!activeSos.value) return null
    dangHuy.value = true
    try {
      const result = await apiHuySos(activeSos.value.id, reason)
      activeSos.value.status = result.status
      dungTheoDoi()
      return result
    } finally {
      dangHuy.value = false
    }
  }

  // Gọi từ handler 'sos:updated' của useSocket — chỉ áp dụng nếu đúng SOS đang theo dõi.
  // Trả về true nếu đã xử lý (để caller biết khỏi phải hiện toast chung nữa).
  function capNhatTuSocket(data: SosUpdatedPayload): boolean {
    if (!activeSos.value || activeSos.value.id !== data.sosId) return false
    const sos = activeSos.value
    soLanSocket++
    const vuaDuocGiaoDoi = !!data.assignedTeamId && !sos.assignedTeamId
    // Commander đổi đội (Mục 15.40): đường + vị trí đội cũ không còn đúng — bỏ ngay, chờ đội mới.
    const doiSangDoiKhac = !!data.assignedTeamId && !!sos.assignedTeamId && data.assignedTeamId !== sos.assignedTeamId
    const doiTrangThai = data.status !== sos.status
    sos.status = data.status
    // Lưu id đội được phân công (nếu có) để SosTrackerPanel báo "đã có đội".
    if (data.assignedTeamId) sos.assignedTeamId = data.assignedTeamId
    if (doiSangDoiKhac) {
      sos.tuyenDoi = null
      sos.teamDangDiChuyen = false
    }
    if (TERMINAL_STATUSES.includes(data.status)) {
      dungTheoDoi()
      sos.tuyenDoi = null
    } else if (vuaDuocGiaoDoi || doiSangDoiKhac || doiTrangThai) {
      // Socket tới máy nạn nhân tức thì (phòng sos:{id}, Mục 15.41) → lấy NGAY vị trí đội + đường đi
      // mới, không đợi lượt poll 20 giây kế tiếp.
      void lamMoiTheoDoi(data.sosId)
    }
    return true
  }

  // Gọi khi nhận team:location-updated — đánh dấu đội đang di chuyển tới victim.
  function danhDauDoiDiChuyen(teamId: string): boolean {
    if (!activeSos.value) return false
    if (activeSos.value.assignedTeamId && activeSos.value.assignedTeamId !== teamId) return false
    activeSos.value.teamDangDiChuyen = true
    return true
  }

  // Đóng thẻ theo dõi sau khi đã xem kết quả cuối (resolved/cancelled/false_alarm).
  function dongTheoDoi(): void {
    dungTheoDoi()
    activeSos.value = null
  }

  onUnmounted(() => dungTheoDoi())

  return {
    activeSos,
    dangGui,
    dangHuy,
    dangHoatDong,
    canHoiPhanLoai,
    dangGuiPhanLoai,
    guiPhanLoai,
    boQuaPhanLoai,
    guiYeuCauSos,
    datSosChoGui,
    ghiNhanKetQuaThatTuHangDoi,
    khoiPhucSosDangHoatDong,
    huyYeuCauSos,
    capNhatTuSocket,
    danhDauDoiDiChuyen,
    dongTheoDoi
  }
}