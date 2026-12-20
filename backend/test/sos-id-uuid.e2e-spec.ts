// HTTP thật (supertest): mọi route /api/sos/:id phải chặn id không phải UUID bằng 400 trước khi
// tới service — trước đây 4 route để Postgres ném lỗi cú pháp uuid thành 500.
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

const TEAM_ID = '0b7c5a3e-2f4d-4e8a-9c1b-3d5e7f9a1b2c';

describe('HTTP /api/sos/:id — id phải là UUID', () => {
  let app: INestApplication<App>;
  const sosService = {
    findById: jest.fn(),
    cancel: jest.fn(),
    assign: jest.fn(),
    updateStatus: jest.fn(),
  };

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
          req.user = { id: 'u1', role: String(req.headers['x-test-role']) };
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

  it.each([
    ['get', '/api/sos/abc', 'commander', undefined],
    ['patch', '/api/sos/abc/cancel', 'victim', undefined],
    ['patch', '/api/sos/abc/assign', 'commander', { teamId: TEAM_ID }],
    ['patch', '/api/sos/abc/status', 'rescuer', { status: 'in_progress' }],
  ] as const)('%s %s → 400, không gọi service', async (m, url, role, body) => {
    const r = await request(app.getHttpServer())
      [m](url)
      .set('x-test-role', role)
      .send(body ?? {});
    expect(r.status).toBe(400);
    for (const fn of Object.values(sosService))
      expect(fn).not.toHaveBeenCalled();
  });
});
