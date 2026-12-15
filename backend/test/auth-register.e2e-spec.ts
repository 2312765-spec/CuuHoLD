// HTTP thật (supertest) cho TC-01, TC-02, TC-16 (SRS Chương 7, bản 1.1):
//   TC-01 đăng ký hợp lệ → 201, user role victim + token, không lộ passwordHash
//   TC-02 trùng số điện thoại → 409 "Số điện thoại đã được đăng ký"
//   TC-16 body có role: commander → 400, KHÔNG tạo tài khoản (chống leo thang đặc quyền)
// AuthService + UsersService là bản THẬT; chỉ repository User và JwtService giả lập — không cần DB.
import { Test } from '@nestjs/testing';
import {
  BadRequestException,
  INestApplication,
  ValidationPipe,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { getRepositoryToken } from '@nestjs/typeorm';
import request from 'supertest';
import { App } from 'supertest/types';
import { AuthController } from '../src/auth/auth.controller';
import { AuthService } from '../src/auth/auth.service';
import { LoginAttemptsService } from '../src/auth/login-attempts.service';
import { UsersService } from '../src/users/users.service';
import { CaptchaService } from '../src/auth/captcha.service';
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

  // CAPTCHA giả: token 'sai' bị từ chối giống Cloudflare trả success:false.
  const captcha = {
    verify: jest.fn((token: string | undefined) =>
      token === 'sai'
        ? Promise.reject(new BadRequestException('Xác minh CAPTCHA thất bại'))
        : Promise.resolve(),
    ),
  };

  beforeAll(async () => {
    const mod = await Test.createTestingModule({
      controllers: [AuthController],
      providers: [
        AuthService,
        UsersService,
        LoginAttemptsService,
        { provide: CaptchaService, useValue: captcha },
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
    expect(body.data.user.phoneVerified).toBe(false);
    expect(repo.save).toHaveBeenCalledTimes(1);
  });

  it('chỉ nhận số di động Việt Nam 10 số (03/05/07/08/09) → sai thì 400, không lưu', async () => {
    for (const phone of [
      '0123456789',
      '0212345678',
      '09012345678',
      '090123456',
    ]) {
      await dangKy({ phone, name: 'Sai đầu số', password: 'demo1234' }).expect(
        400,
      );
    }
    expect(repo.save).not.toHaveBeenCalled();
  });

  it('chuyển captchaToken và IP cho CaptchaService; CAPTCHA sai → 400, không lưu', async () => {
    await dangKy({
      phone: '0351234567',
      name: 'Người máy',
      password: 'demo1234',
      captchaToken: 'sai',
    }).expect(400);
    expect(captcha.verify).toHaveBeenCalledWith('sai', expect.any(String));
    expect(repo.findOne).not.toHaveBeenCalled();
    expect(repo.save).not.toHaveBeenCalled();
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
