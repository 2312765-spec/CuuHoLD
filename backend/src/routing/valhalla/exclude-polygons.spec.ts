import type { AvoidPolygons } from '../route.types';
import {
  EXCLUDE_PERIMETER_BUDGET_M,
  ringPerimeterMeters,
  routeCrossesRing,
  selectExcludeRings,
} from './exclude-polygons';

const FROM = { lat: 11.94, lng: 108.44 };
const TO = { lat: 11.95, lng: 108.45 };

// Vòng tròn 32 cạnh khép kín [lng, lat] — cùng dạng ST_Buffer(geography) của PostGIS trả về.
function circle(lat: number, lng: number, radiusM: number): number[][] {
  const ring: number[][] = [];
  for (let i = 0; i < 32; i++) {
    const a = (2 * Math.PI * i) / 32;
    ring.push([
      lng +
        (radiusM * Math.sin(a)) / (111_320 * Math.cos((lat * Math.PI) / 180)),
      lat + (radiusM * Math.cos(a)) / 110_574,
    ]);
  }
  ring.push(ring[0]);
  return ring;
}

function avoidOf(rings: number[][][]): AvoidPolygons {
  return { type: 'MultiPolygon', coordinates: rings.map((r) => [r]) };
}

const total = (rings: number[][][]): number =>
  rings.reduce((s, r) => s + ringPerimeterMeters(r), 0);

describe('ringPerimeterMeters', () => {
  it('vòng tròn bán kính 1000 m → chu vi xấp xỉ 2πr (sai số < 2%)', () => {
    const p = ringPerimeterMeters(circle(11.94, 108.44, 1000));
    expect(
      Math.abs(p - 2 * Math.PI * 1000) / (2 * Math.PI * 1000),
    ).toBeLessThan(0.02);
  });

  it('vành không khép kín vẫn tính cả cạnh đóng', () => {
    const closed = circle(11.94, 108.44, 500);
    expect(ringPerimeterMeters(closed.slice(0, -1))).toBeCloseTo(
      ringPerimeterMeters(closed),
      3,
    );
  });
});

describe('selectExcludeRings', () => {
  it('ngân sách chừa lề dưới giới hạn 10.000 m của Valhalla', () => {
    expect(EXCLUDE_PERIMETER_BUDGET_M).toBeLessThan(10_000);
  });

  it('tổng chu vi còn trong hạn mức → gửi TẤT CẢ, kể cả vùng ở xa (giữ nguyên hành vi cũ)', () => {
    const near = circle(11.945, 108.445, 200);
    const far = circle(12.4, 107.9, 300);

    const r = selectExcludeRings(avoidOf([far, near]), FROM, TO);

    expect(r.included).toEqual([far, near]);
    expect(r.omitted).toEqual([]);
  });

  it('vượt hạn mức → ưu tiên vùng GẦN tuyến nhất, tổng không vượt ngân sách, phần còn lại nằm ở omitted', () => {
    // 20 vùng r=300 m (≈1,9 km chu vi mỗi vùng = 38 km) — đúng ca Stadia thật từ chối (error_code 167).
    const rings = Array.from({ length: 20 }, (_, i) =>
      circle(11.945 + 0.02 * (20 - i), 108.445, 300),
    );

    const r = selectExcludeRings(avoidOf(rings), FROM, TO);

    expect(total(r.included)).toBeLessThanOrEqual(EXCLUDE_PERIMETER_BUDGET_M);
    expect(r.included.length + r.omitted.length).toBe(20);
    // vùng cuối mảng là gần nhất
    expect(r.included[0]).toBe(rings[19]);
    expect(r.included).toContain(rings[16]);
    expect(r.omitted).toContain(rings[0]);
  });

  it('một vùng quá lớn (r=5000 m) không nhét vừa thì bị bỏ, nhưng KHÔNG chặn các vùng nhỏ xa hơn', () => {
    const huge = circle(11.945, 108.445, 5000);
    const small = circle(11.99, 108.5, 200);

    const r = selectExcludeRings(avoidOf([huge, small]), FROM, TO);

    expect(r.included).toEqual([small]);
    expect(r.omitted).toEqual([huge]);
  });

  it('vùng trong danh sách ưu tiên được xét trước cả vùng gần hơn', () => {
    const rings = Array.from({ length: 8 }, (_, i) =>
      circle(11.945 + 0.02 * i, 108.445, 300),
    );
    const farthest = rings[7];
    expect(selectExcludeRings(avoidOf(rings), FROM, TO).included).not.toContain(
      farthest,
    );

    const r = selectExcludeRings(avoidOf(rings), FROM, TO, [farthest]);

    expect(r.included[0]).toBe(farthest);
    expect(total(r.included)).toBeLessThanOrEqual(EXCLUDE_PERIMETER_BUDGET_M);
  });

  it('chỉ lấy vành ngoài, bỏ lỗ (hole); polygon rỗng bị bỏ qua', () => {
    const outer = circle(11.945, 108.445, 300);
    const hole = circle(11.945, 108.445, 50);

    const r = selectExcludeRings(
      { type: 'MultiPolygon', coordinates: [[outer, hole], []] },
      FROM,
      TO,
    );

    expect(r.included).toEqual([outer]);
    expect(r.omitted).toEqual([]);
  });
});

describe('routeCrossesRing', () => {
  const ring = circle(11.945, 108.445, 300);

  it('có điểm của tuyến nằm trong vùng → true', () => {
    expect(
      routeCrossesRing(
        [
          [11.94, 108.44],
          [11.945, 108.445],
          [11.95, 108.45],
        ],
        ring,
      ),
    ).toBe(true);
  });

  it('không điểm nào nằm trong nhưng ĐOẠN THẲNG giữa 2 điểm cắt ngang vùng → true', () => {
    expect(
      routeCrossesRing(
        [
          [11.945, 108.43],
          [11.945, 108.46],
        ],
        ring,
      ),
    ).toBe(true);
  });

  it('tuyến đi vòng ngoài vùng → false', () => {
    expect(
      routeCrossesRing(
        [
          [11.94, 108.43],
          [11.955, 108.43],
          [11.955, 108.46],
        ],
        ring,
      ),
    ).toBe(false);
  });
});
