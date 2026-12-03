// HTTP thật (supertest) cho TC-01, TC-02, TC-16 (SRS Chương 7, bản 1.1):
//   TC-01 đăng ký hợp lệ → 201, user role victim + token, không lộ passwordHash
//   TC-02 trùng số điện thoại → 409 "Số điện thoại đã được đăng ký"
//   TC-16 body có role: commander → 400, KHÔNG tạo tài khoản (chống leo thang đặc quyền)
// AuthService + UsersService là bản THẬT; chỉ repository User và JwtService giả lập — không cần DB.
import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { getRepositoryToken } from '@nestjs/typeorm';
import request from 'supertest';
import { App } from 'supertest/types';
import { AuthController } from '../src/auth/auth.controller';
import { AuthService } from '../src/auth/auth.service';
import { LoginAttemptsService } from '../src/auth/login-attempts.service';
import { UsersService } from '../src/users/users.service';
import { User } from '../src/users/user.entity';

jest.mock('bcrypt', () => ({ hash: jest.fn().mockResolvedValue('bam-gia') }));

describe('HTTP đăng ký — TC-01, TC-02, TC-16', () => {
  let app: INestApplication<App>;
  const daCo = new Set<string>(['0900000001']);
  const repo = {
    findOne: jest.fn(({ where }: { where: { phone: string } }) =>
      Promise.resolve(daCo.has(where.phone) ? { id: 'cu' } : null),
    ),
    create: jest.fn((u: Partial<User>) => u),
    save: jest.fn((u: Partial<User>) =>
      Promise.resolve({ ...u, id: 'moi', isActive: true }),
    ),
  };

  beforeAll(async () => {
    const mod = await Test.createTestingModule({
      controllers: [AuthController],
      providers: [
        AuthService,
        UsersService,
        LoginAttemptsService,
        { provide: getRepositoryToken(User), useValue: repo },
        {
          provide: JwtService,
          useValue: { signAsync: jest.fn().mockResolvedValue('tok') },
        },
        {
          provide: ConfigService,
          useValue: { getOrThrow: () => 's', get: () => 's' },
        },
      ],
    }).compile();
    app = mod.createNestApplication();
    app.setGlobalPrefix('api');
    // Cùng cấu hình ValidationPipe với src/main.ts — forbidNonWhitelisted chặn field `role`.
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

  const dangKy = (body: Record<string, unknown>) =>
    request(app.getHttpServer()).post('/api/auth/register').send(body);

  it('TC-01: hợp lệ → 201, role victim, có token, không lộ passwordHash', async () => {
    const r = await dangKy({
      phone: '0901234567',
      name: 'Nguyễn Văn A',
      password: 'demo1234',
    }).expect(201);
    const body = r.body as {
      data: { accessToken: string; user: Record<string, unknown> };
    };
    expect(body.data.accessToken).toBe('tok');
    expect(body.data.user.role).toBe('victim');
    expect(body.data.user).not.toHaveProperty('passwordHash');
    expect(repo.save).toHaveBeenCalledTimes(1);
  });

  it('TC-02: số điện thoại đã đăng ký → 409, không lưu', async () => {
    const r = await dangKy({
      phone: '0900000001',
      name: 'Trùng',
      password: 'demo1234',
    }).expect(409);
    expect(JSON.stringify(r.body)).toContain('Số điện thoại đã được đăng ký');
    expect(repo.save).not.toHaveBeenCalled();
  });

  it('TC-16: body có role commander → 400, KHÔNG tạo tài khoản', async () => {
    for (const role of ['commander', 'rescuer', 'victim']) {
      await dangKy({
        phone: '0907777777',
        name: 'Leo thang',
        password: 'demo1234',
        role,
      }).expect(400);
    }
    expect(repo.findOne).not.toHaveBeenCalled();
    expect(repo.save).not.toHaveBeenCalled();
  });
});
