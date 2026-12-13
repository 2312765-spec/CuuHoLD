// Nhận diện điện thoại/máy tính bảng cho form báo cáo sạt lở (chỉ cho chụp trên thiết bị di động).
// ĐÂY CHỈ LÀ RÀO CHẮN GIAO DIỆN: User-Agent và các thông số này do trình duyệt tự khai nên người
// gọi thẳng API vẫn qua mặt được — server chỉ ghi nhận thành cờ cho người duyệt, không tin tuyệt đối.

export interface ThongTinThietBi {
  userAgent: string
  maxTouchPoints: number
  // matchMedia('(pointer: coarse)'): con trỏ chính là ngón tay (không phải chuột/bàn di chuột).
  conTroTho: boolean
}

export function laThietBiDiDong(t: ThongTinThietBi): boolean {
  if (/Android|iPhone|iPad|iPod|Mobile|Windows Phone/i.test(t.userAgent)) return true
  // iPad bật "yêu cầu trang web máy tính" khai UA như máy Mac, nhưng có đa chạm + con trỏ thô.
  // Laptop màn hình cảm ứng vẫn có chuột/touchpad (pointer: fine) nên không lọt vào đây.
  return t.maxTouchPoints > 1 && t.conTroTho
}

export function docThongTinThietBi(): ThongTinThietBi {
  return {
    userAgent: typeof navigator === 'undefined' ? '' : navigator.userAgent,
    maxTouchPoints: typeof navigator === 'undefined' ? 0 : navigator.maxTouchPoints,
    conTroTho:
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(pointer: coarse)').matches
  }
}
