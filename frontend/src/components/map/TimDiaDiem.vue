<script setup lang="ts">
import { thoatHtml } from '@/utils/thoatHtml'
// Ô "Tìm địa điểm" ở tab Địa điểm trên /map (thay bộ chọn xã/phường ở màn này — Bảng điều phối
// vẫn dùng ChonXaPhuong để lọc SOS). Gõ tới đâu gợi ý tới đó, tìm ngay trên máy trong:
//  - 124 xã/phường (useXaPhuong) → chọn thì bay tới khung xã;
//  - ~10.000 địa điểm có tên từ OpenStreetMap (utils/diaDiem.ts) → chọn thì bay tới và đặt 1 chấm.
// Không thấy gì thì bấm "Tìm rộng hơn"/Enter → hỏi backend (OpenRouteService) — chỉ khi đã đăng
// nhập, vì route cần JWT và hạn mức ORS dùng chung. Chấm chỉ hiện trên máy người xem, không lưu.
// Đặt trong khung control của Leaflet giống ChonXaPhuong/ViTriCuaToi để không đè nút khác.
import { computed, nextTick, onBeforeUnmount, ref, shallowRef, toRaw, watch } from 'vue'
import L from 'leaflet'
import { useXaPhuong } from '@/composables/useXaPhuong'
import { boDau, tenDayDu, type XaPhuong } from '@/utils/xaPhuong'
import {
  NHAN_LOAI_DIA_DIEM,
  taiDanhSachDiaDiem,
  taoChiMuc,
  timDiaDiem,
  type ChiMucDiaDiem,
  type DiaDiem
} from '@/utils/diaDiem'
import { timDiaDiemMayChu } from '@/services/diaDiemService'

const props = defineProps<{ map: L.Map | null; dangNhap: boolean }>()

const ZOOM_DIA_DIEM = 17
const ZOOM_TOI_DA_XA = 15
const SO_XA_TOI_DA = 3
const SO_DIA_DIEM_TOI_DA = 8

const { danhSachXa, tenXa } = useXaPhuong()
const mapGoc = computed(() => (props.map ? toRaw(props.map) : null))

const mo = ref(false)
const tuKhoa = ref('')
const oTim = ref<HTMLInputElement | null>(null)
const dsDiaDiem = shallowRef<DiaDiem[]>([])
const dangTaiDiaDiem = ref(false)
const ketQuaMayChu = shallowRef<DiaDiem[] | null>(null)
const dangHoiMayChu = ref(false)
const thongBao = ref('')
const daChon = ref('')

// Chỉ mục dựng lại khi danh sách xã tải xong (để tìm kèm tên xã được).
const chiMuc = computed<ChiMucDiaDiem[]>(() =>
  danhSachXa.value.length ? taoChiMuc(dsDiaDiem.value, tenXa) : taoChiMuc(dsDiaDiem.value, () => '')
)

const kw = computed(() => boDau(tuKhoa.value).trim().replace(/\s+/g, ' '))
const xaKhop = computed<XaPhuong[]>(() => {
  if (kw.value.length < 2) return []
  return danhSachXa.value.filter((x) => boDau(tenDayDu(x)).includes(kw.value)).slice(0, SO_XA_TOI_DA)
})
const diaDiemKhop = computed<DiaDiem[]>(() => timDiaDiem(chiMuc.value, tuKhoa.value, SO_DIA_DIEM_TOI_DA))
const coGoiY = computed(() => xaKhop.value.length > 0 || diaDiemKhop.value.length > 0)
const duDaiDeTim = computed(() => kw.value.length >= 2)

watch(tuKhoa, () => {
  ketQuaMayChu.value = null
  thongBao.value = ''
})

function moTa(d: DiaDiem): string {
  const xa = tenXa(d.maXa)
  return d.loai === 'khac' ? xa : `${NHAN_LOAI_DIA_DIEM[d.loai]} · ${xa}`
}

// ---------- chấm marker ----------
let cham: L.Marker | null = null
function xoaCham(): void {
  cham?.remove()
  cham = null
  daChon.value = ''
}
function datCham(d: DiaDiem): void {
  const m = mapGoc.value
  if (!m) return
  cham?.remove()
  cham = L.marker([d.lat, d.lng], {
    icon: L.divIcon({ className: 'tim-dd-cham', iconSize: [20, 20], iconAnchor: [10, 10] }),
    keyboard: false,
    title: d.ten
  })
    .bindTooltip(thoatHtml(d.ten), { permanent: true, direction: 'top', offset: [0, -10], className: 'tim-dd-nhan' })
    .addTo(m)
}

function dong(): void {
  mo.value = false
  tuKhoa.value = ''
}

function chonDiaDiem(d: DiaDiem): void {
  datCham(d)
  mapGoc.value?.flyTo([d.lat, d.lng], ZOOM_DIA_DIEM, { duration: 0.8 })
  daChon.value = d.ten
  dong()
}

function chonXa(x: XaPhuong): void {
  xoaCham()
  mapGoc.value?.flyToBounds(x.khung, { padding: [24, 24], maxZoom: ZOOM_TOI_DA_XA, duration: 0.8 })
  daChon.value = tenDayDu(x)
  dong()
}

async function timRongHon(): Promise<void> {
  if (!duDaiDeTim.value || dangHoiMayChu.value) return
  if (!props.dangNhap) {
    thongBao.value = 'Không thấy trong dữ liệu trên máy. Đăng nhập để tìm rộng hơn qua máy chủ.'
    return
  }
  dangHoiMayChu.value = true
  thongBao.value = ''
  const tu = tuKhoa.value.trim()
  const kq = await timDiaDiemMayChu(tu)
  dangHoiMayChu.value = false
  if (tu !== tuKhoa.value.trim()) return // đã gõ tiếp trong lúc chờ
  if (kq === null) thongBao.value = 'Không tìm được lúc này (mất mạng hoặc máy chủ bận). Thử lại sau.'
  else if (kq.length === 0) thongBao.value = 'Không tìm thấy địa điểm nào trong tỉnh khớp với từ này.'
  ketQuaMayChu.value = kq
}

function enter(): void {
  if (xaKhop.value.length > 0) return chonXa(xaKhop.value[0])
  if (diaDiemKhop.value.length > 0) return chonDiaDiem(diaDiemKhop.value[0])
  if (ketQuaMayChu.value?.length) return chonDiaDiem(ketQuaMayChu.value[0])
  void timRongHon()
}

async function batTat(): Promise<void> {
  mo.value = !mo.value
  if (!mo.value) return
  if (dsDiaDiem.value.length === 0 && !dangTaiDiaDiem.value) {
    dangTaiDiaDiem.value = true
    void taiDanhSachDiaDiem().then((ds) => {
      dsDiaDiem.value = ds
      dangTaiDiaDiem.value = false
    })
  }
  await nextTick()
  oTim.value?.focus()
}

// ---------- khung control Leaflet ----------
const khung = shallowRef<HTMLElement | null>(null)
let control: L.Control | null = null

watch(
  mapGoc,
  (m) => {
    control?.remove()
    control = null
    khung.value = null
    xoaCham()
    if (!m) return
    const c = new L.Control({ position: 'topleft' })
    c.onAdd = () => {
      const el = L.DomUtil.create('div', 'tim-dd-control')
      L.DomEvent.disableClickPropagation(el)
      L.DomEvent.disableScrollPropagation(el)
      return el
    }
    c.addTo(m)
    control = c
    khung.value = c.getContainer() ?? null
  },
  { immediate: true }
)

onBeforeUnmount(() => {
  xoaCham()
  control?.remove()
  control = null
})
</script>

<template>
  <Teleport v-if="khung" :to="khung">
    <div class="tim-dd" @keydown.esc="dong">
      <div class="tim-dd__hang">
        <button
          type="button"
          class="tim-dd__nut"
          :class="{ 'is-active': !!daChon }"
          :aria-expanded="mo"
          title="Tìm đường, hẻm, thôn, chợ, trường, trạm y tế…"
          @click="batTat"
        >
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">
            <path
              d="M10 2a8 8 0 0 1 6.32 12.9l5.39 5.4-1.42 1.4-5.39-5.38A8 8 0 1 1 10 2zm0 2a6 6 0 1 0 0 12 6 6 0 0 0 0-12z"
              fill="currentColor"
            />
          </svg>
          <span class="tim-dd__nhan">{{ daChon || 'Tìm địa điểm' }}</span>
        </button>
        <button v-if="daChon" type="button" class="tim-dd__xoa" aria-label="Xoá điểm đã chọn" @click="xoaCham">
          ✕
        </button>
      </div>

      <div v-if="mo" class="tim-dd__bang">
        <input
          ref="oTim"
          v-model="tuKhoa"
          type="search"
          enterkeyhint="search"
          class="tim-dd__o"
          placeholder="Đường, hẻm, thôn, chợ, trường… (gõ không dấu được)"
          aria-label="Tìm địa điểm"
          @keydown.enter.prevent="enter"
        />
        <p v-if="dangTaiDiaDiem && duDaiDeTim" class="tim-dd__trong">Đang tải danh sách địa điểm…</p>

        <ul v-if="coGoiY || ketQuaMayChu?.length" class="tim-dd__ds" aria-label="Kết quả tìm kiếm">
          <li v-for="x in xaKhop" :key="'xa-' + x.ma">
            <button type="button" @click="chonXa(x)">
              <span class="tim-dd__ten">{{ tenDayDu(x) }}</span>
              <span class="tim-dd__phu">Xã/phường</span>
            </button>
          </li>
          <li v-for="(d, i) in diaDiemKhop" :key="'dd-' + i">
            <button type="button" @click="chonDiaDiem(d)">
              <span class="tim-dd__ten">{{ d.ten }}</span>
              <span class="tim-dd__phu">{{ moTa(d) }}</span>
            </button>
          </li>
          <li v-for="(d, i) in coGoiY ? [] : ketQuaMayChu ?? []" :key="'mc-' + i">
            <button type="button" @click="chonDiaDiem(d)">
              <span class="tim-dd__ten">{{ d.ten }}</span>
              <span class="tim-dd__phu">{{ moTa(d) }}</span>
            </button>
          </li>
        </ul>

        <template v-if="duDaiDeTim && !coGoiY && !dangTaiDiaDiem && !ketQuaMayChu?.length">
          <p v-if="!thongBao" class="tim-dd__trong">Không thấy trong dữ liệu trên máy.</p>
          <button
            v-if="dangNhap && !thongBao"
            type="button"
            class="tim-dd__rong-hon"
            :disabled="dangHoiMayChu"
            @click="timRongHon"
          >
            {{ dangHoiMayChu ? 'Đang tìm…' : 'Tìm rộng hơn (cần mạng)' }}
          </button>
        </template>
        <p v-if="thongBao" class="tim-dd__thong-bao" role="status">{{ thongBao }}</p>
        <p class="tim-dd__nguon">Dữ liệu © OpenStreetMap. Không có số nhà.</p>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
/* Cùng quy ước với ChonXaPhuong/ViTriCuaToi: nền trắng chữ tối kể cả dark mode, vùng chạm ≥ 40px. */
.tim-dd {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 6px;
  color: #2a2a24;
  color-scheme: light;
  font-family: 'Inter Variable', 'Inter fallback', 'Inter fallback android', sans-serif;
}
.tim-dd__hang {
  display: flex;
  gap: 4px;
}
.tim-dd__nut,
.tim-dd__xoa {
  display: flex;
  align-items: center;
  gap: 6px;
  min-height: 44px;
  padding: 0 12px;
  border: 2px solid rgba(0, 0, 0, 0.2);
  border-radius: 8px;
  background: #ffffff;
  color: #1f3d2e;
  font: inherit;
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
}
.tim-dd__nut {
  max-width: min(260px, calc(100vw - 130px));
}
.tim-dd__nut.is-active {
  border-color: #1d4ed8;
  color: #1d4ed8;
}
.tim-dd__xoa {
  justify-content: center;
  width: 44px;
  padding: 0;
}
.tim-dd__nhan {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.tim-dd__bang {
  display: grid;
  gap: 6px;
  width: min(320px, calc(100vw - 80px));
  padding: 10px;
  border-radius: 10px;
  background: #ffffff;
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.22);
}
.tim-dd__o {
  width: 100%;
  min-height: 40px;
  padding: 0 10px;
  border: 1px solid rgba(42, 42, 36, 0.4);
  border-radius: 8px;
  background: #ffffff;
  color: #2a2a24;
  font: inherit;
  font-size: 14px;
}
.tim-dd__ds {
  list-style: none;
  margin: 0;
  padding: 0;
  max-height: min(320px, 45vh);
  overflow-y: auto;
}
.tim-dd__ds button {
  display: grid;
  width: 100%;
  min-height: 40px;
  padding: 6px 10px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: #2a2a24;
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.tim-dd__ds button:hover {
  background: #f1ede2;
}
.tim-dd__ten {
  font-size: 14px;
  font-weight: 600;
}
.tim-dd__phu {
  font-size: 13px;
  color: rgba(42, 42, 36, 0.75);
}
.tim-dd__rong-hon {
  min-height: 40px;
  border: 1px solid #1d4ed8;
  border-radius: 8px;
  background: #eff6ff;
  color: #1e3a8a;
  font: inherit;
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
}
.tim-dd__trong,
.tim-dd__thong-bao {
  margin: 0;
  padding: 4px 2px;
  font-size: 14px;
  color: #4b4b44;
}
.tim-dd__nguon {
  margin: 0;
  font-size: 13px;
  color: rgba(42, 42, 36, 0.75);
}
.tim-dd__nut:focus-visible,
.tim-dd__xoa:focus-visible,
.tim-dd__o:focus-visible,
.tim-dd__ds button:focus-visible,
.tim-dd__rong-hon:focus-visible {
  outline: 3px solid #1f3d2e;
  outline-offset: 2px;
}
</style>

<style>
/* Chấm marker + nhãn (không scoped: Leaflet tạo phần tử ngoài cây component). */
.tim-dd-cham {
  border-radius: 50%;
  background: #2563eb;
  border: 3px solid #ffffff;
  box-shadow: 0 0 0 2px rgba(37, 99, 235, 0.45), 0 2px 6px rgba(0, 0, 0, 0.35);
}
.tim-dd-nhan {
  font-size: 13px;
  font-weight: 600;
}
</style>
