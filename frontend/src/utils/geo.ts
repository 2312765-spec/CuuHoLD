// Khoảng cách + ETA phía client cho RescuerView (đường chim bay từ vị trí đội tới nạn nhân).
// Công thức ETA khớp backend GisService.findNearestTeams(): ROUND(km / 40 * 60), tốc độ giả
// định 40 km/h theo SRS F-GIS-01. Khoảng cách dùng haversine (mặt cầu) — backend dùng
// ST_Distance trên geography (ellipsoid), lệch nhau dưới 0.5%, không đáng kể ở mức hiển thị.

export interface ToaDo {
  lat: number
  lng: number
}

const BAN_KINH_TRAI_DAT_M = 6371000
const TOC_DO_GIA_DINH_KMH = 40

export function khoangCachMet(a: ToaDo, b: ToaDo): number {
  const rad = (doDo: number): number => (doDo * Math.PI) / 180
  const dLat = rad(b.lat - a.lat)
  const dLng = rad(b.lng - a.lng)
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2
  return 2 * BAN_KINH_TRAI_DAT_M * Math.asin(Math.sqrt(h))
}

// Tối thiểu 1 phút — "~0 phút" đọc như đã tới nơi, trong khi trạng thái "đã đến" là do
// rescuer tự bấm, không suy ra từ khoảng cách.
// tocDoKmh: mặc định 40 km/h (khớp backend); truyền riêng khi tính cho xe máy/đi bộ.
export function etaPhut(met: number, tocDoKmh: number = TOC_DO_GIA_DINH_KMH): number {
  return Math.max(1, Math.round((met / 1000 / tocDoKmh) * 60))
}

// "~422 phút" không ai đọc nhanh được — từ 1 giờ rưỡi trở lên đổi sang giờ + phút.
export function dinhDangPhut(phut: number): string {
  if (phut < 90) return `${phut} phút`
  const du = phut % 60
  return `${Math.floor(phut / 60)} giờ${du ? ` ${du} phút` : ''}`
}

export function dinhDangKhoangCach(met: number): string {
  // So sánh sau khi làm tròn — tránh hiện "1000 m" với 999.6 m.
  if (Math.round(met) < 1000) return `${Math.round(met)} m`
  return `${(met / 1000).toFixed(1)} km`
}

// Tâm bản đồ làm điểm đo khoảng cách (khi chưa có vị trí người dùng): chỉ đổi khi dời xa hơn
// ngưỡng. Zoom bằng con lăn/hai ngón phóng quanh con trỏ nên tâm dịch đi vài trăm mét — nếu cập
// nhật mỗi lần thì khoảng cách trong danh sách nhảy số dù người dùng chỉ zoom.
export const NGUONG_DOI_DIEM_THAM_CHIEU_M = 500
export function capNhatDiemThamChieu(cu: ToaDo | null, moi: ToaDo): ToaDo {
  if (!cu || khoangCachMet(cu, moi) > NGUONG_DOI_DIEM_THAM_CHIEU_M) return moi
  return cu
}
