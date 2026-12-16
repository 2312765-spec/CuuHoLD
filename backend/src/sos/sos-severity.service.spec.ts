import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, Repository } from 'typeorm';
import { SosService } from './sos.service';
import { SosRequest } from './sos.entity';
import { SosGateway } from './sos.gateway';
import { NotificationsService } from '../notifications/notifications.service';
import { GisService } from '../gis/gis.service';
import { PushService } from '../push/push.service';
import { RoutingService } from '../routing/routing.service';
import { User } from '../users/user.entity';

// Mức độ khẩn cấp SOS (docs/phan-loai-muc-do-sos.md, CLAUDE.md Mục 15.37).

function buildUser(overrides: Partial<User> = {}): User {
  return {
    id: 'victim-1',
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

interface SeverityRowOverrides {
  victim_id?: string;
  type?: string;
  status?: string;
  severity?: number | null;
  severity_source?: string;
  assigned_team_id?: string | null;
}

function sosRow(o: SeverityRowOverrides = {}) {
  return {
    id: 'sos-1',
    victim_id: 'victim-1',
    type: 'flood',
    status: 'pending',
    ward_code: '24781',
    assigned_team_id: null,
    severity: 3,
    severity_source: 'default',
    ...o,
  };
}

describe('SosService — mức độ khẩn cấp', () => {
  let service: SosService;
  let dataSource: { query: jest.Mock };
  let gateway: {
    emitNewSos: jest.Mock;
    vaoPhongSos: jest.Mock;
    emitSosUpdated: jest.Mock;
    emitSosSeverityUpdated: jest.Mock;
  };

  let push: {
    baoSosMoiChuaCoDoi: jest.Mock;
    baoDoiDuocGiao: jest.Mock;
    baoNanNhan: jest.Mock;
  };

  beforeEach(() => {
    dataSource = { query: jest.fn() };
    push = {
      baoSosMoiChuaCoDoi: jest.fn().mockResolvedValue(undefined),
      baoDoiDuocGiao: jest.fn().mockResolvedValue(undefined),
      baoNanNhan: jest.fn().mockResolvedValue(undefined),
    };
    gateway = {
      emitNewSos: jest.fn(),
      vaoPhongSos: jest.fn(),
      emitSosUpdated: jest.fn(),
      emitSosSeverityUpdated: jest.fn(),
    };
    service = new SosService(
      {} as unknown as Repository<SosRequest>,
      dataSource as unknown as DataSource,
      gateway as unknown as SosGateway,
      {
        sendSosSms: jest.fn().mockResolvedValue(undefined),
      } as unknown as NotificationsService,
      {
        findNearestTeams: jest.fn().mockResolvedValue([]),
      } as unknown as GisService,
      {} as unknown as RoutingService,
      push as unknown as PushService,
    );
  });

  describe('create — cấp mặc định theo loại', () => {
    it('lưu severity mặc định và gửi kèm trong sos:new', async () => {
      dataSource.query
        .mockResolvedValueOnce([]) // không có SOS đang hoạt động
        .mockResolvedValueOnce([
          {
            id: 'sos-1',
            type: 'drowning',
            status: 'pending',
            ward_code: '24781',
            created_at: new Date('2026-01-01T00:00:00Z'),
            cancel_deadline: new Date('2026-01-01T00:03:00Z'),
            location_estimated: false,
            severity: 4,
            severity_source: 'default',
          },
        ]);

      const result = await service.create(
        { lat: 11.94, lng: 108.44, type: 'drowning' },
        buildUser(),
      );

      const [insertSql, insertParams] = dataSource.query.mock.calls[1] as [
        string,
        unknown[],
      ];
      expect(insertSql).toContain('severity');
      expect(insertParams).toContain(4);
      expect(result.severity).toBe(4);
      expect(gateway.emitNewSos).toHaveBeenCalledWith(
        '24781',
        expect.objectContaining({ severity: 4 }),
      );
    });
  });

  describe('submitTriage — nạn nhân trả lời câu hỏi phân loại', () => {
    it('404 khi không có SOS', async () => {
      dataSource.query.mockResolvedValueOnce([]);
      await expect(
        service.submitTriage('sos-x', { items: [] }, buildUser()),
      ).rejects.toThrow(NotFoundException);
    });

    it('403 khi không phải SOS của mình', async () => {
      dataSource.query.mockResolvedValueOnce([sosRow({ victim_id: 'khac' })]);
      await expect(
        service.submitTriage('sos-1', { items: [] }, buildUser()),
      ).rejects.toThrow(ForbiddenException);
    });

    it('400 khi SOS đã kết thúc', async () => {
      dataSource.query.mockResolvedValueOnce([sosRow({ status: 'resolved' })]);
      await expect(
        service.submitTriage('sos-1', { items: [] }, buildUser()),
      ).rejects.toThrow(BadRequestException);
    });

    it('400 khi có mã câu hỏi không thuộc loại sự cố, không ghi gì', async () => {
      dataSource.query.mockResolvedValueOnce([sosRow({ type: 'flood' })]);
      await expect(
        service.submitTriage('sos-1', { items: ['mac_ket'] }, buildUser()),
      ).rejects.toThrow(BadRequestException);
      expect(dataSource.query).toHaveBeenCalledTimes(1);
    });

    it('400 khi gửi fireLocation cho SOS không phải cháy', async () => {
      dataSource.query.mockResolvedValueOnce([sosRow({ type: 'flood' })]);
      await expect(
        service.submitTriage(
          'sos-1',
          { items: [], fireLocation: 'forest' },
          buildUser(),
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('tính cấp, lưu nguồn "triage", ghi dòng thời gian và phát sự kiện', async () => {
      dataSource.query
        .mockResolvedValueOnce([
          sosRow({ type: 'flood', assigned_team_id: 'team-1' }),
        ])
        .mockResolvedValueOnce([[], 1]) // UPDATE
        .mockResolvedValueOnce([]); // INSERT timeline

      const result = await service.submitTriage(
        'sos-1',
        { items: ['duoi_nuoc', 'duoi_nuoc'], peopleCount: 2 },
        buildUser(),
      );

      expect(result).toEqual({
        sosId: 'sos-1',
        severity: 4,
        severitySource: 'triage',
        peopleCount: 2,
      });
      const [updateSql, updateParams] = dataSource.query.mock.calls[1] as [
        string,
        unknown[],
      ];
      expect(updateSql).toContain('UPDATE sos_requests');
      expect(updateParams).toEqual(
        expect.arrayContaining(['sos-1', 4, 'triage', 2]),
      );
      const answers = JSON.parse(
        updateParams.find(
          (p) => typeof p === 'string' && p.startsWith('{'),
        ) as string,
      ) as { items: string[] };
      expect(answers.items).toEqual(['duoi_nuoc']); // bỏ trùng
      const [timelineSql, timelineParams] = dataSource.query.mock.calls[2] as [
        string,
        unknown[],
      ];
      expect(timelineSql).toContain('sos_timeline');
      expect(timelineParams).toContain('triage');
      expect(gateway.emitSosSeverityUpdated).toHaveBeenCalledWith(
        'sos-1',
        '24781',
        expect.objectContaining({
          sosId: 'sos-1',
          severity: 4,
          severitySource: 'triage',
          peopleCount: 2,
          assignedTeamId: 'team-1',
        }),
      );
    });

    it('cháy rừng: dùng nhóm câu hỏi cháy rừng', async () => {
      dataSource.query
        .mockResolvedValueOnce([sosRow({ type: 'fire', severity: 4 })])
        .mockResolvedValueOnce([[], 1])
        .mockResolvedValueOnce([]);

      const result = await service.submitTriage(
        'sos-1',
        { items: ['chay_nho_xa_dan'], fireLocation: 'forest' },
        buildUser(),
      );
      expect(result.severity).toBe(2);
    });

    it('điều phối đã chỉnh tay → giữ cấp của điều phối, chỉ lưu câu trả lời', async () => {
      dataSource.query
        .mockResolvedValueOnce([
          sosRow({ type: 'flood', severity: 2, severity_source: 'commander' }),
        ])
        .mockResolvedValueOnce([[], 1])
        .mockResolvedValueOnce([]);

      const result = await service.submitTriage(
        'sos-1',
        { items: ['duoi_nuoc'] },
        buildUser(),
      );

      expect(result.severity).toBe(2);
      expect(result.severitySource).toBe('commander');
      const updateParams = (
        dataSource.query.mock.calls[1] as [string, unknown[]]
      )[1];
      expect(updateParams).toEqual(
        expect.arrayContaining(['sos-1', 2, 'commander']),
      );
    });
  });

  describe('setSeverity — điều phối chỉnh mức độ', () => {
    const commander = buildUser({ id: 'cmd-1', role: 'commander' });

    it('404 khi không có SOS', async () => {
      dataSource.query.mockResolvedValueOnce([]);
      await expect(
        service.setSeverity('sos-x', 3, undefined, commander),
      ).rejects.toThrow(NotFoundException);
    });

    it('400 khi SOS đã kết thúc', async () => {
      dataSource.query.mockResolvedValueOnce([sosRow({ status: 'cancelled' })]);
      await expect(
        service.setSeverity('sos-1', 3, undefined, commander),
      ).rejects.toThrow(BadRequestException);
    });

    it('lưu nguồn "commander", ghi cấp cũ → mới + lý do, phát sự kiện', async () => {
      dataSource.query
        .mockResolvedValueOnce([
          sosRow({ severity: 3, severity_source: 'triage' }),
        ])
        .mockResolvedValueOnce([[], 1])
        .mockResolvedValueOnce([]);

      const result = await service.setSeverity(
        'sos-1',
        1,
        'Gọi xác minh: chỉ ngập sân',
        commander,
      );

      expect(result).toEqual({
        sosId: 'sos-1',
        severity: 1,
        severitySource: 'commander',
        peopleCount: null,
      });
      const [timelineSql, timelineParams] = dataSource.query.mock.calls[2] as [
        string,
        unknown[],
      ];
      expect(timelineSql).toContain('sos_timeline');
      expect(timelineParams).toContain('cmd-1');
      expect(timelineParams).toContain('severity_changed');
      const note = timelineParams.find(
        (p) => typeof p === 'string' && p.includes('→'),
      ) as string;
      expect(note).toContain('cấp 3');
      expect(note).toContain('cấp 1');
      expect(note).toContain('Gọi xác minh: chỉ ngập sân');
      expect(gateway.emitSosSeverityUpdated).toHaveBeenCalledWith(
        'sos-1',
        '24781',
        expect.objectContaining({ severity: 1, severitySource: 'commander' }),
      );
    });

    it('SOS cũ chưa có cấp (NULL) → lấy cấp mặc định theo loại làm cấp cũ', async () => {
      dataSource.query
        .mockResolvedValueOnce([sosRow({ type: 'drowning', severity: null })])
        .mockResolvedValueOnce([[], 1])
        .mockResolvedValueOnce([]);

      await service.setSeverity('sos-1', 3, undefined, commander);

      const timelineParams = (
        dataSource.query.mock.calls[2] as [string, unknown[]]
      )[1];
      const note = timelineParams.find(
        (p) => typeof p === 'string' && p.includes('→'),
      ) as string;
      expect(note).toContain('cấp 4 → cấp 3');
    });
  });

  // Mục 15.41: ca vừa lên cấp 4 mà CHƯA có đội → báo đẩy chỉ huy ngay (không chờ họ nhìn Dashboard).
  describe('lên cấp 4 khi chưa có đội → báo đẩy chỉ huy', () => {
    it('nạn nhân trả lời → cấp 3 lên 4, SOS pending → gửi', async () => {
      dataSource.query
        .mockResolvedValueOnce([sosRow({ type: 'flood', severity: 3 })])
        .mockResolvedValue(undefined);
      await service.submitTriage(
        'sos-1',
        { items: ['duoi_nuoc'] },
        buildUser(),
      );
      expect(push.baoSosMoiChuaCoDoi).toHaveBeenCalledWith('sos-1', 'flood', 4);
    });

    it('đã có đội → không gửi', async () => {
      dataSource.query
        .mockResolvedValueOnce([
          sosRow({ type: 'flood', severity: 3, assigned_team_id: 'team-1' }),
        ])
        .mockResolvedValue(undefined);
      await service.submitTriage(
        'sos-1',
        { items: ['duoi_nuoc'] },
        buildUser(),
      );
      expect(push.baoSosMoiChuaCoDoi).not.toHaveBeenCalled();
    });

    it('điều phối chỉnh lên cấp 4 → gửi (chỉ huy khác cùng biết)', async () => {
      dataSource.query
        .mockResolvedValueOnce([sosRow({ severity: 2 })])
        .mockResolvedValue(undefined);
      await service.setSeverity('sos-1', 4, undefined, buildUser());
      expect(push.baoSosMoiChuaCoDoi).toHaveBeenCalledWith('sos-1', 'flood', 4);
    });

    it('vốn đã cấp 4 → không gửi lại', async () => {
      dataSource.query
        .mockResolvedValueOnce([sosRow({ severity: 4 })])
        .mockResolvedValue(undefined);
      await service.setSeverity('sos-1', 4, undefined, buildUser());
      expect(push.baoSosMoiChuaCoDoi).not.toHaveBeenCalled();
    });
  });
});
