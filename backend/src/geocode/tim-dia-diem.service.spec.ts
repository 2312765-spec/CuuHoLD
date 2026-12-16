// Tìm địa điểm (forward geocode) DỰ PHÒNG cho ô tìm trên /map — trình duyệt tìm trước trong file
// địa điểm đóng gói sẵn; không thấy thì mới hỏi OpenRouteService (Pelias) qua đây. Backend: giữ
// ORS_API_KEY, cache chung, và CHỈ trả địa điểm nằm trong một xã/phường Lâm Đồng (Pelias trả cả
// tỉnh lân cận dù đã giới hạn khung toạ độ — đo thật: "Hẻm 119 Trần Hưng Đạo" ra Bà Rịa).
import {
  BadRequestException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import axios from 'axios';
import type { GisService } from '../gis/gis.service';
import { LAMDONG_BBOX } from '../tiles/tile-bounds';
import { SO_KET_QUA_TOI_DA, TimDiaDiemService } from './tim-dia-diem.service';

jest.mock('axios');
const axiosGet = (
  axios as unknown as {
    get: jest.Mock<
      Promise<unknown>,
      [string, { params?: Record<string, unknown>; headers?: unknown }?]
    >;
  }
).get;

function buildConfig(env: Record<string, string> = { ORS_API_KEY: 'k' }) {
  return { get: (k: string) => env[k] } as unknown as ConfigService;
}

// Hình dạng thật của Pelias (đã gọi thử 2026-12-16): coordinates [lng, lat].
function feature(name: string, label: string, lng: number, lat: number) {
  return {
    geometry: { type: 'Point', coordinates: [lng, lat] },
    properties: { name, label },
  };
}

describe('TimDiaDiemService', () => {
  let findWardCodes: jest.Mock<
    Promise<(string | null)[]>,
    [{ lat: number; lng: number }[]]
  >;
  let svc: TimDiaDiemService;

  beforeEach(() => {
    axiosGet.mockReset();
    findWardCodes = jest.fn<
      Promise<(string | null)[]>,
      [{ lat: number; lng: number }[]]
    >();
    svc = new TimDiaDiemService(buildConfig(), {
      findWardCodes,
    } as unknown as GisService);
  });

  it('từ khoá < 2 ký tự (sau khi bỏ khoảng trắng) → 400, không gọi ORS', async () => {
    await expect(svc.tim('  a ')).rejects.toBeInstanceOf(BadRequestException);
    expect(axiosGet).not.toHaveBeenCalled();
  });

  it('thiếu ORS_API_KEY → 503', async () => {
    svc = new TimDiaDiemService(buildConfig({}), {
      findWardCodes,
    } as unknown as GisService);
    await expect(svc.tim('Chợ Đà Lạt')).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    expect(axiosGet).not.toHaveBeenCalled();
  });

  it('gọi Pelias đúng khung tỉnh + tiếng Việt; đảo [lng,lat]; bỏ kết quả ngoài tỉnh; kèm mã xã', async () => {
    axiosGet.mockResolvedValueOnce({
      data: {
        features: [
          feature('Chợ Đà Lạt', 'Chợ Đà Lạt, LD, Việt Nam', 108.4368, 11.9432),
          feature(
            'Hẻm 119 Đường Trần Hưng Đạo',
            'Hẻm 119 Đường Trần Hưng Đạo, BV, Việt Nam',
            107.2163,
            10.4858,
          ),
        ],
      },
    });
    findWardCodes.mockResolvedValueOnce(['24778', null]);

    const kq = await svc.tim('Chợ Đà Lạt');

    expect(kq).toEqual([
      { ten: 'Chợ Đà Lạt', lat: 11.9432, lng: 108.4368, maXa: '24778' },
    ]);
    const [url, cfg] = axiosGet.mock.calls[0];
    expect(url).toBe('https://api.heigit.org/pelias/v1/search');
    expect(cfg?.headers).toEqual({ Authorization: 'k' });
    expect(cfg?.params).toMatchObject({
      text: 'Chợ Đà Lạt',
      lang: 'vi',
      'boundary.rect.min_lat': LAMDONG_BBOX.minLat,
      'boundary.rect.max_lat': LAMDONG_BBOX.maxLat,
      'boundary.rect.min_lon': LAMDONG_BBOX.minLng,
      'boundary.rect.max_lon': LAMDONG_BBOX.maxLng,
    });
    expect(findWardCodes).toHaveBeenCalledWith([
      { lat: 11.9432, lng: 108.4368 },
      { lat: 10.4858, lng: 107.2163 },
    ]);
  });

  it(`tối đa ${SO_KET_QUA_TOI_DA} kết quả`, async () => {
    const nhieu = Array.from({ length: 9 }, (_, i) =>
      feature(`Điểm ${i}`, `Điểm ${i}`, 108.4 + i / 1000, 11.9),
    );
    axiosGet.mockResolvedValueOnce({ data: { features: nhieu } });
    findWardCodes.mockResolvedValueOnce(nhieu.map(() => '24778'));
    expect(await svc.tim('diem')).toHaveLength(SO_KET_QUA_TOI_DA);
  });

  it('cache theo từ khoá (không phân biệt hoa thường/khoảng trắng thừa) — lần 2 không gọi ORS', async () => {
    axiosGet.mockResolvedValueOnce({ data: { features: [] } });
    findWardCodes.mockResolvedValue([]);
    expect(await svc.tim('Chợ Đà Lạt')).toEqual([]);
    expect(await svc.tim('  chợ   đà lạt ')).toEqual([]);
    expect(axiosGet).toHaveBeenCalledTimes(1);
  });

  it('ORS lỗi → 503 và KHÔNG cache (lần sau gọi lại)', async () => {
    axiosGet.mockRejectedValueOnce(new Error('timeout'));
    await expect(svc.tim('Chợ Đà Lạt')).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    axiosGet.mockResolvedValueOnce({ data: { features: [] } });
    findWardCodes.mockResolvedValue([]);
    expect(await svc.tim('Chợ Đà Lạt')).toEqual([]);
    expect(axiosGet).toHaveBeenCalledTimes(2);
  });
});
