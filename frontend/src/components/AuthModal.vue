<script setup lang="ts">
import { ref } from 'vue'
import { isAxiosError } from 'axios'
import { useAuthStore } from '@/stores/auth.store'
import { useToastStore } from '@/stores/toast'
import { register as apiRegister } from '@/services/auth.service'
import { khoaTurnstile } from '@/constants/tinhNangBackend'
import { chuanHoaSoDienThoai, laSoDiDongVN } from '@/utils/soDienThoai'
import TurnstileWidget from './TurnstileWidget.vue'

function layThongBaoLoi(err: unknown): string | null {
  if (!isAxiosError(err)) return null
  const msg = err.response?.data?.message
  if (typeof msg === 'string') return msg
  if (Array.isArray(msg) && msg.length > 0) return msg[0]
  return null
}

const props = defineProps<{ isOpen: boolean }>()
const emit = defineEmits<{ close: []; loggedIn: [] }>()

const authStore = useAuthStore()
const toastStore = useToastStore()

const cheDo = ref<'login' | 'register'>('login')
const phone = ref('')
const password = ref('')
const name = ref('')
const dangGui = ref(false)
// Nút hiện/ẩn mật khẩu tự làm — trước đây chỉ có nút "con mắt" riêng của Edge, vốn tự biến mất
// khi trình duyệt điền sẵn mật khẩu hoặc ô đã mất focus, và Chrome/Firefox/Safari không có.
const hienMatKhau = ref(false)

// CAPTCHA chỉ ở tab Đăng ký, chỉ khi có site key (CLAUDE.md Mục 15.36). Token dùng 1 lần.
const siteKey = khoaTurnstile()
const captchaToken = ref('')
const oCaptcha = ref<InstanceType<typeof TurnstileWidget> | null>(null)

// Modal này CỐ Ý không điều hướng sau khi đăng nhập: đăng nhập chỉ làm mỗi việc đăng
// nhập, còn đi đâu là do người dùng bấm. Trước đây nó tự đẩy rescuer/commander sang
// /rescuer /dashboard ngay giây đăng nhập xong — nay trang chủ đổi nhãn nút CTA theo role
// (useCtaTheoRole.ts) nên tự nhảy trang sẽ khiến họ không bao giờ kịp thấy nút đổi. Ở lại
// đúng chỗ vừa đăng nhập cũng giúp hành vi giống nhau ở mọi nơi mở modal (trang chủ hay
// bản đồ), không phải nhớ "chỗ này nhảy, chỗ kia không".
async function dangNhap() {
  if (!phone.value || !password.value) {
    toastStore.showToast('Vui lòng nhập số điện thoại và mật khẩu.')
    return
  }
  dangGui.value = true
  try {
    const user = await authStore.login(phone.value, password.value)
    toastStore.showToast(`Xin chào ${user.name}`)
    emit('loggedIn')
    emit('close')
  } catch {
    // Interceptor http.ts đã hiện đúng toast theo lỗi thật (sai mật khẩu 401, rate-limit
    // 429, mất mạng...) — trước đây ở đây tự hiện thêm 1 toast cứng "Sai số điện thoại
    // hoặc mật khẩu" bất kể lỗi gì, nên bị rate-limit vẫn hiện lẫn thông báo sai mật khẩu
    // ngay sau, gây hiểu lầm. Không hiện gì thêm ở đây, khớp đúng quy ước mọi nơi khác
    // trong codebase (xem RescuerView.vue/DashboardView.vue/MapView.vue).
  } finally {
    dangGui.value = false
  }
}

async function dangKy() {
  if (!phone.value || !password.value || !name.value) {
    toastStore.showToast('Vui lòng điền đầy đủ thông tin.')
    return
  }
  const so = chuanHoaSoDienThoai(phone.value)
  if (!laSoDiDongVN(so)) {
    toastStore.showToast('Vui lòng nhập số di động Việt Nam 10 số (bắt đầu bằng 03, 05, 07, 08 hoặc 09).')
    return
  }
  if (password.value.length < 8) {
    toastStore.showToast('Mật khẩu tối thiểu 8 ký tự.')
    return
  }
  if (siteKey && !captchaToken.value) {
    toastStore.showToast('Vui lòng tích vào ô "Tôi không phải người máy" trước khi tạo tài khoản.')
    return
  }
  dangGui.value = true
  try {
    const res = await apiRegister({
      phone: so,
      name: name.value,
      password: password.value,
      ...(siteKey ? { captchaToken: captchaToken.value } : {})
    })
    authStore.setAuth({ accessToken: res.accessToken, refreshToken: res.refreshToken, user: res.user })
    toastStore.showToast(`Tạo tài khoản thành công. Xin chào ${res.user.name}`)
    emit('loggedIn')
    emit('close')
  } catch (err) {
    toastStore.showToast(layThongBaoLoi(err) || 'Đăng ký thất bại. Vui lòng thử lại.')
    // Token đã bị server dùng (hoặc hết hạn) — xin token mới cho lần thử sau.
    oCaptcha.value?.lamMoi()
  } finally {
    dangGui.value = false
  }
}

function guiForm() {
  if (dangGui.value) return
  if (cheDo.value === 'login') dangNhap()
  else dangKy()
}
</script>

<template>
  <div class="auth-overlay" :class="{ open: props.isOpen }" @click.self="emit('close')">
    <div class="auth-modal">
      <button class="auth-close" aria-label="Đóng" @click="emit('close')">✕</button>

      <div class="auth-brand">
        <svg class="mark" viewBox="0 0 30 30" fill="none">
          <path d="M2 22L11 8L16 16L20 10L28 22" stroke="#a8462b" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
          <circle cx="20" cy="10" r="2" fill="#1f3d2e"/>
        </svg>
        <span>Cứu Trợ Lâm Đồng</span>
      </div>

      <div class="auth-tabs">
        <button :class="{ active: cheDo === 'login' }" @click="cheDo = 'login'">Đăng nhập</button>
        <button :class="{ active: cheDo === 'register' }" @click="cheDo = 'register'">Đăng ký</button>
      </div>

      <p class="auth-sub">
        {{ cheDo === 'login' ? 'Đăng nhập để gửi yêu cầu cứu trợ hoặc điều phối.' : 'Tạo tài khoản người dân để gửi tín hiệu cứu trợ.' }}
      </p>

      <label v-if="cheDo === 'register'">Họ tên
        <input v-model="name" type="text" placeholder="Nguyễn Văn A" @keyup.enter="guiForm" />
      </label>
      <label>Tên đăng nhập
        <input v-model="phone" type="tel" inputmode="numeric" placeholder="09xxxxxxxx" @keyup.enter="guiForm" />
      </label>
      <label>Mật khẩu
        <span class="o-mat-khau">
          <input
            v-model="password"
            :type="hienMatKhau ? 'text' : 'password'"
            :autocomplete="cheDo === 'login' ? 'current-password' : 'new-password'"
            placeholder="Tối thiểu 8 ký tự"
            @keyup.enter="guiForm"
          />
          <button
            type="button"
            class="nut-hien-mk"
            data-test="hien-mat-khau"
            :aria-pressed="hienMatKhau"
            :aria-label="hienMatKhau ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'"
            @click="hienMatKhau = !hienMatKhau"
          >
            {{ hienMatKhau ? 'Ẩn' : 'Hiện' }}
          </button>
        </span>
      </label>
      <TurnstileWidget
        v-if="cheDo === 'register' && siteKey && props.isOpen"
        ref="oCaptcha"
        :site-key="siteKey"
        @xac-minh="captchaToken = $event"
        @het-han="captchaToken = ''"
      />
      <button class="btn btn-primary auth-submit" :disabled="dangGui" @click="guiForm">
        {{ dangGui ? 'Đang xử lý...' : (cheDo === 'login' ? 'Đăng nhập' : 'Tạo tài khoản') }}
      </button>
    </div>
  </div>
</template>

<style scoped>
.auth-overlay{
  position:fixed; inset:0; z-index:3000; background:rgba(20,39,32,0.5);
  display:none; align-items:center; justify-content:center; padding:20px;
  backdrop-filter:blur(3px);
}
.auth-overlay.open{ display:flex; }
.auth-modal{
  position:relative; width:100%; max-width:390px; background:#fff; border-radius:18px; color-scheme:light;
  padding:32px 28px; box-shadow:0 24px 60px rgba(0,0,0,0.3);
}
.auth-close{
  position:absolute; top:16px; right:16px; background:none; border:none;
  font-size:16px; cursor:pointer; color:var(--ink); opacity:0.5;
}
.auth-close:hover{ opacity:1; }
.auth-brand{ display:flex; align-items:center; gap:9px; margin-bottom:22px; font-family:'Fraunces Variable', 'Fraunces fallback', 'Fraunces fallback android',serif; font-weight:600; color:var(--pine-deep); }
.auth-brand .mark{ width:28px; height:28px; }
.auth-tabs{ display:flex; gap:4px; background:var(--fog-dim); border-radius:10px; padding:4px; margin-bottom:18px; }
.auth-tabs button{
  flex:1; padding:9px; border:none; background:transparent; border-radius:7px;
  font-family:'Inter Variable', 'Inter fallback', 'Inter fallback android',sans-serif; font-size:14px; font-weight:500; color:rgba(42, 42, 36, 0.75); cursor:pointer; transition:all .15s;
}
.auth-tabs button.active{ background:#fff; color:var(--pine-deep); box-shadow:0 1px 3px rgba(0,0,0,0.08); }
.auth-sub{ font-size: 14px; color:rgba(42, 42, 36, 0.75); margin-bottom:22px; }
.auth-modal label{ display:block; font-size: 14px; color:var(--ink); margin-bottom:16px; }
.auth-modal input{
  display:block; width:100%; margin-top:6px; padding:12px 14px;
  background:#faf8f2; color:#2a2a24;
  border:1px solid var(--line); border-radius:10px; font-family:'Inter Variable', 'Inter fallback', 'Inter fallback android',sans-serif; font-size: 16px;
  transition:border-color .15s ease, box-shadow .15s ease; color-scheme:light;
}
/* Ô mật khẩu + nút Hiện/Ẩn nằm gọn bên phải trong ô. */
.o-mat-khau{ position:relative; display:block; }
.o-mat-khau input{ padding-right:64px; }
.nut-hien-mk{
  position:absolute; right:6px; top:50%; transform:translateY(-50%);
  min-width:48px; min-height:36px; padding:0 10px; border:0; border-radius:8px;
  background:transparent; color:var(--pine-deep); font:600 13px/1 'Inter Variable', 'Inter fallback', 'Inter fallback android',sans-serif; cursor:pointer;
}
.nut-hien-mk:hover{ background:rgba(20,39,32,0.08); }
.nut-hien-mk:focus-visible{ outline:3px solid var(--pine-deep); outline-offset:1px; }
/* Ẩn nút "con mắt" riêng của Edge để không bị 2 nút chồng nhau. */
.o-mat-khau input::-ms-reveal, .o-mat-khau input::-ms-clear{ display:none; }
.auth-modal input::placeholder{ color:rgba(42,42,36,0.42); }
.auth-modal input:focus{
  outline:none; border-color:var(--pine-deep); box-shadow:0 0 0 3px rgba(31,61,46,0.13);
}
.auth-submit{ width:100%; justify-content:center; margin-top:6px; }
.auth-submit:disabled{ opacity:0.6; cursor:not-allowed; }
</style>