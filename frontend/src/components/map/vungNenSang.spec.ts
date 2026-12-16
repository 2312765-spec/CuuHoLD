// Bảng nổi trên /map luôn nền trắng chữ tối kể cả dark mode — phải nằm trong CẢ 3 danh sách "vùng
// luôn nền sáng" của style.css (CLAUDE.md 15.33), nếu không tiêu đề h2/h3 thành chữ kem trên nền
// trắng (đã gặp thật lúc chụp tab Cảnh báo đường ở chế độ tối, 2026-12-16).
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

// Không dùng `new URL('…', import.meta.url)`: Vite viết lại thành URL http:// (xem cssTinhToan.ts).
const css = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../../assets/style.css'), 'utf8')
// 3 luật bắt đầu bằng `:root[data-theme="dark"] :is(` và có chứa .phan-loai (bảng nổi đã có sẵn).
const danhSach = [...css.matchAll(/:root\[data-theme="dark"\] :is\(([^)]*)\)/g)]
  .map((m) => m[1])
  .filter((ds) => ds.includes('.phan-loai'))

describe('vùng luôn nền sáng trên /map', () => {
  it('có đủ 3 danh sách', () => {
    expect(danhSach).toHaveLength(3)
  })

  it.each(['.cbd', '.tim-dd', '.dch'])('%s có trong cả 3 danh sách', (lop) => {
    for (const ds of danhSach) expect(ds.split(/[\s,]+/)).toContain(lop)
  })
})
