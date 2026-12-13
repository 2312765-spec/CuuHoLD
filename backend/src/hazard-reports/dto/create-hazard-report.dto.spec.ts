import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import {
  CreateHazardReportDto,
  PhotoMetaDto,
} from './create-hazard-report.dto';

// Dựng đúng như ValidationPipe toàn cục ở main.ts: whitelist + forbidNonWhitelisted + transform.
async function check(body: Record<string, unknown>) {
  const dto = plainToInstance(CreateHazardReportDto, body);
  const errors = await validate(dto, {
    whitelist: true,
    forbidNonWhitelisted: true,
  });
  return { dto, errors };
}

const meta = (over: Record<string, unknown> = {}) => ({
  capturedAt: '2026-12-13T08:00:00.000Z',
  headingDeg: 90,
  lat: 11.94,
  lng: 108.44,
  accuracyM: 8,
  ...over,
});

// multipart/form-data: mọi field tới là chuỗi, photosMeta là chuỗi JSON.
const base = (photosMeta: unknown) => ({
  type: 'landslide',
  lat: '11.94',
  lng: '108.44',
  photosMeta,
});

const four = [0, 90, 180, 270].map((h) => meta({ headingDeg: h }));

describe('CreateHazardReportDto — photosMeta', () => {
  it('chuỗi JSON của 4 ảnh hợp lệ → không lỗi, mỗi phần tử là PhotoMetaDto', async () => {
    const { dto, errors } = await check(base(JSON.stringify(four)));
    expect(errors).toEqual([]);
    expect(dto.photosMeta).toHaveLength(4);
    expect(dto.photosMeta[0]).toBeInstanceOf(PhotoMetaDto);
  });

  it('cho phép thiếu từng trường đo (máy không có la bàn/GPS) hoặc để null', async () => {
    const thieu = [
      {},
      {
        capturedAt: null,
        headingDeg: null,
        lat: null,
        lng: null,
        accuracyM: null,
      },
      meta({ headingDeg: undefined }),
      meta(),
    ];
    const { errors } = await check(base(JSON.stringify(thieu)));
    expect(errors).toEqual([]);
  });

  it('thiếu photosMeta → lỗi', async () => {
    const { errors } = await check({
      type: 'landslide',
      lat: '11.94',
      lng: '108.44',
    });
    expect(errors.map((e) => e.property)).toContain('photosMeta');
  });

  it('không phải JSON hợp lệ → lỗi 400 (không ném 500)', async () => {
    const { errors } = await check(base('{không phải json'));
    expect(errors.map((e) => e.property)).toContain('photosMeta');
  });

  it('không phải mảng → lỗi', async () => {
    const { errors } = await check(base(JSON.stringify({ headingDeg: 1 })));
    expect(errors.map((e) => e.property)).toContain('photosMeta');
  });

  it('ít hơn 4 ảnh → lỗi', async () => {
    const { errors } = await check(base(JSON.stringify(four.slice(0, 3))));
    expect(errors.map((e) => e.property)).toContain('photosMeta');
  });

  it('nhiều hơn 8 ảnh → lỗi', async () => {
    const { errors } = await check(
      base(JSON.stringify(Array.from({ length: 9 }, () => meta()))),
    );
    expect(errors.map((e) => e.property)).toContain('photosMeta');
  });

  it.each([
    ['hướng ≥ 360°', { headingDeg: 360 }],
    ['hướng âm', { headingDeg: -1 }],
    ['vĩ độ ngoài khoảng', { lat: 200 }],
    ['kinh độ ngoài khoảng', { lng: -181 }],
    ['sai số âm', { accuracyM: -5 }],
    ['giờ chụp không phải ISO 8601', { capturedAt: 'hôm qua' }],
    ['hướng là chuỗi', { headingDeg: 'bắc' }],
  ])('một ảnh có %s → lỗi', async (_ten, over) => {
    const set = [meta(over), meta(), meta(), meta()];
    const { errors } = await check(base(JSON.stringify(set)));
    expect(errors.map((e) => e.property)).toContain('photosMeta');
  });

  it('trường lạ trong từng ảnh bị từ chối (forbidNonWhitelisted)', async () => {
    const set = [meta({ isAdmin: true }), meta(), meta(), meta()];
    const { errors } = await check(base(JSON.stringify(set)));
    expect(errors.map((e) => e.property)).toContain('photosMeta');
  });
});
