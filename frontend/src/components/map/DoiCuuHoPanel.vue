<script setup lang="ts">
// Tab "Đội cứu hộ" trên /map (CLAUDE.md Mục 15.41) — chỉ rescuer/commander thấy tab này
// (utils/lopBanDo.ts). Trước đây tab chỉ có chấm trên bản đồ: không biết đội nào rảnh, cách bao xa,
// đang làm nhiệm vụ gì. Dữ liệu: GET /api/rescue-teams (mapData store), vị trí cập nhật qua socket.
import { computed, ref } from 'vue'
import type { RescueTeam } from '@/types'
import { RESCUE_TEAM_STATUS_LABEL, SOS_STATUS_LABEL, SOS_TYPE_LABEL } from '@/constants/sosLabels'
import { dinhDangKhoangCach, khoangCachMet, type ToaDo } from '@/utils/geo'

const props = withDefaults(
  defineProps<{
    teams: RescueTeam[]
    // Điểm đo khoảng cách: vị trí người dùng nếu có (gocLaViTriCuaToi), không thì tâm bản đồ.
    goc: ToaDo | null
    gocLaViTriCuaToi?: boolean
  }>(),
  { gocLaViTriCuaToi: false }
)
const emit = defineEmits<{ chon: [team: RescueTeam] }>()

const thuGon = ref(false)

// Đội có GPS xếp gần → xa; đội chưa có GPS xuống cuối (không đo được, không bay tới được).
const dsXep = computed(() => {
  const goc = props.goc
  const ds = props.teams.map((t) => ({
    t,
    met: goc && t.lat != null && t.lng != null ? khoangCachMet(goc, { lat: t.lat, lng: t.lng }) : null
  }))
  return ds.sort((a, b) => {
    const coA = a.t.lat != null
    const coB = b.t.lat != null
    if (coA !== coB) return coA ? -1 : 1
    if (a.met !== null && b.met !== null) return a.met - b.met
    return a.t.name.localeCompare(b.t.name, 'vi')
  })
})
const soSanSang = computed(() => props.teams.filter((t) => t.status === 'available').length)
const soBan = computed(() => props.teams.filter((t) => t.status === 'busy').length)

function capNhatLuc(iso: string | undefined): string | null {
  if (!iso) return null
  const phut = Math.round((Date.now() - new Date(iso).getTime()) / 60000)
  if (phut < 1) return 'vừa cập nhật'
  if (phut < 60) return `cập nhật ${phut} phút trước`
  const gio = Math.round(phut / 60)
  if (gio < 24) return `cập nhật ${gio} giờ trước`
  return `cập nhật ${new Date(iso).toLocaleDateString('vi-VN')}`
}
</script>

<template>
  <section class="dch" :class="{ 'thu-gon': thuGon }" aria-labelledby="dch-tieu-de">
    <div class="dch__dau">
      <h2 id="dch-tieu-de" class="dch__tieu-de">
        Đội cứu hộ <span class="dch__dem">({{ teams.length }})</span>
      </h2>
      <button
        type="button"
        class="dch__thu-gon"
        :aria-expanded="!thuGon"
        aria-controls="dch-than"
        @click="thuGon = !thuGon"
      >
        {{ thuGon ? 'Mở ▴' : 'Thu gọn ▾' }}
      </button>
    </div>

    <div v-show="!thuGon" id="dch-than" class="dch__than">
      <p class="dch__phu">
        {{ soSanSang }} sẵn sàng · {{ soBan }} đang bận.
        <template v-if="!gocLaViTriCuaToi">Bấm ◎ "Vị trí của tôi" để biết đội cách bạn bao xa.</template>
      </p>
      <p v-if="teams.length === 0" class="dch__trong">Chưa có đội cứu hộ nào.</p>
      <ul v-else class="dch__ds">
        <li v-for="{ t, met } in dsXep" :key="t.id">
          <button
            type="button"
            class="dch__muc"
            :disabled="t.lat == null || t.lng == null"
            @click="emit('chon', t)"
          >
            <span class="dch__cham" :class="t.status" aria-hidden="true"></span>
            <span class="dch__noi-dung">
              <span class="dch__ten">{{ t.name }}</span>
              <span class="dch__trang-thai" :class="t.status">{{ RESCUE_TEAM_STATUS_LABEL[t.status] }}</span>
              <span v-if="t.active_sos_type && t.active_sos_status" class="dch__nhiem-vu">
                Nhiệm vụ: {{ SOS_TYPE_LABEL[t.active_sos_type] }} · {{ SOS_STATUS_LABEL[t.active_sos_status] }}
              </span>
              <span class="dch__chi-tiet">
                <template v-if="t.lat == null || t.lng == null">Chưa có vị trí GPS</template>
                <template v-else-if="met !== null">
                  Cách {{ gocLaViTriCuaToi ? 'bạn' : 'tâm bản đồ' }} {{ dinhDangKhoangCach(met) }}
                </template>
                <template v-if="capNhatLuc(t.updated_at)"> · {{ capNhatLuc(t.updated_at) }}</template>
              </span>
              <span class="dch__chi-tiet">Trưởng đội: {{ t.leader_name }}</span>
            </span>
          </button>
          <a :href="`tel:${t.leader_phone}`" class="dch__goi">Gọi {{ t.leader_phone }}</a>
        </li>
      </ul>
    </div>
  </section>
</template>

<style scoped>
/* Góc dưới TRÁI giống bảng Cảnh báo đường; luôn nền trắng chữ tối kể cả dark mode. */
.dch {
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
.dch__dau {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.dch__tieu-de {
  margin: 0;
  font-size: 16px;
}
.dch__dem {
  font-weight: 500;
  color: rgba(42, 42, 36, 0.75);
}
.dch__thu-gon {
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
.dch__than {
  display: grid;
  gap: 8px;
  margin-top: 8px;
}
.dch__phu,
.dch__trong {
  margin: 0;
  font-size: 13px;
  color: rgba(42, 42, 36, 0.75);
}
.dch__ds {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 6px;
}
.dch__ds li {
  border: 1px solid var(--line, #d6d2c4);
  border-radius: 10px;
  overflow: hidden;
}
.dch__muc {
  display: flex;
  gap: 10px;
  align-items: flex-start;
  width: 100%;
  min-height: 44px;
  padding: 8px;
  border: 0;
  background: #fff;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.dch__muc:hover:not(:disabled) {
  background: #faf7ef;
}
.dch__muc:disabled {
  cursor: default;
}
/* Cùng màu marker đội trên bản đồ (stores/mapData.ts). */
.dch__cham {
  flex: none;
  width: 14px;
  height: 14px;
  margin-top: 3px;
  border-radius: 50%;
  background: #8a8780;
}
.dch__cham.available {
  background: #1f3d2e;
}
.dch__cham.busy {
  background: #d99a35;
}
.dch__noi-dung {
  display: grid;
  gap: 2px;
}
.dch__ten {
  font-weight: 600;
}
.dch__trang-thai {
  justify-self: start;
  padding: 1px 8px;
  border-radius: 999px;
  font-size: 13px;
  font-weight: 600;
  background: #f1f5f9;
  color: #334155;
}
.dch__trang-thai.available {
  background: #dcfce7;
  color: #166534;
}
.dch__trang-thai.busy {
  background: #fef3c7;
  color: #92400e;
}
.dch__nhiem-vu {
  font-size: 13px;
  font-weight: 600;
  color: #92400e;
}
.dch__chi-tiet {
  font-size: 13px;
  color: rgba(42, 42, 36, 0.75);
}
.dch__goi {
  display: block;
  padding: 6px 8px 8px 32px;
  background: #fff;
  color: #1f3d2e;
  font-size: 13px;
  font-weight: 600;
  text-decoration: none;
}
.dch__thu-gon:focus-visible,
.dch__muc:focus-visible,
.dch__goi:focus-visible {
  outline: 3px solid #1f3d2e;
  outline-offset: -3px;
}

@media (max-width: 720px) {
  .dch {
    left: 8px;
    bottom: 8px;
    width: calc(100vw - 16px);
    max-height: 45vh;
    max-height: 45dvh;
    padding: 10px 12px;
  }
}
</style>
