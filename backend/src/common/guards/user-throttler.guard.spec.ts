import type { ConfigService } from '@nestjs/config';
import type { Reflector } from '@nestjs/core';
import type { ThrottlerStorage } from '@nestjs/throttler';
import { sign } from 'jsonwebtoken';
import { UserThrottlerGuard } from './user-throttler.guard';

const BI_MAT = 'bi-mat-dung-cho-test-it-nhat-16';

class GuardThu extends UserThrottlerGuard {
  layTracker(headers: Record<string, unknown>): Promise<string> {
    return this.getTracker({ headers, ip: '1.2.3.4' });
  }
}

function taoGuard(): GuardThu {
  return new GuardThu(
    { throttlers: [] },
    {} as ThrottlerStorage,
    {} as Reflector,
    { get: () => BI_MAT } as unknown as ConfigService,
  );
}

describe('UserThrottlerGuard — chọn bucket', () => {
  it('token hợp lệ (đúng chữ ký) → bucket theo user', async () => {
    const token = sign({ sub: 'u1' }, BI_MAT);
    await expect(
      taoGuard().layTracker({ authorization: `Bearer ${token}` }),
    ).resolves.toBe('user:u1');
  });

  it('token ký bằng khoá khác → về IP (không tự tạo bucket mới để vượt giới hạn)', async () => {
    const token = sign({ sub: 'ngau-nhien' }, 'khoa-cua-ke-tan-cong-1234');
    await expect(
      taoGuard().layTracker({ authorization: `Bearer ${token}` }),
    ).resolves.toBe('1.2.3.4');
  });

  it('token không có chữ ký (alg none) → về IP', async () => {
    const dau = Buffer.from('{"alg":"none","typ":"JWT"}').toString('base64url');
    const than = Buffer.from('{"sub":"gia"}').toString('base64url');
    await expect(
      taoGuard().layTracker({ authorization: `Bearer ${dau}.${than}.` }),
    ).resolves.toBe('1.2.3.4');
  });

  it('không có header → về IP', async () => {
    await expect(taoGuard().layTracker({})).resolves.toBe('1.2.3.4');
  });
});
