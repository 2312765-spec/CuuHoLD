// Phép tính tile trung tâm phải khớp ĐÚNG cái Leaflet sẽ mở (fitBounds(KHUNG_TINH, padding 30)) —
// lệch thì preload tải nhầm tile, vừa phí băng thông vừa không giúp gì cho LCP.
import { describe, it, expect, afterEach } from 'vitest'
import L from 'leaflet'
import { KHUNG_TINH } from './khungTinh'
import { tileTrungTamKhungTinh, khungNhinBanDoMo } from './taiTruocTileBanDo'

let el: HTMLDivElement | null = null
afterEach(() => el?.remove())

function moBanDoThat(rong: number, cao: number): L.Map {
  el = document.createElement('div')
  Object.defineProperty(el, 'clientWidth', { value: rong, configurable: true })
  Object.defineProperty(el, 'clientHeight', { value: cao, configurable: true })
  document.body.appendChild(el)
  return L.map(el).fitBounds(KHUNG_TINH, { padding: [30, 30] })
}

describe('khungNhinBanDoMo — khớp fitBounds thật của Leaflet', () => {
  it.each([
    [412, 823], // Moto G Power (PageSpeed di động)
    [390, 844],
    [360, 740],
    [1366, 768],
    [1920, 1080],
    [768, 1024]
  ])('%i×%i', (rong, cao) => {
    const map = moBanDoThat(rong, cao)
    const tinh = khungNhinBanDoMo(rong, cao)
    expect(tinh.zoom).toBe(map.getZoom())
    const tam = map.project(map.getCenter(), map.getZoom())
    expect(tinh.tamPx.x).toBeCloseTo(tam.x, 0)
    expect(tinh.tamPx.y).toBeCloseTo(tam.y, 0)
    map.remove()
  })
})

describe('tileTrungTamKhungTinh', () => {
  it('412×823 (PageSpeed di động) gồm đúng tile LCP PageSpeed báo: /tiles/8/204/119.png', () => {
    expect(tileTrungTamKhungTinh(412, 823)).toContain('/tiles/8/204/119.png')
  })

  it('chỉ vài tile (≤ 4), toàn tile offline cùng tên miền', () => {
    for (const [r, c] of [
      [412, 823],
      [1366, 768],
      [1920, 1080]
    ]) {
      const ds = tileTrungTamKhungTinh(r, c)
      expect(ds.length).toBeGreaterThan(0)
      expect(ds.length).toBeLessThanOrEqual(4)
      for (const u of ds) expect(u).toMatch(/^\/tiles\/\d+\/\d+\/\d+\.png$/)
    }
  })
})
