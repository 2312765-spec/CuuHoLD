import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { Repository } from 'typeorm';
import { SosService } from './sos.service';
import { SosRequest } from './sos.entity';
import { SosGateway } from './sos.gateway';
import { NotificationsService } from '../notifications/notifications.service';
import { GisService } from '../gis/gis.service';
import { PushService } from '../push/push.service';
import { RoutingService } from '../routing/routing.service';
import { User } from '../users/user.entity';

function buildUser(overrides: Partial<User> = {}): User {
  return {
    id: 'user-1',
    phone: '0901234567',
    name: 'Nguyen Van A',
    passwordHash: 'hashed',
    role: 'victim',
    wardCode: '24781',
    isActive: true,
    lateCancelCount: 0,
    isFlagged: false,
    phoneVerified: false,
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-01T00:00:00Z'),
    ...overrides,
  };
}

// Kết quả UPDATE ... RETURNING của driver thật: tuple [rows, affectedCount] (CLAUDE.md Mục 15.11).
// Mock cũ trả undefined cho các câu ghi — sai hình dạng, chỉ chạy được khi code không đọc kết quả.
function ghi(
  dong: Record<string, unknown> = {},
): [Record<string, unknown>[], number] {
  return [
    [{ id: 'x', updated_at: new Date('2026-01-01T00:00:00Z'), ...dong }],
    1,
  ];
}

describe('SosService', () => {
  let service: SosService;
  let dataSource: { query: jest.Mock; transaction: jest.Mock };
  let gateway: {
    emitNewSos: jest.Mock;
    emitSosUpdated: jest.Mock;
    vaoPhongSos: jest.Mock;
  };
  let notifications: { sendSosSms: jest.Mock };
  let gisService: { findNearestTeams: jest.Mock };
  let routingService: { pickBestTeamByRoad: jest.Mock; findRoute: jest.Mock };
  let push: {
    baoSosMoiChuaCoDoi: jest.Mock;
    baoDoiDuocGiao: jest.Mock;
    baoNanNhan: jest.Mock;
  };

  beforeEach(() => {
    // transaction() chạy callback với chính mock query — thứ tự câu SQL giữ nguyên như khi không có
    // transaction, các test đếm/đọc theo thứ tự gọi vẫn đúng.
    const query = jest.fn();
    dataSource = {
      query,
      transaction: jest.fn((cb: (m: { query: jest.Mock }) => unknown) =>
        cb({ query }),
      ),
    };
    gateway = {
      emitNewSos: jest.fn(),
      emitSosUpdated: jest.fn(),
      vaoPhongSos: jest.fn(),
    };
    notifications = { sendSosSms: jest.fn().mockResolvedValue(ghi()) };
    // Mặc định KHÔNG có đội nào gần đó — giữ nguyên hành vi 'pending' cho các test create()
    // không cố ý test auto-assign; test riêng override mock này khi cần.
    gisService = { findNearestTeams: jest.fn().mockResolvedValue([]) };
    // Mặc định như khi KHÔNG có cảnh báo chặn đường nào: lấy đội đầu danh sách (đường chim bay).
    routingService = {
      pickBestTeamByRoad: jest.fn((candidates: unknown[]) =>
        Promise.resolve(
          candidates.length > 0
            ? {
                mode: 'straight_line',
                team: candidates[0],
                travel: null,
                closerSkipped: 0,
              }
            : { mode: 'blocked', team: null, travel: null, closerSkipped: 0 },
        ),
      ),
      findRoute: jest.fn(),
    };
    push = {
      baoSosMoiChuaCoDoi: jest.fn().mockResolvedValue(ghi()),
      baoDoiDuocGiao: jest.fn().mockResolvedValue(ghi()),
      baoNanNhan: jest.fn().mockResolvedValue(ghi()),
    };
    service = new SosService(
      {} as unknown as Repository<SosRequest>,
      dataSource as unknown as DataSource,
      gateway as unknown as SosGateway,
      notifications as unknown as NotificationsService,
      gisService as unknown as GisService,
      routingService as unknown as RoutingService,
      push as unknown as PushService,
    );
  });

  describe('create', () => {
    const victim = buildUser({ id: 'victim-1' });

    // Từ khi có phép chặn "chỉ 1 SOS active/user" (SRS F-SOS-01), truy vấn ĐẦU TIÊN của
    // create() là kiểm tra SOS đang hoạt động. Mặc định cho "không có" để các test bên
    // dưới chỉ tập trung vào phần chúng thật sự kiểm; test nào cần ca ngược thì tự
    // mockResolvedValueOnce trước khi gọi (xem test 'chặn khi đã có SOS...').
    beforeEach(() => {
      dataSource.query.mockResolvedValueOnce([]);
    });

    it('lưu location_estimated=true khi client báo toạ độ chỉ là ước tính (fix P0 an toàn)', async () => {
      dataSource.query.mockResolvedValueOnce([
        {
          id: 'sos-1',
          type: 'flood',
          status: 'pending',
          ward_code: '24781',
          created_at: new Date('2026-01-01T00:00:00Z'),
          cancel_deadline: new Date('2026-01-01T00:03:00Z'),
          location_estimated: true,
        },
      ]);

      const result = await service.create(
        {
          lat: 11.94,
          lng: 108.44,
          type: 'flood',
          locationEstimated: true,
        },
        victim,
      );

      expect(result.location_estimated).toBe(true);
      // calls[0] la truy van kiem tra SOS active (F-SOS-01), INSERT la calls[1]
      const [sql, params] = dataSource.query.mock.calls[1] as [
        string,
        unknown[],
      ];
      expect(sql).toContain('location_estimated');
      expect(params).toContain(true);
      expect(gateway.emitNewSos).toHaveBeenCalledWith(
        '24781',
        expect.objectContaining({
          locationEstimated: true,
          victimPhoneVerified: false,
        }),
      );
      // Mục 15.41: máy nạn nhân vào phòng sos:{id} để nhận cập nhật tức thì.
      expect(gateway.vaoPhongSos).toHaveBeenCalledWith('victim-1', 'sos-1');
    });

    it('mặc định location_estimated=false khi client không gửi field này', async () => {
      dataSource.query.mockResolvedValueOnce([
        {
          id: 'sos-2',
          type: 'medical',
          status: 'pending',
          ward_code: '24781',
          created_at: new Date('2026-01-01T00:00:00Z'),
          cancel_deadline: new Date('2026-01-01T00:03:00Z'),
          location_estimated: false,
        },
      ]);

      await service.create(
        { lat: 11.94, lng: 108.44, type: 'medical' },
        victim,
      );

      const [, params] = dataSource.query.mock.calls[1] as [string, unknown[]];
      expect(params[7]).toBe(false); // location_estimated (tham số thứ 8; sau đó là severity)
    });

    it('tự động phân công đội gần nhất khi có đội sẵn sàng trong bán kính (CLAUDE.md Mục 10)', async () => {
      dataSource.query
        .mockResolvedValueOnce([
          {
            id: 'sos-3',
            type: 'flood',
            status: 'pending',
            ward_code: '24781',
            created_at: new Date('2026-01-01T00:00:00Z'),
            cancel_deadline: new Date('2026-01-01T00:03:00Z'),
            location_estimated: false,
          },
        ])
        .mockResolvedValueOnce(ghi()) // UPDATE sos_requests
        .mockResolvedValueOnce(ghi()) // UPDATE rescue_teams
        .mockResolvedValueOnce(ghi()); // INSERT sos_timeline
      gisService.findNearestTeams.mockResolvedValueOnce([
        { id: 'team-1', name: 'Đội cứu hộ Đà Lạt 1' },
      ]);

      const result = await service.create(
        { lat: 11.94, lng: 108.44, type: 'flood' },
        victim,
      );

      expect(result.status).toBe('assigned');
      expect(gisService.findNearestTeams).toHaveBeenCalledWith(
        11.94,
        108.44,
        10000,
        3,
      );
      // Đã có đội trong 10km → KHÔNG mở rộng lên 20km.
      expect(gisService.findNearestTeams).toHaveBeenCalledTimes(1);
      expect(dataSource.query).toHaveBeenCalledTimes(5); // +1: kiem tra SOS active
      const [assignSql, assignParams] = dataSource.query.mock.calls[2] as [
        string,
        unknown[],
      ];
      expect(assignSql).toContain("status='assigned'");
      expect(assignParams).toEqual(['sos-3', 'team-1']);
      expect(gateway.emitNewSos).toHaveBeenCalledWith(
        '24781',
        expect.objectContaining({ status: 'assigned' }),
      );
      expect(gateway.emitSosUpdated).toHaveBeenCalledWith(
        'sos-3',
        '24781',
        expect.objectContaining({
          status: 'assigned',
          assignedTeamId: 'team-1',
        }),
      );
    });

    // SRS F-GIS-01: không có đội trong 10km → mở rộng lên 20km.
    it('mở rộng lên 20km khi không có đội nào trong 10km', async () => {
      dataSource.query
        .mockResolvedValueOnce([
          {
            id: 'sos-5',
            type: 'flood',
            status: 'pending',
            ward_code: '24781',
            created_at: new Date('2026-01-01T00:00:00Z'),
            cancel_deadline: new Date('2026-01-01T00:03:00Z'),
            location_estimated: false,
          },
        ])
        .mockResolvedValueOnce(ghi()) // UPDATE sos_requests
        .mockResolvedValueOnce(ghi()) // UPDATE rescue_teams
        .mockResolvedValueOnce(ghi()); // INSERT sos_timeline
      gisService.findNearestTeams
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([
          { id: 'team-2', name: 'Đội cứu hộ Lạc Dương' },
        ]);

      const result = await service.create(
        { lat: 11.94, lng: 108.44, type: 'flood' },
        victim,
      );

      expect(result.status).toBe('assigned');
      expect(gisService.findNearestTeams.mock.calls).toEqual([
        [11.94, 108.44, 10000, 3],
        [11.94, 108.44, 20000, 5],
      ]);
      const [, assignParams] = dataSource.query.mock.calls[2] as [
        string,
        unknown[],
      ];
      expect(assignParams).toEqual(['sos-5', 'team-2']);
    });

    it('giữ nguyên pending khi không có đội nào sẵn sàng trong bán kính', async () => {
      dataSource.query.mockResolvedValueOnce([
        {
          id: 'sos-4',
          type: 'flood',
          status: 'pending',
          ward_code: '24781',
          created_at: new Date('2026-01-01T00:00:00Z'),
          cancel_deadline: new Date('2026-01-01T00:03:00Z'),
          location_estimated: false,
        },
      ]);
      gisService.findNearestTeams.mockResolvedValueOnce([]);

      const result = await service.create(
        { lat: 11.94, lng: 108.44, type: 'flood' },
        victim,
      );

      expect(result.status).toBe('pending');
      expect(dataSource.query).toHaveBeenCalledTimes(2); // kiểm tra SOS active + INSERT, không có UPDATE/timeline
      expect(gateway.emitSosUpdated).not.toHaveBeenCalled();
    });

    // App cứu hộ: tín hiệu SOS KHÔNG được mất vì bước chọn đội tự động hỏng (DB lỗi, thiếu cột vehicle chưa chạy
    // migration gis/18, dịch vụ tìm đường sập...). SOS đã INSERT thì phải phát socket/push cho commander phân công tay.
    it('chọn đội tự động ném lỗi → SOS vẫn được tạo (pending), vẫn phát socket + báo commander, không ném 500', async () => {
      dataSource.query.mockResolvedValueOnce([
        {
          id: 'sos-loi',
          type: 'flood',
          status: 'pending',
          ward_code: '24781',
          created_at: new Date('2026-01-01T00:00:00Z'),
          cancel_deadline: new Date('2026-01-01T00:03:00Z'),
          location_estimated: false,
        },
      ]);
      gisService.findNearestTeams.mockRejectedValueOnce(
        new Error('column rt.vehicle does not exist'),
      );

      const result = await service.create(
        { lat: 11.94, lng: 108.44, type: 'flood' },
        victim,
      );

      expect(result.status).toBe('pending');
      expect(gateway.emitNewSos).toHaveBeenCalledTimes(1);
      expect(gateway.emitSosUpdated).not.toHaveBeenCalled();
      // Tham số 3 là mức độ khẩn cấp (cấp 3 mặc định cho lũ lụt khi nạn nhân chưa trả lời câu hỏi).
      expect(push.baoSosMoiChuaCoDoi).toHaveBeenCalledWith(
        'sos-loi',
        'flood',
        3,
      );
      expect(notifications.sendSosSms).toHaveBeenCalledTimes(1);
    });

    // ---- Chọn đội theo đường bộ thật, né cảnh báo chặn đường ----
    const sosRow = (id: string) => ({
      id,
      type: 'flood',
      status: 'pending',
      ward_code: '24781',
      created_at: new Date('2026-01-01T00:00:00Z'),
      cancel_deadline: new Date('2026-01-01T00:03:00Z'),
      location_estimated: false,
    });
    const team = (id: string) => ({
      id,
      name: `Đội ${id}`,
      lat: 11.9,
      lng: 108.4,
    });

    it('gán đội do RoutingService chọn (không nhất thiết đội gần nhất đường chim bay) và ghi rõ vào timeline', async () => {
      dataSource.query
        .mockResolvedValueOnce([sosRow('sos-r1')])
        .mockResolvedValueOnce(ghi())
        .mockResolvedValueOnce(ghi())
        .mockResolvedValueOnce(ghi());
      const near = team('gan-nhung-bi-chan');
      const far = team('xa-hon-nhung-di-duoc');
      gisService.findNearestTeams.mockResolvedValueOnce([near, far]);
      routingService.pickBestTeamByRoad.mockResolvedValueOnce({
        mode: 'road',
        team: far,
        travel: { distance_meters: 4200, duration_seconds: 540 },
        closerSkipped: 1,
      });

      const result = await service.create(
        { lat: 11.94, lng: 108.44, type: 'flood' },
        victim,
      );

      expect(result.status).toBe('assigned');
      const [, assignParams] = dataSource.query.mock.calls[2] as [
        string,
        unknown[],
      ];
      expect(assignParams).toEqual(['sos-r1', 'xa-hon-nhung-di-duoc']);
      const [, timelineParams] = dataSource.query.mock.calls[4] as [
        string,
        unknown[],
      ];
      const note = timelineParams[2] as string;
      expect(note).toContain('~9 phút');
      expect(note).toContain('bỏ qua 1 đội gần hơn');
    });

    it('mọi đội trong 10km đều bị chặn → thử tầng 20km, KHÔNG xét lại đội đã bị loại', async () => {
      dataSource.query
        .mockResolvedValueOnce([sosRow('sos-r2')])
        .mockResolvedValueOnce(ghi())
        .mockResolvedValueOnce(ghi())
        .mockResolvedValueOnce(ghi());
      const a = team('a');
      const b = team('b');
      const c = team('c');
      gisService.findNearestTeams
        .mockResolvedValueOnce([a, b]) // tầng 10km
        .mockResolvedValueOnce([a, b, c]); // tầng 20km trả lại a, b + đội mới c
      routingService.pickBestTeamByRoad
        .mockResolvedValueOnce({
          mode: 'blocked',
          team: null,
          travel: null,
          closerSkipped: 2,
        })
        .mockResolvedValueOnce({
          mode: 'road',
          team: c,
          travel: { distance_meters: 9000, duration_seconds: 900 },
          closerSkipped: 0,
        });

      const result = await service.create(
        { lat: 11.94, lng: 108.44, type: 'flood' },
        victim,
      );

      expect(result.status).toBe('assigned');
      // Lần xét thứ 2 chỉ gồm đội mới (c), a và b đã bị loại ở tầng 1.
      const secondCall = routingService.pickBestTeamByRoad.mock
        .calls[1] as unknown[];
      expect(secondCall[0]).toEqual([c]);
      const [, assignParams] = dataSource.query.mock.calls[2] as [
        string,
        unknown[],
      ];
      expect(assignParams).toEqual(['sos-r2', 'c']);
    });

    it('mọi đội ở cả 2 tầng đều bị chặn → giữ pending cho commander phân công tay', async () => {
      dataSource.query.mockResolvedValueOnce([sosRow('sos-r3')]);
      gisService.findNearestTeams
        .mockResolvedValueOnce([team('a')])
        .mockResolvedValueOnce([team('a'), team('b')]);
      routingService.pickBestTeamByRoad.mockResolvedValue({
        mode: 'blocked',
        team: null,
        travel: null,
        closerSkipped: 1,
      });

      const result = await service.create(
        { lat: 11.94, lng: 108.44, type: 'flood' },
        victim,
      );

      expect(result.status).toBe('pending');
      expect(dataSource.query).toHaveBeenCalledTimes(2); // kiểm tra SOS active + INSERT, không UPDATE
      expect(gateway.emitSosUpdated).not.toHaveBeenCalled();
    });

    // Bản deploy 26/11/2026: 1 cảnh báo sạt lở nằm ngay trên đường ra của đội duy nhất còn rảnh → ORS báo "không
    // có đường tránh" → SOS của tài khoản mới nằm 'pending' im lặng, bản đồ nạn nhân trống. Giờ đường xuyên vùng
    // cảnh báo là PHƯƠNG ÁN CUỐI: vẫn giao đội (nhanh nhất), ghi rõ vào timeline để chỉ huy/đội biết mà thận trọng.
    it('mọi đội chỉ có đường XUYÊN vùng cảnh báo → vẫn giao đội nhanh nhất và ghi rõ vào timeline (không để SOS pending)', async () => {
      dataSource.query
        .mockResolvedValueOnce([sosRow('sos-r4')])
        .mockResolvedValueOnce(ghi())
        .mockResolvedValueOnce(ghi())
        .mockResolvedValueOnce(ghi());
      const a = team('a');
      gisService.findNearestTeams
        .mockResolvedValueOnce([a]) // tầng 10km
        .mockResolvedValueOnce([a]); // tầng 20km trả lại đúng đội đó
      routingService.pickBestTeamByRoad.mockResolvedValueOnce({
        mode: 'through_hazard',
        team: a,
        travel: { distance_meters: 5040, duration_seconds: 456 },
        closerSkipped: 0,
      });

      const result = await service.create(
        { lat: 11.94, lng: 108.44, type: 'fire' },
        victim,
      );

      expect(result.status).toBe('assigned');
      // tầng 20km không còn ứng viên mới (a đã xét) → không gọi lại RoutingService
      expect(routingService.pickBestTeamByRoad).toHaveBeenCalledTimes(1);
      const [, assignParams] = dataSource.query.mock.calls[2] as [
        string,
        unknown[],
      ];
      expect(assignParams).toEqual(['sos-r4', 'a']);
      const [, timelineParams] = dataSource.query.mock.calls[4] as [
        string,
        unknown[],
      ];
      const note = timelineParams[2] as string;
      expect(note).toContain('~8 phút');
      expect(note).toContain('xuyên vùng cảnh báo');
      expect(gateway.emitSosUpdated).toHaveBeenCalledWith(
        'sos-r4',
        '24781',
        expect.objectContaining({ status: 'assigned', assignedTeamId: 'a' }),
      );
    });

    it('tầng 10km chỉ có đường xuyên vùng cảnh báo nhưng tầng 20km có đội đường SẠCH → ưu tiên đội đường sạch', async () => {
      dataSource.query
        .mockResolvedValueOnce([sosRow('sos-r5')])
        .mockResolvedValueOnce(ghi())
        .mockResolvedValueOnce(ghi())
        .mockResolvedValueOnce(ghi());
      const a = team('a');
      const c = team('c');
      gisService.findNearestTeams
        .mockResolvedValueOnce([a])
        .mockResolvedValueOnce([a, c]);
      routingService.pickBestTeamByRoad
        .mockResolvedValueOnce({
          mode: 'through_hazard',
          team: a,
          travel: { distance_meters: 3000, duration_seconds: 300 },
          closerSkipped: 0,
        })
        .mockResolvedValueOnce({
          mode: 'road',
          team: c,
          travel: { distance_meters: 9000, duration_seconds: 900 },
          closerSkipped: 0,
        });

      const result = await service.create(
        { lat: 11.94, lng: 108.44, type: 'flood' },
        victim,
      );

      expect(result.status).toBe('assigned');
      const [, assignParams] = dataSource.query.mock.calls[2] as [
        string,
        unknown[],
      ];
      expect(assignParams).toEqual(['sos-r5', 'c']);
      const [, timelineParams] = dataSource.query.mock.calls[4] as [
        string,
        unknown[],
      ];
      expect(timelineParams[2] as string).not.toContain('xuyên vùng cảnh báo');
    });

    describe('đội xuồng/ca nô (Mục 15.46)', () => {
      const ghiChu = () =>
        (dataSource.query.mock.calls[4] as [string, unknown[]])[1][2] as string;
      const giaoCho = () =>
        (dataSource.query.mock.calls[2] as [string, unknown[]])[1][1];
      const khongCoDuongThuy = (t: ReturnType<typeof team>) => ({
        mode: 'no_waterway',
        team: t,
        travel: null,
        closerSkipped: 0,
      });
      beforeEach(() => {
        dataSource.query
          .mockResolvedValueOnce([sosRow('sos-x')])
          .mockResolvedValueOnce(ghi())
          .mockResolvedValueOnce(ghi())
          .mockResolvedValueOnce(ghi());
      });
      const gui = () =>
        service.create({ lat: 11.5, lng: 107.4, type: 'flood' }, victim);

      it('tầng 10km chỉ có đội xuồng không có đường thuỷ → tìm tiếp tầng 20km', async () => {
        const x = team('x');
        const c = team('c');
        gisService.findNearestTeams
          .mockResolvedValueOnce([x])
          .mockResolvedValueOnce([x, c]);
        routingService.pickBestTeamByRoad
          .mockResolvedValueOnce(khongCoDuongThuy(x))
          .mockResolvedValueOnce({
            mode: 'straight_line',
            team: c,
            travel: null,
            closerSkipped: 0,
          });

        expect((await gui()).status).toBe('assigned');
        expect(giaoCho()).toBe('c');
      });

      it('không còn đội nào khác → vẫn giao đội xuồng, timeline ghi rõ phải đổi phương tiện (không để SOS pending)', async () => {
        const x = team('x');
        gisService.findNearestTeams
          .mockResolvedValueOnce([x])
          .mockResolvedValueOnce([x]);
        routingService.pickBestTeamByRoad.mockResolvedValueOnce(
          khongCoDuongThuy(x),
        );

        expect((await gui()).status).toBe('assigned');
        expect(giaoCho()).toBe('x');
        expect(ghiChu()).toContain('không có đường thuỷ');
        expect(ghiChu()).toContain('đổi phương tiện');
      });

      it('đội ô tô đi xuyên vùng cảnh báo được ưu tiên hơn đội xuồng không có đường thuỷ', async () => {
        const x = team('x');
        const a = team('a');
        gisService.findNearestTeams
          .mockResolvedValueOnce([x])
          .mockResolvedValueOnce([x, a]);
        routingService.pickBestTeamByRoad
          .mockResolvedValueOnce(khongCoDuongThuy(x))
          .mockResolvedValueOnce({
            mode: 'through_hazard',
            team: a,
            travel: { distance_meters: 3000, duration_seconds: 300 },
            closerSkipped: 0,
          });

        await gui();
        expect(giaoCho()).toBe('a');
      });

      it('giao đội xuồng có đường thuỷ → timeline ghi "đường thuỷ", không ghi "đường bộ"', async () => {
        const x = { ...team('x'), vehicle: 'boat' };
        gisService.findNearestTeams.mockResolvedValueOnce([x]);
        routingService.pickBestTeamByRoad.mockResolvedValueOnce({
          mode: 'road',
          team: x,
          travel: { distance_meters: 5000, duration_seconds: 1200 },
          closerSkipped: 0,
        });

        await gui();
        expect(ghiChu()).toContain('đường thuỷ ~20 phút');
        expect(ghiChu()).not.toContain('đường bộ');
      });
    });

    it('cả 2 tầng đều chỉ có đường xuyên vùng cảnh báo → chọn đội xuyên NHANH hơn giữa các tầng', async () => {
      dataSource.query
        .mockResolvedValueOnce([sosRow('sos-r6')])
        .mockResolvedValueOnce(ghi())
        .mockResolvedValueOnce(ghi())
        .mockResolvedValueOnce(ghi());
      const a = team('a');
      const b = team('b');
      gisService.findNearestTeams
        .mockResolvedValueOnce([a])
        .mockResolvedValueOnce([a, b]);
      routingService.pickBestTeamByRoad
        .mockResolvedValueOnce({
          mode: 'through_hazard',
          team: a,
          travel: { distance_meters: 6000, duration_seconds: 600 },
          closerSkipped: 0,
        })
        .mockResolvedValueOnce({
          mode: 'through_hazard',
          team: b,
          travel: { distance_meters: 3000, duration_seconds: 300 },
          closerSkipped: 0,
        });

      const result = await service.create(
        { lat: 11.94, lng: 108.44, type: 'flood' },
        victim,
      );

      expect(result.status).toBe('assigned');
      const [, assignParams] = dataSource.query.mock.calls[2] as [
        string,
        unknown[],
      ];
      expect(assignParams).toEqual(['sos-r6', 'b']);
    });

    // SRS F-SOS-01: "Chỉ 1 SOS active cùng lúc/user".
    it('chặn khi victim đã có SOS chưa kết thúc (ConflictException, KHÔNG insert thêm)', async () => {
      // Ghi đè mock rỗng của beforeEach: lần này truy vấn kiểm tra TÌM THẤY một SOS active.
      dataSource.query.mockReset();
      dataSource.query.mockResolvedValueOnce([{ id: 'sos-dang-chay' }]);

      await expect(
        service.create({ lat: 11.94, lng: 108.44, type: 'flood' }, victim),
      ).rejects.toThrow(ConflictException);

      // Chỉ đúng 1 truy vấn (phép kiểm) — KHÔNG được chạy tới INSERT.
      expect(dataSource.query).toHaveBeenCalledTimes(1);
      expect(gateway.emitNewSos).not.toHaveBeenCalled();
      expect(notifications.sendSosSms).not.toHaveBeenCalled();

      const [sql, params] = dataSource.query.mock.calls[0] as [
        string,
        unknown[],
      ];
      expect(sql).toContain('NOT (status = ANY($2))');
      expect(params).toEqual([
        'victim-1',
        ['resolved', 'cancelled', 'false_alarm'],
      ]);
    });

    it('cho phép gửi SOS mới khi các SOS cũ đều đã kết thúc', async () => {
      // beforeEach đã cho truy vấn kiểm tra trả [] (không có SOS active) — đây chính là ca
      // ngược của test trên, xác nhận phép chặn không chặn nhầm người dùng hợp lệ.
      dataSource.query.mockResolvedValueOnce([
        {
          id: 'sos-moi',
          type: 'flood',
          status: 'pending',
          ward_code: '24781',
          created_at: new Date('2026-01-01T00:00:00Z'),
          cancel_deadline: new Date('2026-01-01T00:03:00Z'),
          location_estimated: false,
        },
      ]);

      const result = await service.create(
        { lat: 11.94, lng: 108.44, type: 'flood' },
        victim,
      );

      expect(result.id).toBe('sos-moi');
      expect(gateway.emitNewSos).toHaveBeenCalled();
    });

    // Mục 15.41: ca cấp 4 (nguy kịch) ưu tiên đội đúng chuyên môn TRONG CÙNG bán kính.
    describe('cấp 4 — ưu tiên đội đúng chuyên môn', () => {
      function sosMoi(type: string, severity: number) {
        return {
          id: 'sos-cm',
          type,
          status: 'pending',
          ward_code: '24781',
          created_at: new Date('2026-01-01T00:00:00Z'),
          cancel_deadline: new Date('2026-01-01T00:03:00Z'),
          location_estimated: false,
          severity,
          severity_source: 'default',
        };
      }
      const doiThuong = {
        id: 'team-a',
        name: 'Đội A',
        specialties: ['medical'],
      };
      const doiDuoiNuoc = {
        id: 'team-b',
        name: 'Đội B',
        specialties: ['flood', 'medical'],
      };

      it('đuối nước cấp 4: bỏ qua đội gần hơn nhưng không chuyên, giao đội cứu nạn dưới nước', async () => {
        dataSource.query
          .mockResolvedValueOnce([sosMoi('drowning', 4)])
          .mockResolvedValue(ghi());
        gisService.findNearestTeams.mockResolvedValueOnce([
          doiThuong,
          doiDuoiNuoc,
        ]);

        await service.create(
          { lat: 11.94, lng: 108.44, type: 'drowning' },
          victim,
        );

        expect(
          (routingService.pickBestTeamByRoad.mock.calls[0] as unknown[])[0],
        ).toEqual([doiDuoiNuoc]);
        const [, assignParams] = dataSource.query.mock.calls[2] as [
          string,
          unknown[],
        ];
        expect(assignParams).toEqual(['sos-cm', 'team-b']);
        const [, timelineParams] = dataSource.query.mock.calls[4] as [
          string,
          unknown[],
        ];
        expect(String(timelineParams[2])).toContain('đúng chuyên môn');
      });

      it('cấp 4 mà trong bán kính không đội nào đúng chuyên môn → chọn như cũ trong mọi đội', async () => {
        dataSource.query
          .mockResolvedValueOnce([sosMoi('drowning', 4)])
          .mockResolvedValue(ghi());
        gisService.findNearestTeams.mockResolvedValueOnce([doiThuong]);

        await service.create(
          { lat: 11.94, lng: 108.44, type: 'drowning' },
          victim,
        );

        expect(
          (routingService.pickBestTeamByRoad.mock.calls[0] as unknown[])[0],
        ).toEqual([doiThuong]);
        const [, assignParams] = dataSource.query.mock.calls[2] as [
          string,
          unknown[],
        ];
        expect(assignParams).toEqual(['sos-cm', 'team-a']);
      });

      it('đội đúng chuyên môn bị cảnh báo chặn hẳn → vẫn xét các đội còn lại, không bỏ SOS pending', async () => {
        dataSource.query
          .mockResolvedValueOnce([sosMoi('drowning', 4)])
          .mockResolvedValue(ghi());
        gisService.findNearestTeams.mockResolvedValueOnce([
          doiThuong,
          doiDuoiNuoc,
        ]);
        routingService.pickBestTeamByRoad
          .mockResolvedValueOnce({
            mode: 'blocked',
            team: null,
            travel: null,
            closerSkipped: 0,
          })
          .mockResolvedValueOnce({
            mode: 'road',
            team: doiThuong,
            travel: { distance_meters: 1000, duration_seconds: 120 },
            closerSkipped: 0,
          });

        const result = await service.create(
          { lat: 11.94, lng: 108.44, type: 'drowning' },
          victim,
        );

        expect(result.status).toBe('assigned');
        // Đội chuyên môn đã tính đường ở lượt đầu — không gọi ORS lại cho nó (tốn hạn mức free tier).
        expect(
          (routingService.pickBestTeamByRoad.mock.calls[1] as unknown[])[0],
        ).toEqual([doiThuong]);
      });

      it('đội chuyên môn chỉ có đường xuyên cảnh báo, đội còn lại bị chặn → vẫn giao đội chuyên (xuyên)', async () => {
        dataSource.query
          .mockResolvedValueOnce([sosMoi('drowning', 4)])
          .mockResolvedValue(ghi());
        gisService.findNearestTeams
          .mockResolvedValueOnce([doiThuong, doiDuoiNuoc])
          .mockResolvedValueOnce([]);
        routingService.pickBestTeamByRoad
          .mockResolvedValueOnce({
            mode: 'through_hazard',
            team: doiDuoiNuoc,
            travel: { distance_meters: 3000, duration_seconds: 400 },
            closerSkipped: 0,
          })
          .mockResolvedValueOnce({
            mode: 'blocked',
            team: null,
            travel: null,
            closerSkipped: 0,
          });

        const result = await service.create(
          { lat: 11.94, lng: 108.44, type: 'drowning' },
          victim,
        );

        expect(result.status).toBe('assigned');
        const [, assignParams] = dataSource.query.mock.calls[2] as [
          string,
          unknown[],
        ];
        expect(assignParams).toEqual(['sos-cm', 'team-b']);
      });

      it('mọi đội trong bán kính đều đúng chuyên môn và bị chặn → không gọi ORS lần 2', async () => {
        dataSource.query
          .mockResolvedValueOnce([sosMoi('drowning', 4)])
          .mockResolvedValue(ghi());
        gisService.findNearestTeams
          .mockResolvedValueOnce([doiDuoiNuoc])
          .mockResolvedValueOnce([]);
        routingService.pickBestTeamByRoad.mockResolvedValueOnce({
          mode: 'blocked',
          team: null,
          travel: null,
          closerSkipped: 0,
        });

        await service.create(
          { lat: 11.94, lng: 108.44, type: 'drowning' },
          victim,
        );

        expect(routingService.pickBestTeamByRoad).toHaveBeenCalledTimes(1);
      });

      it('ca dưới cấp 4: KHÔNG lọc theo chuyên môn (giữ đội đến nhanh nhất)', async () => {
        dataSource.query
          .mockResolvedValueOnce([sosMoi('flood', 3)])
          .mockResolvedValue(ghi());
        gisService.findNearestTeams.mockResolvedValueOnce([
          doiThuong,
          doiDuoiNuoc,
        ]);

        await service.create(
          { lat: 11.94, lng: 108.44, type: 'flood' },
          victim,
        );

        expect(
          (routingService.pickBestTeamByRoad.mock.calls[0] as unknown[])[0],
        ).toEqual([doiThuong, doiDuoiNuoc]);
      });

      it('ca cấp 4 không có đội nào → thông báo đẩy cho chỉ huy kèm cấp 4', async () => {
        dataSource.query.mockResolvedValueOnce([sosMoi('fire', 4)]);

        await service.create({ lat: 11.94, lng: 108.44, type: 'fire' }, victim);

        expect(push.baoSosMoiChuaCoDoi).toHaveBeenCalledWith(
          'sos-cm',
          'fire',
          4,
        );
      });
    });
  });

  describe('cancel', () => {
    const victim = buildUser({ id: 'victim-1' });

    it('ném NotFoundException khi không tìm thấy SOS', async () => {
      dataSource.query.mockResolvedValueOnce([]);

      await expect(service.cancel('sos-1', victim)).rejects.toThrow(
        NotFoundException,
      );
    });

    it('ném ForbiddenException khi người huỷ không phải chủ SOS', async () => {
      dataSource.query.mockResolvedValueOnce([
        {
          id: 'sos-1',
          victim_id: 'someone-else',
          status: 'pending',
          cancel_deadline: new Date(Date.now() + 60_000),
        },
      ]);

      await expect(service.cancel('sos-1', victim)).rejects.toThrow(
        ForbiddenException,
      );
    });

    it('ném BadRequestException khi SOS đã kết thúc', async () => {
      dataSource.query.mockResolvedValueOnce([
        {
          id: 'sos-1',
          victim_id: victim.id,
          status: 'resolved',
          cancel_deadline: new Date(Date.now() + 60_000),
        },
      ]);

      await expect(service.cancel('sos-1', victim)).rejects.toThrow(
        BadRequestException,
      );
    });

    it('huỷ trước cancel_deadline → không bị phạt, không đổi trạng thái tài khoản', async () => {
      dataSource.query
        .mockResolvedValueOnce([
          {
            id: 'sos-1',
            victim_id: victim.id,
            status: 'pending',
            cancel_deadline: new Date(Date.now() + 60_000),
          },
        ])
        .mockResolvedValueOnce(ghi());

      const result = await service.cancel('sos-1', victim);

      expect(result).toEqual({
        sosId: 'sos-1',
        status: 'cancelled',
        penaltyApplied: false,
        accountFlagged: false,
      });
      expect(dataSource.query).toHaveBeenCalledTimes(2);
    });

    it('huỷ sau cancel_deadline → bị phạt, tăng late_cancel_count và có thể bị flag', async () => {
      dataSource.query
        .mockResolvedValueOnce([
          {
            id: 'sos-1',
            victim_id: victim.id,
            status: 'assigned',
            cancel_deadline: new Date(Date.now() - 60_000),
          },
        ])
        .mockResolvedValueOnce(ghi())
        // UPDATE users ... RETURNING → tuple [rows, affectedCount] (xem Mục 15.11).
        .mockResolvedValueOnce([
          [{ late_cancel_count: 3, is_flagged: true }],
          1,
        ]);

      const result = await service.cancel('sos-1', victim);

      expect(result).toEqual({
        sosId: 'sos-1',
        status: 'cancelled',
        penaltyApplied: true,
        accountFlagged: true,
      });
      expect(dataSource.query).toHaveBeenCalledTimes(3);
      const [, params] = dataSource.query.mock.calls[2] as [string, unknown[]];
      expect(params).toEqual(['victim-1', 3]);
    });

    // Lỗi thật: cancel() chưa từng phát socket — commander/rescuer chỉ thấy SOS bị huỷ sau khi F5.
    it('phát sos:updated (cancelled + penaltyApplied + đội + xã) để Dashboard/Rescuer cập nhật ngay', async () => {
      dataSource.query
        .mockResolvedValueOnce([
          {
            id: 'sos-1',
            victim_id: victim.id,
            status: 'assigned',
            assigned_team_id: 'team-1',
            ward_code: '24781',
            cancel_deadline: new Date(Date.now() + 60_000),
          },
        ])
        .mockResolvedValueOnce(ghi({ assigned_team_id: 'team-1' }))
        .mockResolvedValue(ghi());

      await service.cancel('sos-1', victim);

      expect(gateway.emitSosUpdated).toHaveBeenCalledWith(
        'sos-1',
        '24781',
        expect.objectContaining({
          sosId: 'sos-1',
          status: 'cancelled',
          wardCode: '24781',
          assignedTeamId: 'team-1',
          penaltyApplied: false,
        }),
      );
    });

    it('SOS chưa có đội/chưa suy ra xã vẫn phát (commander vẫn cần thấy), không gửi assignedTeamId', async () => {
      dataSource.query
        .mockResolvedValueOnce([
          {
            id: 'sos-2',
            victim_id: victim.id,
            status: 'pending',
            assigned_team_id: null,
            ward_code: null,
            cancel_deadline: new Date(Date.now() + 60_000),
          },
        ])
        .mockResolvedValue(ghi());

      await service.cancel('sos-2', victim);

      expect(gateway.emitSosUpdated).toHaveBeenCalledTimes(1);
      const [id, xa, payload] = gateway.emitSosUpdated.mock.calls[0] as [
        string,
        string,
        Record<string, unknown>,
      ];
      expect(id).toBe('sos-2');
      expect(xa).toBe('');
      expect(payload.status).toBe('cancelled');
      expect(payload).not.toHaveProperty('assignedTeamId');
    });

    it('lỗi nghiệp vụ (không phải chủ SOS) → KHÔNG phát gì', async () => {
      dataSource.query.mockResolvedValueOnce([
        { id: 'sos-1', victim_id: 'nguoi-khac', status: 'pending' },
      ]);
      await expect(service.cancel('sos-1', victim)).rejects.toThrow(
        ForbiddenException,
      );
      expect(gateway.emitSosUpdated).not.toHaveBeenCalled();
    });

    it('huỷ SOS đã được phân công đội → giải phóng đội về available (tránh kẹt busy vĩnh viễn)', async () => {
      dataSource.query
        .mockResolvedValueOnce([
          {
            id: 'sos-1',
            victim_id: victim.id,
            status: 'assigned',
            assigned_team_id: 'team-1',
            cancel_deadline: new Date(Date.now() + 60_000),
          },
        ])
        .mockResolvedValueOnce(ghi({ assigned_team_id: 'team-1' }))
        .mockResolvedValueOnce(ghi());

      await service.cancel('sos-1', victim);

      expect(dataSource.query).toHaveBeenCalledTimes(3);
      const [releaseSql, releaseParams] = dataSource.query.mock.calls[2] as [
        string,
        unknown[],
      ];
      expect(releaseSql).toMatch(/rescue_teams SET status = 'available'/);
      // Chỉ nhả khi đội không còn SOS nào khác đang làm.
      expect(releaseSql).toMatch(/NOT EXISTS/);
      expect(releaseParams).toEqual(['team-1']);
    });

    it('huỷ SOS chưa được phân công đội nào → không đụng tới rescue_teams', async () => {
      dataSource.query
        .mockResolvedValueOnce([
          {
            id: 'sos-1',
            victim_id: victim.id,
            status: 'pending',
            assigned_team_id: null,
            cancel_deadline: new Date(Date.now() + 60_000),
          },
        ])
        .mockResolvedValueOnce(ghi());

      await service.cancel('sos-1', victim);

      expect(dataSource.query).toHaveBeenCalledTimes(2);
    });
  });

  describe('findMyActive', () => {
    const victim = buildUser({ id: 'victim-1' });

    it('trả về null khi victim không có SOS nào đang hoạt động', async () => {
      dataSource.query.mockResolvedValueOnce([]);

      const result = await service.findMyActive(victim);

      expect(result).toBeNull();
      const [sql, params] = dataSource.query.mock.calls[0] as [
        string,
        unknown[],
      ];
      // Danh sách trạng thái kết thúc giờ truyền qua THAM SỐ ($2) thay vì nhúng thẳng vào
      // chuỗi SQL — dùng chung hằng số SOS_TERMINAL_STATUSES với phép chặn trong create().
      expect(sql).toContain('NOT (s.status = ANY($2))');
      expect(params).toEqual([
        'victim-1',
        ['resolved', 'cancelled', 'false_alarm'],
      ]);
    });

    it('trả về SOS mới nhất kèm timeline khi có SOS đang hoạt động', async () => {
      const sosRow = {
        id: 'sos-1',
        victim_id: 'victim-1',
        type: 'flood',
        status: 'assigned',
        description: null,
        image_url: null,
        ward_code: '24781',
        false_alarm_count: 0,
        cancel_deadline: new Date('2026-01-01T00:03:00Z'),
        created_at: new Date('2026-01-01T00:00:00Z'),
        updated_at: new Date('2026-01-01T00:01:00Z'),
        resolved_at: null,
        assigned_team_id: 'team-1',
        lat: 11.94,
        lng: 108.44,
        victim_name: 'Nguyen Van A',
        victim_phone: '0901234567',
        team_name: 'Đội 1',
        team_status: 'busy',
      };
      dataSource.query.mockResolvedValueOnce([sosRow]).mockResolvedValueOnce([
        {
          id: 't1',
          actor_id: 'commander-1',
          action: 'assigned',
          note: null,
          created_at: new Date('2026-01-01T00:01:00Z'),
        },
      ]);

      const result = await service.findMyActive(victim);

      expect(result).toEqual({
        ...sosRow,
        timeline: [
          {
            id: 't1',
            actor_id: 'commander-1',
            action: 'assigned',
            note: null,
            created_at: new Date('2026-01-01T00:01:00Z'),
          },
        ],
      });
      expect(dataSource.query).toHaveBeenCalledTimes(2);
    });

    // Fix #2 (Mục 15.11): victim thấy đội đang tới — lấy vị trí hiện tại của đội được giao
    // qua đúng LEFT JOIN rescue_teams sẵn có, không thêm route/socket nào.
    it('lấy kèm toạ độ hiện tại của đội được giao', async () => {
      dataSource.query.mockResolvedValueOnce([]);

      await service.findMyActive(victim);

      const [sql] = dataSource.query.mock.calls[0] as [string, unknown[]];
      expect(sql).toContain('ST_Y(rt.current_location::geometry) AS team_lat');
      expect(sql).toContain('ST_X(rt.current_location::geometry) AS team_lng');
    });
  });

  // Nạn nhân xem đường đội đang tới kiểu Grab. Chỉ là thông tin PHỤ: mọi trục trặc (chưa có đội, ORS lỗi...)
  // phải trả null chứ không được làm hỏng màn hình theo dõi SOS (frontend vẫn còn chấm xanh của đội).
  describe('findTeamRoute — nạn nhân xem đường đội đang tới', () => {
    const victim = buildUser({ id: 'victim-1' });
    const row = (over: Record<string, unknown> = {}) => ({
      id: 'sos-1',
      victim_id: 'victim-1',
      type: 'medical',
      status: 'assigned',
      lat: 11.9669,
      lng: 108.4531,
      assigned_team_id: 'team-1',
      team_lat: 11.9559,
      team_lng: 108.4466,
      ...over,
    });
    const ROUTE = {
      distance_meters: 3100,
      duration_seconds: 228,
      geometry: [
        [11.9559, 108.4466],
        [11.9669, 108.4531],
      ],
      instructions: [],
    };
    let nowSpy: jest.SpyInstance<number, []>;

    beforeEach(() => {
      nowSpy = jest.spyOn(Date, 'now').mockReturnValue(1_000_000);
    });
    afterEach(() => {
      nowSpy.mockRestore();
    });

    it('ném NotFoundException khi không có SOS', async () => {
      dataSource.query.mockResolvedValueOnce([]);

      await expect(service.findTeamRoute('sos-x', victim)).rejects.toThrow(
        NotFoundException,
      );
      expect(routingService.findRoute).not.toHaveBeenCalled();
    });

    it('ném ForbiddenException khi SOS của người khác (không lộ vị trí đội cho người lạ)', async () => {
      dataSource.query.mockResolvedValueOnce([row({ victim_id: 'nguoi-la' })]);

      await expect(service.findTeamRoute('sos-1', victim)).rejects.toThrow(
        ForbiddenException,
      );
      expect(routingService.findRoute).not.toHaveBeenCalled();
    });

    it.each([
      [
        'SOS chưa có đội (pending)',
        {
          status: 'pending',
          assigned_team_id: null,
          team_lat: null,
          team_lng: null,
        },
      ],
      ['đội chưa gửi GPS lần nào', { team_lat: null, team_lng: null }],
      ['đội đã tới nơi (arrived)', { status: 'arrived' }],
      ['SOS đã hoàn tất (resolved)', { status: 'resolved' }],
      ['SOS đã huỷ (cancelled)', { status: 'cancelled' }],
    ])('%s → trả null, KHÔNG gọi ORS', async (_ten, over) => {
      dataSource.query.mockResolvedValueOnce([row(over)]);

      const result = await service.findTeamRoute('sos-1', victim);

      expect(result).toBeNull();
      expect(routingService.findRoute).not.toHaveBeenCalled();
    });

    it('đang giao đội: tính tuyến từ VỊ TRÍ ĐỘI tới NẠN NHÂN, không kèm hướng dẫn rẽ, rồi trả về', async () => {
      dataSource.query.mockResolvedValueOnce([row()]);
      routingService.findRoute.mockResolvedValueOnce(ROUTE);

      const result = await service.findTeamRoute('sos-1', victim);

      expect(result).toEqual(ROUTE);
      expect(routingService.findRoute).toHaveBeenCalledWith(
        11.9559, // vĩ độ đội
        108.4466, // kinh độ đội
        11.9669, // vĩ độ nạn nhân
        108.4531, // kinh độ nạn nhân
        { detailed: false, profile: 'car' }, // không tra được vehicle → mặc định ô tô
      );
      const [, params] = dataSource.query.mock.calls[0] as [string, unknown[]];
      expect(params).toEqual(['sos-1']);
    });

    it.each(['motorcycle', 'foot', 'car'] as const)(
      'đội đi %s → tuyến đội → nạn nhân tính theo ĐÚNG phương tiện đó',
      async (vehicle) => {
        dataSource.query
          .mockResolvedValueOnce([row()])
          .mockResolvedValueOnce([{ vehicle }]); // tra phương tiện của đội được giao
        routingService.findRoute.mockResolvedValueOnce(ROUTE);

        await service.findTeamRoute('sos-1', victim);

        expect(routingService.findRoute).toHaveBeenCalledWith(
          11.9559,
          108.4466,
          11.9669,
          108.4531,
          { detailed: false, profile: vehicle },
        );
        const [sql, params] = dataSource.query.mock.calls[1] as [
          string,
          unknown[],
        ];
        expect(sql).toContain('vehicle');
        expect(params).toEqual(['team-1']);
      },
    );

    it('tra phương tiện của đội lỗi (VD chưa chạy migration gis/18) → vẫn có tuyến, tính theo ô tô', async () => {
      dataSource.query
        .mockResolvedValueOnce([row()])
        .mockRejectedValueOnce(new Error('column "vehicle" does not exist'));
      routingService.findRoute.mockResolvedValueOnce(ROUTE);

      await expect(service.findTeamRoute('sos-1', victim)).resolves.toEqual(
        ROUTE,
      );
      expect(routingService.findRoute).toHaveBeenCalledWith(
        11.9559,
        108.4466,
        11.9669,
        108.4531,
        { detailed: false, profile: 'car' },
      );
    });

    it('giá trị vehicle lạ trong DB → ô tô', async () => {
      dataSource.query
        .mockResolvedValueOnce([row()])
        .mockResolvedValueOnce([{ vehicle: 'tank' }]);
      routingService.findRoute.mockResolvedValueOnce(ROUTE);

      await service.findTeamRoute('sos-1', victim);

      expect(routingService.findRoute).toHaveBeenCalledWith(
        11.9559,
        108.4466,
        11.9669,
        108.4531,
        { detailed: false, profile: 'car' },
      );
    });

    it('đội đang đi (in_progress) cũng có tuyến', async () => {
      dataSource.query.mockResolvedValueOnce([row({ status: 'in_progress' })]);
      routingService.findRoute.mockResolvedValueOnce(ROUTE);

      expect(await service.findTeamRoute('sos-1', victim)).toEqual(ROUTE);
    });

    it('ORS lỗi/thiếu key/ngoài tỉnh → trả null thay vì làm hỏng màn hình theo dõi SOS', async () => {
      dataSource.query.mockResolvedValueOnce([row()]);
      routingService.findRoute.mockRejectedValueOnce(
        new ServiceUnavailableException('Không kết nối được dịch vụ tìm đường'),
      );

      await expect(service.findTeamRoute('sos-1', victim)).resolves.toBeNull();
    });

    it('nhớ kết quả 25 giây (nạn nhân poll liên tục không bắn thêm lượt ORS), quá 25 giây thì tính lại', async () => {
      dataSource.query.mockResolvedValue([row()]);
      routingService.findRoute.mockResolvedValue(ROUTE);

      await service.findTeamRoute('sos-1', victim);
      nowSpy.mockReturnValue(1_000_000 + 24_000);
      await service.findTeamRoute('sos-1', victim);
      expect(routingService.findRoute).toHaveBeenCalledTimes(1);

      nowSpy.mockReturnValue(1_000_000 + 26_000);
      await service.findTeamRoute('sos-1', victim);
      expect(routingService.findRoute).toHaveBeenCalledTimes(2);
    });

    it('đội đổi phương tiện khi cache còn hạn → tính lại theo phương tiện MỚI (không trả tuyến ô tô cho đội đã đi bộ)', async () => {
      dataSource.query
        .mockResolvedValueOnce([row()])
        .mockResolvedValueOnce([{ vehicle: 'car' }]) // lần 1: đội đi ô tô
        .mockResolvedValueOnce([row()])
        .mockResolvedValueOnce([{ vehicle: 'foot' }]); // lần 2 (sau 5 giây): đội đổi sang đi bộ
      const ROUTE_FOOT = { ...ROUTE, duration_seconds: 2400 };
      routingService.findRoute
        .mockResolvedValueOnce(ROUTE)
        .mockResolvedValueOnce(ROUTE_FOOT);

      await service.findTeamRoute('sos-1', victim);
      nowSpy.mockReturnValue(1_000_000 + 5_000);
      const second = await service.findTeamRoute('sos-1', victim);

      expect(routingService.findRoute).toHaveBeenCalledTimes(2);
      expect(routingService.findRoute).toHaveBeenLastCalledWith(
        11.9559,
        108.4466,
        11.9669,
        108.4531,
        { detailed: false, profile: 'foot' },
      );
      expect(second).toEqual(ROUTE_FOOT);
    });

    it('cùng phương tiện → vẫn dùng cache 25 giây (chỉ tốn thêm 1 truy vấn nhẹ tra phương tiện, không tốn lượt ORS)', async () => {
      dataSource.query
        .mockResolvedValueOnce([row()])
        .mockResolvedValueOnce([{ vehicle: 'motorcycle' }])
        .mockResolvedValueOnce([row()])
        .mockResolvedValueOnce([{ vehicle: 'motorcycle' }]);
      routingService.findRoute.mockResolvedValue(ROUTE);

      await service.findTeamRoute('sos-1', victim);
      nowSpy.mockReturnValue(1_000_000 + 5_000);
      await service.findTeamRoute('sos-1', victim);

      expect(routingService.findRoute).toHaveBeenCalledTimes(1);
    });

    // Tuyến nhớ tạm phải khớp ĐÚNG đội + vị trí đội lúc tính: đổi đội ở instance backend khác
    // (không xoá được cache ở đây) hoặc đội vừa gửi GPS mới thì nạn nhân không được thấy tuyến cũ.
    it('đổi đội hoặc đội đổi vị trí trong 25 giây → tính lại, không trả tuyến đội cũ', async () => {
      // Mỗi lượt findTeamRoute: 1 truy vấn SOS rồi 1 truy vấn tra phương tiện của đội (lần nào cũng ô tô).
      const oTo = [{ vehicle: 'car' }];
      dataSource.query
        .mockResolvedValueOnce([row()])
        .mockResolvedValueOnce(oTo)
        .mockResolvedValueOnce([row({ assigned_team_id: 'team-2' })])
        .mockResolvedValueOnce(oTo)
        .mockResolvedValueOnce([
          row({ assigned_team_id: 'team-2', team_lat: 11.96 }),
        ])
        .mockResolvedValueOnce(oTo)
        .mockResolvedValueOnce([
          row({ assigned_team_id: 'team-2', team_lat: 11.96 }),
        ])
        .mockResolvedValueOnce(oTo);
      routingService.findRoute.mockResolvedValue(ROUTE);

      await service.findTeamRoute('sos-1', victim);
      await service.findTeamRoute('sos-1', victim); // đội khác
      await service.findTeamRoute('sos-1', victim); // cùng đội, vị trí mới
      await service.findTeamRoute('sos-1', victim); // không đổi gì → dùng lại
      expect(routingService.findRoute).toHaveBeenCalledTimes(3);
    });

    it('SOS đã kết thúc → bỏ tuyến đã nhớ (không trả lại tuyến cũ khi SOS khác dùng lại)', async () => {
      dataSource.query
        .mockResolvedValueOnce([row()])
        .mockResolvedValueOnce([{ vehicle: 'car' }]) // tra phương tiện của đội lúc tính tuyến lần 1
        .mockResolvedValueOnce([row({ status: 'resolved' })])
        .mockResolvedValueOnce([row()])
        .mockResolvedValueOnce([{ vehicle: 'car' }]); // tính lại tuyến lần 2
      routingService.findRoute.mockResolvedValue(ROUTE);

      await service.findTeamRoute('sos-1', victim); // tính + nhớ
      await service.findTeamRoute('sos-1', victim); // resolved → null, xoá nhớ
      await service.findTeamRoute('sos-1', victim); // lại active → phải tính lại

      expect(routingService.findRoute).toHaveBeenCalledTimes(2);
    });
  });

  describe('assign', () => {
    const commander = buildUser({ id: 'commander-1', role: 'commander' });

    it('ném NotFoundException khi không tìm thấy SOS', async () => {
      dataSource.query.mockResolvedValueOnce([]);

      await expect(
        service.assign('sos-1', 'team-1', commander),
      ).rejects.toThrow(NotFoundException);
    });

    it('ném BadRequestException khi SOS không ở trạng thái pending', async () => {
      dataSource.query.mockResolvedValueOnce([
        { status: 'assigned', ward_code: '24781', assigned_team_id: 't0' },
      ]);

      await expect(
        service.assign('sos-1', 'team-1', commander),
      ).rejects.toThrow(BadRequestException);
    });

    it('ném NotFoundException khi không tìm thấy đội cứu hộ', async () => {
      dataSource.query
        .mockResolvedValueOnce([
          { status: 'pending', ward_code: '24781', assigned_team_id: null },
        ])
        .mockResolvedValueOnce([]);

      await expect(
        service.assign('sos-1', 'team-1', commander),
      ).rejects.toThrow(NotFoundException);
    });

    it('ném BadRequestException khi đội cứu hộ không sẵn sàng', async () => {
      dataSource.query
        .mockResolvedValueOnce([
          { status: 'pending', ward_code: '24781', assigned_team_id: null },
        ])
        .mockResolvedValueOnce([{ status: 'busy' }]);

      await expect(
        service.assign('sos-1', 'team-1', commander),
      ).rejects.toThrow(BadRequestException);
    });

    it('phân công thành công → cập nhật SOS, đội, timeline và emit socket', async () => {
      const updatedAt = new Date('2026-01-02T00:00:00Z');
      dataSource.query
        .mockResolvedValueOnce([
          { status: 'pending', ward_code: '24781', assigned_team_id: null },
        ])
        .mockResolvedValueOnce([{ status: 'available' }])
        // UPDATE...RETURNING: TypeORM trả tuple [rows, affectedCount], KHÔNG phải mảng rows
        // thẳng như SELECT/INSERT — mock phải đúng hình dạng driver thật (Mục 15.11).
        .mockResolvedValueOnce([[{ updated_at: updatedAt }], 1])
        .mockResolvedValueOnce(ghi())
        .mockResolvedValueOnce(ghi());

      const result = await service.assign('sos-1', 'team-1', commander);

      expect(result).toEqual({
        sosId: 'sos-1',
        teamId: 'team-1',
        status: 'assigned',
        wardCode: '24781',
        updatedAt: updatedAt.toISOString(),
      });
      expect(gateway.emitSosUpdated).toHaveBeenCalledWith(
        'sos-1',
        '24781',
        expect.objectContaining({
          status: 'assigned',
          assignedTeamId: 'team-1',
        }),
      );
    });
  });

  // Đổi đội cho SOS đã giao (Mục 15.40): đội đang trên đường bị chặn, hỏng xe... Trước đây
  // assign() chỉ nhận SOS 'pending' nên SOS đã tự phân công thì commander không làm gì được.
  describe('reassign', () => {
    const commander = buildUser({ id: 'commander-1', role: 'commander' });
    // mock.calls của jest.Mock không có kiểu → ép một lần ở đây cho lint.
    const cacLanGoiSql = (): [string, unknown[]][] =>
      (dataSource.query.mock.calls as unknown[][]).map((c) => [
        String(c[0]),
        c[1] as unknown[],
      ]);
    const sosDangGiao = {
      status: 'in_progress',
      ward_code: '24781',
      assigned_team_id: 'team-cu',
      type: 'flood',
      old_team_name: 'Đội A',
    };

    it('không tìm thấy SOS → NotFoundException', async () => {
      dataSource.query.mockResolvedValueOnce([]);
      await expect(
        service.reassign('sos-1', 'team-moi', null, commander),
      ).rejects.toThrow(NotFoundException);
    });

    it.each(['pending', 'arrived', 'resolved', 'cancelled'])(
      'SOS đang "%s" → BadRequestException (chỉ đổi được khi assigned/in_progress)',
      async (status) => {
        dataSource.query.mockResolvedValueOnce([{ ...sosDangGiao, status }]);
        await expect(
          service.reassign('sos-1', 'team-moi', null, commander),
        ).rejects.toThrow(BadRequestException);
      },
    );

    it('chọn lại đúng đội đang giao → BadRequestException', async () => {
      dataSource.query.mockResolvedValueOnce([sosDangGiao]);
      await expect(
        service.reassign('sos-1', 'team-cu', null, commander),
      ).rejects.toThrow(BadRequestException);
    });

    it('đội mới không tồn tại → NotFoundException; đội mới đang bận → BadRequestException', async () => {
      dataSource.query
        .mockResolvedValueOnce([sosDangGiao])
        .mockResolvedValueOnce([]);
      await expect(
        service.reassign('sos-1', 'team-moi', null, commander),
      ).rejects.toThrow(NotFoundException);

      dataSource.query
        .mockResolvedValueOnce([sosDangGiao])
        .mockResolvedValueOnce([{ status: 'busy', name: 'Đội B' }]);
      await expect(
        service.reassign('sos-1', 'team-moi', null, commander),
      ).rejects.toThrow(BadRequestException);
    });

    it('SOS vừa đổi trạng thái/đội ở request khác (UPDATE không khớp dòng nào) → ConflictException, không đụng đội', async () => {
      dataSource.query
        .mockResolvedValueOnce([sosDangGiao])
        .mockResolvedValueOnce([{ status: 'available', name: 'Đội B' }])
        .mockResolvedValueOnce([[], 0]);
      await expect(
        service.reassign('sos-1', 'team-moi', null, commander),
      ).rejects.toThrow(ConflictException);
      const sqls = cacLanGoiSql().map(([q]) => q);
      expect(sqls.some((q) => /UPDATE rescue_teams/.test(q))).toBe(false);
      expect(gateway.emitSosUpdated).not.toHaveBeenCalled();
    });

    it('thành công: SOS về assigned cho đội mới, đội mới busy, đội cũ được trả về, timeline có lý do, socket báo cả đội cũ', async () => {
      const updatedAt = new Date('2026-12-16T05:00:00Z');
      dataSource.query
        .mockResolvedValueOnce([sosDangGiao])
        .mockResolvedValueOnce([{ status: 'available', name: 'Đội B' }])
        .mockResolvedValueOnce([[{ updated_at: updatedAt }], 1])
        .mockResolvedValueOnce(ghi())
        .mockResolvedValueOnce(ghi())
        .mockResolvedValueOnce(ghi());

      const kq = await service.reassign(
        'sos-1',
        'team-moi',
        '  Đường bị sạt lở chặn  ',
        commander,
      );

      expect(kq).toEqual({
        sosId: 'sos-1',
        teamId: 'team-moi',
        previousTeamId: 'team-cu',
        status: 'assigned',
        wardCode: '24781',
        updatedAt: updatedAt.toISOString(),
      });

      const calls = cacLanGoiSql();
      // UPDATE SOS chỉ khớp khi SOS VẪN đang giao cho đội cũ (chống 2 người đổi cùng lúc).
      const capNhatSos = calls.find(([q]) => /UPDATE sos_requests/.test(q));
      expect(capNhatSos?.[0]).toMatch(/assigned_team_id\s*=\s*\$3/);
      expect(capNhatSos?.[1]).toEqual(['sos-1', 'team-moi', 'team-cu']);
      const capNhatDoi = calls.filter(([q]) => /UPDATE rescue_teams/.test(q));
      expect(capNhatDoi.find(([q]) => /'busy'/.test(q))?.[1]).toEqual([
        'team-moi',
      ]);
      const traDoiCu = capNhatDoi.find(([q]) =>
        /SET status = 'available'/.test(q),
      );
      expect(traDoiCu?.[1]).toEqual(['team-cu']);
      // Đội cũ chỉ được trả về rảnh nếu không còn SOS nào khác đang giao cho nó.
      expect(traDoiCu?.[0]).toMatch(/NOT EXISTS/);
      const timeline = calls.find(([q]) => /INSERT INTO sos_timeline/.test(q));
      expect(timeline?.[0]).toMatch(/'reassigned'/);
      expect(timeline?.[1]).toEqual([
        'sos-1',
        'commander-1',
        'Đổi đội: Đội A → Đội B. Lý do: Đường bị sạt lở chặn',
      ]);

      expect(gateway.emitSosUpdated).toHaveBeenCalledWith(
        'sos-1',
        '24781',
        expect.objectContaining({
          status: 'assigned',
          assignedTeamId: 'team-moi',
          previousTeamId: 'team-cu',
        }),
      );
      expect(push.baoDoiDuocGiao).toHaveBeenCalledWith(
        'sos-1',
        'team-moi',
        'flood',
      );
    });

    it('đổi đội xong → nạn nhân không còn thấy tuyến cũ trong cache (tính lại từ đội mới ngay)', async () => {
      const nanNhan = buildUser({ id: 'victim-1' });
      const sosRow = (teamLat: number) => ({
        id: 'sos-1',
        victim_id: 'victim-1',
        type: 'flood',
        status: 'assigned',
        lat: 11.9669,
        lng: 108.4531,
        assigned_team_id: 'team-cu',
        team_lat: teamLat,
        team_lng: 108.4466,
      });
      routingService.findRoute.mockResolvedValue({
        distance_meters: 1,
        duration_seconds: 1,
        geometry: [],
        instructions: [],
      });
      dataSource.query.mockResolvedValueOnce([sosRow(11.9559)]);
      await service.findTeamRoute('sos-1', nanNhan);

      dataSource.query
        .mockResolvedValueOnce([sosDangGiao])
        .mockResolvedValueOnce([{ status: 'available', name: 'Đội B' }])
        .mockResolvedValueOnce([[{ updated_at: new Date() }], 1])
        .mockResolvedValueOnce(ghi())
        .mockResolvedValueOnce(ghi())
        .mockResolvedValueOnce(ghi());
      await service.reassign('sos-1', 'team-moi', null, commander);

      dataSource.query.mockResolvedValueOnce([sosRow(11.9)]);
      await service.findTeamRoute('sos-1', nanNhan);
      expect(routingService.findRoute).toHaveBeenCalledTimes(2);
      expect((routingService.findRoute.mock.calls as unknown[][])[1][0]).toBe(
        11.9,
      );
    });

    it('không ghi lý do → timeline chỉ ghi đổi đội', async () => {
      dataSource.query
        .mockResolvedValueOnce([sosDangGiao])
        .mockResolvedValueOnce([{ status: 'available', name: 'Đội B' }])
        .mockResolvedValueOnce([[{ updated_at: new Date() }], 1])
        .mockResolvedValue(ghi());
      await service.reassign('sos-1', 'team-moi', '   ', commander);
      const timeline = cacLanGoiSql().find(([q]) =>
        /INSERT INTO sos_timeline/.test(q),
      );
      expect(timeline?.[1][2]).toBe('Đổi đội: Đội A → Đội B');
    });
  });

  describe('updateStatus', () => {
    const rescuer = buildUser({ id: 'rescuer-1', role: 'rescuer' });

    it('ném NotFoundException khi không tìm thấy SOS', async () => {
      dataSource.query.mockResolvedValueOnce([]);

      await expect(
        service.updateStatus('sos-1', 'in_progress', null, rescuer),
      ).rejects.toThrow(NotFoundException);
    });

    it('ném ForbiddenException khi SOS chưa được phân công đội', async () => {
      dataSource.query.mockResolvedValueOnce([
        { status: 'pending', ward_code: '24781', assigned_team_id: null },
      ]);

      await expect(
        service.updateStatus('sos-1', 'in_progress', null, rescuer),
      ).rejects.toThrow(ForbiddenException);
    });

    it('ném ForbiddenException khi rescuer không phải leader của đội được phân công', async () => {
      dataSource.query
        .mockResolvedValueOnce([
          { status: 'assigned', ward_code: '24781', assigned_team_id: 't1' },
        ])
        .mockResolvedValueOnce([]);

      await expect(
        service.updateStatus('sos-1', 'in_progress', null, rescuer),
      ).rejects.toThrow(ForbiddenException);
    });

    it('ném BadRequestException khi chuyển trạng thái không hợp lệ (bỏ qua bước)', async () => {
      dataSource.query
        .mockResolvedValueOnce([
          { status: 'assigned', ward_code: '24781', assigned_team_id: 't1' },
        ])
        .mockResolvedValueOnce([{ id: 't1' }]);

      await expect(
        service.updateStatus('sos-1', 'arrived', null, rescuer),
      ).rejects.toThrow(BadRequestException);
    });

    it('chuyển assigned → in_progress hợp lệ, không giải phóng đội', async () => {
      const updatedAt = new Date('2026-01-03T00:00:00Z');
      dataSource.query
        .mockResolvedValueOnce([
          { status: 'assigned', ward_code: '24781', assigned_team_id: 't1' },
        ])
        .mockResolvedValueOnce([{ id: 't1' }])
        // UPDATE...RETURNING: TypeORM trả tuple [rows, affectedCount], KHÔNG phải mảng rows
        // thẳng như SELECT/INSERT — mock phải đúng hình dạng driver thật (Mục 15.11).
        .mockResolvedValueOnce([[{ updated_at: updatedAt }], 1])
        .mockResolvedValueOnce(ghi());

      const result = await service.updateStatus(
        'sos-1',
        'in_progress',
        null,
        rescuer,
      );

      expect(result).toEqual({
        sosId: 'sos-1',
        status: 'in_progress',
        updatedAt: updatedAt.toISOString(),
      });
      expect(dataSource.query).toHaveBeenCalledTimes(4);
    });

    it('chuyển arrived → resolved hợp lệ, giải phóng đội về available', async () => {
      const updatedAt = new Date('2026-01-04T00:00:00Z');
      dataSource.query
        .mockResolvedValueOnce([
          { status: 'arrived', ward_code: '24781', assigned_team_id: 't1' },
        ])
        .mockResolvedValueOnce([{ id: 't1' }])
        // UPDATE...RETURNING: TypeORM trả tuple [rows, affectedCount], KHÔNG phải mảng rows
        // thẳng như SELECT/INSERT — mock phải đúng hình dạng driver thật (Mục 15.11).
        .mockResolvedValueOnce([[{ updated_at: updatedAt }], 1])
        .mockResolvedValueOnce(ghi())
        .mockResolvedValueOnce(ghi());

      const result = await service.updateStatus(
        'sos-1',
        'resolved',
        'Đã cứu hộ xong',
        rescuer,
      );

      expect(result.status).toBe('resolved');
      expect(dataSource.query).toHaveBeenCalledTimes(5);
      const teamUpdateCall = dataSource.query.mock.calls[3] as [
        string,
        unknown[],
      ];
      expect(teamUpdateCall[0]).toMatch(/SET status = 'available'/);
    });
  });

  // Bug thật báo qua test tay (2026-09-11): rescuer là leader của đội được auto-assign
  // (đội gần nhất theo GPS, có thể ở xã khác), nhưng bị ẩn khỏi danh sách vì findAll()/
  // findById() lọc theo s.ward_code === user.wardCode — không liên quan gì tới việc đội
  // của họ có được giao SOS đó hay không. Test dưới tái hiện đúng kịch bản: rescuer ở xã
  // A, SOS ở xã B, nhưng SOS đã được giao cho đội do rescuer này làm leader.
  // Trước đây ORDER BY created_at DESC LIMIT 50 lấy mọi trạng thái: quá 50 SOS gần đây (thiên tai)
  // thì ca 'pending' chờ lâu nhất rơi khỏi bảng điều phối sau khi tải lại.
  describe('findAll — không đánh rơi SOS đang hoạt động', () => {
    it('trả assigned_team_id để màn hình rescuer chỉ tải chi tiết SOS của đội mình', async () => {
      dataSource.query.mockResolvedValueOnce([]);
      await service.findAll(buildUser({ role: 'commander', wardCode: null }));
      expect((dataSource.query.mock.calls[0] as [string])[0]).toMatch(
        /s\.assigned_team_id/,
      );
    });

    it('SOS chưa kết thúc xếp trước, giới hạn chừa đủ chỗ cho MỌI SOS chưa kết thúc', async () => {
      dataSource.query.mockResolvedValueOnce([]);
      await service.findAll(buildUser({ role: 'commander', wardCode: null }));
      const [sql, params] = dataSource.query.mock.calls[0] as [
        string,
        unknown[],
      ];
      expect(sql).not.toMatch(/LIMIT 50\s*$/);
      expect(sql).toMatch(
        /ORDER BY \(s\.status = ANY\(\$1::text\[\]\)\), s\.created_at DESC/,
      );
      expect(sql).toMatch(
        /LIMIT \(SELECT COUNT\(\*\) FROM sos_requests WHERE NOT \(status = ANY\(\$1::text\[\]\)\)\) \+ 50/,
      );
      expect(params).toEqual([['resolved', 'cancelled', 'false_alarm']]);
    });
  });

  describe('findAll — rescuer xem SOS của đội mình dù khác xã', () => {
    const rescuer = buildUser({
      id: 'leader-1',
      role: 'rescuer',
      wardCode: '24823',
    });

    it('thêm điều kiện OR theo đội mình làm leader vào WHERE, không chỉ theo ward_code', async () => {
      dataSource.query.mockResolvedValueOnce([]);

      await service.findAll(rescuer, {});

      const [sql, params] = dataSource.query.mock.calls[0] as [
        string,
        unknown[],
      ];
      expect(sql).toContain('s.ward_code = $1');
      expect(sql).toContain(
        's.assigned_team_id IN (SELECT id FROM rescue_teams WHERE leader_id = $2)',
      );
      expect(params).toEqual([
        '24823',
        'leader-1',
        ['resolved', 'cancelled', 'false_alarm'],
      ]);
    });

    it('trả kèm cờ SĐT nạn nhân đã xác minh chưa (victim_phone_verified)', async () => {
      dataSource.query.mockResolvedValueOnce([]);
      await service.findAll(rescuer, {});
      const [sql] = dataSource.query.mock.calls[0] as [string];
      expect(sql).toContain('u.phone_verified AS victim_phone_verified');
    });
  });

  describe('findById — rescuer xem chi tiết SOS của đội mình dù khác xã', () => {
    const rescuer = buildUser({
      id: 'leader-1',
      role: 'rescuer',
      wardCode: '24823',
    });

    function sosRow(overrides: Record<string, unknown> = {}) {
      return {
        id: 'sos-1',
        victim_id: 'victim-1',
        ward_code: '24778', // khác wardCode của rescuer ở trên
        assigned_team_id: 'team-1',
        team_leader_id: 'leader-1',
        status: 'assigned',
        ...overrides,
      };
    }

    it('cho xem khi khác ward nhưng là leader của đội được giao (fix bug)', async () => {
      dataSource.query
        .mockResolvedValueOnce([sosRow()])
        .mockResolvedValueOnce([]); // timeline

      await expect(service.findById('sos-1', rescuer)).resolves.toMatchObject({
        id: 'sos-1',
      });
    });

    it('vẫn chặn khi khác ward VÀ không phải leader của đội được giao', async () => {
      dataSource.query.mockResolvedValueOnce([
        sosRow({ team_leader_id: 'nguoi-khac' }),
      ]);

      await expect(service.findById('sos-1', rescuer)).rejects.toThrow(
        ForbiddenException,
      );
    });

    it('vẫn cho xem bình thường khi cùng ward (hành vi cũ không đổi)', async () => {
      dataSource.query
        .mockResolvedValueOnce([
          sosRow({
            ward_code: '24823',
            assigned_team_id: null,
            team_leader_id: null,
          }),
        ])
        .mockResolvedValueOnce([]);

      await expect(service.findById('sos-1', rescuer)).resolves.toMatchObject({
        id: 'sos-1',
      });
    });
  });
  describe('findMyHistory — F-UI-02 lịch sử SOS cá nhân', () => {
    const victim = buildUser({ id: 'victim-1' });

    it('chỉ lấy SOS của chính victim, mới nhất trước, phân trang đúng OFFSET', async () => {
      dataSource.query
        .mockResolvedValueOnce([{ id: 'sos-3' }, { id: 'sos-2' }])
        .mockResolvedValueOnce([{ total: 7 }]);

      const kq = await service.findMyHistory(victim, 2, 2);

      expect(kq).toEqual({
        items: [{ id: 'sos-3' }, { id: 'sos-2' }],
        total: 7,
        page: 2,
        limit: 2,
      });
      const [sql, params] = dataSource.query.mock.calls[0] as [
        string,
        unknown[],
      ];
      expect(sql).toContain('s.victim_id = $1');
      expect(sql).toContain('ORDER BY s.created_at DESC');
      expect(sql).toContain('LIMIT $2 OFFSET $3');
      // Trang 2, mỗi trang 2 → bỏ qua 2 dòng đầu.
      expect(params).toEqual(['victim-1', 2, 2]);
      const [sqlDem, paramsDem] = dataSource.query.mock.calls[1] as [
        string,
        unknown[],
      ];
      expect(sqlDem).toContain('COUNT(*)');
      expect(paramsDem).toEqual(['victim-1']);
    });

    it('lấy MỌI trạng thái (kể cả đã huỷ/hoàn tất), không lọc như findMyActive', async () => {
      dataSource.query
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([{ total: 0 }]);

      const kq = await service.findMyHistory(victim, 1, 10);

      const [sql] = dataSource.query.mock.calls[0] as [string, unknown[]];
      expect(sql).not.toContain('NOT (s.status');
      expect(kq).toEqual({ items: [], total: 0, page: 1, limit: 10 });
    });

    it('không trả SĐT/tên nạn nhân (chính họ, thừa) hay toạ độ đội cứu hộ', async () => {
      dataSource.query
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([{ total: 0 }]);
      await service.findMyHistory(victim, 1, 10);
      const [sql] = dataSource.query.mock.calls[0] as [string, unknown[]];
      expect(sql).not.toContain('victim_phone');
      expect(sql).not.toContain('current_location');
    });
  });

  // F-PWA-05 — thông báo đẩy khi trạng thái SOS đổi. PushService tự tìm người nhận theo sosId;
  // ở đây chỉ kiểm SosService gọi ĐÚNG LÚC, và lỗi push KHÔNG BAO GIỜ làm hỏng luồng cứu hộ.
  describe('thông báo đẩy', () => {
    const victim = buildUser({ id: 'victim-1' });
    const commander = buildUser({ id: 'cmd-1', role: 'commander' });
    const rescuer = buildUser({ id: 'rescuer-1', role: 'rescuer' });
    const sosMoi = {
      id: 'sos-9',
      type: 'medical',
      status: 'pending',
      ward_code: '24781',
      created_at: new Date('2026-01-01T00:00:00Z'),
      cancel_deadline: new Date('2026-01-01T00:03:00Z'),
      location_estimated: false,
    };

    it('tạo SOS không có đội nhận → báo commander, KHÔNG báo đội/nạn nhân', async () => {
      dataSource.query
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([sosMoi]);

      await service.create(
        { lat: 11.94, lng: 108.44, type: 'medical' },
        victim,
      );

      expect(push.baoSosMoiChuaCoDoi).toHaveBeenCalledWith(
        'sos-9',
        'medical',
        3,
      );
      expect(push.baoDoiDuocGiao).not.toHaveBeenCalled();
      expect(push.baoNanNhan).not.toHaveBeenCalled();
    });

    it('tạo SOS được tự động phân công → báo trưởng đội + nạn nhân, KHÔNG báo commander', async () => {
      dataSource.query
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([sosMoi])
        .mockResolvedValue(ghi());
      gisService.findNearestTeams.mockResolvedValueOnce([
        { id: 'team-1', name: 'Đội 1' },
      ]);

      await service.create(
        { lat: 11.94, lng: 108.44, type: 'medical' },
        victim,
      );

      expect(push.baoDoiDuocGiao).toHaveBeenCalledWith(
        'sos-9',
        'team-1',
        'medical',
      );
      expect(push.baoNanNhan).toHaveBeenCalledWith('sos-9', 'assigned');
      expect(push.baoSosMoiChuaCoDoi).not.toHaveBeenCalled();
    });

    it('push lỗi (reject) → tạo SOS vẫn thành công', async () => {
      dataSource.query
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([sosMoi]);
      push.baoSosMoiChuaCoDoi.mockRejectedValueOnce(new Error('push down'));

      await expect(
        service.create({ lat: 11.94, lng: 108.44, type: 'medical' }, victim),
      ).resolves.toEqual(expect.objectContaining({ id: 'sos-9' }));
    });

    it('commander phân công tay → báo trưởng đội + nạn nhân', async () => {
      dataSource.query
        .mockResolvedValueOnce([
          {
            status: 'pending',
            ward_code: '24781',
            assigned_team_id: null,
            type: 'fire',
          },
        ])
        .mockResolvedValueOnce([{ status: 'available' }])
        .mockResolvedValueOnce([[{ updated_at: new Date() }], 1])
        .mockResolvedValue(ghi());

      await service.assign('sos-1', 'team-1', commander);

      expect(push.baoDoiDuocGiao).toHaveBeenCalledWith(
        'sos-1',
        'team-1',
        'fire',
      );
      expect(push.baoNanNhan).toHaveBeenCalledWith('sos-1', 'assigned');
    });

    it.each(['arrived', 'resolved'] as const)(
      'rescuer cập nhật sang %s → báo nạn nhân',
      async (moi) => {
        const truoc = moi === 'arrived' ? 'in_progress' : 'arrived';
        dataSource.query
          .mockResolvedValueOnce([
            { status: truoc, ward_code: '24781', assigned_team_id: 't1' },
          ])
          .mockResolvedValueOnce([{ id: 't1' }])
          .mockResolvedValueOnce([[{ updated_at: new Date() }], 1])
          .mockResolvedValue(ghi());

        await service.updateStatus('sos-1', moi, null, rescuer);

        expect(push.baoNanNhan).toHaveBeenCalledWith('sos-1', moi);
      },
    );

    it('rescuer cập nhật sang in_progress → không báo (SRS chỉ báo phân công/tới nơi/hoàn tất)', async () => {
      dataSource.query
        .mockResolvedValueOnce([
          { status: 'assigned', ward_code: '24781', assigned_team_id: 't1' },
        ])
        .mockResolvedValueOnce([{ id: 't1' }])
        .mockResolvedValueOnce([[{ updated_at: new Date() }], 1])
        .mockResolvedValue(ghi());

      await service.updateStatus('sos-1', 'in_progress', null, rescuer);

      expect(push.baoNanNhan).not.toHaveBeenCalled();
    });
  });
});
