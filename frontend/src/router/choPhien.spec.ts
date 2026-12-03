import { describe, it, expect } from 'vitest'
import router from './index'
import { canChoPhienTruocKhiHien } from './choPhien'

describe('canChoPhienTruocKhiHien — trang nào chờ xin phiên từ tab khác', () => {
  it('trang chủ hiện ngay (kể cả có query/hash)', () => {
    expect(canChoPhienTruocKhiHien(router, '/')).toBe(false)
    expect(canChoPhienTruocKhiHien(router, '/?auth=1')).toBe(false)
    expect(canChoPhienTruocKhiHien(router, '/#tinh-nang')).toBe(false)
  })

  it('bản đồ (khôi phục SOS lúc mount) và trang cần đăng nhập phải chờ', () => {
    for (const url of ['/map', '/ho-so', '/dashboard', '/rescuer', '/report', '/khong-ton-tai']) {
      expect(canChoPhienTruocKhiHien(router, url)).toBe(true)
    }
  })
})
