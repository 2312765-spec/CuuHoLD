// HTTP thật (supertest) cho đường đội cứu hộ đang tới của NẠN NHÂN (GET /api/sos/:id/team-route) — kiểm phần
// unit test không chạm tới: route không bị ':id' nuốt mất, id phải là UUID, CHỈ role victim gọi được (RolesGuard
// THẬT, không giả lập), và "chưa có tuyến" trả 200 + data:null chứ không phải lỗi (để frontend không toast lỗi
// cho trạng thái bình thường). Service được giả lập (không cần DB/ORS).
import { Test } from '@nestjs/testing';
import {
  INestApplication,
  ExecutionContext,
  ValidationPipe,
} from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import type { Request } from 'express';
import { SosController } from '../src/sos/sos.controller';
import { SosService } from '../src/sos/sos.service';
import { SosImagesService } from '../src/sos/sos-images.service';
import { JwtAuthGuard } from '../src/auth/guards/jwt-auth.guard';

const SOS_ID = '6f1c1d0e-5c1e-4a53-9d6e-0f6a7e4b9a11';

describe('HTTP đường đội đang tới cho nạn nhân', () => {
  let app: INestApplication<App>;
  const sosService = {
    findTeamRoute: jest.fn<Promise<unknown>, [string, unknown]>(),
    findById: jest.fn<Promise<unknown>, [string, unknown]>(),
  };

  beforeAll(async () => {
    const mod = await Test.createTestingModule({
      controllers: [SosController],
      providers: [
        { provide: SosService, useValue: sosService },
        { provide: SosImagesService, useValue: {} },
      ],
    })
      // JwtAuthGuard giả: vai trò lấy từ header x-test-role. RolesGuard giữ NGUYÊN bản thật để chứng minh
      // @Roles('victim') chặn đúng rescuer/commander.
      .overrideGuard(JwtAuthGuard)
      .useValue({
        canActivate: (c: ExecutionContext) => {
          const req = c
            .switchToHttp()
            .getRequest<Request & { user: unknown }>();
          req.user = {
            id: 'v1',
            role: String(req.headers['x-test-role'] ?? 'victim'),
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
    sosService.findTeamRoute.mockReset();
    sosService.findById.mockReset();
  });

  const ROUTE = {
    distance_meters: 3100,
    duration_seconds: 228,
    geometry: [
      [11.9559, 108.4466],
      [11.9669, 108.4531],
    ],
    instructions: [],
  };

  it('victim gọi đúng findTeamRoute (không rơi vào GET /:id) và nhận tuyến', async () => {
    sosService.findTeamRoute.mockResolvedValueOnce(ROUTE);

    const r = await request(app.getHttpServer()).get(
      `/api/sos/${SOS_ID}/team-route`,
    );

    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ success: true, data: ROUTE });
    expect(sosService.findById).not.toHaveBeenCalled();
    expect(sosService.findTeamRoute).toHaveBeenCalledWith(SOS_ID, {
      id: 'v1',
      role: 'victim',
    });
  });

  it('chưa có tuyến (service trả null) → 200 + data:null, KHÔNG phải lỗi', async () => {
    sosService.findTeamRoute.mockResolvedValueOnce(null);

    const r = await request(app.getHttpServer()).get(
      `/api/sos/${SOS_ID}/team-route`,
    );

    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ success: true, data: null });
  });

  it('rescuer và commander bị chặn 403 — vị trí đội chỉ dành cho nạn nhân của SOS', async () => {
    for (const role of ['rescuer', 'commander']) {
      const r = await request(app.getHttpServer())
        .get(`/api/sos/${SOS_ID}/team-route`)
        .set('x-test-role', role);
      expect(r.status).toBe(403);
    }
    expect(sosService.findTeamRoute).not.toHaveBeenCalled();
  });

  it('id không phải UUID → 400, service không bị gọi', async () => {
    const r = await request(app.getHttpServer()).get(
      '/api/sos/khong-phai-uuid/team-route',
    );

    expect(r.status).toBe(400);
    expect(sosService.findTeamRoute).not.toHaveBeenCalled();
  });
});
