import { vietnameseInstruction } from './vietnamese-instructions';

// Valhalla KHÔNG hỗ trợ tiếng Việt (directions_options.language không có vi-VN, tag lạ rơi về en-US — đã đối
// chiếu danh sách ngôn ngữ trong tài liệu API) nên chỉ dẫn rẽ tự sinh từ `type` của bước rẽ + tên đường.
// Giọng đọc của app là tiếng Việt: tiếng Anh sẽ bị đọc sai hoàn toàn.

describe('vietnameseInstruction', () => {
  it.each([
    [1, 'Bắt đầu đi'],
    [4, 'Đã đến nơi'],
    [5, 'Đã đến nơi, điểm đến ở bên phải'],
    [6, 'Đã đến nơi, điểm đến ở bên trái'],
    [8, 'Đi thẳng'],
    [9, 'Rẽ nhẹ sang phải'],
    [10, 'Rẽ phải'],
    [11, 'Rẽ gấp sang phải'],
    [12, 'Quay đầu xe'],
    [13, 'Quay đầu xe'],
    [14, 'Rẽ gấp sang trái'],
    [15, 'Rẽ trái'],
    [16, 'Rẽ nhẹ sang trái'],
    [20, 'Đi theo lối ra bên phải'],
    [21, 'Đi theo lối ra bên trái'],
    [22, 'Giữ hướng đi thẳng'],
    [23, 'Đi sát bên phải'],
    [24, 'Đi sát bên trái'],
    [25, 'Nhập làn'],
    [26, 'Vào vòng xuyến'],
    [27, 'Ra khỏi vòng xuyến'],
    [37, 'Nhập làn bên phải'],
    [38, 'Nhập làn bên trái'],
  ])('type %i, không tên đường → "%s"', (type, text) => {
    expect(vietnameseInstruction({ type })).toBe(text);
  });

  it('rẽ kèm tên đường → "vào <tên>" (tên OSM đã có sẵn chữ Đường/Quốc lộ nên không thêm chữ "đường")', () => {
    expect(
      vietnameseInstruction({ type: 10, street_names: ['Đường Trần Phú'] }),
    ).toBe('Rẽ phải vào Đường Trần Phú');
    expect(
      vietnameseInstruction({ type: 15, street_names: ['Quốc lộ 20'] }),
    ).toBe('Rẽ trái vào Quốc lộ 20');
  });

  it('bắt đầu / đi thẳng / tiếp tục kèm tên đường → "trên <tên>"', () => {
    expect(
      vietnameseInstruction({ type: 1, street_names: ['Đường Hai Bà Trưng'] }),
    ).toBe('Bắt đầu đi trên Đường Hai Bà Trưng');
    expect(
      vietnameseInstruction({ type: 8, street_names: ['Quốc lộ 20'] }),
    ).toBe('Đi thẳng trên Quốc lộ 20');
    expect(
      vietnameseInstruction({ type: 7, street_names: ['Quốc lộ 27'] }),
    ).toBe('Tiếp tục đi trên Quốc lộ 27');
  });

  it('đích đến không kèm tên đường (không ai đọc "đã đến nơi trên Đường X")', () => {
    expect(
      vietnameseInstruction({ type: 4, street_names: ['Đường Trần Phú'] }),
    ).toBe('Đã đến nơi');
  });

  it('không có street_names thì lấy begin_street_names; tên rỗng/khoảng trắng bị bỏ qua', () => {
    expect(
      vietnameseInstruction({ type: 10, begin_street_names: ['Hẻm 12'] }),
    ).toBe('Rẽ phải vào Hẻm 12');
    expect(vietnameseInstruction({ type: 10, street_names: ['  ', ''] })).toBe(
      'Rẽ phải',
    );
  });

  it('vòng xuyến có số lối ra → "đi theo lối ra thứ N"', () => {
    expect(vietnameseInstruction({ type: 26, roundabout_exit_count: 2 })).toBe(
      'Vào vòng xuyến, đi theo lối ra thứ 2',
    );
  });

  it('type lạ / ngoài bảng (transit, 0, âm, NaN) → câu trung tính, KHÔNG BAO GIỜ rỗng hay chứa "undefined"', () => {
    for (const type of [0, 30, 36, 99, -1, Number.NaN]) {
      const text = vietnameseInstruction({ type });
      expect(text).toBe('Tiếp tục đi');
    }
  });

  it('chỉ lấy tên đầu tiên, cắt tên quá dài (không để chuỗi tuỳ ý dài vào giọng đọc)', () => {
    const dai = 'A'.repeat(300);
    const text = vietnameseInstruction({
      type: 10,
      street_names: [dai, 'Tên thứ hai'],
    });
    expect(text.startsWith('Rẽ phải vào AAAA')).toBe(true);
    expect(text).not.toContain('Tên thứ hai');
    expect(text.length).toBeLessThan(140);
  });
});
