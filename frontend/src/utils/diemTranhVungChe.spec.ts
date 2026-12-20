import { describe, it, expect } from 'vitest'
import { diemTranhVungChe } from './diemTranhVungChe'

describe('diemTranhVungChe — chấm "Vị trí của tôi" không nằm dưới bảng thông tin', () => {
  it('điện thoại: bảng góc trên trái che giữa khung → đặt chấm vào giữa phần trống bên dưới', () => {
    const p = diemTranhVungChe({ x: 390, y: 780 }, { left: 10, top: 80, right: 262, bottom: 420 })
    expect(p).toEqual({ x: 195, y: 600 })
  })

  it('máy tính: bảng không chạm giữa khung → giữ căn giữa (null)', () => {
    expect(diemTranhVungChe({ x: 1366, y: 700 }, { left: 10, top: 80, right: 262, bottom: 420 })).toBeNull()
  })

  it('màn ngang thấp: phía phải trống nhiều hơn → đặt chấm bên phải bảng', () => {
    const p = diemTranhVungChe({ x: 800, y: 360 }, { left: 10, top: 10, right: 420, bottom: 340 })
    expect(p).toEqual({ x: 610, y: 180 })
  })

  it('chưa có bảng → null', () => {
    expect(diemTranhVungChe({ x: 390, y: 780 }, null)).toBeNull()
  })
})
