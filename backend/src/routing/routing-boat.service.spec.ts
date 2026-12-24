import { ServiceUnavailableException } from '@nestjs/common';
import axios from 'axios';
import { ConfigService } from '@nestjs/config';
import { RoutingService } from './routing.service';
import type { ValhallaClient } from './valhalla/valhalla.client';
import type { WaterwayService } from './waterway/waterway.service';
import type { GisService } from '../gis/gis.service';
import type { HazardsService } from '../hazards/hazards.service';
import type { NormalizedRoute } from './route.types';

jest.mock('axios');
const axiosMock = axios as unknown as {
  post: jest.Mock<Promise<unknown>, unknown[]>;
};

const TUYEN_NUOC: NormalizedRoute = {
  distance_meters: 5200,
  duration_seconds: 1300,
  geometry: [
    [11.5, 107.4],
    [11.51, 107.42],
  ],
  instructions: [
    {
      text: 'Đưa xuồng xuống nước. Đi theo Sông Đồng Nai',
      distance_meters: 5000,
      lat: 11.5,
      lng: 107.4,
    },
  ],
  access_start_meters: 120,
  access_end_meters: 80,
};
const AVOID = {
  type: 'MultiPolygon' as const,
  coordinates: [
    [
      [
        [107.4, 11.5],
        [107.41, 11.5],
        [107.41, 11.51],
        [107.4, 11.5],
      ],
    ],
  ],
};

function build(
  options: {
    water?: NormalizedRoute | null | Error;
    avoid?: typeof AVOID | null;
    orsKey?: boolean;
    inside?: boolean;
  } = {},
) {
  const water = options.water === undefined ? TUYEN_NUOC : options.water;
  const waterRoute = jest.fn((_request: unknown) =>
    water instanceof Error ? Promise.reject(water) : Promise.resolve(water),
  );
  const findActiveAvoidPolygons = jest
    .fn()
    .mockResolvedValue(options.avoid ?? null);
  const isPointInProvince = jest.fn().mockResolvedValue(options.inside ?? true);
  const service = new RoutingService(
    {
      get: (k: string) =>
        k === 'ORS_API_KEY' && options.orsKey !== false ? 'secret' : undefined,
    } as unknown as ConfigService,
    { isPointInProvince } as unknown as GisService,
    {
      findActiveAvoidPolygons,
      findCrossedBy: jest.fn().mockResolvedValue([]),
    } as unknown as HazardsService,
    { isConfigured: () => false } as unknown as ValhallaClient,
    { route: waterRoute } as unknown as WaterwayService,
  );
  return { service, waterRoute, findActiveAvoidPolygons, isPointInProvince };
}

beforeEach(() => axiosMock.post.mockReset());

describe('RoutingService.findRoute — xuồng/ca nô (boat)', () => {
  it('dùng WaterwayService, không gọi ORS và không cần ORS_API_KEY; luôn ghi là ước tính, kèm quãng lên/xuống nước', async () => {
    const { service, waterRoute } = build({ orsKey: false });

    const r = await service.findRoute(11.5, 107.4, 11.51, 107.42, {
      profile: 'boat',
    });

    expect(r).toEqual({
      ...TUYEN_NUOC,
      profile: 'boat',
      profile_approximate: true,
    });
    expect(waterRoute).toHaveBeenCalledWith({
      from: { lat: 11.5, lng: 107.4 },
      to: { lat: 11.51, lng: 107.42 },
      detailed: true,
    });
    expect(axiosMock.post).not.toHaveBeenCalled();
  });

  it('nạn nhân ở NGOÀI KHƠI (ngoài ranh giới xã trên đất liền) vẫn tìm đường được', async () => {
    const { service } = build({ inside: false });
    await expect(
      service.findRoute(10.9, 108.1, 10.7, 108.5, { profile: 'boat' }),
    ).resolves.toMatchObject({ profile: 'boat' });
  });

  it('cảnh báo chặn ĐƯỜNG BỘ (sạt lở, cây đổ) không áp cho đường thuỷ', async () => {
    const { service, findActiveAvoidPolygons } = build({ avoid: AVOID });
    const r = await service.findRoute(11.5, 107.4, 11.51, 107.42, {
      profile: 'boat',
    });
    expect(r.crosses_hazard).toBeUndefined();
    expect(findActiveAvoidPolygons).not.toHaveBeenCalled();
  });

  it('không có đường thuỷ → 503 nói rõ lý do, KHÔNG lùi sang đường bộ (xuồng không chạy trên đường)', async () => {
    const { service } = build({ water: null });
    await expect(
      service.findRoute(11.94, 108.44, 11.95, 108.45, { profile: 'boat' }),
    ).rejects.toThrow(/đường thuỷ/);
    expect(axiosMock.post).not.toHaveBeenCalled();
  });
});

describe('RoutingService.pickBestTeamByRoad — có đội xuồng', () => {
  const xuong = {
    id: 'x',
    name: 'Đội xuồng',
    lat: 11.5,
    lng: 107.4,
    vehicle: 'boat',
  };
  const oto = {
    id: 'o',
    name: 'Đội ô tô',
    lat: 11.45,
    lng: 107.4,
    vehicle: 'car',
  };
  const DICH = [11.51, 107.42] as const;
  const ors = (duration: number) => ({
    data: {
      features: [
        { properties: { summary: { distance: duration * 10, duration } } },
      ],
    },
  });
  const khongCoDuong = Object.assign(new Error('404'), {
    response: { status: 404 },
  });

  it('xuồng đến sớm hơn → chọn xuồng; ô tô sớm hơn → chọn ô tô', async () => {
    axiosMock.post.mockResolvedValue(ors(2000));
    expect(
      await build().service.pickBestTeamByRoad([xuong, oto], ...DICH),
    ).toMatchObject({ mode: 'road', team: xuong });
    axiosMock.post.mockResolvedValue(ors(600));
    expect(
      await build().service.pickBestTeamByRoad([xuong, oto], ...DICH),
    ).toMatchObject({ mode: 'road', team: oto });
  });

  it('đường bộ bị cảnh báo chặn hết, xuồng vẫn tới được → chọn xuồng thay vì đưa ô tô xuyên vùng cảnh báo', async () => {
    axiosMock.post.mockRejectedValue(khongCoDuong);
    expect(
      await build({ avoid: AVOID }).service.pickBestTeamByRoad(
        [oto, xuong],
        ...DICH,
      ),
    ).toMatchObject({ mode: 'road', team: xuong });
  });

  it('đội xuồng gần nhất nhưng KHÔNG có đường thuỷ → nhường đội đi đường bộ, kể cả khi ORS lỗi', async () => {
    axiosMock.post.mockResolvedValue(ors(900));
    expect(
      await build({ water: null }).service.pickBestTeamByRoad(
        [xuong, oto],
        ...DICH,
      ),
    ).toMatchObject({ mode: 'road', team: oto });
    axiosMock.post.mockRejectedValue(new Error('timeout'));
    for (const avoid of [null, AVOID]) {
      expect(
        await build({ water: null, avoid }).service.pickBestTeamByRoad(
          [xuong, oto],
          ...DICH,
        ),
      ).toMatchObject({ mode: 'straight_line', team: oto });
    }
  });

  it('không có đường thuỷ + ô tô chỉ có đường xuyên cảnh báo → through_hazard ô tô, không phải đội xuồng', async () => {
    axiosMock.post.mockImplementation((_u, body) =>
      (body as { options?: { avoid_polygons?: unknown } }).options
        ?.avoid_polygons
        ? Promise.reject(khongCoDuong)
        : Promise.resolve(ors(700)),
    );
    expect(
      await build({ water: null, avoid: AVOID }).service.pickBestTeamByRoad(
        [xuong, oto],
        ...DICH,
      ),
    ).toMatchObject({ mode: 'through_hazard', team: oto });
  });

  it('chỉ có đội xuồng và không có đường thuỷ (dù chỉ 1 ứng viên, không cảnh báo) → no_waterway để nơi gọi tìm đội khác trước', async () => {
    expect(
      await build({ water: null }).service.pickBestTeamByRoad([xuong], ...DICH),
    ).toEqual({
      mode: 'no_waterway',
      team: xuong,
      travel: null,
      closerSkipped: 0,
    });
  });

  it('ORS lỗi: chuyến xuồng dài KHÔNG thắng đội ô tô ở gần chỉ vì xuồng là đội duy nhất tính được thời gian', async () => {
    axiosMock.post.mockRejectedValue(new Error('timeout'));
    const xa = { ...TUYEN_NUOC, duration_seconds: 5 * 3600 };
    expect(
      await build({ water: xa }).service.pickBestTeamByRoad(
        [oto, xuong],
        ...DICH,
      ),
    ).toMatchObject({ mode: 'straight_line', team: oto });
    // Xuồng ngay cạnh nạn nhân thì vẫn chọn xuồng.
    const gan = { ...TUYEN_NUOC, duration_seconds: 120 };
    expect(
      await build({ water: gan }).service.pickBestTeamByRoad(
        [oto, xuong],
        ...DICH,
      ),
    ).toMatchObject({ mode: 'road', team: xuong });
  });

  it('lỗi đọc dữ liệu đường thuỷ → coi như chưa kết luận, không bỏ rơi SOS', async () => {
    expect(
      await build({
        water: new ServiceUnavailableException('hỏng'),
      }).service.pickBestTeamByRoad([xuong], ...DICH),
    ).toMatchObject({ mode: 'straight_line', team: xuong });
  });
});
