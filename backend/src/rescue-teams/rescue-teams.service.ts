import {
  Injectable,
  Inject,
  forwardRef,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { SosGateway } from '../sos/sos.gateway';
import type { TeamLocationPayload } from '../common/socket-events.types';
import type { RescueTeamStatus } from './rescue-team.entity';
import { estimateEtaMinutes, isRouteProfile } from '../routing/route-profile';
import type { RouteProfile } from '../routing/route-profile';
import type { SosStatus, SosType } from '../sos/sos.entity';

export interface RescueTeamListRow {
  id: string;
  name: string;
  status: RescueTeamStatus;
  specialties: string[];
  ward_code: string;
  // Phương tiện của đội (gis/18) — dùng chọn đội tự động và đường nạn nhân xem.
  vehicle: RouteProfile;
  lat: number | null;
  lng: number | null;
  leader_id: string;
  leader_name: string;
  leader_phone: string;
  updated_at: Date;
  // Nhiệm vụ đang làm (SOS chưa kết thúc mới nhất giao cho đội) — null khi đội rảnh (Mục 15.41).
  active_sos_id: string | null;
  active_sos_type: SosType | null;
  active_sos_status: SosStatus | null;
}

export interface UpdateTeamLocationResult {
  teamId: string;
  wardCode: string;
  lat: number;
  lng: number;
  updatedAt: string;
}

export interface UpdateTeamVehicleResult {
  teamId: string;
  vehicle: RouteProfile;
  updatedAt: string;
}

export interface UpdateTeamStatusResult {
  teamId: string;
  status: RescueTeamStatus;
  updatedAt: string;
}

interface TeamOwnershipRow {
  leader_id: string;
  ward_code: string;
}

@Injectable()
export class RescueTeamsService {
  constructor(
    private dataSource: DataSource,
    @Inject(forwardRef(() => SosGateway)) private sosGateway: SosGateway,
  ) {}

  // Dùng lúc rescuer kết nối WebSocket — cần biết họ làm leader của những đội nào để
  // join đúng room `team:{id}`, phục vụ nhận sự kiện SOS được giao cho đội mình dù SOS
  // đó ở xã khác (xem CLAUDE.md Mục 15.10).
  async findTeamIdsByLeader(leaderId: string): Promise<string[]> {
    const rows = await this.dataSource.query<{ id: string }[]>(
      `SELECT id FROM rescue_teams WHERE leader_id = $1`,
      [leaderId],
    );
    return rows.map((r) => r.id);
  }

  async findAll(): Promise<RescueTeamListRow[]> {
    return this.dataSource.query<RescueTeamListRow[]>(`
      SELECT rt.id, rt.name, rt.status, rt.specialties, rt.ward_code, rt.vehicle,
        ST_Y(rt.current_location::geometry) AS lat,
        ST_X(rt.current_location::geometry) AS lng,
        rt.leader_id AS leader_id,
        u.name AS leader_name, u.phone AS leader_phone,
        rt.updated_at,
        nv.id AS active_sos_id, nv.type AS active_sos_type, nv.status AS active_sos_status
      FROM rescue_teams rt JOIN users u ON u.id = rt.leader_id
      LEFT JOIN LATERAL (
        SELECT s.id, s.type, s.status FROM sos_requests s
        WHERE s.assigned_team_id = rt.id
          AND s.status NOT IN ('resolved', 'cancelled', 'false_alarm')
        ORDER BY s.created_at DESC
        LIMIT 1
      ) nv ON true
      ORDER BY rt.name
    `);
  }

  private async assertOwnership(
    teamId: string,
    actingUserId: string,
  ): Promise<TeamOwnershipRow> {
    const rows = await this.dataSource.query<TeamOwnershipRow[]>(
      `SELECT leader_id, ward_code FROM rescue_teams WHERE id = $1`,
      [teamId],
    );
    if (!rows[0]) throw new NotFoundException('Không tìm thấy đội cứu hộ');
    if (rows[0].leader_id !== actingUserId) {
      throw new ForbiddenException('Không có quyền cập nhật đội cứu hộ này');
    }
    return rows[0];
  }

  // Dùng chung cho REST PATCH /:id/location và WebSocket 'team:update-location'
  // — tránh 2 nơi trùng lặp logic ownership-check/SQL rồi lệch nhau theo thời gian.
  async updateLocation(
    teamId: string,
    lat: number,
    lng: number,
    actingUserId: string,
  ): Promise<UpdateTeamLocationResult> {
    const team = await this.assertOwnership(teamId, actingUserId);

    // LƯU Ý: ST_MakePoint(longitude, latitude) — lng TRƯỚC, lat SAU
    // TypeORM trả UPDATE...RETURNING dạng tuple [rows, affectedCount] (khác SELECT/INSERT
    // trả thẳng mảng rows) — phải destructure [rows], không phải gán thẳng rồi đọc rows[0].
    const [rows] = await this.dataSource.query<
      [{ updated_at: Date }[], number]
    >(
      `
      UPDATE rescue_teams
      SET current_location = ST_SetSRID(ST_MakePoint($1, $2), 4326), updated_at = NOW()
      WHERE id = $3
      RETURNING updated_at
    `,
      [lng, lat, teamId],
    );

    // Khoảng cách + ETA từ vị trí MỚI tới SOS đang active của đội (SRS Phụ lục A, F-RT-01).
    // ETA theo phương tiện của đội (estimateEtaMinutes — cùng công thức với GisService.findNearestTeams()).
    const activeSos = await this.dataSource.query<
      { distance_meters: string | number; vehicle: string | null }[]
    >(
      `
      SELECT
        ROUND(ST_Distance(
          s.location::geography,
          ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography
        )::numeric) AS distance_meters,
        rt.vehicle
      FROM sos_requests s
      JOIN rescue_teams rt ON rt.id = s.assigned_team_id
      WHERE s.assigned_team_id = $3
        AND s.status IN ('assigned', 'in_progress', 'arrived')
      ORDER BY s.created_at DESC
      LIMIT 1
    `,
      [lng, lat, teamId],
    );

    const payload: TeamLocationPayload = {
      teamId,
      lat,
      lng,
      wardCode: team.ward_code,
      updatedAt: rows[0].updated_at.toISOString(),
    };
    if (activeSos[0]) {
      // ROUND(numeric) về từ driver pg dưới dạng chuỗi — ép về number.
      const distanceMeters = Number(activeSos[0].distance_meters);
      payload.distanceToVictim = distanceMeters;
      payload.estimatedArrival = estimateEtaMinutes(
        distanceMeters,
        activeSos[0].vehicle,
      );
    }
    this.sosGateway.emitTeamLocationUpdated(team.ward_code, payload);

    return {
      teamId,
      wardCode: team.ward_code,
      lat,
      lng,
      updatedAt: payload.updatedAt,
    };
  }

  // Trưởng đội đặt phương tiện của đội (ô tô / xe máy / đi bộ). Lưu trên server để chọn đội tự động và đường nạn
  // nhìn thấy tính đúng phương tiện (CLAUDE.md Mục 15.44). Ownership giống updateLocation/updateStatus.
  async updateVehicle(
    teamId: string,
    vehicle: RouteProfile,
    actingUserId: string,
  ): Promise<UpdateTeamVehicleResult> {
    // DTO đã chặn, đây là lớp phòng thủ thứ hai cho nơi gọi khác — và là điều kiện để giá trị an toàn khi sau này
    // được dùng trong URL gọi dịch vụ tìm đường.
    if (!isRouteProfile(vehicle)) {
      throw new BadRequestException('Phương tiện không hợp lệ');
    }
    await this.assertOwnership(teamId, actingUserId);

    // Xem chú thích ở updateLocation() — UPDATE...RETURNING trả tuple [rows, affectedCount].
    const [rows] = await this.dataSource.query<
      [{ updated_at: Date }[], number]
    >(
      `UPDATE rescue_teams SET vehicle = $1, updated_at = NOW() WHERE id = $2 RETURNING updated_at`,
      [vehicle, teamId],
    );

    return { teamId, vehicle, updatedAt: rows[0].updated_at.toISOString() };
  }

  async updateStatus(
    teamId: string,
    status: RescueTeamStatus,
    actingUserId: string,
  ): Promise<UpdateTeamStatusResult> {
    await this.assertOwnership(teamId, actingUserId);

    // Xem chú thích ở updateLocation() — UPDATE...RETURNING trả tuple [rows, affectedCount].
    const [rows] = await this.dataSource.query<
      [{ updated_at: Date }[], number]
    >(
      `UPDATE rescue_teams SET status = $1, updated_at = NOW() WHERE id = $2 RETURNING updated_at`,
      [status, teamId],
    );

    return { teamId, status, updatedAt: rows[0].updated_at.toISOString() };
  }
}
