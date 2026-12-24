import type { AvoidPolygons } from '../route.types';

// Valhalla giới hạn TỔNG CHU VI các vùng exclude_polygons (mặc định 10.000 m; Stadia Maps trả error_code 167 khi vượt
// — đo thật 2026-12-24, CLAUDE.md Mục 15.44). Một cảnh báo bán kính 5 km, hoặc ~6 cảnh báo 300 m, là đủ vượt. Các hàm
// thuần ở đây chọn vùng nào gửi đi và kiểm tuyến trả về có cắt vùng nào KHÔNG gửi được hay không.

// Chừa 5% vì ta tính chu vi bằng công thức phẳng, Valhalla tính theo cách của nó.
export const EXCLUDE_PERIMETER_BUDGET_M = 9500;

const METERS_PER_DEG_LAT = 110_574;
const METERS_PER_DEG_LNG_EQUATOR = 111_320;

interface LatLng {
  lat: number;
  lng: number;
}
// Vành polygon: các điểm [lng, lat] như GeoJSON.
type Ring = number[][];
type XY = [number, number];

export interface ExcludeSelection {
  included: Ring[];
  // Vùng không gửi được vì hết hạn mức chu vi — nơi gọi PHẢI tự kiểm tuyến có cắt vào không.
  omitted: Ring[];
}

// Chiếu phẳng quanh một vĩ độ (mét). Đủ chính xác ở quy mô một tỉnh, rẻ hơn haversine cho hàng nghìn điểm.
function projector(refLat: number): (lng: number, lat: number) => XY {
  const mPerLng =
    METERS_PER_DEG_LNG_EQUATOR * Math.cos((refLat * Math.PI) / 180);
  return (lng, lat) => [lng * mPerLng, lat * METERS_PER_DEG_LAT];
}

export function ringPerimeterMeters(ring: Ring): number {
  if (ring.length < 2) return 0;
  const project = projector(ring[0][1]);
  let sum = 0;
  for (let i = 0; i < ring.length; i++) {
    // Cạnh cuối nối về điểm đầu: vành đã khép kín thì cạnh này dài 0, chưa khép thì được tính đủ.
    const [ax, ay] = project(ring[i][0], ring[i][1]);
    const next = ring[(i + 1) % ring.length];
    const [bx, by] = project(next[0], next[1]);
    sum += Math.hypot(bx - ax, by - ay);
  }
  return sum;
}

function distanceToSegment(p: XY, a: XY, b: XY): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  const t =
    len2 === 0
      ? 0
      : Math.max(
          0,
          Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2),
        );
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

// Còn trong hạn mức → gửi hết (kể cả vùng xa: đường đèo có thể vòng rất rộng). Vượt hạn mức → `priority` trước, rồi
// tới vùng gần đường thẳng đầu–cuối nhất; vùng nào không nhét vừa thì bỏ qua, xét tiếp vùng nhỏ hơn phía sau.
export function selectExcludeRings(
  avoid: AvoidPolygons,
  from: LatLng,
  to: LatLng,
  priority: readonly Ring[] = [],
): ExcludeSelection {
  const rings = avoid.coordinates
    .map((polygon) => polygon[0])
    .filter((ring): ring is Ring => Array.isArray(ring) && ring.length > 0);
  const perimeters = new Map(rings.map((r) => [r, ringPerimeterMeters(r)]));
  const perimeterOf = (r: Ring): number => perimeters.get(r) ?? 0;

  if (
    rings.reduce((s, r) => s + perimeterOf(r), 0) <= EXCLUDE_PERIMETER_BUDGET_M
  ) {
    return { included: rings, omitted: [] };
  }

  const project = projector((from.lat + to.lat) / 2);
  const a = project(from.lng, from.lat);
  const b = project(to.lng, to.lat);
  const distances = new Map(
    rings.map((r) => [
      r,
      Math.min(...r.map((p) => distanceToSegment(project(p[0], p[1]), a, b))),
    ]),
  );
  const rank = (r: Ring): number => (priority.includes(r) ? 0 : 1);
  const ordered = [...rings].sort(
    (r1, r2) =>
      rank(r1) - rank(r2) ||
      (distances.get(r1) ?? 0) - (distances.get(r2) ?? 0),
  );

  const included: Ring[] = [];
  const omitted: Ring[] = [];
  let used = 0;
  for (const ring of ordered) {
    const p = perimeterOf(ring);
    if (used + p <= EXCLUDE_PERIMETER_BUDGET_M) {
      included.push(ring);
      used += p;
    } else {
      omitted.push(ring);
    }
  }
  return { included, omitted };
}

function pointInRing(x: number, y: number, ring: Ring): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

function cross(a: number[], b: number[], c: number[]): number {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
}

function segmentsIntersect(
  a: number[],
  b: number[],
  c: number[],
  d: number[],
): boolean {
  const d1 = cross(c, d, a);
  const d2 = cross(c, d, b);
  const d3 = cross(a, b, c);
  const d4 = cross(a, b, d);
  return d1 > 0 !== d2 > 0 && d3 > 0 !== d4 > 0;
}

// Tuyến ([lat, lng] như NormalizedRoute.geometry) có đi vào vùng ([lng, lat] như GeoJSON) không. Kiểm cả ĐOẠN THẲNG
// giữa hai điểm: đường thẳng dài ít điểm có thể vắt ngang vùng nhỏ mà không điểm nào nằm bên trong.
export function routeCrossesRing(
  geometry: readonly [number, number][],
  ring: Ring,
): boolean {
  const xs = ring.map((p) => p[0]);
  const ys = ring.map((p) => p[1]);
  const [minX, maxX] = [Math.min(...xs), Math.max(...xs)];
  const [minY, maxY] = [Math.min(...ys), Math.max(...ys)];

  for (let i = 0; i < geometry.length; i++) {
    const p = [geometry[i][1], geometry[i][0]];
    if (pointInRing(p[0], p[1], ring)) return true;
    if (i === 0) continue;
    const q = [geometry[i - 1][1], geometry[i - 1][0]];
    // Loại nhanh đoạn nằm hẳn ngoài khung bao của vùng (tuyến 110 km có ~2600 điểm).
    if (
      Math.max(p[0], q[0]) < minX ||
      Math.min(p[0], q[0]) > maxX ||
      Math.max(p[1], q[1]) < minY ||
      Math.min(p[1], q[1]) > maxY
    ) {
      continue;
    }
    for (let k = 0, j = ring.length - 1; k < ring.length; j = k++) {
      if (segmentsIntersect(q, p, ring[j], ring[k])) return true;
    }
  }
  return false;
}
