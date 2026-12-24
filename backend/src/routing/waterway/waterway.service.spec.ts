import { ServiceUnavailableException } from '@nestjs/common';
import { WaterwayService } from './waterway.service';
import type { WaterwayData } from './water-graph';

// Đồ thị nhỏ: Sông A chảy thẳng theo hướng đông ở vĩ độ 11, rồi ra một đoạn không tên.
const DATA: WaterwayData = {
  v: 1,
  source: 'test',
  generated: 'test',
  names: ['Sông A', 'Hồ B'],
  lines: [
    { n: 0, p: [1_100_000, 10_800_000, 0, 1000, 0, 1000] },
    { n: -1, p: [1_100_000, 10_802_000, 0, 1000] },
    { n: 1, p: [1_100_000, 10_803_000, 0, 1000] },
  ],
  grids: [],
};

class FakeWaterwayService extends WaterwayService {
  reads = 0;
  constructor(private readonly results: (WaterwayData | Error)[]) {
    super();
  }
  protected readData(): Promise<WaterwayData> {
    const r = this.results[Math.min(this.reads++, this.results.length - 1)];
    return r instanceof Error ? Promise.reject(r) : Promise.resolve(r);
  }
}

const TU = { lat: 11.001, lng: 108.0 }; // cách sông ~111 m
const DEN = { lat: 11.0, lng: 108.04 }; // ngay trên mặt nước

describe('WaterwayService', () => {
  it('server vừa khởi động là dựng sẵn đồ thị — người hỏi đầu tiên không phải chờ', async () => {
    const service = new FakeWaterwayService([DATA]);
    service.onApplicationBootstrap();
    expect(service.reads).toBe(1);

    const route = await service.route({ from: TU, to: DEN, detailed: false });

    expect(route).not.toBeNull();
    expect(service.reads).toBe(1);
  });

  it('dựng sẵn bị lỗi → server vẫn chạy, lần hỏi sau tự đọc lại', async () => {
    const service = new FakeWaterwayService([new Error('hỏng'), DATA]);
    service.onApplicationBootstrap();
    await new Promise((resolve) => setImmediate(resolve));

    const route = await service.route({ from: TU, to: DEN, detailed: false });

    expect(route).not.toBeNull();
    expect(service.reads).toBe(2);
  });

  it('tuyến đã chuẩn hoá: quãng đường gồm cả đoạn đi bộ hai đầu, thời gian = xuồng 15 km/h + đi bộ 5 km/h', async () => {
    const route = await new FakeWaterwayService([DATA]).route({
      from: TU,
      to: DEN,
      detailed: false,
    });
    expect(route).not.toBeNull();
    if (!route) return;
    expect(route.geometry[0]).toEqual([11, 108]);
    expect(route.geometry.at(-1)).toEqual([11, 108.04]);
    expect(route.access_start_meters).toBeCloseTo(111, -1);
    expect(route.access_end_meters).toBe(0);
    const nuoc = route.distance_meters - 111;
    expect(nuoc).toBeGreaterThan(4300);
    expect(nuoc).toBeLessThan(4420);
    expect(route.duration_seconds).toBeCloseTo(
      (nuoc / 1000 / 15) * 3600 + (111 / 1000 / 5) * 3600,
      -1,
    );
    expect(route.instructions).toEqual([]);
  });

  it('detailed: chỉ dẫn tiếng Việt — xuống nước, đi theo từng sông/hồ, cập bờ', async () => {
    const route = await new FakeWaterwayService([DATA]).route({
      from: TU,
      to: { lat: 11.003, lng: 108.04 },
      detailed: true,
    });
    const texts = route?.instructions.map((i) => i.text);
    expect(texts).toEqual([
      'Xuống nước tại đây. Đi theo Sông A',
      'Đi tiếp theo tuyến trên bản đồ',
      'Đi vào Hồ B',
      'Cập bờ, đi bộ khoảng 330 mét tới nạn nhân',
    ]);
    // Điểm đọc chỉ dẫn nằm đúng chỗ bắt đầu bước đó.
    expect(route?.instructions[2]).toMatchObject({ lat: 11, lng: 108.03 });
    expect(route?.instructions[3]).toMatchObject({ lat: 11, lng: 108.04 });
  });

  it('không có đường thuỷ (xa mặt nước) → null, KHÁC lỗi dịch vụ', async () => {
    const s = new FakeWaterwayService([DATA]);
    expect(
      await s.route({ from: TU, to: { lat: 12, lng: 108 }, detailed: true }),
    ).toBeNull();
  });

  it('chỉ đọc dữ liệu một lần cho nhiều tuyến, kể cả khi gọi song song', async () => {
    const s = new FakeWaterwayService([DATA]);
    const q = { from: TU, to: DEN, detailed: false };
    await Promise.all([s.route(q), s.route(q)]);
    await s.route(q);
    expect(s.reads).toBe(1);
  });

  it('không đọc được dữ liệu → 503; lần sau đọc lại chứ không nhớ lỗi mãi', async () => {
    const s = new FakeWaterwayService([new Error('ENOENT'), DATA]);
    const q = { from: TU, to: DEN, detailed: false };
    await expect(s.route(q)).rejects.toThrow(ServiceUnavailableException);
    expect(await s.route(q)).not.toBeNull();
  });
});

// Dữ liệu THẬT đóng gói trong repo (npm run build:waterways). Khoá các tính chất an toàn: dựng lại dữ liệu mà mất
// chúng thì phải biết ngay.
describe('WaterwayService — dữ liệu Lâm Đồng thật', () => {
  const service = new WaterwayService();
  const tim = (a: [number, number], b: [number, number]) =>
    service.route({
      from: { lat: a[0], lng: a[1] },
      to: { lat: b[0], lng: b[1] },
      detailed: true,
    });

  it('Phan Thiết → đảo Phú Quý đi được bằng đường biển, dài hơn đường chim bay không quá 25%', async () => {
    const r = await tim([10.917, 108.102], [10.505, 108.935]);
    expect(r?.distance_meters).toBeGreaterThan(100_000);
    expect(r?.distance_meters).toBeLessThan(128_000);
    expect(r?.instructions.map((i) => i.text).join(' ')).toContain('biển');
  });

  it('đi trong lòng một hồ (Tuyền Lâm) và dọc Sông Đồng Nai', async () => {
    const ho = await tim([11.905, 108.42], [11.885, 108.43]);
    expect(ho?.instructions[0].text).toContain('Hồ Tuyền Lâm');
    const song = await tim([11.58, 107.36], [11.43, 107.42]);
    expect(song?.instructions[0].text).toContain('Sông Đồng Nai');
  });

  it('KHÔNG chỉ xuồng vượt đập: hồ Đồng Nai 3 → 4, hồ Hàm Thuận → Đa Mi', async () => {
    expect(await tim([11.823, 107.884], [11.869, 107.744])).toBeNull();
    expect(await tim([11.349, 107.929], [11.252, 107.846])).toBeNull();
  });

  it('trung tâm Đà Lạt → Đức Trọng: không có đường thuỷ', async () => {
    expect(await tim([11.94, 108.44], [11.73, 108.37])).toBeNull();
  });
});
