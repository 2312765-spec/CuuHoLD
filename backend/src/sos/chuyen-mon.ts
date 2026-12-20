import type { SosType } from './sos.entity';

// Chuyên môn (giá trị trong rescue_teams.specialties) cần cho từng loại SOS khi ca ở cấp 4 (nguy
// kịch) — Mục 15.41. Loại không có trong bảng (lạc, dã ngoại, nông nghiệp, khác) thì không lọc.
// Đuối nước dùng 'flood' (đội cứu nạn dưới nước: xuồng, áo phao). 'fire'/'landslide' chưa đội nào
// trong DB demo khai báo → ca đó tự lùi về chọn trong mọi đội như trước.
const CHUYEN_MON_THEO_LOAI: Partial<Record<SosType, string>> = {
  flood: 'flood',
  drowning: 'flood',
  medical: 'medical',
  accident: 'accident',
  fire: 'fire',
  landslide: 'landslide',
};

export function chuyenMonCan(type: SosType): string | null {
  return CHUYEN_MON_THEO_LOAI[type] ?? null;
}
