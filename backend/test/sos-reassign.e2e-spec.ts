// HTTP thật (supertest) cho đổi đội SOS (CLAUDE.md Mục 15.40): RolesGuard THẬT (chỉ commander),
// id phải là UUID, body bị ValidationPipe chặn khi sai. Service giả lập (không cần DB).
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
const TEAM_ID = '0b7c5a3e-2f4d-4e8a-9c1b-3d5e7f9a1b2c';

describe('HTTP PATCH /api/sos/:id/reassign', () => {
  let app: INestApplication<App>;
  const sosService = { reassign: jest.fn<Promise<unknown>, unknown[]>() };

  beforeAll(async () => {
    const mod = await Test.createTestingModule({
      controllers: [SosController],
      providers: [
        { provide: SosService, useValue: sosService },
        { provide: SosImagesService, useValue: {} },
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({
        canActivate: (c: ExecutionContext) => {
          const req = c
            .switchToHttp()
            .getRequest<Request & { user: unknown }>();
          req.user = {
            id: 'u1',
            role: String(req.headers['x-test-role'] ?? 'commander'),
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
  beforeEach(() => sosService.reassign.mockReset());

  const goi = (body: object, role = 'commander', id = SOS_ID) =>
    request(app.getHttpServer())
      .patch(`/api/sos/${id}/reassign`)
      .set('x-test-role', role)
      .send(body);

  it('commander đổi đội kèm lý do → gọi service đúng tham số', async () => {
    const kq = {
      sosId: SOS_ID,
      teamId: TEAM_ID,
      previousTeamId: 'x',
      status: 'assigned',
    };
    sosService.reassign.mockResolvedValueOnce(kq);
    const r = await goi({ teamId: TEAM_ID, reason: 'Đường sạt lở' });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ success: true, data: kq });
    expect(sosService.reassign).toHaveBeenCalledWith(
      SOS_ID,
      TEAM_ID,
      'Đường sạt lở',
      expect.objectContaining({ id: 'u1' }),
    );
  });

  it('không ghi lý do → service nhận null', async () => {
    sosService.reassign.mockResolvedValueOnce({});
    await goi({ teamId: TEAM_ID });
    expect(sosService.reassign.mock.calls[0][2]).toBeNull();
  });

  it.each(['rescuer', 'victim'])('%s → 403', async (role) => {
    const r = await goi({ teamId: TEAM_ID }, role);
    expect(r.status).toBe(403);
    expect(sosService.reassign).not.toHaveBeenCalled();
  });

  it('teamId không phải UUID / lý do > 300 ký tự / id SOS rác → 400', async () => {
    expect((await goi({ teamId: 'abc' })).status).toBe(400);
    expect(
      (await goi({ teamId: TEAM_ID, reason: 'x'.repeat(301) })).status,
    ).toBe(400);
    expect((await goi({ teamId: TEAM_ID }, 'commander', 'rac')).status).toBe(
      400,
    );
    expect(sosService.reassign).not.toHaveBeenCalled();
  });
});
