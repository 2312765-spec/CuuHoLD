import { describe, it, expect } from 'vitest'
import { laThietBiDiDong } from './thietBi'

const ANDROID =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/126.0 Mobile Safari/537.36'
const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Version/17.5 Mobile/15E148 Safari/604.1'
const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0 Safari/537.36'
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/17.5 Safari/605.1.15'

describe('laThietBiDiDong', () => {
  it('điện thoại Android / iPhone', () => {
    expect(laThietBiDiDong({ userAgent: ANDROID, maxTouchPoints: 5, conTroTho: true })).toBe(true)
    expect(laThietBiDiDong({ userAgent: IPHONE, maxTouchPoints: 5, conTroTho: true })).toBe(true)
  })

  it('máy tính để bàn / laptop (kể cả laptop có màn hình cảm ứng) → không phải điện thoại', () => {
    expect(laThietBiDiDong({ userAgent: WINDOWS, maxTouchPoints: 0, conTroTho: false })).toBe(false)
    expect(laThietBiDiDong({ userAgent: MAC, maxTouchPoints: 0, conTroTho: false })).toBe(false)
    // laptop Windows màn hình cảm ứng: có chạm nhưng con trỏ chính là chuột (fine)
    expect(laThietBiDiDong({ userAgent: WINDOWS, maxTouchPoints: 10, conTroTho: false })).toBe(false)
  })

  it('iPad bật "yêu cầu trang web máy tính" khai UA như máy Mac nhưng có cảm ứng + con trỏ thô → vẫn là thiết bị di động', () => {
    expect(laThietBiDiDong({ userAgent: MAC, maxTouchPoints: 5, conTroTho: true })).toBe(true)
  })

  it('không có UA → coi là không phải điện thoại', () => {
    expect(laThietBiDiDong({ userAgent: '', maxTouchPoints: 0, conTroTho: false })).toBe(false)
  })
})
