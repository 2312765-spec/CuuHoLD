// KHUNG_TINH phải khớp đúng biên file viền tỉnh public/data/lamdong-outline.geojson — cùng nguồn
// với giới hạn kéo bản đồ (gioiHanTinh.ts). Lệch nhau thì lúc viền tải xong bản đồ bị ép dịch và
// tải lại cả loạt tile, đẩy LCP /map lên (NF-PERF-02). Sinh lại file viền mà quên sửa hằng số →
// test này đỏ.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { KHUNG_TINH } from './khungTinh'

function bienCuaFile(): [[number, number], [number, number]] {
  const g = JSON.parse(
    readFileSync(resolve(__dirname, '../../public/data/lamdong-outline.geojson'), 'utf8')
  ) as { geometries?: { coordinates: unknown }[]; features?: { geometry: { coordinates: unknown } }[] }
  let [latMin, lngMin, latMax, lngMax] = [90, 180, -90, -180]
  const duyet = (c: unknown): void => {
    const m = c as unknown[]
    if (typeof m[0] === 'number') {
      const [lng, lat] = m as number[]
      latMin = Math.min(latMin, lat)
      latMax = Math.max(latMax, lat)
      lngMin = Math.min(lngMin, lng)
      lngMax = Math.max(lngMax, lng)
    } else m.forEach(duyet)
  }
  ;(g.geometries ?? g.features?.map((f) => f.geometry) ?? []).forEach((x) => duyet(x.coordinates))
  return [
    [latMin, lngMin],
    [latMax, lngMax]
  ]
}

describe('KHUNG_TINH', () => {
  it('khớp biên file viền tỉnh (sai số ≤ 0,001°, ~100 m)', () => {
    const [[a, b], [c, d]] = bienCuaFile()
    const [[x, y], [z, t]] = KHUNG_TINH
    for (const [thuc, hang] of [
      [a, x],
      [b, y],
      [c, z],
      [d, t]
    ]) {
      expect(Math.abs(thuc - hang)).toBeLessThanOrEqual(0.001)
    }
  })
})
