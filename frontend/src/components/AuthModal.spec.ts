// Nút hiện/ẩn mật khẩu tự làm — trước đây chỉ có nút "con mắt" riêng của Edge, tự biến mất khi
// mật khẩu được trình duyệt điền sẵn hoặc ô mất focus, và Chrome/Firefox/Safari không có.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { defineComponent, type Component } from 'vue'
import { mount, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { AxiosError, type AxiosAdapter } from 'axios'
import { http } from '@/services/http'
import { useAuthStore } from '@/stores/auth.store'
import { useToastStore } from '@/stores/toast'
import AuthModal from './AuthModal.vue'

beforeEach(() => setActivePinia(createPinia()))

describe('AuthModal — hiện/ẩn mật khẩu', () => {
  it('bấm nút thì chuyển giữa ẩn và hiện, không mất chữ đã gõ', async () => {
    const w = mount(AuthModal, { props: { isOpen: true } })
    const o = () => w.find('input[autocomplete="current-password"], input[autocomplete="new-password"]')
    await o().setValue('matkhau123')
    expect(o().attributes('type')).toBe('password')

    const nut = w.find('[data-test="hien-mat-khau"]')
    expect(nut.attributes('aria-pressed')).toBe('false')
    await nut.trigger('click')
    expect(o().attributes('type')).toBe('text')
    expect(nut.attributes('aria-pressed')).toBe('true')
    expect((o().element as HTMLInputElement).value).toBe('matkhau123')

    await nut.trigger('click')
    expect(o().attributes('type')).toBe('password')
  })
})

// Tài khoản bị khoá (isActive=false) → backend trả 403 "Tài khoản đã bị khóa" (auth.service.ts).
// Đi qua http.ts THẬT (adapter giả thay mạng) để kiểm đúng câu người dùng nhìn thấy: câu tiếng
// Việt của server được giữ nguyên, KHÔNG bị thay bằng câu chung "Bạn không có quyền...".
describe('AuthModal — đăng nhập tài khoản bị khoá', () => {
  function adapterLoi(status: number, message: string): AxiosAdapter {
    return async (config) => {
      const response = { data: { statusCode: status, message }, status, statusText: '', headers: {}, config }
      throw new AxiosError('loi', 'ERR_BAD_REQUEST', config, null, response)
    }
  }

  async function dangNhapVoi(status: number, message: string) {
    http.defaults.adapter = adapterLoi(status, message)
    const w = mount(AuthModal, { props: { isOpen: true } })
    await w.find('input[type="tel"]').setValue('0900000009')
    await w.find('input[autocomplete="current-password"]').setValue('demo1234')
    await w.find('.auth-submit').trigger('click')
    await flushPromises()
    return w
  }

  it('403 → hiện đúng "Tài khoản đã bị khóa", không đăng nhập, không đóng modal', async () => {
    const w = await dangNhapVoi(403, 'Tài khoản đã bị khóa')

    expect(useToastStore().message).toBe('Tài khoản đã bị khóa')
    expect(useAuthStore().isLoggedIn).toBe(false)
    expect(w.emitted('loggedIn')).toBeUndefined()
    expect(w.emitted('close')).toBeUndefined()
    // Nút đăng nhập mở lại được để thử tài khoản khác.
    expect(w.find('.auth-submit').attributes('disabled')).toBeUndefined()
  })

  it('sai mật khẩu (401) vẫn là câu riêng, không lẫn với tài khoản bị khoá', async () => {
    await dangNhapVoi(401, 'Sai thông tin đăng nhập')
    expect(useToastStore().message).toBe('Sai thông tin đăng nhập')
  })
})

// Đăng ký: chỉ nhận số di động Việt Nam; có CAPTCHA (Cloudflare Turnstile) khi đặt
// VITE_TURNSTILE_SITE_KEY — CLAUDE.md Mục 15.36. Widget thật được thay bằng stub phát token.
describe('AuthModal — đăng ký: số di động + CAPTCHA', () => {
  let daGui: Record<string, unknown>[] = []
  beforeEach(() => {
    daGui = []
    http.defaults.adapter = async (config) => {
      daGui.push(JSON.parse(String(config.data)) as Record<string, unknown>)
      const user = { id: 'u', name: 'A', phone: '0351234567', role: 'victim' }
      return { data: { data: { accessToken: 't', refreshToken: 'r', user } }, status: 201, statusText: '', headers: {}, config }
    }
  })
  afterEach(() => vi.unstubAllEnvs())

  async function dangKy(phone: string, stubs: Record<string, Component | { template: string }> = {}) {
    const w = mount(AuthModal, { props: { isOpen: true }, global: { stubs } })
    await w.findAll('.auth-tabs button')[1].trigger('click')
    await w.find('input[type="text"]').setValue('Nguyễn Văn A')
    await w.find('input[type="tel"]').setValue(phone)
    await w.find('input[autocomplete="new-password"]').setValue('demo1234')
    await w.find('.auth-submit').trigger('click')
    await flushPromises()
    return w
  }

  it('số không phải di động Việt Nam → báo lỗi, KHÔNG gửi lên server', async () => {
    await dangKy('0212345678')
    expect(useToastStore().message).toContain('số di động')
    expect(daGui).toHaveLength(0)
  })

  it('chưa bật CAPTCHA: số hợp lệ (có khoảng trắng) → gửi số đã chuẩn hoá, không có captchaToken', async () => {
    vi.stubEnv('VITE_TURNSTILE_SITE_KEY', '')
    await dangKy('035 123 4567')
    expect(daGui).toHaveLength(1)
    expect(daGui[0].phone).toBe('0351234567')
    expect(daGui[0]).not.toHaveProperty('captchaToken')
  })

  it('bật CAPTCHA mà chưa xác minh → nhắc, KHÔNG gửi', async () => {
    vi.stubEnv('VITE_TURNSTILE_SITE_KEY', 'khoa-site')
    await dangKy('0351234567', { TurnstileWidget: { template: '<div class="ts-stub" />' } })
    expect(useToastStore().message).toContain('không phải người máy')
    expect(daGui).toHaveLength(0)
  })

  it('bật CAPTCHA, đã xác minh → gửi kèm captchaToken', async () => {
    vi.stubEnv('VITE_TURNSTILE_SITE_KEY', 'khoa-site')
    const Stub = defineComponent({
      emits: ['xac-minh'],
      mounted() { this.$emit('xac-minh', 'tok-123') },
      template: '<div class="ts-stub" />'
    })
    await dangKy('0351234567', { TurnstileWidget: Stub })
    expect(daGui).toHaveLength(1)
    expect(daGui[0].captchaToken).toBe('tok-123')
  })
})
