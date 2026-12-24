// HTTP thật (supertest) cho TC-09 "tìm đội gần nhất": query string đổi sang số, truyền đúng
// (lng, lat) vào PostGIS, query sai → 400, chỉ commander gọi được. GisService là bản THẬT,
// DataSource giả lập. Khoảng cách tính bởi PostGIS thật: test/db-real.e2e-spec.ts (E2E_DB=1).
import { Test } from '@nestjs/testing';
import {
  INestApplication,
  ExecutionContext,
  ValidationPipe,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import request from 'supertest';
import { App } from 'supertest/types';
import type { Request } from 'express';
import { GisController } from '../src/gis/gis.controller';
import { GisService } from '../src/gis/gis.service';
import { JwtAuthGuard } from '../src/auth/guards/jwt-auth.guard';

describe('HTTP tìm đội gần nhất — TC-09', () => {
  let app: INestApplication<App>;
  let role: 'victim' | 'commander' = 'commander';
  const dataSource = {
    query: jest.fn<Promise<unknown>, [string, unknown[]]>(),
  };

  beforeAll(async () => {
    const mod = await Test.createTestingModule({
      controllers: [GisController],
      providers: [GisService, { provide: DataSource, useValue: dataSource }],
    })
      // RolesGuard là bản THẬT.
      .overrideGuard(JwtAuthGuard)
      .useValue({
        canActivate: (c: ExecutionContext) => {
          c.switchToHttp().getRequest<Request & { user: unknown }>().user = {
            id: 'u1',
            role,
          };
          return true;
        },
      })
      .compile();
    app = mod.createNestApplication();
    app.setGlobalPrefix('api');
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
  beforeEach(() => {
    role = 'commander';
    dataSource.query.mockReset();
  });

  it('lat/lng Đà Lạt, radius=10000 → 200, trả đội kèm khoảng cách; SQL nhận (lng, lat, radius, limit)', async () => {
    // pg trả ROUND(numeric) dạng CHUỖI; SQL không còn tự tính ETA — service ép về số và tính theo phương tiện.
    const doi = {
      id: 't1',
      name: 'Đội cứu hộ Xuân Hương 1',
      status: 'available',
      vehicle: 'car',
      lat: 11.9555,
      lng: 108.4419,
      distance_meters: '1001',
    };
    dataSource.query.mockResolvedValueOnce([doi]);

    const r = await request(app.getHttpServer())
      .get('/api/gis/nearest-teams')
      .query({ lat: 11.9465, lng: 108.4419, radiusMeters: 10000, limit: 3 })
      .expect(200);

    expect((r.body as { data: unknown }).data).toEqual([
      { ...doi, distance_meters: 1001, eta_minutes: 2 }, // 1,001 km / 40 km/h = 1,5 phút
    ]);
    const [sql, params] = dataSource.query.mock.calls[0];
    expect(sql).toContain('ST_MakePoint($1, $2)');
    expect(sql).toContain("rt.status = 'available'");
    // Query string là chuỗi — phải được đổi thành số trước khi tới PostGIS; lng TRƯỚC lat.
    expect(params).toEqual([108.4419, 11.9465, 10000, 3]);
  });

  it('ETA đổi theo phương tiện của đội: cùng 1,6 km — ô tô 2 phút, đi bộ 19 phút (không còn cố định 40 km/h)', async () => {
    const co = (id: string, vehicle: string) => ({
      id,
      name: id,
      status: 'available',
      vehicle,
      lat: 11.9555,
      lng: 108.4419,
      distance_meters: '1600',
    });
    dataSource.query.mockResolvedValueOnce([co('xe', 'car'), co('bo', 'foot')]);

    const r = await request(app.getHttpServer())
      .get('/api/gis/nearest-teams')
      .query({ lat: 11.9465, lng: 108.4419 })
      .expect(200);

    const data = (r.body as { data: { id: string; eta_minutes: number }[] })
      .data;
    expect(data.map((t) => [t.id, t.eta_minutes])).toEqual([
      ['xe', 2],
      ['bo', 19],
    ]);
  });

  it('không truyền radius/limit → mặc định 10 km, 5 đội', async () => {
    dataSource.query.mockResolvedValueOnce([]);
    await request(app.getHttpServer())
      .get('/api/gis/nearest-teams')
      .query({ lat: 11.9465, lng: 108.4419 })
      .expect(200);
    expect(dataSource.query.mock.calls[0][1]).toEqual([
      108.4419, 11.9465, 10000, 5,
    ]);
  });

  it('query sai → 400, không chạm DB', async () => {
    const sai = [
      { lng: 108.44 },
      { lat: 95, lng: 108.44 },
      { lat: 11.94, lng: 200 },
      { lat: 'abc', lng: 108.44 },
      { lat: 11.94, lng: 108.44, radiusMeters: 0 },
      { lat: 11.94, lng: 108.44, limit: 51 },
      { lat: 11.94, lng: 108.44, la: 1 },
    ];
    for (const q of sai) {
      await request(app.getHttpServer())
        .get('/api/gis/nearest-teams')
        .query(q)
        .expect(400);
    }
    expect(dataSource.query).not.toHaveBeenCalled();
  });

  it('victim gọi → 403', async () => {
    role = 'victim';
    await request(app.getHttpServer())
      .get('/api/gis/nearest-teams')
      .query({ lat: 11.9465, lng: 108.4419 })
      .expect(403);
    expect(dataSource.query).not.toHaveBeenCalled();
  });
});
