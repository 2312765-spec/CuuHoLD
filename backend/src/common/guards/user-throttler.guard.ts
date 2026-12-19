import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import {
  InjectThrottlerOptions,
  InjectThrottlerStorage,
  ThrottlerGuard,
  type ThrottlerModuleOptions,
  type ThrottlerStorage,
} from '@nestjs/throttler';
import { verify } from 'jsonwebtoken';

interface AccessTokenPayload {
  sub?: string;
}

interface TrackableRequest {
  headers: Record<string, unknown>;
  ip: string;
}

// Throttle theo user.id thay vì IP — "5 SOS/giờ/user" không thể ép bằng IP vì
// nhiều victim có thể chia sẻ NAT/wifi công cộng. Đây là APP_GUARD toàn cục nên
// chạy TRƯỚC JwtAuthGuard (guard toàn cục chạy trước guard cấp controller),
// req.user chưa được Passport gán — phải tự đọc JWT lấy `sub` để bucket theo
// user. PHẢI kiểm chữ ký: chỉ decode thì ai cũng tự chế token với `sub` ngẫu
// nhiên, mỗi request một bucket mới → vượt mọi giới hạn của route công khai
// (đăng ký, đăng nhập, tile). Token sai/hết hạn → bucket theo IP.
@Injectable()
export class UserThrottlerGuard extends ThrottlerGuard {
  constructor(
    @InjectThrottlerOptions() options: ThrottlerModuleOptions,
    @InjectThrottlerStorage() storageService: ThrottlerStorage,
    reflector: Reflector,
    private readonly configService: ConfigService,
  ) {
    super(options, storageService, reflector);
  }

  protected getTracker(req: TrackableRequest): Promise<string> {
    const { headers, ip } = req;
    const authHeader = headers.authorization;
    if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
      const token = authHeader.slice('Bearer '.length);
      try {
        const payload = verify(
          token,
          this.configService.get<string>('JWT_SECRET') ?? '',
          { algorithms: ['HS256'] },
        ) as AccessTokenPayload;
        if (payload.sub) return Promise.resolve(`user:${payload.sub}`);
      } catch {
        // Token giả/hết hạn → rơi xuống bucket theo IP.
      }
    }
    return Promise.resolve(ip);
  }
}
