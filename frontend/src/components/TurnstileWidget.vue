<script setup lang="ts">
// Ô "Tôi không phải người máy" của Cloudflare Turnstile (CLAUDE.md Mục 15.36). Chỉ chặn script
// đăng ký hàng loạt — KHÔNG chứng minh người dùng giữ số điện thoại.
import { onBeforeUnmount, onMounted, ref } from 'vue'

interface TurnstileApi {
  render: (el: HTMLElement, opts: Record<string, unknown>) => string
  reset: (id: string) => void
  remove: (id: string) => void
}
type CuaSoCoTurnstile = Window & { turnstile?: TurnstileApi }

const SCRIPT_URL = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'

const props = defineProps<{ siteKey: string }>()
const emit = defineEmits<{ 'xac-minh': [token: string]; 'het-han': [] }>()

const khung = ref<HTMLElement | null>(null)
const loiTai = ref(false)
let widgetId: string | null = null

// Nạp script 1 lần cho cả trang, dù mở/đóng modal nhiều lần.
let dangNap: Promise<TurnstileApi> | null = null
function napScript(): Promise<TurnstileApi> {
  const w = window as CuaSoCoTurnstile
  if (w.turnstile) return Promise.resolve(w.turnstile)
  if (dangNap) return dangNap
  dangNap = new Promise<TurnstileApi>((resolve, reject) => {
    const s = document.createElement('script')
    s.src = SCRIPT_URL
    s.async = true
    s.onload = () => (w.turnstile ? resolve(w.turnstile) : reject(new Error('turnstile')))
    s.onerror = () => {
      dangNap = null
      s.remove()
      reject(new Error('turnstile'))
    }
    document.head.appendChild(s)
  })
  return dangNap
}

onMounted(async () => {
  try {
    const api = await napScript()
    if (!khung.value) return
    widgetId = api.render(khung.value, {
      sitekey: props.siteKey,
      language: 'vi',
      callback: (token: string) => emit('xac-minh', token),
      'expired-callback': () => emit('het-han'),
      'error-callback': () => emit('het-han')
    })
  } catch {
    loiTai.value = true
  }
})

onBeforeUnmount(() => {
  const api = (window as CuaSoCoTurnstile).turnstile
  if (api && widgetId) api.remove(widgetId)
})

// Token Turnstile chỉ dùng được 1 lần — gửi xong (kể cả lỗi) phải xin token mới.
function lamMoi(): void {
  const api = (window as CuaSoCoTurnstile).turnstile
  if (api && widgetId) api.reset(widgetId)
  emit('het-han')
}
defineExpose({ lamMoi })
</script>

<template>
  <div class="turnstile">
    <div ref="khung" />
    <p v-if="loiTai" class="turnstile-loi">
      Không tải được bước xác minh. Kiểm tra mạng rồi mở lại hộp đăng ký.
    </p>
  </div>
</template>

<style scoped>
.turnstile {
  margin: 4px 0 12px;
  min-height: 65px;
}
.turnstile-loi {
  font-size: 13px;
  color: #9a3412;
  margin: 0;
}
</style>
