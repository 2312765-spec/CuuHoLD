// Ô "Tìm địa điểm" ở tab Địa điểm trên /map: gõ tới đâu gợi ý tới đó từ file trên máy (xã/phường +
// địa điểm có tên), chọn địa điểm → bay tới + đặt 1 chấm marker; không thấy thì (đã đăng nhập) hỏi
// máy chủ làm dự phòng.
import { describe, it, expect, vi, beforeAll, afterAll, afterEach, beforeEach } from 'vitest'
import { mount, flushPromises, type VueWrapper } from '@vue/test-utils'
import L from 'leaflet'

const timDiaDiemMayChu = vi.fn()
vi.mock('@/services/diaDiemService', () => ({
  timDiaDiemMayChu: (...a: unknown[]) => timDiaDiemMayChu(...a)
}))

import TimDiaDiem from './TimDiaDiem.vue'

const WARDS = {
  features: [
    {
      properties: { ma_xa: '24781', ten_xa: 'Xuân Hương - Đà Lạt', loai: 'Phường' },
      geometry: { type: 'Polygon', coordinates: [[[108.4, 11.9], [108.5, 12.0], [108.4, 11.9]]] }
    }
  ]
}
const PLACES = {
  v: 1,
  loai: ['duong', 'thon', 'yte', 'truong', 'cho', 'co-quan', 'du-lich', 'ton-giao', 'khac'],
  d: [
    ['Chợ Đà Lạt', 11.94352, 108.43721, 4, '24781'],
    ['Hẻm 119 Đường Trần Hưng Đạo', 11.93, 108.44, 0, '24781']
  ]
}

let map: L.Map
let w: VueWrapper | null = null

beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 800 })
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => 600 })
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const body = url.includes('places') ? PLACES : WARDS
      return new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } })
    })
  )
})
afterAll(() => vi.unstubAllGlobals())
beforeEach(() => timDiaDiemMayChu.mockReset())
afterEach(() => {
  w?.unmount()
  w = null
  map?.remove()
  document.body.innerHTML = ''
})

async function gan(dangNhap = true) {
  const el = document.createElement('div')
  document.body.appendChild(el)
  map = L.map(el).setView([11.9, 108.4], 8)
  w = mount(TimDiaDiem, { props: { map, dangNhap }, attachTo: document.body })
  // Danh sách xã tải lúc trang rảnh (jsdom: sau 200 ms).
  await new Promise((r) => setTimeout(r, 250))
  await flushPromises()
}

const q = <T extends Element>(s: string) => document.querySelector<T>(s)
const ketQua = () => [...document.querySelectorAll<HTMLButtonElement>('.tim-dd__ds button')]
const cacCham = () => {
  const ds: L.Marker[] = []
  map.eachLayer((l) => {
    if (l instanceof L.Marker && (l.options.icon?.options.className ?? '').includes('tim-dd-cham')) ds.push(l)
  })
  return ds
}

async function moVaGo(chu: string) {
  q<HTMLButtonElement>('.tim-dd__nut')!.click()
  await flushPromises()
  const o = q<HTMLInputElement>('.tim-dd__o')!
  o.value = chu
  o.dispatchEvent(new Event('input'))
  await flushPromises()
}

describe('TimDiaDiem', () => {
  it('nằm trong khung control của Leaflet', async () => {
    await gan()
    expect(q('.tim-dd__nut')!.closest('.leaflet-control')).not.toBeNull()
  })

  it('gõ không dấu → gợi ý xã + địa điểm; chọn địa điểm → bay tới và đặt đúng 1 chấm', async () => {
    await gan()
    const bay = vi.spyOn(map, 'flyTo').mockReturnValue(map)
    await moVaGo('da lat')
    const chu = ketQua().map((b) => b.textContent ?? '')
    expect(chu[0]).toContain('Phường Xuân Hương - Đà Lạt')
    expect(chu.some((c) => c.includes('Chợ Đà Lạt'))).toBe(true)

    ketQua().find((b) => b.textContent?.includes('Chợ Đà Lạt'))!.click()
    await flushPromises()
    expect(bay).toHaveBeenCalledWith([11.94352, 108.43721], 17, expect.anything())
    expect(cacCham()).toHaveLength(1)
    expect(cacCham()[0].getLatLng()).toMatchObject({ lat: 11.94352, lng: 108.43721 })
    expect(cacCham()[0].getTooltip()?.getContent()).toBe('Chợ Đà Lạt')
    expect(q('.tim-dd__bang')).toBeNull()

    // Chọn địa điểm khác → vẫn chỉ 1 chấm; nút ✕ xoá chấm.
    await moVaGo('hem 119')
    ketQua()[0].click()
    await flushPromises()
    expect(cacCham()).toHaveLength(1)
    expect(cacCham()[0].getLatLng().lat).toBe(11.93)
    q<HTMLButtonElement>('.tim-dd__xoa')!.click()
    await flushPromises()
    expect(cacCham()).toHaveLength(0)
  })

  it('chọn xã/phường → bay tới khung xã, không đặt chấm', async () => {
    await gan()
    const bay = vi.spyOn(map, 'flyToBounds').mockReturnValue(map)
    await moVaGo('xuan huong')
    ketQua()[0].click()
    await flushPromises()
    expect(bay).toHaveBeenCalled()
    expect(cacCham()).toHaveLength(0)
  })

  it('trên máy không có → (đã đăng nhập) "Tìm rộng hơn" hỏi máy chủ, chọn kết quả → đặt chấm', async () => {
    await gan()
    vi.spyOn(map, 'flyTo').mockReturnValue(map)
    timDiaDiemMayChu.mockResolvedValueOnce([
      { ten: 'Thác Datanla', lat: 11.9, lng: 108.45, maXa: '24781', loai: 'khac' }
    ])
    await moVaGo('thac datanla')
    expect(ketQua()).toHaveLength(0)
    q<HTMLButtonElement>('.tim-dd__rong-hon')!.click()
    await flushPromises()
    expect(timDiaDiemMayChu).toHaveBeenCalledWith('thac datanla')
    ketQua()[0].click()
    await flushPromises()
    expect(cacCham()[0].getTooltip()?.getContent()).toBe('Thác Datanla')
  })

  it('Enter khi không có gợi ý cũng hỏi máy chủ; máy chủ lỗi → báo lỗi', async () => {
    await gan()
    timDiaDiemMayChu.mockResolvedValueOnce(null)
    await moVaGo('thac datanla')
    q('.tim-dd__o')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))
    await flushPromises()
    expect(timDiaDiemMayChu).toHaveBeenCalledTimes(1)
    expect(q('.tim-dd__thong-bao')!.textContent).toContain('Không tìm được lúc này')
  })

  it('chưa đăng nhập → không hỏi máy chủ, gợi ý đăng nhập', async () => {
    await gan(false)
    await moVaGo('thac datanla')
    expect(q('.tim-dd__rong-hon')).toBeNull()
    q('.tim-dd__o')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))
    await flushPromises()
    expect(timDiaDiemMayChu).not.toHaveBeenCalled()
    expect(q('.tim-dd__thong-bao')!.textContent).toContain('Đăng nhập')
  })
})
