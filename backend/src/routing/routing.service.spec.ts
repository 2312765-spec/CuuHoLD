import {
  BadRequestException,
  ServiceUnavailableException,
} from '@nestjs/common';
import axios from 'axios';
import { ConfigService } from '@nestjs/config';
import { RoutingService } from './routing.service';
import {
  ValhallaAvoidLimitError,
  type ValhallaClient,
} from './valhalla/valhalla.client';
import type { GisService } from '../gis/gis.service';
import type { HazardsService } from '../hazards/hazards.service';

jest.mock('axios');

// Cast về shape phẳng { post: jest.Mock } thay vì jest.Mocked<typeof axios>: kiểu gốc của
// axios.post mang theo chữ ký "this"-typed (instance method thật) khiến
// @typescript-eslint/unbound-method báo lỗi false-positive mỗi lần tách riêng axios.post ra
// khỏi object để mock/assert — đây là axios đã bị jest.mock() thay hoàn toàn, không có "this"
// thật nào để mất khi tách ra cả.
const axiosMock = axios as unknown as {
  post: jest.Mock<Promise<unknown>, unknown[]>;
};

function buildConfig(values: Record<string, string> = {}): ConfigService {
  return { get: (key: string) => values[key] } as unknown as ConfigService;
}

// Mặc định coi mọi điểm nằm trong tỉnh — các test dưới đây tập trung vào phần gọi ORS, không
// phải phần kiểm tra ranh giới (có nhóm test riêng).
function buildGisService(inside = true): GisService {
  return {
    isPointInProvince: jest.fn().mockResolvedValue(inside),
  } as unknown as GisService;
}

// Mặc định không có cảnh báo/chặn đường nào active — các test tập trung vào phần ORS không
// phải lo field avoid_polygons xuất hiện trong body (có nhóm test riêng cho việc đó).
function buildHazardsService(
  avoidPolygons: {
    type: 'MultiPolygon';
    coordinates: number[][][][];
  } | null = null,
): HazardsService {
  return {
    findActiveAvoidPolygons: jest.fn().mockResolvedValue(avoidPolygons),
    findCrossedBy: jest.fn().mockResolvedValue([]),
  } as unknown as HazardsService;
}

describe('RoutingService', () => {
  beforeEach(() => {
    axiosMock.post.mockReset();
  });

  describe('findRoute', () => {
    it('ném ServiceUnavailableException khi thiếu ORS_API_KEY, không gọi axios', async () => {
      const service = new RoutingService(
        buildConfig(),
        buildGisService(),
        buildHazardsService(),
      );

      await expect(
        service.findRoute(11.94, 108.44, 11.95, 108.45),
      ).rejects.toThrow(ServiceUnavailableException);
      expect(axiosMock.post).not.toHaveBeenCalled();
    });

    it('ném BadRequestException khi điểm xuất phát ngoài tỉnh Lâm Đồng, không gọi axios', async () => {
      const gisService = {
        isPointInProvince: jest
          .fn()
          .mockResolvedValueOnce(false) // fromLat/fromLng — ngoài tỉnh
          .mockResolvedValueOnce(true), // toLat/toLng — trong tỉnh
      } as unknown as GisService;
      const service = new RoutingService(
        buildConfig({ ORS_API_KEY: 'secret' }),
        gisService,
        buildHazardsService(),
      );

      await expect(
        service.findRoute(21.0, 105.8, 11.95, 108.45), // 21.0/105.8 ≈ Hà Nội
      ).rejects.toThrow(BadRequestException);
      expect(axiosMock.post).not.toHaveBeenCalled();
    });

    it('ném BadRequestException khi điểm đến ngoài tỉnh Lâm Đồng, không gọi axios', async () => {
      const gisService = {
        isPointInProvince: jest
          .fn()
          .mockResolvedValueOnce(true) // fromLat/fromLng — trong tỉnh
          .mockResolvedValueOnce(false), // toLat/toLng — ngoài tỉnh
      } as unknown as GisService;
      const service = new RoutingService(
        buildConfig({ ORS_API_KEY: 'secret' }),
        gisService,
        buildHazardsService(),
      );

      await expect(
        service.findRoute(11.94, 108.44, 21.0, 105.8),
      ).rejects.toThrow(BadRequestException);
      expect(axiosMock.post).not.toHaveBeenCalled();
    });

    it('đảo đúng toạ độ GeoJSON [lng,lat] của ORS thành [lat,lng] cho Leaflet', async () => {
      const service = new RoutingService(
        buildConfig({ ORS_API_KEY: 'secret' }),
        buildGisService(),
        buildHazardsService(),
      );
      axiosMock.post.mockResolvedValue({
        data: {
          features: [
            {
              geometry: {
                coordinates: [
                  [108.44, 11.94],
                  [108.45, 11.95],
                ],
              },
              properties: {
                summary: { distance: 1626.4, duration: 145.4 },
                segments: [
                  {
                    steps: [
                      {
                        instruction: 'Rẽ phải vào Trần Phú',
                        distance: 500.2,
                        way_points: [0, 1],
                      },
                      {
                        instruction: 'Đã đến nơi',
                        distance: 0,
                        way_points: [1, 1],
                      },
                    ],
                  },
                ],
              },
            },
          ],
        },
      });

      const result = await service.findRoute(11.94, 108.44, 11.95, 108.45);

      expect(result.geometry).toEqual([
        [11.94, 108.44],
        [11.95, 108.45],
      ]);
      expect(result.distance_meters).toBe(1626);
      expect(result.duration_seconds).toBe(145);
      expect(result.instructions).toEqual([
        {
          text: 'Rẽ phải vào Trần Phú',
          distance_meters: 500,
          lat: 11.94,
          lng: 108.44,
        },
        { text: 'Đã đến nơi', distance_meters: 0, lat: 11.95, lng: 108.45 },
      ]);

      // coordinates=[lng,lat] (CÙNG chiều với geometry trả về, khác GraphHopper) + header
      // Authorization đúng key cấu hình (không có tiền tố "Bearer").
      const [url, body, options] = axiosMock.post.mock.calls[0] as [
        string,
        { coordinates: number[][] },
        { headers: Record<string, string> },
      ];
      expect(url).toBe(
        'https://api.heigit.org/openrouteservice/v2/directions/driving-car/geojson',
      );
      expect(body.coordinates).toEqual([
        [108.44, 11.94],
        [108.45, 11.95],
      ]);
      expect(options.headers.Authorization).toBe('secret');
      // ORS chỉ trả 1 feature (không tìm được tuyến thay thế đủ khác biệt) → không có field
      // alternate_geometry, không phải mảng rỗng.
      expect(result.alternate_geometry).toBeUndefined();
      expect(result.alternate_distance_meters).toBeUndefined();
    });

    it('xin alternative_routes trong body + đảo toạ độ tuyến thay thế khi ORS trả 2 features', async () => {
      const service = new RoutingService(
        buildConfig({ ORS_API_KEY: 'secret' }),
        buildGisService(),
        buildHazardsService(),
      );
      axiosMock.post.mockResolvedValue({
        data: {
          features: [
            {
              geometry: {
                coordinates: [
                  [108.44, 11.94],
                  [108.45, 11.95],
                ],
              },
              properties: {
                summary: { distance: 7084.1, duration: 597.5 },
                segments: [{ steps: [] }],
              },
            },
            {
              geometry: {
                coordinates: [
                  [108.44, 11.94],
                  [108.46, 11.96],
                ],
              },
              properties: {
                summary: { distance: 7982.2, duration: 623.1 },
                segments: [{ steps: [] }],
              },
            },
          ],
        },
      });

      const result = await service.findRoute(11.94, 108.44, 11.95, 108.45);

      expect(result.alternate_geometry).toEqual([
        [11.94, 108.44],
        [11.96, 108.46],
      ]);
      expect(result.alternate_distance_meters).toBe(7982);

      const [, body] = axiosMock.post.mock.calls[0] as [
        string,
        { alternative_routes: { target_count: number } },
      ];
      expect(body.alternative_routes).toEqual({
        target_count: 2,
        share_factor: 0.9,
        weight_factor: 2.0,
      });
    });

    it('ném ServiceUnavailableException khi axios lỗi/timeout', async () => {
      const service = new RoutingService(
        buildConfig({ ORS_API_KEY: 'secret' }),
        buildGisService(),
        buildHazardsService(),
      );
      axiosMock.post.mockRejectedValue(new Error('timeout of 8000ms exceeded'));

      await expect(
        service.findRoute(11.94, 108.44, 11.95, 108.45),
      ).rejects.toThrow(ServiceUnavailableException);
    });

    it('ném ServiceUnavailableException khi ORS không tìm được tuyến đường (features rỗng)', async () => {
      const service = new RoutingService(
        buildConfig({ ORS_API_KEY: 'secret' }),
        buildGisService(),
        buildHazardsService(),
      );
      axiosMock.post.mockResolvedValue({ data: { features: [] } });

      await expect(
        service.findRoute(11.94, 108.44, 11.95, 108.45),
      ).rejects.toThrow(ServiceUnavailableException);
    });

    it('gửi options.avoid_polygons khi có cảnh báo/chặn đường đang active', async () => {
      const avoidPolygons = {
        type: 'MultiPolygon' as const,
        coordinates: [
          [
            [
              [108.44, 11.94],
              [108.45, 11.94],
              [108.45, 11.95],
              [108.44, 11.94],
            ],
          ],
        ],
      };
      const service = new RoutingService(
        buildConfig({ ORS_API_KEY: 'secret' }),
        buildGisService(),
        buildHazardsService(avoidPolygons),
      );
      axiosMock.post.mockResolvedValue({
        data: {
          features: [
            {
              geometry: {
                coordinates: [
                  [108.44, 11.94],
                  [108.45, 11.95],
                ],
              },
              properties: {
                summary: { distance: 1000, duration: 100 },
                segments: [{ steps: [] }],
              },
            },
          ],
        },
      });

      await service.findRoute(11.94, 108.44, 11.95, 108.45);

      const [, body] = axiosMock.post.mock.calls[0] as [
        string,
        { options?: { avoid_polygons: unknown } },
      ];
      expect(body.options?.avoid_polygons).toEqual(avoidPolygons);
    });

    it('không gửi field options khi không có cảnh báo active nào (tránh đoán ORS xử lý mảng rỗng)', async () => {
      const service = new RoutingService(
        buildConfig({ ORS_API_KEY: 'secret' }),
        buildGisService(),
        buildHazardsService(null),
      );
      axiosMock.post.mockResolvedValue({
        data: {
          features: [
            {
              geometry: {
                coordinates: [
                  [108.44, 11.94],
                  [108.45, 11.95],
                ],
              },
              properties: {
                summary: { distance: 1000, duration: 100 },
                segments: [{ steps: [] }],
              },
            },
          ],
        },
      });

      await service.findRoute(11.94, 108.44, 11.95, 108.45);

      const [, body] = axiosMock.post.mock.calls[0] as [
        string,
        { options?: { avoid_polygons?: unknown } },
      ];
      expect(body.options?.avoid_polygons).toBeUndefined();
    });

    // Bản deploy thật (12/2026): 1 cảnh báo sạt lở 200 m nằm ngay trên đường ra của đội khiến ORS báo
    // "không có đường" (mã 2009) khi bắt né nó → trước đây findRoute ném 503 và màn hình đội cứu hộ chỉ còn
    // đường chim bay nét đứt. Giờ phải trả tuyến đi XUYÊN vùng cảnh báo, kèm cờ để giao diện cảnh báo.
    describe('khi không có đường nào tránh được vùng cảnh báo chặn đường', () => {
      const AVOID = {
        type: 'MultiPolygon' as const,
        coordinates: [
          [
            [
              [108.44, 11.94],
              [108.45, 11.94],
              [108.45, 11.95],
              [108.44, 11.94],
            ],
          ],
        ],
      };
      const noRoute = () =>
        Object.assign(new Error('404'), {
          response: { status: 404, data: { error: { code: 2009 } } },
        });
      const orsRoute = (distance: number, duration: number) => ({
        data: {
          features: [
            {
              geometry: {
                coordinates: [
                  [108.44, 11.94],
                  [108.45, 11.95],
                ],
              },
              properties: {
                summary: { distance, duration },
                segments: [{ steps: [] }],
              },
            },
          ],
        },
      });
      const build = (
        findCrossedBy: jest.Mock,
        avoid: typeof AVOID | null = AVOID,
      ) =>
        new RoutingService(
          buildConfig({ ORS_API_KEY: 'secret' }),
          buildGisService(),
          {
            findActiveAvoidPolygons: jest.fn().mockResolvedValue(avoid),
            findCrossedBy,
          } as unknown as HazardsService,
        );

      it('ORS báo không có đường khi né → thử lại KHÔNG né, trả tuyến xuyên vùng + cờ crosses_hazard + vùng bị cắt', async () => {
        const findCrossedBy = jest
          .fn()
          .mockResolvedValue([
            { id: 'h1', type: 'landslide', radius_meters: 200 },
          ]);
        axiosMock.post
          .mockRejectedValueOnce(noRoute())
          .mockResolvedValueOnce(orsRoute(5040, 456));

        const route = await build(findCrossedBy).findRoute(
          11.94,
          108.44,
          11.95,
          108.45,
        );

        expect(axiosMock.post).toHaveBeenCalledTimes(2);
        const [first, second] = axiosMock.post.mock.calls.map(
          (c) => c[1] as { options?: { avoid_polygons?: unknown } },
        );
        expect(first.options?.avoid_polygons).toBeDefined(); // lần 1: né vùng cảnh báo
        expect(second.options?.avoid_polygons).toBeUndefined(); // lần 2: không né
        expect(route.distance_meters).toBe(5040);
        expect(route.duration_seconds).toBe(456);
        expect(route.crosses_hazard).toBe(true);
        expect(route.hazards_crossed).toEqual([
          { id: 'h1', type: 'landslide', radius_meters: 200 },
        ]);
        // tra vùng bị cắt bằng đúng hình học tuyến vừa tìm được, ở dạng [lat, lng]
        expect(findCrossedBy).toHaveBeenCalledWith([
          [11.94, 108.44],
          [11.95, 108.45],
        ]);
      });

      it('có đường tránh ngay lần đầu → KHÔNG đánh dấu crosses_hazard và không tra vùng bị cắt', async () => {
        const findCrossedBy = jest.fn();
        axiosMock.post.mockResolvedValueOnce(orsRoute(3100, 228));

        const route = await build(findCrossedBy).findRoute(
          11.94,
          108.44,
          11.95,
          108.45,
        );

        expect(axiosMock.post).toHaveBeenCalledTimes(1);
        expect(route.crosses_hazard).toBeUndefined();
        expect(route.hazards_crossed).toBeUndefined();
        expect(findCrossedBy).not.toHaveBeenCalled();
      });

      it('thử lại không né mà vẫn không có đường → ném 503 "không tìm được tuyến", không tra vùng bị cắt', async () => {
        const findCrossedBy = jest.fn();
        axiosMock.post.mockRejectedValue(noRoute());

        await expect(
          build(findCrossedBy).findRoute(11.94, 108.44, 11.95, 108.45),
        ).rejects.toThrow('Không tìm được tuyến đường phù hợp');
        expect(axiosMock.post).toHaveBeenCalledTimes(2);
        expect(findCrossedBy).not.toHaveBeenCalled();
      });

      it('lỗi dịch vụ (timeout, không phải "không có đường") khi né → KHÔNG thử lại, 503', async () => {
        axiosMock.post.mockRejectedValue(
          new Error('timeout of 8000ms exceeded'),
        );

        await expect(
          build(jest.fn()).findRoute(11.94, 108.44, 11.95, 108.45),
        ).rejects.toThrow(ServiceUnavailableException);
        expect(axiosMock.post).toHaveBeenCalledTimes(1);
      });

      it('không có cảnh báo nào mà ORS vẫn báo không có đường → không thử lại (không phải do cảnh báo), 503', async () => {
        axiosMock.post.mockRejectedValue(noRoute());

        await expect(
          build(jest.fn(), null).findRoute(11.94, 108.44, 11.95, 108.45),
        ).rejects.toThrow('Không tìm được tuyến đường phù hợp');
        expect(axiosMock.post).toHaveBeenCalledTimes(1);
      });

      it('tra vùng bị cắt lỗi (DB) → vẫn trả tuyến xuyên vùng, hazards_crossed rỗng', async () => {
        const findCrossedBy = jest.fn().mockRejectedValue(new Error('db down'));
        axiosMock.post
          .mockRejectedValueOnce(noRoute())
          .mockResolvedValueOnce(orsRoute(5040, 456));

        const route = await build(findCrossedBy).findRoute(
          11.94,
          108.44,
          11.95,
          108.45,
        );

        expect(route.crosses_hazard).toBe(true);
        expect(route.hazards_crossed).toEqual([]);
      });
    });

    // Nạn nhân chỉ cần đường + thời gian đến: bỏ hướng dẫn rẽ và tuyến thay thế cho nhẹ, đỡ tốn quota ORS.
    it('detailed:false → không xin hướng dẫn rẽ/tuyến thay thế, instructions rỗng', async () => {
      const service = new RoutingService(
        buildConfig({ ORS_API_KEY: 'secret' }),
        buildGisService(),
        buildHazardsService(null),
      );
      // ORS THẬT khi instructions=false không trả `segments` (đã gặp lúc chạy thử với ORS thật: code cũ gọi
      // segments.flatMap → TypeError). Mock phải giống response thật, đừng thêm segments cho "đủ shape".
      axiosMock.post.mockResolvedValue({
        data: {
          features: [
            {
              geometry: {
                coordinates: [
                  [108.44, 11.94],
                  [108.45, 11.95],
                ],
              },
              properties: {
                summary: { distance: 1000, duration: 100 },
              },
            },
          ],
        },
      });

      const route = await service.findRoute(11.94, 108.44, 11.95, 108.45, {
        detailed: false,
      });

      const [, body] = axiosMock.post.mock.calls[0] as [
        string,
        {
          instructions: boolean;
          language?: string;
          alternative_routes?: unknown;
        },
      ];
      expect(body.instructions).toBe(false);
      expect(body.language).toBeUndefined();
      expect(body.alternative_routes).toBeUndefined();
      expect(route.instructions).toEqual([]);
      expect(route.alternate_geometry).toBeUndefined();
    });
  });

  describe('pickBestTeamByRoad', () => {
    const AVOID = {
      type: 'MultiPolygon' as const,
      coordinates: [
        [
          [
            [108.44, 11.94],
            [108.45, 11.94],
            [108.45, 11.95],
            [108.44, 11.94],
          ],
        ],
      ],
    };
    // 3 đội, đã xếp theo đường chim bay (gần → xa); lat khác nhau để nhận ra đội trong body ORS.
    const teams = [0, 1, 2].map((i) => ({
      id: `t${i}`,
      name: `Đội ${i}`,
      lat: 11.9 + i * 0.01,
      lng: 108.4,
    }));
    const okRes = (duration: number) => ({
      data: {
        features: [
          { properties: { summary: { distance: duration * 10, duration } } },
        ],
      },
    });
    const noRoute = () =>
      Object.assign(new Error('404'), { response: { status: 404 } });
    const teamOf = (body: { coordinates: number[][] }) =>
      Math.round((body.coordinates[0][1] - 11.9) / 0.01);
    const hasAvoid = (body: { options?: unknown }) =>
      (body.options as { avoid_polygons?: unknown } | undefined)
        ?.avoid_polygons !== undefined;

    const build = (avoid: typeof AVOID | null) =>
      new RoutingService(
        buildConfig({ ORS_API_KEY: 'secret' }),
        buildGisService(),
        buildHazardsService(avoid),
      );

    it('không có cảnh báo nào → giữ đội gần nhất đường chim bay, KHÔNG gọi ORS', async () => {
      const pick = await build(null).pickBestTeamByRoad(teams, 11.95, 108.45);
      expect(pick).toMatchObject({ mode: 'straight_line', team: teams[0] });
      expect(axiosMock.post).not.toHaveBeenCalled();
    });

    it('có cảnh báo → chọn đội đến NHANH NHẤT theo đường bộ, không phải đội gần nhất chim bay', async () => {
      const dur = [900, 300, 600];
      axiosMock.post.mockImplementation((_u, body) =>
        Promise.resolve(
          okRes(dur[teamOf(body as { coordinates: number[][] })]),
        ),
      );

      const pick = await build(AVOID).pickBestTeamByRoad(teams, 11.95, 108.45);

      expect(pick).toMatchObject({
        mode: 'road',
        team: teams[1],
        closerSkipped: 1,
      });
      expect(pick.travel).toEqual({
        distance_meters: 3000,
        duration_seconds: 300,
      });
      // mọi lượt tính đều gửi kèm vùng cảnh báo
      const bodies = axiosMock.post.mock.calls.map(
        (c) => c[1] as { options?: unknown },
      );
      expect(bodies.every(hasAvoid)).toBe(true);
    });

    it('đội gần nhất bị cảnh báo chặn hẳn (ORS 404 khi né, nhưng có đường khi không né) → loại, chọn đội kế', async () => {
      axiosMock.post.mockImplementation((_u, body) => {
        const b = body as { coordinates: number[][]; options?: unknown };
        const i = teamOf(b);
        if (i === 0 && hasAvoid(b)) return Promise.reject(noRoute());
        return Promise.resolve(okRes(500 + i * 100));
      });

      const pick = await build(AVOID).pickBestTeamByRoad(teams, 11.95, 108.45);

      expect(pick).toMatchObject({
        mode: 'road',
        team: teams[1],
        closerSkipped: 1,
      });
    });

    // Trước đây trả 'blocked' → SOS nằm 'pending' im lặng (bản deploy 26/11/2026: SOS của tài khoản mới
    // không được giao đội, bản đồ nạn nhân trống). Giờ vẫn chọn đội nhanh nhất NHƯNG đánh dấu đường đi xuyên vùng
    // cảnh báo để nơi gọi ghi rõ vào timeline; việc có chấp nhận phương án này hay không do nơi gọi quyết.
    it('mọi đội đều chỉ có đường XUYÊN vùng cảnh báo → through_hazard: chọn đội đi xuyên nhanh nhất', async () => {
      const free = [600, 400, 900];
      axiosMock.post.mockImplementation((_u, body) => {
        const b = body as { coordinates: number[][]; options?: unknown };
        return hasAvoid(b)
          ? Promise.reject(noRoute())
          : Promise.resolve(okRes(free[teamOf(b)]));
      });

      const pick = await build(AVOID).pickBestTeamByRoad(teams, 11.95, 108.45);

      expect(pick).toMatchObject({
        mode: 'through_hazard',
        team: teams[1],
        closerSkipped: 1,
      });
      expect(pick.travel).toEqual({
        distance_meters: 4000,
        duration_seconds: 400,
      });
    });

    it('danh sách ứng viên rỗng → blocked (không có đội nào để chọn)', async () => {
      const pick = await build(AVOID).pickBestTeamByRoad([], 11.95, 108.45);

      expect(pick).toMatchObject({ mode: 'blocked', team: null });
      expect(axiosMock.post).not.toHaveBeenCalled();
    });

    it('một đội chưa kết luận được (ORS lỗi) + đội khác chỉ có đường xuyên vùng → ưu tiên đội chưa kết luận, không đánh dấu xuyên vùng', async () => {
      axiosMock.post.mockImplementation((_u, body) => {
        const b = body as { coordinates: number[][]; options?: unknown };
        const i = teamOf(b);
        if (i === 0 && hasAvoid(b)) {
          return Promise.reject(new Error('timeout of 8000ms exceeded'));
        }
        return hasAvoid(b)
          ? Promise.reject(noRoute())
          : Promise.resolve(okRes(500));
      });

      const pick = await build(AVOID).pickBestTeamByRoad(teams, 11.95, 108.45);

      expect(pick).toMatchObject({ mode: 'straight_line', team: teams[0] });
    });

    it('nạn nhân không nằm gần đường nào (404 cả khi KHÔNG có cảnh báo) → không phải do cảnh báo, giữ đội gần nhất chim bay', async () => {
      axiosMock.post.mockRejectedValue(noRoute());

      const pick = await build(AVOID).pickBestTeamByRoad(teams, 11.95, 108.45);

      expect(pick).toMatchObject({ mode: 'straight_line', team: teams[0] });
    });

    it('ORS lỗi/timeout → lùi về đội gần nhất đường chim bay, không bỏ rơi SOS', async () => {
      axiosMock.post.mockRejectedValue(new Error('timeout of 8000ms exceeded'));

      const pick = await build(AVOID).pickBestTeamByRoad(teams, 11.95, 108.45);

      expect(pick).toMatchObject({ mode: 'straight_line', team: teams[0] });
    });
  });
});

// Chọn phương tiện (ô tô / xe máy / đi bộ). Đồng thời khoá an ninh: profile đi vào ĐƯỜNG DẪN URL gọi ORS nên
// service chỉ được tra từ danh sách trắng, không bao giờ ghép chuỗi do client gửi.
describe('RoutingService — phương tiện di chuyển', () => {
  const AVOID = {
    type: 'MultiPolygon' as const,
    coordinates: [
      [
        [
          [108.44, 11.94],
          [108.45, 11.94],
          [108.45, 11.95],
          [108.44, 11.94],
        ],
      ],
    ],
  };

  const ORS_OK = {
    data: {
      features: [
        {
          geometry: {
            coordinates: [
              [108.44, 11.94],
              [108.45, 11.95],
            ],
          },
          properties: { summary: { distance: 1000, duration: 100 } },
        },
      ],
    },
  };

  function build(avoid: typeof AVOID | null = null): RoutingService {
    return new RoutingService(
      buildConfig({ ORS_API_KEY: 'secret' }),
      buildGisService(),
      buildHazardsService(avoid),
    );
  }

  interface Sent {
    url: string;
    body: {
      options?: { avoid_features?: string[]; avoid_polygons?: unknown };
    };
  }
  function sent(call = 0): Sent {
    const [url, body] = axiosMock.post.mock.calls[call] as [
      string,
      Sent['body'],
    ];
    return { url, body };
  }

  beforeEach(() => {
    axiosMock.post.mockReset();
    axiosMock.post.mockResolvedValue(ORS_OK);
  });

  it('không truyền profile → ô tô (driving-car), chỉ tránh phà, kết quả ghi rõ profile=car', async () => {
    const r = await build().findRoute(11.94, 108.44, 11.95, 108.45);

    expect(sent().url).toContain('/driving-car/geojson');
    expect(sent().body.options).toEqual({ avoid_features: ['ferries'] });
    expect(r.profile).toBe('car');
    expect(r.profile_approximate).toBeUndefined();
  });

  it('đi bộ → foot-walking, chỉ tránh phà, profile=foot', async () => {
    const r = await build().findRoute(11.94, 108.44, 11.95, 108.45, {
      profile: 'foot',
    });

    expect(sent().url).toContain('/foot-walking/geojson');
    expect(sent().body.options).toEqual({ avoid_features: ['ferries'] });
    expect(r.profile).toBe('foot');
    expect(r.profile_approximate).toBeUndefined();
  });

  it('xe máy → đường ô tô nhưng avoid_features=["highways","ferries"], đánh dấu profile_approximate', async () => {
    const r = await build().findRoute(11.94, 108.44, 11.95, 108.45, {
      profile: 'motorcycle',
    });

    expect(sent().url).toContain('/driving-car/geojson');
    expect(sent().body.options).toEqual({
      avoid_features: ['highways', 'ferries'],
    });
    expect(r.profile).toBe('motorcycle');
    expect(r.profile_approximate).toBe(true);
  });

  it('xe máy + có vùng cảnh báo → gửi CẢ avoid_polygons lẫn avoid_features', async () => {
    await build(AVOID).findRoute(11.94, 108.44, 11.95, 108.45, {
      profile: 'motorcycle',
    });

    expect(sent().body.options).toEqual({
      avoid_polygons: AVOID,
      avoid_features: ['highways', 'ferries'],
    });
  });

  // Tham số "ferries" chỉ mới đối chiếu tài liệu ORS, chưa thử với key thật — sai thì MỌI tuyến hỏng, nên phải có đường lùi.
  it('ORS từ chối tham số (400 mã 2003) → gọi lại không kèm "ferries"; các lượt sau của phương tiện đó không gửi nữa', async () => {
    const badParam = Object.assign(new Error('400'), {
      response: { status: 400, data: { error: { code: 2003 } } },
    });
    axiosMock.post.mockRejectedValueOnce(badParam);
    const service = build();
    const go = () =>
      service.findRoute(11.94, 108.44, 11.95, 108.45, {
        profile: 'motorcycle',
      });

    await expect(go()).resolves.toMatchObject({ profile: 'motorcycle' });
    expect(axiosMock.post).toHaveBeenCalledTimes(2);
    expect(sent(1).body.options).toEqual({ avoid_features: ['highways'] });

    await go();
    expect(axiosMock.post).toHaveBeenCalledTimes(3);
    expect(sent(2).body.options).toEqual({ avoid_features: ['highways'] });
  });

  it('gọi lại mà vẫn 2003 (nguyên nhân là tham số KHÁC) → không tắt oan việc tránh phà ở lượt sau', async () => {
    const badParam = Object.assign(new Error('400'), {
      response: { status: 400, data: { error: { code: 2003 } } },
    });
    axiosMock.post
      .mockRejectedValueOnce(badParam)
      .mockRejectedValueOnce(badParam);
    const service = build();

    await expect(
      service.findRoute(11.94, 108.44, 11.95, 108.45),
    ).rejects.toThrow(ServiceUnavailableException);
    await service.findRoute(11.94, 108.44, 11.95, 108.45);

    expect(sent(2).body.options).toEqual({ avoid_features: ['ferries'] });
  });

  it('lỗi 400 khác (hoặc vẫn bị từ chối sau khi bỏ "ferries") → 503 như cũ, không lặp vô hạn', async () => {
    axiosMock.post.mockRejectedValue(
      Object.assign(new Error('400'), {
        response: { status: 400, data: { error: { code: 2003 } } },
      }),
    );

    await expect(
      build().findRoute(11.94, 108.44, 11.95, 108.45),
    ).rejects.toThrow(ServiceUnavailableException);
    expect(axiosMock.post).toHaveBeenCalledTimes(2);
  });

  it('đi bộ + có vùng cảnh báo → vẫn né vùng cảnh báo (sạt lở chặn cả người đi bộ)', async () => {
    await build(AVOID).findRoute(11.94, 108.44, 11.95, 108.45, {
      profile: 'foot',
    });

    expect(sent().url).toContain('/foot-walking/geojson');
    expect(sent().body.options).toEqual({
      avoid_polygons: AVOID,
      avoid_features: ['ferries'],
    });
  });

  it('xe máy: không có đường tránh cảnh báo → thử lại KHÔNG né cảnh báo nhưng VẪN tránh cao tốc', async () => {
    const khongCoDuong = Object.assign(new Error('404'), {
      response: { status: 404 },
    });
    axiosMock.post
      .mockRejectedValueOnce(khongCoDuong)
      .mockResolvedValueOnce(ORS_OK);

    const r = await build(AVOID).findRoute(11.94, 108.44, 11.95, 108.45, {
      profile: 'motorcycle',
    });

    expect(sent(0).body.options).toEqual({
      avoid_polygons: AVOID,
      avoid_features: ['highways', 'ferries'],
    });
    expect(sent(1).body.options).toEqual({
      avoid_features: ['highways', 'ferries'],
    });
    expect(r.crosses_hazard).toBe(true);
    expect(r.profile).toBe('motorcycle');
  });

  it('profile lạ lọt tới service (không qua DTO) → ném lỗi, KHÔNG gọi ORS (không ghép chuỗi vào URL)', async () => {
    await expect(
      build().findRoute(11.94, 108.44, 11.95, 108.45, {
        profile: '../x' as never,
      }),
    ).rejects.toThrow();
    expect(axiosMock.post).not.toHaveBeenCalled();
  });

  it('estimateTravel (chọn đội tự động) luôn tính theo đường ô tô — không bị profile của rescuer ảnh hưởng', async () => {
    await build().estimateTravel(11.94, 108.44, 11.95, 108.45, null);

    expect(sent().url).toContain('/driving-car/geojson');
    expect(sent().body.options).toEqual({ avoid_features: ['ferries'] });
  });
});

// Mỗi đội có phương tiện riêng (rescue_teams.vehicle, CLAUDE.md Mục 15.44): chọn đội tự động phải tính thời gian
// đi theo ĐÚNG phương tiện của từng đội, không mặc định ô tô.
describe('RoutingService.pickBestTeamByRoad — phương tiện từng đội', () => {
  const AVOID = {
    type: 'MultiPolygon' as const,
    coordinates: [
      [
        [
          [108.44, 11.94],
          [108.45, 11.94],
          [108.45, 11.95],
          [108.44, 11.94],
        ],
      ],
    ],
  };
  // Đội 0 gần nhất chim bay nhưng đi BỘ; đội 1, 2 xa hơn đi ô tô / xe máy.
  const vehicles = ['foot', 'car', 'motorcycle'] as const;
  const teams = vehicles.map((vehicle, i) => ({
    id: `t${i}`,
    name: `Đội ${i}`,
    lat: 11.9 + i * 0.01,
    lng: 108.4,
    vehicle,
  }));
  const okRes = (duration: number) => ({
    data: {
      features: [
        { properties: { summary: { distance: duration * 10, duration } } },
      ],
    },
  });
  interface Sent {
    url: string;
    body: { coordinates: number[][]; options?: unknown };
  }
  const calls = (): Sent[] =>
    axiosMock.post.mock.calls.map((c) => ({
      url: c[0] as string,
      body: c[1] as Sent['body'],
    }));
  const teamOf = (s: Sent): number =>
    Math.round((s.body.coordinates[0][1] - 11.9) / 0.01);
  const build = (avoid: typeof AVOID | null) =>
    new RoutingService(
      buildConfig({ ORS_API_KEY: 'secret' }),
      buildGisService(),
      buildHazardsService(avoid),
    );

  beforeEach(() => {
    axiosMock.post.mockReset();
  });

  it('có cảnh báo: mỗi đội được tính theo ĐÚNG phương tiện của nó (đi bộ → foot-walking, ô tô → driving-car)', async () => {
    axiosMock.post.mockResolvedValue(okRes(600));

    await build(AVOID).pickBestTeamByRoad(teams, 11.95, 108.45);

    const byTeam = new Map(calls().map((c) => [teamOf(c), c.url]));
    expect(byTeam.get(0)).toContain('/foot-walking/');
    expect(byTeam.get(1)).toContain('/driving-car/');
    expect(byTeam.get(2)).toContain('/driving-car/'); // xe máy xấp xỉ qua ORS khi chưa cấu hình Valhalla
  });

  it('không cảnh báo nhưng ĐỘI KHÁC PHƯƠNG TIỆN: tính thời gian thật, đội đi bộ gần nhất chim bay KHÔNG thắng đội ô tô xa hơn', async () => {
    const dur = [3000, 400, 700]; // đi bộ 50 phút, ô tô 7 phút, xe máy 12 phút
    axiosMock.post.mockImplementation((_u, body) =>
      Promise.resolve(
        okRes(dur[teamOf({ url: '', body: body as Sent['body'] })]),
      ),
    );

    const pick = await build(null).pickBestTeamByRoad(teams, 11.95, 108.45);

    expect(pick).toMatchObject({
      mode: 'road',
      team: teams[1],
      closerSkipped: 1,
    });
    expect(pick.travel).toEqual({
      distance_meters: 4000,
      duration_seconds: 400,
    });
    // không có cảnh báo → không gửi avoid_polygons (đội xe máy vẫn có avoid_features của cách xấp xỉ)
    expect(
      calls().every(
        (c) =>
          (c.body.options as { avoid_polygons?: unknown } | undefined)
            ?.avoid_polygons === undefined,
      ),
    ).toBe(true);
  });

  it('không cảnh báo, mọi đội đều ô tô (hoặc chưa có vehicle) → giữ đội gần nhất chim bay, KHÔNG gọi ORS', async () => {
    const allCar = teams.map((t) => ({ ...t, vehicle: 'car' as const }));
    const noVehicle = teams.map(({ vehicle: _v, ...t }) => t);

    for (const list of [allCar, noVehicle]) {
      const pick = await build(null).pickBestTeamByRoad(list, 11.95, 108.45);
      expect(pick).toMatchObject({ mode: 'straight_line', team: list[0] });
    }
    expect(axiosMock.post).not.toHaveBeenCalled();
  });

  it('không cảnh báo, chỉ 1 ứng viên (dù đi bộ) → chọn luôn, không tốn lượt ORS', async () => {
    const pick = await build(null).pickBestTeamByRoad(
      [teams[0]],
      11.95,
      108.45,
    );

    expect(pick).toMatchObject({ mode: 'straight_line', team: teams[0] });
    expect(axiosMock.post).not.toHaveBeenCalled();
  });

  it('không cảnh báo, ORS lỗi hết → lùi về đội gần nhất chim bay, không bỏ rơi SOS', async () => {
    axiosMock.post.mockRejectedValue(new Error('timeout'));

    const pick = await build(null).pickBestTeamByRoad(teams, 11.95, 108.45);

    expect(pick).toMatchObject({ mode: 'straight_line', team: teams[0] });
  });

  it('vehicle lạ/không hợp lệ trong dữ liệu → coi là ô tô (không ghép chuỗi lạ vào URL ORS)', async () => {
    axiosMock.post.mockResolvedValue(okRes(600));
    const weird = [
      { ...teams[0], vehicle: 'driving-hgv/../x' as unknown as 'car' },
      teams[1],
    ];

    await build(AVOID).pickBestTeamByRoad(weird, 11.95, 108.45);

    expect(calls().every((c) => c.url.includes('/driving-car/'))).toBe(true);
  });
});

describe('RoutingService.estimateTravel — phương tiện', () => {
  beforeEach(() => {
    axiosMock.post.mockReset();
    axiosMock.post.mockResolvedValue({
      data: {
        features: [
          { properties: { summary: { distance: 500, duration: 60 } } },
        ],
      },
    });
  });

  it('mặc định ô tô; truyền foot → foot-walking', async () => {
    const svc = new RoutingService(
      buildConfig({ ORS_API_KEY: 'secret' }),
      buildGisService(),
      buildHazardsService(null),
    );

    await svc.estimateTravel(11.94, 108.44, 11.95, 108.45, null);
    await svc.estimateTravel(11.94, 108.44, 11.95, 108.45, null, 'foot');

    expect(axiosMock.post.mock.calls[0][0]).toContain('/driving-car/');
    expect(axiosMock.post.mock.calls[1][0]).toContain('/foot-walking/');
  });
});

// Xe máy ĐÚNG NGHĨA qua Valhalla (CLAUDE.md Mục 15.44): chỉ khi đã cấu hình VALHALLA_ROUTE_URL. Lỗi Valhalla → lùi về
// ORS xấp xỉ (có cờ profile_approximate) chứ không để rescuer mất đường; ô tô/đi bộ không bao giờ chạm Valhalla.
describe('RoutingService — xe máy qua Valhalla', () => {
  const AVOID = {
    type: 'MultiPolygon' as const,
    coordinates: [
      [
        [
          [108.44, 11.94],
          [108.45, 11.94],
          [108.45, 11.95],
          [108.44, 11.94],
        ],
      ],
    ],
  };
  const VALHALLA_ROUTE = {
    distance_meters: 3500,
    duration_seconds: 420,
    geometry: [
      [11.94, 108.44],
      [11.95, 108.45],
    ] as [number, number][],
    instructions: [
      {
        text: 'Rẽ phải vào Quốc lộ 20',
        distance_meters: 100,
        lat: 11.94,
        lng: 108.44,
      },
    ],
  };
  const ORS_OK = {
    data: {
      features: [
        {
          geometry: {
            coordinates: [
              [108.44, 11.94],
              [108.45, 11.95],
            ],
          },
          properties: { summary: { distance: 1000, duration: 100 } },
        },
      ],
    },
  };
  const noRoute = () =>
    Object.assign(new Error('404'), { response: { status: 404 } });

  interface FakeValhalla {
    isConfigured: jest.Mock;
    route: jest.Mock;
  }
  function fakeValhalla(configured = true): FakeValhalla {
    return {
      isConfigured: jest.fn().mockReturnValue(configured),
      route: jest.fn().mockResolvedValue(VALHALLA_ROUTE),
    };
  }
  function build(
    valhalla: FakeValhalla,
    avoid: typeof AVOID | null = null,
    config: Record<string, string> = { ORS_API_KEY: 'secret' },
    hazards: HazardsService = buildHazardsService(avoid),
  ): RoutingService {
    return new RoutingService(
      buildConfig(config),
      buildGisService(),
      hazards,
      valhalla as unknown as ValhallaClient,
    );
  }

  beforeEach(() => {
    axiosMock.post.mockReset();
    axiosMock.post.mockResolvedValue(ORS_OK);
  });

  it('Valhalla không gửi hết được vùng cảnh báo → lượt đó dùng ORS (né được tất cả), nhưng KHÔNG coi Valhalla là hỏng: lượt thử lại không né vẫn dùng Valhalla', async () => {
    const v = fakeValhalla();
    v.route
      .mockRejectedValueOnce(new ValhallaAvoidLimitError())
      .mockResolvedValueOnce(VALHALLA_ROUTE);
    axiosMock.post.mockRejectedValueOnce(noRoute()); // ORS: né hết thì không có đường

    const r = await build(v, AVOID).findRoute(11.94, 108.44, 11.95, 108.45, {
      profile: 'motorcycle',
    });

    expect(v.route).toHaveBeenCalledTimes(2);
    expect(r.distance_meters).toBe(3500);
    expect(r.crosses_hazard).toBe(true);
    expect(r.profile_approximate).toBeUndefined();
  });

  it('xe máy + đã cấu hình Valhalla → dùng Valhalla (không gọi ORS), kết quả là tuyến xe máy thật, KHÔNG gắn cờ ước tính', async () => {
    const v = fakeValhalla();

    const r = await build(v).findRoute(11.94, 108.44, 11.95, 108.45, {
      profile: 'motorcycle',
    });

    expect(axiosMock.post).not.toHaveBeenCalled();
    expect(v.route).toHaveBeenCalledWith({
      from: { lat: 11.94, lng: 108.44 },
      to: { lat: 11.95, lng: 108.45 },
      avoidPolygons: null,
      detailed: true,
    });
    expect(r).toMatchObject({
      profile: 'motorcycle',
      distance_meters: 3500,
      duration_seconds: 420,
      geometry: VALHALLA_ROUTE.geometry,
      instructions: VALHALLA_ROUTE.instructions,
    });
    expect(r.profile_approximate).toBeUndefined();
  });

  it('xe máy + Valhalla: vùng cảnh báo được chuyển cho Valhalla; thiếu ORS_API_KEY cũng KHÔNG sao (không cần ORS)', async () => {
    const v = fakeValhalla();

    await build(v, AVOID, {}).findRoute(11.94, 108.44, 11.95, 108.45, {
      profile: 'motorcycle',
      detailed: false,
    });

    expect(v.route).toHaveBeenCalledWith(
      expect.objectContaining({ avoidPolygons: AVOID, detailed: false }),
    );
  });

  it('Valhalla lỗi dịch vụ → lùi về ORS xấp xỉ (driving-car + tránh cao tốc) và GẮN cờ profile_approximate', async () => {
    const v = fakeValhalla();
    v.route.mockRejectedValue(new ServiceUnavailableException('sập'));

    const r = await build(v).findRoute(11.94, 108.44, 11.95, 108.45, {
      profile: 'motorcycle',
    });

    const [url, body] = axiosMock.post.mock.calls[0] as [
      string,
      { options?: { avoid_features?: string[] } },
    ];
    expect(url).toContain('/driving-car/');
    expect(body.options?.avoid_features).toEqual(['highways', 'ferries']);
    expect(r).toMatchObject({
      profile: 'motorcycle',
      profile_approximate: true,
    });
  });

  it('chưa cấu hình Valhalla → ORS xấp xỉ như trước, không gọi Valhalla', async () => {
    const v = fakeValhalla(false);

    const r = await build(v).findRoute(11.94, 108.44, 11.95, 108.45, {
      profile: 'motorcycle',
    });

    expect(v.route).not.toHaveBeenCalled();
    expect(r.profile_approximate).toBe(true);
  });

  it('chưa cấu hình Valhalla và thiếu ORS_API_KEY → 503 như trước, không gọi gì', async () => {
    const v = fakeValhalla(false);

    await expect(
      build(v, null, {}).findRoute(11.94, 108.44, 11.95, 108.45, {
        profile: 'motorcycle',
      }),
    ).rejects.toThrow(ServiceUnavailableException);
    expect(v.route).not.toHaveBeenCalled();
    expect(axiosMock.post).not.toHaveBeenCalled();
  });

  it.each(['car', 'foot'] as const)(
    '%s không bao giờ chạm Valhalla dù đã cấu hình',
    async (profile) => {
      const v = fakeValhalla();

      await build(v).findRoute(11.94, 108.44, 11.95, 108.45, { profile });

      expect(v.route).not.toHaveBeenCalled();
      expect(axiosMock.post).toHaveBeenCalledTimes(1);
    },
  );

  it('Valhalla báo KHÔNG có đường khi né cảnh báo → thử lại không né cũng bằng Valhalla, đánh dấu crosses_hazard + liệt kê vùng bị cắt', async () => {
    const v = fakeValhalla();
    v.route.mockResolvedValueOnce(null).mockResolvedValueOnce(VALHALLA_ROUTE);
    const hazards = buildHazardsService(AVOID);
    (hazards.findCrossedBy as jest.Mock).mockResolvedValue([
      { id: 'h1', type: 'landslide', radius_meters: 200 },
    ]);

    const r = await build(v, AVOID, undefined, hazards).findRoute(
      11.94,
      108.44,
      11.95,
      108.45,
      { profile: 'motorcycle' },
    );

    expect(v.route).toHaveBeenCalledTimes(2);
    expect(v.route).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ avoidPolygons: AVOID }),
    );
    expect(v.route).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ avoidPolygons: null }),
    );
    expect(r.crosses_hazard).toBe(true);
    expect(r.hazards_crossed).toEqual([
      { id: 'h1', type: 'landslide', radius_meters: 200 },
    ]);
    expect(r.profile_approximate).toBeUndefined();
    expect(axiosMock.post).not.toHaveBeenCalled();
  });

  it('Valhalla vừa lỗi dịch vụ thì KHÔNG gọi lại Valhalla ở lần thử không né — đi thẳng ORS (đỡ chờ timeout lần 2)', async () => {
    const v = fakeValhalla();
    v.route.mockRejectedValue(new ServiceUnavailableException('sập'));
    axiosMock.post
      .mockRejectedValueOnce(noRoute()) // ORS: không có đường khi né
      .mockResolvedValueOnce(ORS_OK); // ORS: có đường khi không né

    const r = await build(v, AVOID).findRoute(11.94, 108.44, 11.95, 108.45, {
      profile: 'motorcycle',
    });

    expect(v.route).toHaveBeenCalledTimes(1);
    expect(axiosMock.post).toHaveBeenCalledTimes(2);
    expect(r).toMatchObject({
      crosses_hazard: true,
      profile_approximate: true,
    });
  });

  it('Valhalla và ORS đều không có đường → 503 "không tìm được tuyến"', async () => {
    const v = fakeValhalla();
    v.route.mockResolvedValue(null);

    await expect(
      build(v).findRoute(11.94, 108.44, 11.95, 108.45, {
        profile: 'motorcycle',
      }),
    ).rejects.toThrow(ServiceUnavailableException);
  });

  describe('estimateTravel / chọn đội', () => {
    it('đội đi xe máy: ước tính thời gian bằng Valhalla (chỉ đường + thời gian, không chỉ dẫn rẽ)', async () => {
      const v = fakeValhalla();

      const t = await build(v).estimateTravel(
        11.94,
        108.44,
        11.95,
        108.45,
        null,
        'motorcycle',
      );

      expect(t).toEqual({ distance_meters: 3500, duration_seconds: 420 });
      expect(v.route).toHaveBeenCalledWith(
        expect.objectContaining({ detailed: false }),
      );
      expect(axiosMock.post).not.toHaveBeenCalled();
    });

    it('Valhalla báo không có đường → null (khác lỗi dịch vụ)', async () => {
      const v = fakeValhalla();
      v.route.mockResolvedValue(null);

      await expect(
        build(v).estimateTravel(
          11.94,
          108.44,
          11.95,
          108.45,
          null,
          'motorcycle',
        ),
      ).resolves.toBeNull();
    });

    it('Valhalla lỗi dịch vụ → lùi về ORS xấp xỉ, vẫn có ước tính', async () => {
      const v = fakeValhalla();
      v.route.mockRejectedValue(new ServiceUnavailableException('sập'));

      const t = await build(v).estimateTravel(
        11.94,
        108.44,
        11.95,
        108.45,
        null,
        'motorcycle',
      );

      expect(t).toEqual({ distance_meters: 1000, duration_seconds: 100 });
    });

    it('chọn đội: đội xe máy thắng đội đi bộ gần hơn nhờ thời gian Valhalla; đội đi bộ vẫn tính qua ORS foot-walking', async () => {
      const v = fakeValhalla();
      v.route.mockResolvedValue({
        ...VALHALLA_ROUTE,
        distance_meters: 4000,
        duration_seconds: 300,
      });
      axiosMock.post.mockResolvedValue({
        data: {
          features: [
            { properties: { summary: { distance: 500, duration: 1800 } } },
          ],
        },
      });
      const teams = [
        { id: 'bo', name: 'Đội đi bộ', lat: 11.9, lng: 108.4, vehicle: 'foot' },
        {
          id: 'xm',
          name: 'Đội xe máy',
          lat: 11.91,
          lng: 108.4,
          vehicle: 'motorcycle',
        },
      ];

      const pick = await build(v).pickBestTeamByRoad(teams, 11.95, 108.45);

      expect(pick).toMatchObject({ mode: 'road', closerSkipped: 1 });
      expect(pick.team).toMatchObject({ id: 'xm' });
      expect(axiosMock.post.mock.calls[0][0] as string).toContain(
        '/foot-walking/',
      );
    });
  });
});
