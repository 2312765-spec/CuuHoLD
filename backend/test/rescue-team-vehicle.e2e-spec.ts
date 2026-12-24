// HTTP thật (supertest) cho PATCH /api/rescue-teams/:id/vehicle — phần unit test không chạm tới: ValidationPipe THẬT
// chặn giá trị ngoài danh sách trắng (vehicle về sau đi vào đường dẫn URL gọi dịch vụ tìm đường), ParseUUIDPipe chặn
// id rác, RolesGuard THẬT chỉ cho role rescuer, và quyền "chỉ trưởng đội" do service kiểm (ForbiddenException → 403).
// Service được giả lập (không cần DB).
import { Test } from '@nestjs/testing';
import {
  INestApplication,
  ExecutionContext,
  ForbiddenException,
  ValidationPipe,
} from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import type { Request } from 'express';
import { RescueTeamsController } from '../src/rescue-teams/rescue-teams.controller';
import { RescueTeamsService } from '../src/rescue-teams/rescue-teams.service';
import { JwtAuthGuard } from '../src/auth/guards/jwt-auth.guard';

const TEAM_ID = '3f2b8c1e-5d4a-4e6f-9a1b-2c3d4e5f6a7b';

describe('HTTP PATCH /api/rescue-teams/:id/vehicle', () => {
  let app: INestApplication<App>;
  const service = { updateVehicle: jest.fn() };

  beforeAll(async () => {
    const mod = await Test.createTestingModule({
      controllers: [RescueTeamsController],
      providers: [{ provide: RescueTeamsService, useValue: service }],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({
        canActivate: (c: ExecutionContext) => {
          const req = c
            .switchToHttp()
            .getRequest<Request & { user: unknown }>();
          req.user = {
            id: 'leader-1',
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
    service.updateVehicle.mockReset();
    service.updateVehicle.mockImplementation(
      (teamId: string, vehicle: string) =>
        Promise.resolve({
          teamId,
          vehicle,
          updatedAt: '2026-12-20T10:00:00.000Z',
        }),
    );
  });

  it.each(['car', 'motorcycle', 'foot', 'boat'])(
    'vehicle=%s → 200, service nhận đúng id đội + vehicle + id người đang đăng nhập',
    async (vehicle) => {
      const res = await request(app.getHttpServer())
        .patch(`/api/rescue-teams/${TEAM_ID}/vehicle`)
        .send({ vehicle })
        .expect(200);

      expect(res.body).toMatchObject({
        success: true,
        data: { teamId: TEAM_ID, vehicle },
      });
      expect(service.updateVehicle).toHaveBeenCalledWith(
        TEAM_ID,
        vehicle,
        'leader-1',
      );
    },
  );

  it.each([
    ['chuỗi lạ', { vehicle: 'bicycle' }],
    ['ghép đường dẫn', { vehicle: '../v2/isochrones' }],
    ['SQL', { vehicle: "car'; DROP TABLE rescue_teams;--" }],
    ['rỗng', { vehicle: '' }],
    ['thiếu', {}],
    ['kiểu số', { vehicle: 1 }],
    ['field thừa', { vehicle: 'car', status: 'busy' }],
  ])('%s → 400, không gọi service', async (_ten, body) => {
    await request(app.getHttpServer())
      .patch(`/api/rescue-teams/${TEAM_ID}/vehicle`)
      .send(body)
      .expect(400);

    expect(service.updateVehicle).not.toHaveBeenCalled();
  });

  it('id đội không phải UUID → 400', async () => {
    await request(app.getHttpServer())
      .patch('/api/rescue-teams/khong-phai-uuid/vehicle')
      .send({ vehicle: 'car' })
      .expect(400);

    expect(service.updateVehicle).not.toHaveBeenCalled();
  });

  it.each(['victim', 'commander'])(
    'role %s → 403 (chỉ rescuer là trưởng đội mới đặt phương tiện)',
    async (role) => {
      await request(app.getHttpServer())
        .patch(`/api/rescue-teams/${TEAM_ID}/vehicle`)
        .set('x-test-role', role)
        .send({ vehicle: 'car' })
        .expect(403);

      expect(service.updateVehicle).not.toHaveBeenCalled();
    },
  );

  it('rescuer nhưng KHÔNG phải trưởng đội đó → 403 từ service', async () => {
    service.updateVehicle.mockRejectedValueOnce(
      new ForbiddenException('Không có quyền cập nhật đội cứu hộ này'),
    );

    await request(app.getHttpServer())
      .patch(`/api/rescue-teams/${TEAM_ID}/vehicle`)
      .send({ vehicle: 'foot' })
      .expect(403);
  });
});
