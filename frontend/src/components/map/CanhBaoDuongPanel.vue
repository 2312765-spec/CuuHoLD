<script setup lang="ts">
// Tab "Cảnh báo đường" trên /map. Trước đây tab "Báo cáo sự cố" chỉ bật/tắt một lớp marker minh
// hoạ (đã bỏ) nên luôn trống. Giờ: danh sách cảnh báo sạt lở/chặn đường ĐÃ ĐƯỢC DUYỆT (cùng dữ liệu
// MapView đang vẽ trên bản đồ — GET /api/hazards), gần tâm bản đồ nhất trước, bấm để bay tới; và
// "Báo cáo của tôi" (GET /api/hazard-reports/mine) để người báo biết báo cáo đã được duyệt chưa.
// Khách: GET /api/hazards cần đăng nhập → mời đăng nhập.
import { computed, onMounted, ref, shallowRef } from 'vue'
import type { Hazard, HazardReport } from '@/types'
import { HAZARD_SEVERITY_LABEL, HAZARD_TYPE_LABEL, REPORT_STATUS_LABEL } from '@/constants/hazardLabels'
import { dinhDangKhoangCach, khoangCachMet, type ToaDo } from '@/utils/geo'
import { layBaoCaoCuaToi } from '@/services/hazardReportsService'

const props = withDefaults(
  defineProps<{
    hazards: Hazard[]
    dangNhap: boolean
    // Điểm đo khoảng cách: vị trí người dùng nếu có (gocLaViTriCuaToi), không thì tâm bản đồ.
    goc: ToaDo | null
    gocLaViTriCuaToi?: boolean
    coNutSos?: boolean
  }>(),
  { gocLaViTriCuaToi: false, coNutSos: false }
)
const emit = defineEmits<{ chon: [hazard: Hazard]; 'dang-nhap': [] }>()

const thuGon = ref(false)
const baoCao = shallowRef<HazardReport[]>([])

const dsXep = computed(() => {
  const goc = props.goc
  const ds = props.hazards.map((h) => ({ h, met: goc ? khoangCachMet(goc, h) : null }))
  if (goc) ds.sort((a, b) => (a.met ?? 0) - (b.met ?? 0))
  return ds
})

function ngay(iso: string): string {
  return new Date(iso).toLocaleDateString('vi-VN')
}

onMounted(async () => {
  if (!props.dangNhap) return
  try {
    baoCao.value = await layBaoCaoCuaToi()
  } catch {
    // Interceptor http.ts đã báo lỗi mạng/máy chủ; danh sách cảnh báo vẫn dùng được.
  }
})
</script>

<template>
  <section
    class="cbd"
    :class="{ 'thu-gon': thuGon, 'co-nut-sos': coNutSos }"
    aria-labelledby="cbd-tieu-de"
  >
    <div class="cbd__dau">
      <h2 id="cbd-tieu-de" class="cbd__tieu-de">
        Cảnh báo đường
        <span v-if="dangNhap" class="cbd__dem">({{ hazards.length }})</span>
      </h2>
      <button
        type="button"
        class="cbd__thu-gon"
        :aria-expanded="!thuGon"
        aria-controls="cbd-than"
        @click="thuGon = !thuGon"
      >
        {{ thuGon ? 'Mở ▴' : 'Thu gọn ▾' }}
      </button>
    </div>

    <div v-show="!thuGon" id="cbd-than" class="cbd__than">
      <template v-if="!dangNhap">
        <p class="cbd__phu">Đăng nhập để xem cảnh báo sạt lở, cây đổ, ngập lụt đang có trong tỉnh.</p>
        <button type="button" class="btn btn-primary cbd__dang-nhap" @click="emit('dang-nhap')">Đăng nhập</button>
      </template>

      <template v-else>
        <p class="cbd__phu">
          Đỏ = chặn đường (tuyến đi tự né) · Vàng = cẩn trọng.
          <template v-if="!gocLaViTriCuaToi">
            Bấm ◎ "Vị trí của tôi" để biết cảnh báo cách bạn bao xa.
          </template>
        </p>
        <p v-if="hazards.length === 0" class="cbd__trong">Hiện không có cảnh báo nào đang hoạt động.</p>
        <ul v-else class="cbd__ds">
          <li v-for="{ h, met } in dsXep" :key="h.id">
            <button type="button" class="cbd__muc" @click="emit('chon', h)">
              <span class="cbd__cham" :class="h.severity === 'blocked' ? 'do' : 'vang'" aria-hidden="true">!</span>
              <span class="cbd__noi-dung">
                <span class="cbd__ten">
                  {{ HAZARD_TYPE_LABEL[h.type] }}
                  <span class="cbd__muc-do">· {{ HAZARD_SEVERITY_LABEL[h.severity] }}</span>
                </span>
                <span v-if="h.description" class="cbd__mo-ta">{{ h.description }}</span>
                <span class="cbd__chi-tiet">
                  <template v-if="met !== null">
                    Cách {{ gocLaViTriCuaToi ? 'bạn' : 'tâm bản đồ' }} {{ dinhDangKhoangCach(met) }} ·
                  </template>
                  bán kính {{ h.radius_meters }} m · từ {{ ngay(h.created_at) }}
                </span>
              </span>
            </button>
          </li>
        </ul>

        <h3 class="cbd__tieu-de-nho">Báo cáo của tôi</h3>
        <p v-if="baoCao.length === 0" class="cbd__trong">Bạn chưa gửi báo cáo nào.</p>
        <ul v-else class="cbd__ds">
          <li v-for="r in baoCao" :key="r.id" class="cbd__bao-cao">
            <span class="cbd__ten">{{ HAZARD_TYPE_LABEL[r.type] }}</span>
            <span class="cbd__trang-thai" :class="r.status">{{ REPORT_STATUS_LABEL[r.status] }}</span>
            <span class="cbd__chi-tiet">Gửi {{ ngay(r.created_at) }}</span>
            <span v-if="r.review_note" class="cbd__mo-ta">Ghi chú: {{ r.review_note }}</span>
          </li>
        </ul>

        <RouterLink to="/report" class="cbd__bao-cao-moi">+ Báo cáo sạt lở / chặn đường</RouterLink>
      </template>
    </div>
  </section>
</template>

<style scoped>
/* Góc dưới TRÁI: góc dưới phải đã có nút SOS / nút báo cáo / trạng thái kết nối. Luôn nền trắng
   chữ tối (bản đồ nền sáng) kể cả dark mode. */
.cbd {
  position: fixed;
  left: 12px;
  bottom: 16px;
  z-index: 945;
  width: min(360px, calc(100vw - 24px));
  max-height: min(60vh, calc(100vh - 140px));
  overflow-y: auto;
  padding: 12px 14px;
  border-radius: 12px;
  background: #ffffff;
  color: #2a2a24;
  color-scheme: light;
  box-shadow: 0 10px 28px rgba(0, 0, 0, 0.22);
  font-size: 14px;
}
.cbd__dau {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.cbd__tieu-de {
  margin: 0;
  font-size: 16px;
}
.cbd__dem {
  font-weight: 500;
  color: rgba(42, 42, 36, 0.75);
}
.cbd__thu-gon {
  flex: none;
  min-height: 32px;
  padding: 4px 10px;
  border: 1px solid var(--line, #d6d2c4);
  border-radius: 999px;
  background: #fff;
  color: inherit;
  font: inherit;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
}
.cbd__than {
  display: grid;
  gap: 8px;
  margin-top: 8px;
}
.cbd__phu,
.cbd__trong {
  margin: 0;
  font-size: 13px;
  color: rgba(42, 42, 36, 0.75);
}
.cbd__ds {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 4px;
}
.cbd__muc {
  display: flex;
  gap: 10px;
  align-items: flex-start;
  width: 100%;
  min-height: 44px;
  padding: 8px;
  border: 1px solid var(--line, #d6d2c4);
  border-radius: 10px;
  background: #fff;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.cbd__muc:hover {
  background: #faf7ef;
}
.cbd__cham {
  flex: none;
  display: grid;
  place-items: center;
  width: 24px;
  height: 24px;
  border-radius: 50%;
  color: #fff;
  font-weight: 700;
}
.cbd__cham.do {
  background: #dc2626;
}
.cbd__cham.vang {
  background: #eab308;
  color: #422006;
}
.cbd__noi-dung,
.cbd__bao-cao {
  display: grid;
  gap: 2px;
}
.cbd__bao-cao {
  padding: 8px;
  border: 1px solid var(--line, #d6d2c4);
  border-radius: 10px;
}
.cbd__ten {
  font-weight: 600;
}
.cbd__muc-do {
  font-weight: 500;
}
.cbd__mo-ta,
.cbd__chi-tiet {
  font-size: 13px;
  color: rgba(42, 42, 36, 0.75);
}
.cbd__tieu-de-nho {
  margin: 6px 0 0;
  font-size: 14px;
}
.cbd__trang-thai {
  justify-self: start;
  padding: 1px 8px;
  border-radius: 999px;
  font-size: 13px;
  font-weight: 600;
  background: #f1f5f9;
  color: #334155;
}
.cbd__trang-thai.approved {
  background: #dcfce7;
  color: #166534;
}
.cbd__trang-thai.rejected {
  background: #fee2e2;
  color: #991b1b;
}
.cbd__trang-thai.pending {
  background: #fef9c3;
  color: #854d0e;
}
.cbd__bao-cao-moi {
  display: block;
  padding: 10px 12px;
  border: 2px solid #eab308;
  border-radius: 999px;
  color: #92400e;
  font-weight: 600;
  text-align: center;
  text-decoration: none;
}
.cbd__bao-cao-moi:hover {
  background: #fef9c3;
}
.cbd__thu-gon:focus-visible,
.cbd__muc:focus-visible,
.cbd__bao-cao-moi:focus-visible {
  outline: 3px solid #1f3d2e;
  outline-offset: 2px;
}

/* Điện thoại: rộng gần hết màn hình, thấp hơn. Có nút SOS (nạn nhân) thì nằm NGAY TRÊN cụm nút
   SOS (cao tới ~196px từ đáy — map-style.css) để không che nút quan trọng nhất. */
@media (max-width: 720px) {
  .cbd {
    left: 8px;
    bottom: 8px;
    width: calc(100vw - 16px);
    max-height: 45vh;
    max-height: 45dvh;
    padding: 10px 12px;
  }
  .cbd.co-nut-sos {
    bottom: 206px;
    max-height: calc(100vh - 206px - 150px);
    max-height: calc(100dvh - 206px - 150px);
  }
}
</style>
