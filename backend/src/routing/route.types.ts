// Kiểu dùng chung giữa RoutingService và các nhà cung cấp tuyến (OpenRouteService, Valhalla, WaterwayService). Mọi nhà cung cấp trả
// về NormalizedRoute — RoutingService không cần biết tuyến đến từ đâu khi lắp kết quả cho client.

export interface RouteInstruction {
  text: string;
  distance_meters: number;
  // Toạ độ [lat, lng] điểm BẮT ĐẦU của bước rẽ này (cùng chiều với geometry) — frontend dùng để biết rescuer đã "tới
  // gần" điểm rẽ nào mà đọc to lên (Web Speech API), không phải để vẽ gì thêm.
  lat: number;
  lng: number;
}

// Tuyến đã chuẩn hoá: geometry ĐÃ ở dạng [lat, lng] (đảo từ [lng, lat] của GeoJSON/Valhalla ngay ở nhà cung cấp).
export interface NormalizedRoute {
  distance_meters: number;
  duration_seconds: number;
  geometry: [number, number][];
  // Rỗng khi không yêu cầu chi tiết (nạn nhân xem đội đang tới, ước tính thời gian chọn đội).
  instructions: RouteInstruction[];
  alternate_geometry?: [number, number][];
  alternate_distance_meters?: number;
  // Chỉ tuyến đường thuỷ: quãng từ chỗ xuất phát tới mặt nước và từ chỗ cập bờ tới nạn nhân (đường chim bay). Hai
  // đoạn này ĐÃ tính trong distance_meters/duration_seconds nhưng KHÔNG nằm trong geometry.
  access_start_meters?: number;
  access_end_meters?: number;
}

// Vùng cần tránh: GeoJSON MultiPolygon [lng, lat] do HazardsService buffer sẵn từ các cảnh báo chặn đường (đỏ).
export type AvoidPolygons = {
  type: 'MultiPolygon';
  coordinates: number[][][][];
};
