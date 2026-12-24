// Dựng src/routing/waterway/data/lamdong-waterways.json — đồ thị mặt nước cho tuyến đường thuỷ (CLAUDE.md Mục 15.46).
//
// Nguồn: Overture Maps, theme "base" (water + infrastructure), lấy từ OpenStreetMap — © OpenStreetMap contributors,
// Overture Maps Foundation, giấy phép ODbL. Đọc thẳng file GeoParquet trên S3 công khai, chỉ tải phần có trong khung
// toạ độ tỉnh (~10 giây). Không dùng Overpass như build:places vì cần sẵn đa giác biển và danh sách đập/thác.
//
// Chạy: npm run build:waterways            (bản phát hành mới nhất)
//       OVERTURE_RELEASE=2026-12-16.0 npm run build:waterways
//
// Quy tắc an toàn (nhầm thì chỉ xuồng cứu hộ vào chỗ chết người):
//   - Chỉ trục `river`. Bỏ kênh: đa số là mương thuỷ lợi hẹp hoặc kênh dẫn vào tua-bin thuỷ điện.
//   - Bỏ đoạn ngầm (tunnel/culvert), boat=no, cạn theo mùa.
//   - CẮT sông tại đập, tràn và thác — xuồng không qua được.

import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  asyncBufferFromUrl,
  parquetMetadataAsync,
  parquetReadObjects,
} from 'hyparquet';
import { compressors } from 'hyparquet-compressors';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const OUTLINE_FILE = path.join(
  ROOT,
  '../frontend/public/data/lamdong-outline.geojson',
);
const OUT_FILE = path.join(
  ROOT,
  'src/routing/waterway/data/lamdong-waterways.json',
);
const BUCKET = 'https://overturemaps-us-west-2.s3.us-west-2.amazonaws.com';
const BOX = { w: 107.2, s: 9.95, e: 109.1, n: 12.85 };

const E5 = 100_000;
const M_LAT = 110_574;
const M_LNG = 111_320 * Math.cos((11.6 * Math.PI) / 180);
const M_LNG_MAX = 111_320; // làm tròn lên cho các khoảng cách an toàn

const OUTSIDE_MARGIN_M = 3000; // sông ranh giới (Đồng Nai, Krông Nô) chạy ngoằn ngoèo hai bên ranh
const SIMPLIFY_M = 8;
const MAX_SPACING_M = 150; // người ở bờ được nối vào ĐỈNH gần nhất → đỉnh không được thưa
const DAM_CLEARANCE_M = 40;
const WATERFALL_CLEARANCE_M = 80;
const MIN_LAKE_KM2 = 0.15; // giữ được Hồ Xuân Hương (Đà Lạt)
// Hồ nhỏ dùng lưới mịn (55 m) để không mất các nhánh hẹp; hồ lớn 110 m cho đỡ nặng.
const lakeStep = (km2) => (km2 < 6 ? 50 : 100);
const SEA_STEP = 1000; // 0,01° ≈ 1,1 km
const SEA_CLEARANCE = 0.004; // ô biển phải cách bờ/đảo ~440 m
const MIN_COMPONENT_M = 1000;
const LAKE_CLASSES = new Set(['lake', 'reservoir', 'water', 'lagoon', 'oxbow']);

// ---------- tải dữ liệu ----------
async function listFiles(release, type) {
  const url = `${BUCKET}/?list-type=2&prefix=release/${release}/theme=base/type=${type}/`;
  const xml = await (await fetch(url)).text();
  return [...xml.matchAll(/<Key>([^<]+\.parquet)<\/Key>/g)].map((m) => m[1]);
}
async function latestRelease() {
  const xml = await (
    await fetch(`${BUCKET}/?list-type=2&prefix=release/&delimiter=/`)
  ).text();
  const all = [...xml.matchAll(/release\/([\d.-]+)\//g)].map((m) => m[1]);
  if (all.length === 0)
    throw new Error('Không đọc được danh sách bản Overture');
  return all.sort().at(-1);
}
async function fetchFeatures(release, type, columns) {
  const files = await listFiles(release, type);
  if (files.length === 0) throw new Error(`Bản ${release} không có ${type}`);
  const stat = (rg, name, key) =>
    rg.columns.find((c) => c.meta_data.path_in_schema.join('.') === name)
      ?.meta_data.statistics?.[key];
  const out = [];
  await Promise.all(
    files.map(async (key) => {
      const file = await asyncBufferFromUrl({ url: `${BUCKET}/${key}` });
      const metadata = await parquetMetadataAsync(file);
      let row = 0;
      for (const rg of metadata.row_groups) {
        const count = Number(rg.num_rows);
        const [w, e, s, n] = [
          stat(rg, 'bbox.xmin', 'min_value'),
          stat(rg, 'bbox.xmax', 'max_value'),
          stat(rg, 'bbox.ymin', 'min_value'),
          stat(rg, 'bbox.ymax', 'max_value'),
        ];
        if (w === undefined || overlaps(w, s, e, n)) {
          const rows = await parquetReadObjects({
            file,
            metadata,
            compressors,
            columns,
            rowStart: row,
            rowEnd: row + count,
          });
          out.push(
            ...rows.filter((r) =>
              overlaps(r.bbox.xmin, r.bbox.ymin, r.bbox.xmax, r.bbox.ymax),
            ),
          );
        }
        row += count;
      }
    }),
  );
  // Thứ tự file tải về không cố định → sắp lại để chạy hai lần ra đúng một kết quả.
  return out.sort((a, b) => (a.id < b.id ? -1 : 1));
}
const overlaps = (w, s, e, n) =>
  w <= BOX.e && e >= BOX.w && s <= BOX.n && n >= BOX.s;

// ---------- hình học (toạ độ [lng, lat] như GeoJSON) ----------
const xy = ([lng, lat]) => [lng * M_LNG, lat * M_LAT];
const dist = (a, b) => Math.hypot((a[0] - b[0]) * M_LNG, (a[1] - b[1]) * M_LAT);
const lineLength = (c) => c.slice(1).reduce((s, p, i) => s + dist(c[i], p), 0);

function pointToSegment(p, a, b) {
  const [[px, py], [ax, ay], [bx, by]] = [xy(p), xy(a), xy(b)];
  const [dx, dy] = [bx - ax, by - ay];
  const len2 = dx * dx + dy * dy;
  const t =
    len2 === 0
      ? 0
      : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}
function crosses(a, b, c, d) {
  const side = (p, q, r) =>
    (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  return (
    side(c, d, a) > 0 !== side(c, d, b) > 0 &&
    side(a, b, c) > 0 !== side(a, b, d) > 0
  );
}
const segmentDistance = (a, b, c, d) =>
  crosses(a, b, c, d)
    ? 0
    : Math.min(
        pointToSegment(a, c, d),
        pointToSegment(b, c, d),
        pointToSegment(c, a, b),
        pointToSegment(d, a, b),
      );
function inRing([x, y], ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi)
      inside = !inside;
  }
  return inside;
}
const polygonsOf = (g) =>
  g.type === 'Polygon'
    ? [g.coordinates]
    : g.type === 'MultiPolygon'
      ? g.coordinates
      : [];
function boundsOf(points) {
  const b = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of points) {
    b[0] = Math.min(b[0], x);
    b[1] = Math.min(b[1], y);
    b[2] = Math.max(b[2], x);
    b[3] = Math.max(b[3], y);
  }
  return b;
}
class Area {
  constructor(polygons) {
    this.parts = polygons.map((rings) => ({ rings, b: boundsOf(rings[0]) }));
  }
  has(p) {
    return this.parts.some(
      ({ rings, b }) =>
        p[0] >= b[0] &&
        p[0] <= b[2] &&
        p[1] >= b[1] &&
        p[1] <= b[3] &&
        inRing(p, rings[0]) &&
        !rings.slice(1).some((hole) => inRing(p, hole)),
    );
  }
  get bounds() {
    return boundsOf(
      this.parts.flatMap(({ b }) => [
        [b[0], b[1]],
        [b[2], b[3]],
      ]),
    );
  }
}
function ringAreaKm2(ring) {
  let s = 0;
  for (let i = 0; i < ring.length; i++) {
    const [p, q] = [xy(ring[i]), xy(ring[(i + 1) % ring.length])];
    s += p[0] * q[1] - q[0] * p[1];
  }
  return Math.abs(s) / 2 / 1e6;
}
function simplify(line, tolerance) {
  if (line.length < 3) return line;
  const keep = new Uint8Array(line.length);
  keep[0] = keep[line.length - 1] = 1;
  const stack = [[0, line.length - 1]];
  while (stack.length > 0) {
    const [i, j] = stack.pop();
    let [worst, at] = [tolerance, -1];
    for (let k = i + 1; k < j; k++) {
      const d = pointToSegment(line[k], line[i], line[j]);
      if (d > worst) [worst, at] = [d, k];
    }
    if (at < 0) continue;
    keep[at] = 1;
    stack.push([i, at], [at, j]);
  }
  return line.filter((_, i) => keep[i]);
}
function densify(line, spacing) {
  const out = [line[0]];
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1], line[i]];
    const parts = Math.ceil(dist(a, b) / spacing);
    for (let k = 1; k <= parts; k++)
      out.push([
        a[0] + ((b[0] - a[0]) * k) / parts,
        a[1] + ((b[1] - a[1]) * k) / parts,
      ]);
  }
  return out;
}
const round5 = ([lng, lat]) => [
  Math.round(lng * E5) / E5,
  Math.round(lat * E5) / E5,
];
const keyOf = ([lng, lat]) => `${Math.round(lng * E5)},${Math.round(lat * E5)}`;

// ---------- đập, tràn, thác ----------
function buildObstacles(infrastructure, water) {
  const list = [];
  const add = (clearance, segments, area = null) => {
    const b = boundsOf(segments.flat());
    const [mx, my] = [clearance / M_LNG, clearance / M_LAT];
    list.push({
      clearance,
      segments,
      area,
      b: [b[0] - mx, b[1] - my, b[2] + mx, b[3] + my],
    });
  };
  const addGeometry = (g, clearance) => {
    const pairs = (c) => c.slice(1).map((p, i) => [c[i], p]);
    if (g.type === 'Point') add(clearance, [[g.coordinates, g.coordinates]]);
    else if (g.type === 'LineString') add(clearance, pairs(g.coordinates));
    else
      for (const rings of polygonsOf(g))
        add(clearance, pairs(rings[0]), new Area([rings]));
  };
  for (const f of infrastructure)
    if (f.class === 'dam' || f.class === 'weir')
      addGeometry(f.geometry, DAM_CLEARANCE_M);
  for (const f of water)
    if (f.class === 'waterfall') addGeometry(f.geometry, WATERFALL_CLEARANCE_M);

  const blocked = (a, b) => {
    const [w, e] = [Math.min(a[0], b[0]), Math.max(a[0], b[0])];
    const [s, n] = [Math.min(a[1], b[1]), Math.max(a[1], b[1])];
    return list.some(
      (o) =>
        w <= o.b[2] &&
        e >= o.b[0] &&
        s <= o.b[3] &&
        n >= o.b[1] &&
        (o.area?.has(a) ||
          o.segments.some(
            ([c, d]) => segmentDistance(a, b, c, d) <= o.clearance,
          )),
    );
  };
  // Điểm nằm trong/sát vật cản. Ô lưới phải cách đập ít nhất 3/4 bước lưới: cạnh chéo dài 1,42 bước, nên nếu cạnh vắt
  // qua đập thì luôn có một đầu gần đập hơn 0,71 bước → bị loại, không cạnh nào lọt.
  const near = (p, meters) =>
    list.some((o) => {
      const m = Math.max(meters, o.clearance);
      const [mx, my] = [m / M_LNG, m / M_LAT];
      return (
        p[0] >= o.b[0] - mx &&
        p[0] <= o.b[2] + mx &&
        p[1] >= o.b[1] - my &&
        p[1] <= o.b[3] + my &&
        (o.area?.has(p) ||
          o.segments.some(([c, d]) => pointToSegment(p, c, d) <= m))
      );
    });
  // Kiểm lại thành phẩm: số cạnh (sông, chỗ nối, lưới) cắt thẳng qua thân đập/tràn. Phải bằng 0.
  const countCrossings = (lines, grids) => {
    let count = 0;
    const cut = (a, b) =>
      list.some(
        (o) =>
          Math.min(a[0], b[0]) <= o.b[2] &&
          Math.max(a[0], b[0]) >= o.b[0] &&
          Math.min(a[1], b[1]) <= o.b[3] &&
          Math.max(a[1], b[1]) >= o.b[1] &&
          o.segments.some(([c, d]) => crosses(a, b, c, d)),
      );
    for (const { c } of lines)
      for (let i = 1; i < c.length; i++) if (cut(c[i - 1], c[i])) count++;
    for (const g of grids) {
      const water = (r, c) =>
        r < g.rows && c >= 0 && c < g.cols && g.cells[r * g.cols + c] === '1';
      const at = (r, c) => [
        (g.lng0 + c * g.dLng) / E5,
        (g.lat0 + r * g.dLat) / E5,
      ];
      for (let r = 0; r < g.rows; r++)
        for (let c = 0; c < g.cols; c++) {
          if (!water(r, c)) continue;
          for (const [dr, dc] of [
            [0, 1],
            [1, 0],
            [1, 1],
            [1, -1],
          ])
            if (water(r + dr, c + dc) && cut(at(r, c), at(r + dr, c + dc)))
              count++;
        }
    }
    return count;
  };
  return { count: list.length, blocked, near, countCrossings };
}

// ---------- lưới biển/hồ ----------
function buildGrid(area, step, isWater) {
  const [w, s, e, n] = area.bounds;
  const lng0 = Math.floor((Math.max(w, BOX.w) * E5) / step) * step;
  const lat0 = Math.floor((Math.max(s, BOX.s) * E5) / step) * step;
  const cols = Math.floor((Math.min(e, BOX.e) * E5 - lng0) / step) + 1;
  const rows = Math.floor((Math.min(n, BOX.n) * E5 - lat0) / step) + 1;
  let cells = '';
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++)
      cells += isWater([(lng0 + c * step) / E5, (lat0 + r * step) / E5])
        ? '1'
        : '0';
  return { n: 0, lat0, lng0, dLat: step, dLng: step, rows, cols, cells };
}
// Các nút nước của lưới quanh một điểm, gần nhất trước.
function gridNodesNear(g, p, maxM) {
  const [c0, r0] = [
    (p[0] * E5 - g.lng0) / g.dLng,
    (p[1] * E5 - g.lat0) / g.dLat,
  ];
  const reach = Math.ceil(maxM / ((g.dLat / E5) * M_LNG)) + 1;
  const found = [];
  for (let r = Math.floor(r0) - reach; r <= r0 + reach; r++)
    for (let c = Math.floor(c0) - reach; c <= c0 + reach; c++) {
      if (r < 0 || c < 0 || r >= g.rows || c >= g.cols) continue;
      if (g.cells[r * g.cols + c] !== '1') continue;
      const q = [(g.lng0 + c * g.dLng) / E5, (g.lat0 + r * g.dLat) / E5];
      const d = dist(p, q);
      if (d <= maxM) found.push({ q, d });
    }
  return found.sort((a, b) => a.d - b.d);
}

// ---------- chính ----------
async function main() {
  const release = process.env.OVERTURE_RELEASE || (await latestRelease());
  console.log(`Overture ${release}: đang tải...`);
  const common = ['id', 'bbox', 'geometry', 'class', 'names', 'source_tags'];
  const [water, infrastructure, outlineJson] = await Promise.all([
    fetchFeatures(release, 'water', [...common, 'is_intermittent']),
    fetchFeatures(release, 'infrastructure', common),
    readFile(OUTLINE_FILE, 'utf8').then(JSON.parse),
  ]);
  const nameOf = (f) =>
    f.names?.primary?.normalize('NFC').trim().replace(/\s+/g, ' ') || null;
  const tagOf = (f, k) => f.source_tags?.[k];

  // mapshaper ghi GeometryCollection; nhận cả FeatureCollection phòng khi build:outline đổi định dạng.
  const outlinePolygons = (
    outlineJson.geometries ?? outlineJson.features.map((f) => f.geometry)
  ).flatMap(polygonsOf);
  const province = new Area(outlinePolygons);
  const borders = outlinePolygons.flatMap(([ring]) =>
    ring.slice(1).map((p, i) => [ring[i], p]),
  );
  const nearProvince = (p) =>
    province.has(p) ||
    borders.some(([a, b]) => pointToSegment(p, a, b) <= OUTSIDE_MARGIN_M);

  const obstacles = buildObstacles(infrastructure, water);
  const names = [];
  const nameIndex = (n) => {
    if (n === null) return -1;
    if (!names.includes(n)) names.push(n);
    return names.indexOf(n);
  };

  // 1. Sông
  const rivers = water.filter(
    (f) =>
      f.class === 'river' &&
      f.geometry.type === 'LineString' &&
      !f.is_intermittent &&
      tagOf(f, 'intermittent') !== 'yes' &&
      tagOf(f, 'boat') !== 'no' &&
      !(tagOf(f, 'tunnel') && tagOf(f, 'tunnel') !== 'no'),
  );
  const uses = new Map();
  for (const f of rivers)
    for (const k of new Set(f.geometry.coordinates.map(keyOf)))
      uses.set(k, (uses.get(k) ?? 0) + 1);
  const lines = [];
  const mouths = []; // hai đầu GỐC của mỗi con sông trên bản đồ (không phải chỗ bị cắt vì đập)
  let cuts = 0;
  for (const f of rivers) {
    const n = nameIndex(nameOf(f));
    const c = f.geometry.coordinates;
    mouths.push({ p: c[0], n }, { p: c.at(-1), n });
    // Tách tại ngã ba sông trước khi giản lược, để hai sông vẫn dùng chung đúng một đỉnh.
    const chains = [];
    let chain = [c[0]];
    for (let i = 1; i < c.length; i++) {
      chain.push(c[i]);
      if (i === c.length - 1 || uses.get(keyOf(c[i])) > 1) {
        chains.push(chain);
        chain = [c[i]];
      }
    }
    for (const raw of chains) {
      const points = densify(simplify(raw, SIMPLIFY_M), MAX_SPACING_M);
      let run = [];
      const flush = () => {
        if (run.length > 1) lines.push({ n, c: run });
        run = [];
      };
      for (let i = 1; i < points.length; i++) {
        const [a, b] = [points[i - 1], points[i]];
        const dam = obstacles.blocked(a, b);
        if (dam) cuts++;
        if (dam || !nearProvince(a) || !nearProvince(b)) {
          flush();
          continue;
        }
        if (run.length === 0) run.push(round5(a));
        run.push(round5(b));
      }
      flush();
    }
  }

  // 2. Hồ
  const grids = [];
  let links = 0;
  const riverVertices = lines.flatMap(({ n, c }) => c.map((p) => ({ p, n })));
  const linkTo = (p, n, q) => {
    lines.push({ n, c: [round5(p), round5(q)] });
    links++;
  };
  const lakeNames = [];
  for (const f of water) {
    if (!LAKE_CLASSES.has(f.class)) continue;
    for (const rings of polygonsOf(f.geometry)) {
      const km2 = ringAreaKm2(rings[0]);
      if (km2 < MIN_LAKE_KM2) continue;
      const lake = new Area([rings]);
      const clearance = 0.75 * (lakeStep(km2) / E5) * M_LNG_MAX;
      const [w, s, e, n] = lake.bounds;
      if (!nearProvince([(w + e) / 2, (s + n) / 2])) continue;
      const grid = buildGrid(
        lake,
        lakeStep(km2),
        (p) => lake.has(p) && !obstacles.near(p, clearance),
      );
      if (!grid.cells.includes('1')) continue;
      grid.n = nameIndex(nameOf(f));
      grids.push(grid);
      if (nameOf(f)) lakeNames.push(nameOf(f));
      // Sông chảy trong lòng hồ: nối vào lưới cách quãng; sông dừng ở mép hồ: nối đầu sông.
      let last = null;
      for (const v of riverVertices) {
        if (!lake.has(v.p) || (last && dist(last, v.p) < 400)) continue;
        const near = gridNodesNear(grid, v.p, 200).find(
          ({ q }) => !obstacles.blocked(v.p, q),
        );
        if (!near) continue;
        linkTo(v.p, v.n, near.q);
        last = v.p;
      }
      for (const m of mouths) {
        if (lake.has(m.p)) continue;
        const near = gridNodesNear(grid, m.p, 250)[0];
        if (near && !obstacles.blocked(m.p, near.q)) linkTo(m.p, m.n, near.q);
      }
    }
  }

  // 3. Biển
  const ocean = new Area(
    water
      .filter((f) => f.class === 'ocean')
      .flatMap((f) => polygonsOf(f.geometry)),
  );
  const around = [-SEA_CLEARANCE, 0, SEA_CLEARANCE];
  const sea = buildGrid(ocean, SEA_STEP, ([x, y]) =>
    around.every((dx) => around.every((dy) => ocean.has([x + dx, y + dy]))),
  );
  sea.n = nameIndex('Biển');
  grids.push(sea);
  let seaLinks = 0;
  for (const m of mouths) {
    if (!nearProvince(m.p)) continue;
    const target = gridNodesNear(sea, m.p, 3000).find(({ q, d }) => {
      // Rời cửa sông 300 m là phải ra tới biển thật, không cắt qua mỏm đất nào.
      for (let t = 300; t < d; t += 50) {
        const k = t / d;
        const p = [m.p[0] + (q[0] - m.p[0]) * k, m.p[1] + (q[1] - m.p[1]) * k];
        if (!ocean.has(p)) return false;
      }
      return true;
    });
    if (target) {
      linkTo(m.p, m.n, target.q);
      seaLinks++;
    }
  }

  const kept = dropTinyComponents(lines);
  const data = {
    v: 1,
    source: '© OpenStreetMap contributors, Overture Maps Foundation (ODbL 1.0)',
    generated: release,
    names,
    lines: kept.map(({ n, c }) => ({ n, p: encode(c) })),
    grids,
  };

  const riverKm = kept.reduce((s, l) => s + lineLength(l.c), 0) / 1000;
  const seaCells = sea.cells.split('1').length - 1;
  console.log(
    `sông ${riverKm.toFixed(0)} km (${kept.length} đoạn), ${grids.length - 1} hồ, biển ${seaCells} ô, ` +
      `${obstacles.count} đập/tràn/thác → cắt ${cuts} đoạn, ${links} chỗ nối (${seaLinks} cửa biển)`,
  );
  console.log('hồ:', lakeNames.join('; '));
  const crossings = obstacles.countCrossings(kept, grids);
  if (crossings > 0)
    throw new Error(`${crossings} cạnh cắt qua đập — không ghi file`);
  // Chốt chặn: nguồn đổi cấu trúc thì dừng, đừng ghi đè bằng file rỗng ruột.
  if (riverKm < 1000 || grids.length < 15 || seaCells < 3000 || cuts < 50)
    throw new Error('Kết quả bất thường — không ghi file');
  const json = JSON.stringify(data);
  await writeFile(OUT_FILE, json + '\n');
  console.log(`Đã ghi ${OUT_FILE} (${(json.length / 1024).toFixed(0)} KB)`);
}

// Bỏ các mẩu sông rời quá ngắn (kể cả phần nối) — vô dụng cho việc đi lại, chỉ tổ khiến người ta nối nhầm vào.
function dropTinyComponents(lines) {
  const parent = new Map();
  const find = (k) => {
    while (parent.get(k) !== k) {
      parent.set(k, parent.get(parent.get(k)));
      k = parent.get(k);
    }
    return k;
  };
  for (const { c } of lines) {
    for (const k of c.map(keyOf)) if (!parent.has(k)) parent.set(k, k);
    for (const p of c) parent.set(find(keyOf(p)), find(keyOf(c[0])));
  }
  const total = new Map();
  for (const { c } of lines) {
    const k = find(keyOf(c[0]));
    total.set(k, (total.get(k) ?? 0) + lineLength(c));
  }
  return lines.filter(
    ({ c }) => total.get(find(keyOf(c[0]))) >= MIN_COMPONENT_M,
  );
}
function encode(c) {
  const out = [];
  let [pLat, pLng] = [0, 0];
  for (const [lng, lat] of c) {
    const [la, ln] = [Math.round(lat * E5), Math.round(lng * E5)];
    out.push(la - pLat, ln - pLng);
    [pLat, pLng] = [la, ln];
  }
  return out;
}

await main();
