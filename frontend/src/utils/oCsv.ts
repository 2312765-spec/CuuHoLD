// Một ô CSV an toàn: bọc ngoặc kép (nhân đôi " bên trong), và chèn ' trước ô bắt đầu bằng
// = + - @ tab hoặc xuống dòng để Excel/Sheets không chạy nó như công thức (CSV injection).
// Số thật (VD toạ độ âm) giữ nguyên.
export function oCsv(giaTri: string): string {
  const v = String(giaTri)
  const laCongThuc = /^[=+\-@\t\r]/.test(v) && !/^-?\d+(\.\d+)?$/.test(v)
  return `"${(laCongThuc ? "'" + v : v).replace(/"/g, '""')}"`
}
