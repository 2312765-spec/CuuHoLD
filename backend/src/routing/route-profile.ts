// Phương tiện di chuyển của tuyến đường (CLAUDE.md Mục 15.43). Tên phía app (`car`/`motorcycle`/`foot`/`boat`)
// KHÁC tên profile của OpenRouteService — client chỉ được chọn trong danh sách này, còn tên profile ORS
// (đi vào ĐƯỜNG DẪN URL gọi ORS) luôn tra từ bảng bên dưới, KHÔNG BAO GIỜ ghép từ chuỗi client gửi.

export const ROUTE_PROFILES = ['car', 'motorcycle', 'foot', 'boat'] as const;
export type RouteProfile = (typeof ROUTE_PROFILES)[number];
// Phương tiện đi đường bộ, tính bằng OpenRouteService/Valhalla. `boat` (xuồng/ca nô) đi đường thuỷ, tính bằng
// WaterwayService (Mục 15.46) — kiểu tách riêng để trình biên dịch chặn việc gửi nhầm "boat" cho ORS.
export type LandProfile = Exclude<RouteProfile, 'boat'>;

// Mặc định giữ đúng hành vi cũ (mọi nơi chưa biết phương tiện — chọn đội tự động, đường nạn nhân xem —
// đều tính theo ô tô).
export const DEFAULT_ROUTE_PROFILE: RouteProfile = 'car';

export interface RouteProfileSpec {
  // Profile của ORS: driving-car | foot-walking.
  orsProfile: string;
  // options.avoid_features gửi kèm. Mỗi profile ORS chỉ nhận một số giá trị ("highways" dành cho
  // driving-*; profile đi bộ không nhận) nên KHÔNG dùng chung một danh sách cho mọi phương tiện.
  avoidFeatures: readonly string[];
  // true khi ORS không có profile đúng phương tiện này và tuyến chỉ là XẤP XỈ — giao diện phải nói rõ.
  approximate: boolean;
}

export const ROUTE_PROFILE_SPECS: Record<LandProfile, RouteProfileSpec> = {
  // "ferries" cho MỌI phương tiện: phà phụ thuộc lịch chạy/thời tiết, không phải đường bộ đội cứu hộ đi được ngay
  // (VD đảo Phú Quý ↔ Phan Thiết). Tài liệu ORS ghi dùng được cho driving-* và foot-*, chưa thử với key thật →
  // RoutingService có đường lùi khi ORS từ chối.
  car: {
    orsProfile: 'driving-car',
    avoidFeatures: ['ferries'],
    approximate: false,
  },
  foot: {
    orsProfile: 'foot-walking',
    avoidFeatures: ['ferries'],
    approximate: false,
  },
  // ORS (bản miễn phí) không có profile xe máy. Xấp xỉ: đường ô tô nhưng tránh cao tốc (xe máy bị cấm vào,
  // Lâm Đồng có cao tốc Liên Khương – Prenn…). Hệ quả cần nói thẳng: không dùng được các lối nhỏ xe máy đi
  // được mà ô tô không đi được, và thời gian tính theo tốc độ ô tô.
  motorcycle: {
    orsProfile: 'driving-car',
    avoidFeatures: ['highways', 'ferries'],
    approximate: true,
  },
};

// Type guard cho giá trị đến từ bên ngoài (query string...). Dùng `includes` trên mảng chứ KHÔNG tra thẳng vào
// object: `ROUTE_PROFILE_SPECS['constructor']` hay `['__proto__']` vẫn trả về thứ gì đó.
export function isRouteProfile(value: unknown): value is RouteProfile {
  return (
    typeof value === 'string' &&
    (ROUTE_PROFILES as readonly string[]).includes(value)
  );
}

// Tốc độ giả định (km/h) để ước tính thời gian từ KHOẢNG CÁCH CHIM BAY khi chưa có tuyến thật (danh sách đội gợi ý
// cho chỉ huy, thời gian đến trong sự kiện vị trí đội). Ô tô 40 km/h là con số cũ của SRS F-GIS-01; xe máy/đi bộ là
// ước lượng thô. Xuồng 15 km/h: xuồng máy chở người trên sông
// có vật cản, chậm hơn nhiều so với tốc độ tối đa của ca nô. PHẢI khớp frontend/src/constants/phuongTien.ts (`tocDoUocTinhKmh`) — có test khoá ở phuongTien.spec.ts.
export const ROUTE_PROFILE_SPEED_KMH: Record<RouteProfile, number> = {
  car: 40,
  motorcycle: 35,
  foot: 5,
  boat: 15,
};

// Số phút ước tính đi hết `distanceMeters` mét theo đường chim bay bằng phương tiện `vehicle`, làm tròn phút gần
// nhất. Phương tiện thiếu/lạ (dữ liệu cũ chưa chạy gis/18, chuỗi lạ) → tính như ô tô, giữ đúng hành vi trước đây.
export function estimateEtaMinutes(
  distanceMeters: number,
  vehicle: unknown,
): number {
  const profile = isRouteProfile(vehicle) ? vehicle : DEFAULT_ROUTE_PROFILE;
  return Math.round(
    (distanceMeters / 1000 / ROUTE_PROFILE_SPEED_KMH[profile]) * 60,
  );
}
