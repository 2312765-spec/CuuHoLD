import { describe, it, expect } from 'vitest'
import { chuanHoaSoDienThoai, laSoDiDongVN } from './soDienThoai'

describe('số điện thoại đăng ký', () => {
  it('bỏ khoảng trắng, dấu chấm, gạch; đổi +84/84 thành 0', () => {
    expect(chuanHoaSoDienThoai(' 090 123.4567 ')).toBe('0901234567')
    expect(chuanHoaSoDienThoai('+84 901-234-567')).toBe('0901234567')
    expect(chuanHoaSoDienThoai('84901234567')).toBe('0901234567')
  })

  it('chỉ nhận di động 10 số đầu 03/05/07/08/09 (khớp RegisterDto của backend)', () => {
    for (const ok of ['0351234567', '0561234567', '0771234567', '0881234567', '0901234567']) {
      expect(laSoDiDongVN(ok)).toBe(true)
    }
    for (const sai of ['0123456789', '0212345678', '09012345678', '090123456', '0601234567', 'abc']) {
      expect(laSoDiDongVN(sai)).toBe(false)
    }
  })
})
