// Đánh giá BỘ ẢNH của một báo cáo sạt lở/chặn đường bằng dữ liệu đo lúc chụp (hướng la bàn, GPS,
// giờ máy, mã băm file) — hàm thuần, không đụng DB/mạng nên test được trọn vẹn.
//
// ⚠️ Giới hạn phải nói thẳng: mọi dữ liệu này do TRÌNH DUYỆT gửi lên, ai gọi thẳng API đều có thể
// bịa. Vì vậy kết quả ở đây chỉ là CỜ THÔNG TIN cho quản trị viên (ok / warn / risk), tuyệt đối
// không dùng để tự duyệt hay tự từ chối. Giá trị của nó: người dùng bình thường chụp đúng cách sẽ
// không có cờ nào, còn ảnh gửi lười (một ảnh chụp lặp, ảnh cũ, ảnh dùng lại, gửi từ máy tính)
// sẽ lộ ra ngay để người duyệt biết nên xem kỹ hơn.

// Số ảnh bắt buộc cho mỗi báo cáo: 4 góc nhìn khác nhau để người duyệt tin được nhanh hơn.
export const MIN_PHOTOS = 4;
// Trần để chặn gửi hàng chục ảnh làm nặng DB (mỗi ảnh ≤ 2 MB).
export const MAX_PHOTOS = 8;

// Hai ảnh coi là CÙNG một góc nhìn khi la bàn lệch dưới ngần này (độ) VÀ người chụp không đi chỗ khác.
const MIN_HEADING_SEPARATION_DEG = 30;
// Người chụp đi xa hơn ngần này (mét) giữa hai ảnh thì là góc nhìn khác dù la bàn chưa quay. 10 m
// lớn hơn sai số GPS ngoài trời tốt (3–8 m) nhưng nhỏ hơn bước đi vài giây.
const MIN_POSITION_SEPARATION_M = 10;
// Ảnh chụp cách điểm báo cáo xa hơn ngần này (mét) là bất thường. 300 m chừa chỗ cho GPS vùng núi
// sai tới vài trăm mét mà vẫn bắt được ảnh chụp ở nơi khác hẳn.
const MAX_PHOTO_DISTANCE_FROM_REPORT_M = 300;
// Lệch giữa đồng hồ máy người chụp và máy chủ. 30 phút đủ rộng cho người chụp xong mới ngồi điền
// form, nhưng bắt được ảnh cũ hoặc đồng hồ chỉnh sai.
const MAX_CLOCK_SKEW_MS = 30 * 60 * 1000;
// Bốn ảnh phải chụp liền một mạch tại hiện trường.
const MAX_CAPTURE_SPREAD_MS = 10 * 60 * 1000;

const EARTH_RADIUS_M = 6_371_008.8;

export interface CapturedPhoto {
  // SHA-256 (hex) của chính file ảnh gửi lên — phát hiện ảnh lặp và ảnh dùng lại.
  sha256: string;
  // Giờ máy người chụp (ISO 8601) lúc bấm chụp.
  capturedAt: string | null;
  // Hướng la bàn 0–359° (0 = Bắc), null nếu máy không có/không cấp quyền cảm biến.
  headingDeg: number | null;
  lat: number | null;
  lng: number | null;
  accuracyM: number | null;
}

export type VerificationFlag =
  | 'heading_missing'
  | 'views_not_distinct'
  | 'gps_missing'
  | 'gps_far_from_report'
  | 'time_missing'
  | 'time_stale'
  | 'time_spread'
  | 'duplicate_photo'
  | 'reused_photo'
  | 'desktop_device'
  // Hai cờ dưới do bộ phát hiện ảnh AI (ai-detection.ts) sinh ra, gộp chung để tính mức tin cậy.
  | 'ai_metadata'
  | 'ai_suspected';

export type VerificationLevel = 'ok' | 'warn' | 'risk';

// Cờ cho thấy khả năng làm giả/gian lận rõ rệt (khác "thiếu dữ liệu" hay "bất thường nhẹ").
const RISK_FLAGS: ReadonlySet<VerificationFlag> = new Set<VerificationFlag>([
  'duplicate_photo',
  'reused_photo',
  'ai_metadata',
  'ai_suspected',
]);

export interface CaptureSetInput {
  photos: readonly CapturedPhoto[];
  // Vị trí cuối cùng người dùng gửi kèm báo cáo.
  report: { lat: number; lng: number };
  now: Date;
  // null = không biết (không có User-Agent) — KHÔNG gắn cờ khi không biết.
  deviceIsMobile: boolean | null;
  // Mã băm các ảnh đã nằm trong báo cáo KHÁC.
  knownHashes?: ReadonlySet<string>;
}

export interface CaptureEvaluation {
  flags: VerificationFlag[];
}

// Khoảng cách góc ngắn nhất giữa hai hướng la bàn, vòng qua 0°/360°.
export function angularDistanceDeg(a: number, b: number): number {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}

// Khoảng cách haversine (mét) trên mặt cầu — đủ chính xác cho ngưỡng hàng chục–trăm mét ở đây.
export function distanceMeters(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number },
): number {
  const rad = (deg: number): number => (deg * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

// true = điện thoại/máy tính bảng, false = máy tính để bàn, null = không đủ thông tin.
// User-Agent do client tự khai nên chỉ là gợi ý, không phải bằng chứng.
export function isMobileUserAgent(
  userAgent: string | undefined,
): boolean | null {
  if (!userAgent) return null;
  return /Android|iPhone|iPad|iPod|Mobile|Windows Phone/i.test(userAgent);
}

export function levelFromFlags(
  flags: readonly VerificationFlag[],
): VerificationLevel {
  if (flags.some((f) => RISK_FLAGS.has(f))) return 'risk';
  return flags.length > 0 ? 'warn' : 'ok';
}

function hasPosition(
  p: CapturedPhoto,
): p is CapturedPhoto & { lat: number; lng: number } {
  return p.lat !== null && p.lng !== null;
}

function movedApart(a: CapturedPhoto, b: CapturedPhoto): boolean {
  if (!hasPosition(a) || !hasPosition(b)) return false;
  return distanceMeters(a, b) >= MIN_POSITION_SEPARATION_M;
}

function sameView(a: CapturedPhoto, b: CapturedPhoto): boolean {
  if (a.headingDeg === null || b.headingDeg === null) return false;
  return (
    angularDistanceDeg(a.headingDeg, b.headingDeg) <
      MIN_HEADING_SEPARATION_DEG && !movedApart(a, b)
  );
}

// Gom tham lam: ảnh nào cùng góc nhìn với một ảnh đại diện có sẵn thì thuộc nhóm đó.
function countDistinctViews(photos: readonly CapturedPhoto[]): number {
  const representatives: CapturedPhoto[] = [];
  for (const p of photos) {
    if (!representatives.some((r) => sameView(r, p))) representatives.push(p);
  }
  return representatives.length;
}

export function evaluateCaptureSet(input: CaptureSetInput): CaptureEvaluation {
  const { photos, report, now } = input;
  const flags = new Set<VerificationFlag>();

  if (input.deviceIsMobile === false) flags.add('desktop_device');

  // --- Góc chụp ---
  if (photos.some((p) => p.headingDeg === null)) {
    // Chưa biết hướng ≠ "cùng hướng": không kết luận trùng góc khi thiếu dữ liệu.
    flags.add('heading_missing');
  } else if (countDistinctViews(photos) < MIN_PHOTOS) {
    flags.add('views_not_distinct');
  }

  // --- GPS lúc chụp ---
  if (photos.some((p) => !hasPosition(p))) flags.add('gps_missing');
  if (
    photos.some(
      (p) =>
        hasPosition(p) &&
        distanceMeters(p, report) > MAX_PHOTO_DISTANCE_FROM_REPORT_M,
    )
  ) {
    flags.add('gps_far_from_report');
  }

  // --- Giờ chụp ---
  const times = photos.map((p) =>
    p.capturedAt ? Date.parse(p.capturedAt) : NaN,
  );
  if (times.some((t) => Number.isNaN(t))) flags.add('time_missing');
  const validTimes = times.filter((t) => !Number.isNaN(t));
  if (validTimes.some((t) => Math.abs(t - now.getTime()) > MAX_CLOCK_SKEW_MS)) {
    flags.add('time_stale');
  }
  if (
    validTimes.length >= 2 &&
    Math.max(...validTimes) - Math.min(...validTimes) > MAX_CAPTURE_SPREAD_MS
  ) {
    flags.add('time_spread');
  }

  // --- Ảnh lặp / dùng lại ---
  const hashes = photos.map((p) => p.sha256);
  if (new Set(hashes).size < hashes.length) flags.add('duplicate_photo');
  if (input.knownHashes && hashes.some((h) => input.knownHashes?.has(h))) {
    flags.add('reused_photo');
  }

  return { flags: [...flags] };
}
