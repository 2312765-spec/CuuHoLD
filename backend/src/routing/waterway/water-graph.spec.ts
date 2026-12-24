import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { distanceMeters, WaterGraph } from './water-graph';
import type { WaterwayData, WaterwayGrid } from './water-graph';

// Dữ liệu nhỏ tự dựng quanh (11.0, 108.0). 0,01 độ ≈ 1,1 km.
type LatLng = [number, number];
const E5 = 100_000;

// [lat, lng]… → chuỗi số nguyên 1e5: điểm đầu tuyệt đối, các điểm sau là hiệu (đúng dạng script dựng dữ liệu ghi ra).
function encodeLine(points: LatLng[]): number[] {
  const out: number[] = [];
  let [pLat, pLng] = [0, 0];
  for (const [lat, lng] of points) {
    const la = Math.round(lat * E5);
    const ln = Math.round(lng * E5);
    out.push(la - pLat, ln - pLng);
    [pLat, pLng] = [la, ln];
  }
  return out;
}
function data(
  lines: { name?: string; points: LatLng[] }[],
  grids: WaterwayGrid[] = [],
): WaterwayData {
  const names = [...new Set(lines.flatMap((l) => (l.name ? [l.name] : [])))];
  return {
    v: 1,
    source: 'test',
    generated: '2026-12-24',
    names: [...names, 'Biển'],
    lines: lines.map((l) => ({
      n: l.name ? names.indexOf(l.name) : -1,
      p: encodeLine(l.points),
    })),
    grids: grids.map((g) => ({ ...g, n: names.length })),
  };
}
// '#' = nước, '.' = đất. Hàng ĐẦU là phía BẮC cho dễ nhìn; dữ liệu thật hàng 0 là phía nam.
function grid(rows: string[]): WaterwayGrid {
  const south = [...rows].reverse();
  return {
    n: 0,
    lat0: 11 * E5,
    lng0: 108 * E5,
    dLat: 1000,
    dLng: 1000,
    rows: south.length,
    cols: south[0].length,
    cells: south.join('').replace(/#/g, '1').replace(/\./g, '0'),
  };
}

describe('WaterGraph — sông', () => {
  const RIVER: LatLng[] = [
    [11.0, 108.0],
    [11.0, 108.01],
    [11.01, 108.02],
    [11.02, 108.02],
  ];

  it('đi dọc sông theo đúng các điểm của sông, quãng đường nước = tổng các đoạn', () => {
    const g = new WaterGraph(data([{ name: 'Sông A', points: RIVER }]));

    const r = g.route({ lat: 11.0, lng: 108.0 }, { lat: 11.02, lng: 108.02 });

    expect(r?.points).toEqual(RIVER);
    const expected = RIVER.slice(1).reduce(
      (s, p, i) => s + distanceMeters(RIVER[i][0], RIVER[i][1], p[0], p[1]),
      0,
    );
    expect(r?.waterMeters).toBeCloseTo(expected, 3);
    expect(r?.accessStartMeters).toBeCloseTo(0, 3);
    expect(r?.accessEndMeters).toBeCloseTo(0, 3);
  });

  it('hai sông nối nhau tại điểm chung → đi qua được; có hai lối thì chọn lối NGẮN hơn', () => {
    const g = new WaterGraph(
      data([
        {
          name: 'Nhánh dài',
          points: [
            [11.0, 108.0],
            [11.05, 108.01],
            [11.0, 108.02],
          ],
        },
        {
          name: 'Nhánh ngắn',
          points: [
            [11.0, 108.0],
            [11.001, 108.01],
            [11.0, 108.02],
          ],
        },
        {
          name: 'Hạ lưu',
          points: [
            [11.0, 108.02],
            [11.0, 108.03],
          ],
        },
      ]),
    );

    const r = g.route({ lat: 11.0, lng: 108.0 }, { lat: 11.0, lng: 108.03 });

    expect(r?.points).toEqual([
      [11.0, 108.0],
      [11.001, 108.01],
      [11.0, 108.02],
      [11.0, 108.03],
    ]);
    expect(r?.legs.map((l) => l.name)).toEqual(['Nhánh ngắn', 'Hạ lưu']);
  });

  it('người ở cách mép nước vài trăm mét → nối vào điểm nước gần nhất và báo khoảng cách lên/xuống nước', () => {
    const g = new WaterGraph(data([{ name: 'Sông A', points: RIVER }]));

    const r = g.route(
      { lat: 10.997, lng: 108.0 },
      { lat: 11.02, lng: 108.024 },
    );

    expect(r?.points[0]).toEqual([11.0, 108.0]);
    expect(r?.accessStartMeters).toBeGreaterThan(320);
    expect(r?.accessStartMeters).toBeLessThan(345);
    expect(r?.accessEndMeters).toBeGreaterThan(420);
  });

  it('một đầu ở xa mọi mặt nước hơn 2 km → null (không có tuyến đường thuỷ)', () => {
    const g = new WaterGraph(data([{ name: 'Sông A', points: RIVER }]));

    expect(
      g.route({ lat: 11.0, lng: 108.0 }, { lat: 11.05, lng: 108.05 }),
    ).toBeNull();
  });

  it('hai mặt nước không thông nhau (đập, thác cắt đôi sông) → null', () => {
    const g = new WaterGraph(
      data([
        {
          name: 'Thượng lưu',
          points: [
            [11.0, 108.0],
            [11.0, 108.02],
          ],
        },
        {
          name: 'Hạ lưu',
          points: [
            [11.0, 108.03],
            [11.0, 108.06],
          ],
        },
      ]),
    );

    expect(
      g.route({ lat: 11.0, lng: 108.0 }, { lat: 11.0, lng: 108.06 }),
    ).toBeNull();
  });

  it('điểm nước gần nhất thuộc ao cụt, cách xa hơn một chút là sông thông tới đích → chọn sông', () => {
    const g = new WaterGraph(
      data([
        {
          name: 'Ao cụt',
          points: [
            [11.001, 108.0],
            [11.0012, 108.0002],
          ],
        },
        {
          name: 'Sông',
          points: [
            [10.997, 108.0],
            [10.997, 108.03],
          ],
        },
      ]),
    );

    const r = g.route({ lat: 11.0, lng: 108.0 }, { lat: 10.997, lng: 108.03 });

    expect(r?.points[0]).toEqual([10.997, 108.0]);
  });

  it('hai đầu nối vào cùng một điểm nước (không đi nước mét nào) → null', () => {
    const g = new WaterGraph(data([{ name: 'Sông A', points: RIVER }]));

    expect(
      g.route({ lat: 11.0, lng: 108.0 }, { lat: 11.0005, lng: 108.0 }),
    ).toBeNull();
  });
});

describe('WaterGraph — biển, hồ (lưới)', () => {
  it('mặt nước trống → đường THẲNG, không gấp khúc theo ô lưới', () => {
    const g = new WaterGraph(
      data([], [grid(['######', '######', '######', '######'])]),
    );

    const r = g.route({ lat: 11.0, lng: 108.0 }, { lat: 11.02, lng: 108.05 });

    expect(r?.points).toEqual([
      [11.0, 108.0],
      [11.02, 108.05],
    ]);
    expect(r?.waterMeters).toBeCloseTo(
      distanceMeters(11.0, 108.0, 11.02, 108.05),
      3,
    );
    expect(r?.legs.map((l) => l.name)).toEqual(['Biển']);
  });

  it('có đảo chắn giữa → đi vòng, không đoạn nào cắt qua ô đất', () => {
    const g = new WaterGraph(
      data([], [grid(['#######', '#######', '..###..', '#..#..#', '#######'])]),
    );
    const from = { lat: 11.01, lng: 108.0 };
    const to = { lat: 11.01, lng: 108.06 };

    const r = g.route(from, to);

    expect(r).not.toBeNull();
    expect(r?.points.length).toBeGreaterThan(2);
    expect(r?.waterMeters).toBeGreaterThan(
      distanceMeters(from.lat, from.lng, to.lat, to.lng),
    );
  });

  it('hai ô nước chỉ chạm góc nhau (bờ kẹp hai bên) → không lách qua khe', () => {
    const g = new WaterGraph(data([], [grid(['..##', '##..'])]));

    expect(
      g.route({ lat: 11.0, lng: 108.0 }, { lat: 11.01, lng: 108.03 }),
    ).toBeNull();
  });

  it('sông đổ ra biển qua đoạn nối trùng toạ độ ô lưới → đi liền từ sông ra biển', () => {
    const g = new WaterGraph(
      data(
        [
          {
            name: 'Sông Cà Ty',
            points: [
              [11.04, 108.0],
              [11.02, 108.0],
              [11.01, 108.0],
            ],
          },
        ],
        [grid(['####', '####'])],
      ),
    );

    const r = g.route({ lat: 11.04, lng: 108.0 }, { lat: 11.0, lng: 108.03 });

    expect(r?.legs.map((l) => l.name)).toEqual(['Sông Cà Ty', 'Biển']);
    expect(r?.points[0]).toEqual([11.04, 108.0]);
    expect(r?.points.at(-1)).toEqual([11.0, 108.03]);
  });
});

describe('WaterGraph.create — dựng chia nhỏ', () => {
  const that = JSON.parse(
    readFileSync(join(__dirname, 'data', 'lamdong-waterways.json'), 'utf8'),
  ) as WaterwayData;

  it('nhường event loop nhiều lần trong lúc dựng (server miễn phí mất ~10 giây), kết quả y như dựng một lượt', async () => {
    let luotKhacChenVao = 0;
    let xong = false;
    const chen = (): void => {
      luotKhacChenVao++;
      if (!xong) setImmediate(chen);
    };
    setImmediate(chen);

    const g = await WaterGraph.create(that);
    xong = true;

    expect(luotKhacChenVao).toBeGreaterThanOrEqual(3);
    const motLuot = new WaterGraph(that);
    expect(g.nodeCount).toBe(motLuot.nodeCount);
    const [phanThiet, phuQuy] = [
      { lat: 10.9235, lng: 108.1035 },
      { lat: 10.543, lng: 108.931 },
    ];
    expect(g.route(phanThiet, phuQuy)).not.toBeNull();
    expect(g.route(phanThiet, phuQuy)).toEqual(
      motLuot.route(phanThiet, phuQuy),
    );
  });
});
