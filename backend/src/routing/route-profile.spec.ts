import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import {
  DEFAULT_ROUTE_PROFILE,
  ROUTE_PROFILES,
  ROUTE_PROFILE_SPECS,
  ROUTE_PROFILE_SPEED_KMH,
  estimateEtaMinutes,
} from './route-profile';
import { RouteQueryDto } from './dto/route-query.dto';

const DIEM = { fromLat: 11.94, fromLng: 108.44, toLat: 11.95, toLng: 108.45 };

async function loiProfile(profile: unknown): Promise<boolean> {
  const dto = plainToInstance(RouteQueryDto, { ...DIEM, profile });
  const errors = await validate(dto);
  return errors.some((e) => e.property === 'profile');
}

describe('ROUTE_PROFILE_SPECS (phương tiện → profile OpenRouteService)', () => {
  it('có đúng 4 phương tiện: ô tô, xe máy, đi bộ, xuồng/ca nô; mặc định ô tô', () => {
    expect([...ROUTE_PROFILES]).toEqual(['car', 'motorcycle', 'foot', 'boat']);
    expect(DEFAULT_ROUTE_PROFILE).toBe('car');
  });

  it('ô tô → driving-car, chỉ tránh phà, không phải ước tính', () => {
    expect(ROUTE_PROFILE_SPECS.car).toEqual({
      orsProfile: 'driving-car',
      avoidFeatures: ['ferries'],
      approximate: false,
    });
  });

  it('đi bộ → foot-walking, KHÔNG gửi avoid_features của xe (ORS từ chối "highways" cho profile đi bộ)', () => {
    expect(ROUTE_PROFILE_SPECS.foot).toEqual({
      orsProfile: 'foot-walking',
      avoidFeatures: ['ferries'],
      approximate: false,
    });
  });

  it('xe máy → ORS không có profile xe máy: dùng đường ô tô nhưng tránh cao tốc (xe máy cấm vào), đánh dấu là ước tính', () => {
    expect(ROUTE_PROFILE_SPECS.motorcycle).toEqual({
      orsProfile: 'driving-car',
      avoidFeatures: ['highways', 'ferries'],
      approximate: true,
    });
  });

  it('mọi phương tiện đường bộ đều có cấu hình ORS; xuồng thì KHÔNG (tính bằng WaterwayService)', () => {
    expect(Object.keys(ROUTE_PROFILE_SPECS).sort()).toEqual(
      ROUTE_PROFILES.filter((p) => p !== 'boat').sort(),
    );
  });
});

describe('RouteQueryDto.profile (nằm trong URL gọi ORS nên phải là danh sách trắng)', () => {
  it('không gửi profile vẫn hợp lệ (mặc định ô tô — client cũ không đổi hành vi)', async () => {
    expect(await loiProfile(undefined)).toBe(false);
  });

  it.each(['car', 'motorcycle', 'foot', 'boat'])('nhận "%s"', async (p) => {
    expect(await loiProfile(p)).toBe(false);
  });

  it.each([
    'bicycle',
    'driving-car', // tên profile của ORS — client không được tự chọn thẳng
    'driving-hgv',
    'cycling-regular',
    '../../../v2/isochrones/driving-car',
    '',
    'CAR',
  ])('từ chối "%s"', async (p) => {
    expect(await loiProfile(p)).toBe(true);
  });
});

describe('estimateEtaMinutes (thời gian ước tính theo đường chim bay, theo phương tiện)', () => {
  it('tốc độ giả định: ô tô 40 (SRS F-GIS-01), xe máy 35, đi bộ 5, xuồng 15 km/h', () => {
    expect(ROUTE_PROFILE_SPEED_KMH).toEqual({
      car: 40,
      motorcycle: 35,
      foot: 5,
      boat: 15,
    });
  });

  it('cùng 10 km: ô tô 15 phút, xe máy 17 phút, đi bộ 120 phút', () => {
    expect(estimateEtaMinutes(10_000, 'car')).toBe(15);
    expect(estimateEtaMinutes(10_000, 'motorcycle')).toBe(17);
    expect(estimateEtaMinutes(10_000, 'foot')).toBe(120);
  });

  it('làm tròn tới phút gần nhất; 0 m → 0 phút', () => {
    expect(estimateEtaMinutes(1626, 'car')).toBe(2); // 2,44
    expect(estimateEtaMinutes(1626, 'foot')).toBe(20); // 19,5
    expect(estimateEtaMinutes(0, 'foot')).toBe(0);
  });

  it('phương tiện thiếu/lạ (dữ liệu cũ, chuỗi lạ, tên trên prototype) → tính như ô tô', () => {
    for (const v of [undefined, null, '', 'tank', 'constructor', '__proto__']) {
      expect(estimateEtaMinutes(10_000, v)).toBe(15);
    }
  });
});
