import type { Server } from 'socket.io';
import type { JwtService } from '@nestjs/jwt';
import type { ConfigService } from '@nestjs/config';
import { SosGateway } from './sos.gateway';
import type { UsersService } from '../users/users.service';
import type { RescueTeamsService } from '../rescue-teams/rescue-teams.service';
import type { DataSource } from 'typeorm';
import type { Socket } from 'socket.io';

describe('SosGateway — sự kiện báo cáo cộng đồng', () => {
  let emit: jest.Mock;
  let to: jest.Mock;
  let gateway: SosGateway;

  beforeEach(() => {
    emit = jest.fn();
    to = jest.fn().mockReturnValue({ emit });
    gateway = new SosGateway(
      {} as unknown as JwtService,
      {} as unknown as ConfigService,
      {} as unknown as RescueTeamsService,
      {} as unknown as DataSource,
    );
    gateway.server = { to } as unknown as Server;
  });

  const newPayload = {
    reportId: 'r1',
    mergedIntoReportId: null,
    type: 'landslide' as const,
    reporterName: 'Nguyễn Văn An',
    wardCode: '24781',
    reporterCount: 1,
    createdAt: '2026-10-05T00:00:00.000Z',
  };

  it('báo cáo mới chỉ bắn vào phòng toàn tỉnh (commander) — payload có tên người báo nên KHÔNG được lọt vào phòng xã', () => {
    gateway.emitHazardReportNew(newPayload);

    expect(to).toHaveBeenCalledTimes(1);
    expect(to).toHaveBeenCalledWith('province:lamdong');
    expect(emit).toHaveBeenCalledWith('hazard-report:new', newPayload);
    expect(to).not.toHaveBeenCalledWith(expect.stringMatching(/^ward:/));
  });

  it('kết quả duyệt cũng chỉ bắn vào phòng commander', () => {
    const payload = {
      reportId: 'r1',
      status: 'approved' as const,
      hazardId: 'h1',
      reviewerName: 'Chỉ huy',
      mergedCount: 2,
      updatedAt: '2026-10-05T00:00:00.000Z',
    };

    gateway.emitHazardReportReviewed(payload);

    expect(to).toHaveBeenCalledTimes(1);
    expect(to).toHaveBeenCalledWith('province:lamdong');
    expect(emit).toHaveBeenCalledWith('hazard-report:reviewed', payload);
  });
});

// Lỗi thật: commander toàn tỉnh (không có wardCode) CHỈ ở phòng province:lamdong, nhưng
// emitSosUpdated không bắn vào phòng đó → Dashboard không tự cập nhật khi nạn nhân huỷ, khi
// rescuer đổi tiến độ, khi tự động phân công — phải F5. Đồng thời mỗi người phải nhận ĐÚNG 1
// lần dù thuộc nhiều phòng (commander có xã nằm ở cả ward:* lẫn province:lamdong): gộp mọi phòng
// vào MỘT lần emit — Socket.IO tự loại trùng người nhận giữa các phòng trong cùng 1 lần emit.
describe('SosGateway — sự kiện SOS', () => {
  let emit: jest.Mock;
  let to: jest.Mock;
  let gateway: SosGateway;

  beforeEach(() => {
    emit = jest.fn();
    to = jest.fn().mockReturnValue({ emit });
    gateway = new SosGateway(
      {} as unknown as JwtService,
      {} as unknown as ConfigService,
      {} as unknown as RescueTeamsService,
      {} as unknown as DataSource,
    );
    gateway.server = { to } as unknown as Server;
  });

  const phongDaGui = (): string[] =>
    to.mock.calls.flatMap((c: unknown[]) =>
      Array.isArray(c[0]) ? (c[0] as string[]) : [c[0] as string],
    );

  const capNhat = {
    sosId: 's1',
    status: 'cancelled' as const,
    wardCode: '24781',
    assignedTeamId: 't1',
    penaltyApplied: false,
    updatedAt: '2026-10-15T00:00:00.000Z',
  };

  it('sos:updated tới cả phòng commander toàn tỉnh, phòng SOS, phòng xã, phòng đội — trong ĐÚNG 1 lần emit', () => {
    gateway.emitSosUpdated('s1', '24781', capNhat);

    expect(emit).toHaveBeenCalledTimes(1);
    expect(emit).toHaveBeenCalledWith('sos:updated', capNhat);
    expect(phongDaGui().sort()).toEqual(
      ['province:lamdong', 'sos:s1', 'team:t1', 'ward:24781'].sort(),
    );
  });

  it('chưa có đội / chưa suy ra được xã → không bắn vào phòng team:undefined hay ward: rỗng', () => {
    gateway.emitSosUpdated('s1', '', {
      ...capNhat,
      wardCode: '',
      assignedTeamId: undefined,
    });

    expect(emit).toHaveBeenCalledTimes(1);
    expect(phongDaGui().sort()).toEqual(['province:lamdong', 'sos:s1']);
  });

  it('đổi đội → báo cả phòng đội CŨ (để nhiệm vụ biến khỏi máy họ), vẫn 1 lần emit', () => {
    gateway.emitSosUpdated('s1', '24781', { ...capNhat, previousTeamId: 't0' });

    expect(emit).toHaveBeenCalledTimes(1);
    expect(phongDaGui().sort()).toEqual(
      ['province:lamdong', 'sos:s1', 'team:t0', 'team:t1', 'ward:24781'].sort(),
    );
  });

  it('sos:new tới phòng xã + toàn tỉnh trong 1 lần emit (commander có xã không nhận 2 lần)', () => {
    const moi = {
      sosId: 's1',
      victimId: 'v1',
      victimName: 'A',
      victimPhone: '0900000000',
      victimPhoneVerified: false,
      type: 'flood' as const,
      status: 'pending' as const,
      lat: 11.9,
      lng: 108.4,
      locationEstimated: false,
      severity: 3 as const,
      wardCode: '24781',
      createdAt: '2026-10-15T00:00:00.000Z',
      cancelDeadline: '2026-10-15T00:03:00.000Z',
    };
    gateway.emitNewSos('24781', moi);

    expect(emit).toHaveBeenCalledTimes(1);
    expect(emit).toHaveBeenCalledWith('sos:new', moi);
    expect(phongDaGui().sort()).toEqual(['province:lamdong', 'ward:24781']);
  });
});

// Nạn nhân nhận cập nhật SOS của mình TỨC THÌ (Mục 15.41): trước đây phòng sos:{id} có trong danh
// sách emit nhưng KHÔNG AI join — nạn nhân chỉ biết qua poll 20 giây.
describe('SosGateway — nạn nhân vào phòng SOS của mình', () => {
  function taoGateway(dsSos: { id: string }[]) {
    const query = jest.fn((sql: string) =>
      Promise.resolve(
        sql.includes('FROM users')
          ? [{ role: 'victim', ward_code: null, is_active: true }]
          : dsSos,
      ),
    );
    const gw = new SosGateway(
      {
        verifyAsync: jest.fn().mockResolvedValue({
          sub: 'v1',
          role: 'victim',
          phone: '0900000001',
          wardCode: null,
        }),
      } as unknown as JwtService,
      { get: jest.fn().mockReturnValue('bi-mat') } as unknown as ConfigService,
      {} as unknown as RescueTeamsService,
      { query } as unknown as DataSource,
    );
    const client = {
      handshake: { auth: { token: 'Bearer x' } },
      data: {},
      join: jest.fn().mockResolvedValue(undefined),
      disconnect: jest.fn(),
    };
    return { gw, query, client };
  }

  it('kết nối → vào phòng user:{id} và phòng của mọi SOS chưa kết thúc của chính mình', async () => {
    const { gw, query, client } = taoGateway([{ id: 's1' }]);
    await gw.handleConnection(client as unknown as Socket);

    const phong = client.join.mock.calls.map((c: unknown[]) => c[0]);
    expect(phong).toEqual(expect.arrayContaining(['user:v1', 'sos:s1']));
    const [sql, params] = query.mock.calls.find(([q]) =>
      String(q).includes('sos_requests'),
    ) as unknown as [string, unknown[]];
    expect(sql).toMatch(/victim_id\s*=\s*\$1/);
    expect(sql).toMatch(/NOT IN/);
    expect(params).toEqual(['v1']);
    expect(client.disconnect).not.toHaveBeenCalled();
  });

  it('tra DB lỗi → vẫn giữ kết nối (vẫn còn poll dự phòng), chỉ thiếu phòng SOS', async () => {
    const { gw, query, client } = taoGateway([]);
    query.mockImplementation((sql: string) =>
      sql.includes('FROM users')
        ? Promise.resolve([
            { role: 'victim', ward_code: null, is_active: true },
          ])
        : Promise.reject(new Error('db')),
    );
    await gw.handleConnection(client as unknown as Socket);
    expect(client.disconnect).not.toHaveBeenCalled();
    expect(client.join.mock.calls.map((c: unknown[]) => c[0])).toContain(
      'user:v1',
    );
  });

  it('vaoPhongSos: mọi thiết bị đang mở của nạn nhân vào phòng sos:{id} (SOS vừa tạo)', () => {
    const socketsJoin = jest.fn();
    const inFn = jest.fn().mockReturnValue({ socketsJoin });
    const { gw } = taoGateway([]);
    gw.server = { in: inFn } as unknown as Server;
    gw.vaoPhongSos('v1', 's9');
    expect(inFn).toHaveBeenCalledWith('user:v1');
    expect(socketsJoin).toHaveBeenCalledWith('sos:s9');
  });
});

// wardCode của nạn nhân là TỰ KHAI lúc đăng ký — nếu nạn nhân vào phòng ward:{xã} thì nhận sos:new
// (tên, SĐT, toạ độ) của mọi nạn nhân khác trong xã. Nạn nhân chỉ vào phòng công khai của xã
// (ward-public:{xã}) — chỉ nhận cảnh báo đường và vị trí đội, không có dữ liệu cá nhân.
describe('SosGateway — nạn nhân không vào phòng xã có dữ liệu cá nhân', () => {
  function ketNoi(role: string) {
    const gw = new SosGateway(
      {
        verifyAsync: jest.fn().mockResolvedValue({
          sub: 'u1',
          role,
          phone: '0900000001',
          wardCode: '24781',
        }),
      } as unknown as JwtService,
      { get: jest.fn().mockReturnValue('bi-mat') } as unknown as ConfigService,
      {
        findTeamIdsByLeader: jest.fn().mockResolvedValue([]),
      } as unknown as RescueTeamsService,
      {
        query: jest.fn((sql: string) =>
          Promise.resolve(
            sql.includes('FROM users')
              ? [{ role, ward_code: '24781', is_active: true }]
              : [],
          ),
        ),
      } as unknown as DataSource,
    );
    const client = {
      handshake: { auth: { token: 'Bearer x' } },
      data: {},
      join: jest.fn().mockResolvedValue(undefined),
      disconnect: jest.fn(),
    };
    return { gw, client };
  }
  const phongDaVao = (client: { join: jest.Mock }): string[] =>
    client.join.mock.calls.map((c: unknown[]) => c[0] as string);

  it('nạn nhân vào ward-public:{xã}, KHÔNG vào ward:{xã}', async () => {
    const { gw, client } = ketNoi('victim');
    await gw.handleConnection(client as unknown as Socket);
    expect(phongDaVao(client)).toContain('ward-public:24781');
    expect(phongDaVao(client)).not.toContain('ward:24781');
  });

  it('rescuer vẫn vào ward:{xã} (tài khoản do commander tạo)', async () => {
    const { gw, client } = ketNoi('rescuer');
    await gw.handleConnection(client as unknown as Socket);
    expect(phongDaVao(client)).toContain('ward:24781');
  });

  it('cảnh báo đường + vị trí đội tới cả phòng công khai của xã; sos:new thì không', () => {
    const emit = jest.fn();
    const to = jest.fn().mockReturnValue({ emit });
    const { gw } = ketNoi('victim');
    gw.server = { to } as unknown as Server;
    const phong = (): string[] =>
      to.mock.calls.flatMap((c: unknown[]) =>
        Array.isArray(c[0]) ? (c[0] as string[]) : [c[0] as string],
      );

    gw.emitSystemNotification('24781', {
      message: 'x',
      level: 'warning',
      createdAt: '2026-12-19T00:00:00.000Z',
    });
    expect(phong()).toContain('ward-public:24781');

    to.mockClear();
    gw.emitTeamLocationUpdated('24781', {
      teamId: 't1',
      lat: 11.9,
      lng: 108.4,
      wardCode: '24781',
      updatedAt: '2026-12-19T00:00:00.000Z',
    });
    expect(phong()).toContain('ward-public:24781');

    to.mockClear();
    gw.emitNewSos('24781', {} as never);
    expect(phong()).not.toContain('ward-public:24781');
  });
});

// JWT sống 24 giờ: chỉ tin token thì tài khoản vừa bị khoá/hạ quyền vẫn nhận sos:new (tên, SĐT, toạ độ)
// tới khi token hết hạn. REST đã đọc lại DB mỗi request (JwtStrategy) — socket phải làm như vậy.
describe('SosGateway — kết nối kiểm tài khoản trong DB', () => {
  function ketNoi(
    tokenRole: string,
    dong: { role: string; ward_code: string | null; is_active: boolean } | null,
  ) {
    const gw = new SosGateway(
      {
        verifyAsync: jest.fn().mockResolvedValue({
          sub: 'u1',
          role: tokenRole,
          phone: '0900000003',
          wardCode: null,
        }),
      } as unknown as JwtService,
      { get: jest.fn().mockReturnValue('bi-mat') } as unknown as ConfigService,
      {
        findTeamIdsByLeader: jest.fn().mockResolvedValue([]),
      } as unknown as RescueTeamsService,
      {
        query: jest.fn((sql: string) =>
          Promise.resolve(
            sql.includes('FROM users') ? (dong ? [dong] : []) : [],
          ),
        ),
      } as unknown as DataSource,
    );
    const client = {
      handshake: { auth: { token: 'Bearer x' } },
      data: {},
      join: jest.fn().mockResolvedValue(undefined),
      disconnect: jest.fn(),
    };
    return { gw, client };
  }

  it('tài khoản đã bị khoá → ngắt kết nối, không vào phòng nào', async () => {
    const { gw, client } = ketNoi('commander', {
      role: 'commander',
      ward_code: null,
      is_active: false,
    });
    await gw.handleConnection(client as unknown as Socket);
    expect(client.disconnect).toHaveBeenCalled();
    expect(client.join).not.toHaveBeenCalled();
  });

  it('tài khoản không còn tồn tại → ngắt kết nối', async () => {
    const { gw, client } = ketNoi('commander', null);
    await gw.handleConnection(client as unknown as Socket);
    expect(client.disconnect).toHaveBeenCalled();
  });

  it('token ghi commander nhưng DB đã hạ xuống victim → không vào phòng toàn tỉnh', async () => {
    const { gw, client } = ketNoi('commander', {
      role: 'victim',
      ward_code: null,
      is_active: true,
    });
    await gw.handleConnection(client as unknown as Socket);
    const phong = client.join.mock.calls.map((c: unknown[]) => c[0]);
    expect(phong).not.toContain('province:lamdong');
    expect(phong).toContain('user:u1');
  });
});

describe('SosGateway — ngắt socket khi tài khoản bị khoá/đổi vai trò', () => {
  it('ngatKetNoiNguoiDung → ngắt mọi socket trong phòng user:{id}', () => {
    const disconnectSockets = jest.fn();
    const inFn = jest.fn(() => ({ disconnectSockets }));
    const gw = new SosGateway(
      {} as unknown as JwtService,
      {} as unknown as ConfigService,
      {} as unknown as RescueTeamsService,
      {} as unknown as DataSource,
    );
    gw.server = { in: inFn } as unknown as Server;
    gw.ngatKetNoiNguoiDung('u9');
    expect(inFn).toHaveBeenCalledWith('user:u9');
    expect(disconnectSockets).toHaveBeenCalledWith(true);
  });

  it('đăng ký nghe UsersService lúc khởi tạo', () => {
    const khiQuyenTaiKhoanDoi = jest.fn();
    const gw = new SosGateway(
      {} as unknown as JwtService,
      {} as unknown as ConfigService,
      {} as unknown as RescueTeamsService,
      {} as unknown as DataSource,
      { khiQuyenTaiKhoanDoi } as unknown as UsersService,
    );
    gw.onModuleInit();
    expect(khiQuyenTaiKhoanDoi).toHaveBeenCalledTimes(1);
  });

  it.each(['rescuer', 'commander'])(
    '%s cũng vào phòng user:{id} (để ngắt được)',
    async (role) => {
      const gw = new SosGateway(
        {
          verifyAsync: jest.fn().mockResolvedValue({
            sub: 'u1',
            role,
            phone: '0900000003',
            wardCode: null,
          }),
        } as unknown as JwtService,
        {
          get: jest.fn().mockReturnValue('bi-mat'),
        } as unknown as ConfigService,
        {
          findTeamIdsByLeader: jest.fn().mockResolvedValue([]),
        } as unknown as RescueTeamsService,
        {
          query: jest.fn((sql: string) =>
            Promise.resolve(
              sql.includes('FROM users')
                ? [{ role, ward_code: null, is_active: true }]
                : [],
            ),
          ),
        } as unknown as DataSource,
      );
      const client = {
        handshake: { auth: { token: 'Bearer x' } },
        data: {},
        join: jest.fn().mockResolvedValue(undefined),
        disconnect: jest.fn(),
      };
      await gw.handleConnection(client as unknown as Socket);
      expect(client.join.mock.calls.map((c: unknown[]) => c[0])).toContain(
        'user:u1',
      );
    },
  );
});

// Sự kiện client gửi lên không qua ValidationPipe như REST: payload rác (teamId không phải UUID,
// toạ độ NaN/chuỗi/ngoài khoảng) trước đây đi thẳng vào SQL.
describe('SosGateway — kiểm payload team:update-location', () => {
  const TEAM = '0b7c5a3e-2f4d-4e8a-9c1b-3d5e7f9a1b2c';
  function tao() {
    const updateLocation = jest.fn().mockResolvedValue({});
    const gw = new SosGateway(
      {} as unknown as JwtService,
      {} as unknown as ConfigService,
      { updateLocation } as unknown as RescueTeamsService,
      {} as unknown as DataSource,
    );
    const client = { data: { user: { sub: 'r1', role: 'rescuer' } } };
    return { gw, client: client as unknown as Socket, updateLocation };
  }

  it('payload hợp lệ → cập nhật vị trí', async () => {
    const { gw, client, updateLocation } = tao();
    await gw.handleTeamLocation(client, {
      teamId: TEAM,
      lat: 11.94,
      lng: 108.44,
    });
    expect(updateLocation).toHaveBeenCalledWith(TEAM, 11.94, 108.44, 'r1');
  });

  it.each([
    { teamId: 'abc', lat: 11.94, lng: 108.44 },
    { teamId: TEAM, lat: Number.NaN, lng: 108.44 },
    { teamId: TEAM, lat: '11.94', lng: 108.44 },
    { teamId: TEAM, lat: 95, lng: 108.44 },
    { teamId: TEAM, lat: 11.94, lng: 200 },
    null,
  ])('payload sai %p → bỏ qua, không đụng DB', async (data) => {
    const { gw, client, updateLocation } = tao();
    await gw.handleTeamLocation(
      client,
      data as unknown as Parameters<SosGateway['handleTeamLocation']>[1],
    );
    expect(updateLocation).not.toHaveBeenCalled();
  });
});
