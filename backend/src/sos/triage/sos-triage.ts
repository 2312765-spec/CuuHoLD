// Phân loại mức độ khẩn cấp của SOS, cấp 1–4 — cài đặt đúng bảng ở docs/phan-loai-muc-do-sos.md
// mục 4–5 (CLAUDE.md Mục 15.37). Hàm thuần, không phụ thuộc NestJS/TypeORM: frontend có bản sao
// danh sách câu hỏi (frontend/src/constants/sosPhanLoai.ts) và test bên đó import thẳng file này
// để khoá hai bên trùng khít — SỬA Ở ĐÂY THÌ SỬA CẢ BẢN FRONTEND.
//
// Cách tính: nạn nhân tích các câu đúng với tình huống.
//   - Câu có `level`: cấp = cao nhất trong các câu đã tích. Không tích câu nào loại này → cấp mặc định.
//   - Câu có `plus`: cộng thêm 1 cấp sau bước trên.
//   - Từ 3 người cần cứu trở lên: cộng thêm 1 cấp.
//   - Không bao giờ vượt cấp 4.

// Khai báo lại (không import từ sos.entity) để file này không kéo theo typeorm khi frontend import.
export type SosType =
  | 'flood'
  | 'landslide'
  | 'accident'
  | 'medical'
  | 'fire'
  | 'lost'
  | 'drowning'
  | 'agricultural'
  | 'adventure'
  | 'other';

export type SosSeverity = 1 | 2 | 3 | 4;
export type SeveritySource = 'default' | 'triage' | 'commander';
export type FireLocation = 'building' | 'forest';

export const SEVERITY_SOURCES: readonly SeveritySource[] = [
  'default',
  'triage',
  'commander',
];
export const FIRE_LOCATIONS: readonly FireLocation[] = ['building', 'forest'];

export type TriageGroupKey =
  Exclude<SosType, 'fire'> | 'fire_building' | 'fire_forest';

export interface TriageItem {
  id: string;
  label: string;
  level?: SosSeverity;
  plus?: true;
}

export interface TriageGroup {
  defaultLevel: SosSeverity;
  items: readonly TriageItem[];
}

export interface TriageInput {
  type: SosType;
  fireLocation?: FireLocation;
  items: readonly string[];
  peopleCount?: number;
}

// Cấp mặc định = cấp của bảng cũ (frontend/src/constants/sosMucDo.ts), nên SOS không trả lời câu
// hỏi xếp y như trước — không ca nào bị hạ cấp chỉ vì nạn nhân bỏ qua.
export const DEFAULT_SEVERITY: Record<SosType, SosSeverity> = {
  drowning: 4,
  fire: 4,
  landslide: 4,
  flood: 3,
  medical: 3,
  accident: 3,
  adventure: 2,
  lost: 2,
  agricultural: 1,
  other: 1,
};

export const PEOPLE_COUNT_PLUS_THRESHOLD = 3;

// Dấu hiệu tổng đài 115/113 hỏi và các thông số START mà người không chuyên trả lời được.
const MEDICAL_ITEMS: readonly TriageItem[] = [
  {
    id: 'bat_tinh',
    label: 'Người bị nạn bất tỉnh, không trả lời được',
    level: 4,
  },
  { id: 'kho_tho', label: 'Không thở hoặc thở rất khó', level: 4 },
  {
    id: 'chay_mau',
    label: 'Chảy máu nhiều không cầm được, hoặc co giật',
    level: 4,
  },
  {
    id: 'khong_di_duoc',
    label: 'Tỉnh táo nhưng không tự đi lại được (gãy xương, đau dữ dội)',
    level: 3,
  },
  { id: 'tu_di_duoc', label: 'Tỉnh táo và tự đi lại được', level: 2 },
];

const ACCIDENT_ITEMS: readonly TriageItem[] = [
  ...MEDICAL_ITEMS,
  {
    id: 'bi_ket',
    label: 'Có người bị kẹt trong xe hoặc dưới vật nặng',
    level: 3,
  },
  {
    id: 'kho_tiep_can',
    label: 'Nơi xảy ra khó tiếp cận (vực, suối, rừng sâu)',
    plus: true,
  },
];

export const TRIAGE_GROUPS: Record<TriageGroupKey, TriageGroup> = {
  drowning: {
    defaultLevel: 4,
    items: [
      {
        id: 'da_len_bo',
        label: 'Người đó đã được đưa lên bờ, tỉnh táo và thở bình thường',
        level: 3,
      },
    ],
  },
  fire_building: {
    defaultLevel: 4,
    items: [
      { id: 'mac_ket', label: 'Có người còn mắc kẹt bên trong', level: 4 },
      { id: 'bong_ngat', label: 'Có người bị bỏng hoặc ngạt khói', level: 3 },
      { id: 'lan_nha_ben', label: 'Lửa đang lan sang nhà bên cạnh', level: 3 },
      {
        id: 'chay_nho_an_toan',
        label: 'Đám cháy nhỏ, mọi người đã ra ngoài an toàn',
        level: 2,
      },
      { id: 'da_tat', label: 'Lửa đã tắt, chỉ cần kiểm tra', level: 1 },
    ],
  },
  fire_forest: {
    defaultLevel: 3,
    items: [
      {
        id: 'mac_ket',
        label: 'Có người mắc kẹt trong hoặc gần đám cháy',
        level: 4,
      },
      {
        id: 'tien_ve_khu_dan_cu',
        label: 'Lửa đang tiến về phía nhà dân, khu dân cư',
        level: 4,
      },
      { id: 'lan_nhanh', label: 'Đám cháy đang lan rộng nhanh', level: 3 },
      { id: 'chay_nho_xa_dan', label: 'Đám cháy nhỏ, xa khu dân cư', level: 2 },
    ],
  },
  landslide: {
    defaultLevel: 4,
    items: [
      { id: 'vui_lap', label: 'Có người bị vùi lấp', level: 4 },
      {
        id: 'nha_sap_mac_ket',
        label: 'Nhà bị sập, hư hỏng, hoặc có người mắc kẹt, bị cô lập',
        level: 3,
      },
      {
        id: 'dang_sat_tiep',
        label: 'Đất đá vẫn đang tiếp tục sạt, có vết nứt mới',
        plus: true,
      },
      {
        id: 'chi_chan_duong',
        label: 'Chỉ chặn đường, không ai gặp nguy hiểm',
        level: 1,
      },
    ],
  },
  flood: {
    defaultLevel: 3,
    items: [
      {
        id: 'duoi_nuoc',
        label: 'Có người đang ở dưới nước hoặc bị nước cuốn',
        level: 4,
      },
      {
        id: 'khong_len_cao',
        label: 'Nước đang dâng và không lên được chỗ cao hơn',
        level: 4,
      },
      {
        id: 'can_di_doi',
        label: 'Có người già, trẻ nhỏ, người bệnh cần di dời',
        level: 3,
      },
      {
        id: 'an_toan_co_lap',
        label:
          'Đang ở chỗ cao an toàn, chỉ bị cô lập, cần lương thực, nước uống',
        level: 2,
      },
    ],
  },
  medical: { defaultLevel: 3, items: MEDICAL_ITEMS },
  accident: { defaultLevel: 3, items: ACCIDENT_ITEMS },
  adventure: { defaultLevel: 2, items: ACCIDENT_ITEMS },
  lost: {
    defaultLevel: 2,
    items: [
      {
        id: 'nguoi_yeu',
        label: 'Có trẻ nhỏ, người già, người bệnh hoặc người bị thương',
        level: 3,
      },
      { id: 'troi_toi', label: 'Trời sắp tối, mưa lớn hoặc rét', plus: true },
      {
        id: 'gan_vuc_suoi',
        label: 'Đang ở gần vực, suối, khu vực nguy hiểm',
        plus: true,
      },
      {
        id: 'an_toan',
        label: 'Người lớn khoẻ mạnh, đang an toàn, còn pin điện thoại',
        level: 2,
      },
    ],
  },
  agricultural: {
    defaultLevel: 1,
    items: [
      ...MEDICAL_ITEMS,
      {
        id: 'chi_tai_san',
        label: 'Chỉ thiệt hại cây trồng, vật nuôi, tài sản',
        level: 1,
      },
    ],
  },
  other: {
    defaultLevel: 1,
    items: [
      ...MEDICAL_ITEMS,
      {
        id: 'chi_tai_san',
        label: 'Chỉ thiệt hại tài sản, không ai bị thương',
        level: 1,
      },
    ],
  },
};

export function defaultSeverity(type: SosType): SosSeverity {
  return DEFAULT_SEVERITY[type] ?? 1;
}

export function triageGroupOf(
  type: SosType,
  fireLocation?: FireLocation,
): TriageGroupKey {
  if (type !== 'fire') return type;
  return fireLocation === 'forest' ? 'fire_forest' : 'fire_building';
}

// Mã câu hỏi không thuộc nhóm của loại sự cố này — service trả 400 nếu có.
export function unknownTriageItems(
  type: SosType,
  fireLocation: FireLocation | undefined,
  items: readonly string[],
): string[] {
  const known = new Set(
    TRIAGE_GROUPS[triageGroupOf(type, fireLocation)].items.map((i) => i.id),
  );
  return items.filter((id) => !known.has(id));
}

function capSeverity(n: number): SosSeverity {
  return Math.min(4, Math.max(1, n)) as SosSeverity;
}

export function computeSeverity(input: TriageInput): SosSeverity {
  const group = TRIAGE_GROUPS[triageGroupOf(input.type, input.fireLocation)];
  // Cháy chưa chọn nơi cháy: giữ cấp mặc định của loại (4), không lấy cấp của nhóm.
  const base =
    input.type === 'fire' && !input.fireLocation
      ? defaultSeverity('fire')
      : group.defaultLevel;
  const chosen = new Set(input.items);
  const picked = group.items.filter((i) => chosen.has(i.id));

  const levels = picked
    .map((i) => i.level)
    .filter((l): l is SosSeverity => l !== undefined);
  let level = levels.length > 0 ? Math.max(...levels) : base;
  level += picked.filter((i) => i.plus).length;
  if ((input.peopleCount ?? 0) >= PEOPLE_COUNT_PLUS_THRESHOLD) level += 1;
  return capSeverity(level);
}
