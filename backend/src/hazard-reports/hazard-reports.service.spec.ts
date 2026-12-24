import { createHash } from 'crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { HazardReportsService } from './hazard-reports.service';
import { GisService } from '../gis/gis.service';
import { HazardsService } from '../hazards/hazards.service';
import { SosGateway } from '../sos/sos.gateway';
import type { User } from '../users/user.entity';

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);

const MOBILE_UA =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/126.0 Mobile Safari/537.36';
const DESKTOP_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0 Safari/537.36';

const user = (over: Partial<User> = {}): User =>
  ({
    id: 'u1',
    role: 'victim',
    name: 'Dân',
    phone: '0900000001',
    ...over,
  }) as User;

const commander = user({ id: 'cmd', role: 'commander', name: 'Chỉ huy' });

const ROW = {
  id: 'r1',
  type: 'landslide',
  description: 'Đá lăn',
  lat: 11.94,
  lng: 108.44,
  accuracy_m: 12,
  location_estimated: false,
  has_image: true,
  photo_count: 4,
  status: 'pending',
  ward_code: '24781',
  created_at: new Date('2026-10-05T00:00:00.000Z'),
  reviewed_at: null,
  review_note: null,
  hazard_id: null,
  duplicate_of: null,
};

const sha = (b: Buffer): string => createHash('sha256').update(b).digest('hex');

// Mỗi ảnh khác nhau 1 byte → khác mã băm (đều là JPEG hợp lệ theo magic bytes).
const jpegN = (n: number): Buffer => Buffer.concat([JPEG, Buffer.from([n])]);
const asUpload = (b: Buffer): { buffer: Buffer; size: number } => ({
  buffer: b,
  size: b.length,
});
const photos4 = (): { buffer: Buffer; size: number }[] =>
  [1, 2, 3, 4].map((n) => asUpload(jpegN(n)));

// 4 ảnh quay đủ bốn hướng, GPS đúng chỗ báo cáo, vừa chụp xong → bộ ảnh "chuẩn", không cờ nào.
const metas4 = (): Record<string, unknown>[] =>
  [0, 90, 180, 270].map((h) => ({
    capturedAt: new Date().toISOString(),
    headingDeg: h,
    lat: 11.94,
    lng: 108.44,
    accuracyM: 8,
  }));

// JPEG có đoạn XMP khai nguồn "do AI tạo" — để thử đường quét metadata trong create().
function jpegAiXmp(): Buffer {
  const payload = Buffer.from(
    'http://ns.adobe.com/xap/1.0/\0http://cv.iptc.org/newscodes/digitalsourcetype/trainedAlgorithmicMedia',
  );
  const len = Buffer.alloc(2);
  len.writeUInt16BE(payload.length + 2);
  return Buffer.concat([
    Buffer.from([0xff, 0xd8, 0xff, 0xe1]),
    len,
    payload,
    Buffer.from([0xff, 0xda, 0x00, 0x02, 0xff, 0xd9]),
  ]);
}

describe('HazardReportsService', () => {
  let ds: { query: jest.Mock; transaction: jest.Mock };
  let gis: { isPointInProvince: jest.Mock };
  let hazards: { create: jest.Mock };
  let gateway: {
    emitHazardReportNew: jest.Mock;
    emitHazardReportReviewed: jest.Mock;
  };
  let detector: { isEnabled: jest.Mock; detect: jest.Mock };
  let service: HazardReportsService;

  beforeEach(() => {
    ds = { query: jest.fn(), transaction: jest.fn() };
    // Giao dịch giả: chạy callback với "manager" dùng chung ds.query để test thấy mọi câu SQL.
    ds.transaction.mockImplementation(
      (cb: (m: { query: jest.Mock }) => Promise<unknown>) =>
        cb({ query: ds.query }),
    );
    gis = { isPointInProvince: jest.fn().mockResolvedValue(true) };
    hazards = { create: jest.fn() };
    gateway = {
      emitHazardReportNew: jest.fn(),
      emitHazardReportReviewed: jest.fn(),
    };
    detector = {
      isEnabled: jest.fn().mockReturnValue(false),
      detect: jest.fn(),
    };
    service = new HazardReportsService(
      ds as unknown as DataSource,
      gis as unknown as GisService,
      hazards as unknown as HazardsService,
      gateway as unknown as SosGateway,
      detector,
      0.7,
    );
  });

  // create() chạy vài truy vấn song song (Promise.all) nên KHÔNG ràng buộc thứ tự gọi: trả lời theo
  // nội dung câu SQL, và truy vấn lạ thì làm test đỏ ngay (thay vì lặng lẽ trả undefined).
  function stubCreateQueries(opts: {
    pendingCount?: number;
    sameSpotCount?: number;
    duplicateOf?: string | null;
    groupReporters?: number;
    nearby?: unknown[];
    knownHashes?: string[];
  }): void {
    ds.query.mockImplementation((sql: string) => {
      if (sql.includes('pending_count')) {
        return Promise.resolve([
          {
            pending_count: opts.pendingCount ?? 0,
            same_spot_count: opts.sameSpotCount ?? 0,
          },
        ]);
      }
      if (sql.includes('sha256 = ANY')) {
        return Promise.resolve(
          (opts.knownHashes ?? []).map((h) => ({ sha256: h })),
        );
      }
      if (sql.includes('INSERT INTO hazard_report_images')) {
        return Promise.resolve([]);
      }
      if (sql.includes('INSERT INTO hazard_reports')) {
        return Promise.resolve([
          { id: 'r1', duplicate_of: opts.duplicateOf ?? null },
        ]);
      }
      if (sql.includes('COUNT(DISTINCT reporter_id)')) {
        return Promise.resolve([{ n: opts.groupReporters ?? 1 }]);
      }
      if (sql.includes('FROM road_hazards h')) {
        return Promise.resolve(opts.nearby ?? []);
      }
      if (sql.includes('FROM hazard_reports r WHERE r.id = $1')) {
        return Promise.resolve([
          { ...ROW, duplicate_of: opts.duplicateOf ?? null },
        ]);
      }
      return Promise.reject(
        new Error('Truy vấn không mong đợi: ' + sql.slice(0, 80)),
      );
    });
  }

  const insertCall = (): [string, unknown[]] =>
    ds.query.mock.calls.find(([sql]: [string]) =>
      sql.includes('INSERT INTO hazard_reports'),
    ) as [string, unknown[]];

  const photosInsertCall = (): [string, unknown[]] =>
    ds.query.mock.calls.find(([sql]: [string]) =>
      sql.includes('INSERT INTO hazard_report_images'),
    ) as [string, unknown[]];

  describe('create', () => {
    const input = () => ({
      type: 'landslide' as const,
      lat: 11.94,
      lng: 108.44,
      photos: photos4(),
      photosMeta: metas4(),
      userAgent: MOBILE_UA,
    });

    it('lưu chờ duyệt: ST_MakePoint(lng, lat), sai số làm tròn, KHÔNG ghi ảnh vào bảng báo cáo; báo ngay cho commander', async () => {
      stubCreateQueries({});

      const res = await service.create(
        { ...input(), description: ' Đá lăn ', accuracyMeters: 12.4 },
        user(),
      );

      expect(res.status).toBe('pending');
      expect(res.merged).toBe(false);
      expect(res.group_reporter_count).toBe(1);
      expect(res.nearby_hazard).toBeNull();
      expect(res.photo_count).toBe(4);

      const [sql, params] = insertCall();
      expect(sql).toContain('ST_MakePoint($4::float8, $5::float8)');
      expect(sql).not.toContain('image_data');
      // [reporter, loại, mô tả, lng, lat, sai số, ước tính, mức xác minh, cờ, bán kính gộp]
      expect(params).toEqual([
        'u1',
        'landslide',
        'Đá lăn',
        108.44,
        11.94,
        12,
        false,
        'ok',
        [],
        100,
      ]);
      expect(gateway.emitHazardReportNew).toHaveBeenCalledWith(
        expect.objectContaining({
          reportId: 'r1',
          mergedIntoReportId: null,
          type: 'landslide',
          reporterName: 'Dân',
          reporterCount: 1,
          createdAt: '2026-10-05T00:00:00.000Z',
        }),
      );
    });

    it('ghi báo cáo và cả 4 ảnh trong MỘT giao dịch (không để lại báo cáo thiếu ảnh)', async () => {
      stubCreateQueries({});
      await service.create(input(), user());
      expect(ds.transaction).toHaveBeenCalledTimes(1);
    });

    it('mỗi ảnh một dòng, đúng thứ tự: vị trí, mime thật, mã băm, giờ chụp, hướng, GPS (lng trước lat), sai số', async () => {
      stubCreateQueries({});
      const body = input();
      await service.create(body, user());

      const [sql, params] = photosInsertCall();
      expect(sql).toContain('ST_MakePoint(');
      // [reportId, rồi 11 tham số mỗi ảnh: vị trí, mime, byte, kích thước, sha256, giờ chụp,
      //  hướng, lng, lat, sai số, tín hiệu AI]
      expect(params).toHaveLength(1 + 4 * 11);
      expect(params[0]).toBe('r1');
      const first = jpegN(1);
      expect(params.slice(1, 12)).toEqual([
        1,
        'image/jpeg',
        first,
        first.length,
        sha(first),
        body.photosMeta[0].capturedAt,
        0,
        108.44,
        11.94,
        8,
        [],
      ]);
      // ảnh thứ 3 quay hướng Nam (180°), vị trí 3
      expect(params[1 + 2 * 11]).toBe(3);
      expect(params[1 + 2 * 11 + 6]).toBe(180);
    });

    it('câu INSERT tự tìm báo cáo chính: CHỜ DUYỆT, chưa bị gộp, CÙNG LOẠI, trong bán kính, cũ nhất', async () => {
      stubCreateQueries({});
      await service.create(input(), user());
      const [sql] = insertCall();
      expect(sql).toContain("p.status = 'pending'");
      expect(sql).toContain('p.duplicate_of IS NULL');
      expect(sql).toContain('p.type = $2::varchar');
      expect(sql).toContain('ST_DWithin');
      expect(sql).toContain('ORDER BY p.created_at ASC');
    });

    it('gộp vào báo cáo chính: báo merged + số người cùng báo, và event trỏ về báo cáo chính', async () => {
      stubCreateQueries({ duplicateOf: 'primary-1', groupReporters: 3 });

      const res = await service.create(input(), user());

      expect(res.merged).toBe(true);
      expect(res.group_reporter_count).toBe(3);
      expect(res.duplicate_of).toBe('primary-1');
      expect(gateway.emitHazardReportNew).toHaveBeenCalledWith(
        expect.objectContaining({
          mergedIntoReportId: 'primary-1',
          reporterCount: 3,
        }),
      );
    });

    it('khu vực đã có cảnh báo đang hoạt động → trả nearby_hazard cho người báo biết', async () => {
      stubCreateQueries({
        nearby: [
          { id: 'h9', type: 'landslide', severity: 'blocked', distance_m: 40 },
        ],
      });
      const res = await service.create(input(), user());
      expect(res.nearby_hazard).toEqual({
        id: 'h9',
        type: 'landslide',
        severity: 'blocked',
        distance_m: 40,
      });
    });

    describe('yêu cầu bộ ảnh — từ chối trước mọi truy vấn DB', () => {
      const expectRejected = async (
        body: Parameters<HazardReportsService['create']>[0],
        message?: RegExp,
      ): Promise<void> => {
        const p = service.create(body, user());
        await expect(p).rejects.toThrow(BadRequestException);
        if (message) await expect(p).rejects.toThrow(message);
        expect(gis.isPointInProvince).not.toHaveBeenCalled();
        expect(ds.query).not.toHaveBeenCalled();
        expect(gateway.emitHazardReportNew).not.toHaveBeenCalled();
      };

      it('KHÔNG có ảnh nào → 400', async () => {
        await expectRejected(
          { type: 'landslide', lat: 11.94, lng: 108.44 },
          /ít nhất 4 ảnh/,
        );
      });

      it('chỉ 3 ảnh → 400 (cần ít nhất 4 góc)', async () => {
        const body = input();
        await expectRejected(
          {
            ...body,
            photos: body.photos.slice(0, 3),
            photosMeta: body.photosMeta.slice(0, 3),
          },
          /ít nhất 4 ảnh/,
        );
      });

      it('quá 8 ảnh → 400', async () => {
        const nhieu = Array.from({ length: 9 }, (_v, i) =>
          asUpload(jpegN(i + 1)),
        );
        await expectRejected(
          {
            ...input(),
            photos: nhieu,
            photosMeta: nhieu.map(() => ({})),
          },
          /Tối đa 8 ảnh/,
        );
      });

      it('số bộ dữ liệu đo không khớp số ảnh → 400', async () => {
        const body = input();
        await expectRejected(
          { ...body, photosMeta: body.photosMeta.slice(0, 3) },
          /không khớp/,
        );
      });

      it('một ảnh không phải ảnh thật dù client khai báo gì (kiểm magic bytes) → 400', async () => {
        const svg = Buffer.from('<svg onload="alert(1)"></svg>');
        const body = input();
        body.photos[2] = asUpload(svg);
        await expectRejected(body);
      });

      it('một ảnh quá 2MB → 400', async () => {
        const body = input();
        body.photos[0] = { buffer: JPEG, size: 3 * 1024 * 1024 };
        await expectRejected(body, /2MB/);
      });
    });

    it('từ chối vị trí ngoài tỉnh Lâm Đồng, KHÔNG ghi gì vào DB', async () => {
      gis.isPointInProvince.mockResolvedValueOnce(false);
      await expect(service.create(input(), user())).rejects.toThrow(
        BadRequestException,
      );
      expect(ds.query).not.toHaveBeenCalled();
    });

    it('cùng người đã báo điểm này (cùng loại, đang chờ duyệt) → 409, không INSERT, không phát event', async () => {
      stubCreateQueries({ sameSpotCount: 1 });
      await expect(service.create(input(), user())).rejects.toThrow(
        ConflictException,
      );
      expect(insertCall()).toBeUndefined();
      expect(gateway.emitHazardReportNew).not.toHaveBeenCalled();
    });

    it('đã có 5 báo cáo chờ duyệt → 409 (chống spam hàng đợi)', async () => {
      stubCreateQueries({ pendingCount: 5 });
      await expect(service.create(input(), user())).rejects.toThrow(
        ConflictException,
      );
      expect(insertCall()).toBeUndefined();
    });

    describe('xác minh bộ ảnh', () => {
      const verification = (): { level: unknown; flags: unknown } => {
        const [, params] = insertCall();
        return { level: params[7], flags: params[8] };
      };

      it('bộ ảnh chuẩn (4 hướng, đúng chỗ, vừa chụp, điện thoại) → ok, không cờ', async () => {
        stubCreateQueries({});
        await service.create(input(), user());
        expect(verification()).toEqual({ level: 'ok', flags: [] });
      });

      it('hỏi DB xem ảnh nào đã từng gửi, theo mã băm của CẢ 4 ảnh', async () => {
        stubCreateQueries({});
        const body = input();
        await service.create(body, user());
        const call = ds.query.mock.calls.find(([sql]: [string]) =>
          sql.includes('sha256 = ANY'),
        ) as [string, unknown[]];
        expect(call[1]).toEqual([body.photos.map((p) => sha(p.buffer))]);
      });

      it('một ảnh đã nằm trong báo cáo KHÁC → reused_photo, mức risk', async () => {
        stubCreateQueries({ knownHashes: [sha(jpegN(2))] });
        await service.create(input(), user());
        const v = verification();
        expect(v.flags).toContain('reused_photo');
        expect(v.level).toBe('risk');
      });

      it('gửi từ máy tính để bàn → desktop_device, mức warn', async () => {
        stubCreateQueries({});
        await service.create({ ...input(), userAgent: DESKTOP_UA }, user());
        expect(verification()).toEqual({
          level: 'warn',
          flags: ['desktop_device'],
        });
      });

      it('không có User-Agent thì không gắn cờ thiết bị', async () => {
        stubCreateQueries({});
        await service.create({ ...input(), userAgent: undefined }, user());
        expect(verification().flags).toEqual([]);
      });

      it('thiếu dữ liệu đo (không la bàn/GPS/giờ) → lưu null và gắn cờ, KHÔNG chặn gửi', async () => {
        stubCreateQueries({});
        const body = input();
        body.photosMeta = body.photosMeta.map(() => ({}));
        await service.create(body, user());

        const v = verification();
        expect(v.level).toBe('warn');
        expect(v.flags).toEqual(
          expect.arrayContaining([
            'heading_missing',
            'gps_missing',
            'time_missing',
          ]),
        );
        const [, params] = photosInsertCall();
        // giờ chụp, hướng, lng, lat, sai số của ảnh đầu đều null
        expect(params.slice(6, 11)).toEqual([null, null, null, null, null]);
      });

      it('ảnh có metadata khai do AI tạo → ai_metadata, mức risk, tín hiệu lưu theo từng ảnh', async () => {
        stubCreateQueries({});
        const body = input();
        body.photos[1] = asUpload(jpegAiXmp());
        await service.create(body, user());

        const v = verification();
        expect(v.flags).toContain('ai_metadata');
        expect(v.level).toBe('risk');
        const [, params] = photosInsertCall();
        expect(params[1 + 1 * 11 + 10]).toEqual(['iptc_ai_source']);
      });

      it('hai ảnh giống hệt nhau trong cùng bộ → duplicate_photo, mức risk', async () => {
        stubCreateQueries({});
        const body = input();
        body.photos[3] = asUpload(jpegN(1));
        await service.create(body, user());
        expect(verification().flags).toContain('duplicate_photo');
        expect(verification().level).toBe('risk');
      });
    });

    describe('chấm điểm AI chạy nền', () => {
      it('chưa cấu hình bộ phát hiện → không gọi gì, báo cáo vẫn tạo bình thường', async () => {
        stubCreateQueries({});
        await service.create(input(), user());
        expect(detector.detect).not.toHaveBeenCalled();
      });

      it('đã cấu hình nhưng dịch vụ treo → create() VẪN trả kết quả, không chờ chấm điểm', async () => {
        detector.isEnabled.mockReturnValue(true);
        detector.detect.mockReturnValue(new Promise(() => undefined));
        stubCreateQueries({});
        const res = await service.create(input(), user());
        expect(res.id).toBe('r1');
      });
    });
  });

  describe('runAiScoring', () => {
    const imgs = [1, 2, 3, 4].map((n) => ({
      position: n,
      data: jpegN(n),
      mime: 'image/jpeg' as const,
    }));

    it('chưa bật → không gọi bộ phát hiện, không đụng DB', async () => {
      await service.runAiScoring('r1', imgs);
      expect(detector.detect).not.toHaveBeenCalled();
      expect(ds.query).not.toHaveBeenCalled();
    });

    it('lưu điểm từng ảnh; có ảnh ≥ ngưỡng → gắn cờ ai_suspected và nâng mức lên risk', async () => {
      detector.isEnabled.mockReturnValue(true);
      detector.detect
        .mockResolvedValueOnce({ score: 0.2, provider: 'http' })
        .mockResolvedValueOnce({ score: 0.91, provider: 'http' })
        .mockResolvedValueOnce({ score: null, provider: 'http' })
        .mockResolvedValueOnce({ score: 0.1, provider: 'http' });
      ds.query.mockResolvedValue(undefined);

      await service.runAiScoring('r1', imgs);

      const [scoreSql, scoreParams] = ds.query.mock.calls[0] as [
        string,
        unknown[],
      ];
      expect(scoreSql).toContain('UPDATE hazard_report_images');
      expect(scoreParams).toEqual([
        'r1',
        [1, 2, 3, 4],
        [0.2, 0.91, null, 0.1],
        ['http', 'http', 'http', 'http'],
      ]);
      const [flagSql, flagParams] = ds.query.mock.calls[1] as [
        string,
        unknown[],
      ];
      expect(flagSql).toContain('UPDATE hazard_reports');
      expect(flagSql).toContain("verification_level = 'risk'");
      expect(flagParams).toEqual(['r1', ['ai_suspected']]);
    });

    it('mọi điểm dưới ngưỡng → chỉ lưu điểm, KHÔNG đổi mức xác minh', async () => {
      detector.isEnabled.mockReturnValue(true);
      detector.detect.mockResolvedValue({ score: 0.3, provider: 'http' });
      ds.query.mockResolvedValue(undefined);

      await service.runAiScoring('r1', imgs);

      expect(ds.query).toHaveBeenCalledTimes(1);
    });

    it('dịch vụ không trả điểm nào (lỗi) → không ghi gì, KHÔNG suy ra ảnh sạch', async () => {
      detector.isEnabled.mockReturnValue(true);
      detector.detect.mockResolvedValue({ score: null, provider: 'http' });

      await service.runAiScoring('r1', imgs);

      expect(ds.query).not.toHaveBeenCalled();
    });

    it('bộ phát hiện hoặc DB ném lỗi → nuốt lỗi, không làm hỏng luồng gọi', async () => {
      detector.isEnabled.mockReturnValue(true);
      detector.detect.mockRejectedValue(new Error('hỏng'));
      await expect(service.runAiScoring('r1', imgs)).resolves.toBeUndefined();
    });
  });

  describe('getPhoto / getImage', () => {
    const row = (over: Record<string, unknown> = {}) => [
      {
        reporter_id: 'u-khac',
        legacy_data: null,
        legacy_mime: null,
        data: JPEG,
        mime: 'image/jpeg',
        ...over,
      },
    ];

    it('commander xem được ảnh của người khác', async () => {
      ds.query.mockResolvedValueOnce(row());
      const img = await service.getPhoto('r1', 2, commander);
      expect(img.mime).toBe('image/jpeg');
      const [sql, params] = ds.query.mock.calls[0] as [string, unknown[]];
      expect(sql).toContain('hazard_report_images');
      expect(params).toEqual(['r1', 2]);
    });

    it('chính người gửi xem được ảnh của mình', async () => {
      ds.query.mockResolvedValueOnce(row({ reporter_id: 'u1' }));
      await expect(service.getPhoto('r1', 1, user())).resolves.toBeDefined();
    });

    it('người khác (không phải commander/chủ báo cáo) bị chặn 403', async () => {
      ds.query.mockResolvedValueOnce(row());
      await expect(service.getPhoto('r1', 1, user())).rejects.toThrow(
        ForbiddenException,
      );
    });

    it('người khác bị chặn 403 ngay cả khi ảnh không tồn tại (không để lộ ảnh có hay không)', async () => {
      ds.query.mockResolvedValueOnce(row({ data: null, mime: null }));
      await expect(service.getPhoto('r1', 7, user())).rejects.toThrow(
        ForbiddenException,
      );
    });

    it('báo cáo không tồn tại → 404', async () => {
      ds.query.mockResolvedValueOnce([]);
      await expect(service.getPhoto('x', 1, commander)).rejects.toThrow(
        NotFoundException,
      );
    });

    it('chủ báo cáo hỏi ảnh không có → 404', async () => {
      ds.query.mockResolvedValueOnce(
        row({ reporter_id: 'u1', data: null, mime: null }),
      );
      await expect(service.getPhoto('r1', 5, user())).rejects.toThrow(
        NotFoundException,
      );
    });

    it('báo cáo cũ (1 ảnh trong image_data): ảnh số 1 lùi về cột cũ', async () => {
      ds.query.mockResolvedValueOnce(
        row({
          data: null,
          mime: null,
          legacy_data: JPEG,
          legacy_mime: 'image/jpeg',
        }),
      );
      const img = await service.getPhoto('r1', 1, commander);
      expect(img.data).toBe(JPEG);
    });

    it('báo cáo cũ: ảnh số 2 KHÔNG được lấy từ cột cũ → 404', async () => {
      ds.query.mockResolvedValueOnce(
        row({
          data: null,
          mime: null,
          legacy_data: JPEG,
          legacy_mime: 'image/jpeg',
        }),
      );
      await expect(service.getPhoto('r1', 2, commander)).rejects.toThrow(
        NotFoundException,
      );
    });

    it('getImage = ảnh số 1 (giữ đường dẫn cũ /:id/image dùng được)', async () => {
      ds.query.mockResolvedValueOnce(row());
      await service.getImage('r1', commander);
      expect((ds.query.mock.calls[0] as [string, unknown[]])[1]).toEqual([
        'r1',
        1,
      ]);
    });
  });

  describe('findForModeration', () => {
    const raw = (over: Record<string, unknown> = {}) => ({
      ...ROW,
      reporter_id: 'u1',
      reporter_name: 'Dân',
      reporter_phone: '0900000001',
      reviewed_by_name: null,
      hazard_severity: null,
      hazard_is_active: null,
      duplicate_count: 0,
      reporter_count: 1,
      verification_level: 'ok',
      verification_flags: [],
      nearby_hazard_id: null,
      nearby_hazard_type: null,
      nearby_hazard_severity: null,
      nearby_hazard_distance_m: null,
      ...over,
    });

    const photoRow = (reportId: string, position: number, over = {}) => ({
      report_id: reportId,
      position,
      heading_deg: 90,
      captured_at: new Date('2026-12-13T08:00:00.000Z'),
      accuracy_m: 8,
      ai_score: null,
      ai_signals: [],
      ...over,
    });

    it('mặc định lấy hàng chờ duyệt, trang đầu 50 dòng; không có dòng nào thì KHÔNG truy vấn báo cáo gộp/ảnh', async () => {
      ds.query.mockResolvedValueOnce([]);
      const res = await service.findForModeration();
      expect(res).toEqual([]);
      expect(ds.query).toHaveBeenCalledTimes(1);
      const [sql, params] = ds.query.mock.calls[0] as [string, unknown[]];
      // [status, limit, offset, biên "ở gần cảnh báo"]
      expect(params).toEqual(['pending', 50, 0, 50]);
      // báo cáo đã gộp bị ẩn khỏi danh sách; chỉ giữ báo cáo chính hoặc báo cáo "mồ côi"
      expect(sql).toContain('r.duplicate_of IS NULL OR pr.status <> r.status');
      // không bao giờ kéo byte ảnh vào danh sách
      expect(sql).not.toMatch(/image_data(?!\s+IS)/);
    });

    it('lịch sử đã duyệt có phân trang (limit/offset) và kèm người duyệt + mức độ cảnh báo', async () => {
      ds.query
        .mockResolvedValueOnce([
          raw({
            status: 'approved',
            reviewed_by_name: 'Chỉ huy',
            hazard_severity: 'caution',
            hazard_is_active: true,
          }),
        ])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([]);

      const res = await service.findForModeration('approved', {
        limit: 20,
        offset: 40,
      });

      expect((ds.query.mock.calls[0] as [string, unknown[]])[1]).toEqual([
        'approved',
        20,
        40,
        50,
      ]);
      expect(res[0].reviewed_by_name).toBe('Chỉ huy');
      expect(res[0].hazard_severity).toBe('caution');
    });

    it('gom nhóm: gắn báo cáo gộp vào đúng báo cáo chính, theo CÙNG trạng thái; đổi cột cảnh báo lân cận thành đối tượng', async () => {
      ds.query
        .mockResolvedValueOnce([
          raw({
            id: 'p1',
            duplicate_count: 2,
            reporter_count: 3,
            nearby_hazard_id: 'h1',
            nearby_hazard_type: 'landslide',
            nearby_hazard_severity: 'blocked',
            nearby_hazard_distance_m: '35',
          }),
          raw({ id: 'p2' }),
        ])
        .mockResolvedValueOnce([
          {
            id: 'f1',
            duplicate_of: 'p1',
            reporter_id: 'u2',
            reporter_name: 'B',
            reporter_phone: '2',
            description: null,
            accuracy_m: 9,
            has_image: true,
            photo_count: 4,
            verification_level: 'ok',
            verification_flags: [],
            created_at: new Date(),
          },
          {
            id: 'f2',
            duplicate_of: 'p1',
            reporter_id: 'u3',
            reporter_name: 'C',
            reporter_phone: '3',
            description: null,
            accuracy_m: 9,
            has_image: true,
            photo_count: 4,
            verification_level: 'ok',
            verification_flags: [],
            created_at: new Date(),
          },
        ])
        .mockResolvedValueOnce([]);

      const res = await service.findForModeration('pending');

      expect(res[0].duplicates.map((d) => d.id)).toEqual(['f1', 'f2']);
      expect(res[0].duplicates[0]).not.toHaveProperty('duplicate_of');
      expect(res[1].duplicates).toEqual([]);
      expect(res[0].nearby_hazard).toEqual({
        id: 'h1',
        type: 'landslide',
        severity: 'blocked',
        distance_m: 35,
      });
      expect(res[1].nearby_hazard).toBeNull();
      const [followerSql, followerParams] = ds.query.mock.calls[1] as [
        string,
        unknown[],
      ];
      expect(followerSql).toContain('ANY($1::uuid[])');
      expect(followerParams).toEqual([['p1', 'p2'], 'pending']);
    });

    it('đính kèm thông tin từng ảnh (hướng, giờ, điểm AI) cho báo cáo chính VÀ báo cáo gộp, một truy vấn duy nhất', async () => {
      ds.query
        .mockResolvedValueOnce([raw({ id: 'p1' })])
        .mockResolvedValueOnce([
          {
            id: 'f1',
            duplicate_of: 'p1',
            reporter_id: 'u2',
            reporter_name: 'B',
            reporter_phone: '2',
            description: null,
            accuracy_m: 9,
            has_image: true,
            photo_count: 1,
            verification_level: 'warn',
            verification_flags: ['heading_missing'],
            created_at: new Date(),
          },
        ])
        .mockResolvedValueOnce([
          photoRow('p1', 2, { heading_deg: 180 }),
          photoRow('p1', 1, {
            heading_deg: 0,
            ai_score: '0.910', // NUMERIC của Postgres về dạng chuỗi
            ai_signals: ['iptc_ai_source'],
          }),
          photoRow('f1', 1, {
            heading_deg: null,
            captured_at: null,
            accuracy_m: null,
          }),
        ]);

      const res = await service.findForModeration('pending');

      const [photoSql, photoParams] = ds.query.mock.calls[2] as [
        string,
        unknown[],
      ];
      expect(photoSql).toContain('FROM hazard_report_images');
      expect(photoSql).not.toMatch(/\bdata\b/); // không kéo byte ảnh
      expect(photoParams).toEqual([['p1', 'f1']]);

      // sắp theo thứ tự chụp, đổi kiểu đúng (số, ISO)
      expect(res[0].photos.map((p) => p.position)).toEqual([1, 2]);
      expect(res[0].photos[0]).toEqual({
        position: 1,
        heading_deg: 0,
        captured_at: '2026-12-13T08:00:00.000Z',
        accuracy_m: 8,
        ai_score: 0.91,
        ai_signals: ['iptc_ai_source'],
      });
      expect(res[0].duplicates[0].photos).toEqual([
        {
          position: 1,
          heading_deg: null,
          captured_at: null,
          accuracy_m: null,
          ai_score: null,
          ai_signals: [],
        },
      ]);
      expect(res[0].duplicates[0].verification).toEqual({
        level: 'warn',
        flags: ['heading_missing'],
      });
    });

    it('trả mức + cờ xác minh gọn thành một đối tượng, không để lộ cột thô', async () => {
      ds.query
        .mockResolvedValueOnce([
          raw({
            id: 'p1',
            verification_level: 'risk',
            verification_flags: ['reused_photo', 'desktop_device'],
          }),
        ])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([photoRow('p1', 1)]);

      const [r] = await service.findForModeration('pending');

      expect(r.verification).toEqual({
        level: 'risk',
        flags: ['reused_photo', 'desktop_device'],
      });
      expect(r).not.toHaveProperty('verification_level');
      expect(r).not.toHaveProperty('verification_flags');
    });

    it('báo cáo cũ (trước khi có xác minh): mức null, không cờ; ảnh trong image_data hiện như 1 ảnh', async () => {
      ds.query
        .mockResolvedValueOnce([
          raw({
            id: 'old',
            has_image: true,
            photo_count: 1,
            verification_level: null,
            verification_flags: null,
          }),
        ])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([]); // không có dòng nào trong hazard_report_images

      const [r] = await service.findForModeration('pending');

      expect(r.verification).toEqual({ level: null, flags: [] });
      expect(r.photos).toEqual([
        {
          position: 1,
          heading_deg: null,
          captured_at: null,
          accuracy_m: null,
          ai_score: null,
          ai_signals: [],
        },
      ]);
    });

    it('báo cáo không có ảnh nào → photos rỗng', async () => {
      ds.query
        .mockResolvedValueOnce([
          raw({ id: 'x', has_image: false, photo_count: 0 }),
        ])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([]);
      const [r] = await service.findForModeration('pending');
      expect(r.photos).toEqual([]);
    });
  });

  describe('approve', () => {
    const claimed = [
      [{ type: 'landslide', description: 'Đá lăn', lat: 11.94, lng: 108.44 }],
      1,
    ];

    it('chiếm báo cáo chính → tạo cảnh báo → áp dụng theo cho báo cáo đã gộp (cùng hazard_id) → báo commander khác', async () => {
      ds.query
        .mockResolvedValueOnce(claimed) // UPDATE...RETURNING (tuple [rows, count])
        .mockResolvedValueOnce(undefined) // gắn hazard_id cho báo cáo chính
        .mockResolvedValueOnce([[{ id: 'f1' }, { id: 'f2' }], 2]) // báo cáo gộp
        .mockResolvedValueOnce([
          { ...ROW, status: 'approved', hazard_id: 'h1' },
        ]);
      hazards.create.mockResolvedValueOnce({ id: 'h1' });

      const res = await service.approve(
        'r1',
        { severity: 'caution', radiusMeters: 150, note: ' đã gọi xác minh ' },
        commander,
      );

      expect(hazards.create).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'landslide',
          lat: 11.94,
          lng: 108.44,
          radiusMeters: 150,
          severity: 'caution',
        }),
        'cmd',
      );
      const [claimSql] = ds.query.mock.calls[0] as [string];
      expect(claimSql).toContain("r.status = 'pending'"); // chống duyệt trùng
      // chặn duyệt thẳng báo cáo đã gộp khi báo cáo chính còn chờ (sẽ sinh 2 cảnh báo cho 1 điểm)
      expect(claimSql).toContain('NOT EXISTS');
      const [cascadeSql, cascadeParams] = ds.query.mock.calls[2] as [
        string,
        unknown[],
      ];
      expect(cascadeSql).toContain('WHERE duplicate_of = $1');
      expect(cascadeParams).toEqual(['r1', 'cmd', 'đã gọi xác minh', 'h1']);
      expect(res.merged_count).toBe(2);
      expect(res.report.hazard_id).toBe('h1');
      expect(gateway.emitHazardReportReviewed).toHaveBeenCalledWith(
        expect.objectContaining({
          reportId: 'r1',
          status: 'approved',
          hazardId: 'h1',
          reviewerName: 'Chỉ huy',
          mergedCount: 2,
        }),
      );
    });

    it('báo cáo đã được xử lý rồi → 409, KHÔNG tạo cảnh báo thứ hai, không phát event', async () => {
      ds.query
        .mockResolvedValueOnce([[], 0])
        .mockResolvedValueOnce([{ status: 'approved' }]);
      await expect(
        service.approve('r1', { severity: 'blocked' }, commander),
      ).rejects.toThrow(ConflictException);
      expect(hazards.create).not.toHaveBeenCalled();
      expect(gateway.emitHazardReportReviewed).not.toHaveBeenCalled();
    });

    it('báo cáo đã gộp vào báo cáo chính còn chờ → 409 chỉ dẫn xử lý báo cáo chính', async () => {
      ds.query
        .mockResolvedValueOnce([[], 0])
        .mockResolvedValueOnce([{ status: 'pending' }]); // vẫn pending nhưng bị điều kiện NOT EXISTS chặn
      await expect(
        service.approve('f1', { severity: 'blocked' }, commander),
      ).rejects.toThrow(/gộp vào một báo cáo chính/);
      expect(hazards.create).not.toHaveBeenCalled();
    });

    it('không tồn tại → 404', async () => {
      ds.query.mockResolvedValueOnce([[], 0]).mockResolvedValueOnce([]);
      await expect(
        service.approve('x', { severity: 'blocked' }, commander),
      ).rejects.toThrow(NotFoundException);
    });

    it('tạo cảnh báo lỗi → trả báo cáo về pending để duyệt lại, KHÔNG áp dụng cho báo cáo gộp, không phát event', async () => {
      ds.query.mockResolvedValueOnce(claimed).mockResolvedValueOnce(undefined);
      hazards.create.mockRejectedValueOnce(new Error('db down'));

      await expect(
        service.approve('r1', { severity: 'blocked' }, commander),
      ).rejects.toThrow('db down');

      expect(ds.query).toHaveBeenCalledTimes(2); // chiếm + hoàn tác, không có bước cascade
      const [revertSql] = ds.query.mock.calls[1] as [string];
      expect(revertSql).toContain("status = 'pending'");
      expect(gateway.emitHazardReportReviewed).not.toHaveBeenCalled();
    });
  });

  describe('reject', () => {
    it('từ chối báo cáo chính → các báo cáo gộp bị từ chối theo; không tạo cảnh báo; báo commander khác', async () => {
      ds.query
        .mockResolvedValueOnce([[{ id: 'r1' }], 1])
        .mockResolvedValueOnce([[{ id: 'f1' }], 1])
        .mockResolvedValueOnce([{ ...ROW, status: 'rejected' }]);

      const res = await service.reject('r1', 'Không xác minh được', commander);

      expect(res.report.status).toBe('rejected');
      expect(res.merged_count).toBe(1);
      expect(hazards.create).not.toHaveBeenCalled();
      const [sql] = ds.query.mock.calls[0] as [string];
      expect(sql).toContain("r.status = 'pending'");
      expect(gateway.emitHazardReportReviewed).toHaveBeenCalledWith(
        expect.objectContaining({
          reportId: 'r1',
          status: 'rejected',
          hazardId: null,
          mergedCount: 1,
        }),
      );
    });

    it('đã xử lý rồi → 409, không phát event', async () => {
      ds.query
        .mockResolvedValueOnce([[], 0])
        .mockResolvedValueOnce([{ status: 'rejected' }]);
      await expect(service.reject('r1', undefined, commander)).rejects.toThrow(
        ConflictException,
      );
      expect(gateway.emitHazardReportReviewed).not.toHaveBeenCalled();
    });
  });
});
