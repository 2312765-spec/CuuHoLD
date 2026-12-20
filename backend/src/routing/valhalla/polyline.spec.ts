import { decodePolyline } from './polyline';

// Bộ giải mã polyline của Valhalla (precision 6, KHÁC Google precision 5). Trả [lat, lng] — chiều Leaflet cần.

// Bộ mã hoá viết riêng trong test (thuật toán Google polyline) để vòng tròn mã hoá → giải mã kiểm được
// precision 6; câu trả lời đã biết trước ở test đầu tiên là phép kiểm ĐỘC LẬP với bộ mã hoá này.
function encode(points: [number, number][], precision: number): string {
  const f = 10 ** precision;
  let prevLat = 0;
  let prevLng = 0;
  let out = '';
  const enc = (v: number): string => {
    let n = v < 0 ? ~(v << 1) : v << 1;
    let s = '';
    while (n >= 0x20) {
      s += String.fromCharCode((0x20 | (n & 0x1f)) + 63);
      n >>= 5;
    }
    return s + String.fromCharCode(n + 63);
  };
  for (const [lat, lng] of points) {
    const la = Math.round(lat * f);
    const ln = Math.round(lng * f);
    out += enc(la - prevLat) + enc(ln - prevLng);
    prevLat = la;
    prevLng = ln;
  }
  return out;
}

describe('decodePolyline', () => {
  it('khớp ví dụ chuẩn của Google (precision 5): 3 điểm đã biết trước, thứ tự [lat, lng]', () => {
    // https://developers.google.com/maps/documentation/utilities/polylinealgorithm
    const points = decodePolyline('_p~iF~ps|U_ulLnnqC_mqNvxq`@', 5);

    expect(points).toEqual([
      [38.5, -120.2],
      [40.7, -120.95],
      [43.252, -126.453],
    ]);
  });

  it('mặc định precision 6 (Valhalla): vòng tròn mã hoá → giải mã trả đúng toạ độ Đà Lạt tới 6 chữ số', () => {
    const route: [number, number][] = [
      [11.940419, 108.458313],
      [11.941002, 108.459871],
      [11.938877, 108.461204],
      [11.9365, 108.4439], // nhảy lùi cả lat lẫn lng → delta âm
    ];

    expect(decodePolyline(encode(route, 6))).toEqual(route);
  });

  it('delta lớn (nhảy qua nhiều độ) và toạ độ âm vẫn đúng', () => {
    const route: [number, number][] = [
      [-33.868821, 151.209296],
      [11.94, 108.44],
      [-0.000001, -0.000001],
    ];

    expect(decodePolyline(encode(route, 6))).toEqual(route);
  });

  it('chuỗi rỗng → mảng rỗng', () => {
    expect(decodePolyline('')).toEqual([]);
  });

  it('chuỗi cụt giữa chừng (thiếu nửa cặp toạ độ) → bỏ phần dở dang, không ném lỗi, không trả NaN', () => {
    const full = encode(
      [
        [11.940419, 108.458313],
        [11.941002, 108.459871],
      ],
      6,
    );
    const cut = full.slice(0, full.length - 3);

    const points = decodePolyline(cut);

    expect(points.length).toBeLessThanOrEqual(2);
    expect(points.flat().every(Number.isFinite)).toBe(true);
    expect(points[0]).toEqual([11.940419, 108.458313]);
  });
});
