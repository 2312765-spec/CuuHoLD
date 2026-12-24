// Giải mã "encoded polyline" (thuật toán Google) — Valhalla mã hoá `shape` với 6 chữ số thập phân (precision 6),
// KHÁC Google Maps (precision 5). Trả [lat, lng] — đúng chiều Leaflet và mọi nơi khác của app cần.
export function decodePolyline(
  encoded: string,
  precision = 6,
): [number, number][] {
  const factor = 10 ** precision;
  const points: [number, number][] = [];
  let index = 0;
  let lat = 0;
  let lng = 0;

  // Đọc 1 số nguyên có dấu; null nếu chuỗi bị cụt giữa chừng (không bao giờ trả NaN).
  const readValue = (): number | null => {
    let result = 0;
    let shift = 0;
    for (;;) {
      if (index >= encoded.length) return null;
      const byte = encoded.charCodeAt(index++) - 63;
      result += (byte & 0x1f) * 2 ** shift; // dùng nhân thay vì << để không tràn 32 bit với delta lớn
      shift += 5;
      if (byte < 0x20) break;
    }
    return result % 2 === 1 ? -(result + 1) / 2 : result / 2;
  };

  while (index < encoded.length) {
    const dLat = readValue();
    const dLng = dLat === null ? null : readValue();
    if (dLat === null || dLng === null) break; // phần dở dang ở cuối → bỏ
    lat += dLat;
    lng += dLng;
    points.push([lat / factor, lng / factor]);
  }
  return points;
}
