// Thoát HTML cho chuỗi đưa vào bindTooltip/bindPopup/divIcon của Leaflet — các hàm đó nhận chuỗi là
// gán bằng innerHTML. Mọi dữ liệu người dùng tự nhập (tên, mô tả) hoặc từ bên thứ ba (tên địa điểm)
// PHẢI đi qua đây, không thì một tài khoản đăng ký công khai chạy được script trên máy người xem.
const KY_TU: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }

export function thoatHtml(giaTri: unknown): string {
  if (giaTri == null) return ''
  return String(giaTri).replace(/[&<>"']/g, (k) => KY_TU[k])
}
