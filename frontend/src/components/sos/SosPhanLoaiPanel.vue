<script setup lang="ts">
// Câu hỏi nhanh sau khi SOS ĐÃ gửi (CLAUDE.md Mục 15.37, docs/phan-loai-muc-do-sos.md mục 5): giúp điều phối
// biết ca nào gấp hơn. Cố ý hỏi SAU khi gửi — không bao giờ chặn hay làm chậm việc gửi SOS — và bỏ qua được.
// Component thuần trình diễn: chỉ phát 'gui' / 'bo-qua', MapView gọi API qua useSos.
import { computed, ref } from 'vue'
import { NHAN_NOI_CHAY, NHOM_PHAN_LOAI, nhomCauHoi, type NoiChay } from '@/constants/sosPhanLoai'
import { SOS_TYPE_LABEL } from '@/constants/sosLabels'
import type { SosType, TriageSosBody } from '@/types'

const props = defineProps<{ type: SosType; dangGui: boolean }>()
const emit = defineEmits<{ gui: [body: TriageSosBody]; 'bo-qua': [] }>()

const noiChay = ref<NoiChay | null>(null)
const chon = ref<string[]>([])
const soNguoi = ref<number | null>(null)

// Cháy: phải biết cháy nhà hay cháy rừng trước, vì hai bộ câu hỏi khác nhau.
const canHoiNoiChay = computed(() => props.type === 'fire' && noiChay.value === null)
const cauHoi = computed(() => NHOM_PHAN_LOAI[nhomCauHoi(props.type, noiChay.value ?? undefined)].items)

const soDienThoaiKhanCap = computed(() => {
  if (props.type === 'fire') return { so: '114', ten: 'Cứu hoả, cứu nạn' }
  if (props.type === 'medical' || props.type === 'drowning') return { so: '115', ten: 'Cấp cứu y tế' }
  return null
})
const chiChanDuong = computed(() => props.type === 'landslide' && chon.value.includes('chi_chan_duong'))

function chonNoiChay(noi: NoiChay): void {
  noiChay.value = noi
  chon.value = []
}

function doiChon(id: string): void {
  chon.value = chon.value.includes(id) ? chon.value.filter((c) => c !== id) : [...chon.value, id]
}

function gui(): void {
  if (props.dangGui) return
  const n = soNguoi.value
  emit('gui', {
    ...(noiChay.value ? { fireLocation: noiChay.value } : {}),
    items: chon.value,
    ...(n !== null && Number.isInteger(n) && n >= 1 && n <= 500 ? { peopleCount: n } : {})
  })
}
</script>

<template>
  <section class="phan-loai" role="dialog" aria-labelledby="phan-loai-tieu-de">
    <h2 id="phan-loai-tieu-de" class="phan-loai-tieu-de">SOS đã gửi. Cho biết thêm tình hình?</h2>
    <p class="phan-loai-phu">
      Giúp trung tâm biết ca nào cần tới trước. Không bắt buộc, đội cứu hộ vẫn được điều tới bạn.
    </p>

    <a v-if="soDienThoaiKhanCap" class="phan-loai-goi" :href="`tel:${soDienThoaiKhanCap.so}`">
      📞 Gọi ngay {{ soDienThoaiKhanCap.so }} ({{ soDienThoaiKhanCap.ten }})
    </a>

    <template v-if="canHoiNoiChay">
      <p class="phan-loai-cau">{{ SOS_TYPE_LABEL[type] }} ở đâu?</p>
      <div class="phan-loai-noi-chay">
        <button
          v-for="noi in (['building', 'forest'] as const)"
          :key="noi"
          type="button"
          class="phan-loai-lua-chon"
          @click="chonNoiChay(noi)"
        >
          {{ NHAN_NOI_CHAY[noi] }}
        </button>
      </div>
    </template>

    <form v-else class="phan-loai-form" @submit.prevent="gui">
      <p class="phan-loai-cau">
        Chọn những điều đúng với tình huống
        <template v-if="noiChay"> ({{ NHAN_NOI_CHAY[noiChay] }})</template>:
      </p>
      <label v-for="c in cauHoi" :key="c.id" class="phan-loai-muc" :class="{ chon: chon.includes(c.id) }">
        <input type="checkbox" :checked="chon.includes(c.id)" @change="doiChon(c.id)" />
        <span>{{ c.label }}</span>
      </label>

      <label class="phan-loai-so-nguoi">
        Số người cần cứu (nếu biết)
        <input v-model.number="soNguoi" type="number" inputmode="numeric" min="1" max="500" placeholder="VD: 2" />
      </label>

      <p v-if="chiChanDuong" class="phan-loai-goi-y">
        Nếu chỉ bị chặn đường, bạn có thể huỷ SOS và dùng
        <RouterLink to="/report">"Báo cáo sạt lở / chặn đường"</RouterLink> để cảnh báo người khác.
      </p>

      <div class="phan-loai-nut">
        <button type="button" class="btn btn-ghost" :disabled="dangGui" @click="emit('bo-qua')">Bỏ qua</button>
        <button type="submit" class="btn btn-primary" :disabled="dangGui">
          {{ dangGui ? 'Đang gửi...' : 'Gửi thông tin' }}
        </button>
      </div>
    </form>

    <div v-if="canHoiNoiChay" class="phan-loai-nut">
      <button type="button" class="btn btn-ghost" @click="emit('bo-qua')">Bỏ qua</button>
    </div>
  </section>
</template>

<style scoped>
.phan-loai {
  position: fixed;
  left: 50%;
  bottom: 16px;
  transform: translateX(-50%);
  z-index: 970;
  width: min(420px, calc(100vw - 24px));
  max-height: calc(100vh - 120px);
  overflow-y: auto;
  background: #fff;
  color: #2a2a24;
  color-scheme: light;
  border-radius: 14px;
  padding: 16px;
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.25);
  font-size: 15px;
}
.phan-loai-tieu-de {
  margin: 0 0 4px;
  font-size: 17px;
}
.phan-loai-phu {
  margin: 0 0 10px;
  font-size: 13px;
  color: rgba(42, 42, 36, 0.75);
}
.phan-loai-goi {
  display: block;
  margin-bottom: 10px;
  padding: 10px 12px;
  border-radius: 10px;
  background: #fee2e2;
  color: #991b1b;
  font-weight: 700;
  text-align: center;
  text-decoration: none;
}
.phan-loai-cau {
  margin: 4px 0 8px;
  font-weight: 600;
}
.phan-loai-noi-chay {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}
.phan-loai-lua-chon {
  min-height: 56px;
  border: 2px solid var(--line, #d6d2c4);
  border-radius: 10px;
  background: #fff;
  color: inherit;
  font: inherit;
  font-weight: 600;
  cursor: pointer;
}
.phan-loai-form {
  display: grid;
  gap: 6px;
}
.phan-loai-muc {
  display: flex;
  gap: 10px;
  align-items: flex-start;
  min-height: 44px;
  padding: 10px;
  border: 1px solid var(--line, #d6d2c4);
  border-radius: 10px;
  cursor: pointer;
}
.phan-loai-muc.chon {
  border-color: #b91c1c;
  background: #fef2f2;
}
.phan-loai-muc input {
  width: 20px;
  height: 20px;
  flex: none;
  margin-top: 1px;
}
.phan-loai-so-nguoi {
  display: grid;
  gap: 4px;
  margin-top: 4px;
}
.phan-loai-so-nguoi input {
  padding: 8px 10px;
  border: 1px solid var(--line, #d6d2c4);
  border-radius: 8px;
  font: inherit;
}
.phan-loai-goi-y {
  margin: 4px 0 0;
  font-size: 14px;
  color: rgba(42, 42, 36, 0.75);
}
.phan-loai-nut {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 8px;
}
</style>
