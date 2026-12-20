import { describe, it, expect } from 'vitest'
import { oCsv } from './oCsv'

// Tên nạn nhân do người dùng tự nhập: mở CSV bằng Excel thì ô bắt đầu bằng = + - @ bị chạy như
// công thức (VD =HYPERLINK(...) gửi dữ liệu ra ngoài khi bấm) — chèn ' đằng trước để Excel coi là chữ.
describe('oCsv', () => {
  it('bọc ngoặc kép, nhân đôi ngoặc kép bên trong', () => {
    expect(oCsv('Nguyễn "A"')).toBe('"Nguyễn ""A"""')
  })

  it.each(['=HYPERLINK("http://x")', '+1+1', '-2+3', '@SUM(A1)', '\t=1', '\r=1'])(
    'ô bắt đầu như công thức %j → thêm dấu nháy đơn',
    (v) => {
      expect(oCsv(v).startsWith(`"'`)).toBe(true)
    }
  )

  it('số âm thật vẫn giữ nguyên', () => {
    expect(oCsv('-12.5')).toBe('"-12.5"')
    expect(oCsv('11.94')).toBe('"11.94"')
  })
})
