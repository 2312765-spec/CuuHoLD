import {
  Injectable,
  Logger,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource, type EntityManager } from 'typeorm';
import { SosRequest, SOS_STATUSES, SOS_TERMINAL_STATUSES } from './sos.entity';
import type { SosStatus, SosType } from './sos.entity';
import { CreateSosDto } from './dto/create-sos.dto';
import { User } from '../users/user.entity';
import { SosGateway } from './sos.gateway';
import { NotificationsService } from '../notifications/notifications.service';
import { GisService } from '../gis/gis.service';
import { RoutingService } from '../routing/routing.service';
import { PushService } from '../push/push.service';
import { chuyenMonCan } from './chuyen-mon';
import type { RouteResult, TravelEstimate } from '../routing/routing.service';
import {
  DEFAULT_ROUTE_PROFILE,
  isRouteProfile,
} from '../routing/route-profile';
import type { RouteProfile } from '../routing/route-profile';
import type {
  SosNewPayload,
  SosSeverityUpdatedPayload,
  SosUpdatedPayload,
} from '../common/socket-events.types';
import {
  computeSeverity,
  defaultSeverity,
  triageGroupOf,
  unknownTriageItems,
} from './triage/sos-triage';
import type {
  FireLocation,
  SeveritySource,
  SosSeverity,
} from './triage/sos-triage';
import type { TriageSosDto } from './dto/triage-sos.dto';
import type { RescueTeamStatus } from '../rescue-teams/rescue-team.entity';

// assigned → in_progress → arrived → resolved — thứ tự chuyển trạng thái duy nhất hợp lệ
const SOS_STATUS_TRANSITIONS: Partial<Record<SosStatus, SosStatus>> = {
  assigned: 'in_progress',
  in_progress: 'arrived',
  arrived: 'resolved',
};

// CLAUDE.md Mục 10 bước 4: "GisService.findNearestTeams() → auto-assign team đầu tiên" —
// bán kính tìm đội tự động lúc tạo SOS. SRS F-GIS-01: không có đội trong 10km → mở rộng lên
// 20km. Cả 2 bán kính đều không có đội thì SOS giữ nguyên 'pending', đúng luồng cũ
// (commander phân công tay qua PATCH /:id/assign).
// Mỗi tầng lấy tối đa `candidates` đội gần nhất theo đường chim bay để so sánh thời gian đi thật
// (mỗi ứng viên = 1 lượt gọi OpenRouteService khi có cảnh báo; giữ nhỏ để không cạn quota free).
const AUTO_ASSIGN_TIERS = [
  { radiusM: 10000, candidates: 3 },
  { radiusM: 20000, candidates: 5 },
] as const;

// Tuyến đường đội → nạn nhân (nạn nhân xem đội đang tới, kiểu Grab): chỉ có nghĩa khi đội đang trên đường.
// 'arrived' = đội đã tới nơi, không còn tuyến để vẽ.
const TEAM_ROUTE_STATUSES: readonly SosStatus[] = ['assigned', 'in_progress'];
// Nhớ kết quả này trong bộ nhớ: nạn nhân poll mỗi ~20 s (và có thể nhiều tab) nhưng vị trí đội chỉ cập nhật
// mỗi 30 s, nên tính lại mỗi lượt chỉ phí quota ORS free (40 lượt/phút, 2000 lượt/ngày) mà không mới hơn.
const TEAM_ROUTE_CACHE_MS = 25_000;

type RoutableNearestTeam = Awaited<
  ReturnType<GisService['findNearestTeams']>
>[number];

// Kết quả bước CHỌN đội tự động (chưa ghi gì vào DB).
interface AutoAssignChoice {
  chosen: RoutableNearestTeam;
  travel: TravelEstimate | null;
  closerSkipped: number;
  crossesHazard: boolean;
  // Ca cấp 4 và đội được chọn là đội đúng chuyên môn (chỉ để ghi chú vào dòng thời gian).
  dungChuyenMon: boolean;
  // Đội xuồng/ca nô được giao dù không có đường thuỷ tới nạn nhân (không còn đội nào khác).
  khongDuongThuy: boolean;
}

// Dùng chung cho findById() và findMyActive() — cùng shape cột, chỉ khác WHERE.
const SOS_DETAIL_SELECT = `
  SELECT s.id, s.victim_id, s.type, s.status, s.description, s.image_url,
         s.ward_code, s.false_alarm_count, s.cancel_deadline, s.location_estimated,
         s.severity, s.severity_source, s.people_count, s.triage_answers,
         s.created_at, s.updated_at, s.resolved_at, s.assigned_team_id,
         ST_Y(s.location::geometry) AS lat,
         ST_X(s.location::geometry) AS lng,
         u.name AS victim_name, u.phone AS victim_phone,
         u.phone_verified AS victim_phone_verified,
         rt.name AS team_name, rt.status AS team_status, rt.leader_id AS team_leader_id,
         ST_Y(rt.current_location::geometry) AS team_lat,
         ST_X(rt.current_location::geometry) AS team_lng
  FROM sos_requests s
  JOIN users u ON u.id = s.victim_id
  LEFT JOIN rescue_teams rt ON rt.id = s.assigned_team_id
`;

export interface CreateSosResult {
  id: string;
  type: SosType;
  status: SosStatus;
  ward_code: string | null;
  created_at: Date;
  cancel_deadline: Date;
  location_estimated: boolean;
  severity: SosSeverity;
  severity_source: SeveritySource;
}

export interface SosListRow {
  id: string;
  type: SosType;
  status: SosStatus;
  ward_code: string | null;
  created_at: Date;
  lat: number;
  lng: number;
  location_estimated: boolean;
  // NULL với SOS tạo trước gis/15 mà chưa được backfill — frontend lấy cấp mặc định theo loại.
  severity: SosSeverity | null;
  severity_source: SeveritySource;
  people_count: number | null;
  victim_name: string;
  victim_phone: string;
  // false = SĐT chưa xác minh (tự đăng ký, chưa có OTP) — chỉ huy nên gọi lại xác nhận.
  victim_phone_verified: boolean;
}

// Câu trả lời phân loại lưu trong sos_requests.triage_answers (JSONB).
export interface TriageAnswers {
  fireLocation?: FireLocation;
  items: string[];
  peopleCount?: number;
  answeredAt: string;
}

export interface SosSeverityResult {
  sosId: string;
  severity: SosSeverity;
  severitySource: SeveritySource;
  peopleCount: number | null;
}

interface SosSeverityRow {
  id: string;
  victim_id: string;
  type: SosType;
  status: SosStatus;
  ward_code: string | null;
  assigned_team_id: string | null;
  severity: SosSeverity | null;
  severity_source: SeveritySource;
  people_count?: number | null;
}

interface SosRequestRow {
  id: string;
  victim_id: string;
  type: SosType;
  status: SosStatus;
  description: string | null;
  image_url: string | null;
  assigned_team_id: string | null;
  ward_code: string | null;
  false_alarm_count: number;
  cancel_deadline: Date;
  created_at: Date;
  updated_at: Date;
}

interface SosDetailRow {
  id: string;
  victim_id: string;
  type: SosType;
  status: SosStatus;
  description: string | null;
  image_url: string | null;
  ward_code: string | null;
  false_alarm_count: number;
  cancel_deadline: Date;
  location_estimated: boolean;
  severity: SosSeverity | null;
  severity_source: SeveritySource;
  people_count: number | null;
  triage_answers: TriageAnswers | null;
  created_at: Date;
  updated_at: Date;
  resolved_at: Date | null;
  lat: number;
  lng: number;
  assigned_team_id: string | null;
  team_name: string | null;
  team_status: RescueTeamStatus | null;
  // leader_id của đội được giao (null nếu chưa giao đội nào) — dùng để rescuer xem được
  // SOS của chính đội mình dù SOS nằm ở xã khác (xem findById()/findAll() bên dưới).
  team_leader_id: string | null;
  // Vị trí GPS gần nhất đội được giao đã gửi lên (null nếu chưa giao đội / đội chưa từng gửi
  // GPS) — victim dùng để thấy đội đang tới (Fix #2, CLAUDE.md Mục 15.11).
  team_lat: number | null;
  team_lng: number | null;
  victim_name: string;
  victim_phone: string;
  // false = SĐT chưa xác minh (tự đăng ký, chưa có OTP) — chỉ huy nên gọi lại xác nhận.
  victim_phone_verified: boolean;
}

interface SosTimelineRow {
  id: string;
  actor_id: string;
  action: string;
  note: string | null;
  created_at: Date;
}

export interface SosHistoryRow {
  id: string;
  type: SosType;
  status: SosStatus;
  description: string | null;
  image_url: string | null;
  location_estimated: boolean;
  created_at: Date;
  resolved_at: Date | null;
  lat: number;
  lng: number;
  team_name: string | null;
}

export interface SosHistoryPage {
  items: SosHistoryRow[];
  total: number;
  page: number;
  limit: number;
}

export interface SosDetailResult extends SosDetailRow {
  timeline: SosTimelineRow[];
}

interface SosStatusRow {
  status: SosStatus;
  ward_code: string | null;
  assigned_team_id: string | null;
  // Chỉ assign() lấy cột này (cho nội dung thông báo đẩy gửi trưởng đội).
  type?: SosType;
}

interface RescueTeamStatusRow {
  status: RescueTeamStatus;
}

export interface AssignSosResult {
  sosId: string;
  teamId: string;
  status: SosStatus;
  wardCode: string | null;
  updatedAt: string;
}

export interface ReassignSosResult extends AssignSosResult {
  previousTeamId: string;
}

// Đổi đội được khi đội cũ chưa tới nơi. 'arrived' trở đi thì đội đã ở hiện trường — không đổi.
const REASSIGNABLE_STATUSES: readonly SosStatus[] = ['assigned', 'in_progress'];

export interface UpdateSosStatusResult {
  sosId: string;
  status: SosStatus;
  updatedAt: string;
}

export interface CancelSosResult {
  sosId: string;
  status: 'cancelled';
  penaltyApplied: boolean;
  accountFlagged: boolean;
}

const LATE_CANCEL_FLAG_THRESHOLD = 3;

// 409 khi trạng thái vừa đổi ở nơi khác giữa lúc kiểm và lúc ghi (câu ghi có điều kiện không khớp dòng nào).
const LOI_SOS_VUA_DOI =
  'SOS vừa được cập nhật ở nơi khác — tải lại rồi thử lại';
const LOI_DOI_VUA_BAN = 'Đội cứu hộ vừa nhận nhiệm vụ khác — chọn đội khác';

@Injectable()
export class SosService {
  private readonly logger = new Logger(SosService.name);
  // sosId → tuyến đội → nạn nhân vừa tính (xem TEAM_ROUTE_CACHE_MS), kèm khoá = đội + phương tiện của đội +
  // vị trí đội lúc tính: chỉ dùng lại khi cả ba còn y nguyên (đổi đội/đổi phương tiện/đội gửi GPS mới → tính lại).
  private readonly teamRouteCache = new Map<
    string,
    { at: number; khoa: string; route: RouteResult }
  >();

  constructor(
    @InjectRepository(SosRequest) private sosRepo: Repository<SosRequest>,
    private dataSource: DataSource,
    private sosGateway: SosGateway,
    private notifications: NotificationsService,
    private gisService: GisService,
    private routingService: RoutingService,
    private push: PushService,
  ) {}

  // F-PWA-05 — thông báo đẩy chỉ là kênh BÁO THÊM: không await (không làm chậm response) và
  // nuốt lỗi tại đây (PushService đã tự nuốt, đây là lớp chặn thứ hai cho chắc).
  private baoDay(viec: Promise<void>): void {
    viec.catch((err: unknown) => {
      this.logger.warn(`Thông báo đẩy lỗi: ${(err as Error).message}`);
    });
  }

  async create(dto: CreateSosDto, victim: User): Promise<CreateSosResult> {
    // SRS F-SOS-01: "Chỉ 1 SOS active cùng lúc/user". Trước đây KHÔNG được enforce —
    // giới hạn duy nhất là rate limit 5 SOS/giờ, nên victim bấm nút 2 lần (hoảng loạn,
    // hoặc tay run) là tạo ra 2 bản ghi: 2 đội có thể bị điều tới cùng một người, và
    // thẻ theo dõi phía victim chỉ bám được 1 cái, cái còn lại treo vô chủ.
    //
    // ⚠️ Đây là phép chặn ở tầng ứng dụng nên VẪN CÒN khe hở đua (race): 2 request gửi
    // đúng cùng lúc có thể cùng qua được phép kiểm này rồi cùng INSERT. Bịt kín phải dùng
    // unique partial index dưới DB (`WHERE status NOT IN (...)`) — cần chạy migration tay
    // trên Supabase, chưa làm. Với rate limit 5/giờ sẵn có thì khe hở này rất hẹp, nhưng
    // ghi rõ ra để người sau biết đây không phải bảo đảm tuyệt đối.
    const dangHoatDong = await this.dataSource.query<{ id: string }[]>(
      `SELECT id FROM sos_requests
       WHERE victim_id = $1 AND NOT (status = ANY($2))
       LIMIT 1`,
      [victim.id, SOS_TERMINAL_STATUSES],
    );
    if (dangHoatDong[0]) {
      throw new ConflictException(
        'Bạn đang có một yêu cầu cứu trợ chưa kết thúc. Hãy theo dõi hoặc huỷ yêu cầu đó trước khi gửi yêu cầu mới.',
      );
    }

    const cancelDeadline = new Date();
    cancelDeadline.setMinutes(cancelDeadline.getMinutes() + 3);

    // Dùng raw query để lưu geometry PostGIS
    // LƯU Ý: ST_MakePoint(longitude, latitude) — lng TRƯỚC, lat SAU
    // ward_code KHÔNG truyền thủ công — trigger trg_sos_set_ward tự suy ra
    // từ location qua ST_Contains (xem gis/03-migrate-existing-tables.sql),
    // tin tọa độ GPS thật thay vì districtCode/wardCode client tự khai.
    const result = await this.dataSource.query<CreateSosResult[]>(
      `
      INSERT INTO sos_requests
        (victim_id, location, type, status, description,
         image_url, cancel_deadline, location_estimated, severity, severity_source)
      VALUES ($1, ST_SetSRID(ST_MakePoint($2, $3), 4326),
              $4, 'pending', $5, $6, $7, $8, $9, 'default')
      RETURNING id, type, status, ward_code, created_at, cancel_deadline, location_estimated,
                severity, severity_source
    `,
      [
        victim.id,
        dto.lng,
        dto.lat,
        dto.type,
        dto.description || null,
        dto.imageUrl || null,
        cancelDeadline,
        dto.locationEstimated ?? false,
        // Cấp mặc định theo loại; nạn nhân trả lời câu hỏi phân loại SAU khi gửi (PATCH /:id/triage).
        defaultSeverity(dto.type),
      ],
    );
    const sos = result[0];

    // CLAUDE.md Mục 10 bước 4: tự động phân công đội gần nhất NGAY lúc tạo, thay vì luôn
    // để 'pending' chờ commander bấm tay — trước đây đây là khoảng lệch giữa spec và code
    // thật (xem CLAUDE.md Mục 15.6). Không tìm thấy đội nào sẵn sàng trong bán kính thì
    // giữ nguyên 'pending', y hệt hành vi cũ (commander vẫn phân công tay được qua
    // PATCH /:id/assign — endpoint đó không đổi).
    const severity: SosSeverity = sos.severity ?? defaultSeverity(dto.type);
    const assignedTeamId = await this.tryAutoAssignNearestTeam(
      sos.id,
      dto.lat,
      dto.lng,
      victim,
      // Ca cấp 4: ưu tiên đội đúng chuyên môn trong cùng bán kính (Mục 15.41).
      severity === 4 ? chuyenMonCan(dto.type) : null,
    );
    if (assignedTeamId) sos.status = 'assigned';

    const payload: SosNewPayload = {
      sosId: sos.id,
      victimId: victim.id,
      victimName: victim.name,
      victimPhone: victim.phone,
      victimPhoneVerified: victim.phoneVerified,
      type: sos.type,
      status: sos.status,
      lat: dto.lat,
      lng: dto.lng,
      locationEstimated: sos.location_estimated,
      severity: sos.severity,
      wardCode: sos.ward_code ?? '',
      createdAt: sos.created_at.toISOString(),
      cancelDeadline: sos.cancel_deadline.toISOString(),
    };
    this.sosGateway.vaoPhongSos(victim.id, sos.id);
    this.sosGateway.emitNewSos(sos.ward_code ?? '', payload);

    // Rescuer đội được auto-assign lắng nghe 'sos:updated' (đúng event RescuerView.vue đã
    // dùng cho trường hợp commander phân công tay) để thêm nhiệm vụ mới vào danh sách —
    // tái dùng nguyên payload/route lắng nghe sẵn có, không cần sửa gì ở frontend.
    if (assignedTeamId) {
      this.sosGateway.emitSosUpdated(sos.id, sos.ward_code ?? '', {
        sosId: sos.id,
        status: 'assigned',
        wardCode: sos.ward_code ?? '',
        assignedTeamId,
        updatedAt: new Date().toISOString(),
      });
    }

    if (assignedTeamId) {
      this.baoDay(this.push.baoDoiDuocGiao(sos.id, assignedTeamId, sos.type));
      this.baoDay(this.push.baoNanNhan(sos.id, 'assigned'));
    } else {
      this.baoDay(this.push.baoSosMoiChuaCoDoi(sos.id, sos.type, severity));
    }

    // await để đảm bảo lời gọi SMS thực sự chạy trước khi request kết thúc,
    // nhưng NotificationsService tự nuốt lỗi (không throw) nên không block response 201.
    await this.notifications.sendSosSms({
      id: sos.id,
      lat: dto.lat,
      lng: dto.lng,
      type: sos.type,
      victimName: victim.name,
      victimPhone: victim.phone,
    });

    return sos;
  }

  // Giữ phương án "đường xuyên vùng cảnh báo" đến nhanh hơn trong 2 phương án.
  private nhanhHon<T extends RoutableNearestTeam>(
    cu: { team: T; travel: TravelEstimate; closerSkipped: number } | null,
    moi: { team: T; travel: TravelEstimate; closerSkipped: number },
  ): { team: T; travel: TravelEstimate; closerSkipped: number } {
    return cu && cu.travel.duration_seconds <= moi.travel.duration_seconds
      ? cu
      : {
          team: moi.team,
          travel: moi.travel,
          closerSkipped: moi.closerSkipped,
        };
  }

  // Trả về id đội vừa được gán, hoặc null nếu không có đội nào sẵn sàng trong bán kính —
  // SOS giữ nguyên 'pending' trong trường hợp đó (đúng luồng cũ, commander phân công tay).
  private async tryAutoAssignNearestTeam(
    sosId: string,
    lat: number,
    lng: number,
    victim: User,
    chuyenMon: string | null = null,
  ): Promise<string | null> {
    // App cứu hộ: SOS đã INSERT thì KHÔNG được mất tín hiệu vì bước chọn đội hỏng (DB lỗi, chưa chạy migration
    // gis/18 nên thiếu cột vehicle, dịch vụ tìm đường sập...). Bước CHỌN chỉ đọc, không ghi gì nên bọc lỗi an toàn:
    // lỗi → coi như không có đội, SOS giữ 'pending' để commander phân công tay. Phần GHI ở dưới thì KHÔNG bọc,
    // tránh để lại trạng thái nửa chừng (SOS 'assigned' trong DB nhưng báo 'pending').
    let choice: AutoAssignChoice | null;
    try {
      choice = await this.chooseAutoAssignTeam(sosId, lat, lng, chuyenMon);
    } catch (e: unknown) {
      const message = e instanceof Error ? e.message : String(e);
      this.logger.error(
        `SOS ${sosId}: chọn đội tự động lỗi — giữ 'pending' cho commander phân công tay: ${message}`,
      );
      return null;
    }
    if (!choice) return null;
    const {
      chosen,
      travel,
      closerSkipped,
      crossesHazard,
      dungChuyenMon,
      khongDuongThuy,
    } = choice;
    const doi = chosen;
    // actor_id gán cho chính victim — không có "commander" nào thao tác ở bước tự động
    // này, nhưng actor_id tham chiếu users.id nên không gán được giá trị hệ thống/null;
    // note phân biệt rõ đây là hành động tự động, không phải victim tự bấm.
    const phut = travel
      ? Math.max(1, Math.round(travel.duration_seconds / 60))
      : 0;
    const boQua =
      closerSkipped > 0
        ? `; bỏ qua ${closerSkipped} đội gần hơn vì đường bị chặn hoặc đi lâu hơn`
        : '';
    const chuyenTxt = dungChuyenMon
      ? `; ca nguy kịch — ưu tiên đội đúng chuyên môn (${chuyenMon})`
      : '';
    const note = khongDuongThuy
      ? `Tự động phân công đội gần nhất: ${chosen.name} (đội đi xuồng/ca nô nhưng không có đường thuỷ tới nạn nhân — đội cần đổi phương tiện hoặc chỉ huy đổi đội)`
      : travel && chosen.vehicle === 'boat'
        ? `Tự động phân công đội: ${chosen.name} (xuồng/ca nô, đường thuỷ ~${phut} phút${boQua})`
        : crossesHazard
          ? `Tự động phân công đội: ${chosen.name} (đường bộ ~${phut} phút, KHÔNG có đường tránh vùng cảnh báo chặn đường — tuyến đi xuyên vùng cảnh báo, cần thận trọng${boQua})`
          : travel
            ? `Tự động phân công đội: ${chosen.name} (đường bộ ~${phut} phút, đã tránh vùng cảnh báo${boQua})`
            : `Tự động phân công đội gần nhất: ${chosen.name}`;
    const noteDayDu = chuyenTxt ? `${note}${chuyenTxt}` : note;
    try {
      await this.dataSource.transaction(async (m) => {
        const [sosCapNhat] = await m.query<[{ id: string }[], number]>(
          `UPDATE sos_requests SET assigned_team_id=$2, status='assigned', updated_at=NOW()
           WHERE id=$1 AND status='pending' RETURNING id`,
          [sosId, doi.id],
        );
        if (!sosCapNhat[0])
          throw new ConflictException('SOS vừa đổi trạng thái');
        if (!(await this.nhanDoi(m, doi.id))) {
          throw new ConflictException('Đội vừa nhận nhiệm vụ khác');
        }
        await m.query(
          `INSERT INTO sos_timeline (sos_id, actor_id, action, note) VALUES ($1, $2, 'assigned', $3)`,
          [sosId, victim.id, noteDayDu],
        );
      });
    } catch (err) {
      if (!(err instanceof ConflictException)) throw err;
      // Đội vừa bị SOS khác nhận (hoặc SOS vừa bị huỷ): giữ 'pending', commander phân công tay.
      this.logger.warn(
        `SOS ${sosId}: đội ${doi.name} vừa nhận nhiệm vụ khác — giữ pending`,
      );
      return null;
    }

    return doi.id;
  }

  // Bước CHỌN đội (chỉ đọc, không ghi DB) — xem tryAutoAssignNearestTeam.
  private async chooseAutoAssignTeam(
    sosId: string,
    lat: number,
    lng: number,
    chuyenMon: string | null = null,
  ): Promise<AutoAssignChoice | null> {
    // Chọn đội theo 2 tầng bán kính (SRS F-GIS-01). Mỗi tầng lấy vài đội gần nhất theo đường
    // chim bay rồi để RoutingService chọn đội ĐẾN NHANH NHẤT theo đường bộ thật, đã né các vùng
    // cảnh báo chặn đường (sạt lở, cây đổ...). Đội bị chặn hẳn sẽ bị loại và đội kế tiếp (vẫn
    // 'available', tức chưa được phân công — findNearestTeams chỉ trả đội 'available') được xét.
    // Hết cả 2 tầng mà không chọn được ai → null, SOS giữ 'pending' cho commander phân công tay.
    const tried = new Set<string>();
    let chosen: RoutableNearestTeam | null = null;
    let travel: TravelEstimate | null = null;
    let closerSkipped = 0;
    let dungChuyenMon = false;
    // Đội chỉ có đường XUYÊN vùng cảnh báo chặn đường (không có đường tránh). Chỉ dùng làm phương án CUỐI: nếu
    // ở bán kính xa hơn có đội đi đường sạch thì ưu tiên đội đó (xuyên sạt lở có thể không đi nổi); hết cả 2 tầng
    // mà vẫn không có đội đường sạch thì GIAO đội xuyên nhanh nhất thay vì để SOS 'pending' im lặng.
    let throughHazard: {
      team: RoutableNearestTeam;
      travel: TravelEstimate;
      closerSkipped: number;
    } | null = null;

    // Đội xuồng/ca nô không có đường thuỷ tới nạn nhân: xếp sau cả đội phải xuyên vùng cảnh báo, nhưng vẫn giao khi
    // không còn ai (đội có thể đổi phương tiện) thay vì bỏ rơi SOS.
    let noWaterway: RoutableNearestTeam | null = null;

    for (const tier of AUTO_ASSIGN_TIERS) {
      const found = await this.gisService.findNearestTeams(
        lat,
        lng,
        tier.radiusM,
        tier.candidates,
      );
      const candidates = found.filter((t) => !tried.has(t.id));
      candidates.forEach((t) => tried.add(t.id));
      if (candidates.length === 0) continue;

      // Ca cấp 4 (Mục 15.41): trong CÙNG bán kính, xét trước các đội đúng chuyên môn. Có đội
      // đúng chuyên môn đi được (đường sạch hoặc chưa có cảnh báo) thì giao luôn; không có / bị
      // chặn hẳn / chỉ có đường xuyên cảnh báo → xét như cũ trên MỌI đội của bán kính này.
      // Không vượt sang bán kính xa hơn chỉ để tìm đội chuyên: ca nguy kịch cần đội tới sớm.
      // Đội chuyên môn đã tính đường ở lượt trên thì không gọi ORS lại cho nó ở lượt chung
      // (tốn hạn mức free tier); kết quả "chỉ có đường xuyên cảnh báo" của nó vẫn giữ làm dự phòng.
      let conLai = candidates;
      if (chuyenMon) {
        const chuyen = candidates.filter((t) =>
          (t.specialties ?? []).includes(chuyenMon),
        );
        if (chuyen.length > 0) {
          const p = await this.routingService.pickBestTeamByRoad(
            chuyen,
            lat,
            lng,
          );
          if (p.team && (p.mode === 'road' || p.mode === 'straight_line')) {
            chosen = p.team;
            travel = p.travel;
            closerSkipped = p.closerSkipped;
            dungChuyenMon = true;
            break;
          }
          if (p.mode === 'through_hazard') {
            throughHazard = this.nhanhHon(throughHazard, p);
          }
          if (p.mode === 'no_waterway') noWaterway ??= p.team;
          conLai = candidates.filter((t) => !chuyen.includes(t));
          if (conLai.length === 0) continue;
        }
      }

      const pick = await this.routingService.pickBestTeamByRoad(
        conLai,
        lat,
        lng,
      );
      if (pick.mode === 'through_hazard') {
        throughHazard = this.nhanhHon(throughHazard, pick);
        this.logger.warn(
          `SOS ${sosId}: ${conLai.length} đội trong ${tier.radiusM / 1000}km không có đường tránh vùng cảnh báo chặn đường`,
        );
        continue;
      }
      if (pick.mode === 'no_waterway') {
        noWaterway ??= pick.team;
        continue;
      }
      if (pick.team) {
        chosen = pick.team;
        travel = pick.travel;
        closerSkipped = pick.closerSkipped;
        break;
      }
      this.logger.warn(
        `SOS ${sosId}: ${conLai.length} đội trong ${tier.radiusM / 1000}km đều bị cảnh báo chặn đường tới nạn nhân`,
      );
    }
    let crossesHazard = false;
    if (!chosen && throughHazard) {
      chosen = throughHazard.team;
      travel = throughHazard.travel;
      closerSkipped = throughHazard.closerSkipped;
      crossesHazard = true;
      this.logger.warn(
        `SOS ${sosId}: không đội nào có đường tránh vùng cảnh báo — giao đội ${chosen.name}, tuyến đi xuyên vùng cảnh báo`,
      );
    }
    const khongDuongThuy = !chosen && noWaterway !== null;
    if (khongDuongThuy) {
      chosen = noWaterway;
      this.logger.warn(
        `SOS ${sosId}: chỉ còn đội xuồng/ca nô không có đường thuỷ tới nạn nhân — vẫn giao, đội phải đổi phương tiện`,
      );
    }
    if (!chosen) return null;
    return {
      chosen,
      travel,
      closerSkipped,
      crossesHazard,
      dungChuyenMon,
      khongDuongThuy,
    };
  }

  // Nhận đội trong CÙNG câu ghi với điều kiện còn 'available' — đọc trạng thái rồi mới ghi thì 2 SOS
  // tạo cùng lúc (hoặc commander bấm đúng lúc tự phân công) cùng nhận được 1 đội.
  private async nhanDoi(
    m: Pick<EntityManager, 'query'>,
    teamId: string,
  ): Promise<boolean> {
    const [dong] = await m.query<[{ id: string }[], number]>(
      `UPDATE rescue_teams SET status = 'busy', updated_at = NOW()
       WHERE id = $1 AND status = 'available' RETURNING id`,
      [teamId],
    );
    return dong.length > 0;
  }

  // Nhả đội về 'available' chỉ khi đội không còn SOS nào đang làm (đội có thể đang giữ SOS khác).
  private async nhaDoiNeuRanh(
    m: Pick<EntityManager, 'query'>,
    teamId: string,
  ): Promise<void> {
    await m.query(
      `UPDATE rescue_teams SET status = 'available', updated_at = NOW()
       WHERE id = $1 AND NOT EXISTS (
         SELECT 1 FROM sos_requests
         WHERE assigned_team_id = $1 AND status IN ('assigned', 'in_progress', 'arrived')
       )`,
      [teamId],
    );
  }

  async findAll(
    user: User,
    filters: { status?: string } = {},
  ): Promise<SosListRow[]> {
    let q = `SELECT s.id, s.type, s.status, s.ward_code, s.created_at, s.location_estimated,
             s.assigned_team_id, s.severity, s.severity_source, s.people_count,
             ST_Y(s.location::geometry) AS lat,
             ST_X(s.location::geometry) AS lng,
             u.name AS victim_name, u.phone AS victim_phone,
             u.phone_verified AS victim_phone_verified
             FROM sos_requests s JOIN users u ON u.id = s.victim_id WHERE 1=1`;
    const params: unknown[] = [];
    let i = 1;
    if (user.role === 'victim') {
      q += ` AND s.victim_id = $${i++}`;
      params.push(user.id);
    }
    if (user.role === 'rescuer') {
      // Cùng lý do với findById() ở trên: cùng xã (đi tuần) HOẶC đội của chính rescuer
      // được giao SOS đó, dù SOS ở xã khác.
      q += ` AND (s.ward_code = $${i++} OR s.assigned_team_id IN (SELECT id FROM rescue_teams WHERE leader_id = $${i++}))`;
      params.push(user.wardCode, user.id);
    }
    if (filters.status) {
      const statuses = filters.status
        .split(',')
        .filter((s): s is (typeof SOS_STATUSES)[number] =>
          (SOS_STATUSES as readonly string[]).includes(s),
        );
      if (statuses.length) {
        q += ` AND s.status = ANY($${i++}::text[])`;
        params.push(statuses);
      }
    }
    // SOS chưa kết thúc xếp trước và KHÔNG bị cắt: giới hạn = số SOS chưa kết thúc toàn tỉnh + 50 ca
    // đã kết thúc gần nhất. Cắt cứng 50 trước đây làm ca chờ lâu nhất biến khỏi bảng lúc thiên tai.
    const k = i++;
    params.push(SOS_TERMINAL_STATUSES);
    q += ` ORDER BY (s.status = ANY($${k}::text[])), s.created_at DESC
           LIMIT (SELECT COUNT(*) FROM sos_requests WHERE NOT (status = ANY($${k}::text[]))) + 50`;
    return this.dataSource.query<SosListRow[]>(q, params);
  }

  async cancel(sosId: string, user: User): Promise<CancelSosResult> {
    const rows = await this.dataSource.query<SosRequestRow[]>(
      `SELECT * FROM sos_requests WHERE id = $1`,
      [sosId],
    );
    if (!rows[0]) throw new NotFoundException('Không tìm thấy SOS');
    if (rows[0].victim_id !== user.id)
      throw new ForbiddenException('Không có quyền');
    if (['resolved', 'cancelled', 'false_alarm'].includes(rows[0].status))
      throw new BadRequestException('SOS đã kết thúc');
    const noPenalty = new Date() < new Date(rows[0].cancel_deadline);
    const penaltyApplied = !noPenalty;

    // Chỉ huỷ khi SOS VẪN ở trạng thái vừa đọc — đội vừa báo hoàn tất / commander vừa đổi đội thì
    // không ghi đè. Đội nhả là đội ĐANG ở trên dòng lúc ghi (RETURNING), không phải đội đọc trước đó.
    let accountFlagged = user.isFlagged;
    const teamIdLucHuy = await this.dataSource.transaction(async (m) => {
      const [huy] = await m.query<
        [{ assigned_team_id: string | null }[], number]
      >(
        `UPDATE sos_requests SET status='cancelled', updated_at=NOW()${
          penaltyApplied ? ', false_alarm_count = false_alarm_count + 1' : ''
        } WHERE id=$1 AND status=$2 RETURNING assigned_team_id`,
        [sosId, rows[0].status],
      );
      if (!huy[0]) {
        throw new ConflictException(LOI_SOS_VUA_DOI);
      }
      // SOS đã có đội thì nhả đội — không thì đội kẹt 'busy' (cùng quy tắc với updateStatus()).
      if (huy[0].assigned_team_id) {
        await this.nhaDoiNeuRanh(m, huy[0].assigned_team_id);
      }

      // Quy tắc Mục 10: huỷ trễ (sau cancel_deadline) 3 lần → tài khoản bị flag.
      // Không chặn login/gửi SOS khi bị flag — đây là app cứu hộ, chặn tín hiệu
      // khẩn cấp vì lịch sử huỷ trễ rủi ro hơn nhiều so với vài lần báo giả.
      // Flag chỉ để hiện cảnh báo cho victim + hiển thị cho commander.
      if (penaltyApplied) {
        // UPDATE...RETURNING: TypeORM trả tuple [rows, affectedCount], KHÔNG phải mảng rows
        // thẳng như SELECT/INSERT — phải destructure [updated] (xem CLAUDE.md Mục 15.11).
        const [updated] = await m.query<
          [{ late_cancel_count: number; is_flagged: boolean }[], number]
        >(
          `UPDATE users SET late_cancel_count = late_cancel_count + 1,
             is_flagged = (late_cancel_count + 1) >= $2, updated_at = NOW()
           WHERE id = $1
           RETURNING late_cancel_count, is_flagged`,
          [user.id, LATE_CANCEL_FLAG_THRESHOLD],
        );
        accountFlagged = updated[0].is_flagged;
      }
      return huy[0].assigned_team_id;
    });

    // Báo ngay cho commander (Dashboard), đội được giao (RescuerView hiện toast "nạn nhân đã huỷ")
    // và các tab khác của nạn nhân — trước đây cancel() không phát gì, phải F5 mới thấy.
    const wardCode = rows[0].ward_code ?? '';
    const payload: SosUpdatedPayload = {
      sosId,
      status: 'cancelled',
      wardCode,
      penaltyApplied,
      updatedAt: new Date().toISOString(),
    };
    if (teamIdLucHuy) payload.assignedTeamId = teamIdLucHuy;
    this.sosGateway.emitSosUpdated(sosId, wardCode, payload);

    return { sosId, status: 'cancelled', penaltyApplied, accountFlagged };
  }

  // Mức độ khẩn cấp (docs/phan-loai-muc-do-sos.md, CLAUDE.md Mục 15.37). Câu hỏi hiện SAU khi SOS đã
  // gửi nên không bao giờ làm chậm tín hiệu cứu hộ; bỏ qua thì giữ cấp mặc định theo loại.
  private async loadForSeverity(sosId: string): Promise<SosSeverityRow> {
    const rows = await this.dataSource.query<SosSeverityRow[]>(
      `SELECT id, victim_id, type, status, ward_code, assigned_team_id,
              severity, severity_source, people_count
       FROM sos_requests WHERE id = $1`,
      [sosId],
    );
    if (!rows[0]) throw new NotFoundException('Không tìm thấy SOS');
    if (SOS_TERMINAL_STATUSES.includes(rows[0].status))
      throw new BadRequestException('SOS đã kết thúc');
    return rows[0];
  }

  // Ca vừa lên cấp 4 mà CHƯA có đội (Mục 15.41) → báo đẩy chỉ huy, không chờ họ nhìn Dashboard.
  private baoNeuVuaLenCap4(sos: SosSeverityRow, moi: SosSeverity): void {
    const cu = sos.severity ?? defaultSeverity(sos.type);
    if (
      moi === 4 &&
      cu < 4 &&
      sos.status === 'pending' &&
      !sos.assigned_team_id
    )
      this.baoDay(this.push.baoSosMoiChuaCoDoi(sos.id, sos.type, 4));
  }

  private emitSeverity(sos: SosSeverityRow, result: SosSeverityResult): void {
    const wardCode = sos.ward_code ?? '';
    const payload: SosSeverityUpdatedPayload = {
      ...result,
      wardCode,
      updatedAt: new Date().toISOString(),
    };
    if (sos.assigned_team_id) payload.assignedTeamId = sos.assigned_team_id;
    this.sosGateway.emitSosSeverityUpdated(sos.id, wardCode, payload);
  }

  async submitTriage(
    sosId: string,
    dto: TriageSosDto,
    victim: User,
  ): Promise<SosSeverityResult> {
    const sos = await this.loadForSeverity(sosId);
    if (sos.victim_id !== victim.id)
      throw new ForbiddenException('Không có quyền');
    if (dto.fireLocation && sos.type !== 'fire')
      throw new BadRequestException('Chỉ SOS loại cháy mới chọn nơi cháy');
    const items = [...new Set(dto.items)];
    const unknown = unknownTriageItems(sos.type, dto.fireLocation, items);
    if (unknown.length > 0)
      throw new BadRequestException(
        `Câu hỏi không thuộc loại sự cố này: ${unknown.join(', ')}`,
      );

    const computed = computeSeverity({
      type: sos.type,
      fireLocation: dto.fireLocation,
      items,
      peopleCount: dto.peopleCount,
    });
    // Điều phối đã gọi xác minh và chỉnh tay → cấp của điều phối thắng; vẫn lưu câu trả lời để xem lại.
    const byCommander = sos.severity_source === 'commander';
    const severity: SosSeverity = byCommander
      ? (sos.severity ?? defaultSeverity(sos.type))
      : computed;
    const severitySource: SeveritySource = byCommander ? 'commander' : 'triage';
    const peopleCount = dto.peopleCount ?? null;
    const answers: TriageAnswers = {
      items,
      answeredAt: new Date().toISOString(),
    };
    if (dto.fireLocation) answers.fireLocation = dto.fireLocation;
    if (dto.peopleCount) answers.peopleCount = dto.peopleCount;

    await this.dataSource.query(
      `UPDATE sos_requests
       SET severity = $2, severity_source = $3, people_count = $4,
           triage_answers = $5::jsonb, updated_at = NOW()
       WHERE id = $1`,
      [sosId, severity, severitySource, peopleCount, JSON.stringify(answers)],
    );
    this.baoNeuVuaLenCap4(sos, severity);
    const group = triageGroupOf(sos.type, dto.fireLocation);
    const note = byCommander
      ? `Nạn nhân trả lời câu hỏi phân loại (${group}) → cấp ${computed}; giữ cấp ${severity} do điều phối đã chỉnh`
      : `Nạn nhân trả lời câu hỏi phân loại (${group}) → cấp ${severity}`;
    await this.dataSource.query(
      `INSERT INTO sos_timeline (sos_id, actor_id, action, note) VALUES ($1, $2, $3, $4)`,
      [sosId, victim.id, 'triage', note],
    );

    const result: SosSeverityResult = {
      sosId,
      severity,
      severitySource,
      peopleCount,
    };
    this.emitSeverity(sos, result);
    return result;
  }

  async setSeverity(
    sosId: string,
    severity: SosSeverity,
    reason: string | undefined,
    commander: User,
  ): Promise<SosSeverityResult> {
    const sos = await this.loadForSeverity(sosId);
    const oldSeverity = sos.severity ?? defaultSeverity(sos.type);

    await this.dataSource.query(
      `UPDATE sos_requests
       SET severity = $2, severity_source = $3, updated_at = NOW()
       WHERE id = $1`,
      [sosId, severity, 'commander'],
    );
    this.baoNeuVuaLenCap4(sos, severity);
    const lyDo = reason?.trim() ? `. Lý do: ${reason.trim()}` : '';
    await this.dataSource.query(
      `INSERT INTO sos_timeline (sos_id, actor_id, action, note) VALUES ($1, $2, $3, $4)`,
      [
        sosId,
        commander.id,
        'severity_changed',
        `Điều phối chỉnh mức độ: cấp ${oldSeverity} → cấp ${severity}${lyDo}`,
      ],
    );

    const result: SosSeverityResult = {
      sosId,
      severity,
      severitySource: 'commander',
      peopleCount: sos.people_count ?? null,
    };
    this.emitSeverity(sos, result);
    return result;
  }

  async findById(sosId: string, user: User): Promise<SosDetailResult> {
    const rows = await this.dataSource.query<SosDetailRow[]>(
      `${SOS_DETAIL_SELECT} WHERE s.id = $1`,
      [sosId],
    );
    const sos = rows[0];
    if (!sos) throw new NotFoundException('Không tìm thấy SOS');
    if (user.role === 'victim' && sos.victim_id !== user.id) {
      throw new ForbiddenException('Không có quyền');
    }
    // Rescuer xem được nếu SOS cùng xã (đi tuần khu vực) HOẶC đội của chính họ được giao
    // SOS này — phân công tự động/tay chọn đội gần nhất theo GPS, không theo ranh giới xã,
    // nên đội có thể được giao SOS ở xã khác (xem CLAUDE.md Mục 15.10).
    if (
      user.role === 'rescuer' &&
      sos.ward_code !== user.wardCode &&
      sos.team_leader_id !== user.id
    ) {
      throw new ForbiddenException('Không có quyền');
    }

    return this.attachTimeline(sos);
  }

  // SOS đang hoạt động (chưa resolved/cancelled/false_alarm) của chính victim đang gọi —
  // dùng để frontend khôi phục marker/thẻ theo dõi sau khi F5 mất hết state trong RAM
  // (trước đây không có cách nào hỏi lại vì GET /api/sos bị chặn với role victim, và
  // GET /api/sos/:id cần biết trước id — đúng cái bị mất lúc reload).
  async findMyActive(victim: User): Promise<SosDetailResult | null> {
    const rows = await this.dataSource.query<SosDetailRow[]>(
      `${SOS_DETAIL_SELECT}
       WHERE s.victim_id = $1
         AND NOT (s.status = ANY($2))
       ORDER BY s.created_at DESC
       LIMIT 1`,
      [victim.id, SOS_TERMINAL_STATUSES],
    );
    const sos = rows[0];
    if (!sos) return null;
    return this.attachTimeline(sos);
  }

  // F-UI-02 — lịch sử SOS của chính victim đang gọi, MỌI trạng thái (khác findMyActive chỉ lấy
  // SOS chưa kết thúc), mới nhất trước, có phân trang. Chỉ lấy cột cần cho danh sách: không
  // kèm tên/SĐT (chính người gọi) và KHÔNG kèm toạ độ hiện tại của đội cứu hộ (với SOS đã kết
  // thúc, đội đó đang làm nhiệm vụ khác — lộ vị trí đội là thừa). Timeline từng SOS xem qua
  // GET /api/sos/:id như cũ, không nhồi vào danh sách.
  // Nạn nhân xem đường đi + thời gian đến của đội được giao (kiểu Grab/Google Maps). Cùng tuyến RescuerView của
  // đội đang đi, nên cũng né vùng cảnh báo (hoặc đi xuyên có đánh dấu crosses_hazard) — xem RoutingService.findRoute.
  //
  // Trả null (KHÔNG ném lỗi) khi chưa có tuyến để vẽ: chưa giao đội, đội chưa gửi GPS, đội đã tới nơi, SOS đã kết
  // thúc, hoặc ORS lỗi/thiếu key. Đây chỉ là thông tin PHỤ — màn hình theo dõi SOS của nạn nhân (trạng thái + chấm
  // vị trí đội) vẫn phải chạy bình thường, không được toast lỗi hay vỡ chỉ vì không tính được tuyến.
  async findTeamRoute(
    sosId: string,
    victim: User,
  ): Promise<RouteResult | null> {
    const rows = await this.dataSource.query<SosDetailRow[]>(
      `${SOS_DETAIL_SELECT} WHERE s.id = $1`,
      [sosId],
    );
    const sos = rows[0];
    if (!sos) throw new NotFoundException('Không tìm thấy SOS');
    // Vị trí đội là dữ liệu nhạy cảm với người ngoài — chỉ chính nạn nhân của SOS này được xem.
    if (sos.victim_id !== victim.id) {
      throw new ForbiddenException('Không có quyền');
    }
    if (
      !TEAM_ROUTE_STATUSES.includes(sos.status) ||
      sos.team_lat === null ||
      sos.team_lng === null
    ) {
      this.teamRouteCache.delete(sosId);
      return null;
    }

    // Tuyến tính theo PHƯƠNG TIỆN CỦA ĐỘI (rescue_teams.vehicle) — đội đi bộ/xe máy cho thời gian đến khác ô tô.
    // Tra phương tiện TRƯỚC khi xét cache (truy vấn khoá chính, rất nhẹ; findTeamVehicle không bao giờ ném lỗi).
    const profile = await this.findTeamVehicle(sos.assigned_team_id);
    const now = Date.now();
    const khoa = `${sos.assigned_team_id}|${profile}|${sos.team_lat}|${sos.team_lng}`;
    const cached = this.teamRouteCache.get(sosId);
    if (
      cached &&
      cached.khoa === khoa &&
      now - cached.at < TEAM_ROUTE_CACHE_MS
    ) {
      return cached.route;
    }

    try {
      const route = await this.routingService.findRoute(
        sos.team_lat,
        sos.team_lng,
        sos.lat,
        sos.lng,
        { detailed: false, profile },
      );
      this.teamRouteCache.set(sosId, { at: now, khoa, route });
      this.pruneTeamRouteCache(now);
      return route;
    } catch (e: unknown) {
      const message = e instanceof Error ? e.message : String(e);
      this.logger.warn(
        `Không tính được tuyến đội → nạn nhân cho SOS ${sosId}: ${message}`,
      );
      return null;
    }
  }

  // Phương tiện của đội được giao. Truy vấn riêng (không nhét vào SOS_DETAIL_SELECT) để chưa chạy migration gis/18
  // thì chỉ tuyến này lùi về ô tô, còn GET /api/sos/:id và /mine/active — đường sống của nạn nhân — không bị ảnh hưởng.
  private async findTeamVehicle(teamId: string | null): Promise<RouteProfile> {
    if (!teamId) return DEFAULT_ROUTE_PROFILE;
    try {
      const rows = await this.dataSource.query<{ vehicle: string | null }[]>(
        `SELECT vehicle FROM rescue_teams WHERE id = $1`,
        [teamId],
      );
      const vehicle = rows?.[0]?.vehicle;
      return isRouteProfile(vehicle) ? vehicle : DEFAULT_ROUTE_PROFILE;
    } catch (e: unknown) {
      const message = e instanceof Error ? e.message : String(e);
      this.logger.warn(
        `Không tra được phương tiện của đội ${teamId} — tính tuyến theo ô tô: ${message}`,
      );
      return DEFAULT_ROUTE_PROFILE;
    }
  }

  // Dọn các SOS cũ khỏi bộ nhớ (SOS kết thúc thì findTeamRoute không còn được gọi để tự xoá).
  private pruneTeamRouteCache(now: number): void {
    for (const [id, entry] of this.teamRouteCache) {
      if (now - entry.at > TEAM_ROUTE_CACHE_MS * 4) {
        this.teamRouteCache.delete(id);
      }
    }
  }

  async findMyHistory(
    victim: User,
    page: number,
    limit: number,
  ): Promise<SosHistoryPage> {
    const items = await this.dataSource.query<SosHistoryRow[]>(
      `SELECT s.id, s.type, s.status, s.description, s.image_url, s.location_estimated,
              s.created_at, s.resolved_at,
              ST_Y(s.location::geometry) AS lat,
              ST_X(s.location::geometry) AS lng,
              rt.name AS team_name
       FROM sos_requests s
       LEFT JOIN rescue_teams rt ON rt.id = s.assigned_team_id
       WHERE s.victim_id = $1
       ORDER BY s.created_at DESC
       LIMIT $2 OFFSET $3`,
      [victim.id, limit, (page - 1) * limit],
    );
    const dem = await this.dataSource.query<{ total: number }[]>(
      'SELECT COUNT(*)::int AS total FROM sos_requests WHERE victim_id = $1',
      [victim.id],
    );
    return { items, total: dem[0]?.total ?? 0, page, limit };
  }

  private async attachTimeline(sos: SosDetailRow): Promise<SosDetailResult> {
    const timeline = await this.dataSource.query<SosTimelineRow[]>(
      `SELECT id, actor_id, action, note, created_at
       FROM sos_timeline WHERE sos_id = $1 ORDER BY created_at ASC`,
      [sos.id],
    );
    return { ...sos, timeline };
  }

  async assign(
    sosId: string,
    teamId: string,
    commander: User,
  ): Promise<AssignSosResult> {
    const sosRows = await this.dataSource.query<SosStatusRow[]>(
      `SELECT status, ward_code, assigned_team_id, type FROM sos_requests WHERE id = $1`,
      [sosId],
    );
    if (!sosRows[0]) throw new NotFoundException('Không tìm thấy SOS');
    if (sosRows[0].status !== 'pending') {
      throw new BadRequestException('SOS không ở trạng thái chờ phân công');
    }

    const teamRows = await this.dataSource.query<RescueTeamStatusRow[]>(
      `SELECT status FROM rescue_teams WHERE id = $1`,
      [teamId],
    );
    if (!teamRows[0]) throw new NotFoundException('Không tìm thấy đội cứu hộ');
    if (teamRows[0].status !== 'available') {
      throw new BadRequestException('Đội cứu hộ hiện không sẵn sàng');
    }

    // Kiểm ở trên chỉ để báo lỗi rõ ràng; bảo đảm thật nằm ở điều kiện của từng câu ghi, trong 1
    // transaction — tự phân công hoặc commander khác có thể chen vào giữa lúc kiểm và lúc ghi.
    const updated = await this.dataSource.transaction(async (m) => {
      // UPDATE...RETURNING trả tuple [rows, affectedCount] — xem chú thích ở cancel().
      const [dong] = await m.query<[{ updated_at: Date }[], number]>(
        `UPDATE sos_requests SET assigned_team_id=$2, status='assigned', updated_at=NOW()
         WHERE id=$1 AND status='pending' RETURNING updated_at`,
        [sosId, teamId],
      );
      if (!dong[0]) {
        throw new ConflictException(LOI_SOS_VUA_DOI);
      }
      if (!(await this.nhanDoi(m, teamId))) {
        throw new ConflictException(LOI_DOI_VUA_BAN);
      }
      await m.query(
        `INSERT INTO sos_timeline (sos_id, actor_id, action, note) VALUES ($1, $2, 'assigned', $3)`,
        [sosId, commander.id, null],
      );
      return dong;
    });

    const updatedAt = updated[0].updated_at.toISOString();
    const payload: SosUpdatedPayload = {
      sosId,
      status: 'assigned',
      wardCode: sosRows[0].ward_code ?? '',
      assignedTeamId: teamId,
      updatedAt,
    };
    this.sosGateway.emitSosUpdated(sosId, sosRows[0].ward_code ?? '', payload);
    this.baoDay(
      this.push.baoDoiDuocGiao(sosId, teamId, sosRows[0].type ?? 'other'),
    );
    this.baoDay(this.push.baoNanNhan(sosId, 'assigned'));

    return {
      sosId,
      teamId,
      status: 'assigned',
      wardCode: sosRows[0].ward_code,
      updatedAt,
    };
  }

  // Commander đổi đội cho SOS đã giao (CLAUDE.md Mục 15.40): đội đang tới bị đường chặn, hỏng
  // xe, hoặc tự phân công chọn đội đi xuyên vùng cảnh báo mà thực tế không đi nổi. SOS về lại
  // 'assigned' cho đội mới (đội mới bắt đầu từ đầu), đội cũ được trả về 'available'.
  async reassign(
    sosId: string,
    teamId: string,
    reason: string | null,
    commander: User,
  ): Promise<ReassignSosResult> {
    const sosRows = await this.dataSource.query<
      (SosStatusRow & { old_team_name: string | null })[]
    >(
      `SELECT s.status, s.ward_code, s.assigned_team_id, s.type,
              (SELECT name FROM rescue_teams WHERE id = s.assigned_team_id) AS old_team_name
       FROM sos_requests s WHERE s.id = $1`,
      [sosId],
    );
    const sos = sosRows[0];
    if (!sos) throw new NotFoundException('Không tìm thấy SOS');
    if (!REASSIGNABLE_STATUSES.includes(sos.status) || !sos.assigned_team_id) {
      throw new BadRequestException(
        sos.status === 'pending'
          ? 'SOS chưa có đội — dùng phân công đội'
          : 'Chỉ đổi đội được khi đội cũ chưa tới hiện trường',
      );
    }
    const oldTeamId = sos.assigned_team_id;
    if (teamId === oldTeamId) {
      throw new BadRequestException('Đội này đang phụ trách SOS rồi');
    }

    const teamRows = await this.dataSource.query<
      (RescueTeamStatusRow & { name: string })[]
    >(`SELECT status, name FROM rescue_teams WHERE id = $1`, [teamId]);
    if (!teamRows[0]) throw new NotFoundException('Không tìm thấy đội cứu hộ');
    if (teamRows[0].status !== 'available') {
      throw new BadRequestException('Đội cứu hộ hiện không sẵn sàng');
    }

    const lyDo = reason?.trim();
    const note = `Đổi đội: ${sos.old_team_name ?? 'đội cũ'} → ${teamRows[0].name}${lyDo ? `. Lý do: ${lyDo}` : ''}`;
    // 4 câu ghi trong 1 transaction: lỗi giữa chừng không để lại SOS giao đội B mà B vẫn 'available'.
    const updated = await this.dataSource.transaction(async (m) => {
      // Chỉ khớp khi SOS VẪN đang giao cho đội cũ và chưa tới nơi — 2 người đổi cùng lúc, hoặc
      // đội cũ vừa báo "đã tới", thì request này không ghi đè. UPDATE...RETURNING trả tuple.
      const [dong] = await m.query<[{ updated_at: Date }[], number]>(
        `UPDATE sos_requests SET assigned_team_id = $2, status = 'assigned', updated_at = NOW()
         WHERE id = $1 AND assigned_team_id = $3 AND status IN ('assigned', 'in_progress')
         RETURNING updated_at`,
        [sosId, teamId, oldTeamId],
      );
      if (!dong[0]) {
        throw new ConflictException(LOI_SOS_VUA_DOI);
      }
      if (!(await this.nhanDoi(m, teamId))) {
        throw new ConflictException(LOI_DOI_VUA_BAN);
      }
      await this.nhaDoiNeuRanh(m, oldTeamId);
      await m.query(
        `INSERT INTO sos_timeline (sos_id, actor_id, action, note) VALUES ($1, $2, 'reassigned', $3)`,
        [sosId, commander.id, note],
      );
      return dong;
    });

    // Tuyến "đội đang tới" của nạn nhân đang cache theo SOS — bỏ đi để tính lại từ đội mới.
    this.teamRouteCache.delete(sosId);
    const updatedAt = updated[0].updated_at.toISOString();
    this.sosGateway.emitSosUpdated(sosId, sos.ward_code ?? '', {
      sosId,
      status: 'assigned',
      wardCode: sos.ward_code ?? '',
      assignedTeamId: teamId,
      previousTeamId: oldTeamId,
      updatedAt,
    });
    this.baoDay(this.push.baoDoiDuocGiao(sosId, teamId, sos.type ?? 'other'));

    return {
      sosId,
      teamId,
      previousTeamId: oldTeamId,
      status: 'assigned',
      wardCode: sos.ward_code,
      updatedAt,
    };
  }

  async updateStatus(
    sosId: string,
    newStatus: SosStatus,
    note: string | null,
    rescuer: User,
  ): Promise<UpdateSosStatusResult> {
    const sosRows = await this.dataSource.query<SosStatusRow[]>(
      `SELECT status, ward_code, assigned_team_id FROM sos_requests WHERE id = $1`,
      [sosId],
    );
    const sos = sosRows[0];
    if (!sos) throw new NotFoundException('Không tìm thấy SOS');

    if (!sos.assigned_team_id) {
      throw new ForbiddenException('SOS chưa được phân công đội cứu hộ');
    }
    const ownershipRows = await this.dataSource.query<{ id: string }[]>(
      `SELECT id FROM rescue_teams WHERE id = $1 AND leader_id = $2`,
      [sos.assigned_team_id, rescuer.id],
    );
    if (!ownershipRows[0]) {
      throw new ForbiddenException('Không có quyền cập nhật SOS này');
    }

    if (SOS_STATUS_TRANSITIONS[sos.status] !== newStatus) {
      throw new BadRequestException(
        `Không thể chuyển trạng thái từ '${sos.status}' sang '${newStatus}'`,
      );
    }

    const teamId = sos.assigned_team_id;
    const updated = await this.dataSource.transaction(async (m) => {
      // Chỉ khớp khi SOS VẪN ở trạng thái cũ và VẪN của đội này — commander vừa đổi đội thì tiến độ
      // của đội cũ không được ghi vào SOS của đội mới. UPDATE...RETURNING trả tuple.
      const [dong] = await m.query<[{ updated_at: Date }[], number]>(
        `UPDATE sos_requests SET status=$2, updated_at=NOW()${
          newStatus === 'resolved' ? ', resolved_at=NOW()' : ''
        } WHERE id=$1 AND status=$3 AND assigned_team_id=$4 RETURNING updated_at`,
        [sosId, newStatus, sos.status, teamId],
      );
      if (!dong[0]) {
        throw new ConflictException(LOI_SOS_VUA_DOI);
      }
      if (newStatus === 'resolved') await this.nhaDoiNeuRanh(m, teamId);
      await m.query(
        `INSERT INTO sos_timeline (sos_id, actor_id, action, note) VALUES ($1, $2, $3, $4)`,
        [sosId, rescuer.id, newStatus, note],
      );
      return dong;
    });

    const updatedAt = updated[0].updated_at.toISOString();
    const payload: SosUpdatedPayload = {
      sosId,
      status: newStatus,
      wardCode: sos.ward_code ?? '',
      assignedTeamId: sos.assigned_team_id,
      updatedAt,
    };
    this.sosGateway.emitSosUpdated(sosId, sos.ward_code ?? '', payload);
    // SRS: báo nạn nhân khi đội TỚI NƠI và khi HOÀN TẤT (lúc phân công đã báo ở assign/create).
    if (newStatus === 'arrived' || newStatus === 'resolved') {
      this.baoDay(this.push.baoNanNhan(sosId, newStatus));
    }

    return { sosId, status: newStatus, updatedAt };
  }
}
