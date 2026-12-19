// Chống đua khi giao/đổi/cập nhật/huỷ SOS. Trước đây mọi bước "đọc trạng thái → ghi" tách rời,
// câu ghi không kèm điều kiện, không có transaction:
// - 2 SOS gần nhau tạo cùng lúc → cùng chọn 1 đội 'available' → đội bị giao 2 SOS;
// - đội cũ báo tiến độ đúng lúc commander đổi đội → tiến độ ghi vào SOS của đội mới;
// - huỷ/hoàn tất nhả đội về 'available' dù đội còn SOS khác.
// Mock định tuyến theo câu SQL (không theo thứ tự gọi) để mô phỏng "trạng thái vừa đổi ở nơi khác".
import { ConflictException } from '@nestjs/common';
import type { DataSource, Repository } from 'typeorm';
import { SosService } from './sos.service';
import type { SosRequest } from './sos.entity';
import type { SosGateway } from './sos.gateway';
import type { NotificationsService } from '../notifications/notifications.service';
import type { GisService } from '../gis/gis.service';
import type { PushService } from '../push/push.service';
import type { RoutingService } from '../routing/routing.service';
import type { User } from '../users/user.entity';

type BoDinhTuyen = (sql: string, params: unknown[]) => unknown;

function nguoi(id: string, role: User['role']): User {
  return {
    id,
    phone: '0901234567',
    name: 'A',
    passwordHash: 'x',
    role,
    wardCode: '24781',
    isActive: true,
    lateCancelCount: 0,
    isFlagged: false,
    phoneVerified: false,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
}

const GIO = new Date('2026-12-19T00:00:00Z');

function dungService(dinhTuyen: BoDinhTuyen) {
  const query = jest.fn((sql: string, params: unknown[] = []) =>
    Promise.resolve(dinhTuyen(sql, params)),
  );
  const transaction = jest.fn(
    (cb: (m: { query: typeof query }) => Promise<unknown>) => cb({ query }),
  );
  const gateway = {
    emitNewSos: jest.fn(),
    emitSosUpdated: jest.fn(),
    vaoPhongSos: jest.fn(),
  };
  const service = new SosService(
    {} as unknown as Repository<SosRequest>,
    { query, transaction } as unknown as DataSource,
    gateway as unknown as SosGateway,
    {
      sendSosSms: jest.fn().mockResolvedValue(undefined),
    } as unknown as NotificationsService,
    {
      findNearestTeams: jest
        .fn()
        .mockResolvedValue([
          { id: 'doi-1', name: 'Đội 1', distance_meters: 500 },
        ]),
    } as unknown as GisService,
    {
      pickBestTeamByRoad: jest.fn((ds: unknown[]) =>
        Promise.resolve({
          mode: 'straight_line',
          team: ds[0],
          travel: null,
          closerSkipped: 0,
        }),
      ),
    } as unknown as RoutingService,
    {
      baoSosMoiChuaCoDoi: jest.fn().mockResolvedValue(undefined),
      baoDoiDuocGiao: jest.fn().mockResolvedValue(undefined),
      baoNanNhan: jest.fn().mockResolvedValue(undefined),
    } as unknown as PushService,
  );
  const sqlDaChay = (): string[] =>
    query.mock.calls.map((c) => String(c[0]).replace(/\s+/g, ' '));
  return { service, query, transaction, gateway, sqlDaChay };
}

const laNhanDoi = (sql: string) =>
  /UPDATE rescue_teams SET status\s*=\s*'busy'/.test(sql);
const laNhaDoi = (sql: string) =>
  /UPDATE rescue_teams SET status\s*=\s*'available'/.test(sql);

describe('SosService — chống đua trạng thái đội/SOS', () => {
  describe('tự phân công lúc tạo SOS', () => {
    it('đội vừa bị SOS khác nhận mất → SOS giữ pending, không phát sos:updated', async () => {
      const { service, gateway } = dungService((sql) => {
        if (sql.includes('INSERT INTO sos_requests'))
          return [
            {
              id: 'sos-1',
              type: 'flood',
              status: 'pending',
              ward_code: '24781',
              created_at: GIO,
              cancel_deadline: GIO,
              location_estimated: false,
              severity: 3,
            },
          ];
        if (laNhanDoi(sql)) return [[], 0]; // đội không còn 'available'
        if (/UPDATE sos_requests/.test(sql)) return [[{ id: 'sos-1' }], 1];
        return [];
      });
      const kq = await service.create(
        { lat: 11.9, lng: 108.4, type: 'flood' },
        nguoi('v1', 'victim'),
      );
      expect(kq.status).toBe('pending');
      expect(gateway.emitSosUpdated).not.toHaveBeenCalled();
    });

    it('nhận đội có điều kiện status = available', async () => {
      const { service, sqlDaChay } = dungService((sql) => {
        if (sql.includes('INSERT INTO sos_requests'))
          return [
            {
              id: 'sos-1',
              type: 'flood',
              status: 'pending',
              ward_code: '24781',
              created_at: GIO,
              cancel_deadline: GIO,
              location_estimated: false,
              severity: 3,
            },
          ];
        if (laNhanDoi(sql)) return [[{ id: 'doi-1' }], 1];
        if (/UPDATE sos_requests/.test(sql)) return [[{ id: 'sos-1' }], 1];
        return [];
      });
      const kq = await service.create(
        { lat: 11.9, lng: 108.4, type: 'flood' },
        nguoi('v1', 'victim'),
      );
      expect(kq.status).toBe('assigned');
      expect(sqlDaChay().find(laNhanDoi)).toMatch(/status\s*=\s*'available'/);
    });
  });

  describe('commander phân công tay', () => {
    const doc = (sql: string): unknown => {
      if (sql.includes('SELECT status, ward_code, assigned_team_id, type'))
        return [{ status: 'pending', ward_code: '24781', type: 'flood' }];
      if (sql.includes('SELECT status FROM rescue_teams'))
        return [{ status: 'available' }];
      return undefined;
    };

    it('đội vừa nhận nhiệm vụ khác giữa lúc kiểm và lúc ghi → 409, không phát socket', async () => {
      const { service, gateway } = dungService((sql) => {
        const d = doc(sql);
        if (d) return d;
        if (laNhanDoi(sql)) return [[], 0];
        if (/UPDATE sos_requests/.test(sql)) return [[{ updated_at: GIO }], 1];
        return [];
      });
      await expect(
        service.assign('sos-1', 'doi-1', nguoi('c1', 'commander')),
      ).rejects.toThrow(ConflictException);
      expect(gateway.emitSosUpdated).not.toHaveBeenCalled();
    });

    it('SOS vừa được tự phân công/huỷ giữa lúc kiểm và lúc ghi → 409', async () => {
      const { service } = dungService((sql) => {
        const d = doc(sql);
        if (d) return d;
        if (laNhanDoi(sql)) return [[{ id: 'doi-1' }], 1];
        if (/UPDATE sos_requests/.test(sql)) return [[], 0];
        return [];
      });
      await expect(
        service.assign('sos-1', 'doi-1', nguoi('c1', 'commander')),
      ).rejects.toThrow(ConflictException);
    });

    it('chạy trong 1 transaction', async () => {
      const { service, transaction } = dungService((sql) => {
        const d = doc(sql);
        if (d) return d;
        if (laNhanDoi(sql)) return [[{ id: 'doi-1' }], 1];
        if (/UPDATE sos_requests/.test(sql)) return [[{ updated_at: GIO }], 1];
        return [];
      });
      await service.assign('sos-1', 'doi-1', nguoi('c1', 'commander'));
      expect(transaction).toHaveBeenCalled();
    });
  });

  describe('commander đổi đội', () => {
    it('đội mới vừa bận giữa lúc kiểm và lúc ghi → 409', async () => {
      const { service, gateway } = dungService((sql) => {
        if (sql.includes('old_team_name'))
          return [
            {
              status: 'assigned',
              ward_code: '24781',
              assigned_team_id: 'doi-cu',
              type: 'flood',
              old_team_name: 'Cũ',
            },
          ];
        if (sql.includes('SELECT status, name FROM rescue_teams'))
          return [{ status: 'available', name: 'Mới' }];
        if (laNhanDoi(sql)) return [[], 0];
        if (/UPDATE sos_requests/.test(sql)) return [[{ updated_at: GIO }], 1];
        return [];
      });
      await expect(
        service.reassign('sos-1', 'doi-moi', null, nguoi('c1', 'commander')),
      ).rejects.toThrow(ConflictException);
      expect(gateway.emitSosUpdated).not.toHaveBeenCalled();
    });
  });

  describe('đội cập nhật tiến độ', () => {
    const dinhTuyen =
      (soDong: number) =>
      (sql: string): unknown => {
        if (sql.includes('SELECT status, ward_code, assigned_team_id'))
          return [
            {
              status: 'arrived',
              ward_code: '24781',
              assigned_team_id: 'doi-1',
            },
          ];
        if (sql.includes('leader_id')) return [{ id: 'doi-1' }];
        if (/UPDATE sos_requests/.test(sql))
          return [soDong ? [{ updated_at: GIO }] : [], soDong];
        return [[], 0];
      };

    it('SOS vừa bị đổi đội/đổi trạng thái → 409, không nhả đội, không phát socket', async () => {
      const { service, gateway, sqlDaChay } = dungService(dinhTuyen(0));
      await expect(
        service.updateStatus('sos-1', 'resolved', null, nguoi('r1', 'rescuer')),
      ).rejects.toThrow(ConflictException);
      expect(sqlDaChay().some(laNhaDoi)).toBe(false);
      expect(gateway.emitSosUpdated).not.toHaveBeenCalled();
    });

    it('câu ghi chỉ khớp khi SOS vẫn ở trạng thái cũ và vẫn của đội này', async () => {
      const { service, query } = dungService(dinhTuyen(1));
      await service.updateStatus(
        'sos-1',
        'resolved',
        null,
        nguoi('r1', 'rescuer'),
      );
      const ghi = query.mock.calls.find((c) =>
        /UPDATE sos_requests/.test(String(c[0])),
      ) as [string, unknown[]];
      expect(ghi[0]).toMatch(/status\s*=\s*\$3/);
      expect(ghi[0]).toMatch(/assigned_team_id\s*=\s*\$4/);
      expect(ghi[1]).toEqual(['sos-1', 'resolved', 'arrived', 'doi-1']);
    });

    it('hoàn tất chỉ nhả đội khi đội không còn SOS nào đang làm', async () => {
      const { service, sqlDaChay } = dungService(dinhTuyen(1));
      await service.updateStatus(
        'sos-1',
        'resolved',
        null,
        nguoi('r1', 'rescuer'),
      );
      expect(sqlDaChay().find(laNhaDoi)).toMatch(/NOT EXISTS/);
    });
  });

  describe('nạn nhân huỷ', () => {
    const dinhTuyen =
      (soDong: number) =>
      (sql: string): unknown => {
        if (sql.includes('SELECT * FROM sos_requests'))
          return [
            {
              id: 'sos-1',
              victim_id: 'v1',
              status: 'assigned',
              assigned_team_id: 'doi-1',
              ward_code: '24781',
              cancel_deadline: new Date(Date.now() + 60_000),
            },
          ];
        if (/UPDATE sos_requests/.test(sql))
          return [soDong ? [{ assigned_team_id: 'doi-1' }] : [], soDong];
        return [[], 0];
      };

    it('SOS vừa đổi trạng thái (VD vừa hoàn tất) → 409, không nhả đội', async () => {
      const { service, sqlDaChay } = dungService(dinhTuyen(0));
      await expect(
        service.cancel('sos-1', nguoi('v1', 'victim')),
      ).rejects.toThrow(ConflictException);
      expect(sqlDaChay().some(laNhaDoi)).toBe(false);
    });

    it('chỉ nhả đội khi đội không còn SOS nào đang làm', async () => {
      const { service, sqlDaChay } = dungService(dinhTuyen(1));
      await service.cancel('sos-1', nguoi('v1', 'victim'));
      expect(sqlDaChay().find(laNhaDoi)).toMatch(/NOT EXISTS/);
    });
  });
});
