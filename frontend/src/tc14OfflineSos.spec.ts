// TC-14 (SRS Chương 7) — "Tắt mạng, gửi SOS → lưu IndexedDB, tự gửi khi có mạng".
// Chạy nguyên chuỗi THẬT: services/http.ts (axios + interceptor gắn token) → sosService.guiSos
// → stores/offlineQueue → utils/offlineQueue trên IndexedDB (fake-indexeddb, cùng API trình
// duyệt). Chỉ thay "mạng" bằng adapter axios giả, và trạng thái online/offline bằng
// navigator.onLine + sự kiện 'online'/'offline' như trình duyệt bắn ra.
// Điều kiện "lỗi mất mạng → đưa vào hàng đợi" là cùng điều kiện MapView.vue guiSosVoiViTri()
// dùng (isAxiosError && !err.response). Mount cả MapView (Leaflet, GPS) không làm ở đây.
import 'fake-indexeddb/auto'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { AxiosError, isAxiosError, type AxiosAdapter, type InternalAxiosRequestConfig } from 'axios'
import { http } from '@/services/http'
import { guiSos } from '@/services/sosService'
import { useOfflineQueueStore } from '@/stores/offlineQueue'
import { useAuthStore } from '@/stores/auth.store'
import {
  layToanBoHangDoiSos,
  xoaKhoiHangDoiSos,
  layPhienDongBo
} from '@/utils/offlineQueue'
import type { User } from '@/types/auth'
import type { CreateSosResult } from '@/types'

const SOS = { lat: 11.9465, lng: 108.4419, type: 'flood' as const, description: 'Nước lên nhanh', locationEstimated: false }

let online = true
const adapterGoc = http.defaults.adapter
const daGui: InternalAxiosRequestConfig[] = []

// Mạng giả: mất mạng → AxiosError không có response (y như trình duyệt báo "Network Error");
// có mạng → server trả 201.
const mangGia: AxiosAdapter = async (config) => {
  if (!online) throw new AxiosError('Network Error', AxiosError.ERR_NETWORK, config)
  daGui.push(config)
  const ketQua: CreateSosResult = {
    id: 'sos-' + daGui.length,
    type: 'flood',
    status: 'pending',
    ward_code: '24781',
    created_at: new Date().toISOString(),
    cancel_deadline: new Date(Date.now() + 180_000).toISOString(),
    location_estimated: false
  } as CreateSosResult
  return { data: { success: true, data: ketQua }, status: 201, statusText: 'Created', headers: {}, config }
}

function datMang(coMang: boolean): void {
  online = coMang
  window.dispatchEvent(new Event(coMang ? 'online' : 'offline'))
}

const cho = () => new Promise((r) => setTimeout(r, 20))

function dangNhap(id: string): void {
  const user: User = {
    id,
    phone: '0900000001',
    name: 'Nạn nhân ' + id,
    role: 'victim',
    wardCode: '24781',
    isActive: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z'
  }
  useAuthStore().setAuth({ accessToken: 'token-' + id, refreshToken: 'r', user })
}

// Đúng luồng MapView.vue: thử gửi; lỗi MẤT MẠNG thì lưu hàng đợi, lỗi khác thì ném lại.
async function bamGuiSos(): Promise<'da-gui' | 'da-luu'> {
  try {
    await guiSos(SOS)
    return 'da-gui'
  } catch (err) {
    if (isAxiosError(err) && !err.response) {
      await useOfflineQueueStore().themSosVaoHangDoi({ localId: crypto.randomUUID(), ...SOS, taoLuc: new Date().toISOString() })
      return 'da-luu'
    }
    throw err
  }
}

describe('TC-14 — SOS lúc mất mạng: lưu IndexedDB, tự gửi khi có mạng', () => {
  let donDep: () => void = () => {}

  beforeEach(async () => {
    setActivePinia(createPinia())
    http.defaults.adapter = mangGia
    daGui.length = 0
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => online })
    for (const s of await layToanBoHangDoiSos()) await xoaKhoiHangDoiSos(s.localId)
    dangNhap('victim-A')
  })

  afterEach(() => {
    donDep()
    http.defaults.adapter = adapterGoc
    online = true
  })

  it('mất mạng → SOS nằm trong IndexedDB; có mạng lại → tự POST /sos đúng nội dung, hàng đợi trống', async () => {
    datMang(false)
    const daNhan: CreateSosResult[] = []
    const store = useOfflineQueueStore()
    donDep = store.khoiTao(() => {}, (ketQua) => daNhan.push(ketQua))

    expect(await bamGuiSos()).toBe('da-luu')
    expect(daGui).toHaveLength(0)

    const trongDb = await layToanBoHangDoiSos()
    expect(trongDb).toHaveLength(1)
    expect(trongDb[0]).toMatchObject({ ...SOS, victimId: 'victim-A' })
    expect(store.soLuongSosChoGui).toBe(1)
    // Phiên để service worker gửi nền (F-PWA-02) cũng đã được lưu.
    expect(await layPhienDongBo('victim-A')).toMatchObject({ accessToken: 'token-victim-A' })

    datMang(true)
    // Chờ lượt gửi chạy TRỌN (xoá mục → cập nhật bộ đếm → xoá phiên), không chỉ bước đầu.
    await vi.waitFor(async () => {
      expect(await layToanBoHangDoiSos()).toHaveLength(0)
      expect(store.soLuongSosChoGui).toBe(0)
      expect(await layPhienDongBo('victim-A')).toBeUndefined()
    })

    expect(daGui).toHaveLength(1)
    expect(daGui[0].method).toBe('post')
    expect(daGui[0].url).toBe('/sos')
    expect(daGui[0].headers.Authorization).toBe('Bearer token-victim-A')
    // Body đúng như lúc bấm gửi; không mang localId/taoLuc/victimId (backend chặn field lạ → 400).
    expect(JSON.parse(daGui[0].data as string)).toEqual(SOS)
    expect(daNhan.map((k) => k.id)).toEqual(['sos-1'])
  })

  it('mở lại app khi ĐÃ có mạng (không có sự kiện online) vẫn tự gửi hàng đợi cũ', async () => {
    datMang(false)
    await bamGuiSos()
    datMang(true)
    // Phiên mới: chưa từng có sự kiện 'online', chỉ có khoiTao() lúc mount.
    setActivePinia(createPinia())
    dangNhap('victim-A')
    donDep = useOfflineQueueStore().khoiTao(() => {}, () => {})
    await vi.waitFor(async () => expect(await layToanBoHangDoiSos()).toHaveLength(0))
    expect(daGui).toHaveLength(1)
  })

  it('có mạng lại nhưng gửi vẫn lỗi mạng → giữ nguyên trong hàng đợi, lần sau gửi được', async () => {
    datMang(false)
    donDep = useOfflineQueueStore().khoiTao(() => {}, () => {})
    await bamGuiSos()

    // Sự kiện 'online' tới nhưng request vẫn rớt (sóng chập chờn).
    window.dispatchEvent(new Event('online'))
    await cho()
    expect(await layToanBoHangDoiSos()).toHaveLength(1)
    expect(daGui).toHaveLength(0)

    datMang(true)
    await vi.waitFor(async () => expect(await layToanBoHangDoiSos()).toHaveLength(0))
    expect(daGui).toHaveLength(1)
  })

  it('có mạng khi bấm gửi → gửi thẳng, không đụng IndexedDB', async () => {
    datMang(true)
    expect(await bamGuiSos()).toBe('da-gui')
    expect(daGui).toHaveLength(1)
    expect(await layToanBoHangDoiSos()).toHaveLength(0)
  })

  it('SOS của victim A không bị gửi dưới tên victim B đăng nhập sau trên cùng máy', async () => {
    datMang(false)
    await bamGuiSos()
    useAuthStore().logout()
    setActivePinia(createPinia())
    dangNhap('victim-B')
    // B cũng lưu 1 SOS lúc mất mạng (mô tả khác để phân biệt).
    await useOfflineQueueStore().themSosVaoHangDoi({
      localId: 'cua-B',
      ...SOS,
      description: 'SOS của B',
      taoLuc: new Date().toISOString()
    })
    datMang(true)
    donDep = useOfflineQueueStore().khoiTao(() => {}, () => {})
    // Chờ tới khi SOS của B đã gửi xong — lượt quét đã chạy trọn, không phải kiểm quá sớm.
    await vi.waitFor(async () =>
      expect((await layToanBoHangDoiSos()).some((s) => s.localId === 'cua-B')).toBe(false)
    )
    expect(daGui.map((c) => (JSON.parse(c.data as string) as { description: string }).description)).toEqual([
      'SOS của B'
    ])
    expect(daGui[0].headers.Authorization).toBe('Bearer token-victim-B')
    const conLai = await layToanBoHangDoiSos()
    expect(conLai).toHaveLength(1)
    expect(conLai[0].victimId).toBe('victim-A')
  })
})
