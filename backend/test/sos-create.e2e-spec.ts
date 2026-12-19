// HTTP thật (supertest) cho các test case SRS Chương 7:
//   TC-05 gửi SOS → 201 + phát socket 'sos:new'
//   TC-06 rate limit 5 SOS/giờ/user → lần thứ 6 bị 429
//   TC-10 phân quyền (victim gọi GET /api/sos → 403)
//   TC-13 SQL injection — payload nằm trong THAM SỐ, không bao giờ nằm trong câu SQL
// SosService là bản THẬT (đúng câu SQL production); chỉ DataSource, gateway, SMS, push, GIS,
// routing được giả lập — không cần DB. Phần chứng minh trên Postgres thật nằm ở
// test/db-real.e2e-spec.ts (chỉ chạy khi E2E_DB=1).
import { Test } from '@nestjs/testing';
import {
  INestApplication,
  ExecutionContext,
  ValidationPipe,
} from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { ThrottlerModule, minutes } from '@nestjs/throttler';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { decode, sign } from 'jsonwebtoken';
import request from 'supertest';
import { App } from 'supertest/types';
import type { Request } from 'express';
import { SosController } from '../src/sos/sos.controller';
import { SosService } from '../src/sos/sos.service';
import { SosImagesService } from '../src/sos/sos-images.service';
import { SosGateway } from '../src/sos/sos.gateway';
import { SosRequest } from '../src/sos/sos.entity';
import { NotificationsService } from '../src/notifications/notifications.service';
import { GisService } from '../src/gis/gis.service';
import { RoutingService } from '../src/routing/routing.service';
import { PushService } from '../src/push/push.service';
import { JwtAuthGuard } from '../src/auth/guards/jwt-auth.guard';
import { UserThrottlerGuard } from '../src/common/guards/user-throttler.guard';

interface FakeUser {
  id: string;
  role: 'victim' | 'rescuer' | 'commander';
  name: string;
  phone: string;
  wardCode: string | null;
}

const USERS: Record<string, FakeUser> = {
  v1: {
    id: 'v1',
    role: 'victim',
    name: 'A',
    phone: '0900000001',
    wardCode: '24781',
  },
  v2: {
    id: 'v2',
    role: 'victim',
    name: 'B',
    phone: '0900000011',
    wardCode: '24781',
  },
  v3: {
    id: 'v3',
    role: 'victim',
    name: 'C',
    phone: '0900000021',
    wardCode: '24781',
  },
  v4: {
    id: 'v4',
    role: 'victim',
    name: 'E',
    phone: '0900000031',
    wardCode: '24781',
  },
  c1: {
    id: 'c1',
    role: 'commander',
    name: 'D',
    phone: '0900000003',
    wardCode: null,
  },
};

// UserThrottlerGuard (APP_GUARD, chạy trước JwtAuthGuard) kiểm chữ ký rồi chia bucket theo user —
// đúng như production; khoá 'test' khớp ConfigService giả bên dưới.
const token = (id: string): string => `Bearer ${sign({ sub: id }, 'test')}`;

const INJECTION = "'; DROP TABLE users; --";

describe('HTTP gửi SOS — TC-05, TC-06, TC-10, TC-13', () => {
  let app: INestApplication<App>;
  const queries: { sql: string; params: unknown[] }[] = [];
  const gateway = {
    emitNewSos: jest.fn(),
    emitSosUpdated: jest.fn(),
    vaoPhongSos: jest.fn(),
  };
  const notifications = { sendSosSms: jest.fn().mockResolvedValue(undefined) };
  const push = {
    baoSosMoiChuaCoDoi: jest.fn().mockResolvedValue(undefined),
    baoDoiDuocGiao: jest.fn().mockResolvedValue(undefined),
    baoNanNhan: jest.fn().mockResolvedValue(undefined),
  };

  const dataSource = {
    query: jest.fn((sql: string, params: unknown[] = []) => {
      queries.push({ sql, params });
      if (sql.includes('INSERT INTO sos_requests')) {
        return Promise.resolve([
          {
            id: 'sos-1',
            type: params[3],
            status: 'pending',
            ward_code: '24781',
            created_at: new Date(),
            cancel_deadline: new Date(Date.now() + 3 * 60_000),
            location_estimated: false,
          },
        ]);
      }
      // Kiểm "đã có SOS chưa kết thúc" và GET /api/sos đều trả rỗng.
      return Promise.resolve([]);
    }),
  };

  beforeAll(async () => {
    const mod = await Test.createTestingModule({
      imports: [
        // Cùng baseline với src/app.module.ts; route POST /api/sos tự override 5/giờ.
        ThrottlerModule.forRoot([
          { name: 'default', ttl: minutes(1), limit: 100 },
        ]),
      ],
      controllers: [SosController],
      providers: [
        SosService,
        { provide: APP_GUARD, useClass: UserThrottlerGuard },
        { provide: ConfigService, useValue: { get: () => 'test' } },
        { provide: getRepositoryToken(SosRequest), useValue: {} },
        { provide: DataSource, useValue: dataSource },
        { provide: SosGateway, useValue: gateway },
        { provide: NotificationsService, useValue: notifications },
        // Không có đội nào sẵn sàng → SOS giữ 'pending', không gọi ORS.
        {
          provide: GisService,
          useValue: { findNearestTeams: jest.fn().mockResolvedValue([]) },
        },
        { provide: RoutingService, useValue: {} },
        { provide: PushService, useValue: push },
        { provide: SosImagesService, useValue: {} },
      ],
    })
      // JwtAuthGuard giả: gán req.user theo `sub` trong token. RolesGuard là bản THẬT.
      .overrideGuard(JwtAuthGuard)
      .useValue({
        canActivate: (c: ExecutionContext) => {
          const req = c
            .switchToHttp()
            .getRequest<Request & { user?: FakeUser }>();
          const h = req.headers.authorization ?? '';
          const p = decode(h.replace('Bearer ', '')) as { sub?: string } | null;
          req.user = p?.sub ? USERS[p.sub] : undefined;
          return !!req.user;
        },
      })
      .compile();
    app = mod.createNestApplication();
    app.setGlobalPrefix('api');
    // Cùng cấu hình ValidationPipe với src/main.ts.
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
    queries.length = 0;
    jest.clearAllMocks();
  });

  const guiSos = (userId: string, body: Record<string, unknown>) =>
    request(app.getHttpServer())
      .post('/api/sos')
      .set('Authorization', token(userId))
      .send(body);

  const SOS_HOP_LE = { lat: 11.9465, lng: 108.4419, type: 'flood' };

  it('TC-05: gửi SOS → 201, có id, lưu đúng thứ tự (lng, lat) và phát sos:new', async () => {
    const r = await guiSos('v1', SOS_HOP_LE).expect(201);
    const body = r.body as {
      success: boolean;
      data: { id: string; status: string };
    };
    expect(body.success).toBe(true);
    expect(body.data.id).toBe('sos-1');
    expect(body.data.status).toBe('pending');

    const insert = queries.find((q) =>
      q.sql.includes('INSERT INTO sos_requests'),
    );
    expect(insert?.sql).toContain('ST_MakePoint($2, $3)');
    // $2 = lng, $3 = lat — longitude TRƯỚC (CLAUDE.md Mục 4).
    expect(insert?.params.slice(0, 4)).toEqual([
      'v1',
      108.4419,
      11.9465,
      'flood',
    ]);

    expect(gateway.emitNewSos).toHaveBeenCalledTimes(1);
    expect(gateway.emitNewSos).toHaveBeenCalledWith(
      '24781',
      expect.objectContaining({
        sosId: 'sos-1',
        type: 'flood',
        status: 'pending',
        lat: 11.9465,
        lng: 108.4419,
      }),
    );
    expect(notifications.sendSosSms).toHaveBeenCalledTimes(1);
  });

  it('TC-05: body sai (loại không hợp lệ, thiếu toạ độ, có field lạ) → 400, không ghi DB', async () => {
    await guiSos('v1', { ...SOS_HOP_LE, type: 'alien' }).expect(400);
    await guiSos('v1', { type: 'flood' }).expect(400);
    await guiSos('v1', { ...SOS_HOP_LE, wardCode: '24781' }).expect(400);
    expect(queries).toHaveLength(0);
    expect(gateway.emitNewSos).not.toHaveBeenCalled();
  });

  it('TC-06: 5 SOS trong 1 giờ đều 201, lần thứ 6 bị 429; user khác không bị ảnh hưởng', async () => {
    // v2 dùng riêng cho test này để bucket rate limit không dính lần gửi của test khác.
    for (let i = 0; i < 5; i++) await guiSos('v2', SOS_HOP_LE).expect(201);
    await guiSos('v2', SOS_HOP_LE).expect(429);
    // Bucket theo user (không theo IP): cùng máy/cùng IP nhưng user khác vẫn gửi được.
    await guiSos('v3', SOS_HOP_LE).expect(201);
  });

  it('TC-10: victim gọi GET /api/sos → 403; commander → 200', async () => {
    await request(app.getHttpServer())
      .get('/api/sos')
      .set('Authorization', token('v1'))
      .expect(403);
    await request(app.getHttpServer())
      .get('/api/sos')
      .set('Authorization', token('c1'))
      .expect(200);
  });

  it('TC-13: description chứa SQL injection → 201, payload chỉ nằm trong tham số', async () => {
    // v4 riêng: lần gửi bị 400 vẫn tính vào rate limit (guard chạy trước ValidationPipe).
    const r = await guiSos('v4', { ...SOS_HOP_LE, description: INJECTION });
    expect(r.status).toBe(201);
    for (const q of queries) expect(q.sql).not.toContain('DROP TABLE');
    const insert = queries.find((q) =>
      q.sql.includes('INSERT INTO sos_requests'),
    );
    // $5 = description, giữ nguyên từng ký tự (không escape tay, không cắt bớt).
    expect(insert?.params[4]).toBe(INJECTION);
  });

  it('TC-13: bộ lọc ?status= chứa SQL injection không lọt vào câu SQL', async () => {
    await request(app.getHttpServer())
      .get('/api/sos')
      .query({ status: `pending${INJECTION}` })
      .set('Authorization', token('c1'))
      .expect(200);
    const q = queries.find((x) => x.sql.includes('FROM sos_requests'));
    expect(q?.sql).not.toContain('DROP TABLE');
    expect(JSON.stringify(q?.params)).not.toContain('DROP TABLE');
  });
});
