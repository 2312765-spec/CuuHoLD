import { envValidationSchema } from './env.validation';

// Chỉ kiểm phần SMS_DRY_RUN. Biến bắt buộc (DATABASE_URL, JWT_*) điền giá trị hợp lệ tối thiểu.
const CO_BAN = {
  DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
  JWT_SECRET: 'a'.repeat(32),
  JWT_REFRESH_SECRET: 'b'.repeat(32),
};

describe('envValidationSchema — SMS_DRY_RUN', () => {
  it.each(['true', 'false', ''])('chấp nhận SMS_DRY_RUN=%p', (v) => {
    const { error } = envValidationSchema.validate({
      ...CO_BAN,
      SMS_DRY_RUN: v,
    });
    expect(error).toBeUndefined();
  });

  it('không đặt SMS_DRY_RUN vẫn hợp lệ (mặc định gửi thật)', () => {
    const { error } = envValidationSchema.validate(CO_BAN);
    expect(error).toBeUndefined();
  });

  it.each(['yes', '1', 'on'])(
    'từ chối SMS_DRY_RUN=%p ngay lúc khởi động (gõ nhầm tưởng đã tắt SMS)',
    (v) => {
      const { error } = envValidationSchema.validate({
        ...CO_BAN,
        SMS_DRY_RUN: v,
      });
      expect(error?.message).toContain('SMS_DRY_RUN');
    },
  );
});

describe('envValidationSchema — TRUST_PROXY_HOPS', () => {
  it('không đặt → mặc định 0 (máy dev, không có proxy)', () => {
    const kq = envValidationSchema.validate(CO_BAN);
    expect(kq.error).toBeUndefined();
    expect((kq.value as { TRUST_PROXY_HOPS: number }).TRUST_PROXY_HOPS).toBe(0);
  });

  it('nhận "1" (Render) và đổi thành số', () => {
    const kq = envValidationSchema.validate({
      ...CO_BAN,
      TRUST_PROXY_HOPS: '1',
    });
    expect(kq.error).toBeUndefined();
    expect((kq.value as { TRUST_PROXY_HOPS: number }).TRUST_PROXY_HOPS).toBe(1);
  });

  it.each(['true', '-1', '1.5', '99'])(
    'từ chối TRUST_PROXY_HOPS=%p lúc khởi động',
    (v) => {
      const { error } = envValidationSchema.validate({
        ...CO_BAN,
        TRUST_PROXY_HOPS: v,
      });
      expect(error).toBeDefined();
    },
  );
});

describe('envValidationSchema — bộ phát hiện ảnh AI', () => {
  it('không cấu hình gì vẫn hợp lệ (chỉ quét metadata)', () => {
    expect(envValidationSchema.validate(CO_BAN).error).toBeUndefined();
  });

  it('chấp nhận URL http(s), khoá và ngưỡng hợp lệ; cho phép để trống', () => {
    const { error } = envValidationSchema.validate({
      ...CO_BAN,
      AI_IMAGE_DETECTOR_URL: 'https://detector.example/score',
      AI_IMAGE_DETECTOR_KEY: 'khoa',
      AI_IMAGE_DETECTOR_THRESHOLD: '0.8',
    });
    expect(error).toBeUndefined();
    expect(
      envValidationSchema.validate({
        ...CO_BAN,
        AI_IMAGE_DETECTOR_URL: '',
        AI_IMAGE_DETECTOR_KEY: '',
        AI_IMAGE_DETECTOR_THRESHOLD: '',
      }).error,
    ).toBeUndefined();
  });

  it.each(['không-phải-url', 'ftp://detector.example/score'])(
    'từ chối AI_IMAGE_DETECTOR_URL=%p ngay lúc khởi động',
    (v) => {
      const { error } = envValidationSchema.validate({
        ...CO_BAN,
        AI_IMAGE_DETECTOR_URL: v,
      });
      expect(error).toBeDefined();
    },
  );

  it.each(['1.5', '-0.1', 'cao'])(
    'từ chối ngưỡng AI_IMAGE_DETECTOR_THRESHOLD=%p (phải là số trong 0..1)',
    (v) => {
      const { error } = envValidationSchema.validate({
        ...CO_BAN,
        AI_IMAGE_DETECTOR_THRESHOLD: v,
      });
      expect(error).toBeDefined();
    },
  );
});

describe('envValidationSchema — VALHALLA_ROUTE_URL', () => {
  it.each(['', 'https://valhalla.example.org/route'])(
    'chấp nhận VALHALLA_ROUTE_URL=%p',
    (v) => {
      const { error } = envValidationSchema.validate({
        ...CO_BAN,
        VALHALLA_ROUTE_URL: v,
        VALHALLA_API_KEY: 'k',
      });
      expect(error).toBeUndefined();
    },
  );

  it('không đặt vẫn hợp lệ (xe máy lùi về ORS xấp xỉ)', () => {
    expect(envValidationSchema.validate(CO_BAN).error).toBeUndefined();
  });

  it.each(['http://valhalla.example.org/route', 'không-phải-url'])(
    'từ chối VALHALLA_ROUTE_URL=%p (chỉ nhận https vì key đi theo request)',
    (v) => {
      const { error } = envValidationSchema.validate({
        ...CO_BAN,
        VALHALLA_ROUTE_URL: v,
      });
      expect(error?.message).toContain('VALHALLA_ROUTE_URL');
    },
  );
});
