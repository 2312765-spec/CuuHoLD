// Sau khi victim gửi SOS, bản đồ phải tự zoom vào marker SOS của chính họ để dễ theo dõi
// (đội được giao tới gần sẽ hiện ngay cạnh) — không bắt người đang hoảng loạn tự tìm pin.

import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import L from 'leaflet'
import { useLeafletMap, ZOOM_THEO_DOI_SOS } from './useLeafletMap'

let container: HTMLDivElement
let map: L.Map

beforeEach(() => {
  setActivePinia(createPinia())
  container = document.createElement('div')
  document.body.appendChild(container)
  map = L.map(container).setView([11.94, 108.44], 8)
})

afterEach(() => {
  map.remove()
  container.remove()
})

describe('useLeafletMap — phongToToiSosCuaMinh', () => {
  it('zoom tới vị trí SOS ở mức theo dõi', () => {
    const lm = useLeafletMap()
    lm.mapInstance.value = map
    lm.phongToToiSosCuaMinh(11.7611, 108.4957)
    expect(map.getZoom()).toBe(ZOOM_THEO_DOI_SOS)
    expect(map.getCenter().lat).toBeCloseTo(11.7611, 4)
    expect(map.getCenter().lng).toBeCloseTo(108.4957, 4)
  })

  it('KHÔNG zoom ra nếu người dùng đang xem sâu hơn mức theo dõi', () => {
    map.setZoom(ZOOM_THEO_DOI_SOS + 2)
    const lm = useLeafletMap()
    lm.mapInstance.value = map
    lm.phongToToiSosCuaMinh(11.7611, 108.4957)
    expect(map.getZoom()).toBe(ZOOM_THEO_DOI_SOS + 2)
    expect(map.getCenter().lat).toBeCloseTo(11.7611, 4)
  })

  it('chưa có bản đồ thì bỏ qua, không ném lỗi', () => {
    const lm = useLeafletMap()
    expect(() => lm.phongToToiSosCuaMinh(11.7611, 108.4957)).not.toThrow()
  })
})

// Nạn nhân xem đường đội cứu hộ đang tới (kiểu Grab). jsdom không có layout lẫn canvas 2D nên phải giả lập tối
// thiểu như RescueMap.spec.ts: khung 800x600 + context no-op, và dùng renderer canvas (preferCanvas) vì jsdom
// không có SVG thật.
describe('useLeafletMap — capNhatTuyenDoiToiNanNhan', () => {
  const TUYEN: [number, number][] = [
    [11.9559, 108.4466],
    [11.9615, 108.45],
    [11.9669, 108.4531]
  ]
  let khung: HTMLDivElement
  let bando: L.Map

  beforeAll(() => {
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 800 })
    Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => 600 })
    const ctxGia = new Proxy({} as CanvasRenderingContext2D, {
      get: () => () => undefined,
      set: () => true
    })
    HTMLCanvasElement.prototype.getContext = (() => ctxGia) as unknown as HTMLCanvasElement['getContext']
  })

  beforeEach(() => {
    khung = document.createElement('div')
    document.body.appendChild(khung)
    bando = L.map(khung, { preferCanvas: true }).setView([11.96, 108.45], 12)
  })

  afterEach(async () => {
    // Leaflet vẽ lại canvas ở khung hình kế tiếp (requestAnimationFrame ≈ 16 ms trong jsdom). Phải chờ nó chạy XONG
    // trước khi gỡ bản đồ: gỡ trước thì khung hình đó chạy trên canvas đã mất ngữ cảnh và ném "Cannot read properties
    // of undefined" ở timer — vitest báo "Unhandled Errors" và cả lần chạy đỏ dù mọi test đều qua.
    await new Promise((r) => setTimeout(r, 40))
    vi.restoreAllMocks()
    bando.remove()
    khung.remove()
  })

  function dung() {
    const lm = useLeafletMap()
    lm.mapInstance.value = bando
    return lm
  }

  it('vẽ tuyến xanh lên bản đồ và thu khung nhìn ôm trọn cả đội lẫn nạn nhân', () => {
    const polyline = vi.spyOn(L, 'polyline')
    const fit = vi.spyOn(bando, 'fitBounds')
    const lm = dung()

    lm.capNhatTuyenDoiToiNanNhan({ geometry: TUYEN, crossesHazard: false })

    const duong = polyline.mock.results[0].value as L.Polyline
    expect(bando.hasLayer(duong)).toBe(true)
    expect((polyline.mock.calls[0][1] as L.PolylineOptions).color).toBe('#2563eb')
    expect((polyline.mock.calls[0][1] as L.PolylineOptions).dashArray).toBeUndefined()
    expect(fit).toHaveBeenCalledTimes(1)
    const khungNhin = fit.mock.calls[0][0] as L.LatLngBounds
    expect(khungNhin.contains(L.latLng(TUYEN[0]))).toBe(true)
    expect(khungNhin.contains(L.latLng(TUYEN[2]))).toBe(true)
  })

  it('tuyến buộc đi xuyên vùng cảnh báo → vẽ màu cam nét đứt để khác tuyến bình thường', () => {
    const polyline = vi.spyOn(L, 'polyline')
    const lm = dung()

    lm.capNhatTuyenDoiToiNanNhan({ geometry: TUYEN, crossesHazard: true })

    const kieu = polyline.mock.calls[0][1] as L.PolylineOptions
    expect(kieu.color).toBe('#f59e0b')
    expect(kieu.dashArray).toBeTruthy()
  })

  it('chỉ tự thu khung nhìn MỘT lần — các lần cập nhật sau (poll 20 giây) không giật bản đồ khi người dùng đang xem chỗ khác', () => {
    const polyline = vi.spyOn(L, 'polyline')
    const fit = vi.spyOn(bando, 'fitBounds')
    const lm = dung()

    lm.capNhatTuyenDoiToiNanNhan({ geometry: TUYEN, crossesHazard: false })
    const duongCu = polyline.mock.results[0].value as L.Polyline
    lm.capNhatTuyenDoiToiNanNhan({
      geometry: [[11.958, 108.448], ...TUYEN.slice(1)],
      crossesHazard: false
    })

    expect(fit).toHaveBeenCalledTimes(1)
    // tuyến cũ được thay bằng tuyến mới, không chồng lên nhau
    expect(bando.hasLayer(duongCu)).toBe(false)
    expect(bando.hasLayer(polyline.mock.results[1].value as L.Polyline)).toBe(true)
  })

  it('truyền null → xoá tuyến; lần có tuyến kế tiếp (SOS khác) lại tự thu khung nhìn', () => {
    const polyline = vi.spyOn(L, 'polyline')
    const fit = vi.spyOn(bando, 'fitBounds')
    const lm = dung()

    lm.capNhatTuyenDoiToiNanNhan({ geometry: TUYEN, crossesHazard: false })
    lm.capNhatTuyenDoiToiNanNhan(null)
    expect(bando.hasLayer(polyline.mock.results[0].value as L.Polyline)).toBe(false)

    lm.capNhatTuyenDoiToiNanNhan({ geometry: TUYEN, crossesHazard: false })
    expect(fit).toHaveBeenCalledTimes(2)
  })

  it('tuyến chưa đủ 2 điểm → không vẽ gì', () => {
    const polyline = vi.spyOn(L, 'polyline')
    const lm = dung()

    lm.capNhatTuyenDoiToiNanNhan({ geometry: [TUYEN[0]], crossesHazard: false })

    expect(polyline).not.toHaveBeenCalled()
  })

  it('chưa có bản đồ → bỏ qua, không ném lỗi', () => {
    const lm = useLeafletMap()
    expect(() =>
      lm.capNhatTuyenDoiToiNanNhan({ geometry: TUYEN, crossesHazard: false })
    ).not.toThrow()
  })
})
