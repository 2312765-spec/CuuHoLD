import { createHash } from 'crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import type { User } from '../users/user.entity';
import { GisService } from '../gis/gis.service';
import { HazardsService } from '../hazards/hazards.service';
import type { HazardResult } from '../hazards/hazards.service';
import { SosGateway } from '../sos/sos.gateway';
import type { HazardSeverity, HazardType } from '../hazards/hazard.types';
import type { HazardReportStatus } from '../common/socket-events.types';
import { MAX_IMAGE_BYTES, detectImageMime } from '../common/image-validation';
import type { AllowedImageMime } from '../common/image-validation';
import {
  MAX_PHOTOS,
  MIN_PHOTOS,
  evaluateCaptureSet,
  isMobileUserAgent,
  levelFromFlags,
} from './verification/capture-set';
import type {
  CapturedPhoto,
  VerificationFlag,
  VerificationLevel,
} from './verification/capture-set';
import {
  AI_SCORE_THRESHOLD,
  AiImageDetector,
  aiFlagsFromMetadata,
  aiFlagsFromScores,
  scanAiMetadata,
} from './verification/ai-detection';
import type { AiSignal } from './verification/ai-detection';

export type ReportStatus = HazardReportStatus;

// Tối đa số báo cáo CHỜ DUYỆT cùng lúc của 1 người — chặn spam làm ngập hàng đợi kiểm duyệt
// (bổ sung cho rate limit theo giờ ở controller).
export const MAX_PENDING_PER_USER = 5;

// Hai báo cáo CÙNG LOẠI cách nhau không quá ngần này (mét) lúc gửi được coi là cùng một điểm và
// được gộp thành 1 mục kiểm duyệt. 100 m ≈ sai số GPS điện thoại ngoài trời (5–20 m) cộng chiều
// dài một khúc đường sạt lở thông thường; rộng hơn thì dễ gộp nhầm 2 điểm sạt KHÁC nhau trên
// cùng một con đèo, và commander sẽ duyệt cả 2 chỉ bằng 1 lần bấm.
export const DUPLICATE_RADIUS_M = 100;

// Cảnh báo đang hoạt động được coi là "ở gần" báo cáo khi báo cáo nằm trong vòng ảnh hưởng của nó
// cộng thêm biên này (mét) — bù sai số GPS của người báo.
const NEARBY_HAZARD_MARGIN_M = 50;

const DEFAULT_PAGE_SIZE = 50;

export interface NearbyHazard {
  id: string;
  type: HazardType;
  severity: HazardSeverity;
  distance_m: number;
}

export interface HazardReportRow {
  id: string;
  type: HazardType;
  description: string | null;
  lat: number;
  lng: number;
  accuracy_m: number | null;
  location_estimated: boolean;
  has_image: boolean;
  // Số ảnh đính kèm (báo cáo cũ trước khi có bộ 4 góc: 1 ảnh trong cột image_data).
  photo_count: number;
  status: ReportStatus;
  ward_code: string | null;
  created_at: string;
  reviewed_at: string | null;
  review_note: string | null;
  hazard_id: string | null;
  // Khác null = báo cáo này đã được gộp vào báo cáo chính (xem DUPLICATE_RADIUS_M).
  duplicate_of: string | null;
}

// Trả cho người vừa gửi — cho biết báo cáo có được gộp không và khu vực đã có cảnh báo chưa.
export interface CreateReportResult extends HazardReportRow {
  merged: boolean;
  // Số người (khác nhau) đã báo cáo điểm này, tính cả người vừa gửi.
  group_reporter_count: number;
  nearby_hazard: NearbyHazard | null;
}

// Kết quả đối chiếu bộ ảnh (xem verification/capture-set.ts). Chỉ commander thấy — người báo KHÔNG
// được biết cờ nào đã bật, tránh bị hướng dẫn cách qua mặt. level = null: báo cáo cũ, chưa xác minh.
export interface ReportVerification {
  level: VerificationLevel | null;
  flags: VerificationFlag[];
}

// Thông tin một ảnh của báo cáo (KHÔNG kèm byte ảnh — xem getPhoto()).
export interface ReportPhotoInfo {
  position: number;
  heading_deg: number | null;
  captured_at: string | null;
  accuracy_m: number | null;
  // Xác suất do AI tạo (0..1); null = chưa chấm/không chấm được — KHÔNG có nghĩa là ảnh thật.
  ai_score: number | null;
  ai_signals: AiSignal[];
}

// Một báo cáo đã được gộp vào báo cáo chính — commander cần xem ảnh/mô tả của từng người.
export interface ReportFollower {
  id: string;
  reporter_id: string;
  reporter_name: string;
  reporter_phone: string;
  description: string | null;
  accuracy_m: number | null;
  has_image: boolean;
  photo_count: number;
  created_at: string;
  verification: ReportVerification;
  photos: ReportPhotoInfo[];
}

export interface HazardReportAdminRow extends HazardReportRow {
  reporter_id: string;
  reporter_name: string;
  reporter_phone: string;
  reviewed_by_name: string | null;
  // Chỉ có khi đã duyệt: mức độ + trạng thái hiện tại của cảnh báo được tạo ra từ báo cáo này.
  hazard_severity: HazardSeverity | null;
  hazard_is_active: boolean | null;
  // Số báo cáo trùng đã gộp vào (cùng trạng thái), và số người khác nhau đã báo điểm này.
  duplicate_count: number;
  reporter_count: number;
  // Chỉ tính cho báo cáo chờ duyệt: cảnh báo đang hoạt động đã phủ khu vực này.
  nearby_hazard: NearbyHazard | null;
  duplicates: ReportFollower[];
  verification: ReportVerification;
  photos: ReportPhotoInfo[];
}

// Số đo client gửi kèm TỪNG ảnh (cùng thứ tự với `photos`). Mọi trường đều có thể thiếu/giả — chỉ là
// bằng chứng phụ để gắn cờ, không phải sự thật đã được xác thực.
export interface PhotoMetaInput {
  capturedAt?: string | null;
  headingDeg?: number | null;
  lat?: number | null;
  lng?: number | null;
  accuracyM?: number | null;
}

export interface CreateReportInput {
  type: HazardType;
  description?: string;
  lat: number;
  lng: number;
  accuracyMeters?: number;
  locationEstimated?: boolean;
  photos?: { buffer: Buffer; size: number }[];
  photosMeta?: PhotoMetaInput[];
  userAgent?: string;
}

// Ảnh đã kiểm hợp lệ, sẵn sàng ghi DB.
interface ValidatedPhoto {
  position: number;
  data: Buffer;
  mime: AllowedImageMime;
  size: number;
  sha256: string;
  meta: PhotoMetaInput;
  signals: AiSignal[];
}

// Ảnh đưa cho bộ chấm điểm AI chạy nền.
export interface ScorablePhoto {
  position: number;
  data: Buffer;
  mime: AllowedImageMime;
}

export interface ReportImage {
  data: Buffer;
  mime: AllowedImageMime;
}

export interface ListOptions {
  limit?: number;
  offset?: number;
}

export interface ReviewOutcome {
  report: HazardReportRow;
  // Số báo cáo trùng được xử lý theo cùng báo cáo chính.
  merged_count: number;
}

// Báo cáo MỚI lưu ảnh ở hazard_report_images; báo cáo cũ (1 ảnh) vẫn nằm ở cột image_data.
// KHÔNG chọn byte ảnh ở danh sách — ảnh nặng, chỉ đọc qua getPhoto().
const hasImageSql = (alias: string): string =>
  `(${alias}.image_data IS NOT NULL OR EXISTS (SELECT 1 FROM hazard_report_images pi WHERE pi.report_id = ${alias}.id))`;
const photoCountSql = (alias: string): string =>
  `((SELECT COUNT(*)::int FROM hazard_report_images pc WHERE pc.report_id = ${alias}.id) + (CASE WHEN ${alias}.image_data IS NOT NULL THEN 1 ELSE 0 END))`;

const REPORT_COLUMNS = `
  r.id, r.type, r.description,
  ST_Y(r.location::geometry) AS lat,
  ST_X(r.location::geometry) AS lng,
  r.accuracy_m, r.location_estimated,
  ${hasImageSql('r')} AS has_image,
  ${photoCountSql('r')} AS photo_count,
  r.status, r.ward_code, r.created_at, r.reviewed_at, r.review_note, r.hazard_id,
  r.duplicate_of
`;

interface RawVerification {
  verification_level: VerificationLevel | null;
  verification_flags: VerificationFlag[] | null;
}

interface RawAdminRow
  extends
    Omit<
      HazardReportAdminRow,
      'nearby_hazard' | 'duplicates' | 'verification' | 'photos'
    >,
    RawVerification {
  nearby_hazard_id: string | null;
  nearby_hazard_type: HazardType | null;
  nearby_hazard_severity: HazardSeverity | null;
  nearby_hazard_distance_m: number | null;
}

type FollowerRow = Omit<ReportFollower, 'verification' | 'photos'> &
  RawVerification & { duplicate_of: string };

interface RawPhotoRow {
  report_id: string;
  position: number;
  heading_deg: number | null;
  captured_at: Date | string | null;
  accuracy_m: number | null;
  // NUMERIC của Postgres về dạng chuỗi.
  ai_score: string | number | null;
  ai_signals: AiSignal[] | null;
}

const toVerification = (raw: RawVerification): ReportVerification => ({
  level: raw.verification_level ?? null,
  flags: raw.verification_flags ?? [],
});

const toPhotoInfo = (r: RawPhotoRow): ReportPhotoInfo => ({
  position: Number(r.position),
  heading_deg: r.heading_deg === null ? null : Number(r.heading_deg),
  captured_at:
    r.captured_at === null ? null : new Date(r.captured_at).toISOString(),
  accuracy_m: r.accuracy_m === null ? null : Number(r.accuracy_m),
  ai_score: r.ai_score === null ? null : Number(r.ai_score),
  ai_signals: r.ai_signals ?? [],
});

// Báo cáo cũ có ảnh trong image_data mà không có dòng nào ở hazard_report_images: hiện như 1 ảnh
// chưa có số đo nào.
const LEGACY_PHOTO: ReportPhotoInfo = {
  position: 1,
  heading_deg: null,
  captured_at: null,
  accuracy_m: null,
  ai_score: null,
  ai_signals: [],
};

@Injectable()
export class HazardReportsService {
  private readonly logger = new Logger(HazardReportsService.name);

  constructor(
    private dataSource: DataSource,
    private gisService: GisService,
    private hazardsService: HazardsService,
    private sosGateway: SosGateway,
    private aiDetector: AiImageDetector,
    @Inject(AI_SCORE_THRESHOLD) private aiThreshold: number,
  ) {}

  async create(
    input: CreateReportInput,
    reporter: User,
  ): Promise<CreateReportResult> {
    // Kiểm tra ảnh TRƯỚC mọi truy vấn DB: đầu vào sai thì từ chối ngay, không tốn lượt gọi nào.
    const photos = this.validatePhotos(input.photos, input.photosMeta);

    // Báo cáo ở ngoài tỉnh là vô nghĩa với hệ thống và là dấu hiệu nhiễu/spam.
    const inside = await this.gisService.isPointInProvince(
      input.lat,
      input.lng,
    );
    if (!inside) {
      throw new BadRequestException(
        'Vị trí báo cáo nằm ngoài phạm vi tỉnh Lâm Đồng',
      );
    }

    // LƯU Ý: ST_MakePoint(longitude, latitude) — lng TRƯỚC, lat SAU
    const [mine] = await this.dataSource.query<
      { pending_count: number; same_spot_count: number }[]
    >(
      `SELECT COUNT(*)::int AS pending_count,
              COUNT(*) FILTER (
                WHERE type = $2
                  AND ST_DWithin(location::geography,
                                 ST_SetSRID(ST_MakePoint($3, $4), 4326)::geography, $5)
              )::int AS same_spot_count
       FROM hazard_reports
       WHERE reporter_id = $1 AND status = 'pending'`,
      [reporter.id, input.type, input.lng, input.lat, DUPLICATE_RADIUS_M],
    );
    if (Number(mine.same_spot_count) > 0) {
      throw new ConflictException(
        'Bạn đã báo cáo điểm này và đang chờ quản trị viên xử lý. Không cần báo lại.',
      );
    }
    if (Number(mine.pending_count) >= MAX_PENDING_PER_USER) {
      throw new ConflictException(
        `Bạn đang có ${MAX_PENDING_PER_USER} báo cáo chờ duyệt. Hãy đợi quản trị viên xử lý trước khi gửi thêm.`,
      );
    }

    const verification = await this.verify(photos, input, input.userAgent);

    // Tìm báo cáo chính để gộp NGAY TRONG câu INSERT (subquery) thay vì tra cứu riêng rồi mới chèn:
    // thu hẹp khe hở đua (2 người gửi cùng lúc thì người sau thấy người trước đã commit). Báo cáo
    // chính = báo cáo CHỜ DUYỆT cũ nhất, cùng loại, trong bán kính, và bản thân nó không phải báo
    // cáo đã gộp. Cast tường minh mọi tham số vì INSERT ... SELECT không tự suy ra kiểu từ cột đích.
    // ward_code KHÔNG truyền tay — trigger trg_hazard_reports_set_ward tự suy ra từ location.
    // Báo cáo và toàn bộ ảnh ghi trong MỘT giao dịch: không để lại báo cáo thiếu ảnh.
    const { id, duplicate_of: mergedInto } = await this.dataSource.transaction(
      async (manager) => {
        const inserted = await manager.query<
          { id: string; duplicate_of: string | null }[]
        >(
          `
          INSERT INTO hazard_reports
            (reporter_id, type, description, location, accuracy_m, location_estimated,
             verification_level, verification_flags, duplicate_of)
          SELECT $1::uuid, $2::varchar, $3::text,
                 ST_SetSRID(ST_MakePoint($4::float8, $5::float8), 4326),
                 $6::int, $7::boolean, $8::varchar, $9::text[],
                 (SELECT p.id FROM hazard_reports p
                  WHERE p.status = 'pending' AND p.duplicate_of IS NULL AND p.type = $2::varchar
                    AND ST_DWithin(p.location::geography,
                                   ST_SetSRID(ST_MakePoint($4::float8, $5::float8), 4326)::geography,
                                   $10::float8)
                  ORDER BY p.created_at ASC
                  LIMIT 1)
          RETURNING id, duplicate_of
        `,
          [
            reporter.id,
            input.type,
            input.description?.trim() || null,
            input.lng,
            input.lat,
            input.accuracyMeters != null
              ? Math.round(input.accuracyMeters)
              : null,
            input.locationEstimated ?? false,
            verification.level,
            verification.flags,
            DUPLICATE_RADIUS_M,
          ],
        );
        const created = inserted[0];

        const rows: string[] = [];
        const params: unknown[] = [created.id];
        for (const photo of photos) {
          const b = params.length; // chỉ số tham số cuối đã dùng
          rows.push(
            `($1::uuid, $${b + 1}::smallint, $${b + 2}::varchar, $${b + 3}::bytea, $${b + 4}::int, $${b + 5}::char(64),
              $${b + 6}::timestamptz, $${b + 7}::smallint,
              ST_SetSRID(ST_MakePoint($${b + 8}::float8, $${b + 9}::float8), 4326),
              $${b + 10}::int, $${b + 11}::text[])`,
          );
          params.push(
            photo.position,
            photo.mime,
            photo.data,
            photo.size,
            photo.sha256,
            photo.meta.capturedAt ?? null,
            photo.meta.headingDeg ?? null,
            photo.meta.lng ?? null,
            photo.meta.lat ?? null,
            photo.meta.accuracyM ?? null,
            photo.signals,
          );
        }
        await manager.query(
          `INSERT INTO hazard_report_images
             (report_id, position, mime_type, data, size_bytes, sha256,
              captured_at, heading_deg, location, accuracy_m, ai_signals)
           VALUES ${rows.join(', ')}`,
          params,
        );
        return created;
      },
    );

    // Chấm điểm AI chạy NỀN: dịch vụ ngoài có thể chậm/treo, không được làm chậm hay làm hỏng việc
    // gửi báo cáo. Chưa cấu hình thì không gửi ảnh đi đâu cả.
    if (this.aiDetector.isEnabled()) {
      void this.runAiScoring(
        id,
        photos.map((p) => ({
          position: p.position,
          data: p.data,
          mime: p.mime,
        })),
      );
    }

    const [row, reporterCount, nearby] = await Promise.all([
      this.findOwnById(id),
      mergedInto ? this.countGroupReporters(mergedInto) : Promise.resolve(1),
      this.findNearbyHazard(input.lat, input.lng),
    ]);

    // Báo ngay cho commander đang online (UI hiện toast + làm mới hàng đợi). Chỉ commander nhận.
    this.sosGateway.emitHazardReportNew({
      reportId: id,
      mergedIntoReportId: mergedInto,
      type: input.type,
      reporterName: reporter.name,
      wardCode: row.ward_code,
      reporterCount,
      createdAt: new Date(row.created_at).toISOString(),
    });

    return {
      ...row,
      merged: mergedInto !== null,
      group_reporter_count: reporterCount,
      nearby_hazard: nearby,
    };
  }

  // Chấm điểm "ảnh do AI tạo" bằng bộ phát hiện cắm ngoài, sau khi báo cáo đã lưu. Không bao giờ
  // ném lỗi: dịch vụ lỗi/không trả điểm thì thôi (điểm null = chưa kiểm tra, KHÔNG suy ra ảnh thật).
  async runAiScoring(
    reportId: string,
    photos: readonly ScorablePhoto[],
  ): Promise<void> {
    if (!this.aiDetector.isEnabled()) return;
    try {
      const results = await Promise.all(
        photos.map((p) =>
          this.aiDetector.detect({ data: p.data, mime: p.mime }),
        ),
      );
      const scores = results.map((r) => r.score);
      if (scores.every((s) => s === null)) return;

      await this.dataSource.query(
        `UPDATE hazard_report_images i
         SET ai_score = v.score, ai_provider = v.provider
         FROM unnest($2::int[], $3::numeric[], $4::text[]) AS v(position, score, provider)
         WHERE i.report_id = $1 AND i.position = v.position`,
        [
          reportId,
          photos.map((p) => p.position),
          scores,
          results.map((r) => r.provider),
        ],
      );

      const flags = aiFlagsFromScores(scores, this.aiThreshold);
      if (flags.length > 0) {
        await this.dataSource.query(
          `UPDATE hazard_reports
           SET verification_level = 'risk',
               verification_flags = ARRAY(
                 SELECT DISTINCT f FROM unnest(verification_flags || $2::text[]) AS f)
           WHERE id = $1`,
          [reportId, flags],
        );
      }
    } catch (err) {
      // Chỉ ghi thông điệp lỗi — không ghi ảnh/toạ độ.
      this.logger.warn(
        `Chấm điểm ảnh AI cho báo cáo ${reportId} thất bại: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  // Đối chiếu bộ ảnh với báo cáo → cờ + mức tin cậy. Chỉ là bằng chứng phụ cho commander, không
  // bao giờ tự từ chối/duyệt: số đo do chính client gửi nên người gọi thẳng API có thể làm giả.
  private async verify(
    photos: readonly ValidatedPhoto[],
    report: { lat: number; lng: number },
    userAgent: string | undefined,
  ): Promise<{ level: VerificationLevel; flags: VerificationFlag[] }> {
    const known = await this.dataSource.query<{ sha256: string }[]>(
      `SELECT sha256 FROM hazard_report_images WHERE sha256 = ANY($1::bpchar[])`,
      [photos.map((p) => p.sha256)],
    );
    const captured: CapturedPhoto[] = photos.map((p) => ({
      sha256: p.sha256,
      capturedAt: p.meta.capturedAt ?? null,
      headingDeg: p.meta.headingDeg ?? null,
      lat: p.meta.lat ?? null,
      lng: p.meta.lng ?? null,
      accuracyM: p.meta.accuracyM ?? null,
    }));
    const { flags } = evaluateCaptureSet({
      photos: captured,
      report,
      now: new Date(),
      deviceIsMobile: isMobileUserAgent(userAgent),
      knownHashes: new Set(known.map((k) => k.sha256.trim())),
    });
    const all = [
      ...flags,
      ...aiFlagsFromMetadata(photos.flatMap((p) => p.signals)),
    ];
    return { level: levelFromFlags(all), flags: [...new Set(all)] };
  }

  private validatePhotos(
    photos: CreateReportInput['photos'],
    meta: CreateReportInput['photosMeta'],
  ): ValidatedPhoto[] {
    if (!photos || photos.length < MIN_PHOTOS) {
      throw new BadRequestException(
        `Cần ít nhất ${MIN_PHOTOS} ảnh chụp trực tiếp bằng camera điện thoại, từ ${MIN_PHOTOS} góc khác nhau quanh hiện trường`,
      );
    }
    if (photos.length > MAX_PHOTOS) {
      throw new BadRequestException(`Tối đa ${MAX_PHOTOS} ảnh mỗi báo cáo`);
    }
    if (!meta || meta.length !== photos.length) {
      throw new BadRequestException(
        'Số liệu đo kèm ảnh (hướng, vị trí, giờ chụp) không khớp số ảnh',
      );
    }
    return photos.map((photo, i) => {
      if (photo.size > MAX_IMAGE_BYTES) {
        throw new BadRequestException(`Ảnh ${i + 1} quá lớn (tối đa 2MB)`);
      }
      const mime = detectImageMime(photo.buffer);
      if (!mime) {
        throw new BadRequestException(
          `Ảnh ${i + 1} không phải ảnh hợp lệ (chỉ nhận JPEG, PNG hoặc WebP)`,
        );
      }
      return {
        position: i + 1,
        data: photo.buffer,
        mime,
        size: photo.size,
        sha256: createHash('sha256').update(photo.buffer).digest('hex'),
        meta: meta[i],
        signals: scanAiMetadata(photo.buffer),
      };
    });
  }

  private async countGroupReporters(primaryId: string): Promise<number> {
    const rows = await this.dataSource.query<{ n: number }[]>(
      `SELECT COUNT(DISTINCT reporter_id)::int AS n
       FROM hazard_reports
       WHERE id = $1 OR (duplicate_of = $1 AND status = 'pending')`,
      [primaryId],
    );
    return Number(rows[0].n);
  }

  private async findNearbyHazard(
    lat: number,
    lng: number,
  ): Promise<NearbyHazard | null> {
    const rows = await this.dataSource.query<NearbyHazard[]>(
      `SELECT h.id, h.type, h.severity,
              ROUND(ST_Distance(h.location::geography, q.pt))::int AS distance_m
       FROM road_hazards h,
            (SELECT ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography AS pt) q
       WHERE h.is_active = true
         AND ST_DWithin(h.location::geography, q.pt, h.radius_meters + $3)
       ORDER BY ST_Distance(h.location::geography, q.pt) ASC
       LIMIT 1`,
      [lng, lat, NEARBY_HAZARD_MARGIN_M],
    );
    return rows[0] ?? null;
  }

  private async findOwnById(id: string): Promise<HazardReportRow> {
    const rows = await this.dataSource.query<HazardReportRow[]>(
      `SELECT ${REPORT_COLUMNS} FROM hazard_reports r WHERE r.id = $1`,
      [id],
    );
    if (!rows[0]) throw new NotFoundException('Không tìm thấy báo cáo');
    return rows[0];
  }

  async findMine(userId: string): Promise<HazardReportRow[]> {
    return this.dataSource.query<HazardReportRow[]>(
      `SELECT ${REPORT_COLUMNS} FROM hazard_reports r
       WHERE r.reporter_id = $1 ORDER BY r.created_at DESC LIMIT 50`,
      [userId],
    );
  }

  // Hàng đợi (status='pending') và lịch sử (approved/rejected) cho commander.
  //
  // Mỗi MỤC trong danh sách là 1 báo cáo chính; báo cáo đã gộp vào nó (cùng trạng thái) không hiện
  // thành mục riêng mà nằm trong `duplicates` + đếm ở duplicate_count/reporter_count. Điều kiện
  // `pr.status <> r.status` giữ lại báo cáo "mồ côi": báo cáo gộp vào 1 báo cáo chính mà trạng
  // thái đã khác (VD: báo cáo gửi đúng lúc báo cáo chính vừa được duyệt) — nếu ẩn đi thì nó sẽ
  // chờ duyệt mãi mà không ai thấy.
  async findForModeration(
    status: ReportStatus = 'pending',
    options: ListOptions = {},
  ): Promise<HazardReportAdminRow[]> {
    const limit = options.limit ?? DEFAULT_PAGE_SIZE;
    const offset = options.offset ?? 0;

    const rows = await this.dataSource.query<RawAdminRow[]>(
      `SELECT ${REPORT_COLUMNS},
              r.reporter_id, u.name AS reporter_name, u.phone AS reporter_phone,
              rv.name AS reviewed_by_name, r.verification_level, r.verification_flags,
              hz.severity AS hazard_severity, hz.is_active AS hazard_is_active,
              (SELECT COUNT(*)::int FROM hazard_reports d
               WHERE d.duplicate_of = r.id AND d.status = r.status) AS duplicate_count,
              (SELECT COUNT(DISTINCT x.reporter_id)::int FROM hazard_reports x
               WHERE x.id = r.id OR (x.duplicate_of = r.id AND x.status = r.status)) AS reporter_count,
              nh.id AS nearby_hazard_id, nh.type AS nearby_hazard_type,
              nh.severity AS nearby_hazard_severity, nh.distance_m AS nearby_hazard_distance_m
       FROM hazard_reports r
       JOIN users u ON u.id = r.reporter_id
       LEFT JOIN users rv ON rv.id = r.reviewed_by
       LEFT JOIN road_hazards hz ON hz.id = r.hazard_id
       LEFT JOIN hazard_reports pr ON pr.id = r.duplicate_of
       LEFT JOIN LATERAL (
         SELECT h.id, h.type, h.severity,
                ROUND(ST_Distance(h.location::geography, r.location::geography))::int AS distance_m
         FROM road_hazards h
         WHERE r.status = 'pending' AND h.is_active = true
           AND ST_DWithin(h.location::geography, r.location::geography,
                          h.radius_meters + $4::int)
         ORDER BY ST_Distance(h.location::geography, r.location::geography) ASC
         LIMIT 1
       ) nh ON true
       WHERE r.status = $1 AND (r.duplicate_of IS NULL OR pr.status <> r.status)
       ORDER BY r.created_at DESC
       LIMIT $2 OFFSET $3`,
      [status, limit, offset, NEARBY_HAZARD_MARGIN_M],
    );
    if (rows.length === 0) return [];

    const followers = await this.dataSource.query<FollowerRow[]>(
      `SELECT d.id, d.duplicate_of, d.reporter_id,
              u.name AS reporter_name, u.phone AS reporter_phone,
              d.description, d.accuracy_m,
              ${hasImageSql('d')} AS has_image, ${photoCountSql('d')} AS photo_count,
              d.verification_level, d.verification_flags, d.created_at
       FROM hazard_reports d JOIN users u ON u.id = d.reporter_id
       WHERE d.duplicate_of = ANY($1::uuid[]) AND d.status = $2
       ORDER BY d.created_at ASC`,
      [rows.map((r) => r.id), status],
    );

    // Thông tin từng ảnh của CẢ báo cáo chính lẫn báo cáo gộp, một truy vấn duy nhất. KHÔNG kéo byte ảnh.
    const photoRows = await this.dataSource.query<RawPhotoRow[]>(
      `SELECT report_id, position, heading_deg, captured_at, accuracy_m, ai_score, ai_signals
       FROM hazard_report_images
       WHERE report_id = ANY($1::uuid[])
       ORDER BY position ASC`,
      [[...rows.map((r) => r.id), ...followers.map((f) => f.id)]],
    );
    const photosByReport = new Map<string, ReportPhotoInfo[]>();
    for (const pr of photoRows) {
      photosByReport.set(pr.report_id, [
        ...(photosByReport.get(pr.report_id) ?? []),
        toPhotoInfo(pr),
      ]);
    }
    const photosOf = (id: string, hasImage: boolean): ReportPhotoInfo[] => {
      const found = [...(photosByReport.get(id) ?? [])].sort(
        (a, b) => a.position - b.position,
      );
      if (found.length > 0) return found;
      return hasImage ? [LEGACY_PHOTO] : [];
    };

    const byPrimary = new Map<string, ReportFollower[]>();
    for (const f of followers) {
      const {
        duplicate_of: primaryId,
        verification_level,
        verification_flags,
        ...follower
      } = f;
      byPrimary.set(primaryId, [
        ...(byPrimary.get(primaryId) ?? []),
        {
          ...follower,
          verification: toVerification({
            verification_level,
            verification_flags,
          }),
          photos: photosOf(f.id, f.has_image),
        },
      ]);
    }

    return rows.map((raw) => {
      const {
        nearby_hazard_id,
        nearby_hazard_type,
        nearby_hazard_severity,
        nearby_hazard_distance_m,
        verification_level,
        verification_flags,
        ...rest
      } = raw;
      return {
        ...rest,
        nearby_hazard:
          nearby_hazard_id &&
          nearby_hazard_type &&
          nearby_hazard_severity &&
          nearby_hazard_distance_m !== null
            ? {
                id: nearby_hazard_id,
                type: nearby_hazard_type,
                severity: nearby_hazard_severity,
                distance_m: Number(nearby_hazard_distance_m),
              }
            : null,
        duplicates: byPrimary.get(raw.id) ?? [],
        verification: toVerification({
          verification_level,
          verification_flags,
        }),
        photos: photosOf(raw.id, raw.has_image),
      };
    });
  }

  // Ảnh số `position` (1..8) của báo cáo. Báo cáo cũ (1 ảnh trong image_data) chỉ có ảnh số 1.
  async getPhoto(
    id: string,
    position: number,
    user: User,
  ): Promise<ReportImage> {
    const rows = await this.dataSource.query<
      {
        reporter_id: string;
        legacy_data: Buffer | null;
        legacy_mime: AllowedImageMime | null;
        data: Buffer | null;
        mime: AllowedImageMime | null;
      }[]
    >(
      `SELECT r.reporter_id, r.image_data AS legacy_data, r.image_mime AS legacy_mime,
              i.data, i.mime_type AS mime
       FROM hazard_reports r
       LEFT JOIN hazard_report_images i ON i.report_id = r.id AND i.position = $2
       WHERE r.id = $1`,
      [id, position],
    );
    const row = rows[0];
    if (!row) throw new NotFoundException('Không tìm thấy báo cáo');
    // Ảnh hiện trường có thể lộ vị trí/danh tính người báo — chỉ commander và chính người báo xem.
    // Kiểm quyền TRƯỚC khi báo "không có ảnh" để người ngoài không dò được ảnh nào tồn tại.
    if (user.role !== 'commander' && row.reporter_id !== user.id) {
      throw new ForbiddenException('Không có quyền xem ảnh này');
    }
    if (row.data && row.mime) return { data: row.data, mime: row.mime };
    if (position === 1 && row.legacy_data && row.legacy_mime) {
      return { data: row.legacy_data, mime: row.legacy_mime };
    }
    throw new NotFoundException('Báo cáo không có ảnh này');
  }

  // Đường dẫn cũ /:id/image: ảnh đầu tiên.
  async getImage(id: string, user: User): Promise<ReportImage> {
    return this.getPhoto(id, 1, user);
  }

  // Duyệt: "chiếm" báo cáo bằng UPDATE có điều kiện status='pending' (2 commander bấm cùng lúc
  // chỉ 1 người thắng, không sinh 2 cảnh báo trùng) rồi mới tạo cảnh báo thật. Nếu tạo cảnh báo
  // lỗi thì trả báo cáo về 'pending' để duyệt lại được, không để nó kẹt ở 'approved' mà không có
  // cảnh báo nào. Chỉ SAU KHI có cảnh báo mới áp dụng theo cho các báo cáo đã gộp vào nó.
  async approve(
    id: string,
    opts: { severity: HazardSeverity; radiusMeters?: number; note?: string },
    reviewer: User,
  ): Promise<ReviewOutcome & { hazard: HazardResult }> {
    const note = opts.note?.trim() || null;
    const [claimed] = await this.dataSource.query<
      [
        {
          type: HazardType;
          description: string | null;
          lat: number;
          lng: number;
        }[],
        number,
      ]
    >(
      `UPDATE hazard_reports r
       SET status = 'approved', reviewed_by = $2, reviewed_at = NOW(), review_note = $3
       WHERE r.id = $1 AND r.status = 'pending'
         AND NOT EXISTS (SELECT 1 FROM hazard_reports pr
                         WHERE pr.id = r.duplicate_of AND pr.status = 'pending')
       RETURNING r.type, r.description,
                 ST_Y(r.location::geometry) AS lat, ST_X(r.location::geometry) AS lng`,
      [id, reviewer.id, note],
    );
    if (!claimed[0]) await this.throwNotClaimable(id);

    let hazard: HazardResult;
    try {
      hazard = await this.hazardsService.create(
        {
          type: claimed[0].type,
          description: claimed[0].description ?? undefined,
          lat: claimed[0].lat,
          lng: claimed[0].lng,
          radiusMeters: opts.radiusMeters,
          severity: opts.severity,
        },
        reviewer.id,
      );
    } catch (e) {
      await this.dataSource.query(
        `UPDATE hazard_reports SET status = 'pending', reviewed_by = NULL, reviewed_at = NULL, review_note = NULL WHERE id = $1`,
        [id],
      );
      throw e;
    }

    await this.dataSource.query(
      `UPDATE hazard_reports SET hazard_id = $2 WHERE id = $1`,
      [id, hazard.id],
    );
    const [followers] = await this.dataSource.query<[{ id: string }[], number]>(
      `UPDATE hazard_reports
       SET status = 'approved', reviewed_by = $2, reviewed_at = NOW(), review_note = $3, hazard_id = $4
       WHERE duplicate_of = $1 AND status = 'pending'
       RETURNING id`,
      [id, reviewer.id, note, hazard.id],
    );

    this.sosGateway.emitHazardReportReviewed({
      reportId: id,
      status: 'approved',
      hazardId: hazard.id,
      reviewerName: reviewer.name,
      mergedCount: followers.length,
      updatedAt: new Date().toISOString(),
    });

    return {
      report: await this.findOwnById(id),
      hazard,
      merged_count: followers.length,
    };
  }

  async reject(
    id: string,
    note: string | undefined,
    reviewer: User,
  ): Promise<ReviewOutcome> {
    const cleanNote = note?.trim() || null;
    const [updated] = await this.dataSource.query<[{ id: string }[], number]>(
      `UPDATE hazard_reports r
       SET status = 'rejected', reviewed_by = $2, reviewed_at = NOW(), review_note = $3
       WHERE r.id = $1 AND r.status = 'pending'
         AND NOT EXISTS (SELECT 1 FROM hazard_reports pr
                         WHERE pr.id = r.duplicate_of AND pr.status = 'pending')
       RETURNING r.id`,
      [id, reviewer.id, cleanNote],
    );
    if (!updated[0]) await this.throwNotClaimable(id);

    const [followers] = await this.dataSource.query<[{ id: string }[], number]>(
      `UPDATE hazard_reports
       SET status = 'rejected', reviewed_by = $2, reviewed_at = NOW(), review_note = $3
       WHERE duplicate_of = $1 AND status = 'pending'
       RETURNING id`,
      [id, reviewer.id, cleanNote],
    );

    this.sosGateway.emitHazardReportReviewed({
      reportId: id,
      status: 'rejected',
      hazardId: null,
      reviewerName: reviewer.name,
      mergedCount: followers.length,
      updatedAt: new Date().toISOString(),
    });

    return {
      report: await this.findOwnById(id),
      merged_count: followers.length,
    };
  }

  // Phân biệt 3 lý do không "chiếm" được báo cáo: không tồn tại (404), đã được xử lý rồi (409), hoặc
  // đã gộp vào báo cáo chính khác còn đang chờ (409) — phải xử lý báo cáo chính, nếu không sẽ sinh
  // 2 cảnh báo cho cùng 1 điểm.
  private async throwNotClaimable(id: string): Promise<never> {
    const rows = await this.dataSource.query<{ status: ReportStatus }[]>(
      `SELECT status FROM hazard_reports WHERE id = $1`,
      [id],
    );
    if (!rows[0]) throw new NotFoundException('Không tìm thấy báo cáo');
    if (rows[0].status !== 'pending') {
      throw new ConflictException('Báo cáo này đã được xử lý trước đó');
    }
    throw new ConflictException(
      'Báo cáo này đã được gộp vào một báo cáo chính khác — hãy duyệt/từ chối báo cáo chính',
    );
  }
}
