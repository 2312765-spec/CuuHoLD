// HTTP thật (supertest) cho báo cáo cộng đồng nhiều ảnh — kiểm phần unit test không chạm tới:
// multer đọc đúng field "images" (nhiều file), chuỗi JSON `photosMeta` đi qua ValidationPipe thật
// (whitelist + forbidNonWhitelisted như main.ts) mà không bị xoá/từ chối oan, trường "image" cũ
// bị từ chối, giới hạn 2 MB/ảnh và 8 ảnh, và đường dẫn xem ảnh theo vị trí. Service + guard được
// giả lập (không cần DB).
import { Test } from '@nestjs/testing';
import {
  ExecutionContext,
  INestApplication,
  ValidationPipe,
} from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import type { Request } from 'express';
import { HazardReportsController } from '../src/hazard-reports/hazard-reports.controller';
import { HazardReportsService } from '../src/hazard-reports/hazard-reports.service';
import { JwtAuthGuard } from '../src/auth/guards/jwt-auth.guard';
import { RolesGuard } from '../src/auth/guards/roles.guard';

const ID = '11111111-1111-4111-8111-111111111111';
const jpegN = (n: number): Buffer =>
  Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, n]);

const meta = (heading: number): Record<string, unknown> => ({
  capturedAt: '2026-12-13T08:00:00.000Z',
  headingDeg: heading,
  lat: 11.94,
  lng: 108.44,
  accuracyM: 8,
});
const metas = (n = 4): string =>
  JSON.stringify(Array.from({ length: n }, (_v, i) => meta((i * 90) % 360)));

describe('HTTP báo cáo cộng đồng nhiều ảnh', () => {
  let app: INestApplication<App>;
  const service = {
    create: jest.fn(),
    getPhoto: jest.fn(),
    getImage: jest.fn(),
  };

  beforeAll(async () => {
    const mod = await Test.createTestingModule({
      controllers: [HazardReportsController],
      providers: [{ provide: HazardReportsService, useValue: service }],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({
        canActivate: (c: ExecutionContext) => {
          c.switchToHttp().getRequest<Request & { user: unknown }>().user = {
            id: 'u1',
            role: 'victim',
          };
          return true;
        },
      })
      .overrideGuard(RolesGuard)
      .useValue({ canActivate: () => true })
      .compile();
    app = mod.createNestApplication();
    app.setGlobalPrefix('api');
    // Y hệt main.ts — nếu photosMeta không được biến thành PhotoMetaDto thì whitelist sẽ xoá/từ chối.
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
  });
  afterAll(() => app.close());
  beforeEach(() => jest.clearAllMocks());

  const post = (n = 4, metaJson: string = metas(n)): request.Test => {
    const req = request(app.getHttpServer())
      .post('/api/hazard-reports')
      .field('type', 'landslide')
      .field('lat', '11.94')
      .field('lng', '108.44')
      .field('photosMeta', metaJson)
      .set('User-Agent', 'Mozilla/5.0 (Linux; Android 14) Mobile Safari');
    for (let i = 0; i < n; i++) req.attach('images', jpegN(i), `a${i}.jpg`);
    return req;
  };

  it('4 ảnh + photosMeta → service nhận đủ buffer, đúng thứ tự, meta là số/chuỗi thật, và User-Agent', async () => {
    service.create.mockResolvedValueOnce({ id: 'r1' });
    const r = await post();
    expect(r.status).toBe(201);

    const [input, user] = service.create.mock.calls[0] as [
      {
        photos: { buffer: Buffer; size: number }[];
        photosMeta: Record<string, unknown>[];
        userAgent: string;
        lat: number;
      },
      { id: string },
    ];
    expect(user.id).toBe('u1');
    expect(input.lat).toBe(11.94);
    expect(input.photos).toHaveLength(4);
    input.photos.forEach((p, i) => {
      expect(Buffer.compare(p.buffer, jpegN(i))).toBe(0);
      expect(p.size).toBe(jpegN(i).length);
    });
    expect(input.photosMeta.map((m) => m.headingDeg)).toEqual([
      0, 90, 180, 270,
    ]);
    expect(input.photosMeta[0]).toMatchObject({
      capturedAt: '2026-12-13T08:00:00.000Z',
      lat: 11.94,
      lng: 108.44,
      accuracyM: 8,
    });
    expect(input.userAgent).toContain('Android');
  });

  it('photosMeta cho phép null (máy không có la bàn/GPS) — không bị 400 oan', async () => {
    service.create.mockResolvedValueOnce({ id: 'r1' });
    const nulls = JSON.stringify(
      Array.from({ length: 4 }, () => ({
        capturedAt: null,
        headingDeg: null,
        lat: null,
        lng: null,
        accuracyM: null,
      })),
    );
    const r = await post(4, nulls);
    expect(r.status).toBe(201);
  });

  it('thiếu photosMeta → 400, service không bị gọi', async () => {
    const req = request(app.getHttpServer())
      .post('/api/hazard-reports')
      .field('type', 'landslide')
      .field('lat', '11.94')
      .field('lng', '108.44');
    for (let i = 0; i < 4; i++) req.attach('images', jpegN(i), `a${i}.jpg`);
    const r = await req;
    expect(r.status).toBe(400);
    expect(service.create).not.toHaveBeenCalled();
  });

  it('photosMeta không phải JSON / không phải mảng / ít hơn 4 phần tử → 400', async () => {
    for (const bad of ['không-phải-json', '{"a":1}', metas(3)]) {
      const r = await post(4, bad);
      expect(r.status).toBe(400);
    }
    expect(service.create).not.toHaveBeenCalled();
  });

  it('photosMeta có trường lạ hoặc hướng la bàn ngoài 0–359 → 400', async () => {
    const r1 = await post(
      4,
      JSON.stringify(Array.from({ length: 4 }, () => ({ ...meta(0), x: 1 }))),
    );
    expect(r1.status).toBe(400);
    const r2 = await post(
      4,
      JSON.stringify(Array.from({ length: 4 }, () => meta(400))),
    );
    expect(r2.status).toBe(400);
    expect(service.create).not.toHaveBeenCalled();
  });

  it('trường "image" cũ (một ảnh) bị từ chối ở tầng HTTP, service không bị gọi', async () => {
    const r = await request(app.getHttpServer())
      .post('/api/hazard-reports')
      .field('type', 'landslide')
      .field('lat', '11.94')
      .field('lng', '108.44')
      .field('photosMeta', metas())
      .attach('image', jpegN(0), 'a.jpg');
    expect(r.status).toBe(400);
    expect(service.create).not.toHaveBeenCalled();
  });

  it('quá 8 ảnh → 400, service không bị gọi', async () => {
    const r = await post(9, metas(9));
    expect(r.status).toBe(400);
    expect(service.create).not.toHaveBeenCalled();
  });

  it('một ảnh > 2MB → 413, service không bị gọi', async () => {
    const req = request(app.getHttpServer())
      .post('/api/hazard-reports')
      .field('type', 'landslide')
      .field('lat', '11.94')
      .field('lng', '108.44')
      .field('photosMeta', metas());
    for (let i = 0; i < 3; i++) req.attach('images', jpegN(i), `a${i}.jpg`);
    req.attach('images', Buffer.alloc(2 * 1024 * 1024 + 10, 1), 'big.jpg');
    const r = await req;
    expect(r.status).toBe(413);
    expect(service.create).not.toHaveBeenCalled();
  });

  describe('xem ảnh', () => {
    const binary = (
      res: request.Response,
      cb: (e: Error | null, b: Buffer) => void,
    ) => {
      const c: Buffer[] = [];
      res.on('data', (d: Buffer) => c.push(d));
      res.on('end', () => cb(null, Buffer.concat(c)));
    };

    it('GET /:id/photos/:position trả đúng bytes + content-type + cache private + nosniff', async () => {
      service.getPhoto.mockResolvedValueOnce({
        data: jpegN(7),
        mime: 'image/jpeg',
      });
      const r = await request(app.getHttpServer())
        .get(`/api/hazard-reports/${ID}/photos/3`)
        .buffer(true)
        .parse(binary);
      expect(r.status).toBe(200);
      expect(r.headers['content-type']).toBe('image/jpeg');
      expect(r.headers['cache-control']).toBe('private, max-age=3600');
      expect(r.headers['x-content-type-options']).toBe('nosniff');
      expect(Buffer.compare(r.body as Buffer, jpegN(7))).toBe(0);
      expect(service.getPhoto).toHaveBeenCalledWith(
        ID,
        3,
        expect.objectContaining({ id: 'u1' }),
      );
    });

    it('vị trí ảnh ngoài 1–8 hoặc không phải số → 400, id không phải UUID → 400', async () => {
      for (const path of [
        `/api/hazard-reports/${ID}/photos/0`,
        `/api/hazard-reports/${ID}/photos/9`,
        `/api/hazard-reports/${ID}/photos/abc`,
        `/api/hazard-reports/abc/photos/1`,
      ]) {
        const r = await request(app.getHttpServer()).get(path);
        expect(r.status).toBe(400);
      }
      expect(service.getPhoto).not.toHaveBeenCalled();
    });

    it('đường dẫn cũ GET /:id/image vẫn dùng được (ảnh đầu tiên)', async () => {
      service.getImage.mockResolvedValueOnce({
        data: jpegN(1),
        mime: 'image/png',
      });
      const r = await request(app.getHttpServer())
        .get(`/api/hazard-reports/${ID}/image`)
        .buffer(true)
        .parse(binary);
      expect(r.status).toBe(200);
      expect(r.headers['content-type']).toBe('image/png');
    });
  });
});
