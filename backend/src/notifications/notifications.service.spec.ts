import { Logger } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import axios from 'axios';
import { NotificationsService } from './notifications.service';

jest.mock('axios');

const DAY_DU = {
  ESMS_API_KEY: 'api-key',
  ESMS_SECRET_KEY: 'secret-key',
  ESMS_SMS_TYPE: '2',
  ESMS_BRANDNAME: 'CUUHO',
  RESCUE_CENTER_PHONE: '0901234567',
};

function taoService(
  env: Record<string, string | undefined>,
): NotificationsService {
  return new NotificationsService({
    get: (k: string) => env[k],
  } as unknown as ConfigService);
}

const SOS = {
  id: 'sos-123',
  lat: 11.9404,
  lng: 108.4583,
  type: 'medical' as const,
  victimName: 'Nguyen Van A',
  victimPhone: '0912345678',
};

describe('NotificationsService — SMS eSMS', () => {
  // eslint unbound-method: axios.post được jest.mock thay hẳn, không dùng `this`.
  // eslint-disable-next-line @typescript-eslint/unbound-method
  const post = jest.mocked(axios.post);
  type SpyLog = jest.SpyInstance<void, [message: unknown, ...rest: unknown[]]>;
  let log: SpyLog;
  let warn: SpyLog;
  let error: SpyLog;

  beforeEach(() => {
    jest.clearAllMocks();
    log = jest.spyOn(Logger.prototype, 'log').mockImplementation();
    warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    error = jest.spyOn(Logger.prototype, 'error').mockImplementation();
  });
  afterEach(() => jest.restoreAllMocks());

  // Tất cả dòng log trong 1 lần gọi, gộp lại để kiểm có lộ PII không.
  const tatCaLog = (): string =>
    [log, warn, error]
      .flatMap((s) => s.mock.calls.map((c) => String(c[0])))
      .join('\n');

  describe('SMS_DRY_RUN=true (chạy thử)', () => {
    it('KHÔNG gọi eSMS, chỉ ghi log có mã SOS + loại sự cố', async () => {
      const svc = taoService({ ...DAY_DU, SMS_DRY_RUN: 'true' });
      await svc.sendSosSms(SOS);
      expect(post).not.toHaveBeenCalled();
      expect(tatCaLog()).toContain('DRY RUN');
      expect(tatCaLog()).toContain('sos-123');
      expect(tatCaLog()).toContain('medical');
    });

    it('log KHÔNG chứa tên, số điện thoại hay toạ độ nạn nhân', async () => {
      const svc = taoService({ ...DAY_DU, SMS_DRY_RUN: 'true' });
      await svc.sendSosSms(SOS);
      const noiDung = tatCaLog();
      expect(noiDung).not.toContain('Nguyen Van A');
      expect(noiDung).not.toContain('0912345678');
      expect(noiDung).not.toContain('11.9404');
      expect(noiDung).not.toContain('108.4583');
    });

    it('cảnh báo ngay lúc khởi động để không lỡ để quên trên production', () => {
      taoService({ ...DAY_DU, SMS_DRY_RUN: 'true' });
      expect(warn.mock.calls.map((c) => String(c[0])).join('\n')).toContain(
        'SMS_DRY_RUN',
      );
    });

    it('vẫn chạy thử dù thiếu khoá eSMS', async () => {
      const svc = taoService({ SMS_DRY_RUN: 'true' });
      await svc.sendSosSms(SOS);
      expect(post).not.toHaveBeenCalled();
      expect(tatCaLog()).toContain('DRY RUN');
    });
  });

  describe('gửi thật', () => {
    it.each([undefined, '', 'false', 'TRUE ', '1'])(
      'SMS_DRY_RUN=%p → gửi thật qua eSMS (chỉ đúng chuỗi "true" mới bật chạy thử)',
      async (giaTri) => {
        post.mockResolvedValueOnce({ data: { CodeResult: '100', SMSID: 'x' } });
        const svc = taoService({ ...DAY_DU, SMS_DRY_RUN: giaTri });
        await svc.sendSosSms(SOS);
        expect(post).toHaveBeenCalledTimes(1);
        const [, body] = post.mock.calls[0] as [string, Record<string, string>];
        expect(body).toEqual(
          expect.objectContaining({
            ApiKey: 'api-key',
            SecretKey: 'secret-key',
            Phone: '0901234567',
            SmsType: '2',
            Brandname: 'CUUHO',
          }),
        );
        expect(body.Content).toContain('11.9404, 108.4583');
      },
    );

    describe('đầu số cố định 10 số — SmsType 8, không Brandname', () => {
      const LOAI_8 = { ...DAY_DU, ESMS_SMS_TYPE: '8', ESMS_BRANDNAME: '' };
      const guiVaLayBody = async (
        env: Record<string, string | undefined>,
        sos = SOS,
      ): Promise<[string, Record<string, unknown>]> => {
        post.mockResolvedValueOnce({ data: { CodeResult: '100', SMSID: 'x' } });
        await taoService(env).sendSosSms(sos);
        return post.mock.calls[0] as [string, Record<string, unknown>];
      };

      it('gọi API qua https (theo tài liệu developers.esms.vn)', async () => {
        const [url] = await guiVaLayBody(LOAI_8);
        expect(url).toBe(
          'https://rest.esms.vn/MainService.svc/json/SendMultipleMessage_V4_post_json/',
        );
      });

      it('SmsType 8 và KHÔNG gửi trường Brandname khi để trống', async () => {
        const [, body] = await guiVaLayBody(LOAI_8);
        expect(body.SmsType).toBe('8');
        expect(body).not.toHaveProperty('Brandname');
      });

      it('không cấu hình ESMS_SMS_TYPE → mặc định 8 (loại không cần Brandname)', async () => {
        const [, body] = await guiVaLayBody({ ...LOAI_8, ESMS_SMS_TYPE: '' });
        expect(body.SmsType).toBe('8');
      });

      it('RequestId = mã SOS — eSMS chặn trùng 24 giờ, gửi lại không tốn thêm tin', async () => {
        const [, body] = await guiVaLayBody(LOAI_8);
        expect(body.RequestId).toBe('sos-123');
      });

      it('IsUnicode=0 nên tên nạn nhân phải bỏ dấu (kể cả đ/Đ)', async () => {
        const [, body] = await guiVaLayBody(LOAI_8, {
          ...SOS,
          victimName: 'Đỗ Thị Hằng Nguyễn',
        });
        expect(body.IsUnicode).toBe('0');
        expect(body.Content).toContain(
          'Nan nhan: Do Thi Hang Nguyen - 0912345678',
        );
        // Chỉ còn ký tự ASCII in được + xuống dòng.
        expect(String(body.Content)).toMatch(/^[\x20-\x7E\n]*$/);
      });

      it('ESMS_SANDBOX=true → Sandbox=1 (eSMS không gửi, không trừ tiền); mặc định 0', async () => {
        const [, thu] = await guiVaLayBody({ ...LOAI_8, ESMS_SANDBOX: 'true' });
        expect(thu.Sandbox).toBe('1');
        post.mockClear();
        const [, that] = await guiVaLayBody(LOAI_8);
        expect(that.Sandbox).toBe('0');
      });

      it('mã lỗi hay gặp → log có câu gợi ý tiếng Việt', async () => {
        post.mockResolvedValueOnce({ data: { CodeResult: '118' } });
        await taoService(LOAI_8).sendSosSms(SOS);
        expect(tatCaLog()).toContain('Loại tin nhắn không hỗ trợ');
      });
    });

    it('không có SMS_DRY_RUN nào thì không cảnh báo lúc khởi động', () => {
      taoService(DAY_DU);
      expect(warn).not.toHaveBeenCalled();
    });

    it('thiếu ESMS_API_KEY hoặc ESMS_SECRET_KEY → KHÔNG gọi eSMS (tránh gửi khoá rỗng), cảnh báo', async () => {
      for (const thieu of ['ESMS_API_KEY', 'ESMS_SECRET_KEY']) {
        const svc = taoService({ ...DAY_DU, [thieu]: '' });
        await svc.sendSosSms(SOS);
      }
      expect(post).not.toHaveBeenCalled();
      expect(warn).toHaveBeenCalled();
    });

    it('eSMS lỗi mạng → KHÔNG ném lỗi (SMS không được làm hỏng luồng SOS)', async () => {
      post.mockRejectedValueOnce(new Error('ECONNRESET'));
      const svc = taoService(DAY_DU);
      await expect(svc.sendSosSms(SOS)).resolves.toBeUndefined();
      expect(error).toHaveBeenCalled();
    });

    it('eSMS trả mã lỗi (VD 104 sai Brandname) → cảnh báo, không ném lỗi', async () => {
      post.mockResolvedValueOnce({
        data: {
          CodeResult: '104',
          ErrorMessage: 'Brand name code is not exist',
        },
      });
      const svc = taoService(DAY_DU);
      await expect(svc.sendSosSms(SOS)).resolves.toBeUndefined();
      expect(warn).toHaveBeenCalled();
    });
  });
});
