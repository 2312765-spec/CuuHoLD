import { DataSource } from 'typeorm';
import { GisService } from './gis.service';

describe('GisService', () => {
  let dataSource: { query: jest.Mock };
  let service: GisService;

  beforeEach(() => {
    dataSource = { query: jest.fn() };
    service = new GisService(dataSource as unknown as DataSource);
  });

  describe('findNearestTeams', () => {
    it('trả kèm vehicle của đội (CLAUDE.md Mục 15.44) và vẫn truyền tham số theo thứ tự lng, lat', async () => {
      dataSource.query.mockResolvedValueOnce([]);

      await service.findNearestTeams(11.94, 108.44, 10000, 3);

      const [sql, params] = dataSource.query.mock.calls[0] as [
        string,
        unknown[],
      ];
      expect(sql).toContain('rt.vehicle');
      // $1=lng, $2=lat — longitude TRƯỚC, latitude SAU; $3 bán kính, $4 số đội.
      expect(params).toEqual([108.44, 11.94, 10000, 3]);
    });

    it('eta_minutes tính theo PHƯƠNG TIỆN của từng đội (ô tô 40, xe máy 35, đi bộ 5 km/h) — không còn cố định 40 km/h', async () => {
      // pg trả ROUND(numeric) dạng chuỗi — service phải ép về number.
      dataSource.query.mockResolvedValueOnce([
        { id: 'a', vehicle: 'car', distance_meters: '10000' },
        { id: 'b', vehicle: 'motorcycle', distance_meters: '10000' },
        { id: 'c', vehicle: 'foot', distance_meters: '10000' },
        { id: 'd', vehicle: null, distance_meters: '10000' },
      ]);

      const teams = await service.findNearestTeams(11.94, 108.44, 10000, 4);

      expect(teams.map((t) => [t.id, t.eta_minutes])).toEqual([
        ['a', 15],
        ['b', 17],
        ['c', 120],
        ['d', 15], // chưa có phương tiện (dữ liệu cũ) → ô tô
      ]);
      expect(typeof teams[0].distance_meters).toBe('number');
      expect(teams[2].distance_meters).toBe(10000);
    });

    it('SQL không còn tự tính ETA (cố định 40 km/h) — ETA do service tính theo phương tiện', async () => {
      dataSource.query.mockResolvedValueOnce([]);

      await service.findNearestTeams(11.94, 108.44);

      const [sql] = dataSource.query.mock.calls[0] as [string, unknown[]];
      expect(sql).not.toContain('eta_minutes');
    });
  });

  describe('isPointInProvince', () => {
    it('trả về true khi toạ độ nằm trong 1 xã/phường bất kỳ của Lâm Đồng', async () => {
      dataSource.query.mockResolvedValueOnce([{ inside: true }]);

      const result = await service.isPointInProvince(11.94, 108.44);

      expect(result).toBe(true);
      const [sql, params] = dataSource.query.mock.calls[0] as [
        string,
        unknown[],
      ];
      expect(sql).toContain('ST_Contains');
      // $1=lng, $2=lat — longitude TRƯỚC, latitude SAU (CLAUDE.md Mục 4).
      expect(params).toEqual([108.44, 11.94]);
    });

    it('trả về false khi toạ độ nằm ngoài mọi xã/phường của Lâm Đồng (VD: Hà Nội)', async () => {
      dataSource.query.mockResolvedValueOnce([{ inside: false }]);

      const result = await service.isPointInProvince(21.0, 105.8);

      expect(result).toBe(false);
    });
  });

  describe('findWardCodes', () => {
    it('1 câu SQL cho mọi điểm, mảng lng TRƯỚC lat SAU; giữ đúng thứ tự, ngoài tỉnh → null', async () => {
      // Postgres trả theo ORDINALITY (1-based), có thể không theo thứ tự — hàm phải tự xếp lại.
      dataSource.query.mockResolvedValueOnce([
        { i: '2', ward_code: null },
        { i: '1', ward_code: '24778' },
      ]);

      const result = await service.findWardCodes([
        { lat: 11.94, lng: 108.44 },
        { lat: 10.48, lng: 107.21 },
      ]);

      expect(result).toEqual(['24778', null]);
      expect(dataSource.query).toHaveBeenCalledTimes(1);
      const [sql, params] = dataSource.query.mock.calls[0] as [
        string,
        unknown[],
      ];
      expect(sql).toContain('ST_Contains');
      expect(sql).toContain('ST_MakePoint(p.lng, p.lat)');
      expect(params).toEqual([
        [108.44, 107.21],
        [11.94, 10.48],
      ]);
    });

    it('danh sách rỗng → không gọi DB', async () => {
      expect(await service.findWardCodes([])).toEqual([]);
      expect(dataSource.query).not.toHaveBeenCalled();
    });
  });

  describe('getSosHeatmap', () => {
    it('group theo ward_code (xã/phường) thay vì toạ độ tuyệt đối, kèm tên xã', async () => {
      const rows = [
        {
          lat: 11.94,
          lng: 108.44,
          ward_code: '24781',
          ward_name: 'Xuân Hương - Đà Lạt',
          incident_count: 5,
        },
      ];
      dataSource.query.mockResolvedValueOnce(rows);
      const from = new Date('2026-08-01T00:00:00.000Z');
      const to = new Date('2026-08-31T23:59:59.000Z');

      const result = await service.getSosHeatmap(from, to);

      expect(result).toEqual(rows);
      const [sql, params] = dataSource.query.mock.calls[0] as [
        string,
        unknown[],
      ];
      // Không còn GROUP BY location (toạ độ tuyệt đối, luôn ra count=1 — bug cũ đã biết) —
      // phải group theo ward_code, JOIN wards lấy ward_name.
      expect(sql).toContain('GROUP BY s.ward_code, w.ward_name');
      expect(sql).not.toContain('GROUP BY location');
      expect(sql).toContain('JOIN wards w ON w.ward_code = s.ward_code');
      expect(params).toEqual([from, to]);
    });
  });

  describe('getStats', () => {
    // getStats() gọi Promise.all([...5 query...]) — 5 lệnh dataSource.query() chạy ĐỒNG BỘ
    // (khởi tạo promise) theo ĐÚNG thứ tự viết trong mảng trước khi await bất kỳ cái nào, nên
    // mockResolvedValueOnce xếp hàng theo đúng thứ tự đó: sos_by_status, sos_by_type,
    // avg_response, teams_by_status, flagged_users.
    it('gộp đúng kết quả từ 5 truy vấn, kể cả khi avg_response_minutes là null', async () => {
      dataSource.query
        .mockResolvedValueOnce([
          { status: 'cancelled', count: 6 },
          { status: 'in_progress', count: 1 },
        ])
        .mockResolvedValueOnce([
          { type: 'landslide', count: 2 },
          { type: 'fire', count: 1 },
        ])
        .mockResolvedValueOnce([{ avg_minutes: null }])
        .mockResolvedValueOnce([
          { status: 'available', count: 1 },
          { status: 'busy', count: 1 },
        ])
        .mockResolvedValueOnce([{ count: 1 }]);

      const result = await service.getStats(new Date('2020-01-01'), new Date());

      expect(result).toEqual({
        total_sos: 7, // tự cộng dồn từ sos_by_status, không phải query riêng
        sos_by_status: [
          { key: 'cancelled', count: 6 },
          { key: 'in_progress', count: 1 },
        ],
        sos_by_type: [
          { key: 'landslide', count: 2 },
          { key: 'fire', count: 1 },
        ],
        avg_response_minutes: null,
        teams_by_status: [
          { key: 'available', count: 1 },
          { key: 'busy', count: 1 },
        ],
        flagged_users_count: 1,
      });
    });

    it('trả avg_response_minutes dạng number khi có SOS đã resolved', async () => {
      dataSource.query
        .mockResolvedValueOnce([{ status: 'resolved', count: 3 }])
        .mockResolvedValueOnce([{ type: 'medical', count: 3 }])
        .mockResolvedValueOnce([{ avg_minutes: '42.5' }])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([{ count: 0 }]);

      const result = await service.getStats(new Date('2020-01-01'), new Date());

      expect(result.avg_response_minutes).toBe(42.5);
      expect(typeof result.avg_response_minutes).toBe('number');
    });
  });
});
