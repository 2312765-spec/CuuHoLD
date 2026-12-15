// Tính năng cần API backend (CLAUDE.md Mục 15.22). Backend đã có từ Mục 15.24, nhưng mặc định
// vẫn TẮT để bản frontend này chạy được cả với backend cũ chưa có route (bấm vào chỉ nhận 404) —
// bật bằng biến môi trường lúc build (xem frontend/.env.example), không cần sửa code. Là hàm (không phải hằng) để test bật/tắt được bằng
// vi.stubEnv sau khi module đã nạp.

function bat(bien: string | undefined): boolean {
  return bien === 'true'
}

// PATCH /api/users/me (sửa tên) + PATCH /api/users/me/password — F-UI-01.
export function coSuaHoSo(): boolean {
  return bat(import.meta.env.VITE_BAT_SUA_HO_SO)
}

// GET /api/sos/mine/history — F-UI-02, trang /lich-su.
export function coLichSuSos(): boolean {
  return bat(import.meta.env.VITE_BAT_LICH_SU_SOS)
}

// GET /api/push/vapid-public-key + POST/DELETE /api/push/subscriptions — F-PWA-05.
export function coThongBaoDay(): boolean {
  return bat(import.meta.env.VITE_BAT_THONG_BAO_DAY)
}

// GET /api/tiles/:z/:x/:y.png — tile nền đi qua backend (docs/tile-proxy-plan.md). Tắt thì gọi
// thẳng openstreetmap.fr như trước. Bật/tắt chỉ cần đổi biến + build lại, không cần revert code.
export function coDungProxyTile(): boolean {
  return bat(import.meta.env.VITE_DUNG_PROXY_TILE)
}

// Nguồn tile chính Stadia Maps (CLAUDE.md Mục 15.31). Tắt → openstreetmap.fr như trước.
export function coDungStadia(): boolean {
  return bat(import.meta.env.VITE_TILE_STADIA)
}

// API key Stadia — TUỲ CHỌN: không đặt thì dựa vào xác thực theo tên miền đăng ký ở Stadia.
// Key nằm trong bundle (ai cũng đọc được) — bảo vệ thật là giới hạn tên miền phía Stadia.
export function khoaStadia(): string {
  return import.meta.env.VITE_STADIA_API_KEY?.trim() ?? ''
}

// Cloudflare Turnstile (CAPTCHA form đăng ký, CLAUDE.md Mục 15.36). Site key công khai (nằm trong
// bundle là bình thường); khoá bí mật chỉ ở backend (TURNSTILE_SECRET_KEY). Trống = không hiện CAPTCHA.
export function khoaTurnstile(): string {
  return import.meta.env.VITE_TURNSTILE_SITE_KEY?.trim() ?? ''
}
