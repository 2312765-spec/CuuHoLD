// Chạy một việc KHÔNG gấp sau khi trang đã tải xong (sự kiện load), lúc trình duyệt rảnh — để
// nó không tranh băng thông và main thread với nội dung đầu tiên người dùng cần thấy (NF-PERF-02).
// Dùng cho: font tự host (main.ts), danh sách tên xã/phường ~1 MB (composables/useXaPhuong.ts).
// Trình duyệt không có requestIdleCallback (Safari) → chờ thêm 200 ms rồi chạy.
// Trang bản đồ (/map): sự kiện load của trang bắn TRƯỚC khi tile tồn tại, nên "trang rảnh" vẫn rơi
// đúng lúc tile nền (phần tử LCP) đang tải. useLeafletMap bắn SU_KIEN_BAN_DO_DA_VE khi lượt tile
// đầu xong; việc không gấp ở trang bản đồ chờ sự kiện này (tối đa toiDaMs) rồi mới chạy khi rảnh.
export const SU_KIEN_BAN_DO_DA_VE = 'ban-do:da-ve'

export function khiBanDoDaVe(viec: () => void, toiDaMs = 4000): void {
  let daChay = false
  const chay = (): void => {
    if (daChay) return
    daChay = true
    window.removeEventListener(SU_KIEN_BAN_DO_DA_VE, chay)
    khiTrangRanh(viec)
  }
  window.addEventListener(SU_KIEN_BAN_DO_DA_VE, chay)
  setTimeout(chay, toiDaMs)
}

export function khiTrangRanh(viec: () => void, toiDaMs = 2000): void {
  const chay = (): void => {
    if ('requestIdleCallback' in window) window.requestIdleCallback(() => viec(), { timeout: toiDaMs })
    else setTimeout(viec, 200)
  }
  if (document.readyState === 'complete') chay()
  else window.addEventListener('load', chay, { once: true })
}
