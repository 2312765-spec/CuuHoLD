// Khoảng cách/ETA hiển thị trên RescuerView — phải khớp công thức backend dùng ở
// GisService.findNearestTeams() (ETA = ROUND(km / 40 * 60)), để rescuer và commander
// không thấy 2 con số ETA khác nhau cho cùng một quãng đường.

import { describe, it, expect } from 'vitest'
import { khoangCachMet, etaPhut, dinhDangKhoangCach, dinhDangPhut, capNhatDiemThamChieu } from './geo'

describe('khoangCachMet', () => {
  it('trả 0 khi 2 điểm trùng nhau', () => {
    expect(khoangCachMet({ lat: 11.94, lng: 108.44 }, { lat: 11.94, lng: 108.44 })).toBe(0)
  })

  it('1 độ vĩ tuyến ≈ 111.195 km (bán kính Trái Đất 6371 km)', () => {
    expect(khoangCachMet({ lat: 0, lng: 0 }, { lat: 1, lng: 0 })).toBeCloseTo(111195, -1)
  })

  it('đối xứng — đổi chiều không đổi kết quả', () => {
    const doi = { lat: 11.95, lng: 108.45 }
    const nanNhan = { lat: 11.9465, lng: 108.4419 }
    expect(khoangCachMet(doi, nanNhan)).toBeCloseTo(khoangCachMet(nanNhan, doi), 6)
  })
})

describe('etaPhut', () => {
  it('10 km ở 40 km/h = 15 phút (khớp công thức backend)', () => {
    expect(etaPhut(10000)).toBe(15)
  })

  it('làm tròn giống ROUND() của PostgreSQL', () => {
    expect(etaPhut(1626)).toBe(2) // 2.439 phút
  })

  it('không bao giờ hiện 0 phút', () => {
    expect(etaPhut(0)).toBe(1)
  })

  it('nhận tốc độ riêng theo phương tiện: 1 km đi bộ ở 5 km/h = 12 phút', () => {
    expect(etaPhut(1000, 5)).toBe(12)
  })

  it('không truyền tốc độ → vẫn 40 km/h như cũ', () => {
    expect(etaPhut(10000, undefined)).toBe(15)
  })
})

describe('dinhDangKhoangCach', () => {
  it('dưới 1 km → mét, làm tròn', () => {
    expect(dinhDangKhoangCach(111.4)).toBe('111 m')
    expect(dinhDangKhoangCach(999.4)).toBe('999 m')
  })

  it('từ 1 km trở lên → km, 1 chữ số thập phân', () => {
    expect(dinhDangKhoangCach(1000)).toBe('1.0 km')
    expect(dinhDangKhoangCach(1626)).toBe('1.6 km')
  })
})

describe('dinhDangPhut', () => {
  it('dưới 1 giờ rưỡi giữ dạng phút; dài hơn (đường thuỷ, đi bộ xa) → giờ + phút', () => {
    expect(dinhDangPhut(25)).toBe('25 phút')
    expect(dinhDangPhut(89)).toBe('89 phút')
    expect(dinhDangPhut(422)).toBe('7 giờ 2 phút')
    expect(dinhDangPhut(120)).toBe('2 giờ')
  })
})

describe('capNhatDiemThamChieu — tâm bản đồ chỉ đổi khi kéo đi xa', () => {
  it('chưa có điểm cũ → lấy điểm mới', () => {
    expect(capNhatDiemThamChieu(null, { lat: 11.94, lng: 108.44 })).toEqual({ lat: 11.94, lng: 108.44 })
  })

  it('dời < 500 m (VD zoom bằng con lăn quanh con trỏ) → giữ điểm cũ, số không nhảy', () => {
    const cu = { lat: 11.94, lng: 108.44 }
    expect(capNhatDiemThamChieu(cu, { lat: 11.943, lng: 108.44 })).toBe(cu)
  })

  it('dời > 500 m → lấy điểm mới', () => {
    const moi = { lat: 11.95, lng: 108.44 }
    expect(capNhatDiemThamChieu({ lat: 11.94, lng: 108.44 }, moi)).toBe(moi)
  })
})
