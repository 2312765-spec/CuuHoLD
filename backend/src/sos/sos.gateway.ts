import {
  WebSocketGateway,
  WebSocketServer,
  OnGatewayConnection,
  OnGatewayDisconnect,
  SubscribeMessage,
  MessageBody,
  ConnectedSocket,
} from '@nestjs/websockets';
import { Inject, OnModuleInit, Optional, forwardRef } from '@nestjs/common';
import { Server, Socket } from 'socket.io';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { SOCKET_EVENTS } from '../common/socket-events.types';
import type {
  UserRole,
  SosNewPayload,
  SosUpdatedPayload,
  SosSeverityUpdatedPayload,
  TeamLocationPayload,
  TeamUpdateLocationPayload,
  SystemNotificationPayload,
  HazardReportNewPayload,
  HazardReportReviewedPayload,
} from '../common/socket-events.types';
import { RescueTeamsService } from '../rescue-teams/rescue-teams.service';
import { DataSource } from 'typeorm';
import { UsersService } from '../users/users.service';

interface JwtPayload {
  sub: string;
  phone: string;
  role: UserRole;
  wardCode: string | null;
}

function maskPhone(phone: string): string {
  return phone.length > 3 ? `***${phone.slice(-3)}` : '***';
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function laSoTrongKhoang(v: unknown, min: number, max: number): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
}

// Sự kiện socket không qua ValidationPipe như REST — kiểm tay cùng ràng buộc UpdateTeamLocationDto.
function laViTriDoiHopLe(d: unknown): d is TeamUpdateLocationPayload {
  if (typeof d !== 'object' || d === null) return false;
  const { teamId, lat, lng } = d as Record<string, unknown>;
  return (
    typeof teamId === 'string' &&
    UUID.test(teamId) &&
    laSoTrongKhoang(lat, -90, 90) &&
    laSoTrongKhoang(lng, -180, 180)
  );
}

// Phòng xã cho nạn nhân: chỉ nhận sự kiện KHÔNG có dữ liệu cá nhân (cảnh báo đường, vị trí đội).
function phongCongKhaiXa(wardCode: string): string {
  return `ward-public:${wardCode}`;
}

@WebSocketGateway({
  cors: {
    origin: process.env.FRONTEND_URL || 'http://localhost:5173',
    credentials: true,
  },
})
export class SosGateway
  implements OnGatewayConnection, OnGatewayDisconnect, OnModuleInit
{
  @WebSocketServer() server: Server;

  constructor(
    private jwtService: JwtService,
    private configService: ConfigService,
    @Inject(forwardRef(() => RescueTeamsService))
    private rescueTeamsService: RescueTeamsService,
    private dataSource: DataSource,
    @Optional() private usersService?: UsersService,
  ) {}

  // Commander khoá hoặc đổi vai trò một tài khoản → ngắt ngay socket đang mở của tài khoản đó.
  // Máy đó tự kết nối lại và handleConnection đọc lại DB (bị khoá → bị từ chối; vai trò mới →
  // vào đúng phòng mới), thay vì giữ phòng cũ tới khi tự mất kết nối.
  onModuleInit(): void {
    this.usersService?.khiQuyenTaiKhoanDoi((id) =>
      this.ngatKetNoiNguoiDung(id),
    );
  }

  ngatKetNoiNguoiDung(userId: string): void {
    this.server.in(`user:${userId}`).disconnectSockets(true);
  }

  async handleConnection(client: Socket): Promise<void> {
    try {
      const rawToken: unknown = client.handshake.auth.token;
      if (typeof rawToken !== 'string') throw new Error('No token');
      const token = rawToken.replace('Bearer ', '');
      const tuToken = await this.jwtService.verifyAsync<JwtPayload>(token, {
        secret: this.configService.get('JWT_SECRET'),
      });
      // JWT sống 24 giờ: vai trò/xã/trạng thái khoá lấy từ DB, không tin token — giống
      // JwtStrategy của REST. Tài khoản bị khoá hoặc đã xoá → ngắt kết nối (catch bên dưới).
      const [tk] = await this.dataSource.query<
        {
          role: JwtPayload['role'];
          ward_code: string | null;
          is_active: boolean;
        }[]
      >(`SELECT role, ward_code, is_active FROM users WHERE id = $1`, [
        tuToken.sub,
      ]);
      if (!tk?.is_active) throw new Error('Tài khoản không hoạt động');
      const payload: JwtPayload = {
        ...tuToken,
        role: tk.role,
        wardCode: tk.ward_code,
      };
      (client.data as { user: JwtPayload }).user = payload;
      // Mọi vai trò: để ngắt được socket khi tài khoản bị khoá/đổi vai trò; nạn nhân còn dùng
      // phòng này để vào phòng SOS vừa tạo (vaoPhongSos).
      await client.join(`user:${payload.sub}`);
      if (payload.wardCode) {
        // Nạn nhân TỰ KHAI xã lúc đăng ký — nếu vào ward:{xã} sẽ nhận sos:new (tên, SĐT, toạ độ) của
        // mọi nạn nhân khác trong xã. Nạn nhân chỉ vào phòng công khai: cảnh báo đường + vị trí đội.
        await client.join(
          payload.role === 'victim'
            ? phongCongKhaiXa(payload.wardCode)
            : `ward:${payload.wardCode}`,
        );
      }
      if (payload.role === 'commander') {
        await client.join('province:lamdong');
      }
      if (payload.role === 'victim') {
        // Nạn nhân nhận cập nhật SOS của mình TỨC THÌ (Mục 15.41) qua phòng sos:{id} — phòng này
        // đã có trong mọi lần emit nhưng trước đây không ai join, nạn nhân chỉ biết qua poll 20s.
        try {
          const ds = await this.dataSource.query<{ id: string }[]>(
            `SELECT id FROM sos_requests
             WHERE victim_id = $1 AND status NOT IN ('resolved', 'cancelled', 'false_alarm')`,
            [payload.sub],
          );
          for (const r of ds) await client.join(`sos:${r.id}`);
        } catch {
          // Không join được phòng SOS thì vẫn còn poll 20 giây phía nạn nhân — không ngắt kết nối.
        }
      }
      if (payload.role === 'rescuer') {
        // Đội được auto-assign/commander phân công theo khoảng cách GPS (findNearestTeams),
        // không theo ranh giới xã — đội có thể được giao SOS ở xã khác room `ward:*` của
        // leader không phủ tới. Join thêm room theo TỪNG đội leader này phụ trách để
        // emitSosUpdated() (bên dưới) chắc chắn tới được leader bất kể xã nào.
        const teamIds = await this.rescueTeamsService.findTeamIdsByLeader(
          payload.sub,
        );
        for (const id of teamIds) {
          await client.join(`team:${id}`);
        }
      }
      console.log(
        `✅ Connected: ${maskPhone(payload.phone)} (${payload.role})`,
      );
    } catch {
      client.disconnect();
    }
  }

  handleDisconnect(client: Socket): void {
    console.log(`Disconnected: ${client.id}`);
  }

  // SOS vừa tạo: đưa mọi thiết bị đang mở của nạn nhân vào phòng sos:{id} (Mục 15.41).
  vaoPhongSos(victimId: string, sosId: string): void {
    this.server.in(`user:${victimId}`).socketsJoin(`sos:${sosId}`);
  }

  // Gọi từ SosService sau khi lưu SOS
  // Gộp mọi phòng vào MỘT lần emit: Socket.IO tự loại trùng người nhận giữa các phòng trong cùng
  // 1 lần emit. Emit riêng từng phòng thì ai ở nhiều phòng (commander có xã: ward:* + province)
  // nhận 2 lần — Dashboard thêm trùng SOS.
  private phongSos(wardCode: string, ...them: string[]): string[] {
    const phong = ['province:lamdong', ...them];
    if (wardCode) phong.push(`ward:${wardCode}`);
    return phong;
  }

  emitNewSos(wardCode: string, data: SosNewPayload): void {
    this.server.to(this.phongSos(wardCode)).emit(SOCKET_EVENTS.SOS_NEW, data);
  }

  // Bắn vào: province:lamdong (commander toàn tỉnh — KHÔNG có wardCode nên chỉ ở phòng này; thiếu
  // phòng này từng làm Dashboard không tự cập nhật khi huỷ/đổi tiến độ, phải F5), sos:{id} (nạn
  // nhân), ward:{xã}, và team:{đội} — đội có thể ở xã khác SOS vì phân công theo GPS.
  emitSosUpdated(
    sosId: string,
    wardCode: string,
    data: SosUpdatedPayload,
  ): void {
    const them = [`sos:${sosId}`];
    if (data.assignedTeamId) them.push(`team:${data.assignedTeamId}`);
    // Đổi đội: đội cũ cũng phải nhận để bỏ nhiệm vụ khỏi máy họ.
    if (data.previousTeamId) them.push(`team:${data.previousTeamId}`);
    this.server
      .to(this.phongSos(wardCode, ...them))
      .emit(SOCKET_EVENTS.SOS_UPDATED, data);
  }

  // Mức độ SOS đổi — cùng phòng với sos:updated (commander toàn tỉnh, nạn nhân, xã, đội được giao).
  emitSosSeverityUpdated(
    sosId: string,
    wardCode: string,
    data: SosSeverityUpdatedPayload,
  ): void {
    const them = [`sos:${sosId}`];
    if (data.assignedTeamId) them.push(`team:${data.assignedTeamId}`);
    this.server
      .to(this.phongSos(wardCode, ...them))
      .emit(SOCKET_EVENTS.SOS_SEVERITY_UPDATED, data);
  }

  emitTeamLocationUpdated(wardCode: string, data: TeamLocationPayload): void {
    this.server
      .to([`ward:${wardCode}`, phongCongKhaiXa(wardCode)])
      .emit(SOCKET_EVENTS.TEAM_LOCATION_UPDATED, data);
    this.server
      .to('province:lamdong')
      .emit(SOCKET_EVENTS.TEAM_LOCATION_UPDATED, data);
  }

  // Dùng cho cảnh báo an toàn chung (vd: HazardsService khi tạo/gỡ cảnh báo chặn đường) —
  // luôn bắn tới toàn tỉnh (commander theo dõi tổng quan) + thêm đúng xã liên quan nếu có
  // (wardCode null khi toạ độ nằm ngoài mọi ranh giới xã, vẫn hợp lệ — chỉ bỏ qua phần ward).
  emitSystemNotification(
    wardCode: string | null,
    data: SystemNotificationPayload,
  ): void {
    this.server
      .to('province:lamdong')
      .emit(SOCKET_EVENTS.NOTIFICATION_SYSTEM, data);
    if (wardCode) {
      this.server
        .to([`ward:${wardCode}`, phongCongKhaiXa(wardCode)])
        .emit(SOCKET_EVENTS.NOTIFICATION_SYSTEM, data);
    }
  }

  // Báo cáo cộng đồng về sạt lở/chặn đường — CHỈ bắn vào phòng toàn tỉnh, nơi duy nhất mà commander
  // join (handleConnection). TUYỆT ĐỐI không bắn vào ward:{code}: rescuer/victim cùng xã join phòng đó
  // và payload có tên người báo cáo.
  emitHazardReportNew(data: HazardReportNewPayload): void {
    this.server
      .to('province:lamdong')
      .emit(SOCKET_EVENTS.HAZARD_REPORT_NEW, data);
  }

  emitHazardReportReviewed(data: HazardReportReviewedPayload): void {
    this.server
      .to('province:lamdong')
      .emit(SOCKET_EVENTS.HAZARD_REPORT_REVIEWED, data);
  }

  @SubscribeMessage(SOCKET_EVENTS.TEAM_UPDATE_LOCATION)
  async handleTeamLocation(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: TeamUpdateLocationPayload,
  ): Promise<void> {
    const user = (client.data as { user?: JwtPayload }).user;
    if (!user) return; // phòng hờ — handleConnection() đã disconnect nếu JWT không hợp lệ
    if (!laViTriDoiHopLe(data)) return;
    try {
      await this.rescueTeamsService.updateLocation(
        data.teamId,
        data.lat,
        data.lng,
        user.sub,
      );
    } catch (err) {
      // WS không có response HTTP để trả lỗi — log và bỏ qua, không throw làm crash gateway
      console.error(`Team location update failed: ${(err as Error).message}`);
    }
  }
}
