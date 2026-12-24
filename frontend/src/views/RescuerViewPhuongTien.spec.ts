// Màn hình rescuer: chọn phương tiện (ô tô / xe máy / đi bộ) cho tuyến tới nạn nhân (CLAUDE.md Mục 15.43).
// Khoá: tuyến được tải lại theo phương tiện, lựa chọn được nhớ, kết quả muộn của phương tiện cũ không đè
// kết quả mới, xe máy luôn bị gắn nhãn "ước tính", và link Google Maps dự phòng đúng chế độ.

import { mount, flushPromises, type VueWrapper } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import RescuerView from './RescuerView.vue'
import RescueMap from '@/components/map/RescueMap.vue'
import * as sosService from '@/services/sosService'
import * as rescueTeamsService from '@/services/rescueTeamsService'
import * as routingService from '@/services/routingService'
import * as hazardsService from '@/services/hazardsService'
import type { RescueTeam, RouteResult, SosListItem, SosRequest } from '@/types'

vi.mock('@/services/sosService', () => ({
  layDanhSachSos: vi.fn(),
  xemChiTietSos: vi.fn(),
  capNhatTienDo: vi.fn()
}))
vi.mock('@/services/rescueTeamsService', () => ({
  fetchRescueTeams: vi.fn(),
  capNhatViTriDoi: vi.fn(),
  capNhatPhuongTienDoi: vi.fn()
}))
vi.mock('@/services/routingService', () => ({ layTuyenDuongThat: vi.fn() }))
vi.mock('@/services/hazardsService', () => ({ layCanhBaoDangHoatDong: vi.fn() }))
vi.mock('@/composables/useSocket', async () => {
  const { ref } = await import('vue')
  return { useSocket: () => ({ isConnected: ref(false), connect: vi.fn() }) }
})
vi.mock('@/stores/auth.store', () => ({
  useAuthStore: () => ({ user: { id: 'leader-1', name: 'Trưởng đội thử' }, logout: vi.fn() })
}))

const DOI: RescueTeam = {
  id: 'team-1',
  name: 'Đội thử',
  status: 'busy',
  specialties: [],
  ward_code: '24781',
  lat: 12.0091,
  lng: 108.422,
  leader_id: 'leader-1',
  leader_name: 'Trưởng đội thử',
  leader_phone: '0900000222'
}

const SOS: SosRequest = {
  id: 'sos-1',
  victim_id: 'victim-1',
  type: 'medical',
  status: 'assigned',
  description: null,
  image_url: null,
  ward_code: '24781',
  cancel_deadline: '2026-01-01T00:03:00.000Z',
  location_estimated: false,
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
  resolved_at: null,
  lat: 11.9465,
  lng: 108.4419,
  assigned_team_id: 'team-1',
  victim_name: 'Nạn nhân thử',
  victim_phone: '0900000001'
}

const TU = { lat: 12.0091, lng: 108.422 }
const DEN = { lat: 11.9465, lng: 108.4419 }

const TUYEN_OTO: RouteResult = {
  distance_meters: 10090,
  duration_seconds: 732,
  profile: 'car',
  geometry: [[12.0091, 108.422], [11.9465, 108.4419]],
  instructions: []
}
const TUYEN_BO: RouteResult = {
  distance_meters: 2100,
  duration_seconds: 1500,
  profile: 'foot',
  geometry: [[12.0091, 108.422], [11.9465, 108.4419]],
  instructions: []
}
const TUYEN_XE_MAY: RouteResult = {
  distance_meters: 9800,
  duration_seconds: 700,
  profile: 'motorcycle',
  profile_approximate: true,
  geometry: [[12.0091, 108.422], [11.9465, 108.4419]],
  instructions: []
}

const TUYEN_THUY: RouteResult = {
  distance_meters: 5200,
  duration_seconds: 1500,
  profile: 'boat',
  profile_approximate: true,
  geometry: [[12.0, 108.42], [11.95, 108.44]],
  instructions: [{ text: 'Xuống nước tại đây. Đi theo Sông A', distance_meters: 4000, lat: 12.0, lng: 108.42 }],
  access_start_meters: 520,
  access_end_meters: 780
}

const KHOA = 'rescue.phuongTien'
const LINK_GOOGLE = 'https://www.google.com/maps/dir/?api=1&destination=11.9465,108.4419'

let baoViTri: (pos: GeolocationPosition) => void
const watchPosition = vi.fn((ok: (pos: GeolocationPosition) => void): number => {
  baoViTri = ok
  return 1
})
const clearWatch = vi.fn()

async function coViTri(lat: number, lng: number): Promise<void> {
  baoViTri({ coords: { latitude: lat, longitude: lng } } as GeolocationPosition)
  await flushPromises()
}

let wrapper: VueWrapper | null = null

async function mountManHinh(): Promise<VueWrapper> {
  vi.mocked(rescueTeamsService.fetchRescueTeams).mockResolvedValue([DOI])
  vi.mocked(sosService.layDanhSachSos).mockResolvedValue([{ id: SOS.id } as SosListItem])
  vi.mocked(sosService.xemChiTietSos).mockResolvedValue(SOS)
  vi.mocked(hazardsService.layCanhBaoDangHoatDong).mockResolvedValue([])
  wrapper = mount(RescuerView, {
    global: { plugins: [createPinia()], stubs: { RescueMap: true, RouterLink: true } }
  })
  await flushPromises()
  return wrapper
}

const nutRadio = (w: VueWrapper) => w.findAll('input[name="phuong-tien"]')
const routeThatCuaBanDo = (w: VueWrapper) => w.findComponent(RescueMap).props('routeThat')
function linkGoogle(w: VueWrapper) {
  return w.findAll('a').filter((a) => (a.attributes('href') ?? '').includes('google.com/maps'))
}

describe('RescuerView — chọn phương tiện', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()
    Object.defineProperty(navigator, 'geolocation', { configurable: true, value: { watchPosition, clearWatch } })
  })

  afterEach(() => {
    wrapper?.unmount()
    wrapper = null
  })

  it('có thanh chọn 4 phương tiện (radiogroup có tên), mặc định ô tô và tải tuyến theo ô tô', async () => {
    vi.mocked(routingService.layTuyenDuongThat).mockResolvedValue(TUYEN_OTO)
    const w = await mountManHinh()
    await coViTri(TU.lat, TU.lng)

    expect(w.get('[role="radiogroup"]').attributes('aria-label')).toBe('Phương tiện di chuyển')
    const radios = nutRadio(w)
    expect(radios.map((r) => r.attributes('value'))).toEqual(['car', 'motorcycle', 'foot', 'boat'])
    expect((radios[0].element as HTMLInputElement).checked).toBe(true)
    expect(w.get('[role="radiogroup"]').text()).toMatch(/Ô tô.*Xe máy.*Đi bộ.*Đường biển/)
    expect(routingService.layTuyenDuongThat).toHaveBeenCalledWith(TU, DEN, 'car')
  })

  it('chọn Đi bộ → xoá tuyến cũ ngay, tải lại tuyến đi bộ và nhớ lựa chọn', async () => {
    vi.mocked(routingService.layTuyenDuongThat).mockResolvedValueOnce(TUYEN_OTO)
    const w = await mountManHinh()
    await coViTri(TU.lat, TU.lng)
    expect(routeThatCuaBanDo(w)).toEqual(TUYEN_OTO)

    vi.mocked(routingService.layTuyenDuongThat).mockReturnValueOnce(new Promise(() => undefined))
    await nutRadio(w)[2].setValue(true)
    await flushPromises()

    expect(routingService.layTuyenDuongThat).toHaveBeenLastCalledWith(TU, DEN, 'foot')
    expect(routeThatCuaBanDo(w)).toBeNull() // không để đường ô tô cũ nằm lại trong lúc chờ đường đi bộ
    expect(localStorage.getItem(KHOA)).toBe('foot')
  })

  it('nhớ lựa chọn lần trước khi mở lại màn hình', async () => {
    localStorage.setItem(KHOA, 'motorcycle')
    vi.mocked(routingService.layTuyenDuongThat).mockResolvedValue(TUYEN_XE_MAY)
    const w = await mountManHinh()
    await coViTri(TU.lat, TU.lng)

    expect((nutRadio(w)[1].element as HTMLInputElement).checked).toBe(true)
    expect(routingService.layTuyenDuongThat).toHaveBeenCalledWith(TU, DEN, 'motorcycle')
  })

  it('giá trị lưu bị hỏng/lạ → quay về ô tô, không gửi giá trị lạ cho backend', async () => {
    localStorage.setItem(KHOA, '../../x')
    vi.mocked(routingService.layTuyenDuongThat).mockResolvedValue(TUYEN_OTO)
    const w = await mountManHinh()
    await coViTri(TU.lat, TU.lng)

    expect((nutRadio(w)[0].element as HTMLInputElement).checked).toBe(true)
    expect(routingService.layTuyenDuongThat).toHaveBeenCalledWith(TU, DEN, 'car')
  })

  it('kết quả MUỘN của phương tiện cũ không đè lên tuyến của phương tiện vừa chọn', async () => {
    let traOto: (r: RouteResult) => void = () => undefined
    vi.mocked(routingService.layTuyenDuongThat).mockImplementationOnce(
      () => new Promise<RouteResult>((res) => (traOto = res))
    )
    const w = await mountManHinh()
    await coViTri(TU.lat, TU.lng) // yêu cầu ô tô đang treo

    vi.mocked(routingService.layTuyenDuongThat).mockResolvedValueOnce(TUYEN_BO)
    await nutRadio(w)[2].setValue(true)
    await flushPromises()
    expect(routeThatCuaBanDo(w)).toEqual(TUYEN_BO)

    traOto(TUYEN_OTO) // phản hồi ô tô về sau cùng
    await flushPromises()

    expect(routeThatCuaBanDo(w)).toEqual(TUYEN_BO)
  })

  it('đi bộ: thẻ nhiệm vụ ghi "đi bộ" + thời gian của tuyến thật', async () => {
    localStorage.setItem(KHOA, 'foot')
    vi.mocked(routingService.layTuyenDuongThat).mockResolvedValue(TUYEN_BO)
    const w = await mountManHinh()
    await coViTri(TU.lat, TU.lng)

    expect(w.get('.sos-card').text()).toContain('≈ 2.1 km đi bộ · ~25 phút')
    expect(w.get('.map-hint').text()).toContain('đi bộ')
  })

  it('xe máy có tuyến xe máy thật (Valhalla): không ghi "ước tính"', async () => {
    localStorage.setItem(KHOA, 'motorcycle')
    const { profile_approximate: _boQua, ...tuyenThat } = TUYEN_XE_MAY
    vi.mocked(routingService.layTuyenDuongThat).mockResolvedValue(tuyenThat)
    const w = await mountManHinh()
    await coViTri(TU.lat, TU.lng)

    expect(w.get('.sos-card').text()).toContain('đi xe máy')
    expect(w.get('.sos-card').text()).not.toContain('ước tính')
    expect(w.get('.map-hint').text()).not.toContain('cao tốc')
  })

  it('xe máy khi máy chủ chỉ có tuyến xấp xỉ: nói rõ là ước tính (đường ô tô tránh cao tốc)', async () => {
    localStorage.setItem(KHOA, 'motorcycle')
    vi.mocked(routingService.layTuyenDuongThat).mockResolvedValue(TUYEN_XE_MAY)
    const w = await mountManHinh()
    await coViTri(TU.lat, TU.lng)

    expect(w.get('.sos-card').text()).toContain('xe máy (ước tính)')
    const hint = w.get('.map-hint').text()
    expect(hint).toContain('ước tính')
    expect(hint).toContain('cao tốc')
  })

  it('xuồng: ghi "đường thuỷ (ước tính)", nói rõ quãng khiêng xuồng/lên bờ và điều bản đồ KHÔNG biết; không lẫn ghi chú xe máy', async () => {
    localStorage.setItem(KHOA, 'boat')
    vi.mocked(routingService.layTuyenDuongThat).mockResolvedValue(TUYEN_THUY)
    const w = await mountManHinh()
    await coViTri(TU.lat, TU.lng)

    expect(routingService.layTuyenDuongThat).toHaveBeenCalledWith(TU, DEN, 'boat')
    expect(w.get('.sos-card').text()).toContain('≈ 5.2 km đường biển (ước tính) · ~25 phút')
    const hint = w.get('.map-hint').text()
    expect(hint).toContain('520 m')
    expect(hint).toContain('780 m')
    expect(hint).toContain('mực nước')
    expect(hint).toContain('đường biển')
    expect(hint.toLowerCase()).not.toContain('xuồng')
    expect(hint).not.toContain('cao tốc')
    expect(hint).not.toContain('đường bộ')
  })

  it('xuồng mà không có đường thuỷ: nói đúng lý do + bảo đổi phương tiện, KHÔNG mời mở Google Maps (chỉ có đường bộ)', async () => {
    localStorage.setItem(KHOA, 'boat')
    vi.mocked(routingService.layTuyenDuongThat).mockResolvedValue(null)
    const w = await mountManHinh()
    await coViTri(TU.lat, TU.lng)

    const hint = w.get('.map-hint').text()
    expect(hint).toContain('Không tìm được đường biển')
    expect(hint).toContain('chọn phương tiện khác')
    expect(linkGoogle(w)).toHaveLength(0)
  })

  it('xuồng: đọc chỉ dẫn từ xa hơn đường bộ (sông rộng, xuồng hiếm khi chạy đúng tim sông)', async () => {
    const doc = vi.fn()
    vi.stubGlobal('speechSynthesis', { speak: doc, getVoices: () => [], cancel: vi.fn() })
    vi.stubGlobal('SpeechSynthesisUtterance', class { constructor(public text: string) {} })
    localStorage.setItem(KHOA, 'boat')
    vi.mocked(routingService.layTuyenDuongThat).mockResolvedValue(TUYEN_THUY)
    await mountManHinh()
    await coViTri(TU.lat, TU.lng)
    expect(doc).not.toHaveBeenCalled()

    await coViTri(12.0011, 108.42) // cách điểm xuống nước ~122 m
    expect(doc).toHaveBeenCalledTimes(1)
    expect((doc.mock.calls[0][0] as { text: string }).text).toContain('Xuống nước tại đây')
    vi.unstubAllGlobals()
  })

  it('ô tô: không có ghi chú "ước tính" thừa', async () => {
    vi.mocked(routingService.layTuyenDuongThat).mockResolvedValue(TUYEN_OTO)
    const w = await mountManHinh()
    await coViTri(TU.lat, TU.lng)

    expect(w.get('.sos-card').text()).toContain('≈ 10.1 km theo đường ô tô · ~12 phút')
    expect(w.get('.map-hint').text()).not.toContain('cao tốc')
  })

  it('không có tuyến thật: ETA đường chim bay dùng tốc độ của phương tiện (đi bộ 5 km/h), không phải 40 km/h', async () => {
    localStorage.setItem(KHOA, 'foot')
    vi.mocked(routingService.layTuyenDuongThat).mockResolvedValue(null)
    const w = await mountManHinh()
    await coViTri(TU.lat, TU.lng)

    const card = w.get('.sos-card').text()
    expect(card).toContain('đường chim bay')
    expect(card).toContain('ước tính 5 km/h')
    expect(card).not.toContain('40 km/h')
  })

  it('link Google Maps dự phòng đúng chế độ: ô tô giữ nguyên, xe máy two-wheeler, đi bộ walking', async () => {
    vi.mocked(routingService.layTuyenDuongThat).mockResolvedValue(null)
    const w = await mountManHinh()
    await coViTri(TU.lat, TU.lng)
    expect(linkGoogle(w)[0].attributes('href')).toBe(LINK_GOOGLE)

    await nutRadio(w)[1].setValue(true)
    await flushPromises()
    expect(linkGoogle(w)[0].attributes('href')).toBe(`${LINK_GOOGLE}&travelmode=two-wheeler`)

    await nutRadio(w)[2].setValue(true)
    await flushPromises()
    expect(linkGoogle(w)[0].attributes('href')).toBe(`${LINK_GOOGLE}&travelmode=walking`)
  })
})

// Phương tiện của đội LƯU TRÊN SERVER (CLAUDE.md Mục 15.44): server là nguồn đúng — chọn đội tự động và đường nạn nhân
// xem đều dựa vào nó. Bộ chọn phải hiện cả khi chưa có nhiệm vụ (lúc nhận SOS đội đang rảnh, phải đặt từ trước).
describe('RescuerView — phương tiện của đội lưu trên server', () => {
  async function mountVoi(doi: RescueTeam, coNhiemVu = true): Promise<VueWrapper> {
    vi.mocked(rescueTeamsService.fetchRescueTeams).mockResolvedValue([doi])
    vi.mocked(sosService.layDanhSachSos).mockResolvedValue(coNhiemVu ? [{ id: SOS.id } as SosListItem] : [])
    vi.mocked(sosService.xemChiTietSos).mockResolvedValue(SOS)
    vi.mocked(hazardsService.layCanhBaoDangHoatDong).mockResolvedValue([])
    vi.mocked(routingService.layTuyenDuongThat).mockResolvedValue(TUYEN_OTO)
    wrapper = mount(RescuerView, {
      global: { plugins: [createPinia()], stubs: { RescueMap: true, RouterLink: true } }
    })
    await flushPromises()
    return wrapper
  }
  const luu = () => vi.mocked(rescueTeamsService.capNhatPhuongTienDoi)

  beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()
    Object.defineProperty(navigator, 'geolocation', { configurable: true, value: { watchPosition, clearWatch } })
    luu().mockResolvedValue({ teamId: 'team-1', vehicle: 'car', updatedAt: '2026-12-20T10:00:00.000Z' })
  })
  afterEach(() => {
    wrapper?.unmount()
    wrapper = null
  })

  it('mở màn hình: lấy phương tiện đã lưu trên server cho bộ chọn và tải tuyến theo đó, KHÔNG lưu ngược lên server', async () => {
    const w = await mountVoi({ ...DOI, vehicle: 'foot' })
    await coViTri(TU.lat, TU.lng)

    expect((nutRadio(w)[2].element as HTMLInputElement).checked).toBe(true)
    expect(routingService.layTuyenDuongThat).toHaveBeenCalledWith(TU, DEN, 'foot')
    expect(luu()).not.toHaveBeenCalled()
  })

  it('server thắng giá trị nhớ trên máy (phiên bản cũ chỉ nhớ cục bộ, không ảnh hưởng chọn đội)', async () => {
    localStorage.setItem(KHOA, 'foot')
    const w = await mountVoi({ ...DOI, vehicle: 'motorcycle' })

    expect((nutRadio(w)[1].element as HTMLInputElement).checked).toBe(true)
    expect(luu()).not.toHaveBeenCalled()
  })

  it('đổi phương tiện → lưu lên server cho ĐÚNG đội của mình', async () => {
    const w = await mountVoi({ ...DOI, vehicle: 'car' })
    await nutRadio(w)[1].setValue(true)
    await flushPromises()

    expect(luu()).toHaveBeenCalledTimes(1)
    expect(luu()).toHaveBeenCalledWith('team-1', 'motorcycle')
  })

  it('lưu lỗi → trả bộ chọn về phương tiện đang lưu trên server (không để giao diện lệch với hệ thống)', async () => {
    luu().mockRejectedValueOnce(new Error('mạng lỗi'))
    const w = await mountVoi({ ...DOI, vehicle: 'car' })

    await nutRadio(w)[2].setValue(true)
    await flushPromises()

    expect((nutRadio(w)[0].element as HTMLInputElement).checked).toBe(true)
    expect(localStorage.getItem(KHOA)).toBe('car')
  })

  it('đổi nhanh A → B → C, lần lưu đầu lỗi muộn → KHÔNG kéo bộ chọn lùi khỏi C', async () => {
    let tuChoi: (e: Error) => void = () => undefined
    luu().mockImplementationOnce(() => new Promise((_ok, no) => (tuChoi = no)))
    const w = await mountVoi({ ...DOI, vehicle: 'car' })

    await nutRadio(w)[1].setValue(true) // B: yêu cầu lưu đang treo
    await nutRadio(w)[2].setValue(true) // C
    await flushPromises()
    tuChoi(new Error('muộn'))
    await flushPromises()

    expect((nutRadio(w)[2].element as HTMLInputElement).checked).toBe(true)
    expect(luu()).toHaveBeenLastCalledWith('team-1', 'foot')
  })

  it('backend cũ chưa có cột vehicle (không trả field này) → vẫn đổi được tuyến nhưng KHÔNG gọi API lưu', async () => {
    const w = await mountVoi(DOI)
    await coViTri(TU.lat, TU.lng)

    await nutRadio(w)[2].setValue(true)
    await flushPromises()

    expect(routingService.layTuyenDuongThat).toHaveBeenLastCalledWith(TU, DEN, 'foot')
    expect(luu()).not.toHaveBeenCalled()
  })

  it('chưa có nhiệm vụ nào vẫn hiện bộ chọn để đặt phương tiện trước khi nhận SOS', async () => {
    const w = await mountVoi({ ...DOI, vehicle: 'car' }, false)

    expect(w.text()).toContain('Chưa có nhiệm vụ nào được phân công')
    expect(nutRadio(w)).toHaveLength(4)

    await nutRadio(w)[1].setValue(true)
    await flushPromises()
    expect(luu()).toHaveBeenCalledWith('team-1', 'motorcycle')
  })
})
