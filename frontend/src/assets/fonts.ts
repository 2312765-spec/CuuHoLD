// Font tự host (trước đây tải từ Google Fonts: thêm 2 kết nối tới tên miền khác + CSS chặn hiển
// thị — NF-PERF-02). Nạp SAU khi trang đã hiện (main.ts gọi import() sau app.mount()): chữ hiện
// ngay bằng font dự phòng rồi đổi sang font chính (font-display: swap), không bắt lần mở đầu tiên
// trên mạng yếu chờ ~280 KB font. @font-face có unicode-range nên trình duyệt chỉ tải bộ
// latin/tiếng Việt cần dùng. Fraunces dùng bản có trục opsz để tiêu đề giữ đúng dáng như bản
// Google cũ (opsz 9..144).
import '@fontsource-variable/fraunces/opsz.css'
import '@fontsource-variable/inter/wght.css'
import '@fontsource-variable/jetbrains-mono/wght.css'
