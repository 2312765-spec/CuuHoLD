// Khung bao tỉnh Lâm Đồng [[vĩ min, kinh min], [vĩ max, kinh max]] — đúng biên của file VIỀN tỉnh
// public/data/lamdong-outline.geojson, CÙNG nguồn với giới hạn kéo bản đồ (utils/gioiHanTinh.ts).
// Bản đồ /map mở THẲNG vào khung này lúc khởi tạo. Trước đây mở ở Đà Lạt rồi đợi file ranh giới
// xã ~1 MB mới fitBounds theo biên file XÃ (lat min 9,97) — lệch với giới hạn kéo tính từ file viền
// (lat min 10,50), nên khi viền tải xong bản đồ bị ép dịch lên và tải lại cả loạt tile: LCP /map
// 6,3 s trên PageSpeed (NF-PERF-02). Sinh lại file viền (npm run build:outline) thì sửa số ở đây —
// khungTinh.spec.ts kiểm.
export const KHUNG_TINH: [[number, number], [number, number]] = [
  [10.5033, 107.2062],
  [12.8124, 108.9677]
]
