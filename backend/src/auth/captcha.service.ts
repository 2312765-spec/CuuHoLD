import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import axios from 'axios';

export const TURNSTILE_VERIFY_URL =
  'https://challenges.cloudflare.com/turnstile/v0/siteverify';

interface TurnstileVerifyResponse {
  success: boolean;
  'error-codes'?: string[];
}

// Cloudflare Turnstile — CAPTCHA miễn phí cho form đăng ký, chặn script đăng ký hàng loạt.
// KHÔNG chứng minh người dùng giữ số điện thoại (việc đó cần OTP — xem CLAUDE.md Mục 15.36).
//
// - Chưa đặt TURNSTILE_SECRET_KEY → tắt hẳn (dev/test, hoặc nhóm chưa tạo site Turnstile).
// - Có key: thiếu token hoặc Cloudflare nói sai → 400.
// - Không gọi được Cloudflare (mạng lỗi, Cloudflare sập) → CHO QUA và ghi log: đây là app cứu
//   hộ, chặn người dân tạo tài khoản lúc thiên tai vì một dịch vụ bên ngoài lỗi còn tệ hơn để
//   lọt vài tài khoản rác. Rate limit 3 lần đăng ký/giờ/IP vẫn chạy trong lúc đó.
@Injectable()
export class CaptchaService {
  private readonly logger = new Logger(CaptchaService.name);

  constructor(private readonly config: ConfigService) {}

  async verify(token: string | undefined, ip: string): Promise<void> {
    const secret = this.config.get<string>('TURNSTILE_SECRET_KEY');
    if (!secret) return;
    if (!token) {
      throw new BadRequestException(
        'Vui lòng hoàn tất bước xác minh "Tôi không phải người máy".',
      );
    }

    let data: TurnstileVerifyResponse;
    try {
      const body = new URLSearchParams({
        secret,
        response: token,
        remoteip: ip,
      }).toString();
      const res = await axios.post<TurnstileVerifyResponse>(
        TURNSTILE_VERIFY_URL,
        body,
        {
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          timeout: 5000,
        },
      );
      data = res.data;
    } catch (err) {
      this.logger.warn(
        `Không gọi được Cloudflare Turnstile, cho qua: ${err instanceof Error ? err.message : String(err)}`,
      );
      return;
    }

    if (!data.success) {
      this.logger.warn(
        `Turnstile từ chối token: ${(data['error-codes'] ?? []).join(',')}`,
      );
      throw new BadRequestException(
        'Xác minh "Tôi không phải người máy" thất bại hoặc đã hết hạn. Vui lòng thử lại.',
      );
    }
  }
}
