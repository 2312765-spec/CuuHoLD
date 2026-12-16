<script setup lang="ts">
import type { FeatureCardData } from '@/types'

// Dữ liệu 3 thẻ được khai báo có kiểu (FeatureCardData) — nếu ai đó thêm 1 thẻ mới mà
// quên field nào, TypeScript báo lỗi ngay lúc code thay vì để thiếu sót lúc chạy.
const cards: FeatureCardData[] = [
  {
    num: '01 — Địa điểm',
    title: 'Tìm địa điểm & xã/phường',
    desc: 'Tìm đường, hẻm, thôn, chợ, trường, trạm y tế trong 124 xã/phường sau sáp nhập 2025 — gõ không dấu được, chạy cả khi mất mạng.',
    linkLabel: 'Mở tìm địa điểm →',
    layer: 'ranh-gioi'
  },
  {
    num: '02 — Cảnh báo',
    title: 'Cảnh báo sạt lở, chặn đường',
    desc: 'Người dân gửi báo cáo kèm ảnh chụp tại chỗ; trung tâm xác minh rồi mới đưa lên bản đồ. Đường bị chặn được tự né khi dẫn đường cứu hộ.',
    linkLabel: 'Xem cảnh báo đường →',
    layer: 'bao-cao'
  },
  {
    num: '03 — SOS',
    title: 'Gửi SOS và theo dõi đội cứu hộ',
    desc: 'Một chạm gửi toạ độ GPS tới trung tâm điều phối; đội gần nhất được phân công, bạn thấy đội đang tới theo đường bộ.',
    linkLabel: 'Mở bản đồ cứu hộ →',
    layer: 'ranh-gioi'
  }
]
</script>

<template>
  <div class="feat-grid">
    <div v-for="card in cards" :key="card.num" class="feat-card reveal" v-reveal>
      <span class="feat-num">{{ card.num }}</span>
      <h3>{{ card.title }}</h3>
      <p>{{ card.desc }}</p>
      <!-- KHÔNG dùng target="_blank": phiên đăng nhập lưu trong sessionStorage (riêng từng
           tab, xem stores/auth.store.ts) và rel="noopener" chặn trình duyệt sao chép nó
           sang tab mới — mở tab mới là mất phiên, người dùng vừa đăng nhập ở trang chủ
           xong sang bản đồ lại bị đòi đăng nhập lần nữa. Đi cùng tab thì store Pinia còn
           nguyên trong RAM, không cần khôi phục gì cả. -->
      <RouterLink class="go" :to="{ path: '/map', query: { layer: card.layer } }">
        {{ card.linkLabel }}
      </RouterLink>
    </div>
  </div>
</template>
