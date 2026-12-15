// TC-15 (SRS Chương 7, bản 1.1): token hết hạn GIỮA phiên → API trả 401 → app đăng xuất sạch
// và báo đăng nhập lại (không tự gia hạn — xem ghi chú SRS 3.1.2). Đi qua http.ts THẬT, chỉ thay
// mạng bằng adapter axios giả.
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { AxiosError, type AxiosAdapter } from 'axios'
import { http } from './http'
import { useAuthStore } from '@/stores/auth.store'
import { useToastStore } from '@/stores/toast'
import type { User } from '@/types/auth'

const adapterGoc = http.defaults.adapter
let tokenDaGui: string | undefined

const tra401: AxiosAdapter = async (config) => {
  tokenDaGui = String(config.headers.Authorization ?? '')
  const response = {
    data: { statusCode: 401, message: 'Unauthorized' },
    status: 401,
    statusText: '',
    headers: {},
    config
  }
  throw new AxiosError('401', 'ERR_BAD_REQUEST', config, null, response)
}

function dangNhap(): void {
  const user: User = {
    id: 'v1',
    phone: '0900000001',
    name: 'Nạn nhân',
    role: 'victim',
    wardCode: '24781',
    isActive: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z'
  }
  useAuthStore().setAuth({ accessToken: 'token-het-han', refreshToken: 'r', user })
}

describe('TC-15 — token hết hạn', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    http.defaults.adapter = tra401
    tokenDaGui = undefined
  })
  afterEach(() => {
    http.defaults.adapter = adapterGoc
  })

  it('đang đăng nhập, API trả 401 → đăng xuất, xoá token, báo đăng nhập lại', async () => {
    dangNhap()
    await expect(http.get('/sos/mine/active')).rejects.toBeInstanceOf(AxiosError)
    expect(tokenDaGui).toBe('Bearer token-het-han')
    const auth = useAuthStore()
    expect(auth.isLoggedIn).toBe(false)
    expect(auth.accessToken).toBeFalsy()
    expect(useToastStore().message).toContain('Phiên đăng nhập đã hết hạn')
  })

  it('chưa đăng nhập (VD sai mật khẩu lúc đăng nhập) → 401 KHÔNG bị hiểu nhầm là hết phiên', async () => {
    await expect(http.post('/auth/login', {})).rejects.toBeInstanceOf(AxiosError)
    expect(useToastStore().message ?? '').not.toContain('Phiên đăng nhập đã hết hạn')
  })
})
