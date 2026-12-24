// HTTP thật (supertest) cho GET /api/routing/route với tham số phương tiện `profile` — phần unit test không chạm
// tới: ValidationPipe THẬT chặn profile lạ (profile đi vào đường dẫn URL gọi ORS nên phải là danh sách trắng),
// không gửi profile vẫn chạy như cũ (client cũ), và RolesGuard THẬT chỉ cho role rescuer. Service được giả lập
// (không cần DB/ORS).
import { Test } from '@nestjs/testing';
import {
  INestApplication,
  ExecutionContext,
  ValidationPipe,
} from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import type { Request } from 'express';
import { RoutingController } from '../src/routing/routing.controller';
import { RoutingService } from '../src/routing/routing.service';
import { JwtAuthGuard } from '../src/auth/guards/jwt-auth.guard';

const DIEM = '?fromLat=11.94&fromLng=108.44&toLat=11.95&toLng=108.45';

describe('HTTP GET /api/routing/route — phương tiện', () => {
  let app: INestApplication<App>;
  const routingService = { findRoute: jest.fn() };

  beforeAll(async () => {
    const mod = await Test.createTestingModule({
      controllers: [RoutingController],
      providers: [{ provide: RoutingService, useValue: routingService }],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({
        canActivate: (c: ExecutionContext) => {
          const req = c
            .switchToHttp()
            .getRequest<Request & { user: unknown }>();
          req.user = {
            id: 'r1',
            role: String(req.headers['x-test-role'] ?? 'rescuer'),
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
    routingService.findRoute.mockReset();
    routingService.findRoute.mockResolvedValue({
      distance_meters: 1000,
      duration_seconds: 100,
      geometry: [],
      instructions: [],
      profile: 'car',
    });
  });

  it.each(['car', 'motorcycle', 'foot', 'boat'])(
    'profile=%s → chuyển đúng cho service',
    async (profile) => {
      await request(app.getHttpServer())
        .get(`/api/routing/route${DIEM}&profile=${profile}`)
        .expect(200);

      expect(routingService.findRoute).toHaveBeenCalledWith(
        11.94,
        108.44,
        11.95,
        108.45,
        { profile },
      );
    },
  );

  it('không gửi profile → vẫn 200, service nhận profile undefined (mặc định ô tô ở service)', async () => {
    await request(app.getHttpServer())
      .get(`/api/routing/route${DIEM}`)
      .expect(200);

    expect(routingService.findRoute).toHaveBeenCalledWith(
      11.94,
      108.44,
      11.95,
      108.45,
      { profile: undefined },
    );
  });

  it.each(['bicycle', 'driving-hgv', '..%2F..%2Fv2%2Fisochrones', ''])(
    'profile="%s" → 400, không gọi service',
    async (profile) => {
      await request(app.getHttpServer())
        .get(`/api/routing/route${DIEM}&profile=${profile}`)
        .expect(400);

      expect(routingService.findRoute).not.toHaveBeenCalled();
    },
  );

  it('chỉ role rescuer gọi được (RolesGuard thật): victim → 403', async () => {
    await request(app.getHttpServer())
      .get(`/api/routing/route${DIEM}&profile=foot`)
      .set('x-test-role', 'victim')
      .expect(403);

    expect(routingService.findRoute).not.toHaveBeenCalled();
  });
});
