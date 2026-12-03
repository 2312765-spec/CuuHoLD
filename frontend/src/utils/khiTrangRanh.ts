// Chạy một việc KHÔNG gấp sau khi trang đã tải xong (sự kiện load), lúc trình duyệt rảnh — để
// nó không tranh băng thông và main thread với nội dung đầu tiên người dùng cần thấy (NF-PERF-02).
// Dùng cho: font tự host (main.ts), danh sách tên xã/phường ~1 MB (composables/useXaPhuong.ts).
// Trình duyệt không có requestIdleCallback (Safari) → chờ thêm 200 ms rồi chạy.
export function khiTrangRanh(viec: () => void, toiDaMs = 2000): void {
  const chay = (): void => {
    if ('requestIdleCallback' in window) window.requestIdleCallback(() => viec(), { timeout: toiDaMs })
    else setTimeout(viec, 200)
  }
  if (document.readyState === 'complete') chay()
  else window.addEventListener('load', chay, { once: true })
}
