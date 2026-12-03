// Trang nào được hiển thị NGAY, không chờ tối đa 300 ms để xin phiên đăng nhập từ tab khác
// (CLAUDE.md Mục 15.30). Chỉ trang chủ: mọi thứ ở đó tự cập nhật theo phiên (nút CTA đổi theo
// role — người dùng vẫn đăng nhập ngay tại trang này), nên phiên tới sau vài trăm ms vẫn đúng.
// Các trang khác PHẢI chờ: router guard chặn trang cần đăng nhập, và MapView chỉ khôi phục SOS
// đang hoạt động của nạn nhân đúng một lần lúc mount.
// Chờ 300 ms ở trang chủ từng cộng thẳng vào thời gian hiện trang lần đầu (NF-PERF-02).
import type { Router } from 'vue-router'

const KHONG_CAN_CHO = new Set(['home'])

export function canChoPhienTruocKhiHien(router: Router, url: string): boolean {
  const dich = router.resolve(url)
  return !KHONG_CAN_CHO.has(String(dich.name))
}
