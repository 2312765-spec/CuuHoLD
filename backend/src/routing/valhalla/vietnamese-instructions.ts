// Chỉ dẫn rẽ tiếng Việt cho tuyến do Valhalla trả về.
//
// Valhalla KHÔNG hỗ trợ tiếng Việt: `directions_options.language` không có vi-VN, tag lạ bị rơi về en-US (đối chiếu
// danh sách "supported language tags" trong tài liệu API). Giọng đọc của app (Web Speech API, tiếng Việt) đọc tiếng
// Anh sẽ sai hoàn toàn, nên câu được tự sinh từ `type` của bước rẽ (bảng kManeuver trong tài liệu) + tên đường.

export interface ValhallaManeuverLike {
  type: number;
  street_names?: string[];
  begin_street_names?: string[];
  roundabout_exit_count?: number;
}

const MAX_STREET_NAME_LENGTH = 80;

// Nhóm "rẽ": ghép "vào <tên đường>". (Tên OSM tiếng Việt đã có sẵn chữ Đường/Phố/Quốc lộ nên không thêm chữ "đường".)
const TURN_TEXT: Record<number, string> = {
  9: 'Rẽ nhẹ sang phải',
  10: 'Rẽ phải',
  11: 'Rẽ gấp sang phải',
  12: 'Quay đầu xe',
  13: 'Quay đầu xe',
  14: 'Rẽ gấp sang trái',
  15: 'Rẽ trái',
  16: 'Rẽ nhẹ sang trái',
  17: 'Đi thẳng vào đường dẫn',
  18: 'Rẽ phải vào đường dẫn',
  19: 'Rẽ trái vào đường dẫn',
  20: 'Đi theo lối ra bên phải',
  21: 'Đi theo lối ra bên trái',
  22: 'Giữ hướng đi thẳng',
  23: 'Đi sát bên phải',
  24: 'Đi sát bên trái',
  25: 'Nhập làn',
  26: 'Vào vòng xuyến',
  27: 'Ra khỏi vòng xuyến',
  28: 'Lên phà',
  29: 'Xuống phà',
  37: 'Nhập làn bên phải',
  38: 'Nhập làn bên trái',
};

// Nhóm "đi tiếp": ghép "trên <tên đường>".
const CONTINUE_TEXT: Record<number, string> = {
  1: 'Bắt đầu đi',
  2: 'Bắt đầu đi',
  3: 'Bắt đầu đi',
  7: 'Tiếp tục đi',
  8: 'Đi thẳng',
};

// Đích đến: không ghép tên đường.
const DESTINATION_TEXT: Record<number, string> = {
  4: 'Đã đến nơi',
  5: 'Đã đến nơi, điểm đến ở bên phải',
  6: 'Đã đến nơi, điểm đến ở bên trái',
};

const FALLBACK = 'Tiếp tục đi';

function firstStreetName(m: ValhallaManeuverLike): string | null {
  const names = [...(m.street_names ?? []), ...(m.begin_street_names ?? [])];
  for (const n of names) {
    const name = typeof n === 'string' ? n.trim() : '';
    if (name) return name.slice(0, MAX_STREET_NAME_LENGTH);
  }
  return null;
}

export function vietnameseInstruction(m: ValhallaManeuverLike): string {
  const street = firstStreetName(m);

  if (DESTINATION_TEXT[m.type]) return DESTINATION_TEXT[m.type];

  if (CONTINUE_TEXT[m.type]) {
    const base = CONTINUE_TEXT[m.type];
    return street ? `${base} trên ${street}` : base;
  }

  if (TURN_TEXT[m.type]) {
    let base = TURN_TEXT[m.type];
    if (m.type === 26 && Number.isInteger(m.roundabout_exit_count)) {
      base = `${base}, đi theo lối ra thứ ${m.roundabout_exit_count}`;
    }
    // Quay đầu / vòng xuyến / nhập làn không đi kèm "vào <tên>" tự nhiên bằng rẽ — chỉ ghép khi là bước rẽ thật.
    const ghepTen =
      (m.type >= 9 && m.type <= 11) || (m.type >= 14 && m.type <= 16);
    return street && ghepTen ? `${base} vào ${street}` : base;
  }

  return FALLBACK;
}
