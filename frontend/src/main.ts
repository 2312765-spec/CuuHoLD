import { createApp } from 'vue'
import { createPinia } from 'pinia'
import App from './App.vue'
import router from './router'
import { vReveal } from './directives/reveal'
import { useToastStore } from './stores/toast'
import { useAuthStore } from './stores/auth.store'
import { xinPhienTuTabKhac } from './utils/phienGiuaTab'
import { canChoPhienTruocKhiHien } from './router/choPhien'
import { khiTrangRanh, khiBanDoDaVe } from './utils/khiTrangRanh'
import { taiTruocTileBanDo } from './utils/taiTruocTileBanDo'
import './assets/font-fallback.css' // font hệ thống đã chỉnh cỡ, dùng trong lúc font chính chưa về
import './assets/style.css'
import './composables/useTheme' // áp dụng chế độ sáng/tối đã lưu NGAY khi nạp, trước app.mount() để tránh nháy màu (F-UI-05)

const app = createApp(App)
app.use(createPinia())
app.directive('reveal', vReveal)

// Trước đây một lỗi runtime chưa bắt trong bất kỳ component nào (map, socket callback...)
// chỉ log console rồi thôi — người dùng thấy màn hình đứng im, không biết vì sao, không có
// gì để báo lại. Giờ ít nhất báo rõ bằng toast + log đủ thông tin (component, lifecycle hook)
// để debug sau này, thay vì im lặng hoàn toàn.
function baoLoiKhongBat(loi: unknown, boiCanh: string): void {
  console.error(`[Lỗi chưa bắt — ${boiCanh}]`, loi)
  try {
    useToastStore().showToast('Đã xảy ra lỗi không mong muốn. Vui lòng tải lại trang nếu ứng dụng không phản hồi.')
  } catch {
    // Pinia có thể chưa sẵn sàng ở giai đoạn cực sớm của bootstrap — đã log console ở trên rồi.
  }
}

app.config.errorHandler = (err, _instance, info) => baoLoiKhongBat(err, `component: ${info}`)
window.addEventListener('unhandledrejection', (e) => baoLoiKhongBat(e.reason, 'promise rejection'))

// Router chạy guard ngay khi app.use(router) — nên PHẢI có phiên trước bước đó, không thì tab mới
// bị đẩy về trang chủ "chưa đăng nhập" dù tab khác đang đăng nhập (CLAUDE.md Mục 15.30).
async function khoiDong(): Promise<void> {
  const auth = useAuthStore()
  // Gọi fetchMe() chỉ để xác thực lại token còn sống hay không; nếu hết hạn, interceptor 401 trong
  // services/http.ts tự đăng xuất sạch, không cần chặn app.mount() để chờ kết quả này.
  const xacThucLai = (): void => {
    auth.fetchMe().catch(() => {
      // Lỗi đã được http.ts interceptor xử lý (toast + logout nếu 401) — không cần làm gì thêm.
    })
  }

  // authStore đã tự khôi phục từ sessionStorage của CHÍNH tab này (F5). Chưa có → hỏi tab khác
  // (tối đa 300 ms). Trang chủ không chờ — xem router/choPhien.ts (NF-PERF-02).
  if (!auth.isLoggedIn) {
    const url = window.location.pathname + window.location.search + window.location.hash
    const hoi = xinPhienTuTabKhac().then((phien) => {
      if (phien) auth.nhanPhien(phien)
    })
    if (canChoPhienTruocKhiHien(router, url)) await hoi
    else void hoi.then(xacThucLai)
  }
  xacThucLai()

  app.use(router)
  app.mount('#app')
  napFontSauKhiHien()
}

// Font nạp SAU khi trang đã vẽ xong (sau sự kiện load, lúc trình duyệt rảnh) — xem
// assets/fonts.ts (NF-PERF-02). Chữ hiện ngay bằng font hệ thống rồi đổi sang font chính.
// Trang bản đồ: chờ thêm tới khi lượt tile nền đầu tiên đã có (khiTrangRanh.ts) — không thì
// ~180 KB font tranh băng thông đúng lúc tile (phần tử LCP) đang tải.
function napFontSauKhiHien(): void {
  const nap = (): void => void import('./assets/fonts')
  if (laTrangBanDo) khiBanDoDaVe(nap)
  else khiTrangRanh(nap)
}

// /map: báo trình duyệt tải TRƯỚC tile trung tâm (phần tử LCP) ngay bây giờ, không đợi chuỗi
// chunk MapView → Leaflet — xem utils/taiTruocTileBanDo.ts (NF-PERF-02).
const laTrangBanDo = window.location.pathname === '/map'
if (laTrangBanDo) taiTruocTileBanDo(window.innerWidth, window.innerHeight)

void khoiDong()