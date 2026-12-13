import {
  DEFAULT_SEVERITY,
  TRIAGE_GROUPS,
  computeSeverity,
  defaultSeverity,
  triageGroupOf,
  unknownTriageItems,
} from './sos-triage';
import type { SosType } from './sos-triage';

// Mỗi test ứng với 1 dòng của bảng trong docs/phan-loai-muc-do-sos.md mục 5.
describe('sos-triage — mức độ khẩn cấp SOS', () => {
  describe('cấp mặc định theo loại (bỏ qua câu hỏi)', () => {
    it.each<[SosType, number]>([
      ['drowning', 4],
      ['fire', 4],
      ['landslide', 4],
      ['flood', 3],
      ['medical', 3],
      ['accident', 3],
      ['adventure', 2],
      ['lost', 2],
      ['agricultural', 1],
      ['other', 1],
    ])('%s → cấp %i', (type, level) => {
      expect(defaultSeverity(type)).toBe(level);
      expect(computeSeverity({ type, items: [] })).toBe(level);
    });

    it('có đủ cấp mặc định cho cả 10 loại', () => {
      expect(Object.keys(DEFAULT_SEVERITY)).toHaveLength(10);
    });
  });

  describe('5.1 đuối nước', () => {
    it('đã lên bờ, tỉnh, thở bình thường → 3, không thấp hơn', () => {
      expect(computeSeverity({ type: 'drowning', items: ['da_len_bo'] })).toBe(
        3,
      );
    });
  });

  describe('5.2 cháy nhà, công trình', () => {
    const chay = (items: string[]) =>
      computeSeverity({ type: 'fire', fireLocation: 'building', items });
    it('mắc kẹt → 4', () => expect(chay(['mac_ket'])).toBe(4));
    it('bỏng / ngạt khói → 3', () => expect(chay(['bong_ngat'])).toBe(3));
    it('lan sang nhà bên → 3', () => expect(chay(['lan_nha_ben'])).toBe(3));
    it('cháy nhỏ, mọi người an toàn → 2', () =>
      expect(chay(['chay_nho_an_toan'])).toBe(2));
    it('đã tắt → 1', () => expect(chay(['da_tat'])).toBe(1));
    it('cấp cao nhất thắng: đã tắt + có người bỏng → 3', () =>
      expect(chay(['da_tat', 'bong_ngat'])).toBe(3));
  });

  describe('5.3 cháy rừng', () => {
    const rung = (items: string[]) =>
      computeSeverity({ type: 'fire', fireLocation: 'forest', items });
    it('mặc định 3 khi chỉ chọn "rừng"', () => expect(rung([])).toBe(3));
    it('mắc kẹt → 4', () => expect(rung(['mac_ket'])).toBe(4));
    it('tiến về khu dân cư → 4', () =>
      expect(rung(['tien_ve_khu_dan_cu'])).toBe(4));
    it('lan nhanh → 3', () => expect(rung(['lan_nhanh'])).toBe(3));
    it('nhỏ, xa dân → 2', () => expect(rung(['chay_nho_xa_dan'])).toBe(2));
  });

  describe('5.4 sạt lở', () => {
    const sat = (items: string[]) =>
      computeSeverity({ type: 'landslide', items });
    it('vùi lấp → 4', () => expect(sat(['vui_lap'])).toBe(4));
    it('nhà sập / mắc kẹt → 3', () => expect(sat(['nha_sap_mac_ket'])).toBe(3));
    it('chỉ chặn đường → 1', () => expect(sat(['chi_chan_duong'])).toBe(1));
    it('đang sạt tiếp → +1', () =>
      expect(sat(['nha_sap_mac_ket', 'dang_sat_tiep'])).toBe(4));
    it('+1 không vượt cấp 4', () =>
      expect(sat(['vui_lap', 'dang_sat_tiep'])).toBe(4));
    it('chỉ chọn câu +1 → cộng vào cấp mặc định', () =>
      expect(sat(['dang_sat_tiep'])).toBe(4));
  });

  describe('5.5 lũ lụt', () => {
    const lu = (items: string[]) => computeSeverity({ type: 'flood', items });
    it('đang ở dưới nước → 4', () => expect(lu(['duoi_nuoc'])).toBe(4));
    it('không lên được chỗ cao → 4', () =>
      expect(lu(['khong_len_cao'])).toBe(4));
    it('cần di dời người già, trẻ nhỏ → 3', () =>
      expect(lu(['can_di_doi'])).toBe(3));
    it('an toàn, chỉ bị cô lập → 2', () =>
      expect(lu(['an_toan_co_lap'])).toBe(2));
  });

  describe('5.6 y tế', () => {
    const yte = (items: string[]) =>
      computeSeverity({ type: 'medical', items });
    it('bất tỉnh → 4', () => expect(yte(['bat_tinh'])).toBe(4));
    it('khó thở → 4', () => expect(yte(['kho_tho'])).toBe(4));
    it('chảy máu nhiều / co giật → 4', () => expect(yte(['chay_mau'])).toBe(4));
    it('không tự đi lại được → 3', () =>
      expect(yte(['khong_di_duoc'])).toBe(3));
    it('tự đi lại được → 2', () => expect(yte(['tu_di_duoc'])).toBe(2));
  });

  describe('5.7 tai nạn, tai nạn dã ngoại', () => {
    it('dùng câu hỏi y tế', () => {
      expect(computeSeverity({ type: 'accident', items: ['bat_tinh'] })).toBe(
        4,
      );
      expect(
        computeSeverity({ type: 'adventure', items: ['tu_di_duoc'] }),
      ).toBe(2);
    });
    it('kẹt trong xe / dưới vật nặng → 3', () =>
      expect(computeSeverity({ type: 'adventure', items: ['bi_ket'] })).toBe(
        3,
      ));
    it('khó tiếp cận → +1', () =>
      expect(
        computeSeverity({
          type: 'adventure',
          items: ['tu_di_duoc', 'kho_tiep_can'],
        }),
      ).toBe(3));
  });

  describe('5.8 lạc, mất tích', () => {
    const lac = (items: string[]) => computeSeverity({ type: 'lost', items });
    it('trẻ nhỏ, người già, người bệnh → 3', () =>
      expect(lac(['nguoi_yeu'])).toBe(3));
    it('trời tối + gần vực → cộng dồn, tối đa 4', () =>
      expect(lac(['nguoi_yeu', 'troi_toi', 'gan_vuc_suoi'])).toBe(4));
    it('người lớn khoẻ, an toàn → 2', () => expect(lac(['an_toan'])).toBe(2));
    it('chỉ trời tối → mặc định 2 + 1 = 3', () =>
      expect(lac(['troi_toi'])).toBe(3));
  });

  describe('5.9 nông nghiệp, khác', () => {
    it('có người bị thương → theo câu hỏi y tế', () =>
      expect(
        computeSeverity({ type: 'agricultural', items: ['khong_di_duoc'] }),
      ).toBe(3));
    it('chỉ thiệt hại tài sản → 1', () =>
      expect(computeSeverity({ type: 'other', items: ['chi_tai_san'] })).toBe(
        1,
      ));
  });

  describe('5.10 số người', () => {
    it('từ 3 người trở lên → +1', () => {
      expect(
        computeSeverity({
          type: 'medical',
          items: ['tu_di_duoc'],
          peopleCount: 3,
        }),
      ).toBe(3);
      expect(
        computeSeverity({
          type: 'medical',
          items: ['tu_di_duoc'],
          peopleCount: 2,
        }),
      ).toBe(2);
    });
    it('không vượt cấp 4', () =>
      expect(
        computeSeverity({ type: 'drowning', items: [], peopleCount: 10 }),
      ).toBe(4));
  });

  describe('nhóm câu hỏi', () => {
    it('cháy chưa chọn nơi cháy → dùng câu hỏi cháy nhà', () =>
      expect(triageGroupOf('fire')).toBe('fire_building'));
    it('cháy rừng → nhóm riêng', () =>
      expect(triageGroupOf('fire', 'forest')).toBe('fire_forest'));
    it('fireLocation bị bỏ qua với loại không phải cháy', () =>
      expect(triageGroupOf('flood', 'forest')).toBe('flood'));
    it('mã câu hỏi không trùng nhau trong cùng nhóm', () => {
      for (const group of Object.values(TRIAGE_GROUPS)) {
        const ids = group.items.map((i) => i.id);
        expect(new Set(ids).size).toBe(ids.length);
      }
    });
  });

  describe('unknownTriageItems', () => {
    it('trả mã không thuộc nhóm câu hỏi của loại', () => {
      expect(
        unknownTriageItems('flood', undefined, ['duoi_nuoc', 'mac_ket']),
      ).toEqual(['mac_ket']);
    });
    it('rỗng khi mọi mã hợp lệ', () => {
      expect(
        unknownTriageItems('fire', 'forest', ['mac_ket', 'lan_nhanh']),
      ).toEqual([]);
    });
  });
});
