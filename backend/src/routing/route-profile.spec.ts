import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import {
  DEFAULT_ROUTE_PROFILE,
  ROUTE_PROFILES,
  ROUTE_PROFILE_SPECS,
} from './route-profile';
import { RouteQueryDto } from './dto/route-query.dto';

const DIEM = { fromLat: 11.94, fromLng: 108.44, toLat: 11.95, toLng: 108.45 };

async function loiProfile(profile: unknown): Promise<boolean> {
  const dto = plainToInstance(RouteQueryDto, { ...DIEM, profile });
  const errors = await validate(dto);
  return errors.some((e) => e.property === 'profile');
}

describe('ROUTE_PROFILE_SPECS (phương tiện → profile OpenRouteService)', () => {
  it('có đúng 3 phương tiện: ô tô, xe máy, đi bộ; mặc định ô tô', () => {
    expect([...ROUTE_PROFILES]).toEqual(['car', 'motorcycle', 'foot']);
    expect(DEFAULT_ROUTE_PROFILE).toBe('car');
  });

  it('ô tô → driving-car, không loại trừ gì thêm, không phải ước tính', () => {
    expect(ROUTE_PROFILE_SPECS.car).toEqual({
      orsProfile: 'driving-car',
      avoidFeatures: [],
      approximate: false,
    });
  });

  it('đi bộ → foot-walking, KHÔNG gửi avoid_features của xe (ORS từ chối "highways" cho profile đi bộ)', () => {
    expect(ROUTE_PROFILE_SPECS.foot).toEqual({
      orsProfile: 'foot-walking',
      avoidFeatures: [],
      approximate: false,
    });
  });

  it('xe máy → ORS không có profile xe máy: dùng đường ô tô nhưng tránh cao tốc (xe máy cấm vào), đánh dấu là ước tính', () => {
    expect(ROUTE_PROFILE_SPECS.motorcycle).toEqual({
      orsProfile: 'driving-car',
      avoidFeatures: ['highways'],
      approximate: true,
    });
  });

  it('mọi phương tiện đều có cấu hình (không thiếu khoá)', () => {
    for (const p of ROUTE_PROFILES) {
      expect(ROUTE_PROFILE_SPECS[p]).toBeDefined();
    }
  });
});

describe('RouteQueryDto.profile (nằm trong URL gọi ORS nên phải là danh sách trắng)', () => {
  it('không gửi profile vẫn hợp lệ (mặc định ô tô — client cũ không đổi hành vi)', async () => {
    expect(await loiProfile(undefined)).toBe(false);
  });

  it.each(['car', 'motorcycle', 'foot'])('nhận "%s"', async (p) => {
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
