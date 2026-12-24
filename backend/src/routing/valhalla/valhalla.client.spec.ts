import { ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import axios from 'axios';
import { ValhallaAvoidLimitError, ValhallaClient } from './valhalla.client';
import type { AvoidPolygons } from '../route.types';

jest.mock('axios');

// Xem ghi chú ở routing.service.spec.ts: cast về { post: jest.Mock } để tránh unbound-method false-positive.
const axiosMock = axios as unknown as {
  post: jest.Mock<Promise<unknown>, unknown[]>;
};

const URL_ROUTE = 'https://valhalla.example.test/route';

function buildConfig(values: Record<string, string> = {}): ConfigService {
  return { get: (key: string) => values[key] } as unknown as ConfigService;
}
const CONFIGURED = { VALHALLA_ROUTE_URL: URL_ROUTE };

// Mã hoá polyline precision 6 cho dữ liệu mẫu (cùng thuật toán với polyline.spec.ts).
function encode(points: [number, number][]): string {
  let prevLat = 0;
  let prevLng = 0;
  let out = '';
  const enc = (v: number): string => {
    let n = v < 0 ? ~(v << 1) : v << 1;
    let s = '';
    while (n >= 0x20) {
      s += String.fromCharCode((0x20 | (n & 0x1f)) + 63);
      n >>= 5;
    }
    return s + String.fromCharCode(n + 63);
  };
  for (const [lat, lng] of points) {
    const la = Math.round(lat * 1e6);
    const ln = Math.round(lng * 1e6);
    out += enc(la - prevLat) + enc(ln - prevLng);
    prevLat = la;
    prevLng = ln;
  }
  return out;
}

const SHAPE: [number, number][] = [
  [11.940419, 108.458313],
  [11.941002, 108.459871],
  [11.938877, 108.461204],
  [11.9365, 108.4639],
];

// Cấu trúc đúng như tài liệu API Valhalla: trip.summary (length km, time giây), legs[].shape (polyline6),
// legs[].maneuvers[] (type, street_names, length km, time, begin_shape_index).
const VALHALLA_OK = {
  data: {
    trip: {
      status: 0,
      units: 'kilometers',
      summary: { length: 3.5, time: 420 },
      legs: [
        {
          shape: encode(SHAPE),
          summary: { length: 3.5, time: 420 },
          maneuvers: [
            {
              type: 1,
              street_names: ['Đường Hai Bà Trưng'],
              length: 0.4,
              time: 60,
              begin_shape_index: 0,
            },
            {
              type: 10,
              street_names: ['Quốc lộ 20'],
              length: 2.1,
              time: 240,
              begin_shape_index: 1,
            },
            { type: 4, length: 0, time: 0, begin_shape_index: 3 },
          ],
        },
      ],
    },
  },
};

function valhallaError(status: number, errorCode?: number): Error {
  return Object.assign(new Error(`Request failed with status code ${status}`), {
    response: {
      status,
      data:
        errorCode === undefined
          ? 'plain text'
          : { error_code: errorCode, error: 'x', status_code: status },
    },
  });
}

const FROM = { lat: 11.94, lng: 108.44 };
const TO = { lat: 11.95, lng: 108.45 };

interface Sent {
  url: string;
  body: Record<string, unknown>;
  opts: { params?: Record<string, string>; timeout?: number };
}
function sent(): Sent {
  const [url, body, opts] = axiosMock.post.mock.calls[0] as [
    string,
    Record<string, unknown>,
    Sent['opts'],
  ];
  return { url, body, opts };
}

describe('ValhallaClient', () => {
  beforeEach(() => {
    axiosMock.post.mockReset();
    axiosMock.post.mockResolvedValue(VALHALLA_OK);
  });

  describe('isConfigured', () => {
    it('chưa đặt VALHALLA_ROUTE_URL → false (xe máy lùi về ORS xấp xỉ)', () => {
      expect(new ValhallaClient(buildConfig()).isConfigured()).toBe(false);
      expect(
        new ValhallaClient(
          buildConfig({ VALHALLA_ROUTE_URL: '' }),
        ).isConfigured(),
      ).toBe(false);
    });

    it('đã đặt URL → true', () => {
      expect(new ValhallaClient(buildConfig(CONFIGURED)).isConfigured()).toBe(
        true,
      );
    });
  });

  describe('route — yêu cầu gửi đi', () => {
    it('POST tới đúng URL; toạ độ dạng {lat, lon} (KHÔNG phải lng); costing=motorcycle; đơn vị km; timeout', async () => {
      await new ValhallaClient(buildConfig(CONFIGURED)).route({
        from: FROM,
        to: TO,
        avoidPolygons: null,
        detailed: true,
      });

      const { url, body, opts } = sent();
      expect(url).toBe(URL_ROUTE);
      expect(body.locations).toEqual([
        { lat: 11.94, lon: 108.44 },
        { lat: 11.95, lon: 108.45 },
      ]);
      expect(body.costing).toBe('motorcycle');
      expect(body.units).toBe('kilometers');
      expect(opts.timeout).toBeGreaterThan(0);
      // chỉ dẫn rẽ do mình tự sinh tiếng Việt nên KHÔNG gửi language (Valhalla không có vi-VN)
      expect(JSON.stringify(body)).not.toContain('language');
    });

    it('không có vùng cảnh báo → bỏ hẳn exclude_polygons (không gửi mảng rỗng)', async () => {
      await new ValhallaClient(buildConfig(CONFIGURED)).route({
        from: FROM,
        to: TO,
        avoidPolygons: null,
        detailed: true,
      });

      expect('exclude_polygons' in sent().body).toBe(false);
    });

    it('có vùng cảnh báo → exclude_polygons = vành NGOÀI của từng polygon, toạ độ [lng, lat] như GeoJSON', async () => {
      const ring1 = [
        [108.44, 11.94],
        [108.45, 11.94],
        [108.45, 11.95],
        [108.44, 11.94],
      ];
      const hole = [
        [108.442, 11.942],
        [108.443, 11.942],
        [108.442, 11.943],
        [108.442, 11.942],
      ];
      const ring2 = [
        [108.5, 11.9],
        [108.51, 11.9],
        [108.51, 11.91],
        [108.5, 11.9],
      ];
      const avoid: AvoidPolygons = {
        type: 'MultiPolygon',
        coordinates: [[ring1, hole], [ring2]],
      };

      await new ValhallaClient(buildConfig(CONFIGURED)).route({
        from: FROM,
        to: TO,
        avoidPolygons: avoid,
        detailed: true,
      });

      // lỗ (hole) bị bỏ — Valhalla chỉ nhận vành ngoài
      expect(sent().body.exclude_polygons).toEqual([ring1, ring2]);
    });

    it('không cần chi tiết (ước tính thời gian) → directions_type=none; cần chi tiết → không gửi directions_type', async () => {
      const client = new ValhallaClient(buildConfig(CONFIGURED));
      await client.route({
        from: FROM,
        to: TO,
        avoidPolygons: null,
        detailed: false,
      });
      expect(sent().body.directions_type).toBe('none');

      axiosMock.post.mockClear();
      await client.route({
        from: FROM,
        to: TO,
        avoidPolygons: null,
        detailed: true,
      });
      expect('directions_type' in sent().body).toBe(false);
    });

    it('có VALHALLA_API_KEY → gửi qua query api_key (không nhét vào body); không có thì không gửi params', async () => {
      await new ValhallaClient(
        buildConfig({ ...CONFIGURED, VALHALLA_API_KEY: 'khoa-bi-mat' }),
      ).route({ from: FROM, to: TO, avoidPolygons: null, detailed: true });
      expect(sent().opts.params).toEqual({ api_key: 'khoa-bi-mat' });
      expect(JSON.stringify(sent().body)).not.toContain('khoa-bi-mat');

      axiosMock.post.mockClear();
      await new ValhallaClient(buildConfig(CONFIGURED)).route({
        from: FROM,
        to: TO,
        avoidPolygons: null,
        detailed: true,
      });
      expect(sent().opts.params).toBeUndefined();
    });

    it('chưa cấu hình mà vẫn bị gọi → ServiceUnavailableException, không gọi axios', async () => {
      await expect(
        new ValhallaClient(buildConfig()).route({
          from: FROM,
          to: TO,
          avoidPolygons: null,
          detailed: true,
        }),
      ).rejects.toThrow(ServiceUnavailableException);
      expect(axiosMock.post).not.toHaveBeenCalled();
    });
  });

  describe('route — kết quả', () => {
    it('chuẩn hoá: km → mét, giây, shape polyline6 → [lat, lng], chỉ dẫn tiếng Việt kèm toạ độ điểm rẽ', async () => {
      const r = await new ValhallaClient(buildConfig(CONFIGURED)).route({
        from: FROM,
        to: TO,
        avoidPolygons: null,
        detailed: true,
      });

      expect(r).not.toBeNull();
      expect(r!.distance_meters).toBe(3500);
      expect(r!.duration_seconds).toBe(420);
      expect(r!.geometry).toEqual(SHAPE);
      expect(r!.instructions).toEqual([
        {
          text: 'Bắt đầu đi trên Đường Hai Bà Trưng',
          distance_meters: 400,
          lat: 11.940419,
          lng: 108.458313,
        },
        {
          text: 'Rẽ phải vào Quốc lộ 20',
          distance_meters: 2100,
          lat: 11.941002,
          lng: 108.459871,
        },
        { text: 'Đã đến nơi', distance_meters: 0, lat: 11.9365, lng: 108.4639 },
      ]);
    });

    it('không cần chi tiết → instructions rỗng dù Valhalla có trả maneuvers', async () => {
      const r = await new ValhallaClient(buildConfig(CONFIGURED)).route({
        from: FROM,
        to: TO,
        avoidPolygons: null,
        detailed: false,
      });

      expect(r!.instructions).toEqual([]);
      expect(r!.distance_meters).toBe(3500);
    });

    it('begin_shape_index ngoài khoảng → kẹp vào [0, cuối] thay vì ra lat/lng undefined', async () => {
      axiosMock.post.mockResolvedValueOnce({
        data: {
          trip: {
            summary: { length: 1, time: 60 },
            legs: [
              {
                shape: encode(SHAPE),
                maneuvers: [
                  { type: 10, length: 1, time: 60, begin_shape_index: 999 },
                  { type: 15, length: 0, time: 0, begin_shape_index: -5 },
                ],
              },
            ],
          },
        },
      });

      const r = await new ValhallaClient(buildConfig(CONFIGURED)).route({
        from: FROM,
        to: TO,
        avoidPolygons: null,
        detailed: true,
      });

      expect(r!.instructions[0]).toMatchObject({ lat: 11.9365, lng: 108.4639 });
      expect(r!.instructions[1]).toMatchObject({
        lat: 11.940419,
        lng: 108.458313,
      });
    });
  });

  describe('route — lỗi', () => {
    // Mã lỗi trong tài liệu API: 442 không có đường, 441 vị trí không tới được, 170 hai vùng không thông nhau,
    // 171 không có đường nào gần điểm đó. Đều nghĩa là "không có tuyến" — KHÁC lỗi dịch vụ.
    it.each([442, 441, 170, 171])(
      'HTTP 400 mã %i = không có đường → trả null (để RoutingService thử lại không né cảnh báo), không ném lỗi',
      async (code) => {
        axiosMock.post.mockRejectedValueOnce(valhallaError(400, code));

        const r = await new ValhallaClient(buildConfig(CONFIGURED)).route({
          from: FROM,
          to: TO,
          avoidPolygons: null,
          detailed: true,
        });

        expect(r).toBeNull();
      },
    );

    it.each([
      ['mã 154 vượt giới hạn quãng đường', valhallaError(400, 154)],
      ['400 không có error_code', valhallaError(400)],
      ['401 sai/hết key', valhallaError(401)],
      ['429 hết hạn mức', valhallaError(429)],
      ['503 dịch vụ sập', valhallaError(503)],
      ['mất mạng/timeout', new Error('timeout of 8000ms exceeded')],
    ])(
      '%s → ServiceUnavailableException (để RoutingService lùi về ORS)',
      async (_ten, err) => {
        axiosMock.post.mockRejectedValueOnce(err);

        await expect(
          new ValhallaClient(buildConfig(CONFIGURED)).route({
            from: FROM,
            to: TO,
            avoidPolygons: null,
            detailed: true,
          }),
        ).rejects.toThrow(ServiceUnavailableException);
      },
    );

    it.each([
      ['không có trip', { data: {} }],
      ['trip không có legs', { data: { trip: { summary: {} } } }],
      [
        'shape rỗng',
        {
          data: {
            trip: { summary: { length: 1, time: 1 }, legs: [{ shape: '' }] },
          },
        },
      ],
      [
        'summary thiếu số',
        { data: { trip: { legs: [{ shape: encode(SHAPE) }] } } },
      ],
    ])(
      'phản hồi 200 nhưng hình dạng lạ (%s) → ServiceUnavailableException, không trả tuyến rỗng',
      async (_ten, res) => {
        axiosMock.post.mockResolvedValueOnce(res);

        await expect(
          new ValhallaClient(buildConfig(CONFIGURED)).route({
            from: FROM,
            to: TO,
            avoidPolygons: null,
            detailed: true,
          }),
        ).rejects.toThrow(ServiceUnavailableException);
      },
    );

    it('lỗi KHÔNG làm lộ key trong thông báo ném ra', async () => {
      axiosMock.post.mockRejectedValueOnce(
        new Error('Request failed https://x/route?api_key=khoa-bi-mat'),
      );

      const err = await new ValhallaClient(
        buildConfig({ ...CONFIGURED, VALHALLA_API_KEY: 'khoa-bi-mat' }),
      )
        .route({ from: FROM, to: TO, avoidPolygons: null, detailed: true })
        .catch((e: Error) => e);

      expect((err as Error).message).not.toContain('khoa-bi-mat');
    });
  });
});

// Giới hạn tổng chu vi exclude_polygons 10.000 m + phà — cả hai phát hiện khi gọi Stadia Maps thật (Mục 15.44).
describe('ValhallaClient — vượt giới hạn chu vi vùng cảnh báo', () => {
  // Vùng vuông cạnh ~2,2 km (chu vi ~8,8 km): 2 vùng là vượt hạn mức, mỗi lượt chỉ gửi được 1.
  function square(lat: number, lng: number, half = 0.01): number[][] {
    return [
      [lng - half, lat - half],
      [lng + half, lat - half],
      [lng + half, lat + half],
      [lng - half, lat + half],
      [lng - half, lat - half],
    ];
  }
  const NEAR = square(11.945, 108.47);
  const FAR = square(11.945, 108.6);
  const AVOID_TWO: AvoidPolygons = {
    type: 'MultiPolygon',
    coordinates: [[FAR], [NEAR]],
  };
  const okThrough = (points: [number, number][]) => ({
    data: {
      trip: {
        summary: { length: 5, time: 600, has_ferry: false },
        legs: [{ shape: encode(points) }],
      },
    },
  });
  const CLEAR = okThrough([
    [11.94, 108.44],
    [11.95, 108.45],
  ]);
  const THROUGH_FAR = okThrough([
    [11.94, 108.44],
    [11.99, 108.5],
    [11.945, 108.6],
    [11.95, 108.45],
  ]);
  const THROUGH_NEAR = okThrough([
    [11.94, 108.44],
    [11.945, 108.47],
    [11.95, 108.45],
  ]);
  const bodyOf = (i: number): Record<string, unknown> =>
    (axiosMock.post.mock.calls[i] as [string, Record<string, unknown>])[1];
  const go = () =>
    new ValhallaClient(buildConfig(CONFIGURED)).route({
      from: FROM,
      to: TO,
      avoidPolygons: AVOID_TWO,
      detailed: false,
    });

  beforeEach(() => {
    axiosMock.post.mockReset();
  });

  it('chỉ gửi vùng gần tuyến; tuyến trả về không cắt vùng bị bỏ → dùng luôn, 1 lượt gọi', async () => {
    axiosMock.post.mockResolvedValue(CLEAR);

    const r = await go();

    expect(r?.distance_meters).toBe(5000);
    expect(axiosMock.post).toHaveBeenCalledTimes(1);
    expect(bodyOf(0).exclude_polygons).toEqual([NEAR]);
  });

  it('tuyến cắt vùng bị bỏ → thử lại MỘT lần, ưu tiên gửi đúng vùng đó', async () => {
    axiosMock.post
      .mockResolvedValueOnce(THROUGH_FAR)
      .mockResolvedValueOnce(CLEAR);

    const r = await go();

    expect(r?.distance_meters).toBe(5000);
    expect(axiosMock.post).toHaveBeenCalledTimes(2);
    expect(bodyOf(1).exclude_polygons).toEqual([FAR]);
  });

  it('thử lại vẫn cắt một vùng bị bỏ → ValhallaAvoidLimitError, KHÔNG trả tuyến xuyên cảnh báo mà không báo', async () => {
    axiosMock.post
      .mockResolvedValueOnce(THROUGH_FAR)
      .mockResolvedValueOnce(THROUGH_NEAR);

    await expect(go()).rejects.toThrow(ValhallaAvoidLimitError);
    expect(axiosMock.post).toHaveBeenCalledTimes(2);
  });

  it('vùng bị cắt quá lớn, không cách nào gửi được → báo ngay, không gọi lượt thứ hai vô ích', async () => {
    axiosMock.post.mockResolvedValue(THROUGH_NEAR);
    const huge = square(11.945, 108.47, 0.03);

    await expect(
      new ValhallaClient(buildConfig(CONFIGURED)).route({
        from: FROM,
        to: TO,
        avoidPolygons: { type: 'MultiPolygon', coordinates: [[huge]] },
        detailed: false,
      }),
    ).rejects.toThrow(ValhallaAvoidLimitError);
    expect(axiosMock.post).toHaveBeenCalledTimes(1);
  });

  it('máy chủ vẫn báo vượt giới hạn (error_code 167) → ValhallaAvoidLimitError', async () => {
    axiosMock.post.mockRejectedValue(valhallaError(400, 167));

    await expect(go()).rejects.toThrow(ValhallaAvoidLimitError);
  });
});

describe('ValhallaClient — phà không phải đường bộ', () => {
  const withFerry = (hasFerry: boolean) => ({
    data: {
      trip: {
        ...VALHALLA_OK.data.trip,
        summary: { length: 110.4, time: 13740, has_ferry: hasFerry },
      },
    },
  });
  const go = () =>
    new ValhallaClient(buildConfig(CONFIGURED)).route({
      from: FROM,
      to: TO,
      avoidPolygons: null,
      detailed: false,
    });

  beforeEach(() => {
    axiosMock.post.mockReset();
  });

  it('tuyến có đoạn đi phà (đảo Phú Quý ↔ đất liền) → null = không có đường bộ', async () => {
    axiosMock.post.mockResolvedValue(withFerry(true));
    await expect(go()).resolves.toBeNull();
  });

  it('has_ferry=false → vẫn là tuyến bình thường', async () => {
    axiosMock.post.mockResolvedValue(withFerry(false));
    await expect(go()).resolves.toMatchObject({ distance_meters: 110400 });
  });

  it('xin máy chủ hạn chế dùng phà khi còn đường bộ khác', async () => {
    axiosMock.post.mockResolvedValue(withFerry(false));
    await go();
    expect(sent().body.costing_options).toEqual({
      motorcycle: { use_ferry: 0 },
    });
  });
});
