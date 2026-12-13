import {
  MAX_PHOTOS,
  MIN_PHOTOS,
  angularDistanceDeg,
  distanceMeters,
  evaluateCaptureSet,
  isMobileUserAgent,
  levelFromFlags,
} from './capture-set';
import type { CapturedPhoto } from './capture-set';

const NOW = new Date('2026-12-13T08:00:00.000Z');
const REPORT = { lat: 11.9465, lng: 108.4419 };

// ~0.00009° vĩ độ ≈ 10 m. Dùng để dựng các điểm cách điểm báo cáo vài chục mét.
const M10 = 0.00009;

function photo(over: Partial<CapturedPhoto> = {}): CapturedPhoto {
  return {
    sha256: Math.random().toString(16).slice(2).padEnd(64, '0'),
    capturedAt: new Date(NOW.getTime() - 60_000).toISOString(),
    headingDeg: 0,
    lat: REPORT.lat,
    lng: REPORT.lng,
    accuracyM: 8,
    ...over,
  };
}

// 4 ảnh quay đủ bốn hướng, cùng một chỗ đứng, chụp trong vòng 2 phút — bộ ảnh "chuẩn".
function goodSet(): CapturedPhoto[] {
  return [0, 90, 180, 270].map((h, i) =>
    photo({
      headingDeg: h,
      capturedAt: new Date(NOW.getTime() - (120 - i * 30) * 1000).toISOString(),
    }),
  );
}

describe('hằng số', () => {
  it('yêu cầu tối thiểu 4 ảnh, tối đa 8 ảnh', () => {
    expect(MIN_PHOTOS).toBe(4);
    expect(MAX_PHOTOS).toBe(8);
  });
});

describe('angularDistanceDeg', () => {
  it('lấy cung ngắn nhất, vòng qua 0°/360°', () => {
    expect(angularDistanceDeg(359, 1)).toBe(2);
    expect(angularDistanceDeg(10, 350)).toBe(20);
    expect(angularDistanceDeg(0, 180)).toBe(180);
    expect(angularDistanceDeg(90, 90)).toBe(0);
  });
});

describe('distanceMeters', () => {
  it('khớp haversine: 0.00009° vĩ độ ≈ 10 m', () => {
    const d = distanceMeters(REPORT, {
      lat: REPORT.lat + M10,
      lng: REPORT.lng,
    });
    expect(d).toBeGreaterThan(9);
    expect(d).toBeLessThan(11);
  });
});

describe('isMobileUserAgent', () => {
  it('nhận ra điện thoại Android và iPhone', () => {
    expect(
      isMobileUserAgent(
        'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/126.0 Mobile Safari/537.36',
      ),
    ).toBe(true);
    expect(
      isMobileUserAgent(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148',
      ),
    ).toBe(true);
  });

  it('nhận ra máy tính để bàn', () => {
    expect(
      isMobileUserAgent(
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0 Safari/537.36',
      ),
    ).toBe(false);
  });

  it('không có User-Agent thì trả null (không biết), không suy diễn', () => {
    expect(isMobileUserAgent(undefined)).toBeNull();
    expect(isMobileUserAgent('')).toBeNull();
  });
});

describe('evaluateCaptureSet', () => {
  const run = (
    photos: CapturedPhoto[],
    extra: {
      deviceIsMobile?: boolean | null;
      knownHashes?: ReadonlySet<string>;
    } = {},
  ) =>
    evaluateCaptureSet({
      photos,
      report: REPORT,
      now: NOW,
      deviceIsMobile: extra.deviceIsMobile ?? true,
      knownHashes: extra.knownHashes,
    });

  it('bộ 4 ảnh đủ 4 hướng, cùng chỗ, vừa chụp xong → không có cờ nào', () => {
    expect(run(goodSet()).flags).toEqual([]);
  });

  it('thiếu hướng la bàn ở 1 ảnh → heading_missing, KHÔNG kết luận "trùng góc" vì chưa biết', () => {
    const set = goodSet();
    set[2] = { ...set[2], headingDeg: null };
    const { flags } = run(set);
    expect(flags).toContain('heading_missing');
    expect(flags).not.toContain('views_not_distinct');
  });

  it('4 ảnh gần như cùng một hướng và cùng chỗ → views_not_distinct', () => {
    const set = [0, 5, 12, 20].map((h) => photo({ headingDeg: h }));
    expect(run(set).flags).toContain('views_not_distinct');
  });

  it('cùng hướng nhưng đứng ở các chỗ cách nhau ≥ 10 m vẫn là các góc nhìn khác nhau', () => {
    const set = [0, 1, 2, 3].map((i) =>
      photo({ headingDeg: 40, lat: REPORT.lat + i * 2 * M10 }),
    );
    expect(run(set).flags).not.toContain('views_not_distinct');
  });

  it('hướng 359° và 1° chỉ lệch 2° nên là cùng một góc nhìn', () => {
    const set = [
      photo({ headingDeg: 359 }),
      photo({ headingDeg: 1 }),
      photo({ headingDeg: 120 }),
      photo({ headingDeg: 240 }),
    ];
    // chỉ còn 3 góc nhìn khác nhau trong 4 ảnh
    expect(run(set).flags).toContain('views_not_distinct');
  });

  it('thiếu GPS lúc chụp → gps_missing', () => {
    const set = goodSet();
    set[1] = { ...set[1], lat: null, lng: null, accuracyM: null };
    expect(run(set).flags).toContain('gps_missing');
  });

  it('một ảnh chụp cách vị trí báo cáo > 300 m → gps_far_from_report', () => {
    const set = goodSet();
    set[3] = { ...set[3], lat: REPORT.lat + 40 * M10 }; // ≈ 400 m
    expect(run(set).flags).toContain('gps_far_from_report');
  });

  it('cách vị trí báo cáo ~100 m (sai số GPS ngoài trời) vẫn chấp nhận', () => {
    const set = goodSet();
    set[3] = { ...set[3], lat: REPORT.lat + 10 * M10 }; // ≈ 100 m
    expect(run(set).flags).not.toContain('gps_far_from_report');
  });

  it('thiếu giờ chụp → time_missing', () => {
    const set = goodSet();
    set[0] = { ...set[0], capturedAt: null };
    expect(run(set).flags).toContain('time_missing');
  });

  it('giờ chụp lệch giờ máy chủ > 30 phút (ảnh cũ hoặc đồng hồ máy sai) → time_stale', () => {
    const set = goodSet();
    set[0] = {
      ...set[0],
      capturedAt: new Date(NOW.getTime() - 45 * 60_000).toISOString(),
    };
    expect(run(set).flags).toContain('time_stale');
  });

  it('giờ chụp ở TƯƠNG LAI quá 30 phút cũng là time_stale', () => {
    const set = goodSet();
    set[0] = {
      ...set[0],
      capturedAt: new Date(NOW.getTime() + 45 * 60_000).toISOString(),
    };
    expect(run(set).flags).toContain('time_stale');
  });

  it('các ảnh chụp cách nhau > 10 phút → time_spread', () => {
    const set = goodSet();
    set[0] = {
      ...set[0],
      capturedAt: new Date(NOW.getTime() - 14 * 60_000).toISOString(),
    };
    const { flags } = run(set);
    expect(flags).toContain('time_spread');
    expect(flags).not.toContain('time_stale');
  });

  it('hai ảnh trong cùng bộ giống hệt nhau (cùng mã băm) → duplicate_photo', () => {
    const set = goodSet();
    set[1] = { ...set[1], sha256: set[0].sha256 };
    expect(run(set).flags).toContain('duplicate_photo');
  });

  it('một ảnh đã từng được gửi trong báo cáo khác → reused_photo', () => {
    const set = goodSet();
    const known = new Set([set[2].sha256]);
    expect(run(set, { knownHashes: known }).flags).toContain('reused_photo');
  });

  it('gửi từ máy tính để bàn → desktop_device; không rõ thiết bị thì không gắn cờ', () => {
    expect(run(goodSet(), { deviceIsMobile: false }).flags).toContain(
      'desktop_device',
    );
    expect(run(goodSet(), { deviceIsMobile: null }).flags).not.toContain(
      'desktop_device',
    );
    expect(run(goodSet(), { deviceIsMobile: true }).flags).not.toContain(
      'desktop_device',
    );
  });

  it('mỗi cờ chỉ xuất hiện một lần dù nhiều ảnh cùng vi phạm', () => {
    const set = goodSet().map((p) => ({
      ...p,
      lat: null,
      lng: null,
      accuracyM: null,
    }));
    const { flags } = run(set);
    expect(flags.filter((f) => f === 'gps_missing')).toHaveLength(1);
  });
});

describe('levelFromFlags', () => {
  it('không cờ → ok', () => {
    expect(levelFromFlags([])).toBe('ok');
  });

  it('chỉ có cờ cần lưu ý → warn', () => {
    expect(levelFromFlags(['heading_missing', 'gps_missing'])).toBe('warn');
    expect(levelFromFlags(['desktop_device'])).toBe('warn');
  });

  it('cờ cho thấy khả năng làm giả → risk', () => {
    expect(levelFromFlags(['duplicate_photo'])).toBe('risk');
    expect(levelFromFlags(['reused_photo', 'heading_missing'])).toBe('risk');
    expect(levelFromFlags(['ai_metadata'])).toBe('risk');
    expect(levelFromFlags(['ai_suspected'])).toBe('risk');
  });
});
