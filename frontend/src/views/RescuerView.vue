<script setup lang="ts">
// Danh sách nhiệm vụ (rescuer) — SOS đang được phân công cho đội mình phụ trách.
// Theo dõi GPS: khi có SOS active (assigned/in_progress/arrived), watchPosition() giữ
// toạ độ mới nhất, setInterval 30s gửi định kỳ lên PATCH /api/rescue-teams/:id/location
// (CLAUDE.md Mục 8: "Rescuer gửi GPS mỗi 30 giây").
// Bản đồ (SRS 6.1 "route di chuyển trên bản đồ"): tuyến đường bộ THẬT từ vị trí GPS của mình
// tới nạn nhân của nhiệm vụ đang chọn, gọi OpenRouteService (CLAUDE.md Mục 15.13) — không
// gọi Google Maps API. Đường chim bay (utils/geo.ts) vẫn giữ làm fallback hiện ngay lập tức +
// khi thiếu ORS_API_KEY/ORS lỗi mạng. Link Google Maps CHỈ là phương án dự phòng: ẩn khi đường
// bộ thật đã vẽ được trên bản đồ của app, chỉ hiện khi app không có đường bộ (xem
// hienLinkDuPhong, CLAUDE.md Mục 15.18).
// Phương tiện (CLAUDE.md Mục 15.43): rescuer chọn ô tô / xe máy / đi bộ — tuyến được tính lại theo lựa chọn,
// lựa chọn được nhớ trên máy. Xe máy chỉ là XẤP XỈ (ORS không có profile xe máy), giao diện luôn nói rõ.

import { ref, computed, onMounted, onUnmounted, watch } from 'vue'
import { useAuthStore } from '@/stores/auth.store'
import { useToastStore } from '@/stores/toast'
import { useSocket } from '@/composables/useSocket'
import { CONFIG } from '@/config'
import { layDanhSachSos, xemChiTietSos, capNhatTienDo } from '@/services/sosService'
import SosTimeline from '@/components/sos/SosTimeline.vue'
import { fetchRescueTeams, capNhatViTriDoi, capNhatPhuongTienDoi } from '@/services/rescueTeamsService'
import { layTuyenDuongThat } from '@/services/routingService'
import { layCanhBaoDangHoatDong } from '@/services/hazardsService'
import { khoangCachMet, etaPhut, dinhDangKhoangCach, dinhDangPhut } from '@/utils/geo'
import { docLocal, ghiLocal } from '@/utils/khoLuuTru'
import {
  DANH_SACH_PHUONG_TIEN,
  KHOA_LUU_PHUONG_TIEN,
  PHUONG_TIEN_MAC_DINH,
  laPhuongTien,
  thongTinPhuongTien
} from '@/constants/phuongTien'
import { HAZARD_TYPE_LABEL } from '@/constants/hazardLabels'
import { MUC_DO_THEO_CAP, NHAN_MUC_DO, capSos } from '@/constants/sosMucDo'
import RescueMap from '@/components/map/RescueMap.vue'
import ViTriCuaToi from '@/components/map/ViTriCuaToi.vue'
import { diemTuViTriTrinhDuyet, type DiemGps } from '@/utils/locViTri'
import AnhHienTruong from '@/components/sos/AnhHienTruong.vue'
import type { SosRequest, SosType, SosStatus, RescueTeam, RouteResult, RouteProfile, Hazard } from '@/types'
import type { SosSeverityUpdatedPayload, SosUpdatedPayload } from '@/shared/socket-events.types'

const authStore = useAuthStore()
const toastStore = useToastStore()

const SOS_TYPE_LABEL: Record<SosType, string> = {
  flood: 'Lũ lụt',
  landslide: 'Sạt lở',
  accident: 'Tai nạn',
  medical: 'Y tế',
  fire: 'Hoả hoạn',
  lost: 'Lạc đường',
  drowning: 'Đuối nước',
  agricultural: 'Nông nghiệp',
  adventure: 'Mạo hiểm',
  other: 'Khác'
}

const SOS_STATUS_LABEL: Record<SosStatus, string> = {
  pending: 'Chờ xử lý',
  assigned: 'Đã phân công',
  in_progress: 'Đang thực hiện',
  arrived: 'Đã đến nơi',
  resolved: 'Hoàn tất',
  cancelled: 'Đã huỷ',
  false_alarm: 'Báo giả'
}

const ACTIVE_STATUSES: readonly SosStatus[] = ['assigned', 'in_progress', 'arrived']

interface NextAction {
  label: string
  next: 'in_progress' | 'arrived' | 'resolved'
  note?: string
}

const NEXT_ACTION: Partial<Record<SosStatus, NextAction>> = {
  assigned: { label: 'Bắt đầu di chuyển', next: 'in_progress', note: 'Đang di chuyển' },
  in_progress: { label: 'Đã đến nơi', next: 'arrived' },
  arrived: { label: 'Hoàn thành cứu hộ', next: 'resolved' }
}

function formatTime(iso: string): string {
  return new Date(iso).toLocaleString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    day: '2-digit',
    month: '2-digit'
  })
}

// Phương tiện đang chọn. Đọc giá trị đã lưu lần trước — kiểm tra lại vì localStorage có thể bị sửa tay/phiên
// bản cũ; giá trị lạ → ô tô (không bao giờ gửi giá trị lạ cho backend).
const phuongTien = ref<RouteProfile>(
  (() => {
    const daLuu = docLocal(KHOA_LUU_PHUONG_TIEN)
    return laPhuongTien(daLuu) ? daLuu : PHUONG_TIEN_MAC_DINH
  })()
)

// Link dẫn đường của Google Maps — CHỈ dùng làm dự phòng (xem hienLinkDuPhong). Bỏ trống
// origin để Google tự lấy vị trí hiện tại của máy (chính xác hơn toạ độ app đang giữ, vốn có
// thể đã cũ vài giây, và dùng được cả khi app không lấy được GPS). `travelmode` theo phương tiện
// đang chọn; ô tô để mặc định (Google mặc định là lái xe) nên link không đổi so với trước.
function chiDuongLink(lat: number, lng: number): string {
  const che = thongTinPhuongTien(phuongTien.value).googleTravelMode
  const goc = `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`
  return che ? `${goc}&travelmode=${che}` : goc
}

// Phương tiện ĐÃ LƯU trên server cho đội của mình (null = chưa biết / backend cũ chưa hỗ trợ).
const phuongTienTrenServer = ref<RouteProfile | null>(null)
// Số thứ tự lần lưu: chỉ lần MỚI NHẤT được quyết định kết quả (đổi nhanh A → B → C, lần lưu B về muộn/lỗi không
// được kéo bộ chọn lùi khỏi C).
let lanLuuPhuongTienMoiNhat = 0

async function luuPhuongTienDoi(moi: RouteProfile): Promise<void> {
  const teamId = myTeamId.value
  if (!teamId) return
  const lan = ++lanLuuPhuongTienMoiNhat
  try {
    await capNhatPhuongTienDoi(teamId, moi)
    if (lan === lanLuuPhuongTienMoiNhat) phuongTienTrenServer.value = moi
  } catch {
    // http interceptor đã hiện toast. Lưu không được thì trả bộ chọn về giá trị đang lưu trên server — giao diện
    // không được nói "đội đi bộ" trong khi hệ thống vẫn chọn đội/vẽ đường theo ô tô.
    if (lan === lanLuuPhuongTienMoiNhat && phuongTienTrenServer.value) {
      phuongTien.value = phuongTienTrenServer.value
    }
  }
}

// ---------- Xác định đội mình phụ trách ----------
const myTeamId = ref<string | null>(null)
const loadingTeam = ref(false)

async function taiDoiCuaMinh(): Promise<void> {
  loadingTeam.value = true
  try {
    const teams = await fetchRescueTeams()
    const myTeam = teams.find((t) => t.leader_id === authStore.user?.id)
    myTeamId.value = myTeam?.id ?? null
    // Phương tiện đã lưu trên server là nguồn đúng (chọn đội tự động + đường nạn nhân xem dựa vào nó) — thắng giá
    // trị nhớ trên máy. Gán ref "trên server" TRƯỚC khi đổi phuongTien để watcher thấy hai giá trị đã bằng nhau và
    // không lưu ngược lên server. Backend cũ không trả field này → bỏ qua, giữ hành vi chỉ-cục-bộ như trước.
    if (myTeam && laPhuongTien(myTeam.vehicle)) {
      phuongTienTrenServer.value = myTeam.vehicle
      phuongTien.value = myTeam.vehicle
    }
    if (!myTeamId.value) {
      toastStore.showToast('Tài khoản này chưa được gán làm trưởng đội cứu hộ nào.')
    }
  } finally {
    loadingTeam.value = false
  }
}

// ---------- Danh sách SOS đang được phân công cho đội mình ----------
const sosList = ref<SosRequest[]>([])
const loadingSos = ref(false)
const updatingId = ref<string | null>(null)

async function taiDanhSachNhiemVu(): Promise<void> {
  if (!myTeamId.value) {
    sosList.value = []
    return
  }
  loadingSos.value = true
  try {
    const summaries = await layDanhSachSos(ACTIVE_STATUSES.join(','))
    // Danh sách gồm cả SOS cùng xã của đội khác — chỉ tải chi tiết SOS của đội mình (backend cũ
    // không trả assigned_team_id thì vẫn tải hết như trước, lọc sau).
    const cuaDoiMinh = summaries.filter(
      (s) => s.assigned_team_id === undefined || s.assigned_team_id === myTeamId.value
    )
    const details = await Promise.all(cuaDoiMinh.map((s) => xemChiTietSos(s.id)))
    sosList.value = details.filter((d) => d.assigned_team_id === myTeamId.value)
  } finally {
    loadingSos.value = false
  }
}

function boSosKhoiDanhSach(sosId: string): void {
  sosList.value = sosList.value.filter((s) => s.id !== sosId)
}

async function capNhat(sos: SosRequest): Promise<void> {
  const action = NEXT_ACTION[sos.status]
  if (!action) return
  updatingId.value = sos.id
  try {
    const result = await capNhatTienDo(sos.id, action.next, action.note)
    if (result.status === 'resolved') {
      boSosKhoiDanhSach(sos.id)
    } else {
      sos.status = result.status
    }
  } catch {
    // Interceptor http.ts đã hiện toast lỗi (VD: sai transition, không phải leader đội được assign).
  } finally {
    updatingId.value = null
  }
}

// ---------- Socket.IO — cập nhật thời gian thực ----------
const { isConnected, connect } = useSocket({
  // Mức độ đổi (nạn nhân trả lời câu hỏi / điều phối chỉnh) — cập nhật nhãn trên thẻ nhiệm vụ (Mục 15.37).
  onSosSeverityUpdated: (data: SosSeverityUpdatedPayload) => {
    const sos = sosList.value.find((s) => s.id === data.sosId)
    if (!sos) return
    sos.severity = data.severity
    sos.severity_source = data.severitySource
    sos.people_count = data.peopleCount
  },
  onSosUpdated: async (data: SosUpdatedPayload) => {
    if (!myTeamId.value) return

    const existing = sosList.value.find((s) => s.id === data.sosId)
    // Điều phối đổi SOS sang đội khác (Mục 15.40) — đội cũ phải biết để dừng di chuyển.
    if (existing && data.assignedTeamId && data.assignedTeamId !== myTeamId.value) {
      boSosKhoiDanhSach(data.sosId)
      toastStore.showToast(
        `Nhiệm vụ ${SOS_TYPE_LABEL[existing.type]} (${existing.victim_name ?? 'nạn nhân'}) đã được điều phối chuyển cho đội khác. Đội có thể dừng di chuyển tới điểm này.`
      )
      return
    }
    if (existing) {
      if (!ACTIVE_STATUSES.includes(data.status)) {
        boSosKhoiDanhSach(data.sosId)
        // Nạn nhân huỷ giữa chừng — trước đây nhiệm vụ biến mất im lặng, đội có thể tưởng lỗi
        // app mà vẫn chạy tới. Nói rõ để đội dừng lại (backend cancel() emit từ 2026-09-29).
        if (data.status === 'cancelled') {
          toastStore.showToast(
            `Nạn nhân đã huỷ yêu cầu SOS (${SOS_TYPE_LABEL[existing.type]}). Đội có thể dừng di chuyển tới điểm này.`
          )
        }
      } else {
        existing.status = data.status
      }
      return
    }

    if (data.assignedTeamId === myTeamId.value && ACTIVE_STATUSES.includes(data.status)) {
      try {
        const detail = await xemChiTietSos(data.sosId)
        sosList.value = [detail, ...sosList.value]
        toastStore.showToast(`Nhiệm vụ mới: ${detail.victim_name ?? ''} — ${SOS_TYPE_LABEL[detail.type]}`)
      } catch {
        // Interceptor http.ts đã hiện toast lỗi mạng/server.
      }
    }
  }
})

// ---------- GPS: watchPosition giữ toạ độ mới nhất, gửi lên server mỗi 30 giây ----------
const hasActiveSos = computed(() => sosList.value.some((s) => ACTIVE_STATUSES.includes(s.status)))

let watchId: number | null = null
let sendIntervalId: ReturnType<typeof setInterval> | null = null
const lastPosition = ref<{ lat: number; lng: number } | null>(null)
// true khi không có vị trí GPS để vẽ đường (bị từ chối quyền/không lấy được/trình duyệt không hỗ
// trợ) — lúc đó app không có điểm xuất phát nên không dẫn đường được trong app.
const gpsLoi = ref(false)
// Cùng điểm đó kèm sai số + mốc thời gian, CHỈ cho nút "Vị trí của tôi" hiển thị (dùng lại
// watcher bên dưới thay vì mở watcher thứ hai). Gửi vị trí đội vẫn dùng lastPosition ở trên.
const diemGpsMoiNhat = ref<DiemGps | null>(null)

async function guiViTriLenServer(): Promise<void> {
  if (!myTeamId.value || !lastPosition.value) return
  try {
    await capNhatViTriDoi(myTeamId.value, lastPosition.value.lat, lastPosition.value.lng)
  } catch {
    // Interceptor http.ts đã hiện toast lỗi mạng/server.
  }
}

// ---------- Bản đồ: đường từ vị trí mình tới nạn nhân của nhiệm vụ đang chọn ----------
// Đội cứu hộ khác không vẽ — rescuer chỉ cần thấy chính mình và nạn nhân.
const KHONG_VE_DOI: RescueTeam[] = []
// Bản đồ thật bên trong RescueMap — để gắn nút "Vị trí của tôi" lên đúng bản đồ đó.
const banDoRef = ref<InstanceType<typeof RescueMap> | null>(null)
const banDo = computed(() => banDoRef.value?.mapInstance ?? null)

const selectedSosId = ref<string | null>(null)
// Chưa chọn (hoặc nhiệm vụ đang chọn vừa kết thúc) → mặc định nhiệm vụ đầu danh sách.
const selectedSos = computed(
  () => sosList.value.find((s) => s.id === selectedSosId.value) ?? sosList.value[0] ?? null
)
const route = computed(() =>
  lastPosition.value && selectedSos.value
    ? { from: lastPosition.value, to: { lat: selectedSos.value.lat, lng: selectedSos.value.lng } }
    : null
)

function chonNhiemVu(id: string): void {
  selectedSosId.value = id
}

// Tuyến đường bộ THẬT (OpenRouteService) cho nhiệm vụ đang chọn — null khi chưa có GPS, chưa
// chọn nhiệm vụ, hoặc ORS lỗi/thiếu key (layTuyenDuongThat tự nuốt lỗi, xem routingService.ts).
const routeThat = ref<RouteResult | null>(null)
// Phân biệt "đang chờ gọi ORS" (dangTaiRouteThat=true) với "đã gọi xong nhưng lùi về chim bay
// vì lỗi/thiếu key" (dangTaiRouteThat=false, routeThat=null) — trước đây 2 trạng thái này
// hiện y hệt nhau (chỉ có đường chấm chấm), khiến người dùng tưởng "lúc có lúc không" ngẫu
// nhiên trong lúc thực ra vẫn đang chờ request đầu tiên xong (~1-5s, xem hintBanDo()).
const dangTaiRouteThat = ref(false)
// true khi lần tải đường bộ thật gần nhất thất bại (ORS lỗi/thiếu key/mất mạng — layTuyenDuongThat
// trả null). Giữ nguyên trong lúc tải lại để link dự phòng không nháy tắt/bật mỗi 30 giây khi ORS
// vẫn đang hỏng; chỉ về false khi một lần tải thành công.
const tuyenThatLoi = ref(false)

// Link Google Maps chỉ hiện khi đường bộ trong app KHÔNG dùng được: khi tuyến thật đã vẽ lên bản đồ
// thì rescuer không cần (và không bị đẩy sang) app khác. Chưa có GPS lần đầu/đang tải lần đầu thì
// CHƯA hiện — tránh hiện rồi biến mất sau 1-2 giây khi đường bộ về tới.
// Đang đi xuồng mà không có đường thuỷ thì cũng không hiện: Google Maps chỉ dẫn đường bộ, việc cần làm là đổi phương tiện.
const hienLinkDuPhong = computed(
  () => !routeThat.value && (gpsLoi.value || (tuyenThatLoi.value && phuongTien.value !== 'boat'))
)

// Số thứ tự của lần tải mới nhất: phản hồi về MUỘN của lần tải cũ (VD vừa đổi ô tô → đi bộ, hoặc đổi nhiệm vụ)
// bị bỏ, không được đè lên tuyến của lựa chọn hiện tại.
let lanTaiTuyenMoiNhat = 0

async function taiTuyenDuongThat(): Promise<void> {
  if (!lastPosition.value || !selectedSos.value) {
    routeThat.value = null
    return
  }
  const lan = ++lanTaiTuyenMoiNhat
  dangTaiRouteThat.value = true
  try {
    const ketQua = await layTuyenDuongThat(
      lastPosition.value,
      { lat: selectedSos.value.lat, lng: selectedSos.value.lng },
      phuongTien.value
    )
    if (lan !== lanTaiTuyenMoiNhat) return
    routeThat.value = ketQua
    tuyenThatLoi.value = ketQua === null
  } finally {
    if (lan === lanTaiTuyenMoiNhat) dangTaiRouteThat.value = false
  }
}

// Đổi phương tiện → nhớ lựa chọn, xoá tuyến CŨ ngay (không để đường ô tô nằm lại trong lúc chờ đường đi bộ)
// rồi tải lại ngay, không đợi nhịp 30 giây.
watch(phuongTien, (moi) => {
  ghiLocal(KHOA_LUU_PHUONG_TIEN, moi)
  routeThat.value = null
  void taiTuyenDuongThat()
  // Khác giá trị đang lưu trên server → lưu lên (chỉ khi server đã báo phương tiện của đội, tức backend có hỗ trợ).
  if (phuongTienTrenServer.value !== null && moi !== phuongTienTrenServer.value) {
    void luuPhuongTienDoi(moi)
  }
})

// Đổi nhiệm vụ đang chọn → xoá route thật CŨ ngay (không đợi fetch xong mới xoá) để không hiện
// nhầm đường tới nạn nhân cũ trong lúc chờ, rồi tải lại ngay (không đợi tick 30s tiếp theo).
watch(selectedSos, () => {
  routeThat.value = null
  void taiTuyenDuongThat()
})

// Đọc to hướng dẫn rẽ bằng giọng nói (Web Speech API) khi rescuer tới gần điểm rẽ tiếp theo —
// thay cho khung chữ liệt kê hết các bước cùng lúc. Ngưỡng 60m: đủ gần để "sắp tới nơi rẽ"
// nhưng không quá chặt tới mức 1 lần đọc GPS hơi lệch (WiFi-based trên laptop, xem Mục 15.12)
// làm bỏ lỡ luôn bước đó.
const NGUONG_DOC_M = 60
// Đường thuỷ: tuyến vẽ theo tim sông/lưới mặt hồ, xuồng thường chạy lệch cả trăm mét — ngưỡng 60 m sẽ bỏ lỡ câu đọc.
const NGUONG_DOC_THUY_M = 150
const chiSoBuocTiep = ref(0)

// Route thật LUÔN được tính lại từ đúng vị trí HIỆN TẠI của rescuer mỗi lần refresh (xem
// taiTuyenDuongThat) — nên bước 0 của route mới luôn là "việc cần làm tiếp theo từ đây", không
// phải lặp lại bước đã đọc. Reset an toàn ở MỌI lần routeThat đổi, không chỉ lần chọn nhiệm vụ.
watch(routeThat, () => {
  chiSoBuocTiep.value = 0
})

// `utterance.lang` chỉ là GỢI Ý — Chrome vẫn tự chọn giọng mặc định (thường là tiếng Anh) nếu
// không chỉ đích danh `utterance.voice`. Danh sách giọng tải BẤT ĐỒNG BỘ (getVoices() có thể
// trả mảng rỗng ngay sau khi trang load), nên phải nghe sự kiện 'voiceschanged' thay vì gọi 1
// lần lúc mount.
//
// ⚠️ Giọng đọc phụ thuộc máy có cài sẵn giọng tiếng Việt hay không (Windows: Settings → Time &
// Language → Speech → Manage voices → Add voices) — không đồng nhất giữa các máy. Đã cân nhắc
// đổi sang giọng nói tổng hợp trong trình duyệt (WASM, không phụ thuộc máy) nhưng revert lại vì
// package cần tự host ~32MB file nhị phân + có bug lệch version trong chính package đó — chưa
// đáng đánh đổi so với việc chỉ cần cài thêm giọng ở máy nào thiếu.
let giongTiengViet: SpeechSynthesisVoice | null = null

function capNhatGiongTiengViet(): void {
  const voices = window.speechSynthesis.getVoices()
  if (voices.length === 0) return
  giongTiengViet = voices.find((v) => v.lang.toLowerCase().startsWith('vi')) ?? null
}

if ('speechSynthesis' in window) {
  capNhatGiongTiengViet()
  window.speechSynthesis.onvoiceschanged = capNhatGiongTiengViet
}

function docToHuongDan(text: string): void {
  if (!('speechSynthesis' in window)) return
  const utter = new SpeechSynthesisUtterance(text)
  utter.lang = 'vi-VN'
  // Máy không cài giọng tiếng Việt nào → đành chịu đọc bằng giọng mặc định của trình duyệt,
  // không có cách nào ép ra giọng tiếng Việt nếu hệ điều hành/trình duyệt không có sẵn.
  if (giongTiengViet) utter.voice = giongTiengViet
  window.speechSynthesis.speak(utter)
}

// Gọi mỗi lần GPS cập nhật thật (watchPosition) — kiểm tra đã tới gần bước rẽ TIẾP THEO (đúng
// thứ tự, không nhảy cóc) chưa; đọc to rồi tăng chỉ số, không đọc lại bước đã đọc.
function kiemTraDocHuongDanRe(): void {
  if (!lastPosition.value || !routeThat.value) return
  const buoc = routeThat.value.instructions[chiSoBuocTiep.value]
  if (!buoc) return
  const nguong = routeThat.value.profile === 'boat' ? NGUONG_DOC_THUY_M : NGUONG_DOC_M
  if (khoangCachMet(lastPosition.value, buoc) <= nguong) {
    docToHuongDan(buoc.text)
    chiSoBuocTiep.value += 1
  }
}

// GPS lần đầu có toạ độ (null → có giá trị) → tải route thật NGAY, không bắt người dùng chờ
// hết 30s đầu (setInterval không tự chạy lần đầu tiên tức thì — mỗi lần load trang/đăng nhập
// lại đều phải chờ đủ 30s mới thấy route thật, dễ hiểu lầm là "lúc có lúc không"). Chỉ bắt
// đúng lần chuyển từ null → có giá trị (điều kiện `!cu`) — các lần GPS cập nhật sau đó vẫn
// theo đúng nhịp 30s như cũ, không gọi thêm ở đây.
watch(lastPosition, (moi, cu) => {
  if (moi && !cu) void taiTuyenDuongThat()
})

function batDauTheoDoiGps(): void {
  if (watchId !== null) return
  if (!navigator.geolocation) {
    gpsLoi.value = true
    return
  }
  watchId = navigator.geolocation.watchPosition(
    (pos) => {
      gpsLoi.value = false
      lastPosition.value = { lat: pos.coords.latitude, lng: pos.coords.longitude }
      diemGpsMoiNhat.value = diemTuViTriTrinhDuyet(pos)
      kiemTraDocHuongDanRe()
    },
    () => {
      gpsLoi.value = true
      toastStore.showToast('Không lấy được vị trí GPS — kiểm tra quyền truy cập vị trí.')
    },
    { enableHighAccuracy: true }
  )
  // Cùng nhịp 30s với việc gửi GPS đội lên server — không tạo interval riêng cho route thật,
  // tránh dội request thừa vào free tier ORS mỗi lần GPS nhích vài mét.
  sendIntervalId = setInterval(() => {
    void guiViTriLenServer()
    void taiTuyenDuongThat()
  }, 30000)
}

function dungTheoDoiGps(): void {
  lanTaiTuyenMoiNhat++ // phản hồi đang bay (nếu có) không được gán lại tuyến sau khi đã dừng theo dõi
  if (watchId !== null) {
    navigator.geolocation.clearWatch(watchId)
    watchId = null
  }
  if (sendIntervalId !== null) {
    clearInterval(sendIntervalId)
    sendIntervalId = null
  }
  lastPosition.value = null
  diemGpsMoiNhat.value = null
  routeThat.value = null
  gpsLoi.value = false
  tuyenThatLoi.value = false
}

watch(
  hasActiveSos,
  (active) => {
    if (active) batDauTheoDoiGps()
    else dungTheoDoiGps()
  },
  { immediate: true }
)

function quangDuong(sos: SosRequest): string | null {
  // Route thật chỉ tải cho nhiệm vụ ĐANG CHỌN (taiTuyenDuongThat) — thẻ khác vẫn hiện ước
  // tính chim bay như trước.
  if (sos.id === selectedSos.value?.id && routeThat.value) {
    const km = (routeThat.value.distance_meters / 1000).toFixed(1)
    const phut = Math.max(1, Math.round(routeThat.value.duration_seconds / 60))
    const xuyen = routeThat.value.crosses_hazard === true ? ' · ⚠ xuyên vùng cảnh báo chặn đường' : ''
    // Nhãn theo phương tiện CỦA TUYẾN (backend cũ không trả profile = ô tô), không theo lựa chọn hiện tại.
    const nhan = thongTinPhuongTien(routeThat.value.profile ?? 'car').nhanTuyen
    const xapXi = routeThat.value.profile === 'motorcycle' && routeThat.value.profile_approximate ? ' (ước tính)' : ''
    return `≈ ${km} km ${nhan}${xapXi} · ~${dinhDangPhut(phut)}${xuyen}`
  }
  if (!lastPosition.value) return null
  const met = khoangCachMet(lastPosition.value, sos)
  const tocDo = thongTinPhuongTien(phuongTien.value).tocDoUocTinhKmh
  return `≈ ${(met / 1000).toFixed(1)} km đường chim bay · ~${dinhDangPhut(etaPhut(met, tocDo))} (ước tính ${tocDo} km/h)`
}

// Chỉ khi máy chủ báo tuyến xe máy là xấp xỉ (chưa có hoặc không gọi được Valhalla).
const GHI_CHU_XE_MAY =
  ' Xe máy: app tính theo đường ô tô và tránh cao tốc nên chỉ là ước tính — có thể còn lối nhỏ xe máy đi được mà app chưa biết, thời gian chỉ để tham khảo.'

function ghiChuDuongThuy(tuyen: RouteResult): string {
  const xuong = dinhDangKhoangCach(tuyen.access_start_meters ?? 0)
  const len = dinhDangKhoangCach(tuyen.access_end_meters ?? 0)
  return `Đường liền là đường biển (gồm cả sông, hồ) trên bản đồ; nét đứt là quãng ra tới mặt nước (~${xuong}) và từ chỗ cập bờ tới nạn nhân (~${len}). Chỉ là ước tính: app không biết mực nước, dòng chảy, ghềnh đá hay cầu thấp — người lái phải tự quan sát.`
}

function hintBanDo(): string {
  if (!lastPosition.value) {
    return gpsLoi.value
      ? 'Không lấy được vị trí GPS của bạn — hãy bật định vị cho trang này. Tạm thời có thể mở Google Maps (dự phòng) ở thẻ nhiệm vụ bên dưới.'
      : 'Đang chờ vị trí GPS của bạn để vẽ đường tới nạn nhân...'
  }
  if (routeThat.value?.crosses_hazard) {
    // Không có đường tránh cảnh báo chặn đường (bản deploy 12/2026: 1 cảnh báo sạt lở nằm ngay trên đường ra của
    // đội khiến ORS báo "không có đường") → vẫn dẫn đường, nhưng nói THẲNG là đang đi xuyên vùng cảnh báo.
    const loai = [
      ...new Set((routeThat.value.hazards_crossed ?? []).map((h) => HAZARD_TYPE_LABEL[h.type]))
    ]
    return `Đường cam đi xuyên vùng cảnh báo chặn đường${loai.length ? ' (' + loai.join(', ') + ')' : ''} vì không có đường tránh — hãy thận trọng và báo chỉ huy nếu không đi qua được. Hướng dẫn rẽ vẫn tự đọc to khi bạn tới gần.${routeThat.value.profile_approximate ? GHI_CHU_XE_MAY : ''}`
  }
  if (routeThat.value?.profile === 'boat') return ghiChuDuongThuy(routeThat.value)
  if (routeThat.value) {
    const loaiTuyen = routeThat.value.profile === 'foot' ? 'tuyến đi bộ thật' : 'tuyến đường bộ thật'
    return `Đường liền là ${loaiTuyen} — hướng dẫn rẽ sẽ tự đọc to khi bạn tới gần.${routeThat.value.profile_approximate ? GHI_CHU_XE_MAY : ''}`
  }
  if (phuongTien.value === 'boat') {
    return dangTaiRouteThat.value && !tuyenThatLoi.value
      ? 'Đang tìm đường biển...'
      : 'Không tìm được đường biển tới nạn nhân — có thể nơi này xa sông, hồ, biển, hoặc bị đập, thác chặn. Nét đứt là đường chim bay. Hãy chọn phương tiện khác.'
  }
  if (dangTaiRouteThat.value && !tuyenThatLoi.value) return 'Đang tải tuyến đường bộ thật...'
  return 'Chưa tải được đường bộ trong app — nét đứt là đường chim bay, không phải tuyến đường bộ. Tạm thời có thể mở Google Maps (dự phòng) ở thẻ nhiệm vụ bên dưới.'
}

// Tile nền OSM lỗi — marker SOS và đường tới nạn nhân vẫn đúng (vector), chỉ nền raster
// thiếu. RescueMap.vue tự dedupe trước khi emit, giống DashboardView.vue.
function onTileError(loi: boolean): void {
  if (loi) toastStore.showToast('Không tải được nền bản đồ — vị trí các marker vẫn chính xác')
}

// Cảnh báo/chặn đường (sạt lở, cây đổ...) do commander đánh dấu — CHỈ XEM, không sửa được ở
// đây (quản lý ở DashboardView). Cùng vùng thuật toán tìm đường (RoutingService) đang tự
// tránh, nên rescuer biết TẠI SAO route thật đôi khi đi vòng qua khu vực này.
const hazards = ref<Hazard[]>([])
async function taiCanhBao(): Promise<void> {
  try {
    hazards.value = await layCanhBaoDangHoatDong()
  } catch {
    // Interceptor http.ts đã hiện toast lỗi mạng/server — không có cảnh báo nào cũng không
    // chặn xem nhiệm vụ, giữ danh sách rỗng.
  }
}

onMounted(async () => {
  await taiDoiCuaMinh()
  await taiDanhSachNhiemVu()
  void taiCanhBao()
  connect(CONFIG.socketUrl)
})

onUnmounted(() => {
  dungTheoDoiGps()
})
</script>

<template>
  <div class="rescuer-page">
    <header class="rescuer-top">
      <h1>Nhiệm vụ cứu hộ</h1>
      <div class="rescuer-top-right">
        <span class="realtime-status" :class="{ connected: isConnected }">
          <span class="dot"></span>{{ isConnected ? 'Thời gian thực: đang bật' : 'Thời gian thực: mất kết nối' }}
        </span>
        <RouterLink to="/report" class="btn btn-ghost">Báo cáo sạt lở</RouterLink>
        <RouterLink to="/" class="nav-thoat">Trang chủ</RouterLink>
        <RouterLink to="/map" class="nav-thoat">Xem bản đồ</RouterLink>
        <RouterLink to="/ho-so" class="rescuer-user" title="Hồ sơ của tôi">{{ authStore.user?.name }}</RouterLink>
        <button class="btn btn-ghost" @click="authStore.logout()">Đăng xuất</button>
      </div>
    </header>

    <main class="rescuer-body">
      <div v-if="loadingTeam || loadingSos" class="panel-empty">Đang tải...</div>
      <div v-else-if="!myTeamId" class="panel-empty">
        Tài khoản này chưa được gán làm trưởng đội cứu hộ nào.
      </div>
      <template v-else>
        <!-- Phương tiện của ĐỘI (lưu trên server): phải đặt được cả khi chưa có nhiệm vụ, vì lúc nhận SOS đội đang rảnh. -->
        <div class="phuong-tien" role="radiogroup" aria-label="Phương tiện di chuyển">
          <label
            v-for="p in DANH_SACH_PHUONG_TIEN"
            :key="p.id"
            class="phuong-tien-nut"
            :class="{ chon: phuongTien === p.id }"
          >
            <input v-model="phuongTien" type="radio" name="phuong-tien" :value="p.id" />
            <span>{{ p.nhan }}</span>
          </label>
        </div>
        <p v-if="phuongTienTrenServer !== null" class="phuong-tien-ghichu">
          Hệ thống dùng phương tiện này để chọn đội đến nhanh nhất và báo thời gian đến cho nạn nhân.
        </p>
        <div v-if="sosList.length === 0" class="panel-empty">Chưa có nhiệm vụ nào được phân công.</div>

        <template v-else>
          <div class="rescuer-map">
            <RescueMap
              ref="banDoRef"
              :sos-list="sosList"
              :teams="KHONG_VE_DOI"
              :selected-sos-id="selectedSos?.id ?? null"
              :route="route"
              :route-that="routeThat"
              :hazards="hazards"
              @select-sos="chonNhiemVu"
              @tile-error="onTileError"
            />
            <ViTriCuaToi :map="banDo" :nguon-ngoai="diemGpsMoiNhat" />
          </div>
          <p class="map-hint">{{ hintBanDo() }}</p>

          <ul class="sos-list">
            <li
              v-for="sos in sosList"
              :key="sos.id"
              class="sos-card"
              :class="[`status-${sos.status}`, { active: sos.id === selectedSos?.id }]"
              @click="chonNhiemVu(sos.id)"
            >
              <div class="sos-card-top">
                <span class="sos-badge">{{ SOS_TYPE_LABEL[sos.type] }}</span>
                <span class="muc-tag" :class="`muc-tag--${MUC_DO_THEO_CAP[capSos(sos)]}`">
                  {{ NHAN_MUC_DO[MUC_DO_THEO_CAP[capSos(sos)]] }}<template v-if="sos.people_count"> · {{ sos.people_count }} người</template>
                </span>
                <span class="sos-status-badge">{{ SOS_STATUS_LABEL[sos.status] }}</span>
              </div>

              <div class="sos-victim">
                {{ sos.victim_name }} · {{ sos.victim_phone }}
                <span v-if="sos.victim_phone_verified === false" class="nhan-chua-xac-minh">SĐT chưa xác minh</span>
              </div>

              <p v-if="sos.location_estimated" class="sos-location-warn">
                ⚠️ Vị trí ước tính — nạn nhân không lấy được GPS chính xác, gọi điện xác nhận vị trí thật nếu có thể
              </p>
              <div class="sos-meta">
                {{ sos.lat.toFixed(5) }}, {{ sos.lng.toFixed(5) }}
                <template v-if="hienLinkDuPhong">
                  —
                  <a :href="chiDuongLink(sos.lat, sos.lng)" target="_blank" rel="noopener noreferrer">
                    Mở Google Maps (dự phòng)
                  </a>
                </template>
              </div>
              <div v-if="quangDuong(sos)" class="sos-meta">{{ quangDuong(sos) }}</div>
              <div class="sos-meta">Gửi lúc {{ formatTime(sos.created_at) }}</div>
              <p v-if="sos.description" class="sos-desc">{{ sos.description }}</p>
              <AnhHienTruong v-if="sos.image_url" :sos-id="sos.id" />

              <button
                v-if="NEXT_ACTION[sos.status]"
                class="btn btn-primary"
                :disabled="updatingId === sos.id"
                @click="capNhat(sos)"
              >
                {{ updatingId === sos.id ? 'Đang cập nhật...' : NEXT_ACTION[sos.status]!.label }}
              </button>

              <!-- Lịch sử xử lý — chỉ hiện cho nhiệm vụ đang chọn, tránh rối danh sách -->
              <div v-if="sos.id === selectedSos?.id && sos.timeline" class="sos-card-timeline">
                <SosTimeline :timeline="sos.timeline" />
              </div>
            </li>
          </ul>
        </template>
      </template>
    </main>

    <div class="toast" :class="{ show: toastStore.visible }">{{ toastStore.message }}</div>
  </div>
</template>

<style scoped>
.rescuer-page {
  display: flex;
  flex-direction: column;
  min-height: 100vh;
  background: var(--fog);
}
/* style.css có rule toàn cục `header { position: fixed }` viết cho header trang chủ — áp
   nhầm lên cả header này, khiến nó không chiếm chỗ và phần đầu nội dung (bản đồ, thẻ đầu
   tiên) bị che dưới header. sticky: vẫn dính trên cùng khi cuộn nhưng chiếm chỗ bình thường. */
.rescuer-top {
  position: sticky;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 14px 24px;
  border-bottom: 1px solid var(--line);
  background: rgba(245, 241, 230, 0.94);
}
.rescuer-top h1 {
  font-size: 18px;
}
/* wrap: thêm 2 liên kết có nhãn nên header dài hơn — màn hẹp xuống dòng thay vì tràn ngang. */
.rescuer-top {
  flex-wrap: wrap;
  gap: 8px 16px;
}
.rescuer-top-right {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
}
@media (max-width: 480px) {
  .rescuer-top {
    padding: 10px 12px;
  }
}
.rescuer-user {
  display: inline-flex;
  align-items: center;
  min-height: 44px;
  font-size: 14px;
  color: var(--pine-deep);
  font-weight: 500;
}
/* F-UI-01: tên là lối vào trang hồ sơ. */
.rescuer-user {
  text-decoration: none;
}
.rescuer-user:hover {
  text-decoration: underline;
}
.rescuer-user:focus-visible {
  outline: 3px solid var(--pine-deep);
  outline-offset: 2px;
}
/* Class name riêng (không phải .socket-status) để tránh kế thừa style pill nổi
   (position: fixed, background trắng, box-shadow...) từ map-style.css — file đó định
   nghĩa .socket-status cho huy hiệu NỔI trên bản đồ ở MapView.vue (victim), khác hoàn
   toàn mục đích ở đây (mục text tĩnh trong header, nằm cạnh tên tài khoản). */
.realtime-status {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  color: rgba(42, 42, 36, 0.75);
}
.realtime-status .dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: #9ca3af;
}
.realtime-status.connected .dot {
  background: #16a34a;
}

.rescuer-body {
  flex: 1;
  padding: 20px 24px 40px;
  max-width: 720px;
  width: 100%;
  margin: 0 auto;
}
.panel-empty {
  padding: 40px 20px;
  text-align: center;
  color: rgba(42, 42, 36, 0.75);
  font-size: 14px;
}

/* position+z-index tạo stacking context riêng: các pane của Leaflet có z-index 400+, nếu
   không cô lập thì bản đồ vẽ ĐÈ lên header fixed (z-index 50) khi nằm/cuộn dưới header. */
.rescuer-map {
  position: relative;
  z-index: 0;
  /* 42vh/min 260px cũ quá thấp để vừa thấy đường chim bay vừa thấy vùng quanh nạn nhân. */
  height: clamp(360px, 60vh, 720px);
  border: 1px solid var(--line);
  border-radius: 10px;
  overflow: hidden;
}
/* Điện thoại dọc: 360px tối thiểu chiếm gần hết màn thấp → theo tỉ lệ màn hình, chừa chỗ
   cho thẻ nhiệm vụ đầu tiên lộ ra bên dưới. */
@media (max-width: 480px) {
  .rescuer-map {
    height: 55vh;
  }
}
/* Thanh chọn phương tiện: radio thật (bàn phím + đọc màn hình dùng được), nhìn như nút phân đoạn.
   Mục chạm ≥ 44px, chữ ≥ 13px. Nút radio gốc ẩn bằng cách "thu nhỏ" chứ không display:none để vẫn focus được. */
.phuong-tien-ghichu {
  margin: 0 0 12px;
  /* ≥ 13px: coChuToiThieu.spec.ts khoá cỡ chữ tối thiểu toàn app */
  font-size: 13px;
  color: rgba(42, 42, 36, 0.75);
}

.phuong-tien {
  display: flex;
  gap: 6px;
  margin-bottom: 10px;
}
.phuong-tien-nut {
  position: relative;
  /* Rộng theo chữ: "Đường biển" dài hơn hẳn 3 nút kia, chia đều thì nó xuống 2 dòng trên điện thoại. */
  flex: 1 1 auto;
  white-space: nowrap;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 44px;
  padding: 0 6px;
  border: 1px solid var(--line);
  border-radius: 10px;
  background: #fff;
  color: var(--pine-deep);
  font-size: 14px;
  font-weight: 500;
  cursor: pointer;
}
.phuong-tien-nut.chon {
  background: var(--pine-deep);
  border-color: var(--pine-deep);
  color: #fff;
}
.phuong-tien-nut input {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  margin: 0;
  opacity: 0;
  cursor: pointer;
}
.phuong-tien-nut:focus-within {
  outline: 3px solid var(--pine-deep);
  outline-offset: 2px;
}
.map-hint {
  margin: 8px 2px 14px;
  font-size: 13px;
  color: rgba(42, 42, 36, 0.75);
}

.sos-list {
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.sos-card {
  padding: 16px 18px;
  border: 1px solid var(--line);
  border-left: 4px solid transparent;
  border-radius: 10px;
  background: #fff;
  cursor: pointer;
}
.sos-card.active {
  box-shadow: 0 0 0 2px var(--pine-deep);
}
.sos-card.status-assigned {
  border-left-color: #f97316;
}
.sos-card.status-in_progress {
  border-left-color: #eab308;
}
.sos-card.status-arrived {
  border-left-color: #3b82f6;
}

.sos-card-top {
  display: flex;
  justify-content: space-between;
  margin-bottom: 8px;
}
/* Nhãn mức độ (style.css .muc-tag) nằm ngay sau loại sự cố. */
.sos-card-top .muc-tag {
  margin: 0 auto 0 8px;
}
.sos-badge {
  font-size: 13px;
  font-weight: 600;
  color: var(--pine-deep);
  text-transform: uppercase;
  letter-spacing: 0.04em;
}
.sos-status-badge {
  font-size: 13px;
  color: rgba(42, 42, 36, 0.75);
}
.sos-victim {
  font-size: 16px;
  font-weight: 500;
  margin-bottom: 6px;
}
.nhan-chua-xac-minh {
  display: inline-block;
  margin-left: 6px;
  padding: 1px 7px;
  border-radius: 6px;
  background: #fef3c7;
  border: 1px solid #d97706;
  color: #78350f;
  font-size: 13px;
  font-weight: 600;
}
.sos-location-warn {
  font-size: 13px;
  color: #b45309;
  background: #fef3c7;
  border-radius: 6px;
  padding: 6px 8px;
  margin-bottom: 8px;
}
.sos-meta {
  font-size: 13px;
  color: rgba(42, 42, 36, 0.75);
  margin-bottom: 2px;
}
.sos-meta a {
  color: var(--pine-deep);
}
.sos-desc {
  margin-top: 8px;
  font-size: 14px;
  color: rgba(42, 42, 36, 0.75);
}
.sos-card .btn {
  margin-top: 12px;
}
.sos-card-timeline {
  margin-top: 12px;
  padding-top: 12px;
  border-top: 1px solid rgba(42, 42, 36, 0.12);
}
</style>