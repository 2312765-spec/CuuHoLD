import { BadRequestException } from '@nestjs/common';
import axios from 'axios';
import { ConfigService } from '@nestjs/config';
import { CaptchaService, TURNSTILE_VERIFY_URL } from './captcha.service';

jest.mock('axios');

// Cast phẳng giống routing.service.spec.ts (tránh unbound-method false-positive).
const axiosMock = axios as unknown as {
  post: jest.Mock<Promise<unknown>, unknown[]>;
};

function taoService(secret?: string): CaptchaService {
  const config = {
    get: (key: string) => (key === 'TURNSTILE_SECRET_KEY' ? secret : undefined),
  } as unknown as ConfigService;
  return new CaptchaService(config);
}

describe('CaptchaService (Cloudflare Turnstile)', () => {
  beforeEach(() => axiosMock.post.mockReset());

  it('chưa cấu hình TURNSTILE_SECRET_KEY → bỏ qua, không gọi Cloudflare', async () => {
    await expect(taoService('').verify(undefined, '1.2.3.4')).resolves.toBe(
      undefined,
    );
    expect(axiosMock.post).not.toHaveBeenCalled();
  });

  it('đã cấu hình nhưng thiếu token → 400, không gọi Cloudflare', async () => {
    await expect(
      taoService('bi-mat').verify(undefined, '1.2.3.4'),
    ).rejects.toThrow(BadRequestException);
    expect(axiosMock.post).not.toHaveBeenCalled();
  });

  it('Cloudflare trả success:false → 400', async () => {
    axiosMock.post.mockResolvedValueOnce({
      data: { success: false, 'error-codes': ['invalid-input-response'] },
    });
    await expect(taoService('bi-mat').verify('tok', '1.2.3.4')).rejects.toThrow(
      BadRequestException,
    );
  });

  it('Cloudflare trả success:true → qua, gửi đúng secret + token + IP', async () => {
    axiosMock.post.mockResolvedValueOnce({ data: { success: true } });
    await expect(taoService('bi-mat').verify('tok', '1.2.3.4')).resolves.toBe(
      undefined,
    );
    const [url, body] = axiosMock.post.mock.calls[0] as [string, string];
    expect(url).toBe(TURNSTILE_VERIFY_URL);
    const p = new URLSearchParams(body);
    expect(p.get('secret')).toBe('bi-mat');
    expect(p.get('response')).toBe('tok');
    expect(p.get('remoteip')).toBe('1.2.3.4');
  });

  it('không gọi được Cloudflare (mạng lỗi) → cho qua, không chặn đăng ký', async () => {
    axiosMock.post.mockRejectedValueOnce(new Error('ECONNRESET'));
    await expect(taoService('bi-mat').verify('tok', '1.2.3.4')).resolves.toBe(
      undefined,
    );
  });
});
