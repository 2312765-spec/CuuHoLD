// Hướng la bàn của điện thoại + luật "trùng góc chụp" cho báo cáo sạt lở nhiều góc. Thuần hàm (không
// đụng window/navigator) để test được; phần lắng nghe cảm biến nằm ở composables/useLaBan.ts.
//
// Luật trùng góc PHẢI khớp phía server (backend/.../verification/capture-set.ts): hai ảnh là CÙNG
// MỘT góc nhìn khi lệch hướng < 30° VÀ đứng cách nhau < 10 m. Client chặn sớm để người dùng không
// chụp 4 ảnh giống nhau; server vẫn tự kiểm lại vì số đo do client gửi.

import { khoangCachMet } from '@/utils/geo'
import { SO_ANH_TOI_THIEU } from '@/constants/baoCao'

const GOC_TOI_THIEU_DO = 30
const DI_CHUYEN_TOI_THIEU_M = 10
// Dưới ngưỡng này máy đang nằm gần như phẳng (camera chúc xuống đất), hướng "nhìn" không xác định.
const NGUONG_MAY_NAM_PHANG = 0.3

const TEN_8_HUONG = [
  'Bắc',
  'Đông Bắc',
  'Đông',
  'Đông Nam',
  'Nam',
  'Tây Nam',
  'Tây',
  'Tây Bắc'
] as const

export function chuanHoaHuong(doDo: number): number {
  return ((doDo % 360) + 360) % 360
}

// Khoảng cách góc ngắn nhất giữa hai hướng, vòng qua 0°/360°.
export function khoangCachGoc(a: number, b: number): number {
  const d = Math.abs(chuanHoaHuong(a) - chuanHoaHuong(b))
  return Math.min(d, 360 - d)
}

export function tenHuong(doDo: number): string {
  const chiSo = Math.floor(((chuanHoaHuong(doDo) + 22.5) % 360) / 45)
  return TEN_8_HUONG[chiSo]
}

// Phần dùng tới của DeviceOrientationEvent. webkitCompassHeading chỉ có trên Safari/iOS.
export interface SuKienLaBan {
  alpha: number | null
  beta?: number | null
  gamma?: number | null
  absolute?: boolean
  webkitCompassHeading?: number
}

const laSo = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

// Hướng camera SAU đang nhìn (độ, 0 = Bắc, theo chiều kim đồng hồ), hoặc null nếu không xác định
// được. Chỉ tin: (1) webkitCompassHeading của iOS, (2) sự kiện la bàn TUYỆT ĐỐI (Android
// `deviceorientationabsolute`). Sự kiện tương đối có alpha tính từ hướng bất kỳ lúc bật cảm biến —
// không phải la bàn — nên trả null thay vì đoán.
export function huongTuSuKienLaBan(e: SuKienLaBan): number | null {
  if (laSo(e.webkitCompassHeading)) return Math.round(chuanHoaHuong(e.webkitCompassHeading))
  if (e.absolute !== true || !laSo(e.alpha)) return null

  // Công thức bù độ nghiêng của W3C: hướng của trục đi ra mặt SAU máy (camera). Khi cầm máy dựng
  // đứng để chụp (beta ≈ 90°) nó bằng 360 − alpha.
  const rad = Math.PI / 180
  const x = laSo(e.beta) ? e.beta * rad : 0
  const y = laSo(e.gamma) ? e.gamma * rad : 0
  const z = e.alpha * rad
  const vx = -Math.cos(z) * Math.sin(y) - Math.sin(z) * Math.sin(x) * Math.cos(y)
  const vy = -Math.sin(z) * Math.sin(y) + Math.cos(z) * Math.sin(x) * Math.cos(y)
  if (Math.hypot(vx, vy) < NGUONG_MAY_NAM_PHANG) {
    // Máy nằm phẳng/không có beta-gamma: lấy hướng "đầu máy" = 360 − alpha.
    return Math.round(chuanHoaHuong(360 - e.alpha))
  }
  return Math.round(chuanHoaHuong(Math.atan2(vx, vy) / rad))
}

export interface GocDaChup {
  huong: number | null
  lat: number | null
  lng: number | null
}

// Ảnh mới có trùng góc nhìn với ảnh nào đã chụp không. Thiếu hướng (máy không có la bàn) thì KHÔNG
// kết luận trùng — để server gắn cờ "thiếu hướng" cho người duyệt thay vì chặn oan người dùng.
export function trungGocDaChup(moi: GocDaChup, daChup: readonly GocDaChup[]): boolean {
  const huongMoi = moi.huong
  if (huongMoi === null) return false
  return daChup.some((c) => {
    if (c.huong === null) return false
    if (khoangCachGoc(huongMoi, c.huong) >= GOC_TOI_THIEU_DO) return false
    const a = moi.lat !== null && moi.lng !== null ? { lat: moi.lat, lng: moi.lng } : null
    const b = c.lat !== null && c.lng !== null ? { lat: c.lat, lng: c.lng } : null
    if (a && b && khoangCachMet(a, b) >= DI_CHUYEN_TOI_THIEU_M) return false
    return true
  })
}

// Câu hướng dẫn cho ảnh kế tiếp. `huongDaChup` theo thứ tự đã chụp (null = ảnh đó không có hướng).
export function goiYGocTiepTheo(
  huongDaChup: readonly (number | null)[],
  huongHienTai: number | null
): string {
  const soAnh = huongDaChup.length
  if (soAnh === 0) {
    return 'Ảnh 1: đứng ở nơi an toàn, hướng camera thẳng vào chỗ sạt lở / chặn đường.'
  }
  if (soAnh >= SO_ANH_TOI_THIEU) {
    return `Đã đủ ${SO_ANH_TOI_THIEU} ảnh. Bạn có thể chụp thêm hoặc bấm "Xong".`
  }
  const huongTruoc = [...huongDaChup].reverse().find((h): h is number => h !== null)
  if (huongTruoc !== undefined && huongHienTai !== null) {
    const dich = chuanHoaHuong(huongTruoc + 90)
    return `Ảnh ${soAnh + 1}: hãy xoay người sang phải khoảng 90° (về hướng ${tenHuong(dich)}) rồi chụp.`
  }
  return `Ảnh ${soAnh + 1}: hãy xoay người sang hướng khác (khoảng một phần tư vòng) rồi chụp.`
}
