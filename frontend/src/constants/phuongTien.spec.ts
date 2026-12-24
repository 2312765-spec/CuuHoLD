import { describe, it, expect } from 'vitest'
import { ROUTE_PROFILE_SPEED_KMH } from '../../../backend/src/routing/route-profile'
import {
  DANH_SACH_PHUONG_TIEN,
  PHUONG_TIEN_MAC_DINH,
  laPhuongTien,
  thongTinPhuongTien
} from './phuongTien'

describe('phương tiện di chuyển của rescuer', () => {
  it('có đúng 4 lựa chọn theo thứ tự ô tô, xe máy, đi bộ, xuồng; mặc định ô tô (giữ hành vi cũ)', () => {
    expect(DANH_SACH_PHUONG_TIEN.map((p) => p.id)).toEqual(['car', 'motorcycle', 'foot', 'boat'])
    expect(PHUONG_TIEN_MAC_DINH).toBe('car')
    expect(thongTinPhuongTien('boat').nhan).toBe('Đường biển')
  })

  it('xe máy và xuồng là tuyến ước tính (đường ô tô tránh cao tốc / bản đồ không biết mực nước, ghềnh đá)', () => {
    expect(thongTinPhuongTien('car').uocTinh).toBe(false)
    expect(thongTinPhuongTien('foot').uocTinh).toBe(false)
    expect(thongTinPhuongTien('motorcycle').uocTinh).toBe(true)
    expect(thongTinPhuongTien('boat').uocTinh).toBe(true)
  })

  it('tốc độ ước tính dự phòng (đường chim bay): đi bộ chậm hơn xe máy, xe máy không nhanh hơn ô tô', () => {
    const car = thongTinPhuongTien('car').tocDoUocTinhKmh
    const moto = thongTinPhuongTien('motorcycle').tocDoUocTinhKmh
    const foot = thongTinPhuongTien('foot').tocDoUocTinhKmh
    expect(car).toBe(40) // khớp backend GisService.findNearestTeams (SRS F-GIS-01)
    expect(foot).toBeLessThan(moto)
    expect(moto).toBeLessThanOrEqual(car)
  })

  it('chế độ Google Maps dự phòng: ô tô để mặc định, xe máy two-wheeler, đi bộ walking', () => {
    expect(thongTinPhuongTien('car').googleTravelMode).toBeNull()
    expect(thongTinPhuongTien('motorcycle').googleTravelMode).toBe('two-wheeler')
    expect(thongTinPhuongTien('foot').googleTravelMode).toBe('walking')
  })

  it('laPhuongTien: chỉ nhận 4 giá trị hợp lệ (giá trị đọc từ localStorage có thể bị sửa tay/cũ)', () => {
    expect(laPhuongTien('car')).toBe(true)
    expect(laPhuongTien('motorcycle')).toBe(true)
    expect(laPhuongTien('foot')).toBe(true)
    expect(laPhuongTien('boat')).toBe(true)
    expect(laPhuongTien('bicycle')).toBe(false)
    expect(laPhuongTien('constructor')).toBe(false)
    expect(laPhuongTien(null)).toBe(false)
    expect(laPhuongTien(undefined)).toBe(false)
  })

  it('tốc độ ước tính của frontend TRÙNG KHÍT backend/src/routing/route-profile.ts (ETA đội chỉ huy thấy tính ở backend)', () => {
    for (const p of DANH_SACH_PHUONG_TIEN) {
      expect(p.tocDoUocTinhKmh, p.id).toBe(ROUTE_PROFILE_SPEED_KMH[p.id])
    }
  })
})
