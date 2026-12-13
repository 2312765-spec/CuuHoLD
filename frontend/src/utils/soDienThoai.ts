// Số điện thoại lúc đăng ký (CLAUDE.md Mục 15.36). Quy tắc PHẢI khớp RegisterDto của backend
// (/^0[35789]\d{8}$/) — ở đây chỉ để báo lỗi sớm, backend vẫn là chốt chặn thật.

// Bỏ khoảng trắng, dấu chấm, gạch, ngoặc; đổi +84 / 84 ở đầu thành 0.
export function chuanHoaSoDienThoai(s: string): string {
  const so = s.replace(/[\s.\-()]/g, '')
  if (so.startsWith('+84')) return '0' + so.slice(3)
  if (/^84\d{9}$/.test(so)) return '0' + so.slice(2)
  return so
}

// Di động Việt Nam: 10 số, đầu 03, 05, 07, 08, 09.
export function laSoDiDongVN(s: string): boolean {
  return /^0[35789]\d{8}$/.test(s)
}
