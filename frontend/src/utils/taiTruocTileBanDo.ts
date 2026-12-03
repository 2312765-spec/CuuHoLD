// Tải TRƯỚC ảnh tile trung tâm của /map ngay khi index.js chạy (NF-PERF-02). Trên PageSpeed, tile
// giữa màn hình là phần tử LCP nhưng trình duyệt chỉ biết tới nó sau chuỗi index.js → chunk
// MapView → Leaflet tạo tile (~1,5 s trên 4G chậm). Bản đồ luôn mở ở đúng KHUNG_TINH
// (useLeafletMap) nên tính được trước, từ kích thước màn hình, nó mở ở zoom nào và tile nào nằm
// giữa — cùng công thức fitBounds(KHUNG_TINH, padding 30) của Leaflet (spec so với Leaflet thật).
// Không import Leaflet ở đây: file này nằm trong index.js, Leaflet chỉ có trong chunk bản đồ.
import { KHUNG_TINH } from './khungTinh'
import { duongDanTileOffline } from '@/constants/tileProvider'

const PADDING = 30 // khớp useLeafletMap: fitBounds(KHUNG_TINH, { padding: [30, 30] })
const MAX_ZOOM = 18 // khớp maxZoom của lớp tile nền (utils/tileLayer.ts)

// Web Mercator EPSG:3857 — cùng phép chiếu Leaflet dùng (L.Projection.SphericalMercator).
const R = 6378137
const GIOI_HAN_VI = 85.0511287798
function chieu(lat: number, lng: number, z: number): { x: number; y: number } {
  const vi = Math.max(Math.min(GIOI_HAN_VI, lat), -GIOI_HAN_VI) * (Math.PI / 180)
  const sin = Math.sin(vi)
  const mx = R * lng * (Math.PI / 180)
  const my = (R * Math.log((1 + sin) / (1 - sin))) / 2
  const tiLe = 256 * 2 ** z
  const k = 0.5 / (Math.PI * R)
  return { x: tiLe * (k * mx + 0.5), y: tiLe * (-k * my + 0.5) }
}

export function khungNhinBanDoMo(
  rong: number,
  cao: number
): { zoom: number; tamPx: { x: number; y: number } } {
  const [[s, w], [n, e]] = KHUNG_TINH
  // Leaflet getBoundsZoom(bounds, inside=false, padding): tính ở zoom tham chiếu rồi đổi tỉ lệ,
  // zoomSnap 1 → làm tròn xuống.
  const z0 = 0
  const a = chieu(n, w, z0)
  const b = chieu(s, e, z0)
  const kichThuoc = { x: Math.abs(b.x - a.x), y: Math.abs(b.y - a.y) }
  const tiLe = Math.min((rong - 2 * PADDING) / kichThuoc.x, (cao - 2 * PADDING) / kichThuoc.y)
  let zoom = Math.floor(Math.round((z0 + Math.log2(tiLe)) * 100) / 100)
  zoom = Math.max(0, Math.min(MAX_ZOOM, zoom))
  const p1 = chieu(n, w, zoom)
  const p2 = chieu(s, e, zoom)
  return { zoom, tamPx: { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 } }
}

// Tile (offline, cùng tên miền) phủ nửa giữa màn hình — gồm tile LCP. Tối đa 4 tile.
export function tileTrungTamKhungTinh(rong: number, cao: number): string[] {
  const { zoom, tamPx } = khungNhinBanDoMo(rong, cao)
  const x0 = Math.floor((tamPx.x - rong / 4) / 256)
  const x1 = Math.floor((tamPx.x + rong / 4) / 256)
  const y0 = Math.floor((tamPx.y - cao / 4) / 256)
  const y1 = Math.floor((tamPx.y + cao / 4) / 256)
  const ds: string[] = []
  for (let x = x0; x <= x1; x++) {
    for (let y = y0; y <= y1; y++) {
      const u = duongDanTileOffline(zoom, x, y)
      if (u) ds.push(u)
    }
  }
  // Ưu tiên tile gần tâm nhất nếu nhiều hơn 4.
  const tx = tamPx.x / 256 - 0.5
  const ty = tamPx.y / 256 - 0.5
  const kc = (u: string): number => {
    const [, , x, y] = u.match(/\/tiles\/(\d+)\/(\d+)\/(\d+)\.png$/)!.map(Number)
    return (x - tx) ** 2 + (y - ty) ** 2
  }
  return ds.sort((p, q) => kc(p) - kc(q)).slice(0, 4)
}

// Chèn <link rel="preload"> cho ĐÚNG 1 tile gần tâm nhất (phần tử LCP): preload thêm tile ưu tiên
// cao sẽ tranh băng thông với chunk JS mà Leaflet cần để tạo bản đồ.
// crossorigin="anonymous" BẮT BUỘC khớp <img> của Leaflet (utils/tileLayer.ts đặt crossOrigin) —
// lệch chế độ CORS thì trình duyệt tải 2 lần (đã đo: 1 lần duy nhất).
export function taiTruocTileBanDo(rong: number, cao: number): void {
  for (const href of tileTrungTamKhungTinh(rong, cao).slice(0, 1)) {
    const link = document.createElement('link')
    link.rel = 'preload'
    link.as = 'image'
    link.href = href
    link.crossOrigin = 'anonymous'
    link.setAttribute('fetchpriority', 'high')
    document.head.appendChild(link)
  }
}
