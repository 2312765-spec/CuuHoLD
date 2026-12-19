import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import {
  PushSubscriptionDto,
  UnsubscribePushDto,
} from './push-subscription.dto';

// Body là nguyên PushSubscription.toJSON() của trình duyệt (frontend pushService.ts).
async function loi<T extends object>(
  cls: new () => T,
  body: Record<string, unknown>,
): Promise<string[]> {
  const errors = await validate(plainToInstance(cls, body));
  return errors.map((e) => e.property);
}

const HOP_LE = {
  endpoint: 'https://fcm.googleapis.com/fcm/send/abc',
  expirationTime: null,
  keys: { p256dh: 'BNcRd...', auth: 'tBHI...' },
};

describe('PushSubscriptionDto', () => {
  it('nhận đúng PushSubscription.toJSON() (expirationTime null hoặc số)', async () => {
    expect(await loi(PushSubscriptionDto, HOP_LE)).toEqual([]);
    expect(
      await loi(PushSubscriptionDto, {
        ...HOP_LE,
        expirationTime: 1700000000000,
      }),
    ).toEqual([]);
  });

  it('endpoint phải là URL https (chặn http, javascript:, chuỗi rác)', async () => {
    for (const endpoint of [
      'http://push.example.com/x',
      'javascript:alert(1)',
      'khong-phai-url',
    ]) {
      expect(await loi(PushSubscriptionDto, { ...HOP_LE, endpoint })).toEqual([
        'endpoint',
      ]);
    }
  });

  // Server gửi POST tới endpoint này: chỉ nhận máy chủ push của trình duyệt, không cho trỏ vào
  // máy nội bộ (169.254.169.254, localhost...) hay máy chủ tuỳ ý (SSRF).
  it('endpoint chỉ nhận máy chủ push của trình duyệt', async () => {
    for (const endpoint of [
      'https://fcm.googleapis.com/fcm/send/abc',
      'https://updates.push.services.mozilla.com/wpush/v2/abc',
      'https://web.push.apple.com/QGx',
      'https://wns2-par02p.notify.windows.com/w/?token=abc',
    ]) {
      expect(await loi(PushSubscriptionDto, { ...HOP_LE, endpoint })).toEqual(
        [],
      );
    }
    for (const endpoint of [
      'https://169.254.169.254/latest/meta-data',
      'https://localhost/x',
      'https://attacker.example.com/x',
      'https://fcm.googleapis.com.attacker.com/x',
      'https://evilpush.apple.com.example.org/x',
    ]) {
      expect(await loi(PushSubscriptionDto, { ...HOP_LE, endpoint })).toEqual([
        'endpoint',
      ]);
    }
  });

  it('thiếu keys hoặc thiếu p256dh/auth → lỗi', async () => {
    expect(
      await loi(PushSubscriptionDto, { endpoint: HOP_LE.endpoint }),
    ).toEqual(['keys']);
    expect(
      await loi(PushSubscriptionDto, { ...HOP_LE, keys: { p256dh: 'x' } }),
    ).toEqual(['keys']);
  });
});

describe('UnsubscribePushDto', () => {
  it('cần endpoint https', async () => {
    expect(
      await loi(UnsubscribePushDto, { endpoint: HOP_LE.endpoint }),
    ).toEqual([]);
    expect(await loi(UnsubscribePushDto, {})).toEqual(['endpoint']);
  });
});
