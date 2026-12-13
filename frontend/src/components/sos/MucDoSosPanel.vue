<script setup lang="ts">
// Mức độ khẩn cấp trong modal SOS của Bảng điều phối (CLAUDE.md Mục 15.37): cấp hiện tại + nguồn,
// câu trả lời phân loại của nạn nhân (để điều phối thấy LÝ DO), và chỉnh cấp sau khi gọi xác minh.
// Cấp do nạn nhân khai chỉ là cấp ban đầu — điều phối là người chốt (docs/phan-loai-muc-do-sos.md mục 3).
import { computed, ref, watch } from 'vue'
import { chinhMucDoSos } from '@/services/sosService'
import { useToastStore } from '@/stores/toast'
import {
  MUC_DO_THEO_CAP,
  NHAN_MUC_DO,
  NHAN_NGUON_MUC_DO,
  PHUT_NANG_CAP_CHO_LAU,
  capHienThi,
  capSos,
  laSosDaKetThuc
} from '@/constants/sosMucDo'
import { NHAN_NOI_CHAY, nhanCauTraLoi } from '@/constants/sosPhanLoai'
import type { SosListItem, SosRequest, SosSeverityResult } from '@/types'
import type { SosSeverity } from '@/shared/socket-events.types'

const props = defineProps<{
  sos: SosListItem
  // Chi tiết GET /api/sos/:id — có câu trả lời phân loại. null khi đang tải.
  chiTiet: SosRequest | null
  bayGio: number
}>()

const emit = defineEmits<{ 'da-chinh': [ketQua: SosSeverityResult] }>()

const toastStore = useToastStore()

const CAC_CAP: readonly SosSeverity[] = [4, 3, 2, 1]

const capHienTai = computed(() => capSos(props.sos))
const hienThi = computed(() => capHienThi(props.sos, props.bayGio))
const nguon = computed(() => props.sos.severity_source ?? 'default')
const daKetThuc = computed(() => laSosDaKetThuc(props.sos.status))

const cauTraLoi = computed(() => {
  const tl = props.chiTiet?.triage_answers
  if (!tl) return null
  return {
    noiChay: tl.fireLocation ? NHAN_NOI_CHAY[tl.fireLocation] : null,
    cau: nhanCauTraLoi(props.sos.type, tl.fireLocation, tl.items),
    soNguoi: tl.peopleCount ?? null
  }
})

const capChon = ref<SosSeverity>(capHienTai.value)
const lyDo = ref('')
const dangLuu = ref(false)
watch(
  () => [props.sos.id, capHienTai.value] as const,
  () => {
    capChon.value = capHienTai.value
    lyDo.value = ''
  }
)

function nhanCap(cap: SosSeverity): string {
  return `Cấp ${cap} · ${NHAN_MUC_DO[MUC_DO_THEO_CAP[cap]]}`
}

async function luu(): Promise<void> {
  if (dangLuu.value || capChon.value === capHienTai.value) return
  dangLuu.value = true
  try {
    const ketQua = await chinhMucDoSos(props.sos.id, capChon.value, lyDo.value.trim() || undefined)
    emit('da-chinh', ketQua)
    toastStore.showToast(`Đã đổi mức độ thành ${nhanCap(ketQua.severity)}`)
  } catch {
    // http.ts đã hiện toast lỗi.
  } finally {
    dangLuu.value = false
  }
}
</script>

<template>
  <section class="muc-do" aria-label="Mức độ khẩn cấp">
    <div class="muc-do-dong">
      <span class="muc-tag" :class="`muc-tag--${MUC_DO_THEO_CAP[capHienTai]}`">{{ nhanCap(capHienTai) }}</span>
      <span class="muc-do-nguon">{{ NHAN_NGUON_MUC_DO[nguon] }}</span>
    </div>
    <p v-if="hienThi.daNangDoChoLau" class="muc-do-nang">
      ⏱ Chờ quá {{ PHUT_NANG_CAP_CHO_LAU[capHienTai] }} phút chưa có đội — đang xếp ưu tiên như
      {{ nhanCap(hienThi.cap) }}.
    </p>

    <div v-if="cauTraLoi" class="muc-do-tra-loi">
      <b>Nạn nhân cho biết:</b>
      <ul>
        <li v-if="cauTraLoi.noiChay">Cháy ở: {{ cauTraLoi.noiChay }}</li>
        <li v-for="c in cauTraLoi.cau" :key="c">{{ c }}</li>
        <li v-if="cauTraLoi.soNguoi">Số người cần cứu: {{ cauTraLoi.soNguoi }}</li>
        <li v-if="!cauTraLoi.noiChay && cauTraLoi.cau.length === 0 && !cauTraLoi.soNguoi">
          Không chọn tình huống nào
        </li>
      </ul>
    </div>
    <p v-else-if="chiTiet" class="muc-do-chua">Nạn nhân chưa trả lời câu hỏi tình huống.</p>

    <form v-if="!daKetThuc" class="muc-do-chinh" @submit.prevent="luu">
      <label>
        Chỉnh mức độ (sau khi gọi xác minh)
        <select v-model.number="capChon" :disabled="dangLuu">
          <option v-for="cap in CAC_CAP" :key="cap" :value="cap">{{ nhanCap(cap) }}</option>
        </select>
      </label>
      <input v-model="lyDo" type="text" maxlength="200" placeholder="Lý do (không bắt buộc)" :disabled="dangLuu" />
      <button class="btn btn-ghost btn-sm" type="submit" :disabled="dangLuu || capChon === capHienTai">
        {{ dangLuu ? 'Đang lưu...' : 'Lưu mức độ' }}
      </button>
    </form>
  </section>
</template>

<style scoped>
.muc-do {
  margin: 12px 0 0;
  padding: 10px 12px;
  border: 1px solid var(--line);
  border-radius: 10px;
  font-size: 14px;
}
.muc-do-dong {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.muc-do-nguon {
  color: rgba(42, 42, 36, 0.75);
}
.muc-do-nang,
.muc-do-chua {
  margin: 6px 0 0;
  color: rgba(42, 42, 36, 0.75);
}
.muc-do-tra-loi {
  margin-top: 8px;
}
.muc-do-tra-loi ul {
  margin: 4px 0 0;
  padding-left: 18px;
}
.muc-do-chinh {
  display: grid;
  gap: 6px;
  margin-top: 10px;
}
.muc-do-chinh label {
  display: grid;
  gap: 4px;
}
.muc-do-chinh select,
.muc-do-chinh input {
  padding: 6px 8px;
  border: 1px solid var(--line);
  border-radius: 8px;
  font: inherit;
}
.muc-do-chinh button {
  justify-self: start;
}
</style>
