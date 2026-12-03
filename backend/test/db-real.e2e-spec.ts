// TC-09 và TC-13 trên PostgreSQL + PostGIS THẬT (đọc DATABASE_URL trong backend/.env).
// Chỉ chạy khi đặt E2E_DB=1 — CI không có DB nên tự bỏ qua:
//   PowerShell:  $env:E2E_DB='1'; npx jest --config ./test/jest-e2e.json db-real
//   Bash:        E2E_DB=1 npx jest --config ./test/jest-e2e.json db-real
// Mọi thao tác ghi nằm trong 1 transaction và bị ROLLBACK ở cuối — DB không đổi gì
// (rớt kết nối giữa chừng thì Postgres cũng tự rollback). Gọi SosService/GisService THẬT,
// chỉ đổi DataSource thành QueryRunner đang ở trong transaction đó.
import { config as loadEnv } from 'dotenv';
import { DataSource, QueryRunner } from 'typeorm';
import { GisService } from '../src/gis/gis.service';
import { SosService } from '../src/sos/sos.service';
import type { User } from '../src/users/user.entity';

loadEnv({ path: '.env', quiet: true });
const chay = process.env.E2E_DB === '1' && !!process.env.DATABASE_URL;
const moTa = chay ? describe : describe.skip;

// Haversine (bán kính trung bình 6371 km) — dùng để đối chiếu ST_Distance(geography).
function haversineM(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const r = (d: number): number => (d * Math.PI) / 180;
  const a =
    Math.sin(r(lat2 - lat1) / 2) ** 2 +
    Math.cos(r(lat1)) * Math.cos(r(lat2)) * Math.sin(r(lng2 - lng1) / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(a));
}

moTa('Postgres thật — TC-09, TC-13 (ROLLBACK, không đổi DB)', () => {
  let goc: DataSource;
  let qr: QueryRunner;
  // DataSource đưa cho service: mọi câu SQL chạy trong CÙNG transaction của qr.
  let ds: DataSource;
  const sql = <T>(q: string, params?: unknown[]): Promise<T[]> =>
    qr.query(q, params) as Promise<T[]>;

  beforeAll(async () => {
    goc = new DataSource({
      type: 'postgres',
      url: process.env.DATABASE_URL,
      ssl: { rejectUnauthorized: false },
    });
    await goc.initialize();
    qr = goc.createQueryRunner();
    await qr.connect();
    await qr.startTransaction();
    ds = { query: sql } as unknown as DataSource;
  }, 30_000);

  afterAll(async () => {
    if (qr?.isTransactionActive) await qr.rollbackTransaction();
    await qr?.release();
    await goc?.destroy();
  });

  it('TC-09: đội đặt cách 1 km về phía bắc → tìm thấy, khoảng cách khớp haversine ±1%', async () => {
    const [{ id: leaderId }] = await sql<{ id: string }>(
      'SELECT id FROM users LIMIT 1',
    );
    const [{ ward_code: ward }] = await sql<{ ward_code: string }>(
      'SELECT ward_code FROM wards LIMIT 1',
    );

    const lat = 11.9465;
    const lng = 108.4419;
    const latDoi = lat + 0.009; // ≈ 1 km
    const [{ id: teamId }] = await sql<{ id: string }>(
      `INSERT INTO rescue_teams (name, leader_id, ward_code, current_location, status)
         VALUES ('E2E TC-09 (rollback)', $1, $2, ST_SetSRID(ST_MakePoint($3, $4), 4326), 'available')
         RETURNING id`,
      [leaderId, ward, lng, latDoi],
    );

    const ketQua = await new GisService(ds).findNearestTeams(
      lat,
      lng,
      10000,
      50,
    );
    const doi = ketQua.find((t) => t.id === teamId);
    expect(doi).toBeDefined();
    // Toạ độ trả về đúng thứ tự (không bị đảo lat/lng).
    expect(Number(doi!.lat)).toBeCloseTo(latDoi, 5);
    expect(Number(doi!.lng)).toBeCloseTo(lng, 5);
    const kyVong = haversineM(lat, lng, latDoi, lng);
    expect(
      Math.abs(Number(doi!.distance_meters) - kyVong) / kyVong,
    ).toBeLessThan(0.01);
    // Sắp xếp tăng dần theo khoảng cách.
    const ds2 = ketQua.map((t) => Number(t.distance_meters));
    expect(ds2).toEqual([...ds2].sort((a, b) => a - b));

    // Ngoài bán kính → không có trong kết quả.
    const hep = await new GisService(ds).findNearestTeams(lat, lng, 500, 50);
    expect(hep.find((t) => t.id === teamId)).toBeUndefined();
  }, 30_000);

  it('TC-13: description "\'; DROP TABLE users; --" → SOS lưu nguyên văn, bảng users còn nguyên', async () => {
    const payload = "'; DROP TABLE users; --";
    const soUserTruoc = Number(
      (await sql<{ n: string }>('SELECT count(*) AS n FROM users'))[0].n,
    );
    // Victim chưa có SOS nào đang mở (để không vướng 409).
    const rows = await sql<User>(
      `SELECT u.id, u.name, u.phone, u.role FROM users u
       WHERE NOT EXISTS (
         SELECT 1 FROM sos_requests s WHERE s.victim_id = u.id
           AND s.status NOT IN ('resolved','cancelled','false_alarm'))
       LIMIT 1`,
    );
    const victim = rows[0];

    const sos = new SosService(
      {} as never,
      ds,
      { emitNewSos: jest.fn(), emitSosUpdated: jest.fn() } as never,
      { sendSosSms: jest.fn().mockResolvedValue(undefined) } as never,
      // Không phân công đội — chỉ kiểm phần lưu SOS.
      { findNearestTeams: jest.fn().mockResolvedValue([]) } as never,
      {} as never,
      { baoSosMoiChuaCoDoi: jest.fn().mockResolvedValue(undefined) } as never,
    );
    const tao = await sos.create(
      { lat: 11.9465, lng: 108.4419, type: 'flood', description: payload },
      victim,
    );

    const luu = await sql<{ description: string; lat: number; lng: number }>(
      `SELECT description, ST_Y(location) AS lat, ST_X(location) AS lng
       FROM sos_requests WHERE id = $1`,
      [tao.id],
    );
    expect(luu[0].description).toBe(payload);
    expect(luu[0].lat).toBeCloseTo(11.9465, 6);
    expect(luu[0].lng).toBeCloseTo(108.4419, 6);

    const conBang = await sql<{ t: string | null }>(
      "SELECT to_regclass('public.users')::text AS t",
    );
    expect(conBang[0].t).toBe('users');
    const soUserSau = Number(
      (await sql<{ n: string }>('SELECT count(*) AS n FROM users'))[0].n,
    );
    expect(soUserSau).toBe(soUserTruoc);
  }, 30_000);
});
