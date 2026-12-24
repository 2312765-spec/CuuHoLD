// Tìm đường THUỶ bằng A* trên đồ thị mặt nước (CLAUDE.md Mục 15.46). Không dịch vụ bản đồ nào nhóm đang dùng
// (OpenRouteService, Valhalla) có phương tiện xuồng/ca nô, nên đồ thị dựng sẵn từ OpenStreetMap bằng
// backend/scripts/build-waterways.mjs và tìm đường ngay trong tiến trình backend: không tốn hạn mức, không cần mạng.
//
// Đồ thị gồm hai loại nút, ghép với nhau khi TRÙNG TOẠ ĐỘ (làm tròn 1e-5 độ):
//   - `lines`: trục sông/kênh (và các đoạn nối từ sông ra lưới biển/hồ).
//   - `grids`: lưới ô vuông phủ biển và hồ lớn — nơi xuồng chạy tự do mọi hướng, không có "đường" nào để đi theo.

const E5 = 100_000;
const EARTH_RADIUS_M = 6_371_000;
// Nút = toạ độ nguyên 1e5 ghép vào một số (vĩ độ·1e8 + kinh độ, < 2^53 với mọi toạ độ ở Việt Nam).
const KEY_BASE = 100_000_000;

// Xa mặt nước hơn mức này thì không coi là đi đường thuỷ được (khiêng/kéo xuồng, hoặc người cần cứu ở trên bờ).
export const MAX_ACCESS_METERS = 2000;
// Đoạn không tên ngắn hơn mức này gộp vào đoạn trước — đỡ sinh chỉ dẫn vụn ở chỗ sông nối nhau.
const MIN_UNNAMED_LEG_METERS = 100;

export interface WaterwayGrid {
  // Chỉ số vào WaterwayData.names.
  n: number;
  // Toạ độ ô (hàng 0, cột 0) = góc TÂY NAM và bước lưới, đơn vị 1e-5 độ.
  lat0: number;
  lng0: number;
  dLat: number;
  dLng: number;
  rows: number;
  cols: number;
  // rows·cols ký tự, theo hàng từ nam lên bắc: '1' = nước, '0' = đất.
  cells: string;
}

export interface WaterwayData {
  v: 1;
  source: string;
  generated: string;
  names: string[];
  // p: lat,lng xen kẽ, đơn vị 1e-5 độ; điểm đầu tuyệt đối, các điểm sau là hiệu với điểm trước.
  lines: { n: number; p: number[] }[];
  grids: WaterwayGrid[];
}

export interface WaterLeg {
  // null = đường thuỷ không có tên trên bản đồ.
  name: string | null;
  meters: number;
  // Chỉ số điểm bắt đầu trong WaterRoute.points.
  startIndex: number;
}

export interface WaterRoute {
  // [lat, lng], CHỈ phần đi trên nước (từ chỗ xuống nước tới chỗ cập bờ).
  points: [number, number][];
  waterMeters: number;
  accessStartMeters: number;
  accessEndMeters: number;
  legs: WaterLeg[];
}

interface Point {
  lat: number;
  lng: number;
}
interface Snap {
  node: number;
  meters: number;
}
interface Segment {
  node: number;
  name: number;
}

export function distanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLng = (lng2 - lng1) * rad;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

// Hàng đợi ưu tiên (đống nhị phân) cho A*: lấy ra nút có ước lượng tổng quãng đường nhỏ nhất.
class MinHeap {
  private readonly nodes: number[] = [];
  private readonly costs: number[] = [];

  push(node: number, cost: number): void {
    let i = this.nodes.length;
    this.nodes.push(node);
    this.costs.push(cost);
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (this.costs[parent] <= cost) break;
      this.swap(i, parent);
      i = parent;
    }
  }

  pop(): { node: number; cost: number } | null {
    if (this.nodes.length === 0) return null;
    this.swap(0, this.nodes.length - 1);
    const node = this.nodes.pop() as number;
    const cost = this.costs.pop() as number;
    let i = 0;
    for (;;) {
      const left = 2 * i + 1;
      const right = left + 1;
      let least = i;
      if (left < this.costs.length && this.costs[left] < this.costs[least])
        least = left;
      if (right < this.costs.length && this.costs[right] < this.costs[least])
        least = right;
      if (least === i) break;
      this.swap(i, least);
      i = least;
    }
    return { node, cost };
  }

  private swap(a: number, b: number): void {
    [this.nodes[a], this.nodes[b]] = [this.nodes[b], this.nodes[a]];
    [this.costs[a], this.costs[b]] = [this.costs[b], this.costs[a]];
  }
}

// Dựng đồ thị chia nhỏ (WaterGraph.create): mỗi lượt chạy tối đa chừng này rồi nhường, và cứ ngần này phần tử mới xem giờ.
const SLICE_MS = 8;
const STEP_ITEMS = 3000;

export class WaterGraph {
  private readonly lat: number[] = [];
  private readonly lng: number[] = [];
  // Lưới chứa nút (-1 = nút sông) và chỉ số ô hàng·cols + cột trong lưới đó.
  private readonly gridOf: number[] = [];
  private readonly cellOf: number[] = [];
  // Danh sách kề dạng mảng phẳng (CSR): cạnh của nút u nằm ở [edgeStart[u], edgeStart[u + 1]). Mảng số thay cho hàng
  // trăm nghìn object nhỏ — máy chủ miễn phí chỉ có 512 MB RAM.
  private edgeStart = new Int32Array(0);
  private edgeTo = new Int32Array(0);
  private edgeName = new Int16Array(0);
  private edgeMeters = new Float32Array(0);
  private component = new Int32Array(0);

  constructor(
    private readonly data: WaterwayData,
    buildNow = true,
  ) {
    if (!buildNow) return;
    const steps = this.build();
    while (!steps.next().done) continue;
  }

  // Như `new WaterGraph(data)` nhưng cứ SLICE_MS lại nhường event loop: máy chủ miễn phí (0,1 CPU) mất ~10 giây để dựng,
  // dựng một lượt thì trong lúc đó mọi yêu cầu khác, kể cả SOS, đều phải đứng chờ.
  static async create(data: WaterwayData): Promise<WaterGraph> {
    const graph = new WaterGraph(data, false);
    const steps = graph.build();
    let sliceStart = performance.now();
    while (!steps.next().done) {
      if (performance.now() - sliceStart < SLICE_MS) continue;
      await new Promise<void>((resolve) => setImmediate(resolve));
      sliceStart = performance.now();
    }
    return graph;
  }

  // Mỗi `yield` là một chỗ có thể tạm dừng.
  private *build(): Generator<void, void> {
    const { data } = this;
    const index = new Map<number, number>();
    const edges: number[] = []; // bộ ba (a, b, tên) nối tiếp nhau
    // Lưới trước, sông sau: điểm cuối của đoạn nối trùng toạ độ ô lưới sẽ dùng lại đúng nút lưới đó.
    for (const [i, g] of data.grids.entries()) {
      yield* this.addGrid(g, i, index, edges);
    }
    for (const line of data.lines) {
      this.addLine(line, index, edges);
      yield;
    }

    const degree = new Int32Array(this.lat.length + 1);
    for (let i = 0; i < edges.length; i += 3) {
      degree[edges[i]]++;
      degree[edges[i + 1]]++;
    }
    yield;
    this.edgeStart = new Int32Array(this.lat.length + 1);
    for (let u = 0; u < this.lat.length; u++) {
      this.edgeStart[u + 1] = this.edgeStart[u] + degree[u];
    }
    const next = this.edgeStart.slice();
    const total = this.edgeStart[this.lat.length];
    this.edgeTo = new Int32Array(total);
    this.edgeName = new Int16Array(total);
    this.edgeMeters = new Float32Array(total);
    for (let i = 0; i < edges.length; i += 3) {
      const [a, b, name] = [edges[i], edges[i + 1], edges[i + 2]];
      const meters = this.between(a, b);
      for (const [u, v] of [
        [a, b],
        [b, a],
      ]) {
        const at = next[u]++;
        this.edgeTo[at] = v;
        this.edgeName[at] = name;
        this.edgeMeters[at] = meters;
      }
      if (i % STEP_ITEMS === 0) yield;
    }
    yield* this.labelComponents();
  }

  get nodeCount(): number {
    return this.lat.length;
  }

  // null = không có đường thuỷ: một đầu ở xa mặt nước, hoặc hai mặt nước không thông nhau (đập, thác).
  route(from: Point, to: Point): WaterRoute | null {
    const ends = this.chooseEnds(this.snap(from), this.snap(to));
    if (!ends) return null;
    const path = this.findPath(ends.start.node, ends.end.node);
    if (!path) return null;
    return this.describe(this.straighten(path), ends.start, ends.end);
  }

  private addNode(
    lat5: number,
    lng5: number,
    index: Map<number, number>,
    grid = -1,
    cell = -1,
  ): number {
    const key = lat5 * KEY_BASE + lng5;
    const existing = index.get(key);
    if (existing !== undefined) return existing;
    const id = this.lat.length;
    index.set(key, id);
    this.lat.push(lat5 / E5);
    this.lng.push(lng5 / E5);
    this.gridOf.push(grid);
    this.cellOf.push(cell);
    return id;
  }

  private between(a: number, b: number): number {
    return distanceMeters(this.lat[a], this.lng[a], this.lat[b], this.lng[b]);
  }

  private *addGrid(
    g: WaterwayGrid,
    gridIndex: number,
    index: Map<number, number>,
    edges: number[],
  ): Generator<void, void> {
    const ids = new Int32Array(g.rows * g.cols).fill(-1);
    for (let r = 0; r < g.rows; r++) {
      for (let c = 0; c < g.cols; c++) {
        const cell = r * g.cols + c;
        if (g.cells[cell] !== '1') continue;
        ids[cell] = this.addNode(
          g.lat0 + r * g.dLat,
          g.lng0 + c * g.dLng,
          index,
          gridIndex,
          cell,
        );
      }
      yield;
    }
    const at = (r: number, c: number): number =>
      r < 0 || c < 0 || r >= g.rows || c >= g.cols ? -1 : ids[r * g.cols + c];
    for (let r = 0; r < g.rows; r++) {
      for (let c = 0; c < g.cols; c++) {
        const id = at(r, c);
        if (id < 0) continue;
        const east = at(r, c + 1);
        const north = at(r + 1, c);
        const west = at(r, c - 1);
        if (east >= 0) edges.push(id, east, g.n);
        if (north >= 0) edges.push(id, north, g.n);
        // Đi chéo chỉ khi CẢ HAI ô kề cạnh đều là nước — không lách qua khe giữa hai mỏm đất chạm góc nhau.
        const northEast = at(r + 1, c + 1);
        if (northEast >= 0 && east >= 0 && north >= 0)
          edges.push(id, northEast, g.n);
        const northWest = at(r + 1, c - 1);
        if (northWest >= 0 && west >= 0 && north >= 0)
          edges.push(id, northWest, g.n);
      }
      yield;
    }
  }

  private addLine(
    line: { n: number; p: number[] },
    index: Map<number, number>,
    edges: number[],
  ): void {
    let lat5 = 0;
    let lng5 = 0;
    let previous = -1;
    for (let i = 0; i + 1 < line.p.length; i += 2) {
      lat5 += line.p[i];
      lng5 += line.p[i + 1];
      const id = this.addNode(lat5, lng5, index);
      if (previous >= 0 && previous !== id) edges.push(previous, id, line.n);
      previous = id;
    }
  }

  // Đánh số các vùng nước thông nhau: biết ngay hai đầu có tới được nhau không, khỏi chạy A* vô ích.
  private *labelComponents(): Generator<void, void> {
    const label = new Int32Array(this.lat.length).fill(-1);
    let next = 0;
    let visited = 0;
    for (let s = 0; s < label.length; s++) {
      if (label[s] >= 0) continue;
      label[s] = next;
      const stack = [s];
      while (stack.length > 0) {
        const u = stack.pop() as number;
        if (++visited % STEP_ITEMS === 0) yield;
        for (let e = this.edgeStart[u]; e < this.edgeStart[u + 1]; e++) {
          const to = this.edgeTo[e];
          if (label[to] >= 0) continue;
          label[to] = next;
          stack.push(to);
        }
      }
      next++;
    }
    this.component = label;
  }

  // Điểm nước gần nhất của TỪNG vùng nước trong tầm MAX_ACCESS_METERS. Không chỉ lấy một điểm gần nhất: điểm đó có thể
  // thuộc một ao cụt trong khi con sông cách thêm vài chục mét mới thông tới đích.
  private snap(p: Point): Map<number, Snap> {
    const maxLat = MAX_ACCESS_METERS / 110_000;
    const maxLng = maxLat / Math.cos((p.lat * Math.PI) / 180);
    const best = new Map<number, Snap>();
    for (let node = 0; node < this.lat.length; node++) {
      if (
        Math.abs(this.lat[node] - p.lat) > maxLat ||
        Math.abs(this.lng[node] - p.lng) > maxLng
      )
        continue;
      const meters = distanceMeters(
        p.lat,
        p.lng,
        this.lat[node],
        this.lng[node],
      );
      if (meters > MAX_ACCESS_METERS) continue;
      const current = best.get(this.component[node]);
      if (!current || meters < current.meters) {
        best.set(this.component[node], { node, meters });
      }
    }
    return best;
  }

  private chooseEnds(
    starts: Map<number, Snap>,
    ends: Map<number, Snap>,
  ): { start: Snap; end: Snap } | null {
    let best: { start: Snap; end: Snap } | null = null;
    for (const [component, start] of starts) {
      const end = ends.get(component);
      if (!end || end.node === start.node) continue;
      if (
        !best ||
        start.meters + end.meters < best.start.meters + best.end.meters
      ) {
        best = { start, end };
      }
    }
    return best;
  }

  // A*: mở rộng nút có (đã đi + đường chim bay tới đích) nhỏ nhất. Đường chim bay không bao giờ dài hơn đường thật nên
  // kết quả luôn là đường ngắn nhất trên đồ thị.
  private findPath(start: number, goal: number): Segment[] | null {
    const travelled = new Float64Array(this.lat.length).fill(Infinity);
    const cameFrom = new Int32Array(this.lat.length).fill(-1);
    const cameName = new Int32Array(this.lat.length).fill(-1);
    const heap = new MinHeap();
    travelled[start] = 0;
    heap.push(start, this.between(start, goal));
    for (let top = heap.pop(); top; top = heap.pop()) {
      const u = top.node;
      if (u === goal) break;
      // Bản ghi cũ của nút đã tìm được đường ngắn hơn.
      if (top.cost > travelled[u] + this.between(u, goal) + 1e-3) continue;
      for (let e = this.edgeStart[u]; e < this.edgeStart[u + 1]; e++) {
        const to = this.edgeTo[e];
        const d = travelled[u] + this.edgeMeters[e];
        if (d >= travelled[to]) continue;
        travelled[to] = d;
        cameFrom[to] = u;
        cameName[to] = this.edgeName[e];
        heap.push(to, d + this.between(to, goal));
      }
    }
    if (!Number.isFinite(travelled[goal])) return null;
    const path: Segment[] = [];
    for (let u = goal; u >= 0; u = cameFrom[u]) {
      path.push({ node: u, name: cameName[u] });
    }
    return path.reverse();
  }

  // Lưới chỉ cho đi 8 hướng nên đường trên biển/hồ bị gấp khúc. Nối thẳng các nút cùng lưới nhìn thấy nhau qua mặt nước.
  private straighten(path: Segment[]): Segment[] {
    const out: Segment[] = [path[0]];
    let i = 0;
    while (i < path.length - 1) {
      let j = i + 1;
      const grid = this.gridOf[path[i].node];
      if (grid >= 0) {
        let last = i;
        while (
          last + 1 < path.length &&
          this.gridOf[path[last + 1].node] === grid
        )
          last++;
        for (let k = last; k > i + 1; k--) {
          if (this.openWaterBetween(grid, path[i].node, path[k].node)) {
            j = k;
            break;
          }
        }
      }
      out.push(path[j]);
      i = j;
    }
    return out;
  }

  private openWaterBetween(grid: number, a: number, b: number): boolean {
    const g = this.data.grids[grid];
    const [ra, ca] = [
      Math.floor(this.cellOf[a] / g.cols),
      this.cellOf[a] % g.cols,
    ];
    const [rb, cb] = [
      Math.floor(this.cellOf[b] / g.cols),
      this.cellOf[b] % g.cols,
    ];
    const steps = 4 * Math.max(Math.abs(rb - ra), Math.abs(cb - ca));
    for (let s = 0; s <= steps; s++) {
      const r = ra + ((rb - ra) * s) / steps;
      const c = ca + ((cb - ca) * s) / steps;
      // Điểm nằm giữa các nút lưới → mọi nút quanh nó phải là nước.
      for (const rr of [Math.floor(r + 1e-9), Math.ceil(r - 1e-9)]) {
        for (const cc of [Math.floor(c + 1e-9), Math.ceil(c - 1e-9)]) {
          if (g.cells[rr * g.cols + cc] !== '1') return false;
        }
      }
    }
    return true;
  }

  private describe(path: Segment[], start: Snap, end: Snap): WaterRoute {
    const points = path.map((s): [number, number] => [
      this.lat[s.node],
      this.lng[s.node],
    ]);
    const legs: WaterLeg[] = [];
    let waterMeters = 0;
    for (let i = 1; i < path.length; i++) {
      const meters = this.between(path[i - 1].node, path[i].node);
      waterMeters += meters;
      const name = this.data.names[path[i].name] ?? null;
      const last = legs.at(-1);
      if (last && last.name === name) last.meters += meters;
      else legs.push({ name, meters, startIndex: i - 1 });
    }
    return {
      points,
      waterMeters,
      accessStartMeters: start.meters,
      accessEndMeters: end.meters,
      legs: mergeShortUnnamed(legs),
    };
  }
}

function mergeShortUnnamed(legs: WaterLeg[]): WaterLeg[] {
  const out: WaterLeg[] = [];
  for (const leg of legs) {
    const previous = out.at(-1);
    const minor = leg.name === null && leg.meters < MIN_UNNAMED_LEG_METERS;
    if (previous && (minor || previous.name === leg.name)) {
      previous.meters += leg.meters;
    } else {
      out.push({ ...leg });
    }
  }
  return out;
}
