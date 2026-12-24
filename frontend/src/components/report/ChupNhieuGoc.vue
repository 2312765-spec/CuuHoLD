<script setup lang="ts">
// Chụp ảnh hiện trường TRỰC TIẾP bằng camera điện thoại, từ ít nhất 4 GÓC khác nhau (tối đa 8), để
// quản trị viên nhìn được toàn cảnh thay vì một góc dễ chọn lọc. Cố ý KHÔNG có ô chọn file và KHÔNG
// dùng <input type="file" capture>: thuộc tính capture chỉ là gợi ý, nhiều trình duyệt vẫn cho chọn
// ảnh có sẵn trong thư viện — mà ảnh cũ/ảnh tải từ mạng chính là thứ làm báo cáo kém tin cậy.
//
// Mỗi ảnh được ghi kèm hướng la bàn (useLaBan), GPS (useGpsLienTuc) và giờ lúc bấm chụp. Ảnh chụp
// trùng góc với ảnh đã có (cùng hướng, cùng chỗ) bị chặn để người dùng không chụp 4 lần cùng một
// góc. Mọi số đo đều do trình duyệt tự khai nên server chỉ dùng làm cờ tham khảo cho người duyệt.
//
// Ảnh được thu nhỏ + nén JPEG ngay tại đây (utils/image.ts) rồi mới báo ra ngoài cho form.

import { ref, shallowRef, computed, nextTick, onMounted, onBeforeUnmount } from 'vue'
import { kiemTraHoTroCamera, phanLoaiLoiCamera, THONG_BAO_LOI_CAMERA } from '@/utils/camera'
import { chupKhungHinhThanhJpeg } from '@/utils/image'
import { goiYGocTiepTheo, tenHuong, trungGocDaChup } from '@/utils/huongLaBan'
import { SO_ANH_TOI_DA, SO_ANH_TOI_THIEU } from '@/constants/baoCao'
import { useLaBan } from '@/composables/useLaBan'
import { useGpsLienTuc } from '@/composables/useGpsLienTuc'
import type { AnhGocChup } from '@/types'

type TrangThai = 'nghi' | 'dang_mo' | 'truc_tiep'

interface AnhDaChup {
  id: number
  xemTruoc: string
  du: AnhGocChup
}

const emit = defineEmits<{ 'update:photos': [photos: AnhGocChup[]] }>()

const trangThai = ref<TrangThai>('nghi')
const thongBaoLoi = ref<string | null>(null)
const video = ref<HTMLVideoElement | null>(null)
// shallowRef (KHÔNG phải ref): ref() bọc MediaStream thành Proxy reactive, mà HTMLMediaElement.srcObject
// từ chối Proxy ("The provided value is not of type 'MediaStream'").
const stream = shallowRef<MediaStream | null>(null)
const sanSang = ref(false) // đã có khung hình đầu tiên — chụp trước đó sẽ ra ảnh đen 0×0
const dangChup = ref(false)
const anhDaChup = shallowRef<AnhDaChup[]>([])
let daGoBo = false
let idKeTiep = 1

const laBan = useLaBan()
const gps = useGpsLienTuc(typeof navigator === 'undefined' ? undefined : navigator.geolocation)

const soAnh = computed(() => anhDaChup.value.length)
const duToiDa = computed(() => soAnh.value >= SO_ANH_TOI_DA)

const goiY = computed(() =>
  goiYGocTiepTheo(
    anhDaChup.value.map((a) => a.du.headingDeg),
    laBan.huong.value
  )
)

// Đang đứng cùng chỗ, nhìn cùng hướng với một ảnh đã chụp → chặn nút chụp, nhắc xoay người.
const trungGoc = computed(() =>
  trungGocDaChup(
    { huong: laBan.huong.value, lat: gps.diem.value?.lat ?? null, lng: gps.diem.value?.lng ?? null },
    anhDaChup.value.map((a) => ({ huong: a.du.headingDeg, lat: a.du.lat, lng: a.du.lng }))
  )
)

const thongBaoLaBan = computed(() => {
  switch (laBan.trangThai.value) {
    case 'bi_tu_choi':
      return 'Chưa cho phép đọc la bàn. Vẫn chụp được nhưng báo cáo sẽ bị đánh dấu "thiếu hướng chụp".'
    case 'khong_ho_tro':
      return 'Máy không đọc được la bàn. Vẫn chụp được nhưng báo cáo sẽ bị đánh dấu "thiếu hướng chụp".'
    default:
      return null
  }
})

function phatAnh(): void {
  emit(
    'update:photos',
    anhDaChup.value.map((a) => a.du)
  )
}

function dungCamera(): void {
  stream.value?.getTracks().forEach((t) => t.stop())
  stream.value = null
  if (video.value) video.value.srcObject = null
  sanSang.value = false
}

function dungCamBien(): void {
  laBan.dung()
  gps.dung()
}

async function moCamera(): Promise<void> {
  thongBaoLoi.value = null
  const khongDung = kiemTraHoTroCamera(navigator, window.isSecureContext)
  if (khongDung) {
    thongBaoLoi.value = THONG_BAO_LOI_CAMERA[khongDung]
    return
  }
  // Phải gọi NGAY trong handler bấm, trước mọi await: iOS chỉ cấp quyền la bàn khi có thao tác người dùng.
  void laBan.batDau()
  gps.batDau()
  trangThai.value = 'dang_mo'
  sanSang.value = false
  try {
    const s = await navigator.mediaDevices.getUserMedia({
      // Camera sau (hướng ra hiện trường) nếu có; "ideal" nên máy chỉ có camera trước vẫn mở được.
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
      audio: false
    })
    // Người dùng rời trang trong lúc chờ cấp quyền → trả camera ngay, không để đèn camera sáng mãi.
    if (daGoBo) {
      s.getTracks().forEach((t) => t.stop())
      return
    }
    stream.value = s
    // Camera bị rút/thu hồi giữa chừng → quay về trạng thái nghỉ kèm lời nhắn, không treo hình đen.
    s.getVideoTracks()[0]?.addEventListener('ended', () => {
      if (stream.value !== s) return
      dongCamera()
      thongBaoLoi.value = 'Camera đã dừng. Hãy bấm "Mở lại camera".'
    })
    trangThai.value = 'truc_tiep'
    await nextTick()
    if (video.value) {
      video.value.srcObject = s
      // play() có thể bị huỷ nếu srcObject đổi/đóng ngay sau đó — không phải lỗi người dùng cần biết.
      await video.value.play().catch(() => undefined)
    }
  } catch (e) {
    dungCamera()
    dungCamBien()
    trangThai.value = 'nghi'
    thongBaoLoi.value = THONG_BAO_LOI_CAMERA[phanLoaiLoiCamera(e)]
  }
}

function dongCamera(): void {
  dungCamera()
  dungCamBien()
  trangThai.value = 'nghi'
}

async function chup(): Promise<void> {
  const v = video.value
  if (!v || !sanSang.value || v.videoWidth === 0 || dangChup.value || duToiDa.value || trungGoc.value) {
    return
  }
  dangChup.value = true
  try {
    // Lấy số đo NGAY lúc bấm (trước khi await nén ảnh) để hướng/GPS khớp đúng khoảnh khắc chụp.
    const huong = laBan.huong.value
    const diem = gps.diemConMoi()
    const luc = new Date().toISOString()
    const blob = await chupKhungHinhThanhJpeg(v, v.videoWidth, v.videoHeight)
    anhDaChup.value = [
      ...anhDaChup.value,
      {
        id: idKeTiep++,
        xemTruoc: URL.createObjectURL(blob),
        du: {
          blob,
          capturedAt: luc,
          headingDeg: huong,
          lat: diem?.lat ?? null,
          lng: diem?.lng ?? null,
          accuracyM: diem?.doChinhXacM ?? null
        }
      }
    ]
    phatAnh()
  } catch {
    thongBaoLoi.value = 'Không chụp được ảnh. Hãy thử lại.'
  } finally {
    dangChup.value = false
  }
}

function xoaAnh(id: number): void {
  const a = anhDaChup.value.find((x) => x.id === id)
  if (!a) return
  URL.revokeObjectURL(a.xemTruoc)
  anhDaChup.value = anhDaChup.value.filter((x) => x.id !== id)
  phatAnh()
}

function xoaTatCaXemTruoc(): void {
  anhDaChup.value.forEach((a) => URL.revokeObjectURL(a.xemTruoc))
}

// Form gọi sau khi gửi xong để quay về trạng thái ban đầu.
function reset(): void {
  dongCamera()
  xoaTatCaXemTruoc()
  anhDaChup.value = []
  thongBaoLoi.value = null
}
defineExpose({ reset })

// Đưa trang xuống nền (đổi tab, khoá màn hình) → tắt camera: tiết kiệm pin và không để camera chạy
// ngầm. Quay lại thì bấm mở lại; ảnh đã chụp được giữ nguyên.
function khiDoiTab(): void {
  if (document.hidden && (trangThai.value === 'truc_tiep' || trangThai.value === 'dang_mo')) {
    dongCamera()
  }
}

onMounted(() => document.addEventListener('visibilitychange', khiDoiTab))
onBeforeUnmount(() => {
  daGoBo = true
  document.removeEventListener('visibilitychange', khiDoiTab)
  dungCamera()
  dungCamBien()
  xoaTatCaXemTruoc()
})
</script>

<template>
  <div class="camera">
    <div v-if="trangThai === 'dang_mo' || trangThai === 'truc_tiep'" class="camera-live">
      <div class="camera-frame">
        <video ref="video" class="camera-video" autoplay playsinline muted @playing="sanSang = true"></video>
        <div class="camera-hud" aria-live="polite">
          <span v-if="laBan.huong.value !== null" class="hud-chip">
            Đang nhìn về hướng {{ tenHuong(laBan.huong.value) }} ({{ laBan.huong.value }}°)
          </span>
          <span v-else class="hud-chip hud-chip--muted">Không có hướng la bàn</span>
          <span class="hud-chip">{{ soAnh }}/{{ SO_ANH_TOI_THIEU }} ảnh</span>
        </div>
      </div>
      <p v-if="!sanSang" class="camera-wait">
        Đang mở camera... Nếu trình duyệt hỏi, hãy chọn "Cho phép".
      </p>
      <p class="camera-guide">{{ goiY }}</p>
      <p v-if="trungGoc" class="camera-warn" role="alert">
        Bạn đang nhìn cùng hướng và đứng cùng chỗ với một ảnh đã chụp. Hãy xoay người (hoặc đi sang chỗ
        khác) để chụp góc mới.
      </p>
      <p v-if="thongBaoLaBan" class="camera-note">{{ thongBaoLaBan }}</p>
      <div class="camera-actions">
        <button
          type="button"
          class="btn btn-primary camera-shutter"
          :disabled="!sanSang || dangChup || duToiDa || trungGoc"
          @click="chup"
        >
          {{
            dangChup
              ? 'Đang chụp...'
              : duToiDa
                ? `Đã đủ tối đa ${SO_ANH_TOI_DA} ảnh`
                : `Chụp ảnh ${soAnh + 1}`
          }}
        </button>
        <button type="button" class="btn btn-ghost" @click="dongCamera">
          {{ soAnh >= SO_ANH_TOI_THIEU ? 'Xong' : 'Đóng camera' }}
        </button>
      </div>
    </div>

    <button
      v-else
      type="button"
      class="btn btn-primary camera-open"
      @click="moCamera"
    >
      {{
        thongBaoLoi
          ? 'Thử lại'
          : soAnh === 0
            ? 'Mở camera để chụp'
            : soAnh >= SO_ANH_TOI_DA
              ? 'Đã đủ ảnh'
              : 'Mở lại camera để chụp thêm'
      }}
    </button>

    <p v-if="thongBaoLoi" class="camera-error" role="alert">{{ thongBaoLoi }}</p>

    <ol v-if="soAnh > 0" class="thumbs" aria-label="Ảnh đã chụp">
      <li v-for="(a, i) in anhDaChup" :key="a.id" class="thumb">
        <img :src="a.xemTruoc" :alt="`Ảnh hiện trường số ${i + 1}`" />
        <span class="thumb-no">{{ i + 1 }}</span>
        <span class="thumb-dir">
          {{ a.du.headingDeg !== null ? tenHuong(a.du.headingDeg) : 'Không rõ hướng' }}
        </span>
        <button
          type="button"
          class="thumb-del"
          :aria-label="`Xoá ảnh ${i + 1}`"
          @click="xoaAnh(a.id)"
        >
          ✕
        </button>
      </li>
    </ol>
  </div>
</template>

<style scoped>
.camera {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.camera-live {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.camera-frame {
  position: relative;
}
.camera-video {
  display: block;
  width: 100%;
  max-height: 62vh;
  /* contain: khung xem trước hiện ĐÚNG phần sẽ được chụp, không bị cắt như cover. */
  object-fit: contain;
  background: #000;
  border-radius: 10px;
}
.camera-hud {
  position: absolute;
  top: 8px;
  left: 8px;
  right: 8px;
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  justify-content: space-between;
  pointer-events: none;
}
.hud-chip {
  background: rgba(0, 0, 0, 0.62);
  color: #fff;
  font-size: 13px;
  line-height: 1.3;
  padding: 4px 9px;
  border-radius: 999px;
}
.hud-chip--muted {
  background: rgba(120, 53, 15, 0.8);
}
.camera-wait {
  font-size: 13px;
  color: rgba(42, 42, 36, 0.75);
}
.camera-guide {
  font-size: 14px;
  font-weight: 600;
  line-height: 1.45;
  color: #1e3a8a;
  background: #eff6ff;
  border-radius: 8px;
  padding: 8px 10px;
}
.camera-warn {
  font-size: 13px;
  line-height: 1.5;
  color: #92400e;
  background: #fffbeb;
  border-radius: 8px;
  padding: 8px 10px;
}
.camera-note {
  font-size: 13px;
  line-height: 1.5;
  color: rgba(42, 42, 36, 0.8);
}
.camera-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.camera-shutter {
  flex: 1;
  justify-content: center;
  min-height: 48px;
}
.camera-open {
  min-height: 48px;
  justify-content: center;
}
.camera-actions .btn,
.camera .btn-ghost {
  padding: 10px 16px;
  font-size: 14px;
  min-height: 44px;
}
.camera-error {
  font-size: 13px;
  line-height: 1.5;
  color: #b91c1c;
  background: #fef2f2;
  border-radius: 8px;
  padding: 8px 10px;
}
.thumbs {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(96px, 1fr));
  gap: 8px;
}
.thumb {
  position: relative;
  border-radius: 8px;
  overflow: hidden;
  background: #000;
}
.thumb img {
  display: block;
  width: 100%;
  aspect-ratio: 4 / 3;
  object-fit: cover;
}
.thumb-no {
  position: absolute;
  top: 4px;
  left: 4px;
  background: rgba(0, 0, 0, 0.7);
  color: #fff;
  font-size: 13px;
  font-weight: 700;
  min-width: 22px;
  height: 22px;
  border-radius: 999px;
  display: grid;
  place-items: center;
}
.thumb-dir {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  background: rgba(0, 0, 0, 0.62);
  color: #fff;
  font-size: 13px;
  text-align: center;
  padding: 2px 4px;
}
.thumb-del {
  position: absolute;
  top: 2px;
  right: 2px;
  width: 32px;
  height: 32px;
  border: 0;
  border-radius: 999px;
  background: rgba(0, 0, 0, 0.7);
  color: #fff;
  font-size: 14px;
  cursor: pointer;
}
</style>
