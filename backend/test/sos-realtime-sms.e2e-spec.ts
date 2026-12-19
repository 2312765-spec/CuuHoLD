// TC-11 và TC-12 (SRS Chương 7), chạy trên server Nest THẬT lắng nghe cổng localhost:
//   TC-11 victim gửi SOS qua HTTP, commander đang nối Socket.IO nhận 'sos:new' < 2 giây.
//         Kèm luật WebSocket (CLAUDE.md Mục 4): token sai/thiếu → bị ngắt, không nhận gì.
//   TC-12 gửi SOS → gọi eSMS tới số trung tâm NGAY trong request (trước khi trả 201), timeout
//         eSMS ≤ 30 giây; eSMS lỗi không làm mất SOS.
// SosController, SosService, SosGateway (gồm handleConnection xác thực JWT), NotificationsService
// đều là bản THẬT. Chỉ DataSource, GIS, routing, push giả lập; axios.post (eSMS) bị chặn —
// KHÔNG gửi SMS thật, không cần DB.
// Giới hạn: không chứng minh được tin nhắn THẬT tới điện thoại trong 30 giây — việc đó cần
// Brandname eSMS (CLAUDE.md Mục 15.15) và phải thử tay.
import { Test } from '@nestjs/testing';
import {
  INestApplication,
  ExecutionContext,
  ValidationPipe,
} from '@nestjs/common';
import { getRepositoryToken } from '@nestjs/typeorm';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { DataSource } from 'typeorm';
import type { AddressInfo } from 'node:net';
import type { Server as HttpServer } from 'node:http';
import { App } from 'supertest/types';
import { sign, verify } from 'jsonwebtoken';
import axios from 'axios';
import request from 'supertest';
import { io as ketNoi, type Socket as ClientSocket } from 'socket.io-client';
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
import { RescueTeamsService } from '../src/rescue-teams/rescue-teams.service';
import { JwtAuthGuard } from '../src/auth/guards/jwt-auth.guard';

const SECRET = 'tc11-secret-chi-dung-trong-test';
const SO_TRUNG_TAM = '0901234567';

interface JwtUser {
  sub: string;
  phone: string;
  role: 'victim' | 'rescuer' | 'commander';
  wardCode: string | null;
}

const VICTIM: JwtUser = {
  sub: 'v1',
  phone: '0900000001',
  role: 'victim',
  wardCode: '24781',
};
const COMMANDER: JwtUser = {
  sub: 'c1',
  phone: '0900000003',
  role: 'commander',
  wardCode: null,
};
const taoToken = (u: JwtUser): string => sign(u, SECRET);

const SOS = { lat: 11.9465, lng: 108.4419, type: 'flood' };

// DB giả: gateway đọc vai trò/xã/khoá của tài khoản lúc kết nối (không tin token); POST /sos INSERT.
function traLoiDb(sql: string, params: unknown[]): unknown[] {
  if (sql.includes('FROM users')) {
    return [VICTIM, COMMANDER]
      .filter((u) => u.sub === params[0])
      .map((u) => ({ role: u.role, ward_code: u.wardCode, is_active: true }));
  }
  if (sql.includes('INSERT INTO sos_requests')) {
    return [
      {
        id: 'sos-tc11',
        type: params[3],
        status: 'pending',
        ward_code: '24781',
        created_at: new Date(),
        cancel_deadline: new Date(Date.now() + 180_000),
        location_estimated: false,
      },
    ];
  }
  return [];
}

describe('Server thật — TC-11 (socket < 2 giây), TC-12 (SMS dự phòng)', () => {
  let app: INestApplication<App>;
  let url: string;
  const clients: ClientSocket[] = [];
  const cauHinh: Record<string, string> = {
    JWT_SECRET: SECRET,
    SMS_DRY_RUN: 'false',
    ESMS_API_KEY: 'key-gia',
    ESMS_SECRET_KEY: 'secret-gia',
    RESCUE_CENTER_PHONE: SO_TRUNG_TAM,
  };
  const axiosPost = jest.spyOn(axios, 'post');

  beforeAll(async () => {
    const mod = await Test.createTestingModule({
      controllers: [SosController],
      providers: [
        SosService,
        SosGateway,
        NotificationsService,
        { provide: JwtService, useValue: new JwtService() },
        {
          provide: ConfigService,
          useValue: { get: (k: string) => cauHinh[k] },
        },
        { provide: getRepositoryToken(SosRequest), useValue: {} },
        {
          provide: DataSource,
          useValue: {
            query: (sql: string, params: unknown[] = []) =>
              Promise.resolve(traLoiDb(sql, params)),
          },
        },
        {
          provide: GisService,
          useValue: { findNearestTeams: jest.fn().mockResolvedValue([]) },
        },
        { provide: RoutingService, useValue: {} },
        {
          provide: PushService,
          useValue: {
            baoSosMoiChuaCoDoi: jest.fn().mockResolvedValue(undefined),
          },
        },
        {
          provide: RescueTeamsService,
          useValue: { findTeamIdsByLeader: jest.fn().mockResolvedValue([]) },
        },
        { provide: SosImagesService, useValue: {} },
      ],
    })
      // HTTP: kiểm JWT bằng cùng secret (JwtStrategy thật cần DB để nạp user).
      .overrideGuard(JwtAuthGuard)
      .useValue({
        canActivate: (c: ExecutionContext) => {
          const req = c
            .switchToHttp()
            .getRequest<Request & { user?: unknown }>();
          const p = verify(
            (req.headers.authorization ?? '').replace('Bearer ', ''),
            SECRET,
          ) as JwtUser;
          req.user = {
            id: p.sub,
            role: p.role,
            phone: p.phone,
            name: 'Nạn nhân thử',
            wardCode: p.wardCode,
          };
          return true;
        },
      })
      .compile();
    app = mod.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true }),
    );
    await app.listen(0);
    const addr = (app.getHttpServer() as HttpServer).address() as AddressInfo;
    url = `http://localhost:${addr.port}`;
  });

  afterAll(async () => {
    clients.forEach((c) => c.disconnect());
    axiosPost.mockRestore();
    await app.close();
  });

  beforeEach(() => {
    axiosPost.mockReset();
    axiosPost.mockResolvedValue({ data: { CodeResult: '100', SMSID: 'x' } });
  });

  // Nối socket kèm token; trả về client khi đã được server xử lý xong handleConnection.
  async function noiSocket(token?: string): Promise<ClientSocket> {
    const c = ketNoi(url, {
      transports: ['websocket'],
      auth: token ? { token: `Bearer ${token}` } : {},
      reconnection: false,
    });
    clients.push(c);
    await new Promise<void>((r) => c.on('connect', () => r()));
    // handleConnection chạy bất đồng bộ (verify JWT, join phòng) sau khi client thấy 'connect'.
    await new Promise((r) => setTimeout(r, 200));
    return c;
  }

  const guiSos = () =>
    request(app.getHttpServer())
      .post('/api/sos')
      .set('Authorization', `Bearer ${taoToken(VICTIM)}`)
      .send(SOS);

  it('TC-11: commander nhận sos:new < 2 giây sau khi victim bấm gửi', async () => {
    const commander = await noiSocket(taoToken(COMMANDER));
    const nhan = new Promise<{ sosId: string; lat: number; lng: number }>((r) =>
      commander.once('sos:new', r),
    );

    const batDau = Date.now();
    await guiSos().expect(201);
    const payload = await nhan;
    const doTre = Date.now() - batDau;

    expect(payload).toEqual(
      expect.objectContaining({
        sosId: 'sos-tc11',
        lat: 11.9465,
        lng: 108.4419,
      }),
    );
    expect(doTre).toBeLessThan(2000);
  });

  it('TC-11: socket không có token hoặc token sai chữ ký → bị ngắt, không nhận sos:new', async () => {
    const tinGia = sign(COMMANDER, 'sai-secret');
    for (const token of [undefined, tinGia]) {
      const c = ketNoi(url, {
        transports: ['websocket'],
        auth: token ? { token: `Bearer ${token}` } : {},
        reconnection: false,
      });
      clients.push(c);
      const nhanDuoc: unknown[] = [];
      c.on('sos:new', (d: unknown) => nhanDuoc.push(d));
      await new Promise<void>((r) => c.on('disconnect', () => r()));
      await guiSos().expect(201);
      await new Promise((r) => setTimeout(r, 200));
      expect(nhanDuoc).toHaveLength(0);
    }
  });

  it('TC-12: gửi SOS → gọi eSMS tới số trung tâm trước khi trả 201, timeout ≤ 30 giây', async () => {
    const batDau = Date.now();
    await guiSos().expect(201);
    const xong = Date.now() - batDau;

    expect(axiosPost).toHaveBeenCalledTimes(1);
    const [diaChi, body, tuyChon] = axiosPost.mock.calls[0] as [
      string,
      { Phone: string; Content: string },
      { timeout: number },
    ];
    expect(diaChi).toContain('esms.vn');
    expect(body.Phone).toBe(SO_TRUNG_TAM);
    expect(body.Content).toContain('11.9465, 108.4419');
    expect(body.Content).toContain('Loai: flood');
    expect(body.Content).toContain(
      'https://maps.google.com/?q=11.9465,108.4419',
    );
    // Server không bao giờ chờ eSMS lâu hơn 30 giây.
    expect(tuyChon.timeout).toBeLessThanOrEqual(30_000);
    expect(xong).toBeLessThan(30_000);
  });

  it('TC-12: eSMS lỗi/timeout → SOS vẫn 201 và commander vẫn nhận sos:new', async () => {
    axiosPost.mockRejectedValueOnce(new Error('timeout of 5000ms exceeded'));
    const commander = await noiSocket(taoToken(COMMANDER));
    const nhan = new Promise((r) => commander.once('sos:new', r));
    await guiSos().expect(201);
    await expect(nhan).resolves.toBeDefined();
  });

  it('TC-12: SMS_DRY_RUN=true → không gọi eSMS (chế độ chạy thử)', async () => {
    // NotificationsService đọc cờ lúc khởi tạo → tạo bản mới với cờ bật.
    const thu = new NotificationsService({
      get: (k: string) => ({ ...cauHinh, SMS_DRY_RUN: 'true' })[k],
    } as unknown as ConfigService);
    await thu.sendSosSms({
      id: 's',
      lat: 1,
      lng: 2,
      type: 'flood',
      victimName: 'A',
      victimPhone: '0900000001',
    });
    expect(axiosPost).not.toHaveBeenCalled();
  });
});
