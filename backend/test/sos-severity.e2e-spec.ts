// HTTP thật (supertest) cho mức độ khẩn cấp SOS (CLAUDE.md Mục 15.37): kiểm phần unit test không chạm tới —
// RolesGuard THẬT (chỉ victim trả lời câu hỏi, chỉ commander chỉnh cấp), id phải là UUID, và ValidationPipe
// chặn body sai hình dạng trước khi tới service. Service được giả lập (không cần DB).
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

describe('HTTP mức độ khẩn cấp SOS', () => {
  let app: INestApplication<App>;
  const sosService = {
    submitTriage: jest.fn<Promise<unknown>, unknown[]>(),
    setSeverity: jest.fn<Promise<unknown>, unknown[]>(),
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
          req.user = {
            id: 'u1',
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
    sosService.submitTriage.mockReset();
    sosService.setSeverity.mockReset();
  });

  const KET_QUA = {
    sosId: SOS_ID,
    severity: 4,
    severitySource: 'triage',
    peopleCount: 3,
  };

  describe('PATCH /api/sos/:id/triage', () => {
    it('victim gửi câu trả lời → gọi service với đúng body', async () => {
      sosService.submitTriage.mockResolvedValueOnce(KET_QUA);
      const r = await request(app.getHttpServer())
        .patch(`/api/sos/${SOS_ID}/triage`)
        .send({ items: ['duoi_nuoc'], peopleCount: 3 });
      expect(r.status).toBe(200);
      expect(r.body).toMatchObject({ success: true, data: KET_QUA });
      expect(sosService.submitTriage).toHaveBeenCalledWith(
        SOS_ID,
        { items: ['duoi_nuoc'], peopleCount: 3 },
        expect.objectContaining({ id: 'u1' }),
      );
    });

    it('commander không trả lời thay nạn nhân → 403', async () => {
      const r = await request(app.getHttpServer())
        .patch(`/api/sos/${SOS_ID}/triage`)
        .set('x-test-role', 'commander')
        .send({ items: [] });
      expect(r.status).toBe(403);
      expect(sosService.submitTriage).not.toHaveBeenCalled();
    });

    it.each([
      ['thiếu items', {}],
      ['items không phải mảng', { items: 'duoi_nuoc' }],
      ['nơi cháy sai', { items: [], fireLocation: 'kitchen' }],
      ['số người âm', { items: [], peopleCount: -1 }],
      ['trường lạ (severity tự khai)', { items: [], severity: 4 }],
    ])('400 khi %s, không gọi service', async (_ten, body) => {
      const r = await request(app.getHttpServer())
        .patch(`/api/sos/${SOS_ID}/triage`)
        .send(body);
      expect(r.status).toBe(400);
      expect(sosService.submitTriage).not.toHaveBeenCalled();
    });

    it('id không phải UUID → 400', async () => {
      const r = await request(app.getHttpServer())
        .patch('/api/sos/abc/triage')
        .send({ items: [] });
      expect(r.status).toBe(400);
    });
  });

  describe('PATCH /api/sos/:id/severity', () => {
    it('commander chỉnh cấp kèm lý do', async () => {
      sosService.setSeverity.mockResolvedValueOnce({
        ...KET_QUA,
        severity: 2,
        severitySource: 'commander',
      });
      const r = await request(app.getHttpServer())
        .patch(`/api/sos/${SOS_ID}/severity`)
        .set('x-test-role', 'commander')
        .send({ severity: 2, note: 'Đã gọi xác minh' });
      expect(r.status).toBe(200);
      expect(sosService.setSeverity).toHaveBeenCalledWith(
        SOS_ID,
        2,
        'Đã gọi xác minh',
        expect.objectContaining({ id: 'u1' }),
      );
    });

    it('nạn nhân không tự chỉnh cấp → 403', async () => {
      const r = await request(app.getHttpServer())
        .patch(`/api/sos/${SOS_ID}/severity`)
        .send({ severity: 4 });
      expect(r.status).toBe(403);
      expect(sosService.setSeverity).not.toHaveBeenCalled();
    });

    it.each([[0], [5], ['4'], [2.5]])(
      'cấp %p không hợp lệ → 400',
      async (severity) => {
        const r = await request(app.getHttpServer())
          .patch(`/api/sos/${SOS_ID}/severity`)
          .set('x-test-role', 'commander')
          .send({ severity });
        expect(r.status).toBe(400);
        expect(sosService.setSeverity).not.toHaveBeenCalled();
      },
    );
  });
});
