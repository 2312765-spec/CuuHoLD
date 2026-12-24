import { describe, it, expect } from 'vitest'
import {
  chuanHoaHuong,
  goiYGocTiepTheo,
  huongTuSuKienLaBan,
  khoangCachGoc,
  tenHuong,
  trungGocDaChup,
  type GocDaChup
} from './huongLaBan'

describe('chuanHoaHuong', () => {
  it('đưa mọi góc về [0, 360)', () => {
    expect(chuanHoaHuong(0)).toBe(0)
    expect(chuanHoaHuong(360)).toBe(0)
    expect(chuanHoaHuong(450)).toBe(90)
    expect(chuanHoaHuong(-90)).toBe(270)
    expect(chuanHoaHuong(-360)).toBe(0)
  })
})

describe('khoangCachGoc', () => {
  it('lấy cung ngắn nhất, vòng qua 0°/360°', () => {
    expect(khoangCachGoc(350, 10)).toBe(20)
    expect(khoangCachGoc(10, 350)).toBe(20)
    expect(khoangCachGoc(0, 180)).toBe(180)
    expect(khoangCachGoc(90, 90)).toBe(0)
    expect(khoangCachGoc(-10, 10)).toBe(20)
  })
})

describe('tenHuong', () => {
  it('8 hướng tiếng Việt, mỗi hướng rộng 45° quanh trục chính', () => {
    expect(tenHuong(0)).toBe('Bắc')
    expect(tenHuong(22)).toBe('Bắc')
    expect(tenHuong(23)).toBe('Đông Bắc')
    expect(tenHuong(90)).toBe('Đông')
    expect(tenHuong(135)).toBe('Đông Nam')
    expect(tenHuong(180)).toBe('Nam')
    expect(tenHuong(225)).toBe('Tây Nam')
    expect(tenHuong(270)).toBe('Tây')
    expect(tenHuong(315)).toBe('Tây Bắc')
    expect(tenHuong(338)).toBe('Bắc')
    expect(tenHuong(359)).toBe('Bắc')
  })
})

describe('huongTuSuKienLaBan', () => {
  it('iOS: webkitCompassHeading đã là hướng la bàn (theo chiều kim đồng hồ từ Bắc) → dùng thẳng', () => {
    expect(huongTuSuKienLaBan({ alpha: 10, absolute: false, webkitCompassHeading: 123.4 })).toBe(123)
  })

  it('Android (sự kiện tuyệt đối): alpha quay NGƯỢC chiều kim đồng hồ → hướng = 360 − alpha', () => {
    expect(huongTuSuKienLaBan({ alpha: 270, absolute: true })).toBe(90)
    expect(huongTuSuKienLaBan({ alpha: 0, absolute: true })).toBe(0)
    expect(huongTuSuKienLaBan({ alpha: 90, absolute: true })).toBe(270)
  })

  it('cầm máy dựng đứng để chụp (beta ≈ 90°): hướng camera = 360 − alpha', () => {
    expect(huongTuSuKienLaBan({ alpha: 270, beta: 90, gamma: 0, absolute: true })).toBe(90)
    expect(huongTuSuKienLaBan({ alpha: 0, beta: 90, gamma: 0, absolute: true })).toBe(0)
    expect(huongTuSuKienLaBan({ alpha: 180, beta: 90, gamma: 0, absolute: true })).toBe(180)
  })

  it('máy nghiêng ngang (gamma = −90, quay ngang): hướng camera tính theo độ nghiêng, không phải 360 − alpha', () => {
    // alpha 0, beta 0, gamma −90: trục sau máy chỉ về hướng Đông
    expect(huongTuSuKienLaBan({ alpha: 0, beta: 0, gamma: -90, absolute: true })).toBe(90)
  })

  it('alpha TƯƠNG ĐỐI (không phải la bàn) → null, KHÔNG đoán hướng', () => {
    expect(huongTuSuKienLaBan({ alpha: 123, absolute: false })).toBeNull()
    expect(huongTuSuKienLaBan({ alpha: 123 })).toBeNull()
  })

  it('máy không có cảm biến (alpha null / không có số) → null', () => {
    expect(huongTuSuKienLaBan({ alpha: null, absolute: true })).toBeNull()
    expect(huongTuSuKienLaBan({ alpha: Number.NaN, absolute: true })).toBeNull()
    expect(huongTuSuKienLaBan({ alpha: null, webkitCompassHeading: Number.NaN })).toBeNull()
  })

  it('webkitCompassHeading âm/ngoài khoảng được chuẩn hoá', () => {
    expect(huongTuSuKienLaBan({ alpha: null, webkitCompassHeading: 360 })).toBe(0)
  })
})

describe('trungGocDaChup', () => {
  const o = (huong: number | null, lat = 11.94, lng = 108.44): GocDaChup => ({
    huong,
    lat,
    lng
  })

  it('cùng hướng (< 30°) và cùng chỗ (< 10 m) với một ảnh đã chụp → trùng góc', () => {
    expect(trungGocDaChup(o(100), [o(90)])).toBe(true)
    expect(trungGocDaChup(o(5), [o(350)])).toBe(true) // vòng qua 0°
  })

  it('xoay đủ ≥ 30° → góc mới', () => {
    expect(trungGocDaChup(o(121), [o(90)])).toBe(false)
    expect(trungGocDaChup(o(120), [o(90)])).toBe(false)
  })

  it('cùng hướng nhưng đã di chuyển ≥ 10 m → góc nhìn khác, không coi là trùng', () => {
    // ~0.0003° vĩ độ ≈ 33 m
    expect(trungGocDaChup(o(95, 11.9403), [o(90, 11.94)])).toBe(false)
  })

  it('chỉ cần trùng MỘT ảnh bất kỳ đã chụp là trùng', () => {
    expect(trungGocDaChup(o(180), [o(0), o(90), o(185)])).toBe(true)
  })

  it('chưa có ảnh nào → không trùng', () => {
    expect(trungGocDaChup(o(0), [])).toBe(false)
  })

  it('thiếu hướng (không có la bàn) → KHÔNG kết luận trùng (để server gắn cờ), cả hai phía', () => {
    expect(trungGocDaChup(o(null), [o(90)])).toBe(false)
    expect(trungGocDaChup(o(90), [o(null)])).toBe(false)
  })

  it('thiếu GPS ở một phía vẫn so theo hướng', () => {
    expect(trungGocDaChup({ huong: 100, lat: null, lng: null }, [o(90)])).toBe(true)
  })
})

describe('goiYGocTiepTheo', () => {
  it('chưa có ảnh: hướng dẫn chụp tổng quan vùng sạt lở', () => {
    expect(goiYGocTiepTheo([], null)).toMatch(/thẳng vào/)
  })

  it('đã có ảnh, biết hướng hiện tại: gợi ý xoay thêm ≈ 90° so với ảnh gần nhất, kèm tên hướng', () => {
    const goi = goiYGocTiepTheo([0], 10)
    expect(goi).toMatch(/Đông/)
  })

  it('đã đủ 4 ảnh: báo đủ, có thể chụp thêm hoặc xong', () => {
    expect(goiYGocTiepTheo([0, 90, 180, 270], 200)).toMatch(/đủ/)
  })

  it('không có la bàn: gợi ý bằng lời, không nêu hướng cụ thể', () => {
    expect(goiYGocTiepTheo([null], null)).toMatch(/xoay/)
  })
})
