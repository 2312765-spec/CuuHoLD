import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { RescueTeamsService } from './rescue-teams.service';
import { SosGateway } from '../sos/sos.gateway';
import type { TeamLocationPayload } from '../common/socket-events.types';

// TDD cho CLAUDE.md kế hoạch "#2 — team:location-updated thiếu distanceToVictim/
// estimatedArrival" (SRS Phụ lục A + F-RT-01 3.4.1). File spec đầu tiên cho service này
// (chưa có trước đó) — dùng hand-rolled fake cho DataSource/SosGateway, cùng pattern với
// sos.service.spec.ts (không Test.createTestingModule vì chỉ cần constructor injection).
//
// updateLocation() SAU KHI SỬA sẽ gọi dataSource.query() theo đúng thứ tự:
//   1. assertOwnership()      → SELECT leader_id, ward_code ... (mảng thẳng, không tuple)
//   2. UPDATE ... RETURNING   → tuple [rows[], affectedCount] (xem Mục 15.11)
//   3. tìm SOS active của đội → SELECT distance_meters, eta_minutes ... (mảng thẳng, 0 hoặc 1 dòng)
// Bước 3 CHƯA TỒN TẠI trong code hiện tại — các test dưới đây phải ĐỎ cho tới khi implement.

function buildDataSource(): { query: jest.Mock } {
  return { query: jest.fn() };
}

function buildGateway(): { emitTeamLocationUpdated: jest.Mock } {
  return { emitTeamLocationUpdated: jest.fn() };
}

describe('RescueTeamsService.updateLocation — distanceToVictim/estimatedArrival', () => {
  let dataSource: { query: jest.Mock };
  let gateway: { emitTeamLocationUpdated: jest.Mock };
  let service: RescueTeamsService;

  beforeEach(() => {
    dataSource = buildDataSource();
    gateway = buildGateway();
    service = new RescueTeamsService(
      dataSource as unknown as DataSource,
      gateway as unknown as SosGateway,
    );
  });

  it('đội đang có SOS active → payload socket kèm distanceToVictim (mét) và estimatedArrival (phút)', async () => {
    dataSource.query
      // 1. assertOwnership
      .mockResolvedValueOnce([{ leader_id: 'leader-1', ward_code: '24781' }])
      // 2. UPDATE rescue_teams ... RETURNING updated_at → tuple
      .mockResolvedValueOnce([
        [{ updated_at: new Date('2026-09-17T10:00:00Z') }],
        1,
      ])
      // 3. tìm SOS active của đội, tính khoảng cách tới vị trí MỚI vừa cập nhật
      .mockResolvedValueOnce([{ distance_meters: 1626, vehicle: 'car' }]);

    const result = await service.updateLocation(
      'team-1',
      11.9465,
      108.4419,
      'leader-1',
    );

    expect(result).toMatchObject({
      teamId: 'team-1',
      wardCode: '24781',
      lat: 11.9465,
      lng: 108.4419,
    });

    expect(dataSource.query).toHaveBeenCalledTimes(3);

    // Truy vấn thứ 3 phải dùng ĐÚNG toạ độ mới vừa cập nhật (lng trước, lat sau — quy ước
    // PostGIS của cả dự án) và đúng teamId, không phải toạ độ cũ trong DB trước khi UPDATE.
    const [thirdSql, thirdParams] = dataSource.query.mock.calls[2] as [
      string,
      unknown[],
    ];
    expect(thirdSql).toMatch(/sos_requests/);
    expect(thirdParams).toEqual([108.4419, 11.9465, 'team-1']);

    const [, payload] = gateway.emitTeamLocationUpdated.mock.calls[0] as [
      string,
      TeamLocationPayload,
    ];
    expect(payload).toMatchObject({
      teamId: 'team-1',
      lat: 11.9465,
      lng: 108.4419,
      distanceToVictim: 1626,
      estimatedArrival: 2, // 1,626 km / 40 km/h = 2,4 phút
    });
  });

  it('estimatedArrival theo PHƯƠNG TIỆN của đội (đội đi bộ 1,6 km ≈ 20 phút, không phải 2 phút như ô tô)', async () => {
    dataSource.query
      .mockResolvedValueOnce([{ leader_id: 'leader-1', ward_code: '24781' }])
      .mockResolvedValueOnce([
        [{ updated_at: new Date('2026-09-17T10:00:00Z') }],
        1,
      ])
      // pg trả ROUND(numeric) dạng chuỗi
      .mockResolvedValueOnce([{ distance_meters: '1626', vehicle: 'foot' }]);

    await service.updateLocation('team-1', 11.9465, 108.4419, 'leader-1');

    const [, payload] = gateway.emitTeamLocationUpdated.mock.calls[0] as [
      string,
      TeamLocationPayload,
    ];
    expect(payload.distanceToVictim).toBe(1626);
    expect(payload.estimatedArrival).toBe(20);
  });

  it('SQL tìm SOS active lấy phương tiện của đội và không còn tự tính ETA cố định 40 km/h', async () => {
    dataSource.query
      .mockResolvedValueOnce([{ leader_id: 'leader-1', ward_code: '24781' }])
      .mockResolvedValueOnce([
        [{ updated_at: new Date('2026-09-17T10:00:00Z') }],
        1,
      ])
      .mockResolvedValueOnce([]);

    await service.updateLocation('team-1', 11.9465, 108.4419, 'leader-1');

    const [sql] = dataSource.query.mock.calls[2] as [string, unknown[]];
    expect(sql).toContain('vehicle');
    expect(sql).not.toContain('eta_minutes');
  });

  it('đội KHÔNG có SOS active (rảnh/giữa 2 nhiệm vụ) → payload không có distanceToVictim/estimatedArrival', async () => {
    dataSource.query
      .mockResolvedValueOnce([{ leader_id: 'leader-1', ward_code: '24781' }])
      .mockResolvedValueOnce([
        [{ updated_at: new Date('2026-09-17T10:00:00Z') }],
        1,
      ])
      // Không có SOS active nào gán cho đội này → mảng rỗng
      .mockResolvedValueOnce([]);

    await service.updateLocation('team-1', 11.9465, 108.4419, 'leader-1');

    const [, payload] = gateway.emitTeamLocationUpdated.mock.calls[0] as [
      string,
      TeamLocationPayload,
    ];
    expect(payload.distanceToVictim).toBeUndefined();
    expect(payload.estimatedArrival).toBeUndefined();
  });

  it('không phải leader của đội → ForbiddenException, không tính/emit gì cả (hành vi cũ, không đổi)', async () => {
    dataSource.query.mockResolvedValueOnce([
      { leader_id: 'leader-khac', ward_code: '24781' },
    ]);

    await expect(
      service.updateLocation('team-1', 11.9465, 108.4419, 'leader-1'),
    ).rejects.toThrow('Không có quyền cập nhật đội cứu hộ này');

    expect(gateway.emitTeamLocationUpdated).not.toHaveBeenCalled();
  });
});

// Phương tiện của đội (xe ô tô / xe máy / đi bộ) lưu trên server để chọn đội tự động và đường nạn nhân xem
// tính đúng phương tiện (CLAUDE.md Mục 15.44). Cột rescue_teams.vehicle (gis/18).
describe('RescueTeamsService — phương tiện của đội', () => {
  let dataSource: { query: jest.Mock };
  let gateway: { emitTeamLocationUpdated: jest.Mock };
  let service: RescueTeamsService;

  beforeEach(() => {
    dataSource = buildDataSource();
    gateway = buildGateway();
    service = new RescueTeamsService(
      dataSource as unknown as DataSource,
      gateway as unknown as SosGateway,
    );
  });

  it('findAll trả kèm vehicle của từng đội', async () => {
    dataSource.query.mockResolvedValueOnce([]);

    await service.findAll();

    const [sql] = dataSource.query.mock.calls[0] as [string];
    expect(sql).toContain('rt.vehicle');
  });

  it('leader đổi phương tiện → UPDATE đúng đội (tham số hoá), trả vehicle mới', async () => {
    dataSource.query
      .mockResolvedValueOnce([{ leader_id: 'leader-1', ward_code: '24781' }]) // assertOwnership
      .mockResolvedValueOnce([
        [{ updated_at: new Date('2026-12-20T10:00:00Z') }],
        1,
      ]); // UPDATE ... RETURNING → tuple (Mục 15.11)

    const result = await service.updateVehicle(
      'team-1',
      'motorcycle',
      'leader-1',
    );

    expect(result).toEqual({
      teamId: 'team-1',
      vehicle: 'motorcycle',
      updatedAt: '2026-12-20T10:00:00.000Z',
    });
    const [sql, params] = dataSource.query.mock.calls[1] as [string, unknown[]];
    expect(sql).toContain('UPDATE rescue_teams');
    expect(sql).toContain('vehicle');
    expect(params).toEqual(['motorcycle', 'team-1']);
  });

  it('không phải leader của đội → ForbiddenException, KHÔNG UPDATE', async () => {
    dataSource.query.mockResolvedValueOnce([
      { leader_id: 'leader-khac', ward_code: '24781' },
    ]);

    await expect(
      service.updateVehicle('team-1', 'foot', 'leader-1'),
    ).rejects.toThrow(ForbiddenException);
    expect(dataSource.query).toHaveBeenCalledTimes(1);
  });

  it('đội không tồn tại → NotFoundException', async () => {
    dataSource.query.mockResolvedValueOnce([]);

    await expect(
      service.updateVehicle('team-x', 'car', 'leader-1'),
    ).rejects.toThrow(NotFoundException);
  });

  it('giá trị ngoài danh sách trắng → BadRequestException, không chạm DB (lớp phòng thủ thứ hai sau DTO)', async () => {
    await expect(
      service.updateVehicle(
        'team-1',
        "car'; DROP TABLE rescue_teams;--" as unknown as 'car',
        'leader-1',
      ),
    ).rejects.toThrow(BadRequestException);
    expect(dataSource.query).not.toHaveBeenCalled();
  });
});

// Mục 15.41: bảng "Đội cứu hộ" trên /map cần biết đội đang làm nhiệm vụ nào + lúc cập nhật cuối.
describe('RescueTeamsService.findAll — nhiệm vụ đang làm', () => {
  it('kèm SOS chưa kết thúc mới nhất của đội (LEFT JOIN — đội rảnh vẫn có trong danh sách)', async () => {
    const dataSource = buildDataSource();
    dataSource.query.mockResolvedValueOnce([]);
    const service = new RescueTeamsService(
      dataSource as unknown as DataSource,
      buildGateway() as unknown as SosGateway,
    );

    await service.findAll();

    const [sql] = dataSource.query.mock.calls[0] as [string];
    expect(sql).toMatch(/LEFT JOIN LATERAL/);
    expect(sql).toContain('active_sos_id');
    expect(sql).toContain('active_sos_type');
    expect(sql).toContain('active_sos_status');
    expect(sql).toMatch(/NOT IN \('resolved', 'cancelled', 'false_alarm'\)/);
    expect(sql).toContain('updated_at');
  });
});
