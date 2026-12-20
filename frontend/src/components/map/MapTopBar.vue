<script setup lang="ts">
import { useRoute } from 'vue-router'
import { computed } from 'vue'
import type { MapLayerKey } from '@/types'
import { cacTabBanDo, lopHopLe } from '@/utils/lopBanDo'
import { useAuthStore } from '@/stores/auth.store'
import { coLichSuSos } from '@/constants/tinhNangBackend'

defineEmits<{ openAuth: [] }>()

const route = useRoute()
const authStore = useAuthStore()
// Lịch sử SOS cần GET /api/sos/mine/history — backend chưa có, ẩn nút tới khi bật cờ.
const choLichSu = coLichSuSos()

// Tab theo vai trò (utils/lopBanDo.ts): "Đội cứu hộ" chỉ cho rescuer/commander.
const tabs = computed(() => cacTabBanDo(authStore.role))

function isActive(key: MapLayerKey): boolean {
  return lopHopLe(route.query.layer, authStore.role) === key
}
</script>

<template>
  <header class="map-top">
    <RouterLink to="/" class="map-back" aria-label="Về trang chủ">
      <svg width="18" height="18" viewBox="0 0 18 18" fill="none"><path d="M11 3L5 9L11 15" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>
      <span class="brand">Bản Đồ Cứu Trợ Lâm Đồng</span>
    </RouterLink>
    <nav class="layer-tabs">
      <RouterLink
        v-for="tab in tabs"
        :key="tab.key"
        :to="{ path: '/map', query: { layer: tab.key } }"
        :class="{ active: isActive(tab.key) }"
      >
        {{ tab.label }}
      </RouterLink>
    </nav>
    <div class="map-top-right">
      <template v-if="authStore.isLoggedIn">
        <!-- Rescuer/commander lỡ quay lại /map (nút back, bookmark...) cần đường về lại
             view làm việc của mình — trước đây chỉ có tên + đăng xuất, không có lối ra. -->
        <RouterLink v-if="authStore.role === 'rescuer'" to="/rescuer" class="btn btn-ghost sos-btn">Nhiệm vụ của tôi</RouterLink>
        <RouterLink v-else-if="authStore.role === 'commander'" to="/dashboard" class="btn btn-ghost sos-btn">Bảng điều phối</RouterLink>
        <RouterLink v-else-if="authStore.role === 'victim' && choLichSu" to="/lich-su" class="btn btn-ghost sos-btn">Lịch sử SOS</RouterLink>
        <!-- F-UI-01: tên = lối vào trang hồ sơ. Màn hẹp ẩn tên (map-style.css) nên có thêm
             nút biểu tượng nhỏ thay thế, chỉ hiện ở màn hẹp. -->
        <RouterLink to="/ho-so" class="map-user" title="Hồ sơ của tôi">{{ authStore.user?.name }}</RouterLink>
        <RouterLink to="/ho-so" class="map-ho-so-icon" aria-label="Hồ sơ của tôi">👤</RouterLink>
        <button class="btn btn-ghost sos-btn" @click="authStore.logout()">Đăng xuất</button>
      </template>
      <button v-else class="btn btn-ghost sos-btn" @click="$emit('openAuth')">Đăng nhập</button>
    </div>
  </header>
</template>

<style scoped>
/* Ép thanh trên về MỘT hàng gọn, không rớt dòng (đè map-style.css qua scoped). Nhờ vậy
   chiều cao ổn định ~60px (54px trên điện thoại). Tab dài thì cuộn ngang. */
.map-top{ flex-wrap:nowrap; gap:12px; overflow:hidden; }
.map-back{ flex-shrink:0; }
.map-back .brand{ white-space:nowrap; }
.layer-tabs{ flex-wrap:nowrap; overflow-x:auto; scrollbar-width:none; -ms-overflow-style:none; }
.layer-tabs::-webkit-scrollbar{ display:none; }
.layer-tabs a{ white-space:nowrap; flex-shrink:0; }
.map-top-right{ display:flex; align-items:center; gap:8px; flex-shrink:0; }
.map-user{ text-decoration:none; }
.map-user:hover{ text-decoration:underline; }
/* Nút hồ sơ dạng biểu tượng: chỉ hiện ở màn hẹp — cùng mốc 1024px map-style.css dùng để ẩn tên. */
.map-ho-so-icon{
  display:none; place-items:center; width:36px; height:36px; flex-shrink:0;
  border-radius:50%; border:1px solid var(--line); background:#ffffff; text-decoration:none; font-size:16px;
}
.map-ho-so-icon:focus-visible, .map-user:focus-visible{ outline:3px solid var(--pine-deep); outline-offset:2px; }
@media (max-width: 1023px){
  .map-ho-so-icon{ display:grid; }
}

/* Mobile: ẩn bớt phần dài (tên trang, tên user) để mọi thứ đủ chỗ trên một hàng. */
@media (max-width: 720px){
  .map-top{ gap:10px; padding:0 14px; height:54px; }
  .map-back .brand{ display:none; }
  .map-user{ display:none; }
  /* Thứ tự: ← | tab (cuộn ngang, chiếm phần còn lại) | nút tài khoản. Trước đây map-style.css đặt
     order cho .map-top-right đứng TRƯỚC tab và tab rộng 100% → tab bị đẩy ra ngoài màn hình. */
  .map-back{ order:0; }
  .layer-tabs{ order:1; flex:1 1 auto; min-width:0; width:auto; }
  .map-top-right{ order:2; margin-left:0; }
  .layer-tabs a{ padding:6px 12px; font-size:13px; }
  .map-top-right .sos-btn{ padding:7px 12px; font-size:13px; }
  .map-ho-so-icon{ width:34px; height:34px; }
}
</style>