# CLAUDE.md — Rescue GIS Lâm Đồng
> **Đọc file này trước khi sinh bất kỳ dòng code nào.**
> Áp dụng cho: Claude Code, Cursor IDE, GitHub Copilot, Gemini CLI.

---

## 1. Dự án là gì?

**Rescue GIS Lâm Đồng** — Web App cứu hộ khẩn cấp tỉnh Lâm Đồng.

Người dân nhấn SOS → tọa độ GPS gửi lên server → WebSocket phát real-time lên bản đồ của trung tâm chỉ huy → đội cứu hộ gần nhất (PostGIS tính) được điều phối → SMS eSMS gửi dự phòng khi mất internet.

**3 vai trò:** `victim` (gửi SOS) · `rescuer` (nhận nhiệm vụ) · `commander` (giám sát + điều phối)

---

## 2. Stack & Phân công

```
rescue-gis-lamdong/          ← Monorepo
├── backend/                 ← NestJS (Thành viên B)
├── frontend/                ← Vue 3 (Thành viên A)
└── gis/                     ← SQL migration chạy tay trên Supabase (Thành viên C)
```

| Tầng | Công nghệ | Người phụ trách |
|---|---|---|
| Frontend | Vue 3 + TypeScript + Leaflet.js + Vite + PWA | A |
| Backend | NestJS v10 + TypeScript + Socket.io | B |
| Database | PostgreSQL 15 + PostGIS (Supabase) | B + C |
| GIS Queries | PostGIS SQL — schema/migration ở `gis/*.sql`; truy vấn có tham số viết thẳng trong `*.service.ts` (không có `gis/queries.sql`) | C |
| SMS | eSMS.vn REST API (không dùng SDK, dùng axios) | B |
| Routing | OpenRouteService (openrouteservice.org, free tier, dựa trên OSM) — dẫn đường thật cho RescuerView, không gọi Google Maps API. Xem Mục 15.13 | B |
| Deploy | Vercel (FE) + Render.com (BE) + Supabase (DB) | B |

---

## 3. AI Skills được dùng trong dự án này

> Các AI Skills dưới đây đã được chọn lọc từ cộng đồng. Tham chiếu khi sinh code.

### 3.1 Skills cho Backend (NestJS)

**`Kadajett/agent-nestjs-skills`** *(cài bằng: `npx skills add Kadajett/agent-nestjs-skills`)*
- Áp dụng NestJS best practices: module/controller/service phân tách rõ ràng
- Enforce class-validator trong mọi DTO
- Tránh anti-patterns: không inject repository trực tiếp vào controller

**`j4flmao/agent_skills_nodejs_nestjs`** *(copy `.agents/` vào project root)*
- OOP-first, generic-typed, low coupling — high cohesion
- Kiến trúc: transport layer ≠ business logic ≠ persistence
- Hữu ích khi thiết kế SosModule, GisModule

**NestJS Anti-Hallucination Rules** *(từ `PatrickJS/awesome-cursorrules`)*
- Chặn decorator sai, import phantom, provider không tồn tại
- Copy vào `.github/copilot-instructions.md` (xem Mục 4 bên dưới)

**`owasp-security` skill** *(từ `BehiSecc/awesome-claude-skills`)*
- OWASP Top 10:2025 + ASVS 5.0
- Áp dụng khi review: JWT, bcrypt, parameterized queries, rate limiting

### 3.2 Skills cho Frontend (Vue 3)

**Vue 3 Composition API Rules** *(từ `PatrickJS/awesome-cursorrules`)*
- Luôn dùng `<script setup lang="ts">` — không dùng Options API
- Composables cho logic tái sử dụng
- File path: `rules/vue3-composition-api-cursorrules-prompt-file/.cursorrules`

**Vue 3 + TypeScript Development Rules** *(từ `PatrickJS/awesome-cursorrules`)*
- Strict typing, no `any`, interface rõ ràng
- Pinia store pattern: state → getters → actions
- File path: `rules/vue-3-nuxt-3-development-cursorrules-prompt-file/.cursorrules`

**`webapp-testing` skill** *(từ Anthropic official skills)*
- Playwright testing cho các flow SOS end-to-end
- Test cross-browser trên Chrome (mobile emulation)

### 3.3 Skills cho GIS & Security

**`varlock-claude-skill`** *(bảo vệ secrets)*
- Đảm bảo ESMS_API_KEY, JWT_SECRET không lộ trong code/logs/git
- Tự động scan trước khi commit

**`sanitize` skill** *(từ openclaw/skills)*
- Phát hiện và redact PII: số điện thoại, tọa độ GPS nạn nhân trong logs

**`systematic-debugging`** *(khi gặp bug)*
- Quy trình debug PostGIS query sai kết quả
- Đặc biệt hữu ích khi ST_MakePoint trả về kết quả không đúng

### 3.4 AI Coding Rules (`.github/copilot-instructions.md`)

Tổng hợp 3 nguồn vào 1 file duy nhất. Team dùng **VS Code**, không dùng Cursor
IDE, nên file thật nằm ở `.github/copilot-instructions.md` (VS Code/GitHub
Copilot Chat tự động đọc file này) thay vì `.cursorrules` (Cursor-only). Nội
dung xem Mục 4:
- NestJS Anti-Hallucination (PatrickJS/awesome-cursorrules)
- Vue 3 Composition API rules
- TypeScript strict rules

---

## 4. Nội dung AI Coding Rules

> File thật: [`.github/copilot-instructions.md`](.github/copilot-instructions.md)
> (KHÔNG phải `.cursorrules` — team dùng VS Code, Cursor IDE không nằm trong
> workflow hiện tại). Xem Mục 15.1 để biết lý do đổi vị trí.

```
# ═══════════════════════════════════════════
# RESCUE GIS LÂM ĐỒNG — AI CODING RULES
# Nguồn: PatrickJS/awesome-cursorrules (tổng hợp)
# ═══════════════════════════════════════════

## IDENTITY
You are a senior TypeScript developer building a GIS-based rescue coordination
web app for Lâm Đồng province, Vietnam. Stack: NestJS (backend) + Vue 3 (frontend)
+ PostgreSQL + PostGIS + Socket.io + eSMS.vn.

## NESTJS RULES (Anti-Hallucination)

### BANNED — Never generate these:
- @nestjs/mongoose or any MongoDB-related imports (dự án dùng PostgreSQL)
- @nestjs/microservices (out of scope for MVP)
- @InjectModel() decorator (Mongoose-only, không dùng TypeORM)
- createParamDecorator from wrong path
- app.useWebSocketAdapter() without proper import
- PassportStrategy without correct super() call

### REQUIRED patterns:
- Every DTO MUST use class-validator decorators (@IsString, @IsNumber, etc.)
- Every controller method MUST have @ApiOperation() for Swagger
- Every protected route MUST have @UseGuards(JwtAuthGuard)
- Services MUST be injected via constructor, never instantiated directly
- Raw SQL (PostGIS) MUST use parameterized queries — never string concatenation

### Module structure (always follow this order):
1. Entity file (*.entity.ts)
2. DTO files (dto/*.dto.ts) with class-validator
3. Service (*.service.ts) — business logic only
4. Gateway (*.gateway.ts) — WebSocket only if needed
5. Controller (*.controller.ts) — HTTP only
6. Module (*.module.ts) — wire everything together

## VUE 3 RULES

### REQUIRED:
- ALWAYS use <script setup lang="ts"> — NEVER Options API
- ALWAYS type refs: ref<Type>() — never ref<any>()
- Reusable logic → composables in src/composables/use*.ts
- API calls → src/services/*.service.ts (never directly in components)
- Global state → Pinia store in src/stores/*.store.ts

### BANNED:
- this.$emit or this.$props (Options API patterns)
- defineComponent() without script setup
- Web Storage (localStorage/sessionStorage) for passwords or PII. Allowed only: session tokens in
  sessionStorage (auth.store.ts) and UI preferences (theme, font size, onboarding) via
  utils/khoLuuTru.ts (try/catch) — see CLAUDE.md Mục 15.4, 15.23
- Direct DOM manipulation (use Vue refs instead)

## POSTGIS RULES (Critical)

### ALWAYS remember:
- ST_MakePoint(longitude, latitude) — longitude FIRST, latitude SECOND
- Correct: ST_SetSRID(ST_MakePoint(108.44, 11.94), 4326)
- Wrong:   ST_SetSRID(ST_MakePoint(11.94, 108.44), 4326)  ← Bug!
- Cast geography for distance: location::geography
- GiST index REQUIRED on geometry columns for performance

### Distance query template:
ST_Distance(col::geography, ST_SetSRID(ST_MakePoint($lng, $lat), 4326)::geography)
ST_DWithin(col::geography, ST_SetSRID(ST_MakePoint($lng, $lat), 4326)::geography, $radius_meters)

## SECURITY RULES (OWASP)

- bcrypt MINIMUM cost factor: 12
- JWT expiry: accessToken=24h, refreshToken=7d — never 'never'
- ALWAYS parameterized queries — NEVER string interpolation in SQL
- Rate limit: 5 SOS/hour/user; login: 5 FAILED attempts/15min per IP+phone → locked 15min (successful logins never count), plus 30 login requests/15min/IP cap — see Mục 15.34
- helmet() MUST be first middleware in main.ts
- CORS: only allow FRONTEND_URL — never '*' in production
- Environment variables: NEVER hardcode secrets in source code

## WEBSOCKET RULES

- ALWAYS verify JWT in handleConnection() before joining rooms
- Disconnect client immediately if token invalid: client.disconnect()
- Room naming: ward:{ward_code} and province:lamdong
- Emit event names MUST match shared/socket-events.types.ts exactly
- camelCase for ALL payload field names — NEVER snake_case

## TYPESCRIPT RULES

- strict: true in tsconfig — no exceptions
- NEVER use 'any' type — use unknown and type guards instead
- Shared types in shared/socket-events.types.ts — import, don't redefine
- Interfaces for data shapes, types for unions/aliases
- Return types MUST be explicit on all public methods

## WHAT NOT TO BUILD (out of scope for MVP)

- Docker / docker-compose
- Redis caching
- Microservices architecture
- Mobile native app (iOS/Android)
- LoRa Mesh integration
- GraphQL
- MongoDB / Mongoose
```

---

## 5. Cấu trúc thư mục đầy đủ

> Cập nhật 2026-10-15 theo code thật (trước đó mục này là bản kế hoạch ban đầu, lệch nhiều —
> xem Mục 15.3). Chỉ liệt kê file chính; mỗi file `*.ts` thường có `*.spec.ts` đi kèm.

```
rescue-gis-lamdong/
├── CLAUDE.md                          ← file này
├── SRS-Rescue-GIS-LamdDong.md         ← Đặc tả yêu cầu (SRS) — bản 1.1 khớp code
├── .github/
│   ├── copilot-instructions.md        ← Mục 4 ở trên (VS Code đọc tự động)
│   └── workflows/ci.yml               ← lint + test + build cho backend và frontend
├── shared/socket-events.types.ts      ← bản gốc type socket; có 2 bản sao phải sửa đồng bộ:
│                                         backend/src/common/ và frontend/src/shared/
├── docs/
│   ├── api-contract.md                ← REST API contract (nguồn chi tiết nhất cho từng route)
│   └── HOSTING.md                     ← hướng dẫn deploy frontend
├── gis/                               ← chạy tay trên Supabase SQL Editor, theo thứ tự số
│   ├── 01-schema-wards.sql … 03-migrate-existing-tables.sql   ← wards + chuyển district→ward
│   ├── 04-create-rescue-teams.sql      05-add-account-flag.sql
│   ├── 06-seed-demo-users.sql          07-add-location-estimated.sql
│   ├── 08-fix-stuck-team-data.sql      09-add-dam-rong-2.sql  09-create-road-hazards.sql
│   ├── 10-hazard-reports-and-severity.sql   11-hazard-reports-dedupe.sql
│   ├── 12-create-sos-images.sql        13-create-push-subscriptions.sql
│   ├── 14-add-phone-verified.sql       15-add-sos-severity.sql   16-fix-severity-source-check.sql
│   ├── 17-hazard-report-photos.sql     18-add-team-vehicle.sql
│   └── 19-allow-boat-vehicle.sql       (thêm phương tiện 'boat' — Mục 15.46)
│       (17: nhiều ảnh/báo cáo + cờ xác minh — Mục 15.42; 18: phương tiện của đội — Mục 15.44)
│      (KHÔNG có gis/queries.sql — SQL PostGIS viết thẳng trong các *.service.ts, có tham số)
│
├── backend/src/                       ← NestJS, mỗi thư mục 1 module
│   ├── main.ts / app.module.ts / app.controller.ts (GET /api/health)
│   ├── config/env.validation.ts       ← Joi: thiếu biến bắt buộc → crash lúc boot
│   ├── common/                        ← socket-events.types.ts, image-validation.ts, guards/
│   ├── auth/        users/ (users.controller = quản trị, profile.controller = /users/me)
│   ├── sos/         (sos.service, sos.gateway = Socket.IO, sos-images.service = ảnh hiện trường)
│   ├── gis/         (nearest-teams, sos-heatmap, stats)
│   ├── rescue-teams/  routing/ (OpenRouteService)  hazards/ (cảnh báo/chặn đường)
│   ├── hazard-reports/ (báo cáo cộng đồng)  push/ (Web Push)  system/ (trạng thái + nhật ký)
│   └── notifications/ (SMS eSMS, công tắc SMS_DRY_RUN)
│
└── frontend/src/                      ← Vue 3 + Vite + PWA
    ├── views/       HomeView (trang chủ) · MapView (victim: bản đồ + SOS + theo dõi)
    │                DashboardView (commander) · RescuerView (rescuer) · ReportView (báo cáo)
    │                UsersView · StatsView · SystemView (commander) · HoSoView · LichSuSosView
    ├── components/  AuthModal (đăng nhập/đăng ký dạng modal — KHÔNG có AuthView)
    │                map/ (RescueMap, MapTopBar, MapLegend, ViTriCuaToi…)
    │                sos/ (SosButton, SosConfirmDialog, SosTrackerPanel, AnhHienTruong…)
    │                report/ (ChupNhieuGoc, ReportModerationPanel)
    ├── composables/ useLeafletMap · useSocket · useSos · useTheme · useThongBaoDay …
    ├── services/    http.ts (axios + interceptor) · *Service.ts mỗi nhóm API
    ├── stores/      auth.store · mapData · notifications · offlineQueue · toast · vetGps.store
    │                (KHÔNG có sos.store/map.store — state SOS nằm ở composable useSos)
    ├── constants/   sosLabels · hazardLabels · tileProvider · tinhNangBackend (cờ VITE_BAT_*)
    └── utils/       geo · geolocation · tileLayer · offlineQueue (IndexedDB) · khoLuuTru …
    public/data/lamdong-wards.geojson   ← KHÔNG sửa tay: `npm run build:wards`
    public/push-sw.js, sos-sync-sw.js    ← nạp vào service worker (Web Push, gửi SOS nền)
```

---

## 6. Database Schema

> ⚠️ **2025-08-24:** Việt Nam sáp nhập hành chính (tỉnh → xã/phường trực tiếp, bỏ
> cấp huyện). Lâm Đồng mới = sáp nhập Lâm Đồng + Đắk Nông + Bình Thuận cũ, 123
> xã/phường/đặc khu. Toàn bộ `district_code` (mã huyện) đã được thay bằng
> `ward_code` (mã xã/phường, `ma_xa`). Xem `gis/01-schema-wards.sql` đến
> `03-migrate-existing-tables.sql`.

### Bảng `wards` (mới)
```sql
ward_code   VARCHAR(10) PRIMARY KEY     -- ma_xa
ward_name   VARCHAR(100) NOT NULL       -- ten_xa
ward_type   VARCHAR(20) NOT NULL        -- 'Phường' | 'Xã' | 'Đặc khu'
merged_from TEXT                        -- các đơn vị cũ đã sáp nhập vào
area_km2    NUMERIC(10,2)
population  INTEGER
boundary    GEOMETRY(MultiPolygon,4326) NOT NULL   -- GiST INDEX bắt buộc
```

### Bảng `users`
```sql
id UUID PRIMARY KEY DEFAULT gen_random_uuid()
phone VARCHAR(15) UNIQUE NOT NULL
name VARCHAR(100) NOT NULL
password_hash VARCHAR(255) NOT NULL          -- bcrypt cost 12
role VARCHAR(20) CHECK IN ('victim','rescuer','commander')
ward_code VARCHAR(10) REFERENCES wards        -- mã xã/phường
is_active BOOLEAN DEFAULT true
created_at / updated_at TIMESTAMPTZ
```

### Bảng `rescue_teams`
```sql
id UUID PRIMARY KEY
name VARCHAR(100)
leader_id UUID → users.id
ward_code VARCHAR(10) NOT NULL REFERENCES wards
specialties TEXT[]                           -- ['flood','medical','accident']
current_location GEOMETRY(Point,4326)        -- GiST INDEX bắt buộc
status VARCHAR(20) CHECK IN ('available','busy','offline')
```

### Bảng `sos_requests`
```sql
id UUID PRIMARY KEY
victim_id UUID → users.id
location GEOMETRY(Point,4326) NOT NULL       -- GiST INDEX bắt buộc
type VARCHAR(20) CHECK IN (10 loại sự cố)
status VARCHAR(20) CHECK IN (7 trạng thái)  DEFAULT 'pending'
description TEXT
image_url VARCHAR(500)
assigned_team_id UUID → rescue_teams.id
ward_code VARCHAR(10) REFERENCES wards       -- tự suy ra từ location qua trigger
                                              -- (ST_Contains), KHÔNG nhận từ client
false_alarm_count INTEGER DEFAULT 0
cancel_deadline TIMESTAMPTZ                  -- +3 phút từ created_at
created_at / updated_at / resolved_at TIMESTAMPTZ
```

### Bảng `sos_timeline`
```sql
id UUID PRIMARY KEY
sos_id UUID → sos_requests.id ON DELETE CASCADE
actor_id UUID → users.id
action VARCHAR(50)                           -- 'created','assigned','arrived','resolved'
note TEXT
created_at TIMESTAMPTZ
```

### Cột bổ sung về sau (2026-09 → 10)
```sql
users.late_cancel_count INTEGER DEFAULT 0        -- gis/05: huỷ trễ, ≥3 lần → is_flagged
users.is_flagged BOOLEAN DEFAULT false           -- gis/05: chỉ cảnh báo, KHÔNG chặn SOS
sos_requests.location_estimated BOOLEAN DEFAULT false  -- gis/07: GPS lỗi/kém/báo hộ ghim tay
road_hazards.severity VARCHAR(10) DEFAULT 'blocked'    -- gis/10: 'blocked' (đỏ, tuyến né) | 'caution' (vàng)
hazard_reports.duplicate_of UUID → hazard_reports.id   -- gis/11: gộp báo cáo trùng ≤100m
sos_requests.severity SMALLINT 1..4 (NULL được)        -- gis/15: mức độ khẩn cấp (Mục 15.37)
sos_requests.severity_source VARCHAR(10) DEFAULT 'default'  -- gis/15: 'default' | 'triage' | 'commander'
sos_requests.people_count SMALLINT 1..500              -- gis/15: số người cần cứu (nạn nhân khai)
sos_requests.triage_answers JSONB                      -- gis/15: câu trả lời phân loại của nạn nhân
```

### Bảng mới (2026-09 → 10)
```sql
-- road_hazards (gis/09): cảnh báo/chặn đường do commander đánh dấu — hình tròn quanh 1 điểm
id, type ('landslide','fallen_tree','flood','danger','other'), description,
location GEOMETRY(Point,4326), radius_meters (1–5000), severity, ward_code (trigger),
created_by → users, is_active, created_at, resolved_at

-- hazard_reports (gis/10, 11): báo cáo cộng đồng chờ commander duyệt
id, reporter_id → users, type, description, location, accuracy_m, location_estimated,
image_data BYTEA + image_mime (ảnh lưu thẳng DB), status ('pending','approved','rejected'),
reviewed_by, reviewed_at, review_note, hazard_id → road_hazards, duplicate_of, ward_code, created_at

-- sos_images (gis/12): ảnh hiện trường SOS, 1 ảnh/SOS, ≤ 2MB, jpeg/png/webp
sos_id PK → sos_requests ON DELETE CASCADE, mime_type, data BYTEA, size_bytes, created_at

-- hazard_report_images (gis/17): 4–8 ảnh/báo cáo (position, data BYTEA ≤2MB, sha256, hướng la bàn, GPS, ai_signals/ai_score);
--   hazard_reports thêm verification_level ('ok'|'warn'|'risk', NULL = báo cáo cũ) + verification_flags TEXT[]

-- push_subscriptions (gis/13): thiết bị đã bật thông báo đẩy
id, user_id → users ON DELETE CASCADE, endpoint TEXT UNIQUE, p256dh, auth, created_at, updated_at
```
Mọi bảng mới bật RLS và **không** có policy → chỉ backend (DATABASE_URL) truy cập được.

---

## 7. API Endpoints

> Cập nhật 2026-10-15 theo đúng 43 route trong code (+ `/api/tiles` 2026-11-25 = 44, + `/api/geocode/reverse` 2026-11-26 = 45, + `/triage` + `/severity` 2026-12-13 = 47, + `/api/geocode/search` 2026-12-16 = 48, + `/reassign` 2026-12-16 = 49). Chi tiết request/response: `docs/api-contract.md`.
> "JWT" = mọi role đã đăng nhập.

```
GET    /api/health                       — Kiểm tra server + DB sống (public, cho Render)
GET    /api/tiles/:z/:x/:y.png           — Proxy tile nền, chỉ vùng Lâm Đồng (public, 600/phút/IP — Mục 15.29)

POST   /api/auth/register                — Đăng ký (public, LUÔN tạo victim — không nhận role)
POST   /api/auth/login                   — Đăng nhập → JWT (public)
POST   /api/auth/refresh                 — Đổi refreshToken lấy accessToken (public; FE cố ý chưa gọi, Mục 15.22)
GET    /api/auth/me                      — Thông tin user (JWT)

PATCH  /api/users/me                     — Tự sửa tên (JWT)
PATCH  /api/users/me/password            — Đổi mật khẩu (JWT)
GET    /api/users                        — Danh sách người dùng (commander)
POST   /api/users                        — Tạo tài khoản, chọn role (commander)
PATCH  /api/users/:id/role               — Đổi vai trò (commander)
PATCH  /api/users/:id/status             — Khoá/mở khoá (commander)

POST   /api/sos                          — Gửi SOS (victim)
GET    /api/sos                          — Danh sách SOS (rescuer/commander)
GET    /api/sos/mine/active              — SOS đang hoạt động của tôi (victim, khôi phục UI sau F5)
GET    /api/sos/mine/history             — Lịch sử SOS của tôi (victim)
GET    /api/sos/:id                      — Chi tiết SOS + timeline (JWT, kiểm quyền theo role)
GET    /api/sos/:id/team-route           — Đường bộ + thời gian đến của đội được giao tới nạn nhân (victim, chủ SOS — Mục 15.35)
PATCH  /api/sos/:id/cancel               — Victim huỷ SOS (victim)
PATCH  /api/sos/:id/triage               — Nạn nhân trả lời câu hỏi nhanh → tính mức độ 1–4 (victim, chủ SOS — Mục 15.37)
PATCH  /api/sos/:id/severity             — Điều phối chỉnh mức độ khẩn cấp (commander — Mục 15.37)
PATCH  /api/sos/:id/assign               — Phân công đội (commander)
PATCH  /api/sos/:id/reassign             — Đổi đội cho SOS đã giao, đội cũ chưa tới nơi (commander — Mục 15.40)
PATCH  /api/sos/:id/status               — Cập nhật tiến độ (rescuer)
POST   /api/sos/:id/image                — Đính ảnh hiện trường (victim)
GET    /api/sos/:id/image                — Xem ảnh hiện trường (JWT, cùng quyền với chi tiết SOS)

GET    /api/gis/nearest-teams            — Đội gần nhất PostGIS (commander)
GET    /api/gis/sos-heatmap              — Số SOS theo xã (commander)
GET    /api/gis/stats                    — Thống kê tổng quan (commander)

GET    /api/geocode/reverse              — Tên đường gần toạ độ, Nominatim qua backend có cache (commander — Mục 15.32)
GET    /api/geocode/search               — Tìm địa điểm theo tên, ORS Pelias lọc trong tỉnh (JWT, dự phòng — Mục 15.39)

GET    /api/rescue-teams                 — Danh sách đội (rescuer/commander)
PATCH  /api/rescue-teams/:id/location    — Cập nhật GPS đội, mỗi 30 giây (rescuer)
PATCH  /api/rescue-teams/:id/status      — Cập nhật trạng thái đội (rescuer)
PATCH  /api/rescue-teams/:id/vehicle     — Lưu phương tiện của đội car|motorcycle|foot|boat — chọn đội tự động + đường nạn nhân xem tính theo đó (rescuer, leader — Mục 15.38)

GET    /api/routing/route                — Tuyến đường OpenRouteService theo phương tiện `profile` = car|motorcycle|foot|boat (mặc định car; xe máy: Valhalla nếu có cấu hình, không thì xấp xỉ bằng ORS — Mục 15.43, 15.44; boat: đường thuỷ, A* tự viết — Mục 15.46), né cảnh báo đỏ; không né được thì đi xuyên + cờ crosses_hazard (rescuer — Mục 15.35)

GET    /api/hazards                      — Cảnh báo đang hoạt động (JWT)
GET    /api/hazards/all                  — Mọi cảnh báo, gồm đã gỡ (commander)
POST   /api/hazards                      — Tạo cảnh báo/chặn đường (commander)
PATCH  /api/hazards/:id/resolve          — Gỡ cảnh báo (commander)

POST   /api/hazard-reports               — Gửi báo cáo cộng đồng kèm ảnh (JWT)
GET    /api/hazard-reports/mine          — Báo cáo của tôi (JWT)
GET    /api/hazard-reports               — Hàng đợi/lịch sử duyệt (commander)
GET    /api/hazard-reports/:id/image     — Ảnh báo cáo (commander hoặc người gửi)
PATCH  /api/hazard-reports/:id/approve   — Duyệt → tạo cảnh báo (commander)
PATCH  /api/hazard-reports/:id/reject    — Từ chối (commander)

GET    /api/push/vapid-public-key        — Khoá VAPID (JWT; 503 nếu chưa cấu hình)
POST   /api/push/subscriptions           — Bật thông báo đẩy cho thiết bị (JWT)
DELETE /api/push/subscriptions           — Tắt thông báo đẩy (JWT)

GET    /api/system/status                — Trạng thái hệ thống, không lộ secret (commander)
GET    /api/system/activity              — Nhật ký hoạt động (commander)
```

---

## 8. WebSocket Events

> Cập nhật 2026-10-15 theo code thật (`backend/src/sos/sos.gateway.ts`).

### Server → Client
```typescript
'sos:new'              // SosNewPayload — SOS mới tạo
'sos:updated'          // SosUpdatedPayload — trạng thái SOS đổi (tạo/tự phân công, phân công tay,
                       //   rescuer đổi tiến độ, victim HUỶ — Mục 15.26)
'team:location-updated'// TeamLocationPayload — GPS đội cứu hộ
'sos:severity-updated' // SosSeverityUpdatedPayload — mức độ khẩn cấp đổi (nạn nhân trả lời / điều phối chỉnh),
                       //   cùng phòng với sos:updated; event riêng để không hiện toast "đổi trạng thái" (Mục 15.37)
'notification:system'  // SystemNotificationPayload — tạo/gỡ cảnh báo chặn đường
'hazard-report:new'     // HazardReportNewPayload — báo cáo cộng đồng mới/được gộp (CHỈ province:lamdong)
'hazard-report:reviewed'// HazardReportReviewedPayload — commander vừa duyệt/từ chối (CHỈ province:lamdong)
```

### Client → Server
```typescript
'team:update-location' // Có handler ở gateway, nhưng frontend KHÔNG dùng: rescuer gửi GPS qua
                       // REST PATCH /api/rescue-teams/:id/location mỗi 30 giây (Mục 15.22)
```
3 tên `sos:victim-cancel`, `commander:assign-team`, `rescuer:update-status` vẫn nằm trong
`SOCKET_EVENTS` nhưng **không có handler** — huỷ/phân công/cập nhật tiến độ đều đi qua REST
(`PATCH /api/sos/:id/cancel|assign|status`). Đừng code client gửi 3 event này.

### Rooms
```
province:lamdong            — commander (join lúc connect). Mọi sos:new / sos:updated đều tới đây.
ward:{ward_code}            — mọi user có wardCode (rescuer/commander/victim cùng xã)
team:{team_id}              — leader của đội đó (mọi đội leader phụ trách, join lúc connect;
                                xem Mục 15.10 — đội có thể được giao SOS ở xã KHÁC ward của leader,
                                phân công theo khoảng cách GPS chứ không theo ranh giới xã)
sos:{sos_id}                — victim chủ SOS (join lúc connect cho mọi SOS chưa kết thúc của mình, và
                                ngay khi tạo SOS qua phòng user:{id} — Mục 15.41). Poll 20 giây vẫn giữ
                                làm dự phòng khi mất socket.
user:{user_id}              — victim (join lúc connect); chỉ dùng để đưa máy nạn nhân vào sos:{id} mới.
```
Gateway gộp mọi phòng vào **1 lần emit** để ai thuộc nhiều phòng chỉ nhận 1 lần (Mục 15.26).

**⚠️ Import types từ `shared/socket-events.types.ts` — KHÔNG tự định nghĩa lại**

---

## 9. Biến môi trường (`.env`)

```env
NODE_ENV=development
PORT=3000
FRONTEND_URL=http://localhost:5173
# Số tầng proxy trước backend: máy dev 0, Render 1 (Mục 15.28) — sai thì rate limit dồn mọi người vào 1 IP
TRUST_PROXY_HOPS=0

# Supabase (Settings → Database → Connection String → URI)
DATABASE_URL=postgresql://postgres:PASSWORD@db.PROJECT.supabase.co:5432/postgres

# JWT — dùng: openssl rand -base64 32 để tạo
JWT_SECRET=
JWT_EXPIRES_IN=24h
JWT_REFRESH_SECRET=
JWT_REFRESH_EXPIRES_IN=7d

# eSMS.vn (esms.vn → Tài khoản → Thông tin API)
ESMS_API_KEY=
ESMS_SECRET_KEY=
ESMS_SMS_TYPE=2
# SmsType=2 (Brandname CSKH) yêu cầu đăng ký Brandname với bộ phận kinh doanh eSMS
# (0901.888.484) trước khi dùng được — để trống thì API trả lỗi CodeResult=104
# "Brand name code is not exist".
ESMS_BRANDNAME=
RESCUE_CENTER_PHONE=0901234567
# Chạy thử: true = KHÔNG gửi SMS thật khi tạo SOS, chỉ ghi log mã SOS (Mục 15.25).
# Để true khi dev/test/demo; false hoặc bỏ trống khi dùng thật. Chỉ nhận true/false.
SMS_DRY_RUN=true

# OpenRouteService (openrouteservice.org/dev/#/signup, free tier — Mục 15.13) — để trống thì
# /api/routing/route trả 503, frontend tự lùi về đường chim bay, không ảnh hưởng phần khác.
ORS_API_KEY=

# Valhalla — CHỈ để tính tuyến xe máy đúng nghĩa (Mục 15.38). Tuỳ chọn: trống thì xe máy lùi về ORS xấp xỉ.
# URL đầy đủ của action route (https). KEY chỉ cần khi máy chủ đòi (gửi qua tham số api_key). KHÔNG commit key.
VALHALLA_ROUTE_URL=
VALHALLA_API_KEY=

# Proxy tile (Mục 15.29) — User-Agent gửi openstreetmap.fr, tuỳ chọn
TILE_PROXY_USER_AGENT=
# Tra tên đường (Mục 15.32) — User-Agent gửi Nominatim, tuỳ chọn (trống → dùng TILE_PROXY_USER_AGENT)
GEOCODE_USER_AGENT=

# Web Push (Mục 15.24) — tạo 1 lần: npx.cmd web-push generate-vapid-keys. Để trống thì tắt push.
VAPID_PUBLIC_KEY=
VAPID_PRIVATE_KEY=
VAPID_SUBJECT=mailto:...
```

**⛔ Không bao giờ commit `.env`. Chỉ commit `.env.example`.**

---

## 10. Business Logic quan trọng

### Luồng SOS
```
1. Victim nhấn SOS → chọn loại → countdown 5s → confirm
2. POST /api/sos với {lat, lng, type}
3. Backend lưu GEOMETRY, đặt cancel_deadline = NOW() + 3 phút
4. Tự phân công: GisService.findNearestTeams() lấy đội 'available' gần nhất (10km, 3 đội; không có
   → 20km, 5 đội); có cảnh báo ĐỎ thì RoutingService chọn đội ĐẾN NHANH NHẤT theo đường bộ (né
   vùng cảnh báo) — Mục 15.14.1. Không đội nào → giữ 'pending', commander phân công tay.
5. Socket emit 'sos:new' (+ 'sos:updated' nếu đã tự phân công) → province:lamdong + ward:{xã}
6. NotificationsService.sendSosSms() → eSMS (không throw; SMS_DRY_RUN=true thì chỉ ghi log)
   + Web Push: commander nếu chưa có đội, trưởng đội + victim nếu đã có (Mục 15.24)
7. Victim có 3 phút hủy miễn phạt (cancel_deadline chưa qua); huỷ cũng phát 'sos:updated'
8. Rescuer cập nhật: assigned → in_progress → arrived → resolved (không nhảy bước)
9. Ảnh hiện trường gửi SAU qua POST /api/sos/:id/image — ảnh lỗi không làm mất SOS (Mục 15.21)
```

### Quy tắc cancel
- Hủy TRƯỚC `cancel_deadline` → `status='cancelled'`, `penaltyApplied=false`
- Hủy SAU `cancel_deadline` → `status='cancelled'`, `penaltyApplied=true`
- 3 lần `penaltyApplied=true` → tài khoản bị flag (hiện cảnh báo, KHÔNG chặn gửi SOS)
- Chỉ 1 SOS chưa kết thúc mỗi victim (409 nếu gửi thêm) — SRS F-SOS-01

### Rate Limits
- SOS: 5 lần/giờ/user
- Đăng nhập: sai 5 lần/15 phút (theo IP + số điện thoại) → khoá 15 phút; đăng nhập đúng không bị tính (Mục 15.34). Trần chung 30 lần gọi/15 phút/IP
- Đăng ký: 3 lần/giờ/IP

---

## 11. Hướng dẫn cho AI Agent

### Khi nhận yêu cầu, làm theo thứ tự:
1. **Xác định module** — SosModule? AuthModule? GisModule? Frontend view?
2. **Đọc interface** trong `shared/socket-events.types.ts` trước khi sinh type
3. **Entity trước** → DTO → Service → Controller (backend)
4. **Composable trước** → Store → View (frontend)
5. **Kiểm tra `.github/copilot-instructions.md`** — tránh các pattern bị ban

### Nhớ luôn:
- `ST_MakePoint(lng, lat)` — **longitude trước, latitude sau**
- eSMS: `axios.post()` — không dùng SDK, không dùng Twilio
- Vue 3: `<script setup lang="ts">` — không Options API
- NestJS: `class-validator` trong mọi DTO — không `any`
- WebSocket: verify JWT trong `handleConnection()` — disconnect ngay nếu sai

### Prompt mẫu hiệu quả cho AI:

```
"Trong SosModule, thêm endpoint PATCH /api/sos/:id/assign.
Commander phân công team. Cần: JwtAuthGuard + RolesGuard('commander'),
validate teamId là UUID hợp lệ, kiểm tra team đang 'available',
update DB, emit socket 'sos:updated' vào ward room."

"Trong RescueMap.vue, load file /public/data/lamdong-wards.geojson
bằng L.geoJSON(). Style: border xanh #2E75B6, fillOpacity 0.05.
Khi hover: highlight màu đậm hơn. Dùng <script setup lang='ts'>."

"Trong GisService, thêm truy vấn PostGIS tìm đội gần nhất (viết thẳng trong service, có tham số).
Params: $1=lng, $2=lat, $3=radius_meters, $4=limit.
Return typed array với interface NearestTeamResult."
```

### Không sinh code cho:
- Docker / docker-compose
- Redis
- Microservices
- React / Next.js (dự án dùng Vue 3)
- Twilio (dùng eSMS)
- MongoDB / Mongoose (dùng PostgreSQL)

---

## 12. Tài khoản demo

```
Victim:    phone=0900000001  password=demo1234  ward=Xuân Hương - Đà Lạt (24781)
Rescuer:   phone=0900000002  password=demo1234  ward=Xuân Hương - Đà Lạt (24781)
Commander: phone=0900000003  password=demo1234  ward=Toàn tỉnh
```

> ⚠️ **Từ 2026-09-06:** `POST /api/auth/register` không còn nhận field `role` (luôn tạo
> `victim` — xem Mục 15, fix lỗ hổng leo thang đặc quyền). 3 tài khoản demo ở trên phải được
> tạo bằng cách chạy `gis/06-seed-demo-users.sql` trên Supabase SQL Editor (SAU
> `01-03`, TRƯỚC `04-create-rescue-teams.sql` vì 04 cần sẵn user `0900000002`) — không còn
> cách nào tạo qua API public nữa.

---

## 13. Lệnh thường dùng

```bash
# Backend
cd backend
npm run start:dev          # Dev với hot reload
npm run build              # Build production
npm run start:prod         # Chạy production build

# Frontend
cd frontend
npm run dev                # Dev server (localhost:5173)
npm run build              # Build production

# Database (Supabase SQL Editor)
CREATE EXTENSION IF NOT EXISTS postgis;
SELECT PostGIS_Version();

# Cài AI Skills
npx skills add Kadajett/agent-nestjs-skills
npx skills add j4flmao/agent_skills_nodejs_nestjs

# Tạo JWT Secret ngẫu nhiên
openssl rand -base64 32
```

---

## 14. AI Skills — Bảng tóm tắt

| Skill | Nguồn | Áp dụng cho | Khi nào dùng |
|---|---|---|---|
| `nestjs-best-practices` | Kadajett/agent-nestjs-skills | Backend | Mọi lúc khi code NestJS |
| `nestjs-oop-clean-arch` | j4flmao/agent_skills_nodejs_nestjs | Backend | Thiết kế module, kiến trúc |
| NestJS Anti-Hallucination | PatrickJS/awesome-cursorrules | Backend | Đã tích hợp vào .github/copilot-instructions.md |
| Vue 3 Composition API | PatrickJS/awesome-cursorrules | Frontend | Đã tích hợp vào .github/copilot-instructions.md |
| `owasp-security` | BehiSecc/awesome-claude-skills | Bảo mật | Code review, security check |
| `webapp-testing` | Anthropic official | Testing | Viết test Playwright |
| `varlock-claude-skill` | BehiSecc/awesome-claude-skills | Secrets | Kiểm tra trước commit |
| `systematic-debugging` | Cộng đồng | Debug | Khi PostGIS query sai |

---

## 15. Checklist audit — lỗ hổng quan trọng chưa xử lý (2026-09-05)

> Phát hiện khi đối chiếu TỪNG DÒNG tài liệu này với code thật (chạy lệnh thật, không chỉ đọc). Đánh dấu `[x]` khi đã xử lý — **đừng xoá dòng đã xong**, để giữ lịch sử audit. Agent nào tình cờ đọc tới Mục này: kiểm tra lại bằng lệnh nêu kèm trước khi tin dòng nào đã cũ.

### 15.1 Bảo mật — chặn merge nếu chưa xong
- [x] **Rate limit chưa hề tồn tại.** — **Đã xử lý (2026-09-06).** Cài `@nestjs/throttler`, đăng ký `ThrottlerModule.forRoot([{ name: 'default', ttl: minutes(1), limit: 100 }])` làm baseline chống DoS cho mọi route (`backend/src/app.module.ts`). 3 route nhạy cảm override số cụ thể bằng `@Throttle({ default: { limit, ttl } })`: `POST /api/auth/login` (5/15 phút), `POST /api/auth/register` (3/giờ), `POST /api/sos` (5/giờ). Guard toàn cục là `UserThrottlerGuard` (`backend/src/common/guards/user-throttler.guard.ts`) — throttle theo **user.id** khi có Bearer token hợp lệ (bucket theo `/user` đúng như yêu cầu, không bị NAT/wifi chung IP đánh lừa), fallback về IP cho route công khai (login/register). Lưu ý kỹ thuật: guard này là `APP_GUARD` nên chạy TRƯỚC `JwtAuthGuard` cấp controller — `req.user` chưa được Passport gán lúc guard chạy, nên phải tự `jsonwebtoken.decode()` (không verify chữ ký, chỉ để bucket đúng user) lấy `sub` từ header thay vì đọc `req.user`. Đã build + `npm test` pass + boot thật (`node dist/main.js`) xác nhận `ThrottlerModule` init không lỗi trước khi tới bước kết nối DB.
- [x] **`.cursorrules` được viết đầy đủ ở Mục 4 nhưng KHÔNG tồn tại ở project root** — **Đã xử lý (2026-09-06), nhưng đổi vị trí file:** team dùng **VS Code**, không dùng Cursor IDE, nên `.cursorrules` (Cursor-only) không phải nơi phù hợp. Nội dung Mục 4 đã được chép ra `.github/copilot-instructions.md` — đây là file custom instructions mà VS Code (GitHub Copilot Chat) tự động đọc cho mọi request trong workspace. Nếu sau này có ai dùng Cursor IDE, copy cùng nội dung ra `.cursorrules` ở project root (Cursor không đọc `.github/copilot-instructions.md`).
- [x] **Quy tắc "3 lần huỷ trễ → tài khoản bị flag" (Mục 10) chưa implement.** — **Đã xử lý (2026-09-06).** Thêm cột `users.late_cancel_count` (INTEGER) và `users.is_flagged` (BOOLEAN) qua `gis/05-add-account-flag.sql` (⚠️ **cần tự chạy file này trên Supabase SQL Editor** — agent không tự chạy migration lên DB thật). `SosService.cancel()`: khi `penaltyApplied=true` → tăng `sos_requests.false_alarm_count` của chính request đó +1, VÀ tăng `users.late_cancel_count` +1, tự set `is_flagged=true` khi đạt ngưỡng 3 (xem `LATE_CANCEL_FLAG_THRESHOLD` trong `sos.service.ts`). **Quyết định có chủ đích: KHÔNG chặn** victim gửi SOS/đăng nhập khi đã bị flag — đây là app cứu hộ khẩn cấp, chặn tín hiệu SOS thật vì lịch sử huỷ trễ rủi ro hơn nhiều so với vài lần báo giả. Flag chỉ hiện cảnh báo: `PATCH /api/sos/:id/cancel` trả `accountFlagged` + message cảnh báo riêng, và `isFlagged`/`lateCancelCount` có sẵn trong `GET /api/auth/me` (vì `JwtStrategy.validate()` load full `User` entity) để frontend tự hiển thị banner cảnh báo cho victim/commander.
- [x] **`.env` không được validate lúc khởi động.** — **Đã xử lý (2026-09-06).** Thêm `backend/src/config/env.validation.ts` (Joi schema) + `validationSchema` vào `ConfigModule.forRoot()` (`app.module.ts`). Bắt buộc: `DATABASE_URL` (đúng định dạng URI `postgres(ql)://`), `JWT_SECRET`, `JWT_REFRESH_SECRET` (tối thiểu 16 ký tự) — thiếu hoặc sai định dạng → **crash ngay lúc boot** với message rõ biến nào sai, không đợi tới request đầu tiên. ESMS_* để optional (SMS chỉ là kênh dự phòng, không được chặn boot cả server). **Đã kiểm chứng thật:** chạy `node dist/main.js` với `DATABASE_URL` thật trong `.env` phát hiện luôn một bug có sẵn — connection string có ký tự `@` chưa được percent-encode trong password, phá cấu trúc URI (`ConfigModule.forRoot` báo lỗi ngay, không phải lỗi PostGIS/TypeORM mơ hồ như trước). **Cần xử lý:** tự sửa lại `DATABASE_URL` trong `backend/.env` (không commit) — encode `@` trong password thành `%40`, hoặc kiểm tra lại có bị dính thừa một đoạn `@...` không mong muốn khi copy từ Supabase.

### 15.2 Rule đã viết ra nhưng không được máy enforce
- [x] **`backend/eslint.config.mjs` tắt thẳng đúng rule CLAUDE.md cấm:** dòng `'@typescript-eslint/no-explicit-any': 'off'` mâu thuẫn trực tiếp với Mục 4 ("NEVER use 'any'"). — **Đã xử lý (2026-09-06).** Xoá override `no-explicit-any: 'off'` cùng 2 override khác đang hạ xuống `'warn'` (`no-floating-promises`, `no-unsafe-argument`) — cả 3 rule giờ chạy đúng mức mặc định `'error'` của `tseslint.configs.recommendedTypeChecked`, thêm 1 override hợp lệ: `no-unused-vars` với `argsIgnorePattern`/`varsIgnorePattern: '^_'` (quy ước biến bỏ qua có chủ đích, không phải nới lỏng rule bị cấm). Sửa 8 lỗi lint thật hiện ra: `jwt.strategy.ts` (`payload: any` → interface `JwtPayload` mới ở `backend/src/auth/jwt-payload.interface.ts`, dùng lại được cho các chỗ khác cần decode JWT); `auth.controller.ts` (`getMe(@Request() req: any)` → type `AuthenticatedRequest = ExpressRequest & { user: User }`, bỏ `async` thừa vì không có `await` nào trong thân hàm); `auth.controller.ts` + `auth.service.ts` (biến `passwordHash` destructure ra rồi không dùng → đổi tên `_passwordHash` theo quy ước ignore-pattern mới thêm); `main.ts` (`bootstrap()` thiếu `.catch()` → thêm `.catch(err => { console.error(...); process.exit(1); })`); `common/guards/user-throttler.guard.ts` (`getTracker(req: Record<string, any>)` → thu hẹp kiểu tham số về `TrackableRequest` có sẵn trong file, TypeScript cho phép nhờ bivariant method param checking). Đã kiểm chứng: `npm run lint` (0 lỗi), `npm test`, `npm run build` đều sạch sau khi sửa.
- [x] **Frontend không có ESLint** (không file cấu hình, không devDependency nào). — **Đã xử lý (2026-09-06).** Cài `eslint`, `@eslint/js`, `typescript-eslint`, `globals` (khớp version với `backend/package.json` để 2 workspace không lệch major) + `eslint-plugin-vue`. Thêm `frontend/eslint.config.js` (flat config): `eslint.configs.recommended` + `tseslint.configs.recommended` + `pluginVue.configs['flat/essential']`, override `no-explicit-any: 'error'` (Mục 4), `vue/component-api-style: [['script-setup']]` (chặn Options API — enforce máy, không chỉ văn bản), `vue/block-lang: { script: { lang: 'ts' } }` (chặn `<script>` thiếu `lang="ts"`). Thêm script `"lint": "eslint \"src/**/*.{ts,vue}\" --fix"` vào `frontend/package.json`. **Sự cố giữa chừng đã tự phát hiện và sửa:** lần thử đầu dùng `pluginVue.configs['flat/recommended']` (bao gồm cả lớp rule "strongly-recommended" thuần định dạng — xuống dòng attribute, tự thêm self-closing...). Chạy `--fix` trên toàn bộ `src/` đã viết đè hơn chục file `.vue` bằng định dạng khác hẳn, kể cả những file đang có sửa dở dang chưa commit từ trước (không phải do phiên này gây ra) — rất suýt làm loãng diff thật của người dùng vào một đống format lại vô nghĩa. Đã phát hiện qua `git status` (nhiều file hiện `M` hơn hẳn danh sách ban đầu), đối chiếu bằng `git diff -w` để tách phần nội dung thật khỏi phần thuần xuống dòng, viết tay lại đúng phần nội dung thật theo style một dòng cũ của file, sau đó **đổi sang `flat/essential`** (chỉ rule bắt lỗi thật, không có rule định dạng) — dự án frontend chưa có Prettier nên không nên để một plugin lint tự áp phong cách riêng lên toàn bộ code cũ. Đã xác nhận lại: `npx eslint` (không `--fix`, đúng như CI chạy) và `npm run lint` (có `--fix`, dùng khi dev) đều không còn đổi file nào ngoài ý muốn. **Kết quả kiểm chứng:** codebase hiện tại sạch 100% theo `flat/essential` + các rule Mục 4 — đã test bằng 1 file `.vue` tạm chèn `const x: any = 1` → ESLint bắt đúng lỗi `no-explicit-any`, rồi xoá file tạm, để chắc chắn rule thật sự chạy chứ không phải config no-op im lặng. Đã chạy lại `npm ci` sạch (xoá `node_modules`) + lint + `npm test` + `npm run build` để xác nhận không có dependency nào xung đột.
- [x] **Không có CI** (`.github/workflows/` không tồn tại ở project). — **Đã xử lý (2026-09-06).** Thêm `.github/workflows/ci.yml`: 2 job song song `backend` và `frontend` (mỗi job: `actions/checkout` → `actions/setup-node@v4` Node 20 kèm cache npm theo đúng `package-lock.json` của từng workspace → `npm ci` → eslint → `npm test` → `npm run build`), trigger trên `push`/`pull_request` nhắm nhánh `main`. **Lưu ý kỹ thuật có chủ đích:** CI gọi thẳng `npx eslint ...` (không dùng script `"lint"` có sẵn `--fix`) — CI phải BÁO ĐỎ khi có lỗi lint chưa sửa, không được tự `--fix` rồi báo xanh giả. Đã mô phỏng đúng từng bước CI cục bộ cho cả 2 workspace (`rm -rf node_modules && npm ci` rồi chạy đúng lệnh lint/test/build không `--fix`) — tất cả pass sạch trước khi tin file workflow này đúng.
- [x] **Backend chỉ có 1 file test mặc định do Nest scaffold sinh ra** — 0 test cho `SosService`, `RolesGuard`, `AuthService`. — **Đã xử lý (2026-09-06)**, chỉ phần backend. Thêm 3 file test dùng **hand-rolled fakes** (tự tạo object giả implement đúng phần interface được gọi, ép kiểu qua `as unknown as X` — không dùng `Test.createTestingModule` vì cả 3 class chỉ cần constructor injection thuần, không cần DI container thật): `auth/auth.service.spec.ts` (register trả token + user không lộ `passwordHash`; login đúng/sai mật khẩu/không tồn tại/tài khoản bị khoá — mock `bcrypt.compare` qua `jest.mock('bcrypt')`); `auth/guards/roles.guard.spec.ts` (route không yêu cầu role nào → luôn qua; role hợp lệ → qua; role sai hoặc thiếu `request.user` → `ForbiddenException`); `sos/sos.service.spec.ts` — trọng tâm là **state machine trạng thái SOS**: `cancel()` (không tìm thấy/không phải chủ SOS/SOS đã kết thúc/huỷ trước hạn không phạt/huỷ sau hạn tăng `late_cancel_count` và có thể set `is_flagged`), `assign()` (SOS không tồn tại/không ở trạng thái `pending`/đội không tồn tại/đội không `available`/thành công kèm emit socket đúng ward), `updateStatus()` (SOS không tồn tại/chưa được phân công đội/rescuer không phải leader của đội/chuyển trạng thái nhảy bước bị chặn/`assigned→in_progress` hợp lệ không giải phóng đội/`arrived→resolved` hợp lệ có giải phóng đội về `available`). Tổng 26 test, tất cả pass ngay từ lần chạy đầu (`npm test`), không phải sửa lại implementation. **Còn nợ, CHƯA xử lý:** phần frontend nêu trong dòng gốc — `RescuerView`/`DashboardView`/`useLeafletMap` vẫn chưa có test, giữ nguyên hiện trạng.

### 15.3 Tài liệu lệch code thực tế
- [x] **Mục 7 liệt kê `POST /api/auth/refresh` như route đã có** — thực tế **chưa implement** (`auth.controller.ts` không có route này; `docs/api-contract.md` ghi rõ và dặn **đừng** code silent-refresh). Nên sửa Mục 7 thành `POST /api/auth/refresh — ⚠️ CHƯA CÓ, xem docs/api-contract.md` để agent sau này khỏi tưởng đã tồn tại mà gọi vào. — **Hết lệch (kiểm lại 2026-10-02):** route đã có ở BE (commit `5d845c2`, xem 15.9), Mục 7 giờ đúng. FE vẫn chưa gọi — xem 15.22.
- [x] **Mục 5 (cấu trúc thư mục frontend) không khớp thực tế đã triển khai** — ví dụ dự án dùng `stores/mapData.ts`/`toast.ts`/`offlineQueue.ts`/`auth.store.ts` thay vì `sos.store.ts`/`map.store.ts`; không có `AuthView.vue` (dùng `AuthModal.vue` dạng modal); `SosTypeSelector.vue`/`SosMarker.vue`/`RescuerMarker.vue` không tồn tại làm file riêng (logic đã gộp vào nơi khác). Nếu team chấp nhận hướng đi thực tế, cập nhật lại Mục 5 — giữ bản cũ sẽ khiến agent liên tục cố tạo file trùng chức năng. — **Hết lệch (2026-10-15):** Mục 5 viết lại theo code thật (nhánh `docs/khop-srs-tai-lieu`).
- [x] **`gis/queries.sql` (nhắc ở Mục 2 và Mục 5) không tồn tại** — file thật là `gis/04-create-rescue-teams.sql`. Cập nhật lại đường dẫn trong tài liệu hoặc tạo đúng file `queries.sql` như mô tả. — **Hết lệch (2026-10-15):** Mục 2/5/11 sửa: SQL PostGIS viết thẳng trong `*.service.ts`, `gis/` chỉ chứa migration.

### 15.4 Bug thật đã sửa — lệch giữa rule Mục 4 và hành vi mong muốn
- [x] **Đăng nhập xong reload trang (F5) là bị đăng xuất ngay lập tức.** — **Đã xử lý (2026-09-06).** Nguyên nhân: `frontend/src/stores/auth.store.ts` trước đó chỉ giữ `accessToken`/`refreshToken`/`user` trong biến Pinia ở RAM — comment cũ trong file còn ghi rõ chủ đích "mất khi tải lại trang", vì Mục 4 (VUE 3 RULES → BANNED) cấm `any localStorage usage (not supported in artifacts)`. Rule đó copy nguyên từ cursorrules template cho ngữ cảnh Claude Artifacts (sandbox không có `localStorage`) — **không áp dụng cho web app thật deploy Vercel/Render này**, áp y nguyên gây ra đúng bug trên. **Hướng "đúng chuẩn" lâu dài** (chưa làm, xem ghi chú dưới) là refreshToken nằm trong cookie `httpOnly + Secure + SameSite` + endpoint `POST /api/auth/refresh` thật ở BE (JS không đụng vào refreshToken được → an toàn hơn trước XSS) — nhưng route đó hiện **không tồn tại** và `docs/api-contract.md` Mục 1 dặn rõ đừng code silent-refresh, nên chưa đủ điều kiện làm ngay. **Fix tạm đã áp dụng:** lưu phiên vào `sessionStorage` (không phải `localStorage` — tự xoá khi đóng tab/trình duyệt, giảm thời gian sống token nếu dính XSS so với localStorage) trong `auth.store.ts`, khôi phục đồng bộ lúc store khởi tạo (nên `router.beforeEach` ở `router/index.ts` thấy đúng `isLoggedIn` ngay từ lần điều hướng đầu), và gọi `useAuthStore().fetchMe()` một lần ở `main.ts` lúc boot để xác thực lại token khôi phục — token hết hạn/sai sẽ bị interceptor 401 có sẵn trong `services/http.ts` tự `logout()` sạch, không cần thêm logic riêng. Đã kiểm chứng: `vue-tsc --noEmit`, `eslint`, `npm run build` đều sạch. **Còn nợ nếu có thời gian:** nâng cấp lên cookie httpOnly + `/api/auth/refresh` thật thay vì sessionStorage — cần sửa `auth.controller.ts`/`auth.service.ts` (set cookie), `main.ts` BE (`cookie-parser`, `CORS credentials:true`), và cập nhật lại đoạn cấm silent-refresh trong `docs/api-contract.md`.
- [x] **Mục 4 (VUE 3 RULES → BANNED) vẫn còn ghi `any localStorage usage (not supported in artifacts)` y nguyên** — dòng audit trên đã giải thích rule này sai ngữ cảnh, nhưng bản thân Mục 4 chưa được sửa lại. Nếu team đồng ý sessionStorage/localStorage được phép dùng có chọn lọc cho việc lưu phiên đăng nhập (không phải PII khác), nên sửa lại rule ở Mục 4 thành dạng rõ ràng hơn (VD: "không lưu password/PII vào Web Storage; token phiên đăng nhập được phép dùng sessionStorage") thay vì cấm tuyệt đối — giữ nguyên như cũ sẽ khiến agent sau này đọc Mục 4 rồi tưởng nhầm `auth.store.ts` đang vi phạm rule. — **Hết lệch (2026-10-15):** Mục 4 + `.github/copilot-instructions.md` đổi thành: cấm lưu mật khẩu/PII; cho phép token phiên ở sessionStorage và tuỳ chọn giao diện qua `utils/khoLuuTru.ts`.
- [x] **Marker/thẻ theo dõi SOS của victim biến mất sau F5 dù bản ghi vẫn còn nguyên trong `sos_requests`.** — **Đã xử lý (2026-09-06).** Cùng họ bug với 2 dòng audit trên (state chỉ sống trong RAM), nhưng nặng hơn: `useSos.ts` → `activeSos` mất sau F5 là do thiếu API để hỏi lại, không chỉ thiếu chỗ lưu — `GET /api/sos` chặn role `victim` (`403`, xem `docs/api-contract.md` Mục 2), còn `GET /api/sos/:id` cần biết trước `id`, đúng cái bị mất lúc reload. Nên phải sửa **cả BE lẫn FE**: (1) BE thêm `GET /api/sos/mine/active` (role `victim`) ở `sos.controller.ts`/`sos.service.ts` — trả SOS chưa kết thúc (`status NOT IN ('resolved','cancelled','false_alarm')`) mới nhất của chính victim gọi, kèm timeline, cùng shape `GET /api/sos/:id` (2 route dùng chung `SOS_DETAIL_SELECT` + `attachTimeline()` để khỏi lặp SQL). Route đặt **trước** `@Get(':id')` trong controller cho an toàn dù về mặt kỹ thuật path 2 đoạn `mine/active` không khớp pattern `:id` 1 đoạn nên thứ tự khai báo không bắt buộc ở đây. **Cố ý phá 1 quy ước chung:** endpoint này trả `data: null` khi không có SOS active — khác quy ước "data không bao giờ null khi success:true" ở `docs/api-contract.md` Mục 0 — vì đây là kết quả hợp lệ (giống "get current cart" rỗng), ép về `404` sẽ khiến interceptor `http.ts` phía FE hiện toast lỗi cho một trạng thái bình thường; đã ghi rõ ngoại lệ này vào `docs/api-contract.md`. (2) FE: `sosService.ts` thêm `xemSosDangHoatDongCuaToi()`, `useSos.ts` thêm `khoiPhucSosDangHoatDong()` (bỏ qua nếu đã có `activeSos` để không ghi đè state mới hơn trong cùng phiên), gọi từ `MapView.vue` `onMounted` — chỉ khi `laVictim` — **trước** đoạn áp lại marker sẵn có, để marker vẽ đúng ngay từ đầu. Đã kiểm chứng: BE thêm 2 test cho `findMyActive` (`sos.service.spec.ts`, tổng 28 test pass), `npm run build`/`eslint` BE sạch; FE `vue-tsc --noEmit`/`eslint`/`npm run build` sạch. **Case 2 (thẻ theo dõi cho SOS queued offline) — Đã xử lý (2026-09-06).** `stores/offlineQueue.ts` thêm `laySosDangChoGuiGanNhat()` (đọc IndexedDB, trả item mới nhất theo `taoLuc`); `MapView.vue onMounted` gọi hàm này ngay sau `khoiPhucSosDangHoatDong()` — CHỈ khi server báo không có SOS active nào (`!sos.activeSos.value`), tránh ghi đè nếu SOS đã thật sự tồn tại trên server. Sửa kèm 1 bug đúng lúc động vào: `useSos.ts` → `datSosChoGui()` trước đó luôn tính `cancelDeadline = now + 3 phút` bất kể gọi lúc nào — nếu dùng để KHÔI PHỤC (không phải lần lưu đầu), gọi lại sau khi đã trôi qua vài phút sẽ vô tình cấp thêm 3 phút miễn phạt mới, sai với hạn huỷ thật tính từ lúc gửi ban đầu. Thêm tham số `taoLuc` optional (mặc định `now` — giữ nguyên hành vi ở lần gọi gốc trong `MapView.vue xacNhanGuiSos`), khi khôi phục truyền đúng `taoLuc` gốc từ `QueuedSos` (đã có sẵn field này). Đã kiểm chứng: thêm 2 test (`useSos.spec.ts` — tổng 10 test FE pass), `vue-tsc --noEmit`/`eslint`/`npm run build` sạch.

**Bug liên quan phát hiện thêm lúc sửa Case 2 — Đã xử lý (2026-09-06).** `offlineQueueStore.khoiTao()` trước đây chỉ tự gửi hàng đợi khi bắt được sự kiện DOM `'online'` — nếu victim đóng hẳn tab lúc mất mạng rồi mở lại app khi ĐÃ có mạng sẵn (không có pha chuyển offline→online nào xảy ra trong phiên mới), hàng đợi im lặng nằm yên trong IndexedDB vô thời hạn tới lần mất-rồi-có-mạng kế tiếp. Đã tách phần xử lý ra hàm `guiLaiHangDoiNeuCoMang()` dùng chung cho cả 2 chỗ, và gọi ngay 1 lần lúc `khoiTao()` chạy nếu `navigator.onLine` đã `true` sẵn — không chỉ đăng ký chờ event nữa. `xuLyHangDoiKhiCoMang()`/`xuLyHangDoiSosKhiCoMang()` đã tự return sớm nếu hàng đợi rỗng nên gọi thừa lúc không có gì để gửi vô hại. Đã kiểm chứng: `vue-tsc --noEmit`/`eslint`/`npm run build`/`npm test` (10 test FE) đều sạch.

### 15.4.1 Bug thật đã sửa — toast trùng/sai khi đăng nhập bị rate-limit
- [x] **Bị chặn 429 (too many requests) lúc đăng nhập nhưng vẫn hiện thêm toast "Sai số điện thoại hoặc mật khẩu".** — **Đã xử lý (2026-09-06).** `AuthModal.vue dangNhap()` có `catch` bắt MỌI lỗi rồi luôn hiện cứng 1 câu "Sai số điện thoại hoặc mật khẩu" bất kể lỗi thật là gì — trong khi interceptor toàn cục `http.ts` đã tự hiện đúng toast theo status thật (401 sai mật khẩu, 429 rate-limit, mất mạng...) rồi. Vì `toastStore` xếp hàng đợi (không đè lên nhau, cố ý để không mất toast khi dồn dập — xem `stores/toast.ts`), user thấy CẢ 2 toast nối tiếp: toast đúng (429) rồi tới toast sai/thừa (401 giả). **Fix:** không phải thêm `if (status === 401)` vào component (dạy component đọc HTTP status là band-aid, lặp lại kiến thức đã có sẵn ở `http.ts`) — mà xoá hẳn toast cứng đó, để `catch {}` rỗng kèm comment, đúng quy ước ĐÃ CÓ SẴN ở mọi nơi khác gọi API trong codebase (`RescuerView.vue`, `DashboardView.vue`, `MapView.vue`, `stores/mapData.ts` đều dùng pattern này). `AuthModal.vue` là chỗ DUY NHẤT lệch quy ước, giờ đã khớp lại. Đã kiểm chứng: `eslint`, `npm run build` sạch.

### 15.5 Vận hành
- [x] **Chưa có health-check endpoint** (`GET /api/health`). — **Đã xử lý (2026-10-05)**, xem Mục 15.15. Deploy lên Render.com (Mục 2) mà thiếu endpoint này thì platform không có cách xác định server còn sống hay đã treo để tự restart.
- [x] **`frontend/.env` bị root `.gitignore` (`**/.env`) chặn**, trong khi comment ở `frontend/.gitignore` khẳng định ngược lại ("không phải secret, commit để cả nhóm dùng chung cấu hình chuẩn"). Hai file `.gitignore` đang mâu thuẫn — cần thêm exception `!frontend/.env` ở root hoặc sửa lại comment sai. — **Hết lệch (2026-10-15):** giữ `frontend/.env` bị ignore (mỗi máy khác nhau), sửa comment sai trong `frontend/.gitignore`; cấu hình chung ở `frontend/.env.example`.
- [ ] **Trước khi coi một phiên làm việc là "xong": luôn chạy `git status` ở cả `backend/` và `frontend/`.** Từng xảy ra thật: toàn bộ `frontend/` chưa commit lần nào dù đã có nhiều tính năng hoàn chỉnh — dễ mất việc nếu máy hỏng/branch bị xoá nhầm.

### 15.6 Audit senior 2026-09-06 — bảo mật + an toàn nghiệp vụ (rà độc lập với 15.1-15.5)

> Rà theo góc nhìn "senior review", không chỉ đối chiếu tài liệu-code như các mục trên — tìm lỗ hổng bảo mật thật (khai thác được) và lỗi an toàn nghiệp vụ (ảnh hưởng trực tiếp tới việc điều phối cứu hộ thật), không phải chỉ style/lint.

**P0 — nghiêm trọng, đã xử lý:**
- [x] **Leo thang đặc quyền qua `POST /api/auth/register`.** — **Đã xử lý (2026-09-06).** Trước đây `RegisterDto.role` cho client tự chọn `victim|rescuer|commander` tự do — ai gọi thẳng API (không qua UI, frontend luôn hardcode `role:'victim'`) cũng tự phong mình làm `commander` được, xem toàn bộ PII nạn nhân (tên/SĐT/GPS) toàn tỉnh + tự `PATCH /assign` phân công đội cho SOS thật; tự phong `rescuer` nhẹ hơn (không điều khiển được `rescue_teams` thật vì `leader_id` cố định từ SQL seed) nhưng vẫn đọc được PII nạn nhân trong `wardCode` tự khai. Đúng loại OWASP #1 Broken Access Control. **Fix:** xoá hẳn field `role` khỏi `RegisterDto` (`auth/dto/register.dto.ts`) — nhờ `forbidNonWhitelisted: true` sẵn có ở `main.ts`, gửi kèm `role` trong body giờ bị từ chối thẳng `400` thay vì âm thầm bỏ qua; `UsersService.create()` ép cứng `role: 'victim'` không đọc từ DTO nữa. **Hệ quả cần xử lý:** 3 tài khoản demo (Mục 12) trước đây được tạo bằng chính đường register-với-role-tự-do này — giờ route đó chỉ tạo được `victim`, nên thêm `gis/06-seed-demo-users.sql` (INSERT trực tiếp `users` với password đã bcrypt cost=12 sẵn, verify bằng `compareSync` trước khi ghi vào file) để thay thế bước đó — **cần tự chạy** trên Supabase SQL Editor (agent không tự chạy migration lên DB thật), chạy TRƯỚC `04-create-rescue-teams.sql` (04 cần sẵn user `0900000002`). Đã kiểm chứng: thêm `users/users.service.spec.ts` (test "leo thang" bằng payload cast tay có `role:'commander'` → vẫn ra `victim`), tổng 33 test BE pass, `npm run build`/`eslint` sạch.
- [x] **GPS lỗi/bị từ chối quyền → âm thầm gửi toạ độ giả (tâm tỉnh) mà không báo ai.** — **Đã xử lý (2026-09-06).** `MapView.vue layViTriHienTai()` trước đây fallback về `{lat:11.94,lng:108.44}` khi `navigator.geolocation` lỗi/timeout/bị từ chối, trong khi dialog xác nhận vẫn khẳng định "vị trí hiện tại của bạn sẽ được gửi" (`SosConfirmDialog.vue`) — nạn nhân, rescuer, commander không ai biết vị trí đã gửi là bịa, đội có thể bị điều tới sai chỗ giữa 1 tình huống khẩn cấp thật. **Fix xuyên suốt cả 2 tầng:** (1) FE: `layViTriHienTai()` trả thêm cờ `uocLuong: boolean`; khi `true`, hiện toast cảnh báo victim NGAY trước khi gửi ("không xác định được vị trí GPS chính xác..."); cờ này (đổi tên `locationEstimated` khi qua API) được truyền xuyên suốt: `useSos.ts` (`ActiveSos.locationEstimated`, `guiYeuCauSos`/`datSosChoGui`/`ghiNhanKetQuaThatTuHangDoi`/`khoiPhucSosDangHoatDong`), `types/offline.ts` (`QueuedSos.locationEstimated` — giữ nguyên qua hàng đợi offline nếu vừa mất mạng vừa mất GPS), hiện badge cảnh báo "⚠️ Vị trí ước tính" ở `SosTrackerPanel.vue` (cho victim), `RescuerView.vue` + `DashboardView.vue` (cho rescuer/commander, kể cả trong modal phân công đội — nơi quan trọng nhất vì đội gần nhất được tính theo đúng toạ độ có thể sai này). (2) BE: cột mới `sos_requests.location_estimated BOOLEAN DEFAULT false` (`gis/07-add-location-estimated.sql`, **cần tự chạy** trên Supabase), `CreateSosDto.locationEstimated` optional (mặc định `false` nếu client cũ không gửi), lan qua `SosService.create()`/`findAll()`/`SOS_DETAIL_SELECT` (dùng chung cho `findById`/`findMyActive`), và `SosNewPayload` (cả 2 file mirror `backend/src/common/socket-events.types.ts` + `frontend/src/shared/socket-events.types.ts` — PHẢI sửa đồng bộ cả 2, xem comment đầu file mirror). Đã kiểm chứng: thêm test cho `SosService.create()` (2 case: có/không `locationEstimated`) + test `useSos.ts` (lưu đúng cờ khi gửi thật lẫn khi khôi phục từ hàng đợi offline) — 33 test BE + 11 test FE pass, build/lint cả 2 sạch.

**P1 — cao, đã xử lý:**
- [x] **"Tự động phân công đội gần nhất" ở Mục 10 bước 4 chưa từng được code.** — **Đã xử lý (2026-09-06).** Chọn hướng (a): code auto-assign thật thay vì sửa docs, vì hạ tầng `GisService.findNearestTeams()` đã có sẵn và đây đúng là hành vi mong muốn cho app cứu hộ (giảm phụ thuộc vào có người trực dashboard). `SosService.create()` giờ gọi `findNearestTeams(lat, lng, 10000, 1)` ngay sau INSERT — có đội `available` trong 10km thì tự UPDATE `sos_requests.status='assigned'` + `rescue_teams.status='busy'` + ghi `sos_timeline` (action `'assigned'`, `actor_id`=victim vì bảng không có khái niệm actor "hệ thống", `note` phân biệt rõ là tự động) + emit thêm `sos:updated` (ngoài `sos:new` như cũ) để rescuer đội đó nhận nhiệm vụ qua đúng listener `onSosUpdated` đã có sẵn ở `RescuerView.vue` — **không cần sửa gì ở frontend**. Không tìm thấy đội nào → giữ nguyên `'pending'`, luồng phân công tay qua `PATCH /:id/assign` không đổi. Cần `GisModule` export `GisService` + `SosModule` import `GisModule` (không có vòng phụ thuộc — đã boot thật `node dist/main.js` xác nhận DI graph resolve sạch, route `/api/sos/mine/active` vẫn map đúng trước `:id`). Đã kiểm chứng: thêm 2 test (`sos.service.spec.ts` — có đội/không có đội), tổng 35 test BE pass, `npm run build`/`eslint` sạch, `docs/api-contract.md` Mục 2 cập nhật mô tả hành vi mới.
- [x] **`docs/api-contract.md` Mục 6 vẫn ghi "`false_alarm_count`/auto-flag CHƯA cập nhật" và "rate limit CHƯA implement"** — **Đã xử lý (2026-09-06).** Cả 2 dòng đều lỗi thời (đã làm xong từ trước, xem Mục 15.1) — xoá khỏi Mục 6, thêm dòng "đã sửa khỏi danh sách" liệt kê rõ 3 việc từng ghi nhầm là chưa làm (rate limit, false_alarm_count/auto-flag, và giờ thêm auto-assign). Tiện thể sửa luôn ví dụ response `PATCH /:id/cancel` ở Mục 2 (thiếu field `accountFlagged` trong JSON mẫu — response thật đã trả từ 2026-09-06).

**P2 — trung bình, CHƯA xử lý (biết để không mất thời gian sau này):**
- [x] **Mục 8 liệt kê 3 socket event client→server (`sos:victim-cancel`, `commander:assign-team`, `rescuer:update-status`) không tồn tại trong `sos.gateway.ts`** — chỉ có `team:update-location` là thật, 3 việc kia frontend đúng khi dùng REST thay thế. Tài liệu vẽ ra mô hình chưa từng được xây, agent sau đọc Mục 8 dễ tưởng lầm. — **Hết lệch (2026-10-15):** Mục 8 viết lại: ghi rõ 3 event đó không có handler, chỉ `team:update-location` có (FE không dùng), và phòng `sos:{id}` hiện không ai join.
- [x] **`GET /api/gis/sos-heatmap` có sẵn ở BE + khai báo URL ở FE (`config.ts`) nhưng không nơi nào gọi** — `DashboardView.vue` chưa có heatmap. Kể cả nối dây xong, SQL `GROUP BY location` (toạ độ tuyệt đối) thay vì gom theo vùng/ward khiến `incident_count` gần như luôn = 1 (GPS hiếm khi trùng y hệt) — cần sửa cách gom nhóm trước khi tính năng này có ý nghĩa. — **Đã nối dây (2026-09-28, xem Mục 15.20).** Đính chính nhận định "cần sửa gom nhóm trước khi có ý nghĩa": `leaflet.heat` tự cộng dồn các điểm nằm gần nhau khi vẽ, nên nhiều SOS mỗi điểm trọng số 1 vẫn ra đúng vùng dày/thưa — `incident_count = 1` không làm bản đồ nhiệt sai, chỉ là SQL không gộp được bớt số dòng. **Không sửa SQL backend** (không cần cho tính năng chạy đúng; nếu sau này dữ liệu lớn làm response nặng thì mới gom theo lưới, VD `ST_SnapToGrid`). **Cập nhật khi merge với main (2026-10-15):** backend main đã đổi SQL sang gom theo XÃ (toạ độ trung bình + `ward_name`, PR #4) — bản đồ nhiệt giờ có độ mịn cấp xã; `layHeatmapSos` dùng chung `layThongKeSosTheoXa`.
- [x] **`CreateSosDto.imageUrl` chỉ `@IsString()`, không `@IsUrl()`** — chấp nhận cả chuỗi `javascript:...`. Chưa ai render field này ra `<a>`/`<img>` nên chưa khai thác được, nhưng nên siết trước khi có UI "xem ảnh" cho rescuer/commander. — **Đã xử lý (2026-09-28, Mục 15.21):** `@IsUrl({ protocols: ['https'], require_protocol: true })` + `@MaxLength(500)`, có `create-sos.dto.spec.ts`.
- [x] **`accountFlagged` backend trả từ lâu nhưng frontend bỏ qua hoàn toàn.** — **Đã xử lý (2026-09-06).** `types/index.ts` → `CancelSosResult` thêm field `accountFlagged: boolean`; `MapView.vue xacNhanHuySos()` hiện thêm 1 toast cảnh báo riêng khi `result.accountFlagged === true` (tận dụng `toastStore` đã có hàng đợi từ trước — gọi `showToast()` 2 lần liên tiếp không mất toast nào). `useSos.ts huyYeuCauSos()` không cần sửa vì đã trả nguyên `result` từ server, không transform field nào — `accountFlagged` tự lan qua sẵn. Đã kiểm chứng: `vue-tsc --noEmit`/`eslint`/`npm run build`/`npm test` (11 test FE) đều sạch.

### 15.7 Audit 2026-09-08 — bản đồ trắng khi zoom (phần tile: đã sửa #1/#2/#3/#5, #4 còn mở — cập nhật 2026-10-02)

> **Cập nhật 2026-10-02 (chỉ đọc code, chưa đo lại):** tiêu đề cũ "CHƯA sửa" đã lỗi thời. Trạng thái từng bước ở bảng "Kịch bản sửa" bên dưới. Phần mô tả nguyên nhân giữ nguyên làm lịch sử — các điểm 2/4 và đoạn "phát hiện kèm theo" về `lamdong-wards.geojson` mô tả code **trước khi sửa**.

> Triệu chứng người dùng báo: *"mỗi khi zoom map để xem chi tiết đều bị nền trắng che mất"*. Điều tra bằng Chrome headless + CDP trên `/map` (đo thật, không đọc code suy đoán).
>
> ⚠️ **ĐỌC KÈM MỤC 15.8.** Sau khi viết mục này, người dùng làm rõ triệu chứng thật của họ là **"vỡ hình + lag khi zoom in, zoom out hết cỡ mới hết"** — một bug KHÁC, nguyên nhân khác, **đã sửa xong ở Mục 15.8**. Phần tile/service worker ghi dưới đây vẫn **chưa sửa** và vẫn đúng: nó là một lỗ hổng thật, chỉ là không phải cái người dùng đang gặp.

**Vùng "trắng" đó là gì:** nền của chính bản đồ lộ ra ở nơi ảnh tile không có — `.leaflet-container{ background:#eae3d0 }` ([`frontend/src/assets/map-style.css`](frontend/src/assets/map-style.css) dòng 51). Chặn mạng tới OSM rồi chụp lại `/map` cho ra **đúng** màu be trong ảnh báo lỗi, chỉ còn ranh giới đỏ (vector, không cần tile) vẽ đè lên. Không element nào khác trong `src/` tô màu này ở kích thước lớn.

**⛔ ĐÃ LOẠI TRỪ BẰNG SỐ ĐO — đừng điều tra lại 3 hướng này:**
- **KHÔNG phải lỗi CSS/layout.** Đo ở mọi mức zoom (viewport 1366×768): `containerClientWidth/Height` luôn = 1366×768 = kích thước thật, lưới tile phủ kín container, **`uncoveredPct: 0`** ở tất cả các bước. Triệu chứng nằm ở CSS nhưng nguyên nhân thì không — `map-style.css` vô can.
- **KHÔNG phải thiếu `invalidateSize()`.** Đúng là toàn bộ codebase không gọi hàm này ở đâu (`grep` ra 0 kết quả) và trông rất khả nghi, nhưng số đo ở trên đã bác bỏ. Đừng thêm "cho chắc" — sẽ để lại một dòng không ai dám xoá vì không ai biết nó chữa gì.
- **`#map{ padding-top:96px }` là no-op với Leaflet**, không tạo khoảng hở: pane Leaflet là `position:absolute` nên neo vào *padding box* (bỏ qua padding), và `clientHeight` cũng đã tính cả padding.

**Nguyên nhân gốc: tile không về được, và app không có gì xử lý ca đó.** 4 điểm trong [`frontend/vite.config.ts`](frontend/vite.config.ts) + [`useLeafletMap.ts`](frontend/src/composables/useLeafletMap.ts), cả 4 đều chỉ phát tác khi zoom sâu (lúc đó mọi tile đều cache-miss):
1. **100% tile đi qua service worker** — đo được `tileReqFromSW: 168`, `tileReqFromPage: 0`. SW chạy cả trong `npm run dev` vì `devOptions: { enabled: true }`.
2. **`handler: 'NetworkFirst'` không có `networkTimeoutSeconds`** → mỗi tile *bắt buộc* chờ trọn một vòng mạng tới OSM trước khi được vẽ, kể cả khi tile đó đã nằm sẵn trong cache `osm-tiles`. Mạng chậm → SW chờ vô thời hạn → Leaflet để trống → be. Comment trong file tự tố cáo lập luận sai: *"bản đồ luôn cần mới nhất khi có mạng"* — đúng với **dữ liệu** (vị trí SOS, trạng thái đội), sai với **ảnh nền raster** (OSM đổi theo đơn vị tháng, tile địa chỉ hoá bằng `z/x/y`, gần như bất biến).
3. **`a/b/c.tile.openstreetmap.org` là server cộng đồng miễn phí, không SLA**, Tile Usage Policy cho phép họ chặn bất cứ lúc nào không báo trước; zoom liên tục qua nhiều bậc trên bản đồ 123 xã/phường đúng là pattern bị throttle (429/418).
4. **`cacheableResponse: { statuses: [0, 200] }` là guard vô hiệu** — ảnh Leaflet là request `no-cors` nên SW chỉ thấy `opaque, status 0`, **không phân biệt được PNG thật với trang lỗi 429** và sẽ cache trang lỗi như một tile hợp lệ (giữ 30 ngày). Sửa `statuses` là vô ích; phải bật `crossOrigin` trên `L.tileLayer` để request thành CORS thật thì SW mới thấy status thật.

**Phát hiện kèm theo (kiểm chứng từ `node_modules/workbox-build`):** file ranh giới **đang thực sự dùng** — `public/data/lamdong-wards.geojson`, **9.66 MB, ~510k điểm** — **không được SW cache ở bất kỳ đâu**, trong khi file fallback gần như không dùng thì lại có `StaleWhileRevalidate`. Cache đang cấu hình cho đúng cái file sai:
- `runtimeCaching` urlPattern là `/\/lamdong_tinh\.geojson$/` → **không khớp** `lamdong-wards.geojson`.
- `globPatterns` mặc định = `["**/*.{js,wasm,css,html}"]` → `.geojson` không được precache.
- `maximumFileSizeToCacheInBytes` mặc định = `2097152` (2 MB) → file 9.66 MB bị loại kể cả nếu pattern có khớp.

→ **Câu chuyện offline của PWA hiện là hư cấu:** app có hàng đợi SOS offline (IndexedDB) + badge "sẽ tự gửi khi có mạng", nhưng thứ rescuer cần nhất khi ở vùng lũ mất sóng — bản đồ — thì có 200 tile `NetworkFirst` và lớp ranh giới không cache byte nào. Cắt mạng là mất sạch nền lẫn ranh giới. Đây là bất nhất kiến trúc, không phải bug lẻ.

**Ngoài ra, `preferCanvas:true` + 510k điểm làm treo main thread mỗi lần zoom** — đo `longtask`: **601ms / 684ms / 381ms / 178ms / 187ms** cho 5 bậc zoom liên tiếp. Không đủ gây màn trắng, nhưng cộng vào đúng lúc tile đang chờ thì cảm giác "đứng hình" rõ hơn. Vấn đề là 510k điểm, **không phải renderer** — đừng tắt `preferCanvas`, canvas là lựa chọn đúng ở mật độ này.

**⚠️ Vì sao phải sửa, không phải chuyện thẩm mỹ:** vùng be trống **đọc ra thành "khu vực này không có gì"**, trong khi sự thật là "nền bản đồ không tải được" — với commander đang điều phối, hai thứ đó dẫn tới hai quyết định khác nhau. Đây **cùng một họ lỗi** với P0 GPS ở Mục 15.6 (hệ thống thất bại im lặng, người dùng không có cách nào biết). PR nào sửa mục này mà chỉ đổi config cache, không làm lỗi trở nên trung thực → **request changes**.

**Kịch bản sửa — trạng thái cũ: mục 3 đã làm (xem 15.8), 1/2/4/5 CHƯA làm.**

**Trạng thái kiểm lại 2026-10-02** — lệnh: `cat frontend/vite.config.ts`, `grep -n "crossOrigin\|LopTileNen" frontend/src/utils/tileLayer.ts`, `grep -rn "Không tải được nền" frontend/src`, `grep -n "OFFLINE_TILE\|TILE_URL" frontend/src/constants/tileProvider.ts`:
- [x] **#1** — `vite.config.ts` giữ `NetworkFirst` + `networkTimeoutSeconds: 3` + `cacheableResponse: { statuses: [200] }`; `utils/tileLayer.ts` (`LopTileNen`) đặt `img.crossOrigin = 'anonymous'` trên từng tile. Kèm theo: tile lỗi tự lùi về tile cha tối đa 4 mức (Mục 15.12).
- [x] **#2** — `useLeafletMap.ts`/`RescueMap.vue` đếm `tileerror` theo đợt (`loading`→`load`); `MapView.vue`, `DashboardView.vue`, `RescuerView.vue` hiện toast *"Không tải được nền bản đồ — vị trí các marker vẫn chính xác"*. Dạng toast, không phải banner cố định như đề xuất.
- [x] **#3** — xong ở 15.8; `runtimeCaching` giờ khớp cả `lamdong-wards.geojson` lẫn `lamdong_tinh.geojson` (`StaleWhileRevalidate`).
- [ ] **#4** — CHƯA. Đã đổi từ `tile.openstreetmap.org` sang `tile.openstreetmap.fr/hot` (Mục 15.12, lý do Viettel chặn DNS) — vẫn là máy chủ tình nguyện, không key, không SLA. Đây là **giới hạn đã biết**, ghi tại 15.12 "Còn nợ".
- [x] **#5** — phạm vi chốt là **z8–10** (không phải z9–z13 như đề xuất): `globPatterns` precache `tiles/**/*.png`, `OFFLINE_TILE_MIN_ZOOM=8`/`MAX=10` ở `tileProvider.ts`, `MapLegend.vue` ghi rõ zoom sâu cần mạng. Lý do không làm z8–14 ghi trong `tileProvider.ts`.
- [ ] **Tiêu chí nghiệm thu bên dưới CHƯA đo lại** sau các bước trên (lần đo gần nhất: long task ở 15.8; 0 tileerror ở z18 ở 15.12 — chỉ Chrome headless, không phải điện thoại thật).

| # | Việc | Vì sao ở vị trí này |
|---|---|---|
| 1 | `crossOrigin` trên `L.tileLayer` + đổi sang `CacheFirst` (hoặc giữ `NetworkFirst` + `networkTimeoutSeconds: 3`) + `statuses: [200]` | Rẻ nhất, chặn ngay việc cache bị nhiễm response lỗi. `crossOrigin` là điều kiện tiên quyết để `statuses` có tác dụng — xem điểm 4 ở trên |
| 2 | Bắt event `tileerror` của Leaflet → đếm → banner *"Không tải được nền bản đồ — vị trí các marker vẫn chính xác"* | Làm lỗi trung thực. Phải đi **cùng** #1, không phải sau. Câu sau quan trọng: marker SOS/đội/ranh giới đều là vector, **vẫn vẽ đúng** trên nền trống |
| 3 | Giảm `lamdong-wards.geojson` (mapshaper, ~50–100 lần) + đưa vào runtime cache | Sửa một phát cả tải chậm (9.66 MB trên 4G vùng thiên tai) lẫn giật khi zoom |
| 4 | Đổi nhà cung cấp tile có API key (MapTiler/Stadia/Carto free tier) + referrer restriction | Đúng nhất, nhưng cần quyết định của team. Nếu giữ OSM vì thời gian → **phải ghi rõ là giới hạn đã biết ngay tại mục này**, không để nằm im như lỗi ngẫu nhiên |
| 5 | Chốt + ghi rõ phạm vi offline (đề xuất: precache tile Lâm Đồng z9–z13, `CacheFirst` phần còn lại, **tuyên bố thẳng** rằng zoom sâu hơn z13 cần mạng) | Cần #3, #4 xong mới nói được con số thật. Giới hạn tuyên bố rõ thì đáng tin; lời hứa offline không thành thì tệ hơn không hứa |

**Tiêu chí nghiệm thu (đo được, không phải "trông có vẻ ổn"):**
- Zoom z8→z16 liên tục 10 lần: **0 tile trống**.
- Cắt mạng trong DevTools rồi zoom: **có banner cảnh báo**, marker vẫn đúng vị trí.
- Long task mỗi lần zoom **< 100 ms** (hiện tại 178–684 ms).

**Cách phân biệt nhanh nguyên nhân (2) chờ mạng vs (3) bị OSM chặn, nếu tái hiện trên máy thật:** F12 → **Network** → lọc `tile.openstreetmap` → zoom vào chỗ hay trắng. Status **200** nhưng Time treo vài giây = (2). Status **429/418**, hoặc `(from ServiceWorker)` mà ảnh hỏng = (3)+(4) — kiểm tra thêm **Application → Cache Storage → `osm-tiles`**, mở một entry xem có đúng là PNG không.

### 15.8 Bug thật đã sửa (2026-09-09) — "vỡ hình" + lag mỗi lần zoom in

> Người dùng làm rõ triệu chứng thật, khác với Mục 15.7: *"khi zoom in bản đồ gây hơi lag, mỗi khi zoom in thường bị vỡ, zoom out hết cỡ thì mới trở lại bình thường"*. Không liên quan tới tile/service worker.

**Nguyên nhân gốc — xác định bằng cách đọc thẳng `node_modules/leaflet/dist/leaflet-src.js`, không suy đoán:**
1. `Canvas._update()` (dòng ~12664) **thoát sớm** khi `map._animatingZoom`: trong lúc animate zoom, canvas renderer **không** resize, **không** vẽ lại — giữ nguyên bitmap cũ.
2. `Map._animateZoom()` (dòng ~4798) gắn class `leaflet-zoom-anim` lên `mapPane`, CSS-transform kéo giãn **toàn bộ pane** (gồm cả canvas chứa nét kẻ mảnh) trong 250ms. Ảnh tile kéo giãn thì chỉ hơi nhoè; **nét vector kéo giãn thì méo, dày mỏng không đều, lệch khỏi tile bên dưới** → đúng cảm giác "vỡ hình".
3. Hết 250ms Leaflet mới thật sự vẽ lại — nhưng đo được việc này tốn **178–684ms** với 512.755 điểm, tức **gấp 1–3 lần** thời gian animation cho phép. Bấm zoom tiếp trước khi xong → méo chồng méo.
4. **Vì sao zoom out hết cỡ lại hết:** không phải nó tự phục hồi. `_tryAnimatedZoom()` (dòng ~4779) bỏ hẳn animation khi `Math.abs(zoom - this._zoom) > zoomAnimationThreshold` (mặc định **4**). Zoom out hết cỡ thường nhảy quá 4 mức → đi đường vẽ lại tức thì, sạch. Tức là người dùng đã vô tình **né** được đường code lỗi, chứ không phải sửa được nó.

**Đã sửa (2 commit):**
- [x] **Simplify lớp ranh giới bằng `mapshaper`** ngay trong `frontend/scripts/build-wards-geojson.mjs` (**không** làm tay qua mapshaper.org — script tự tải lại nguồn mỗi lần chạy nên bản sửa tay sẽ bị ghi đè mất ở lần build sau, im lặng). Dùng mapshaper vì nó **dựng topology** trước khi simplify: biên chung giữa 2 xã liền kề là cùng một cung, giản lược đúng một lần → hai bên vẫn khớp. `turf`/`simplify-js`/tự viết đều simplify từng vòng độc lập → hở khe/chồng lấn giữa 123 xã kề nhau. Kết quả: **512.755 → 57.475 điểm (÷8.9), 9.21 → 1.05 MB**. Chọn `interval=25m` theo số đo thật (15m→93.889 điểm, 25m→60.602, 40m→40.430, 100m→17.493).
- [x] **Ẩn lớp ranh giới từ zoom 14** (`ZOOM_AN_RANH_GIOI` trong `useLeafletMap.ts`). ⚠️ **BẮT BUỘC bám event `zoomend`, KHÔNG phải `zoom`/`zoomstart`** — gọi `addLayer`/`removeLayer` giữa lúc đang animate là ép Leaflet làm thêm việc đúng vào khung 250ms vốn đã không đủ, làm "vỡ hình" **nặng thêm** thay vì nhẹ đi.
- [x] **Ghi chú trong `MapLegend.vue`**: "Ranh giới chỉ mang tính minh hoạ và tự ẩn khi phóng to. Xã chính thức xác định theo toạ độ GPS." Cùng nguyên tắc với cảnh báo "vị trí ước tính" ở Mục 15.6 — báo trước, đừng để người dùng tự suy diễn sai.

**Kết quả đo (Chrome headless + CDP, 1366×768, Long Task API), 5 bậc zoom liên tiếp:**

| | bậc 1 | 2 | 3 | 4 | 5 |
|---|---|---|---|---|---|
| Trước | 601ms | 684ms | 381ms | 178ms | 187ms |
| Sau | 353ms* | **0** | **0** | **0** | **0** |

*bậc 1 gồm cả chi phí khởi tạo trang. Tiêu chí <100ms ở Mục 15.7 — đạt. Đã xác minh thêm bằng ảnh chụp: zoom 13 ranh giới hiện và nét vẫn mượt, zoom 15 ẩn hoàn toàn.

**⚠️ Hai điều người sau PHẢI biết:**
- **Guard "đếm số feature" sau simplify gần như vô dụng.** Kiểm chứng thật: chạy `SAI_SO_MET=20000` (20 km, hình méo hoàn toàn) **vẫn ra đủ 123 đơn vị và vẫn pass** — vì cờ `keep-shapes` giữ mọi polygon. Guard **thật sự** có tác dụng là kiểm **lệch diện tích từng xã < 12%** (đã kiểm chứng chặn đúng ở `SAI_SO_MET=200`, báo xã Phú Quý lệch 31.89%). Đừng tin kiểm đếm feature là đủ.
- **`mapshaper` kéo theo 209 gói và 5 vulnerability mới** (`@ngageoint/geopackage`, `adm-zip`, `image-size`, `file-type`, `fflate` — đều từ phần hỗ trợ GeoPackage/zip không dùng tới). Chấp nhận có chủ đích: `devDependency`, không vào bundle trình duyệt, chạy lúc build trên dữ liệu từ nguồn đã biết. Nếu team muốn gỡ, phải tìm thư viện khác **có dựng topology** — không được thay bằng `turf`/`simplify-js`.

**Không ảnh hưởng nghiệp vụ:** file geojson chỉ để hiển thị. `ward_code` của mỗi SOS do trigger `ST_Contains` ở backend suy ra từ bảng `wards` (sinh riêng bởi `gis/02-seed-wards.sql`, **giữ nguyên độ chính xác gốc**, không simplify); điều đội thì `findNearestTeams()` tính theo khoảng cách GPS thật, không theo ranh giới xã. Ở vĩ độ Lâm Đồng 1 pixel ≈ 18.7m tại zoom 13, nên sai số 25m luôn **dưới 1.3 pixel** ở mọi mức zoom mà ranh giới còn hiển thị.

### 15.9 Audit đối chiếu SRS ↔ code thật (2026-09-10) — checklist cần làm

> Rà toàn bộ `SRS-Rescue-GIS-LamdDong.docx` (trích xuất text từ `word/document.xml`, không đọc qua Word) từng chương, đối chiếu với code thật bằng `grep`/đọc trực tiếp file (không suy đoán). Mục đích: liệt kê phần SRS yêu cầu nhưng code CHƯA làm hoặc làm khác, để còn thời gian xử lý trước khi bảo vệ đồ án. Đánh dấu `[x]` khi xong — đừng xoá dòng, giữ lịch sử audit như các mục 15.x khác.

**Chưa làm — ảnh hưởng nghiệp vụ, nên ưu tiên trước:**
- [x] **F-SOS-01: "Chỉ 1 SOS active cùng lúc/user" (SRS 3.2.1) không được enforce.** `SosService.create()` ([sos.service.ts:164](backend/src/sos/sos.service.ts#L164)) không kiểm tra victim đã có SOS active (`pending/assigned/in_progress/arrived`) trước khi insert thêm — giới hạn duy nhất đang có là rate limit 5 SOS/giờ, không phải "1 active/user". `GET /api/sos/mine/active` đã có sẵn (dùng để khôi phục UI sau F5, xem Mục 15.4) nên chặn được bằng cách gọi lại chính hàm đó trong `create()` trước khi insert, ném `ConflictException` (409) nếu đã có active.
- [x] **F-GIS-01: thiếu fallback mở rộng bán kính 10km → 20km (SRS 3.3.2).** `GisService.findNearestTeams()` ([gis.service.ts:30-61](backend/src/gis/gis.service.ts#L30)) đã nhận `radiusM` làm tham số nhưng `tryAutoAssignNearestTeam` trong `sos.service.ts` chỉ gọi đúng 1 lần với `10000` cố định — không có đội trong 10km thì giữ nguyên `'pending'` luôn, không thử lại ở 20000. Cần thêm 1 lần gọi lại với `radiusM=20000` khi lần đầu rỗng. — **Đã xử lý (2026-09-11).** `tryAutoAssignNearestTeam` gọi lại `findNearestTeams(..., AUTO_ASSIGN_FALLBACK_RADIUS_M=20000, 1)` khi lần 10km rỗng; cả 2 rỗng mới giữ `'pending'`. **Phạm vi có chủ đích:** chỉ áp cho auto-assign (SRS ghi tác nhân F-GIS-01 là "Hệ thống — tự động khi có SOS mới"); `GET /api/gis/nearest-teams` của commander giữ nguyên, trả đúng bán kính `radiusMeters` được truyền, không tự mở rộng. Thêm test "mở rộng lên 20km" + assert "đã có đội trong 10km thì không gọi 20km" ở `sos.service.spec.ts`; `docs/api-contract.md` Mục 2 cập nhật mô tả.
- [x] **6.1 RescuerView: không có bản đồ/route nào trong màn hình (SRS yêu cầu "route di chuyển trên bản đồ").** [RescuerView.vue](frontend/src/views/RescuerView.vue) hiện là list thuần, chỉ có `googleMapsLink()` mở Google Maps ra ngoài app — không dùng `useLeafletMap`/`RescueMap` nào. Cần quyết định: nhúng bản đồ thật (tốn công, đúng SRS) hay sửa lại SRS chấp nhận hướng "mở Google Maps ngoài app" như hiện tại. — **Đã xử lý (2026-09-11), team chọn nhúng bản đồ thật, kiểu "đường thẳng + chỉ đường ngoài".** RescuerView giờ có bản đồ ở đầu trang (tái dùng [RescueMap.vue](frontend/src/components/map/RescueMap.vue), thêm prop `route`, nới kiểu `sosList` để nhận cả `SosRequest`): vẽ **đường thẳng nét đứt** từ GPS của rescuer (`watchPosition` sẵn có) tới nạn nhân của nhiệm vụ đang chọn (bấm thẻ hoặc marker để chọn, mặc định nhiệm vụ đầu danh sách), mỗi thẻ hiện khoảng cách chim bay + ETA ước tính 40 km/h ([utils/geo.ts](frontend/src/utils/geo.ts), công thức ETA khớp `GisService.findNearestTeams()`). Link Google Maps đổi từ "xem điểm" sang **chỉ đường** (`/maps/dir/?api=1&destination=`). **Cố ý KHÔNG dùng định tuyến đường bộ thật (OSRM demo server):** không SLA, giới hạn 1 req/s, và không chạy khi mất mạng — đúng lúc cứu hộ thực địa hay mất sóng (cùng loại rủi ro tile OSM ở 15.7); đường thẳng + ghi rõ "đường chim bay, không phải tuyến đường bộ" dưới bản đồ thì trung thực và vẫn chạy offline (tile z8–10 bundle sẵn). Nếu hội đồng hỏi "route": dẫn đường theo đường bộ giao cho Google Maps qua nút "Chỉ đường". Kiểm chứng: `geo.spec.ts` (6 test, viết trước, đỏ → xanh), 26 test FE pass, `vue-tsc` + build + eslint sạch; chụp màn hình thật (Chrome headless, leader `0900000222`, GPS giả lập tại vị trí đội) — khoảng cách hiện ≈ 1.6 km, khớp 1.626 m PostGIS tính trong DB. **Phát hiện kèm lúc chụp:** `style.css` (đã commit) có rule toàn cục `header { position: fixed; z-index: 50 }` viết cho header trang chủ nhưng áp lên MỌI thẻ `<header>` — header của RescuerView không chiếm chỗ, nội dung đầu trang (trước đây là thẻ nhiệm vụ đầu tiên, giờ là bản đồ) nằm dưới header; thêm vào đó pane Leaflet (z-index 400+) vẽ đè lên header. Đã xử lý **trong RescuerView**: `.rescuer-top { position: sticky }` + `.rescuer-map { position: relative; z-index: 0 }` (stacking context riêng cho bản đồ). **⚠️ Cập nhật 2026-09-22 (Mục 15.13): quyết định "chỉ đường thẳng, giao Google Maps" ở dòng này đã được NÂNG CẤP lên dẫn đường thật (GraphHopper tự host) — không còn là trạng thái hiện tại của RescuerView. Dòng này giữ nguyên làm lịch sử audit.**
- [x] **DashboardView cũng dùng `<header class="dashboard-top">` nên dính cùng rule `header { position: fixed }` toàn cục ở `style.css`** — **Đã sửa gốc (2026-11-18, Mục 15.33):** selector đổi thành `header.site-header`; thanh trên của Hệ thống/Thống kê/Người dùng/Hồ sơ/Lịch sử/Báo cáo giờ `position: sticky`. (xem dòng trên) — chưa sửa, chưa kiểm chứng bằng ảnh. Sửa gốc đúng nhất: đổi selector `header` trong `style.css` thành class riêng của `AppHeader.vue`, rồi xem lại trang chủ/MapView (có thể đang dựa vào header fixed, VD `#map{padding-top:96px}` ở Mục 15.7) — khi đó override `sticky` trong RescuerView thành thừa, gỡ đi được.
- [ ] **F-PWA-04: GPS breadcrumb mỗi 2 phút kể cả offline (SRS 3.5) — hoàn toàn chưa tồn tại.** Không tìm thấy logic nào lưu tọa độ định kỳ vào IndexedDB cho mục đích này ở bất kỳ đâu trong `frontend/src`. `watchPosition` hiện có ở `RescuerView.vue`/`MapView.vue` chỉ phục vụ gửi GPS đội cứu hộ mỗi 30s khi có nhiệm vụ active (F-RT-01), không phải breadcrumb liên tục cho ca mất tích/trekking mà SRS mô tả. Nếu team quyết định bỏ tính năng này (ít giá trị demo, nhiều công), nên sửa SRS 3.5/8.2 ghi rõ "ngoài phạm vi MVP" thay vì để lệch âm thầm. — **[x] Đã có ở FE (kiểm lại 2026-10-02, commit `61f8d27`).** Lệnh: `head -40 frontend/src/stores/vetGps.store.ts`, `ls frontend/src/stores/vetGps.store.spec.ts frontend/src/utils/vetGpsDb.spec.ts`. `vetGps.store.ts`: `CHU_KY_GHI_MS = 2 phút`, ghi IndexedDB trên máy (chạy được offline), xoá điểm > 48 giờ, 5 điểm gần nhất ghép vào mô tả khi gửi SOS. **Lệch SRS có chủ đích:** người dùng tự bật ở trang Hồ sơ (mặc định tắt — dữ liệu vị trí nhạy cảm), và trình duyệt chỉ cho lấy GPS khi app **đang mở** — đóng app/khoá màn hình lâu thì ngừng ghi. Chưa kiểm chứng trên điện thoại thật trong lần kiểm này.

**Chưa làm — lệch nhỏ so với SRS, ưu tiên thấp hơn:**
- [x] **F-AUTH-02: tài khoản bị khóa trả sai mã lỗi.** `auth.service.ts:28-29` trả `UnauthorizedException` (401) khi `user.isActive === false`, trong khi SRS 3.1.2 quy định 403 riêng cho "tài khoản bị khóa" (401 dành cho sai mật khẩu). Sửa bằng `ForbiddenException` cho case này. — **[x] Đã xử lý (kiểm lại 2026-10-02, commit `5d845c2`).** Lệnh: `grep -n "isActive\|Forbidden\|Unauthorized" backend/src/auth/auth.service.ts` → `ForbiddenException('Tài khoản đã bị khóa')` ở cả `login()` (dòng ~39) và `refresh()` (dòng ~67); sai mật khẩu vẫn 401. — **Hết lệch (2026-10-15):** kiểm lại `auth.service.ts` — đã trả `ForbiddenException` (403) cả ở login lẫn refresh.
- [x] **NF-MAINTAIN: "mọi API endpoint có Swagger đầy đủ" (SRS 4.5) chưa đạt 100%.** Đếm được 17 route (`@Get/@Post/@Patch/@Put/@Delete`) trong `backend/src/**/*.controller.ts` nhưng chỉ 15 `@ApiOperation` — thiếu 2 route. Cần chạy lại phép đếm để xác định chính xác route nào thiếu rồi bổ sung `@ApiOperation()`. — **Hết lệch (2026-10-15):** đếm lại: 42/42 route trong các controller đều có `@ApiOperation` (phép đếm cũ sai).
- [ ] **NF-PERF-05 (50 WebSocket đồng thời, đo bằng Artillery.io — SRS 4.1) chưa từng được đo.** Không có config Artillery nào trong repo. NF-PERF-01→04 (độ trễ WS, tải trang, API response time, PostGIS query) cũng chỉ là chỉ tiêu trong SRS, chưa có bằng chứng đo lưu lại (Lighthouse report, `EXPLAIN ANALYZE` output...) trong repo.

**Bộ 15 test case SRS Chương 7 (TC-01→TC-15) — thiếu bằng chứng test tự động thật:**
- [ ] Backend chỉ có 5 file `*.spec.ts` (`auth.service`, `roles.guard`, `sos.service`, `users.service`, `app.controller` mặc định) — toàn bộ là **unit test với fake tay**, không phải test qua HTTP thật. `backend/test/app.e2e-spec.ts` **vẫn là scaffold mặc định của Nest** ("Hello World") — chưa có Supertest e2e nào cho luồng SOS/Auth thật dù `test/jest-e2e.json` đã cấu hình sẵn. Không có Playwright dù CLAUDE.md Mục 3.2/14 liệt kê `webapp-testing` skill riêng cho việc này.
- [ ] **Có tương đương** (unit, không phải HTTP thật): TC-01/02 (đăng ký), TC-03/04 (đăng nhập), TC-07/08 (hủy SOS), TC-10 (phân quyền qua `roles.guard.spec.ts`).
- [ ] **Hoàn toàn chưa có test nào**, kể cả unit: TC-05/06 (gửi SOS + rate limit 429 qua HTTP thật), TC-09 (0 file spec cho `GisService`), TC-11 (độ trễ WebSocket < 2 giây — cần 2 client giả lập), TC-12 (SMS thật gửi trong 30s — `NotificationsService` không có spec), **TC-13 (SQL Injection — không có test nào chủ động chèn payload `'; DROP TABLE...` để CHỨNG MINH parameterized query chống được, dù code đã dùng đúng cách)**, TC-14 (offline queue có `offlineQueue.spec.ts` test logic store, nhưng không phải test end-to-end thật "tắt mạng → lưu IndexedDB → tự POST khi có mạng lại"), TC-15 (route `/api/auth/refresh` không tồn tại nên test cũng vô nghĩa cho tới khi làm mục dưới).

**Đã biết từ Mục 15.1-15.6, xác nhận lại vẫn còn đúng tính đến 2026-09-10 (không lặp lại toàn bộ chi tiết, xem mục gốc):**
- [x] `POST /api/auth/refresh` chưa tồn tại — SRS TC-15 giả định có (xem 15.3). — **Đã có ở BE (kiểm lại 2026-10-02, commit `5d845c2`).** Lệnh: `grep -n "@Get\|@Post" backend/src/auth/auth.controller.ts` → `@Post('refresh')` (throttle 20/15 phút). **Nhưng FE cố ý chưa gọi** (`grep -rn refresh frontend/src/services/http.ts`: 401 → đăng xuất) — TC-15 "app tự refresh token" vẫn **lệch SRS**, xem 15.22.
- [x] `GET /api/health` chưa có — ảnh hưởng NF-REL-01 đo uptime trên Render free tier (xem 15.5). — **Đã có (kiểm lại 2026-10-02, commit `5d845c2`).** Lệnh: `grep -n "@Get" backend/src/app.controller.ts` → `@Get('health')` + `@SkipThrottle()`, trả `database: 'up'|'down'` mà không fail; có test trong `app.controller.spec.ts`. Chưa gọi thử trên Render thật trong lần kiểm này.
- [x] `GET /api/gis/sos-heatmap` có ở BE nhưng DashboardView chưa gọi/vẽ — phần "thống kê" ở SRS 6.1 chưa đầy đủ (xem 15.6 P2). — **Đã xử lý (2026-09-28), xem Mục 15.20.**
- [x] `CreateSosDto.imageUrl` chỉ `@IsString()` không `@IsUrl()`, và **frontend chưa có tính năng chụp/tải ảnh thực địa nào** dùng field này — SRS 3.2.1 liệt `imageUrl` là input hợp lệ của F-SOS-01 nhưng chưa có UI thật (xem 15.6 P2). — **Đã xử lý (2026-09-28), xem Mục 15.21.**

**Không phải lỗi — SRS lỗi thời, nên cập nhật tài liệu trước khi bảo vệ (để hội đồng khỏi thắc mắc sai chỗ):**
- [x] SRS Chương 5 (Mô hình dữ liệu) mô tả `district_code` (12 huyện/TP) ở cả 3 bảng `users`/`sos_requests`/`rescue_teams` — thực tế đã migrate hẳn sang `ward_code` (123 xã/phường) từ sau sáp nhập hành chính 2025-08-24 (xem Mục 6, `gis/03-migrate-existing-tables.sql`). Code đúng theo thực tế hành chính hiện hành; SRS mới là bên lỗi thời, cần sửa lại SRS chứ không phải code. — **Hết lệch (2026-10-15):** SRS cập nhật lên bản 1.1.0 (`SRS-Rescue-GIS-LamdDong.md`).
- [x] SRS 3.1.1 mô tả đăng ký có input "Vai trò" (role) — thực tế đã **cố ý bỏ hẳn** field `role` khỏi `RegisterDto` ([register.dto.ts](backend/src/auth/dto/register.dto.ts)) để vá lỗ hổng leo thang đặc quyền (xem Mục 15.6 P0). Hệ thống hiện an toàn hơn SRS mô tả — cần chuẩn bị giải thích lý do lệch có chủ đích này khi bảo vệ, và nên cập nhật lại SRS 3.1.1 cho khớp. — **Hết lệch (2026-10-15):** SRS 1.1.0 sửa 3.1.1 + TC-01, ghi rõ lý do bảo mật.

### 15.10 Bug thật đã sửa (2026-09-11) — leader không thấy nhiệm vụ được auto-assign ở xã khác

> Người dùng báo qua test tay: victim (xã Lâm Viên - Đà Lạt, `24778`) gửi SOS, commander thấy SOS đã tự động được phân công, nhưng đăng nhập vào tài khoản leader của đúng đội được giao lại **không thấy nhiệm vụ nào**.

**Nguyên nhân gốc:** hai cơ chế trong hệ thống dùng hai tiêu chí khác nhau cho "khu vực" mà không ai đối chiếu lại với nhau:
- **Phân công** (`tryAutoAssignNearestTeam`, xem Mục 15.6 P1 và 15.9 F-GIS-01) chọn đội theo **khoảng cách GPS** (`ST_DWithin`/`ST_Distance`), đúng như spec — cố tình bỏ qua ranh giới xã để lấy đội gần nạn nhân nhất.
- **Hiển thị cho rescuer** ở CẢ 3 nơi lại lọc cứng theo **`ward_code` của tài khoản leader**: `SosService.findAll()` (`WHERE s.ward_code = user.wardCode`), `SosService.findById()` (403 nếu khác `ward_code`), và `SosGateway.handleConnection()` (chỉ join room `ward:{wardCode}`, còn `emitSosUpdated()` chỉ bắn vào `sos:{id}` + `ward:{wardCode}`). Một đội gần nạn nhân nhưng đóng ở xã khác — đúng trường hợp phân công tự động nhắm tới — bị chặn ở cả 3 nơi.

Dữ liệu demo tái hiện đúng: SOS ở xã `24778`, đội "Đội cứu hộ Xuân Hương 2" (được giao, cách 1.626 m) đóng ở xã `24781`, còn tài khoản leader (`0900000222`) lại có `ward_code=24823` — 3 mã xã khác nhau hoàn toàn, nhưng phân công vẫn đúng vì tính theo GPS chứ không theo xã nào trong 3 xã đó.

**Đã xử lý — sửa theo hướng "leader luôn thấy SOS của chính đội mình, bất kể xã", giữ nguyên hành vi cũ cho các trường hợp khác:**
- `SosService`: `SOS_DETAIL_SELECT` thêm cột `rt.leader_id AS team_leader_id`. `findById()`: rescuer được xem nếu **cùng xã** (đi tuần khu vực, hành vi cũ) **HOẶC** `team_leader_id === user.id` (đội của chính họ, hành vi mới). `findAll()`: WHERE thêm `OR s.assigned_team_id IN (SELECT id FROM rescue_teams WHERE leader_id = $user.id)` cùng logic.
- `SosGateway.handleConnection()`: rescuer join thêm room `team:{id}` cho **mọi** đội họ làm leader (dùng `RescueTeamsService.findTeamIdsByLeader()` mới thêm). `emitSosUpdated()` bắn thêm vào `team:{assignedTeamId}` khi payload có `assignedTeamId` — cả 3 nơi gọi hàm này (auto-assign lúc tạo SOS, commander phân công tay, rescuer cập nhật tiến độ) đều đã sẵn `assignedTeamId` trong payload nên không cần sửa gì ở 3 nơi gọi đó.
- **Không đổi** cách phân công (vẫn theo GPS, không theo xã) và **không đổi** quyền xem SOS *chưa phân công* trong xã của rescuer — chỉ mở thêm đúng 1 trường hợp: SOS đã giao cho đội mình thì thấy được, dù ở xã nào.
- **Có chủ đích không sửa:** dữ liệu demo (`ward_code` của leader `0900000222` lệch với `ward_code` của chính đội họ) — kể cả sửa cho khớp, SOS ở xã thứ 3 vẫn không hiện nếu không có phép sửa trên; sửa dữ liệu không thay được cho sửa logic lọc.

**Kiểm chứng theo quy trình `systematic-debugging`:** viết test tái hiện lỗi trước (`findAll`/`findById` — rescuer khác ward nhưng là leader của đội được giao) → chạy thấy đỏ (2 test fail đúng như lỗi thật) → sửa → xanh. Thêm `RescueTeamsService.findTeamIdsByLeader()`. Không có test riêng cho phần Socket.IO room (project chưa có gateway spec nào từ trước — xem khoảng trống đã ghi ở Mục 15.9), đã xác minh bằng đọc lại code thủ công thay vì test tự động. Tổng 44 test BE pass (thêm 4 so với 40 trước đó), `npx tsc --noEmit` + `npm run build` + `eslint` (không `--fix`, đúng như CI) đều sạch.

### 15.11 Bug thật đã sửa (2026-09-12) — marker đội cứu hộ không di chuyển trên bản đồ commander

> Người dùng hỏi: "khi rescuer hoặc victim di chuyển thì marker có di chuyển theo không?". Sau khi trả lời + được xác nhận phạm vi (chỉ sửa phần commander thấy đội di chuyển — **cố ý không** làm marker victim di chuyển, xem lý do dưới), phát hiện thêm 1 bug backend có sẵn đang chặn chính tính năng này hoạt động thật.

**Quyết định phạm vi (đã hỏi trước khi làm):** marker **victim** giữ nguyên là 1 điểm SOS cố định, KHÔNG làm nó di chuyển theo vị trí sống của victim. Lý do: (1) SOS là tín hiệu tại một thời điểm ("tôi gặp nạn ở đây"), không phải phiên theo dõi liên tục — rescuer nên đi tới đúng điểm báo nạn ban đầu; (2) làm việc này cần tính năng hoàn toàn chưa có (victim liên tục phát GPS, giống F-PWA-04 đã ghi "chưa tồn tại" ở Mục 15.9); (3) kéo theo quyết định riêng tư (phát vị trí sống của người đang gặp nạn) ngoài phạm vi một bugfix.

**Fix #1 — DashboardView (commander) thấy marker đội di chuyển realtime:**
- Nguyên nhân kép: (a) `useSocket({...})` ở `DashboardView.vue` chỉ đăng ký `onSosNew`/`onSosUpdated`, thiếu hẳn `onTeamLocation` dù backend đã phát `team:location-updated` mỗi 30s thật; (b) **nặng hơn:** `teams` hiển thị trên map lấy từ `GET /api/gis/nearest-teams` (`timDoiGanNhat`), mà `GisService.findNearestTeams()` lọc cứng `WHERE rt.status = 'available'` — nghĩa là đội đang **bận đi cứu hộ** (đúng đội cần theo dõi nhất) không hề hiện trên bản đồ commander ngay từ đầu, không liên quan gì tới realtime.
- Sửa: đổi nguồn `teams` sang `fetchRescueTeams()` (`GET /api/rescue-teams`, lấy MỌI đội bất kể status — đã có sẵn, RescuerView đang dùng); thêm `onTeamLocation` cập nhật `lat/lng` đúng đội theo `teamId`. Xoá `TAM_TINH`/đổi tên `taiDoiGanTamTinh()` → `taiTatCaDoi()` vì không còn dùng điểm tâm tỉnh nữa (orphan do chính thay đổi này gây ra). `modalTeams` (gợi ý phân công) **giữ nguyên** `timDoiGanNhat` — đúng ý cũ, chỉ đội `available` mới phân công được.
- **Hạn chế còn lại, cố ý không sửa lần này:** payload `team:location-updated` không mang `status`, và không route nào (assign/auto-assign/PATCH status) phát socket khi trạng thái đổi → màu marker (xanh=available/xám=busy) chỉ đúng lúc tải trang, không tự cập nhật khi đội đổi trạng thái giữa phiên (tới khi F5). Vị trí luôn đúng, chỉ màu có thể trễ.

**Bug backend có sẵn phát hiện khi kiểm chứng — chặn cả Fix #1 lẫn tính năng "rescuer gửi GPS mỗi 30s" đã có từ trước:** `PATCH /api/rescue-teams/:id/location` và `PATCH /api/rescue-teams/:id/status` **luôn trả 500**, đã kiểm chứng bằng HTTP thật (không phải unit test — 2 endpoint này chưa từng có test). Gốc rễ: `RescueTeamsService.updateLocation()`/`updateStatus()` viết `UPDATE ... RETURNING updated_at` rồi đọc thẳng `rows[0].updated_at` — đúng pattern dùng cho `INSERT ... RETURNING` ở nơi khác trong repo (chạy đúng). Nhưng đã cô lập bằng script gọi thẳng `DataSource.query()` để so sánh: **TypeORM trả `INSERT...RETURNING` dạng mảng rows thẳng, còn `UPDATE...RETURNING` dạng tuple `[rowsArray, affectedCount]`** — `rows[0]` ở đây là CẢ MẢNG rows chứ không phải 1 dòng, nên `.updated_at` là `undefined` → `.toISOString()` ném lỗi, hàm crash **trước khi kịp** `emitTeamLocationUpdated()`. Vì `team:location-updated` — chính event Fix #1 vừa nối vào — chỉ được phát ra sau dòng đó, bug này khiến Fix #1 không có gì để nhận, và khiến tính năng "rescuer gửi GPS mỗi 30s" (đã có từ trước, không phải mới) **âm thầm thất bại 500 mọi lúc**, chỉ là bị `catch {}` phía `RescuerView.vue` nuốt mất nên không ai thấy.
- Sửa: destructure đúng tuple — `const [rows] = await this.dataSource.query<[{ updated_at: Date }[], number]>(...)` ở cả 2 hàm, thay vì `const rows = await ...`.
- **Đã hỏi trước khi mở rộng phạm vi:** `grep RETURNING` toàn backend cho thấy `sos.service.ts` có 3 chỗ khác cùng họ pattern `UPDATE...RETURNING` + đọc `result[0].x` (trong `cancel()`, `assign()`, `updateStatus()` của SOS) — **CHƯA xác minh có cùng bug hay không, CHƯA sửa** — xem mục nợ ngay dưới. Chỉ sửa đúng 2 hàm trong `rescue-teams.service.ts` đã được xác nhận.
- **Kiểm chứng thật, không qua mock** (unit test hiện có dùng hand-rolled fake `dataSource.query` nên không bắt được lớp bug này — mock luôn trả đúng hình dạng "giả định", không phản ánh hành vi driver thật): gọi `PATCH /location` + `PATCH /status` qua HTTP thật → 200 (trước đó 500); đặt 1 đội `busy` + đổi vị trí trong lúc `DashboardView` đang mở → chụp ảnh trước/sau xác nhận marker tách ra đúng vị trí mới, không cần F5. `npm test` 44/44 pass, `eslint`/`npm run build` sạch. Dữ liệu demo bị lệch tạm thời trong lúc dò lỗi đã được khôi phục đúng giá trị gốc bằng SQL trực tiếp.

**Nợ chưa xử lý, mức độ nghiêm trọng CAO — cần xác nhận riêng trước khi sửa:**
- [x] **Khả năng cùng 1 lớp bug (`UPDATE...RETURNING` đọc sai tuple) đang ảnh hưởng `sos.service.ts`** ở `cancel()` (dòng ~399, `RETURNING late_cancel_count, is_flagged`), `assign()` (dòng ~484, `RETURNING updated_at` — commander phân công tay), `updateStatus()` (dòng ~548, `RETURNING updated_at` — rescuer cập nhật tiến độ). Nếu đúng, nghĩa là `PATCH /api/sos/:id/cancel`, `PATCH /api/sos/:id/assign`, `PATCH /api/sos/:id/status` đang **trả 500 trong thực tế** dù test unit vẫn xanh (cùng lý do: mock hand-rolled trả đúng hình dạng giả định, không phản ánh driver thật) — CHƯA xác minh bằng HTTP thật, CHƯA sửa. Đây là mức độ nghiêm trọng cao vì đụng tới toàn bộ vòng đời SOS (huỷ, phân công, cập nhật tiến độ) — cần xác nhận riêng với team trước khi sửa, không tự ý mở rộng từ Mục 15.11 sang. — **Đã xác nhận + xử lý (2026-09-12), team đồng ý.** Đúng là cùng bug ở cả 3 hàm. Tái hiện đỏ trước: sửa 4 mock trong `sos.service.spec.ts` sang đúng hình dạng driver thật `[[row], 1]` (mock cũ `[{row}]` chính là lý do test xanh giả) → **4 test fail**, 3 cái ra **đúng y lỗi trong log production** (`Cannot read properties of undefined (reading 'toISOString')`), cái thứ 4 là nhánh huỷ trễ (`accountFlagged` sai). Sửa: `const [updated] = await this.dataSource.query<[Row[], number]>(...)` ở cả 3 hàm → 44/44 test xanh, `eslint` + `build` sạch. **Hệ quả thật trước khi sửa:** vì `UPDATE` chạy xong mới crash ở bước đọc kết quả, DB VẪN được ghi (trạng thái SOS đổi, đội được giải phóng, timeline có dòng mới) nhưng HTTP trả 500 và **socket `sos:updated` không bao giờ được phát** — người dùng thấy toast lỗi, màn hình không tự cập nhật, phải F5 mới thấy trạng thái thật. Riêng nhánh huỷ trễ: `late_cancel_count` vẫn tăng trong DB nhưng victim nhận 500 thay vì cảnh báo bị flag. **Chưa kiểm chứng qua HTTP thật** cho 3 endpoint này (khác `rescue-teams` ở trên): muốn vậy phải tạo SOS mới, mà `NotificationsService.sendSosSms()` gọi eSMS thật mỗi lần tạo SOS (không bỏ qua khi thiếu cấu hình) — không tự ý gây gửi SMS thật/tốn credit. Bằng chứng thay thế: script cô lập chứng minh driver trả tuple cho mọi `UPDATE...RETURNING` + cùng cách sửa đã kiểm chứng HTTP 500→200 ở `rescue-teams` + test đỏ→xanh với mock đúng hình dạng. **Bài học cho người sau:** mock `dataSource.query` cho `UPDATE/DELETE ... RETURNING` PHẢI trả `[[rows], affectedCount]`, không phải `[rows]` — mock sai hình dạng sẽ che mất đúng lớp bug này.

**Fix #2 (2026-09-12) — victim thấy đội cứu hộ được giao đang tới, bằng POLL chứ không phải socket (team chọn sau khi được báo cáo 2 hướng):**
- **Vì sao poll, không socket:** `useSos.ts` đã có sẵn `batDauTheoDoi()` poll `GET /api/sos/:id` mỗi 20s (viết ra chính vì targeting socket theo `ward:*` không đáng tin — cùng lớp lỗi Mục 15.10). GPS đội chỉ mới tối đa mỗi 30s (RescuerView gửi định kỳ), nên đẩy qua socket cũng không làm dữ liệu mới hơn. Hướng socket từng đề xuất (room `user:{userId}` + `socketsJoin()` lúc giao đội) bị loại vì thêm cả một cơ chế room mới mà không có lợi ích thực tế. **Không đụng** `sos.gateway.ts`, `socket-events.types.ts`, không route mới.
- Backend: `SOS_DETAIL_SELECT` thêm `ST_Y/ST_X(rt.current_location::geometry) AS team_lat/team_lng` qua đúng `LEFT JOIN rescue_teams` sẵn có (nên có ở cả `GET /api/sos/:id` lẫn `/mine/active`). Frontend: `SosRequest` thêm `team_lat/team_lng`; `ActiveSos` thêm `teamLat/teamLng`, gán lúc `khoiPhucSosDangHoatDong()` và **mỗi lượt poll** (trước đây poll chỉ cập nhật `status`); `useLeafletMap.capNhatMarkerDoiCuuHo()` vẽ chấm xanh dương (cùng quy ước màu "đội" với `RescueMap.vue`); `MapView.apDungMarkerSos()` gọi hàm này **chỉ khi SOS chưa kết thúc** — poll dừng lúc resolved/cancelled nên để lại chấm đội sẽ gây hiểu nhầm đội còn đó.
- **Quyết định có chủ đích (phương án A):** SOS vừa gửi phải chờ lượt poll đầu (tối đa 20s) mới thấy marker đội, dù auto-assign đã chạy đồng bộ — không gọi thêm `GET /:id` ngay sau `POST /sos` cho đơn giản.
- **Giới hạn đã biết:** (1) trễ tối đa ~50s (poll 20s + GPS đội 30s) — đủ để thấy "đội đang tới", không phải dẫn đường; (2) `rescue_teams.current_location` là vị trí **gần nhất từng ghi nhận**, có thể còn từ nhiệm vụ trước nếu rescuer chưa gửi GPS lần nào kể từ khi được giao — marker khi đó gây hiểu nhầm "đội đang ở đây", chưa có dấu hiệu cảnh báo kiểu "vị trí ước tính" (Mục 15.6); (3) khi đội ở rất gần SOS (ảnh kiểm chứng: cách ~11 m), **pin SOS che gần hết chấm đội** ở mọi mức zoom thường dùng.
- Kiểm chứng: test viết trước, đỏ → xanh — BE thêm 1 test (`findMyActive` SQL có `team_lat/team_lng`, tổng 45 pass), FE thêm 2 test (`khoiPhucSosDangHoatDong` mang toạ độ đội; lượt poll cập nhật toạ độ đội — fake timers, tổng 28 pass); lint + build (có `vue-tsc`) sạch cả 2 workspace. Thật: `GET /api/sos/mine/active` trên SOS thật của một victim thử (đã ẩn số điện thoại) trả đúng `team_lat/team_lng`; ảnh chụp `/map` của victim thấy chấm xanh đội cạnh pin SOS. **Không kiểm chứng được bằng ảnh việc marker DI CHUYỂN** (cần ghi DB để giả lập đội di chuyển trong lúc victim đang có SOS thật) — phần đó chỉ có unit test.
- **⚠️ Sự cố do agent gây ra lúc kiểm chứng:** script kiểm chứng đầu tiên có khối dọn dẹp ghi `current_location` của đội "Xuân Hương 2" về toạ độ seed **vô điều kiện**, kể cả khi script tự dừng sớm (vì phát hiện victim đang có SOS thật). Đội này đang `busy` cho SOS thật đó và có `updated_at` 16:28 — nhiều khả năng là 1 lần app rescuer gửi GPS thật, và giá trị đó đã bị ghi đè (không lưu lại được giá trị cũ). Tự đúng lại ở lần rescuer gửi GPS kế tiếp; log backend lúc đó (TypeORM in `PARAMETERS`) có giá trị gốc nếu cần. Bài học: khối dọn dẹp của script kiểm chứng chỉ được hoàn tác đúng những gì chính script đã ghi.

### 15.12 Bug thật đã sửa (2026-09-13) — GPS SOS lệch, bản đồ trắng trên điện thoại, Viettel chặn openstreetmap.org

**1. Toạ độ SOS lệch ~100–200 m so với thực tế.** `getCurrentPosition()` trong `MapView.vue` thiếu `enableHighAccuracy` (trình duyệt được phép dùng định vị Wi-Fi/trạm phát sóng thay vì GPS), `timeout` chỉ 5s, và `pos.coords.accuracy` chưa từng được đọc — mọi kết quả "thành công" bị coi là chính xác. Sửa: tách ra `utils/geolocation.ts` (`enableHighAccuracy: true`, timeout 15s, `accuracy > 100 m` → `uocLuong=true` tái dùng cảnh báo "vị trí ước tính" của Mục 15.6), badge "Đang xác định vị trí GPS…" trong lúc chờ (nút SOS ẩn), sửa câu toast không còn khẳng định cứng "tâm tỉnh". Test: `geolocation.spec.ts` (5). Người dùng xác nhận trên điện thoại thật: vị trí đúng. ⚠️ **Test trên laptop luôn lệch và KHÔNG phải bug** — laptop không có chip GPS, `enableHighAccuracy` chỉ là gợi ý, trình duyệt vẫn chỉ có định vị Wi-Fi.

**2. Điện thoại mở bản đồ thấy ô trống màu nền phủ đúng vùng tỉnh.** Màn ~390px mở ở **zoom 7** để vừa cả tỉnh; `duongDanTileOffline()` chỉ chặn trên (`z > 10`) mà không chặn dưới → trả `/tiles/7/...` trong khi `public/tiles/` chỉ có z8–10 → Vite trả `index.html` (200, `text/html`) → ảnh hỏng. Laptop 1366px mở ở z8+ nên chưa từng thấy (mọi số đo ở Mục 15.7/15.8 đều ở 1366×768). Gốc rễ: mức zoom thấp nhất chỉ nằm trong `build-offline-tiles.mjs` (`const ZOOM_MIN = 8` riêng), code runtime không biết. Sửa: `OFFLINE_TILE_MIN_ZOOM` export từ `tileProvider.ts`, script import dùng chung. Test: `tileProvider.spec.ts`. Kiểm chứng: Chrome headless 390px, log ngrok thấy đúng điện thoại thật đã gọi `/tiles/7/` 4 lần trước khi sửa.

**3. Điện thoại mất nền bản đồ ở mọi zoom tải qua mạng (z7, z11+), cả bản đồ rescuer — do Viettel chặn DNS, KHÔNG phải code.** DNS router nhà và **DNS Viettel hỏi thẳng (203.113.131.1)** đều trả `127.0.0.1`/`::1` cho `a.tile.openstreetmap.org` — và cả `wiki.openstreetmap.org`, tức chặn nguyên tên miền `openstreetmap.org`; Google DNS / Cloudflare trả IP thật. Router không có bộ lọc quảng cáo (tên miền quảng cáo phân giải bình thường). Laptop không tái hiện được vì đang bật Cloudflare WARP. Sửa: `TILE_URL` → `https://{s}.tile.openstreetmap.fr/hot/{z}/{x}/{y}.png` (style HOT do OSM France host — cùng dữ liệu OSM, không key, CORS `*` ở cả a/b/c, DNS Viettel không chặn, có tile tới z20, không lặp nhãn); `TILE_HOST_PATTERN` + attribution đổi theo; test khoá "không trỏ vào `*.openstreetmap.org`", "không dùng `tile.openstreetmap.de`" và "pattern cache khớp `TILE_URL`". Kiểm chứng: Chrome headless 390px zoom z7→z18, 0 ảnh hỏng, không lỗi CORS, **đã mở ảnh chụp xác nhận là bản đồ thật**.
- ⛔ **openstreetmap.de bị loại sau khi đã dùng thử (lỗi thật người dùng gặp: zoom hết cỡ → mất nền + toast "Không tải được nền bản đồ"):** ở z18 máy chủ `.de` trả **404 (text/html, KHÔNG kèm CORS)** tại nhiều vùng Lâm Đồng (có tile ở trung tâm Đà Lạt, không có ở vùng rừng). Vì app bật `crossOrigin`, trình duyệt báo **"lỗi CORS"** — gây hiểu nhầm, lỗi thật là "không có tile". `.fr` trả tile rừng đồng màu hợp lệ (103 B) ở đúng toạ độ đó. Bài học: khi đánh giá nguồn tile, kiểm tra **cả zoom sâu nhất app cho phép**, ở cả vùng thưa dữ liệu, không chỉ ở trung tâm thành phố.
- ⛔ **Carto Voyager bị loại vì bẫy giống OSM:** trả `HTTP 200 image/png` + CORS đầy đủ, nhưng ảnh in chữ **"API KEY REQUIRED"**. Agent từng đề xuất Carto sau khi chỉ kiểm header — **khi đánh giá nguồn tile, luôn MỞ ẢNH ra xem, không tin status/header**.
- ⚠️ **Đính chính:** trong phiên này từng ghi "Stadia cũng bị Viettel chặn DNS" — **SAI**. Do regex trích IP bắt nhầm chuỗi `::1` nằm bên trong địa chỉ IPv6 thật (`2600:3c15:e001:69::1`). Kết luận về `openstreetmap.org` vẫn đúng vì kết quả có `127.0.0.1` rõ ràng. Khi soi DNS sinkhole, đọc nguyên output `nslookup`, đừng grep `::1`.
- Bộ tile đóng gói z8–10 trong `public/tiles/` vẫn là tile tải từ OSM trước khi đổi — giữ nguyên có chủ đích (không phải tải hàng loạt lần nữa). Hệ quả: zoom 10 → 11 bản đồ đổi style (OSM chuẩn → HOT), cùng dữ liệu. `build-offline-tiles.mjs` giờ thay `{s}` bằng `a` thay vì xoá — host trần `tile.openstreetmap.fr/hot/` trả 404.
- Máy chủ tình nguyện vẽ tile zoom sâu **theo yêu cầu**: lần đầu xem một vùng ở z16+ có thể chậm vài giây.
- Vận hành: `dev-dist/sw.js` chỉ sinh lại khi **khởi động lại `npm run dev`** — chưa restart thì SW lúc dev vẫn mang pattern cũ (tile vẫn tải được, chỉ không cache). Test điện thoại qua ngrok cần `frontend/.env` dùng đường dẫn tương đối (`VITE_API_BASE_URL=/api`, `VITE_SOCKET_URL=/`) — `http://localhost:3000` trên điện thoại là chính điện thoại → "Không thể kết nối máy chủ".

**Bổ sung 2026-09-18 — zoom hết cỡ vẫn mất nền + toast, cả với `.fr/hot`.** Nhận định "`.fr` trả tile rừng hợp lệ ở z18" ở trên là **SAI** (chỉ thử 1 điểm). Đo lại nhiều điểm: `.fr/hot` trả **404 bền vững** (thử lại vẫn 404, không phải đang vẽ) ở vùng thưa dữ liệu — rừng (107.9, 11.75) từ z16, Phú Quý từ z17, Phan Thiết ở z18; chỉ trung tâm Đà Lạt đủ tới z18. Trang 404 của `.fr` CÓ kèm CORS `*`. Sửa: `utils/tileLayer.ts` → class `LopTileNen`, tile là `<div>` bọc `<img>`; tile lỗi thì lùi về tile cha (tối đa 4 mức) và phóng to đúng phần tương ứng — chỉ báo `tileerror` (→ toast) khi lùi hết vẫn lỗi. URL tile cha ghép bằng `L.Util.template(TILE_URL)` vì `getTileUrl()` gốc lấy z từ zoom hiện tại của map, bỏ qua `coords.z`. Test `tileLayer.spec.ts` (đỏ → xanh); ảnh chụp Chrome headless z18: rừng có nền (mờ, phóng từ z15), Đà Lạt sắc nét, 0 tileerror. Bài học: đánh giá nguồn tile phải thử **nhiều vùng**, không chỉ 1 điểm. ⚠️ Lúc kiểm chứng, agent đặt profile Chrome headless trong `frontend/` → watcher Vite gặp `EBUSY` và **làm sập `npm run dev`** — luôn để profile/ảnh tạm ngoài thư mục dự án.

**Còn nợ:**
- [ ] Kiểm chứng trên điện thoại thật qua Wi-Fi Viettel, **tắt Private DNS**, sau khi restart `npm run dev` — chưa làm.
- [ ] 4G Viettel có bị chặn giống vậy không; Viettel có chặn cả theo IP không (laptop bật WARP nên không thử được) — chưa rõ.
- [ ] Điều khoản sử dụng của `tile.openstreetmap.fr/hot` chưa đọc được (wiki OSM liệt kê điều khoản cũng bị Viettel chặn). Đây vẫn là máy chủ **tình nguyện, không SLA** — lời giải cho đồ án. Triển khai thật cần nguồn có API key + giới hạn referrer, hoặc backend làm proxy tile (Mục 15.7 việc #4).

### 15.13 Nâng cấp (2026-09-22) — dẫn đường thật trên bản đồ cho RescuerView (GraphHopper tự host)

> **Thay thế/nâng cấp quyết định ở Mục 15.9** ("RescuerView: đường thẳng + chỉ đường ngoài" —
> phương án A đã chọn lúc đó vì chưa có hạ tầng routing riêng). Quang yêu cầu dẫn đường thật
> ngay trên bản đồ trong app, không mở Google Maps, theo hướng tự chủ routing giống Grab
> (nhưng dùng dữ liệu mở OSM, không tự thu thập dữ liệu như Grab thật — đã nói rõ với Quang,
> tránh hiểu nhầm khi bảo vệ đồ án). Mục 15.9 KHÔNG bị xoá — giữ làm lịch sử audit, chỉ không
> còn là trạng thái hiện tại của RescuerView nữa.
>
> **Đổi hướng trong cùng phiên làm việc:** thiết kế ban đầu là tự host GraphHopper trên Oracle
> Cloud Always Free VM (đã viết xong `infra/graphhopper/` — script setup, config, systemd,
> Nginx). Quang hỏi "có cách nào không cần chạy máy ảo không" → đổi sang gọi thẳng
> **OpenRouteService** (dịch vụ định tuyến OSM miễn phí, không cần quản lý server nào) —
> **đánh đổi có chủ đích:** đổi lấy sự đơn giản (không VM, không SSH, không systemd) bằng việc
> phụ thuộc vào một bên thứ 3 (giới hạn quota, có thể đổi điều khoản). `infra/graphhopper/`
> đã bị xoá vì không còn dùng — không để lại infra chết trong repo.

**Kiến trúc:** `RescuerView.vue` → `routingService.ts` → `GET /api/routing/route` (JWT + role
`rescuer`) → `RoutingService` (`backend/src/routing/`) → **OpenRouteService**
(`api.heigit.org`, HeiGIT — Viện Địa tin học Đại học Heidelberg, dựa trên dữ liệu OSM) qua
`POST .../v2/directions/driving-car/geojson`, xác thực bằng header `Authorization: <ORS_API_KEY>`.

**Vì sao KHÔNG cho frontend gọi thẳng ORS:** key sẽ phải nhúng vào bundle Vite (public, ai
cũng đọc được từ DevTools) — mất kiểm soát quota free tier. Giống pattern eSMS đã có sẵn (cũng
qua backend, không lộ secret ra FE).

**Đã xác nhận trực tiếp (gọi thử endpoint thật, KHÔNG đoán theo tài liệu)** vì trang docs
tương tác của ORS (`openrouteservice.org/dev`) là SPA khó cào tự động: base URL đúng là
`https://api.heigit.org/openrouteservice/v2/directions/{profile}` (không phải
`api.openrouteservice.org` như nhiều tài liệu cũ trên mạng vẫn ghi — HeiGIT đã gộp domain),
`POST .../geojson` với body `{coordinates: [[lng,lat],[lng,lat]], instructions: true}` (đã thử
gọi không kèm key, nhận đúng `401 "Authorization field missing"` — xác nhận URL/body hợp lệ,
chỉ thiếu xác thực). `language: "vi"` gửi kèm — **đã xác nhận hoạt động thật với API key thật**
(xem "Đã test với ORS_API_KEY THẬT" bên dưới): ORS trả hướng dẫn rẽ đúng tiếng Việt.

**Route thật là lớp NÂNG CAO, không thay fallback đang chạy tốt:** đường chim bay
(`utils/geo.ts`) vẫn vẽ ngay lập tức, không chờ mạng. Route thật tải bất đồng bộ, cùng nhịp
30s với việc gửi GPS đội lên server (không tạo interval riêng, tránh dội request thừa vào free
tier ORS mỗi lần GPS nhích vài mét) + tải lại ngay khi đổi nhiệm vụ đang chọn. Lỗi (thiếu
`ORS_API_KEY`, hết quota free tier, ORS lỗi/mất mạng...) → `routingService.ts` **nuốt lỗi, trả
`null`**, map tự lùi về đường chim bay — không throw, không toast (thêm cờ `khongHienToastLoi`
mới vào interceptor toàn cục `http.ts`, vì interceptor cũ hiện toast cho MỌI lỗi kể cả 503, sẽ
spam "Máy chủ đang gặp sự cố" mỗi 30 giây cho một tính năng vốn dĩ chỉ là nâng cao). Link "Chỉ
đường (Google Maps)" giữ nguyên làm phương án cuối cùng. **(Từ 2026-10-06 link chỉ hiện khi đường bộ trong app
không dùng được — xem Mục 15.18.)**

**Bẫy toạ độ, cùng họ với `ST_MakePoint(lng, lat)` ở PostGIS:** ORS nhận VÀ trả toạ độ theo
CÙNG chuẩn GeoJSON `[lng, lat]` (khác GraphHopper, nơi request "lat,lng" nhưng response
"lng,lat" — 2 chiều khác nhau trong 1 API). Dù ORS nhất quán hơn, `Leaflet` vẫn dùng
`[lat, lng]` nên `RoutingService.findRoute()` (`backend/src/routing/routing.service.ts`) vẫn
phải đảo lại geometry response trước khi trả cho frontend — xem comment cảnh báo trong code.

**Đã tra thật OSM có đủ dữ liệu đường không (Overpass API, không đoán):** khung toạ độ bao
Lâm Đồng mới (9.97–12.81°N, 107.21–109.09°E) có **217.619 đoạn đường tổng**, trong đó
**163.798 (~75%) là đường ô tô đi được** (`primary/secondary/tertiary/residential/
unclassified/service`), phần còn lại là đường mòn/lối đi bộ. Mật độ tổng thể ổn, đặc biệt
quanh Đà Lạt/Bảo Lộc/Phan Thiết (đô thị, du lịch, được cộng đồng OSM vẽ kỹ). **Chưa kiểm
chứng được** từng xã cụ thể (Overpass API công khai bị rate-limit khi thử so sánh Đà Lạt vs 1
vùng xa) — nghi ngờ hợp lý là các xã vùng sâu/miền núi thuộc phần Đắk Nông cũ sáp nhập vào có
thể thưa dữ liệu hơn. Đã dặn Quang tự kiểm nhanh 2-3 xã hay dùng để demo bằng
[Overpass Turbo](https://overpass-turbo.eu) trước khi bảo vệ đồ án.

**File mới:**
- Backend: `backend/src/routing/{routing.service.ts, routing.controller.ts, routing.module.ts, dto/route-query.dto.ts, routing.service.spec.ts}` — role `rescuer`, trả 503 (không crash boot) khi thiếu `ORS_API_KEY`/lỗi mạng/ORS không tìm được tuyến. `env.validation.ts` + `.env.example` thêm `ORS_API_KEY` (optional, giống pattern ESMS_*).
- Frontend: `frontend/src/services/routingService.ts` (nuốt lỗi, trả `null`); `http.ts` thêm cờ `khongHienToastLoi`; `RescueMap.vue` thêm prop `routeThat` (vẽ liền nét khi có, lùi về `route` chấm chấm khi không); `RescuerView.vue` gọi `layTuyenDuongThat`, hiện khoảng cách/ETA thật + danh sách hướng dẫn rẽ (tối đa 8 bước, có "+N bước nữa") **(danh sách chữ này sau đó đã được thay bằng giọng đọc —
xem Mục 15.18)**.

**Đã kiểm chứng (2026-09-22):** backend `npm run build`/`npm test` (4 test cho `RoutingService`:
đảo đúng toạ độ lng/lat→lat/lng, 503 khi thiếu key, 503 khi axios lỗi/timeout, 503 khi
`features` rỗng — tổng 49 test pass)/`eslint` (không `--fix`) đều sạch. Frontend `npm run
build` (gồm `vue-tsc -b`)/`npm test` (41 test pass)/`eslint` đều sạch. **Test qua browser
thật** (Chrome headless, dev server thật, JWT ký tay bằng `JWT_SECRET` thật — không sửa mật
khẩu tài khoản nào trong DB): đăng nhập rescuer có nhiệm vụ active thật (SOS y tế thật, đội
"Xuân Hương 2"), map hiển thị SOS đúng, không lỗi console, không toast lặp.

**Đã test với `ORS_API_KEY` THẬT (Quang gửi key ngay sau đó, cùng phiên) — xác nhận toàn bộ
chuỗi hoạt động đúng, không còn là giả định:**
- Gọi thẳng ORS bằng script cô lập: `POST .../geojson` trả `200`, `distance=2433.2m`,
  `duration=189.3s`, 79 điểm toạ độ, **`language: 'vi'` hoạt động thật** — instruction thật là
  *"Đi theo hướng Hướng tây trên đường Trần Quốc Toản"* (không còn là "best-effort chưa xác
  nhận" như ghi trước đó ở đoạn "Bẫy toạ độ" bên trên).
- Gọi qua đúng `GET /api/routing/route` (dev server backend thật, JWT hợp lệ cho rescuer
  `0900000222`, từ vị trí đội "Xuân Hương 2" tới SOS thật cách ~3.7km chim bay): `200 OK`,
  `distance_meters: 7091`, `duration_seconds: 599`, `geometry` đúng thứ tự `[lat, lng]` (số
  đầu ~11.95xx, số sau ~108.44xx — khớp Đà Lạt, không bị đảo ngược) — xác nhận
  `RoutingService.findRoute()` đảo toạ độ đúng qua toàn bộ chuỗi thật, không chỉ qua unit test
  mock. Route thật dài hơn hẳn đường chim bay (7km vs 3.7km) vì đi theo đường thật, không phải
  do lỗi — đúng như kỳ vọng.
- **Vẫn chưa test được:** GPS thật trên trình duyệt di động (Chrome headless trong session này
  không giả lập được `watchPosition` sau khi component đã mount) và giao diện thật trên điện
  thoại (route liền nét + panel hướng dẫn rẽ hiển thị đúng trên màn hình nhỏ).

**Còn nợ, Quang tự làm:**
- [x] ~~Đăng ký free tier + điền `ORS_API_KEY`~~ — xong, đã điền vào `backend/.env` và test thành công (xem trên).
- [ ] Test trên điện thoại thật với nhiệm vụ active thật — xác nhận route liền nét + panel hướng dẫn rẽ hiển thị đúng trên màn hình nhỏ, và tự kiểm 2-3 xã hay demo bằng Overpass Turbo (xem phần "Đã tra thật OSM" ở trên).
- [ ] Đọc kỹ điều khoản/hạn mức free tier của ORS trước khi demo đông người dùng cùng lúc (hội đồng bảo vệ, nhiều rescuer test song song) — free tier có giới hạn request/phút, request/ngày.

**Bổ sung (2026-09-22, cùng ngày) — giới hạn `/api/routing/route` chỉ trong phạm vi tỉnh Lâm
Đồng:** Quang hỏi có file `lam_dong_data.json` (kinh độ/vĩ độ toàn bộ xã/phường sau sáp nhập)
muốn dùng để "tìm đường trong phạm vi bao quanh". File đó **không tồn tại trong repo** (đã
`glob` xác nhận) — nhưng dữ liệu tương đương **đã có sẵn**: `wards.boundary`
(GEOMETRY(MultiPolygon,4326), PostGIS) phủ đúng 123 xã/phường Lâm Đồng mới, hợp của toàn bộ
ward chính là ranh giới tỉnh. Không cần thêm file/bảng nào — dùng lại nguồn này.

Đã hỏi rõ mức độ mong muốn (2 hướng khác hẳn nhau): **(1) validate đầu vào** — kiểm tra 2 điểm
trước khi gọi ORS, không nằm trong tỉnh thì từ chối luôn, không đổi cách route được tính; hay
**(2) ép engine chỉ đi đường bên trong ranh giới** — không khả thi hợp lý với ORS hosted (chỉ
có `avoid_polygons` để TRÁNH 1 vùng, không có "chỉ định tuyến trong vùng này"; muốn làm được
phải tính vùng "ngoài ranh giới" làm vùng tránh — phức tạp, tốn quota, và không cần thiết vì
SOS/đội cứu hộ vốn luôn ở trong tỉnh). Quang chọn **(1)**.

**Đã triển khai (1):** `GisService.isPointInProvince(lat, lng)` mới
([gis.service.ts](backend/src/gis/gis.service.ts)) — `SELECT EXISTS(... WHERE
ST_Contains(boundary, ST_SetSRID(ST_MakePoint($lng,$lat),4326)))` trên bảng `wards`.
`RoutingService.findRoute()` gọi hàm này cho CẢ 2 điểm (song song, `Promise.all`) **trước** khi
gọi OpenRouteService — điểm nào ngoài tỉnh (VD: toạ độ Hà Nội) → `400 BadRequestException`
"Điểm xuất phát hoặc điểm đến nằm ngoài phạm vi tỉnh Lâm Đồng — không tìm đường", **không gọi
ORS** (đỡ tốn quota free tier cho toạ độ chắc chắn sai). `RoutingModule` import `GisModule` để
inject được `GisService`. Phía frontend **không cần sửa gì** — `routingService.ts` đã nuốt mọi
lỗi (400 lẫn 503) và trả `null`, tự lùi về đường chim bay, không phân biệt 2 mã lỗi này.

Kiểm chứng: thêm `gis.service.spec.ts` (mới — trước đây `GisService` chưa có test nào, xem nợ
đã ghi ở Mục 15.9) + 2 test trong `routing.service.spec.ts` (chặn khi điểm đi/điểm đến ngoài
tỉnh, không gọi axios) — tổng 53 test BE pass, `npm run build`/`eslint` (không `--fix`) sạch.
`docs/api-contract.md` Mục 3 cập nhật thêm response `400`.

### 15.14 Tính năng mới (2026-09-25) — Quản lý cảnh báo/chặn đường (3/4 việc "admin" liệt kê ở
Mục 11) + hoàn thiện Thống kê tổng quan (2/4)

> Tiếp nối danh sách 4 việc "hệ thống giám sát tổng quan (commander)" mà audit trước đó xác
> nhận CHƯA hề tồn tại (không bảng DB, không backend, không frontend): (1) Quản lý người dùng —
> xong ngày 2026-09-25 cùng phiên trước Mục này (`UsersController`, `UsersView.vue`, route
> `/users`); (2) Thống kê tổng quan — xong cùng ngày (`GisService.getStats()`,
> `StatsView.vue`, route `/stats`); (3) Quản lý cảnh báo/chặn đường — xong trong Mục này; (4)
> Cấu hình hệ thống/xem log — CHƯA làm, để lại cho phiên sau.

**Thiết kế:** commander chọn 1 điểm trên bản đồ + bán kính (hình tròn, không phải vẽ polygon
tay — đơn giản cho việc đánh dấu nhanh) để đánh dấu sạt lở/cây đổ/ngập lụt/nguy hiểm khác.
Cảnh báo hiện cho MỌI vai trò đã đăng nhập xem (an toàn thực địa, không chỉ commander), nhưng
chỉ commander tạo/gỡ được. Điểm khác biệt với 1 CRUD đơn thuần: cảnh báo active được buffer
bằng PostGIS (`ST_Buffer` theo mét thật, không phải độ kinh/vĩ) thành `avoid_polygons` gửi cho
OpenRouteService — `RoutingService.findRoute()` (RescuerView, Mục 15.13) tự động TRÁNH vùng
cảnh báo khi tính đường, đúng yêu cầu gốc của Quang ("để thuật toán tìm đường khác đi").

**Bảng mới:** `gis/09-create-road-hazards.sql` — `road_hazards` (type, description, location,
radius_meters ≤5000m, ward_code tự suy ra qua trigger `set_ward_code_from_location()` DÙNG LẠI
từ `03-migrate-existing-tables.sql`, created_by, is_active, resolved_at), GiST index, RLS bật
không policy (cùng cách làm với `rescue_teams`). **Cần tự chạy trên Supabase SQL Editor** (agent
không tự chạy migration lên DB thật — cùng quy ước đã áp dụng cho 05/06/07/08) — SAU 01-03.

**Backend:** `backend/src/hazards/` (`hazards.service.ts`, `hazards.controller.ts`,
`hazards.module.ts`, `hazard.types.ts`, `dto/create-hazard.dto.ts`) — `GET /api/hazards` (mọi
role, active only), `GET /api/hazards/all` (commander, gồm đã gỡ), `POST /api/hazards`
(commander), `PATCH /api/hazards/:id/resolve` (commander, soft — set `is_active=false`, không
hard-delete, giữ lịch sử audit giống `is_flagged` thay vì xoá). Tạo/gỡ cảnh báo phát
`notification:system` (Mục 8 — type đã định nghĩa từ lâu nhưng CHƯA từng được emit ở đâu, xem
audit cũ) qua `SosGateway.emitSystemNotification()` mới thêm — bắn tới `province:lamdong` +
`ward:{code}` nếu suy ra được xã.

`HazardsService.findActiveAvoidPolygons()` gộp `ST_Buffer(location::geography,
radius_meters)` của mọi cảnh báo active thành 1 GeoJSON MultiPolygon; `RoutingService` gọi hàm
này và gắn vào `options.avoid_polygons` trong request ORS — bỏ hẳn field `options` (không gửi
mảng rỗng) khi không có cảnh báo nào, tránh phải đoán ORS xử lý mảng rỗng ra sao.

**⚠️ CHƯA xác nhận trực tiếp `options.avoid_polygons` với ORS thật** (khác base URL/coordinate
order/alternative_routes ở Mục 15.13, đều đã gọi thử endpoint thật) — `api.heigit.org` không
kết nối được từ môi trường lúc viết tính năng này (`ECONNREFUSED`, đã thử cả qua Bash lẫn qua
trình duyệt, DNS phân giải đúng IP thật nên không phải kiểu bị chặn DNS như Viettel ở Mục
15.12 — nhiều khả năng ORS tạm ngừng hoạt động lúc đó). Tham số này là hành vi ORS Directions
API đã ổn định/tài liệu hoá từ lâu nên triển khai theo đúng tài liệu, nhưng nếu sai cú pháp,
catch sẵn có vẫn bắt được và trả 503 (frontend lùi về đường chim bay, không vỡ tính năng
chính) — **cần Quang tự verify lại với `ORS_API_KEY` thật ngay khi ORS truy cập được**, ghi
tiếp vào Mục này.

**Frontend:** `hazardsService.ts` (4 hàm khớp 4 endpoint). `RescueMap.vue` thêm prop `hazards`
(vẽ `L.circle` bán kính MÉT THẬT — khác `L.circleMarker` bán kính pixel đã dùng cho SOS/đội —
cùng bán kính PostGIS đang dùng để tính `avoid_polygons`, không phải ước lượng riêng ở FE) +
prop `placingHazard` (đổi con trỏ crosshair, click bản đồ emit `pick-location` thay vì hành vi
khác). `DashboardView.vue` thêm tab thứ 2 ở panel phải ("Cảnh báo/chặn đường") + nút "+ Đánh
dấu cảnh báo" (bật chế độ chọn điểm) + modal tạo cảnh báo (loại/bán kính/mô tả) + nút "Gỡ cảnh
báo" cho từng cảnh báo active. `RescuerView.vue` chỉ hiển thị read-only (`layCanhBaoDangHoatDong()`,
không có quyền sửa) — để rescuer hiểu TẠI SAO route thật đôi khi đi vòng.

**Kiểm chứng:** Backend — `hazards.service.spec.ts` (9 test, mock đúng hình dạng tuple
`UPDATE...RETURNING` theo bài học đã ghi ở Mục 15.11) + 2 test mới trong
`routing.service.spec.ts` (có/không avoid_polygons trong body ORS) — tổng 75 test BE pass,
`npm run build`/`eslint` (không `--fix`) sạch. Frontend — build/`vue-tsc`/eslint/41 test đều
sạch. **Test qua browser thật** (dev server thật, JWT commander thật) — xác nhận toàn chuỗi
wiring đúng dù bảng chưa tồn tại trên Supabase: `GET /api/hazards/all` → 500 "relation
road_hazards does not exist" (đúng như kỳ vọng, KHÔNG phải lỗi code — Postgres parse SQL
thành công, chỉ thiếu bảng); UI không crash, hiện "Chưa có cảnh báo nào." + toast lỗi chung
đúng 1 lần (không lặp); bấm "+ Đánh dấu cảnh báo" → crosshair → click bản đồ → modal hiện đúng
toạ độ thật click được (11.80821, 108.71817) → submit → log backend xác nhận
`INSERT INTO road_hazards` nhận đúng tham số theo đúng thứ tự `ST_MakePoint(lng, lat)`
(`108.71817..., 11.80821...`) + `created_by` đúng UUID commander thật. **Cần Quang tự chạy
`gis/09-create-road-hazards.sql` trên Supabase để tính năng hoạt động thật** — sau đó test lại
toàn bộ luồng (tạo cảnh báo → route thật của rescuer đi vòng qua vùng đó) để xác nhận
avoid_polygons hoạt động đúng như tài liệu ORS.

**Còn nợ:**
- [x] Xác nhận `options.avoid_polygons` với ORS thật — **Đã xác nhận (2026-10-05)**, xem dưới.
- [x] Chạy `gis/09-create-road-hazards.sql` trên Supabase — xong, `GET /api/hazards/all` trả 200.
- [x] Test tạo cảnh báo chặn giữa route thật — **Đã xác nhận (2026-10-05)**, xem dưới.
- [x] Việc thứ 4/4 "Cấu hình hệ thống, xem log" — **Đã làm (2026-10-05)**, xem dưới.
- [ ] Màu marker đội cứu hộ trên `DashboardView` chưa tự cập nhật theo trạng thái đổi giữa
  phiên (nợ cũ từ Mục 15.11, không liên quan tính năng này, ghi lại để không quên).
- [ ] `hazard_resolved` trong nhật ký không biết AI gỡ (bảng `road_hazards` chưa có `resolved_by`)
  — hiện hiện "Hệ thống". Thêm cột nếu cần audit đầy đủ.

**Xác nhận avoid_polygons với ORS THẬT (2026-10-05, ORS đã online lại):** script
e2e qua HTTP thật (commander + rescuer JWT, backend chạy thật, DB thật): route gốc
(11.952,108.438 → 11.942,108.447) = 3253 m → tạo hazard `landslide` bán kính 150 m ngay điểm giữa
route (`POST /api/hazards` → 201, `ward_code` tự suy ra = 24781) → route lại = 3304 m, đi vòng, điểm gần
nhất của route mới cách tâm cảnh báo 887 m > 150 m → **ORS né đúng vùng**. Cảnh báo test đã tự gỡ
(`PATCH /resolve` → 200); dòng test còn lại trong DB ở trạng thái đã gỡ (hiện trong nhật ký).

### 15.14.1 Chọn đội theo đường bộ thật, né cảnh báo (2026-10-05)

**Lỗ hổng đã sửa:** `findNearestTeams()` (PostGIS) chỉ tính khoảng cách chim bay nên đội "gần nhất"
có thể bị sạt lở chặn mà vẫn được tự động phân công; chỉ tuyến đi của họ mới đi vòng (Mục 15.14).
**Cách làm** (`SosService.tryAutoAssignNearestTeam` + `RoutingService.pickBestTeamByRoad/estimateTravel`):
- Mỗi tầng bán kính (10 km lấy 3 đội, 20 km lấy 5 đội, theo SRS F-GIS-01) lấy các đội `available` gần nhất
  theo chim bay, tính **thời gian đi thật** từng đội qua ORS (đã né vùng cảnh báo), chọn đội **đến nhanh nhất**.
  Đội bị chặn hẳn bị loại; đội đã xét ở tầng 10 km không xét lại ở tầng 20 km. Đội đã `busy` (đã được phân
  công) không bao giờ là ứng viên vì `findNearestTeams` chỉ trả `available`.
- **Chọn theo thời gian đi thật chứ không phải "bị chặn thì loại":** đội có đường vòng nhỏ vẫn đủ điều kiện nếu
  vẫn nhanh nhất; chỉ khi vòng quá xa hoặc không có đường thì đội khác thắng. Timeline ghi rõ
  "~N phút, đã tránh vùng cảnh báo; bỏ qua K đội gần hơn vì đường bị chặn hoặc đi lâu hơn".
- **Không tốn quota ORS khi không có cảnh báo nào active** (giữ nguyên hành vi cũ, 0 lượt gọi).
- **Phân biệt "bị cảnh báo chặn" với "điểm không nằm gần đường nào"** (nạn nhân/đội giữa rừng, ORS cũng 404):
  khi ORS báo không có tuyến lúc né cảnh báo thì thử lại KHÔNG né; có đường → bị cảnh báo chặn thật (loại đội);
  vẫn không có đường → không liên quan cảnh báo, giữ đội gần nhất chim bay (không bỏ rơi SOS).
- ORS lỗi/hết quota → lùi về đội gần nhất chim bay. Mọi đội đều bị chặn ở cả 2 tầng → SOS giữ `pending`
  (log cảnh báo), commander phân công tay.
  ⚠️ **Cập nhật 2026-12-10 (Mục 15.35):** đội chỉ có đường XUYÊN vùng cảnh báo không còn bị loại hẳn — hết cả 2
  tầng mà không đội nào có đường sạch thì giao đội xuyên nhanh nhất (ghi rõ trong timeline) thay vì để `pending`.
  Dòng trên giữ làm lịch sử audit.
- Module: có vòng Sos → Routing → Hazards → Sos nên 3 module dùng `forwardRef`.

**Kiểm chứng:** 90 test BE (thêm 9: 6 cho `pickBestTeamByRoad`, 3 cho auto-assign) + lint/build sạch. Test thật với
ORS + DB thật (không tạo SOS để khỏi gửi SMS thật; gọi thẳng hàm chọn đội): nạn nhân (11.958,108.452), cảnh báo đặt
giữa tuyến của Xuân Hương 1: r=150 m → vẫn Xuân Hương 1 (4 phút); r=600 m → vẫn Xuân Hương 1 nhưng 8 phút
(đi vòng); r=1200 m → **chuyển sang Xuân Hương 2** (12 phút, bỏ qua 2 đội gần hơn); r=2500 m → cả 3 đội bị chặn,
không chọn ai. Không có cảnh báo: Xuân Hương 1 như cũ.

**Còn nợ / giới hạn đã biết:**
- [ ] **Chỉ áp dụng lúc TỰ ĐỘNG phân công khi tạo SOS.** Hai chỗ chưa làm: (a) danh sách gợi ý trong modal phân
  công tay của commander (`GET /api/gis/nearest-teams`) vẫn xếp theo chim bay; (b) cảnh báo mới tạo SAU khi đã phân
  công KHÔNG tự điều đội khác — đội đang trên đường chỉ đổi tuyến ở lần tải route kế tiếp. Tự đổi đội giữa chừng
  nguy hiểm hơn nên cần quyết định riêng.
- [ ] Mỗi lần tạo SOS khi có cảnh báo tốn tối đa 3 (tầng 1) + 5 (tầng 2) lượt ORS, cộng thêm lượt kiểm tra lại không
  né cảnh báo khi bị chặn — free tier có hạn mức, theo dõi nếu demo đông.

### 15.18 Link Google Maps chỉ còn là dự phòng + đo tuyến "nhanh nhất" (2026-10-06)

Quang hỏi lại: phần nạn nhân xem vị trí đội cứu hộ và phần đội cứu hộ tìm đường có hiển thị hết trên bản đồ của dự án,
không phải sang Google Maps không? Rà lại code thật thì cả hai đều vẽ bằng Leaflet của app, nhưng còn lệch 2 chỗ:
- **Link "Chỉ đường (Google Maps)" trên thẻ nhiệm vụ trước đây LUÔN hiện** (kể cả khi tuyến đường bộ đã vẽ trên bản
  đồ), và chú thích dưới bản đồ lúc ORS lỗi còn bảo bấm vào nó. Đã sửa (`RescuerView.vue`): toạ độ nạn nhân luôn hiện
  dạng chữ; link "Mở Google Maps (dự phòng)" chỉ hiện khi `hienLinkDuPhong = !routeThat && (gpsLoi || tuyenThatLoi)` —
  tức đường bộ trong app KHÔNG dùng được: không có GPS (từ chối quyền/lỗi/trình duyệt không hỗ trợ) hoặc lần tải tuyến
  thật gần nhất thất bại (ORS lỗi/thiếu key/mất mạng). Chưa có GPS lần đầu hoặc đang tải lần đầu thì CHƯA hiện (tránh
  hiện rồi biến mất sau 1–2 giây); tải lại sau lỗi cũng KHÔNG tắt link (`tuyenThatLoi` giữ tới khi một lần tải thành
  công) nên link không nháy mỗi 30 giây khi ORS còn hỏng. **Không bỏ hẳn link** vì khi ORS sập app chỉ còn đường chim
  bay, không dẫn đường được; nếu muốn bỏ hẳn thì xoá khối `<template v-if="hienLinkDuPhong">` ở thẻ nhiệm vụ.
- **"Ngắn nhất" thực ra là "nhanh nhất"** — backend không đặt `preference` cho ORS nên dùng mặc định. Đã đo 3 cặp điểm
  thật (Xuân Hương 2 → Đà Lạt, Xuân Hương 1 → Lâm Viên 1, Lâm Viên 1 → Xuân Hương 2): tuyến mặc định TRÙNG HỆT
  `fastest` ở cả 3; `shortest` ngắn hơn 0,2–2 km nhưng chậm hơn 2–7 phút (VD 13,4 km/25 phút so với 15,4 km/18 phút).
  Giữ nguyên mặc định: cứu hộ cần đến sớm nhất chứ không phải ít km nhất — đừng đổi sang `shortest`. Khi bảo vệ đồ án
  nên nói "tuyến nhanh nhất, tự né vùng cảnh báo".
- **Lệch tài liệu Mục 15.13 (không phải do đợt này)**: danh sách chữ hướng dẫn rẽ đã được thay bằng giọng đọc (Web
  Speech API, đọc khi cách điểm rẽ ≤ 60 m, cần máy có giọng tiếng Việt) — trên màn hình chỉ còn đường liền + khoảng
  cách/thời gian. Bản đồ rescuer chỉ hiện khi đang có nhiệm vụ.
- **Phía nạn nhân** (Mục 15.11 Fix #2): chấm xanh dương "Đội cứu hộ được phân công" ngay trên bản đồ `/map`, cập nhật
  bằng poll 20 giây nên trễ tối đa ~50 giây; chỉ có vị trí, không có đường/thời gian đến. Không dùng Google Maps ở
  bất kỳ chỗ nào của phía nạn nhân. ⚠️ **Cập nhật 2026-12-10 (Mục 15.35):** nạn nhân nay cũng thấy đường bộ +
  thời gian đến của đội (`GET /api/sos/:id/team-route`).
- **Kiểm chứng**: `RescuerView.spec.ts` mới (7 test, viết trước, đỏ 7/7 rồi xanh; FE tổng 62 test), eslint + vue-tsc +
  build sạch. Trên app thật, dùng một nhiệm vụ thử chèn bằng SQL trực tiếp (KHÔNG qua API nên không gọi eSMS, không phát
  socket; đã xoá ngay sau đó, DB về 0 SOS đang hoạt động): ORS hoạt động → 0 link, đường liền `#2563eb` + tuyến thay thế
  `#93c5fd` + 2 vùng cảnh báo đỏ vẽ trên bản đồ, "≈ 10,1 km theo đường bộ · ~12 phút"; ép ORS lỗi → link hiện, chú
  thích đổi, lùi về nét đứt; ORS phục hồi → link tắt, không nháy trong lúc tải lại; GPS bị từ chối → link hiện + chú
  thích GPS + 0 request tuyến. (Giả lập GPS bằng cách ghi đè `navigator.geolocation` ngay sau khi tải trang; ép ORS lỗi
  bằng cách bắt `XMLHttpRequest.open` của request tuyến.)
- **Còn nợ / giới hạn**:
  - [ ] Lần làm mới 30 giây mà thất bại thì tuyến đang hiển thị bị XOÁ (`routeThat` = null) thay vì giữ tuyến cũ thêm
    vài chục giây — ORS chập chờn một lần là đường liền biến mất, chỉ còn nét đứt + link dự phòng tới lần làm mới thành
    công kế tiếp. Chưa sửa.
  - [ ] Chưa thử trên điện thoại thật (GPS thật, giọng đọc tiếng Việt, bấm link dự phòng mở app Google Maps).

### 15.17 Báo cáo cộng đồng — camera bắt buộc, thông báo realtime, gộp báo cáo trùng, lịch sử (2026-10-05)

Hoàn thiện 3 khoản nợ của Mục 15.16 và siết độ xác thực theo yêu cầu của Quang: người dân báo sạt lở **phải cho
phép camera và chụp ảnh tại hiện trường**, quản trị viên được báo ngay, và **chỉ khi quản trị viên xác nhận** mới
đánh dấu đoạn đường nguy hiểm lên bản đồ chung (luồng duyệt này đã có từ 15.16).
- **Migration `gis/11-hazard-reports-dedupe.sql`** (đã chạy trên Supabase 2026-10-05, 1 transaction, chỉ thêm
  mới): cột `hazard_reports.duplicate_of` (FK tự tham chiếu, `ON DELETE SET NULL`) + index một phần.
- **Camera bắt buộc, chụp trực tiếp**: `components/report/CameraCapture.vue` dùng `getUserMedia` (ưu tiên camera
  sau, `audio:false`), CỐ Ý không có `<input type=file>` và không dùng thuộc tính `capture` (đó chỉ là gợi ý,
  nhiều trình duyệt vẫn cho chọn ảnh trong thư viện). Nút chụp chỉ bật sau khung hình đầu tiên; chụp xong tắt
  camera ngay; tự tắt khi đổi tab. Lỗi được phân loại ở `utils/camera.ts` (từ chối quyền / không có camera /
  đang bị app khác dùng / không phải ngữ cảnh bảo mật). Vị trí GPS được **lấy lại ngay lúc bấm chụp**. Backend
  nay **bắt buộc có ảnh** (400 nếu thiếu).
  ⚠️ **Giới hạn trung thực**: server không phân biệt được ảnh chụp trực tiếp hay tải lên — ai gọi thẳng API vẫn gửi
  được ảnh bất kỳ. Ràng buộc camera tăng độ tin cậy với người dùng bình thường, KHÔNG thay bước commander xác
  minh. Camera chỉ chạy trên HTTPS hoặc localhost: demo qua ngrok được, mở bằng `http://192.168.x.x` thì không.
- **Thông báo realtime cho quản trị viên**: 2 sự kiện socket mới `hazard-report:new` / `hazard-report:reviewed`,
  chỉ bắn vào room `province:lamdong` (commander) — tên/SĐT người báo và vị trí không đi tới dân/cứu hộ. Dashboard:
  toast, tab "Báo cáo chờ duyệt" nhấp nháy khi đang ở tab khác (KHÔNG tự chuyển tab — đang xử lý SOS thì không bị
  giật sang chỗ khác), `(N)` ở tiêu đề tab trình duyệt, hàng đợi tự làm mới chạy nền. Kiểu dữ liệu ở
  `shared/socket-events.types.ts` — nhớ sửa đủ **3 bản** (`shared/`, `backend/src/common/`, `frontend/src/shared/`).
- **Gộp báo cáo trùng**: cùng `type`, ≤ 100 m (`DUPLICATE_RADIUS_M`), so với báo cáo CHỜ DUYỆT cũ nhất chưa bị
  gộp. Việc chọn báo cáo chính nằm **ngay trong câu `INSERT ... SELECT`** (không tra cứu rồi mới chèn) để thu hẹp
  khe hở đua giữa 2 người gửi cùng lúc. Duyệt/từ chối báo cáo chính áp dụng cho cả nhóm; thao tác trực tiếp lên
  báo cáo đã gộp → 409. Báo cáo "mồ côi" (báo cáo chính đã đổi trạng thái) vẫn hiện thành mục riêng để không bị
  bỏ sót. Một người không tự gộp vào chính mình (409). Người gửi được báo "đã gộp, N người cùng báo".
- **Lịch sử**: `ReportModerationPanel.vue` có bộ lọc Chờ duyệt / Đã duyệt / Từ chối, phân trang (`limit` ≤ 100,
  `offset`); mục lịch sử cho biết người duyệt, ghi chú, mức Đỏ/Vàng, cảnh báo còn hoạt động hay đã gỡ. Người báo
  xem được trạng thái + ghi chú của quản trị viên ở "Báo cáo của tôi". API: `docs/api-contract.md` Mục 3.
- **Kiểm chứng**: BE 123 test / 12 suite (thêm: gộp/không gộp, cascade duyệt-từ chối, 409 báo cáo đã gộp, tự báo
  trùng, phân trang, gateway chỉ bắn vào room commander), FE 55 test (từ 47: thêm 8 test của `camera.spec.ts`);
  eslint + tsc/vue-tsc + build sạch. E2E qua HTTP + socket.io-client: 37 kiểm tra đạt. Giao diện thật trong trình
  duyệt (2 tab: commander + nạn nhân giả lập 375×812, giả lập `getUserMedia`/`getCurrentPosition`): GPS lỗi → khoá
  gửi; camera bị từ chối → hướng dẫn cấp quyền, vẫn không gửi được; chụp → xem trước + camera tắt + GPS lấy lại;
  chụp lại; gửi → tab commander nhận toast + nhấp nháy + `(1)` ở tiêu đề; nhóm 2 người → 1 mục với 2 ảnh; duyệt
  cả nhóm (Vàng) → icon vàng + mục lịch sử đúng; từ chối cả nhóm / từ chối đơn → mục "Từ chối"; người báo thấy ghi chú.
- **Bài học test**: (1) `App.vue` bọc `RouterView` trong `<transition mode="out-in">` — khi khung trình duyệt bị
  ẩn, `requestAnimationFrame` không chạy nên chuyển cảnh SPA treo ở trang cũ (URL đã đổi nhưng DOM chưa); khi test
  hãy tải thẳng URL thay vì bấm link. (2) Mỗi truy vấn Supabase từ xa ~350 ms, duyệt cả nhóm mất 3–4 s — đọc DOM
  ngay sau khi bấm sẽ thấy trạng thái cũ, phải chờ trạng thái đổi chứ đừng chờ một khoảng cố định.
- **Còn nợ / giới hạn**:
  - [ ] **Chưa thử camera thật trên điện thoại** (mới giả lập `getUserMedia` bằng canvas). Cần thử iPhone Safari và
    Chrome Android qua HTTPS (ngrok): cấp/từ chối quyền, camera sau, xoay màn hình, trình duyệt trong Zalo/Facebook.
  - [ ] Thông báo realtime chỉ có khi **Dashboard đang mở** (không có push/âm thanh/Notification API; các trang
    commander khác như /users, /stats không nghe sự kiện). Commander đóng tab thì chỉ thấy khi mở lại Dashboard.
  - [ ] Chưa có hộp xác nhận khi "Duyệt/Từ chối cả nhóm" — bấm nhầm tác động tới cả N người báo, và chưa có thao
    tác hoàn tác (chỉ sửa được bằng SQL).
  - [ ] Bán kính gộp 100 m là hằng số, chưa cấu hình được; 2 điểm sạt khác nhau cùng loại cách < 100 m sẽ bị gộp.
  - [ ] Danh sách báo cáo chạy 2 truy vấn tuần tự (~1 s với Supabase từ xa, lần đầu ~3 s do kết nối nguội); nếu
    chậm khi triển khai thật thì gộp truy vấn "báo cáo đã gộp" vào truy vấn chính.
  - [x] **Dữ liệu thử còn lại trong DB thật** (đếm 2026-10-05): 17 dòng `hazard_reports` (7 đã duyệt, 10 từ chối;
    TOÀN BỘ là dữ liệu thử, mô tả chứa "E2E"/"UI-TEST"), trong đó 4 dòng đứng tên 1 tài khoản người dùng thật
    của nhóm (đã ẩn tên + số điện thoại trong tài liệu này); 30 dòng `road_hazards` đã gỡ. Chưa xoá vì xoá dữ liệu trên DB thật cần Quang đồng ý. — **Đã xoá (2026-10-15, người dùng xác nhận từng nhóm):** toàn bộ 17 `hazard_reports` + toàn bộ 32 `road_hazards` (30 đã gỡ + 2 đang bật ở dòng dưới), 1 transaction có kiểm số dòng trước khi xoá. **Cố ý GIỮ:** 20 SOS cũ đã huỷ/hoàn tất + 36 dòng timeline (dữ liệu cho trang Thống kê/heatmap khi bảo vệ) và 14 tài khoản tên thử (Repro Tester, Test Commander, CORS Test, Race A/B/B2...).
  - [x] **2 cảnh báo ĐỎ đang hoạt động không phải do bài test này tạo** — `aae9a47c…` ("Sạt lở taluy, đá lăn xuống
    đường (demo)", r=300 m, ward 24805) và `44eb9f44…` ("Điểm Sạt lở", r=200 m, ward 24781, tạo 15:03 bởi tài
    khoản Admin Local). Cảnh báo đỏ làm tuyến đi né và ảnh hưởng chọn đội tự động (Mục 15.14.1): nếu là dữ liệu
    thử thì gỡ ở Dashboard → "Cảnh báo/chặn đường" → "Gỡ cảnh báo".
  - ℹ️ Phát hiện ngoài phạm vi (đã tách thành việc riêng, chưa sửa): `MapView.vue` (dòng ~296, ~321) gọi
    `GET /api/rescue-teams` cho cả nạn nhân → 403 + toast "Không có quyền truy cập" mỗi lần mở `/map`.

### 15.16 Báo cáo cộng đồng (crowdsourcing) + cảnh báo đỏ/vàng (2026-10-05)

Yêu cầu: người dân/tình nguyện viên báo sạt lở từ điện thoại — tự lấy GPS, đính kèm ảnh, lưu "Chờ duyệt",
quản trị viên xác minh rồi mới hiện icon đỏ/vàng lên bản đồ chung.
- **Migration `gis/10-hazard-reports-and-severity.sql`** (đã chạy trên Supabase 2026-10-05, trong 1 transaction,
  chỉ thêm mới): bảng `hazard_reports` (ảnh `BYTEA` + `image_mime`, `accuracy_m`, `status`
  pending/approved/rejected, `reviewed_by/at`, `hazard_id`, `ward_code` qua trigger) và cột
  `road_hazards.severity` (`blocked` = ĐỎ mặc định, `caution` = VÀNG).
- **Đỏ/vàng = mức độ**: đỏ chặn đường (vào `avoid_polygons`, tuyến đi né); vàng chỉ hiển thị, `findActiveAvoidPolygons`
  lọc `severity='blocked'` nên vàng KHÔNG làm tuyến đi vòng. Cảnh báo cũ tự thành đỏ.
- **Backend** `backend/src/hazard-reports/`: `POST /api/hazard-reports` (multipart, mọi role đăng nhập; 10/giờ/user,
  tối đa 5 báo cáo chờ duyệt, toạ độ ngoài tỉnh bị chặn), `GET /mine`, `GET ?status=` (commander), `GET /:id/image`
  (commander hoặc chủ báo cáo), `PATCH /:id/approve|reject` (commander). Duyệt = `UPDATE ... WHERE status='pending'`
  "chiếm" báo cáo trước rồi mới tạo cảnh báo (2 commander bấm cùng lúc không sinh trùng; lỗi tạo cảnh báo thì trả về
  pending). Chi tiết: `docs/api-contract.md` Mục 3.
- **Ảnh**: nén ở trình duyệt (cạnh dài ≤1280px, JPEG q0.75, đồng thời bỏ EXIF) → backend kiểm **magic bytes**
  (không tin Content-Type), chỉ JPEG/PNG/WebP ≤2MB; SVG/HTML giả danh ảnh bị 400. Lưu thẳng DB (không cần dịch vụ lưu
  trữ, không mất khi deploy lại) và chỉ đọc qua `GET /:id/image` có phân quyền (không SELECT trong danh sách).
- **Frontend**: `/report` (`ReportView.vue`, mobile-first): vị trí lấy tự động bằng Geolocation (không cho gõ tay),
  **không gửi được khi GPS thất bại** (khác SOS: toạ độ giả tâm tỉnh sẽ đặt cảnh báo sai chỗ trên bản đồ chung),
  GPS kém (>100 m) vẫn gửi nhưng gắn cờ; chọn loại, mô tả, ảnh (từ Mục 15.17: BẮT BUỘC, chỉ chụp trực tiếp bằng camera, không chọn ảnh có sẵn); "Báo cáo của tôi" kèm trạng thái.
  Lối vào: nút nổi "Báo cáo sạt lở / chặn đường" trên `/map` (đã đăng nhập) + nút ở header RescuerView.
  Dashboard commander: tab thứ 3 "Báo cáo chờ duyệt" (xem ảnh, người báo, GPS ±m; chọn Đỏ/Vàng + bán kính; Duyệt /
  Từ chối), điểm "?" vàng nét đứt trên bản đồ CHỈ commander thấy; form tạo cảnh báo trực tiếp cũng có chọn mức độ.
  Bản đồ chung `/map` (đã đăng nhập) vẽ cảnh báo đã duyệt: vòng tròn + icon "!" đỏ/vàng.
- **Kiểm chứng**: BE 112 test (thêm 22: kiểm ảnh, duyệt/từ chối/chống trùng, phân quyền ảnh, vàng không vào
  avoid_polygons), FE 47 test, lint/build sạch. E2E qua HTTP thật (28 kiểm tra đạt): 401 khi chưa đăng nhập, ngoài
  tỉnh/SVG giả ảnh/loại sai → 400, báo cáo chờ duyệt KHÔNG lọt vào `/api/hazards`, người dân không xem được hàng đợi
  hay tự duyệt (403), ảnh chỉ chủ + commander xem được, duyệt VÀNG → hiện nhưng tuyến 3253 m không đổi, duyệt ĐỎ →
  tuyến né (cách tâm 890 m > 200 m), duyệt lần 2 → 409, từ chối → không hiện. Giao diện thật (trình duyệt, giả lập
  GPS + chọn ảnh 3000×2000): form điện thoại, gửi → "Chờ duyệt", commander duyệt vàng → icon vàng, đếm tab đúng.
- **2 lỗi chỉ lộ ra khi test giao diện thật (test API không thấy)**: (1) `services/http.ts` đặt sẵn
  `Content-Type: application/json` nên axios biến `FormData` thành JSON → ảnh mất, server báo "property image should not
  exist" — request upload phải ghi đè `multipart/form-data`; (2) `ref<Blob>` bọc Blob thành Proxy reactive, `FormData`
  không nhận ra → dùng `shallowRef`. Bài học: upload file luôn phải test qua trình duyệt, không chỉ script.
- **Còn nợ / giới hạn**: [x] chưa có thông báo realtime cho commander khi có báo cáo mới — **Đã xử lý
  (2026-10-05), Mục 15.17** (không dùng `notification:system` mà thêm 2 sự kiện riêng `hazard-report:*`);
  [x] chưa chống báo cáo trùng — **Đã xử lý, Mục 15.17**; [x] báo cáo đã duyệt/bị từ chối chưa có tab lịch sử
  trên Dashboard — **Đã xử lý, Mục 15.17**; [ ] chưa chạy trên điện thoại thật (mới giả lập GPS/camera, xem 15.17).

### 15.15 Việc "admin" thứ 4/4 (2026-10-05) — Hệ thống & nhật ký + health check

Quang chọn hiểu "cấu hình hệ thống, xem log" là **xem trạng thái + nhật ký, CHỈ ĐỌC**: cấu hình thật
là biến môi trường (`.env`) của máy chủ nên sửa qua web vừa vô nghĩa (cần restart) vừa nguy hiểm
(lộ/ghi đè secret). Trang hiển thị key nào đã cấu hình (boolean), không bao giờ giá trị.
- Backend `backend/src/system/`: `GET /api/health` (công khai, **đóng nợ Mục 15.5** — Render có
  endpoint kiểm tra sống; DB lỗi → 200 `degraded`, không throw), `GET /api/system/status`,
  `GET /api/system/activity` (commander). Nhật ký gộp `sos_timeline` + `road_hazards` — không tạo bảng audit mới.
- Frontend: `SystemView.vue` route `/system`, link "Hệ thống" ở header Dashboard.
- Kiểm chứng: `system.service.spec.ts` (6 test, gồm test "không lộ key/secret"), tổng 81 test BE + 41 FE
  pass, build/eslint sạch; gọi thật: health 200, status/activity đúng số liệu DB thật, không token → 401;
  trình duyệt `/system` hiện đúng DB 356 ms, ORS/eSMS đã cấu hình, nhật ký thật.
- Phát hiện: **`ESMS_BRANDNAME` đang trống** → `ESMS_SMS_TYPE=2` sẽ báo lỗi `CodeResult=104` (xem Mục 9) —
  SMS dự phòng chưa thực sự gửi được cho tới khi đăng ký Brandname với eSMS.

### 15.19 Bug thật đã sửa (2026-09-18, đổi số từ 15.13 lúc merge PR #4) — commander/rescuer không thấy marker nào; victim tự zoom tới SOS

**1. Merge `01a9704` làm mất marker trên `RescueMap.vue`.** Khi giải quyết conflict (giữ tooltip tiếng Việt mới), 3 dòng bị xoá: `marker.on('click', …emit('select-sos'))`, `marker.addTo(sosLayer)`, `marker.addTo(teamLayer)` — marker vẫn được TẠO nhưng không lên bản đồ. Hệ quả: dashboard commander VÀ RescuerView không có marker SOS lẫn marker đội, bấm marker không mở được modal phân công; danh sách SOS bên cạnh vẫn đủ nên dễ tưởng là lỗi dữ liệu. Không liên quan "vị trí ước tính". Đã rà cả 15 dòng bị xoá trong merge đó — chỉ `RescueMap.vue` hỏng thật, phần còn lại chỉ bị dời chỗ. Test hồi quy `RescueMap.spec.ts` đếm marker thật trong DOM (đỏ khi thiếu fix, xanh khi có). ⚠️ jsdom thiếu `SVGSVGElement.createSVGRect` → Leaflet coi như không hỗ trợ SVG và `circleMarker` không vẽ gì; spec polyfill bằng `vi.hoisted` (phải chạy TRƯỚC khi import leaflet). **Bài học:** sau merge có conflict, `git diff <main> <merge>` và đọc riêng các dòng `-`.

**2. "Vị trí ước tính" khi test trên laptop là ĐÚNG, không phải bug.** Đo bằng Windows Location API: laptop trả đúng toạ độ đã gửi, sai số **106 m** > ngưỡng 100 m (`utils/geolocation.ts`). Laptop không có chip GPS (định vị Wi-Fi); trước 2026-09-13 sai số không được đọc nên trông như "vẫn lấy GPS bình thường".

**3. Tính năng mới:** sau khi victim gửi SOS (gửi được hoặc lưu hàng đợi lúc mất mạng), bản đồ tự zoom tới SOS — `phongToToiSosCuaMinh()` trong `useLeafletMap.ts`, mức `ZOOM_THEO_DOI_SOS = 16`, không zoom RA nếu người dùng đang xem sâu hơn. Cố ý KHÔNG gắn vào `capNhatMarkerSosCuaMinh()` (chạy lại mỗi lượt poll 20s → sẽ giật bản đồ về SOS liên tục). Cũng zoom khi khôi phục SOS lúc tải lại trang/đăng nhập (cuối `khoiTaoTheoRole()` trong `MapView.vue` — cả SOS từ server lẫn SOS còn trong hàng đợi offline); không có SOS thì giữ nguyên zoom. Test `useLeafletMap.spec.ts`; kiểm chứng Chrome headless: zoom 8 → 16, pin SOS ở giữa khung, cả online lẫn offline.

**Merge PR #4 (2026-10-07):** PR #4 tách nhánh TRƯỚC merge `01a9704` nên vẫn có 3 dòng marker; nhưng merge 3 chiều lấy phía đã xoá của main → nếu chỉ merge PR #4 thì bug marker VẪN CÒN. Bản sửa ở mục này được commit riêng trước khi merge và giữ nguyên qua merge (đã kiểm `RescueMap.spec.ts`). Cùng lúc: PR #4 thêm `GET /api/health` thứ 2 ở `SystemController` (không `@SkipThrottle`) trùng với route đã có ở `AppController` → đã xoá bản của PR (route, `SystemService.health()`, test, mô tả trùng trong `docs/api-contract.md`); `GET /api/health` duy nhất là của `AppController`. Mục 15.15 nhắc tới health của `SystemController` là lịch sử, không còn đúng.
### 15.20 (từ PR #5, số cũ 15.13) Bản đồ điều phối + báo hộ (2026-09-28) — sửa mất code sau merge, F-MAP-03/05, F-SOS-07

**1. Bug thật: bản đồ Dashboard/Rescuer KHÔNG vẽ marker SOS lẫn marker đội nào.** Lúc giải quyết conflict ở merge `01a9704` (main → `feature/frontend-full-batch1`), các dòng `marker.addTo(sosLayer)`, `marker.on('click', ...)` và `marker.addTo(teamLayer)` trong `RescueMap.vue` bị xoá mất — marker được tạo ra nhưng không bao giờ gắn vào bản đồ, bấm để phân công cũng không được. Build/lint/test vẫn xanh vì component này **chưa từng có test**. Commit `1fd15a9` (responsive mobile) cũng chép đè bản cũ lên 2 bản sửa đã có: `useSos.ts` mất `assignedTeamId` ở lượt poll + lúc khôi phục (làm đỏ 2 test sẵn có trong `useSos.spec.ts` — tức nhánh đã đỏ từ commit đó), `MapView.vue` mất `coTheXemDoiCuuHo` (victim lại bị toast 403 khi mở `/map`, bug đã sửa ở 15.x trước) và toast trạng thái hiện mã thô `assigned` thay vì nhãn tiếng Việt. Đã khôi phục cả 3 về đúng bản đã sửa (đối chiếu `git diff 5d845c2 HEAD`). Thêm `RescueMap.spec.ts` (5 test) — **đã chạy trên bản lỗi: 5/5 đỏ**, bản sửa: 5/5 xanh. **Bài học:** không chép đè cả file từ bản cũ/zip lên nhánh; merge xong phải chạy `npm test` — 2 test đỏ ở `useSos.spec.ts` đã báo đúng lỗi này mà không ai để ý.

**2. F-MAP-05 gom cụm marker (Dashboard).** `leaflet.markercluster` — bật qua prop `gomCum` (Dashboard bật, RescuerView tắt vì chỉ vài nhiệm vụ). Màu cụm = trạng thái **gấp nhất** bên trong + badge đếm SOS `pending`, cụm còn SOS chờ thì có vòng lan toả (tắt khi `prefers-reduced-motion`) — gom cụm không được phép giấu ca chưa ai nhận. Hết gom từ zoom 15. ⚠️ markercluster **chỉ hỗ trợ `L.Marker`** (gọi `clusterHide`/`_setPos` — `CircleMarker` không có, xòe cụm sẽ lỗi), nên marker SOS đổi từ `circleMarker` sang `L.marker` + `divIcon` tròn cùng màu/cỡ; marker đội giữ `circleMarker`. Bản đồ Dashboard giờ nhận `danhSachLoc` (danh sách ĐÃ lọc F-MAP-02) thay vì toàn bộ `sosList`, để bản đồ khớp cột bên phải. Thêm `preferCanvas: true` cho `RescueMap` (marker đội/đường đi vẽ trên 1 canvas).

**3. F-MAP-03 bản đồ nhiệt (Dashboard).** Nút "Điểm SOS / Mật độ" + chọn 24 giờ/7 ngày/30 ngày → `gisService.layHeatmapSos(from, to)` → `leaflet.heat`. Chế độ nhiệt ẩn marker SOS (không vẽ chồng). SOS mới qua socket khi đang xem nhiệt được thêm điểm tại chỗ, không gọi lại API. Lỗi tải → quay về chế độ điểm (toast lỗi do `http.ts` lo).

**4. F-SOS-07 báo SOS hộ người khác (MapView, victim).** Nút "Báo hộ người khác" cạnh nút SOS → chạm bản đồ đặt ghim (kéo được; "Ghim tại tâm bản đồ" cho người khó chạm chính xác; từ chối ghim ngoài khung ranh giới tỉnh) → `SosConfirmDialog` sẵn có (prop `baoHo` đổi câu chữ) → gửi toạ độ đã ghim thay cho GPS. Mô tả có tiền tố `[Báo hộ — vị trí do người báo ghim trên bản đồ]`; **`locationEstimated = true`** vì ghim tay là vị trí ước lượng bằng mắt — rescuer/commander thấy đúng badge "vị trí ước tính" của 15.6. Không cần sửa backend. Giới hạn đã biết: rule "1 SOS active/user" (15.9) vẫn áp cho người báo — đang có SOS của chính mình thì không báo hộ thêm được (backend trả 409, `http.ts` hiện toast).

**5. `SosConfirmDialog`: nút Huỷ gần như vô hình khi bật dark mode.** `style.css` đổi chữ `.btn-ghost` sang kem sáng ở dark mode, nhưng card dialog luôn nền sáng (`color-scheme:light`) → chữ trùng nền. Sửa trong dialog (giữ chữ tối cho nút Huỷ) + thêm nút ✕ góc trên + phím Esc — lỡ bấm nhầm SOS thì thoát ngay.

**6. GPS bị chặn khi mở qua `http://`.** Test trên điện thoại bằng `http://192.168.x.x:5173` → trình duyệt chặn hẳn Geolocation API (chỉ cho HTTPS/localhost), `utils/geolocation.ts` rơi vào nhánh ước tính với câu báo chung chung. Toast giờ nói đúng nguyên nhân khi `!window.isSecureContext`. Test GPS trên điện thoại phải qua HTTPS (ngrok/Vercel).

**Đã quyết định theo Mục 15.9, KHÔNG làm thêm:** F-MAP-04 "chỉ đường + ETA" — giữ đường chim bay nét đứt + ETA 40 km/h + nút chỉ đường Google Maps đã có ở RescuerView; **không** tích hợp OSRM (lý do ở 15.9).
> ⚠️ **Lỗi thời sau khi merge với main (2026-10-15):** nhánh này viết TRƯỚC Mục 15.13/15.18 của main. RescuerView giờ có dẫn đường thật qua OpenRouteService (không phải OSRM), đường chim bay chỉ còn là fallback, link Google Maps chỉ hiện khi đường bộ trong app không dùng được. Câu trên giữ làm lịch sử.

**Kiểm chứng:** `vue-tsc -b` + `vite build` + `eslint` (không `--fix`) sạch, 56/56 test FE (thêm 5). **Chưa kiểm chứng trên trình duyệt thật** (môi trường agent không tải được Chromium) — test component chạy trong jsdom với khung/canvas giả lập. Cần tự thử: Dashboard có marker + cụm + heatmap; báo hộ trên điện thoại qua HTTPS.

**Còn nợ, mức độ CAO — F-SOS-06 ảnh hiện trường vi phạm SRS/api-contract:**
- [x] `SosConfirmDialog` gửi ảnh dạng **data-URI base64 (~80–200 KB)** trong trường `imageUrl`, trong khi SRS Chương 5 định nghĩa `image_url VARCHAR(500)` và `docs/api-contract.md` ghi `imageUrl` là đường dẫn `https://...`. Nếu cột trên Supabase đúng như SRS → INSERT lỗi "value too long" → `POST /api/sos` trả 500 và **SOS có kèm ảnh không được tạo** (nghiêm trọng hơn mất ảnh: mất cả tín hiệu cứu hộ). Thêm nữa, body JSON mặc định của NestJS/Express giới hạn 100 KB → ảnh lớn bị 413 trước khi tới DB. **Chưa kiểm chứng trên DB thật.** Hướng đúng theo SRS: upload ảnh lên kho lưu trữ (VD Supabase Storage) → lấy URL → gửi URL trong `imageUrl` (cần B làm phần backend/bucket). Trong lúc chờ, tối thiểu FE không được để ảnh làm hỏng việc gửi SOS (VD: gửi lại không kèm ảnh khi gặp lỗi). — **Đã xử lý cùng ngày, xem Mục 15.21.**

### 15.21 (từ PR #5, số cũ 15.14) F-SOS-06 ảnh hiện trường làm lại theo SRS (2026-09-28)

**Bug thật (đã xác nhận qua code, chưa tái hiện trên DB thật):** `SosConfirmDialog` nhúng ảnh dạng data-URI base64 (~80–200 KB) vào `imageUrl` của `POST /api/sos`. (1) Express trong NestJS giới hạn body JSON **100 KB** mặc định (`main.ts` không nới) → ảnh lớn bị `413` **trước khi tới DB, mất CẢ tín hiệu SOS**; (2) ảnh nhỏ lọt qua thì vướng `image_url VARCHAR(500)` (SRS Chương 5) → INSERT lỗi → 500, cũng mất SOS; (3) không màn hình nào hiện `image_url` → rescuer/commander không bao giờ thấy ảnh. Ngoài ra commander **không đọc được cả mô tả** nạn nhân gửi (SQL `GET /api/sos` không lấy `description`).

**Thiết kế (theo SRS: `image_url` là đường dẫn ≤ 500 ký tự):**
- **SOS trước, ảnh sau.** `POST /api/sos` không nhận ảnh nữa; FE gửi SOS, thành công rồi mới `POST /api/sos/:id/image` (multipart, không `await` trên luồng chính). Ảnh lỗi → toast "SOS đã gửi thành công — chỉ riêng ảnh chưa gửi được". Offline: hàng đợi chỉ giữ SOS, toast nói rõ "không kèm ảnh".
- **Ảnh lưu trong Postgres** (`gis/12-create-sos-images.sql` — đổi số từ 10 khi merge vì trùng `gis/10-hazard-reports-and-severity.sql` của main; ⚠️ **cần tự chạy trên Supabase**, SAU 01–11), `image_url = '/api/sos/{id}/image'`. Chọn thay vì Supabase Storage vì: không thêm dịch vụ/khoá bí mật mới, và ảnh nạn nhân là dữ liệu cá nhân — **đọc được chỉ qua backend với đúng luật quyền của `GET /api/sos/:id`** (`SosImagesService.read()` gọi lại `SosService.findById()`), không nằm ở bucket công khai. RLS bật, không policy (cùng quy ước `wards`/`rescue_teams`). Ghi ảnh + gán `image_url` trong **1 câu CTE** (cùng thành công/thất bại; không dùng `UPDATE ... RETURNING` — xem 15.11).
- **Kiểm file theo nội dung** (magic bytes JPEG/PNG/WebP), không tin mimetype client khai; ≤ 2 MB (multer chặn ở tầng HTTP → `413`, CHECK ở DB); `ParseUUIDPipe` cho `:id` (id rác → `400` thay vì Postgres ném 500).
- `CreateSosDto.imageUrl` siết `@IsUrl(https)` + `@MaxLength(500)` — đóng luôn nợ 15.6 P2.
- FE: `SosConfirmDialog` nén JPEG 1280px/0.7 ra **Blob**; `sosService.dinhKemAnhSos()` ghi rõ `Content-Type: multipart/form-data` — ⚠️ `http.ts` mặc định `application/json`, axios 1.x gặp FormData + header JSON sẽ **tự đổi FormData thành JSON, file mất im lặng** (test khoá điều này, đã thử bỏ header → đỏ). Timeout upload 30s (mặc định 8s quá ngắn cho 3G). `AnhHienTruong.vue` (RescuerView thẻ nhiệm vụ + modal phân công Dashboard) tải ảnh **chỉ khi bấm**, qua axios blob (thẻ `<img>` không gửi được Bearer token). Modal Dashboard tải thêm `GET /api/sos/:id` để hiện **mô tả + ảnh**.

**Kiểm chứng:** BE 68 unit test (thêm `sos-images.service.spec.ts` 9 test viết trước — đỏ vì chưa có service → xanh; `create-sos.dto.spec.ts` 5 test) + `test/sos-image.e2e-spec.ts` 5 test **HTTP thật qua supertest** (multer đọc đúng field, 2 MB → 413 không chạm service, id rác → 400, header ảnh `private`) — service/guard giả lập, không cần DB. `npx eslint "{src,apps,libs,test}/**/*.ts"` (đúng lệnh CI) + build sạch. FE 62 test (thêm 6), lint + build sạch. **Chưa chạy với DB/Supabase thật** — cần: chạy `gis/12`, gửi SOS kèm ảnh chụp bằng điện thoại, mở bằng tài khoản commander + leader đội được giao xem ảnh, và thử tài khoản victim khác mở `GET /api/sos/<id>/image` phải bị `403`.

### 15.22 (từ PR #5, số cũ 15.15) Đối chiếu chức năng SRS ↔ code + phụ thuộc backend của FE (2026-10-02)

> Chỉ cập nhật tài liệu, không sửa code. Mọi khẳng định dưới đây đều kèm lệnh đã chạy; điều gì chưa kiểm được thì ghi rõ.

**Bản đối chiếu đầy đủ — ⚠️ CHƯA có trong repo.** Mục này dự kiến tóm tắt `docs/chuc-nang-srs-doi-chieu.md` (14 chức năng SRS + bảng chức năng mở rộng), nhưng ngày 2026-10-02 file đó **không tồn tại** ở `docs/` lẫn bất kỳ nhánh nào (`ls docs` → chỉ có `api-contract.md`; `git log --all -- docs/chuc-nang-srs-doi-chieu.md` → rỗng). Chưa tóm tắt được 14 chức năng và bảng mở rộng — **không tự lập lại từ trí nhớ**. Việc cần làm:
- [ ] Commit `docs/chuc-nang-srs-doi-chieu.md`, rồi bổ sung tại đây phần tóm tắt 14 chức năng + bảng chức năng mở rộng, kèm link tới file.

**Lệch SRS có chủ đích — đã kiểm bằng lệnh (2026-10-02):**
- **TC-15 — FE không tự refresh token.** SRS (`SRS-Rescue-GIS-LamdDong.md`, TC-15) kỳ vọng "HTTP 401, app tự refresh token". BE đã có `POST /api/auth/refresh` (`grep -n "@Post" backend/src/auth/auth.controller.ts`), nhưng `frontend/src/services/http.ts` gặp 401 thì đăng xuất (`grep -n refresh frontend/src/services/http.ts`). Lý do: phiên lưu `sessionStorage`, chết khi đóng tab (Mục 15.4); `docs/api-contract.md` dặn chưa code silent-refresh.
- **F-RT-01 — rescuer gửi GPS qua REST, không qua socket.** SRS/Mục 8 mô tả event `team:update-location`; FE gọi `PATCH /api/rescue-teams/:id/location` mỗi 30s (`grep -n "location" frontend/src/services/rescueTeamsService.ts frontend/src/views/RescuerView.vue`). Gateway vẫn có handler `@SubscribeMessage(TEAM_UPDATE_LOCATION)` (`sos.gateway.ts:121`) nhưng FE không dùng. Server vẫn phát `team:location-updated` cho commander (Mục 15.11).
- **F-PWA-03 — tile offline chỉ z8–10, không phải z8–14.** `OFFLINE_TILE_MIN_ZOOM = 8`, `OFFLINE_TILE_MAX_ZOOM = 10` (`grep -n OFFLINE_TILE frontend/src/constants/tileProvider.ts`); lý do ghi trong file đó. Zoom sâu hơn cần mạng (Mục 15.7 #5).

**Phụ thuộc backend — FE đã gọi, BE trong repo CHƯA có** *(⚠️ cập nhật 2026-10-15: cả 4 dòng bảng dưới ĐÃ có backend — xem Mục 15.24)* (lệnh: `grep -rn "mine/history\|users/me\|push" backend/src --include=*.ts` → không có route nào; chỉ có `@Get('me')` của auth). Trên BE hiện tại các màn hình này sẽ nhận 404:

| Endpoint | FE gọi ở | Đặc tả cho B |
|---|---|---|
| `GET /api/sos/mine/history?page&limit` (F-UI-02 lịch sử SOS) | `services/sosService.ts` → `views/LichSuSosView.vue` | ⚠️ code không nêu tên file đặc tả |
| `PATCH /api/users/me` (chỉ sửa `name`) — F-UI-01 | `services/auth.service.ts` → `views/HoSoView.vue` | `F-UI-01-dac-ta-API-cho-B.md` |
| `PATCH /api/users/me/password` — F-UI-01 | `services/auth.service.ts` → `views/HoSoView.vue` | `F-UI-01-dac-ta-API-cho-B.md` |
| `GET /api/push/vapid-public-key`, `POST`/`DELETE /api/push/subscriptions` + bảng `push_subscriptions`, khoá VAPID trong `.env` — F-PWA-05 | `services/pushService.ts` → `composables/useThongBaoDay.ts`, `public/push-sw.js` | `F-PWA-05-dac-ta-API-cho-B.md` |

- ⚠️ **Hai file đặc tả trên chỉ được nhắc trong comment code, KHÔNG có trong repo** (`find . -iname "*dac-ta*"` → rỗng). Chưa có file patch/SQL migration nào cho các endpoint này (`ls gis/` → dừng ở `12-create-sos-images.sql`). Cần commit đặc tả vào `docs/` để B làm theo.
- Chưa kiểm chứng bằng HTTP thật (backend không chạy trong lần kiểm này).

**Tham chiếu treo trong code:** `HoSoView.vue` trỏ "CLAUDE.md Mục 15.16" (F-UI-01), `useThongBaoDay.ts`/`push-sw.js`/`vite.config.ts` trỏ "Mục 15.17" (F-PWA-05), `vetGps.store.ts` trỏ "Mục 15.x" — các mục đó **chưa tồn tại** (`grep -rn "Mục 15\.1[5-9]" frontend/src frontend/public frontend/vite.config.ts`). `LichSuSosView.vue` trỏ "Mục 15.15" cho F-UI-02 — chính mục này chỉ mới ghi phần phụ thuộc BE ở bảng trên.
- [x] Viết Mục 15.16 (F-UI-01) và 15.17 (F-PWA-05) cho khớp comment code, hoặc sửa comment. — **Đã sửa comment (merge PR #5, 2026-10-15):** số 15.15–15.17 trên main đã thuộc về mục khác (hệ thống, báo cáo cộng đồng), nên mọi comment F-UI-01/F-UI-02/F-PWA-02/F-PWA-04/F-PWA-05 (`HoSoView.vue`, `LichSuSosView.vue`, `useThongBaoDay.ts`, `push-sw.js`, `sos-sync-sw.js`, `vetGps.store.ts`, `vite.config.ts`) giờ trỏ về mục này (15.22). Chi tiết F-PWA-02 (gửi SOS nền bằng Background Sync — `accessToken` được sao vào IndexedDB `phien-dong-bo` CHỈ khi còn SOS chờ gửi, xoá khi hàng đợi trống/đăng xuất) và F-PWA-04 (vết GPS 2 phút/lần, chỉ trên máy, tự xoá sau 48 giờ) xem comment đầu 2 file đó.

### 15.23 Merge PR #5 vào main (2026-10-15) — giữ cả hai phía

PR #5 (`feature/vi-tri-cua-toi-tranh-thien-tai`, 28 commit, 109 file) tách nhánh từ `01a9704`, TRƯỚC PR #4 →
10 file xung đột với main. Merge trên nhánh `merge/pr5-vao-main`, nguyên tắc **giữ cả hai phía**:
- **`RescueMap.vue`**: giữ marker SOS theo id + gom cụm + bản đồ nhiệt (PR) VÀ tuyến ORS, tuyến thay thế, vùng cảnh
  báo, điểm báo cáo chờ duyệt, chọn điểm đặt cảnh báo (main). Prop thống kê theo xã của main đổi tên `heatmap` →
  **`thongKeXa`** (vòng tròn theo xã, vẽ chồng lên marker); `heatmap` giờ là chế độ bản đồ nhiệt của PR (ẩn marker
  SOS). Cả hai cùng gọi `GET /api/gis/sos-heatmap` (`layHeatmapSos` dùng lại `layThongKeSosTheoXa`).
- **`DashboardView.vue`**: 3 tab của main (SOS / cảnh báo / báo cáo chờ duyệt); trong tab SOS là thống kê, bộ lọc,
  xuất CSV, danh sách đã lọc của PR. Header giữ đủ nút của main + liên kết Trang chủ/Bản đồ/Hồ sơ của PR.
- **`RescuerView.vue`**: giữ watcher GPS của main (`gpsLoi`, đọc hướng dẫn rẽ, tải tuyến ORS, link dự phòng 15.18);
  BỎ watcher thứ hai của PR, chỉ thêm `diemGpsMoiNhat` vào watcher của main cho nút "Vị trí của tôi".
- **Spec trùng tên** (add/add): `RescuerView.spec.ts` = bản PR (adapter axios giả, thêm route `/hazards` +
  `/routing/route` 503), bản main đổi tên `RescuerViewLinkDuPhong.spec.ts`. `RescueMap.spec.ts` = bản PR + 2 test mới
  khoá "bật gom cụm/bản đồ nhiệt không làm mất cảnh báo + thống kê theo xã"; test hồi quy cũ của main (đếm
  `path.leaflet-interactive`) BỎ vì marker SOS giờ là divIcon và marker đội vẽ trên canvas — cùng lỗi 15.19 do spec
  PR khoá theo cấu trúc mới.
- **Migration** `gis/10-create-sos-images.sql` → **`gis/12-create-sos-images.sql`** (trùng số với
  `10-hazard-reports-and-severity.sql`). ⚠️ **Cần tự chạy trên Supabase, SAU 01–11.** Chưa chạy thì
  `POST/GET /api/sos/:id/image` lỗi 500 (bảng chưa có) — gửi SOS vẫn bình thường vì ảnh gửi sau, lỗi riêng.
- **Mục CLAUDE.md của PR** đánh số lại 15.13/15.14/15.15 → **15.20/15.21/15.22** (giữ nguyên 15.13–15.19 của main),
  sửa theo mọi tham chiếu trong code/tài liệu.

**Sửa thêm theo review PR #5:**
- **Ẩn tính năng chờ backend** — `frontend/src/constants/tinhNangBackend.ts`, bật bằng biến môi trường (mặc định tắt,
  xem `frontend/.env.example`): `VITE_BAT_SUA_HO_SO` (sửa tên + đổi mật khẩu ở `/ho-so`), `VITE_BAT_LICH_SU_SOS`
  (`/lich-su` + nút "Lịch sử SOS"; vào thẳng URL thì về `/map`), `VITE_BAT_THONG_BAO_DAY` (mục thông báo đẩy). Trang
  `/ho-so` vẫn mở (thông tin tài khoản + ghi vết GPS không cần backend). B làm xong API ở bảng 15.22 thì đặt `true`.
- **Kiểm tra ảnh dùng chung**: `hazard-reports/image-validation.ts` chuyển sang `backend/src/common/`, `SosImagesService`
  dùng lại `detectImageMime`/`MAX_IMAGE_BYTES` thay bản viết lặp.
- **`localStorage` an toàn**: `utils/khoLuuTru.ts` (`docLocal/ghiLocal/xoaLocal` có try/catch) cho `useTheme`,
  `useOnboarding`, `vetGps.store` — trước đây đọc ngay lúc import, trình duyệt chặn bộ nhớ là trắng cả app.
- **Nút nổi `/map` đè nhau**: nút "Báo cáo sạt lở / chặn đường" (main, `bottom:158px`) nằm đúng chỗ nút "Báo hộ người
  khác" (PR). Xếp lại từ đáy lên: cụm SOS → nút báo cáo (204/206px) → huy hiệu (class `.co-nut-bao-cao` trên
  `.map-page`). Phát hiện qua ảnh chụp, test không bắt được.
- **Cỡ chữ ≥ 13px** (test của PR `coChuToiThieu.spec.ts`): 4 chỗ CSS tab cảnh báo của main (10–12px) nâng lên 13px.

**Kiểm chứng:** FE eslint + `vue-tsc`/build sạch, 296/296 test; BE eslint sạch, 144/144 unit + e2e ảnh 5/5, build sạch.
⚠️ Máy chạy **Node 26**: `localStorage` có sẵn của Node che bản của jsdom → test dùng localStorage lỗi hàng loạt. Chạy test
với `NODE_OPTIONS=--no-experimental-webstorage` (CI dùng Node 20, không bị). Trình duyệt thật (Chrome headless qua CDP,
backend bản merge nối Supabase thật, chỉ đọc; JWT ký cục bộ vì mật khẩu `demo1234` ở Mục 12 **không còn đúng** trên DB
thật — 3 tài khoản demo đều trả 401): `/dashboard` có cụm marker (20 SOS), 2 icon cảnh báo đỏ, vòng thống kê theo xã,
chế độ Mật độ ẩn marker và giữ cảnh báo, 0 lỗi console; `/map` (victim) 0 nút đè nhau ở 1366px và 390px; `/ho-so`
ẩn đúng 3 phần, `/lich-su` về `/map`.

**Còn nợ:**
- [ ] Bản đồ nhiệm vụ của rescuer (tuyến ORS + nút "Vị trí của tôi" + ảnh hiện trường) CHƯA xem bằng trình duyệt sau
  merge — DB không có SOS nào đang hoạt động, không tạo SOS thật để khỏi gửi SMS (xem 15.11). Chỉ có unit test.
- [ ] Chạy `gis/12-create-sos-images.sql` trên Supabase rồi thử gửi SOS kèm ảnh thật (15.21).
- [x] Mật khẩu 3 tài khoản demo (Mục 12) trên DB thật đã khác `demo1234` — cập nhật Mục 12 hoặc chạy lại `gis/06`. — **Đã đặt lại về `demo1234` (2026-12-16, người dùng duyệt, Mục 15.40).**
- [ ] Header Dashboard giờ có 10 nút/liên kết nên xuống 2 dòng ở 1366px (cao ~162px) — cân nhắc gom vào menu.

### 15.24 Backend cho 3 tính năng frontend đang ẩn (2026-10-15) — lịch sử SOS, hồ sơ, thông báo đẩy

Nhánh `feature/backend-ho-so-lich-su-push` (tách từ `merge/pr5-vao-main`). Làm theo TDD: **viết test
trước, chạy thấy đỏ, rồi mới viết code** — mỗi tính năng 1 commit. Đóng 4 dòng của bảng "phụ thuộc
backend" ở Mục 15.22.

- **F-UI-02 `GET /api/sos/mine/history`** — lấy lại backend tác giả PR #5 đã viết ở `8902fa3` rồi
  gỡ ra ở `53645f6` ("chuyển cho B"). Chỉ SOS của chính victim, mọi trạng thái, mới nhất trước,
  phân trang (`page ≥ 1`, `limit` 1–50, sai → 400); không trả tên/SĐT/toạ độ đội.
- **F-UI-01 `PATCH /api/users/me` + `/me/password`** — `ProfileController` RIÊNG vì
  `UsersController` gắn `@Roles('commander')` ở cấp class. Mọi vai trò; luôn dùng `req.user.id`.
  Chỉ sửa được tên (trim, 2–100); body có `phone`/`wardCode`/`role` → 400. Đổi mật khẩu bắt buộc
  đúng mật khẩu hiện tại — **sai → 400, KHÔNG 401** (frontend gặp 401 tự đăng xuất); mới 8–72 ký tự
  (bcrypt chỉ dùng 72 byte đầu), bcrypt cost 12, rate limit 5/15 phút/user.
  ⚠️ JWT không trạng thái: token cấp trước khi đổi mật khẩu vẫn dùng được tới khi hết hạn.
- **F-PWA-05 thông báo đẩy** — module `backend/src/push/`, thư viện `web-push@3.6.7`, bảng
  `push_subscriptions` (**`gis/13-create-push-subscriptions.sql` — cần tự chạy trên Supabase, SAU 12**).
  `GET /api/push/vapid-public-key`, `POST`/`DELETE /api/push/subscriptions` khớp đúng
  `frontend/src/services/pushService.ts`. Gửi khi: SOS mới không tự phân công được → mọi commander;
  được phân công (tự động hoặc tay) → trưởng đội + nạn nhân; `arrived`/`resolved` → nạn nhân.
  `PushService` tự tìm người nhận theo `sosId` nên `SosService` chỉ thêm 1 dòng mỗi chỗ, không đổi
  SQL (trừ `assign()` lấy thêm cột `type`). Không `await`, nuốt lỗi 2 lớp — push lỗi KHÔNG làm hỏng
  hay làm chậm luồng SOS. Thiết bị trả 404/410 → tự xoá đăng ký. Nội dung KHÔNG chứa tên/SĐT/toạ độ
  (có test khoá). Thiếu khoá VAPID → server vẫn chạy, push tắt, `/vapid-public-key` trả 503.

**Bật ở frontend:** `frontend/.env.example` giờ để `VITE_BAT_SUA_HO_SO=true`, `VITE_BAT_LICH_SU_SOS=true`;
`VITE_BAT_THONG_BAO_DAY` để `false` tới khi `backend/.env` có khoá (`npx web-push generate-vapid-keys`).
Mặc định trong code vẫn TẮT (bản frontend chạy với backend cũ không bị 404).

**Kiểm chứng:** BE eslint sạch, **187/187 unit**, **20/20 e2e** (history 3, profile 7, push 5, ảnh 5),
build sạch; boot thật `node dist/main.js` → 6 route mới được map, gọi không token → 401.
`test/app.e2e-spec.ts` (scaffold Nest mặc định, cần DB) **đỏ sẵn từ trước** — đã kiểm bằng
`git stash`, không do đợt này.

**Còn nợ:**
- [ ] Chạy `gis/13` trên Supabase; tạo khoá VAPID, điền `backend/.env` (+ biến môi trường trên Render).
- [ ] Chưa thử push THẬT trên điện thoại (cần HTTPS — ngrok/Vercel; iPhone phải thêm app ra Màn
  hình chính, iOS ≥ 16.4). Mới có unit + e2e với `web-push` giả lập.
- [ ] Chưa báo trưởng đội khi nạn nhân **huỷ** SOS đang được giao (socket đã báo nếu đang mở app).
- [ ] Không giới hạn số thiết bị/người trong `push_subscriptions`.
- [x] `npm audit` báo 10 lỗ hổng (axios, multer, express...) — **có sẵn từ trước**, không cái nào
  từ `web-push`. — **Kiểm lại 2026-12-03:** `npm audit --omit=dev` (chỉ phần chạy production) còn đúng 1 lỗ hổng: `ws` < 8.22.3 (cao, DoS cạn bộ nhớ qua gói pong — server Socket.IO dùng). Đã vá bằng `npm audit fix` (không `--force`) → backend production 0 lỗ hổng. Còn lại chỉ ở công cụ dev/test (jest, minimatch, glob, tinypool trong vitest; muốn vá phải nâng major `@nestjs/cli`/vitest) — không chạy trên production. Frontend: `ws` chỉ là phụ thuộc Node của `socket.io-client`, không vào bản build trình duyệt; KHÔNG làm theo gợi ý hạ xuống `socket.io-client@4.2.0`.

### 15.25 Công tắc tắt SMS khi chạy thử — `SMS_DRY_RUN` (2026-10-15)

Trước đây tạo SOS nào cũng gửi 1 SMS eSMS thật (tốn tiền), nên các phiên kiểm thử đều NÉ tạo SOS
(Mục 15.11, 15.23) — luồng SOS → phân công → bản đồ nhiệm vụ của rescuer chưa từng được thử lại trên
trình duyệt. Nhánh `feature/sms-dry-run`, TDD (test viết trước, đỏ 7 → xanh).
- `SMS_DRY_RUN=true` (backend/.env): `NotificationsService.sendSosSms()` KHÔNG gọi eSMS, chỉ ghi log
  `[SMS DRY RUN] ... SOS <id> (<loại>)` — **không** ghi tên/SĐT/toạ độ nạn nhân. Khởi động mà đang
  bật → log WARN để không lỡ để quên trên production.
- Chỉ đúng chuỗi `true` mới bật. `env.validation.ts` chỉ nhận `true`/`false`/rỗng — gõ nhầm `yes`/`1`
  thì crash lúc boot, thay vì âm thầm vẫn gửi SMS thật.
- Kèm theo: thiếu `ESMS_API_KEY`/`ESMS_SECRET_KEY` → bỏ qua, không gọi eSMS (trước đây vẫn gọi với
  khoá rỗng rồi nhận lỗi).
- `backend/.env.example` để `SMS_DRY_RUN=true` (mặc định an toàn cho dev). Môi trường dùng thật
  (Render) phải đặt `false` hoặc bỏ trống.
- Chỉ áp cho SMS. Push (Mục 15.24), socket, auto-assign vẫn chạy đủ — đúng thứ cần để thử trọn luồng.

**Kiểm chứng:** `notifications.service.spec.ts` (mới — trước đây service này không có test nào, 15 test)
+ `env.validation.spec.ts` (6 test). BE 207/207 test, lint/build sạch; boot thật thấy WARN.

### 15.26 Bug thật đã sửa (2026-10-15) — Dashboard commander phải F5 mới thấy SOS bị huỷ / đổi tiến độ

Người dùng báo: nạn nhân huỷ SOS, tab của chỉ huy không cập nhật, phải F5. Nhánh `fix/socket-huy-sos`.

**2 nguyên nhân gốc, đều ở backend (frontend không cần sửa):**
1. **`SosService.cancel()` chưa từng phát socket** — `git log -S` không thấy lần nào có. Comment trong
   `RescuerView.vue` ("backend cancel() emit từ 2026-09-29") mô tả hành vi KHÔNG tồn tại.
2. **Nặng hơn: `SosGateway.emitSosUpdated()` không bắn vào phòng `province:lamdong`.** Commander toàn
   tỉnh không có `wardCode` nên CHỈ ở phòng đó → commander không nhận BẤT KỲ `sos:updated` nào: huỷ,
   tự động phân công, rescuer đổi tiến độ (đang di chuyển / đã tới / hoàn tất). Dashboard chỉ đổi khi
   chính commander bấm phân công (cập nhật cục bộ). Lỗi tồn tại từ khi có Dashboard.
3. Kèm theo: `emitNewSos()` emit riêng từng phòng → commander có xã (ở cả `ward:*` lẫn
   `province:lamdong`) nhận **2 lần** mỗi SOS mới, Dashboard thêm trùng.

**Sửa:** `cancel()` phát `sos:updated` (`cancelled`, `penaltyApplied`, `assignedTeamId` nếu có).
`emitNewSos`/`emitSosUpdated` gộp mọi phòng (`province:lamdong`, `sos:{id}`, `ward:{xã}` nếu có,
`team:{đội}` nếu có) vào **MỘT lần emit** — Socket.IO tự loại trùng người nhận giữa các phòng trong 1
lần emit. Bỏ luôn phòng rỗng `ward:` khi SOS chưa suy ra được xã.

**Kiểm chứng (TDD, đỏ → xanh):** unit gateway (3) + `cancel()` (3); **`test/sos-socket.e2e-spec.ts`
chạy Socket.IO THẬT** (server + client localhost, thêm devDependency `socket.io-client@4.8.3` cùng bản
frontend). Chạy test đó trên code CŨ: commander nhận **0** lần khi huỷ, nhận **2** lần mỗi SOS mới;
code mới: đúng 1 lần, người ngoài cuộc không nhận. BE 213/213 unit, 22/22 e2e, lint/build sạch.
**Chưa thử trên trình duyệt** (cần tạo SOS thật trên DB — làm được nhờ `SMS_DRY_RUN`, Mục 15.25).

**Còn biết:** `emitTeamLocationUpdated()` vẫn emit riêng `ward:*` và `province:lamdong` → commander có xã
nhận vị trí đội 2 lần/30 giây. Vô hại (cập nhật cùng toạ độ) nên chưa sửa.

### 15.27 Đối chiếu SRS ↔ code ↔ tài liệu (2026-10-15) — sửa tài liệu cho khớp

Nhánh `docs/khop-srs-tai-lieu`. **Không phải sửa dòng code nào:** rà lại các điểm "code lệch SRS"
còn mở thì đều đã được sửa từ trước hoặc phép đếm cũ sai — F-AUTH-02 đã trả 403; **42/42** route có
`@ApiOperation` (dòng nợ cũ ghi "thiếu 2" là đếm sai). Phần còn lệch đều là code CỐ Ý làm khác hoặc
tốt hơn SRS → sửa tài liệu:
- **SRS lên 1.1.0** (`SRS-Rescue-GIS-LamdDong.md`): 12 huyện → 124 xã/phường; `district_code` →
  `ward_code`; đăng ký không chọn vai trò (lý do bảo mật) + TC-01/02/15, thêm TC-16; trùng SĐT trả
  409 (không phải 400); tự phân công theo đường bộ né cảnh báo; ảnh gửi sau SOS; GPS đội qua REST;
  tile offline z8–10; thêm **mục 3.6** (12 chức năng mới: F-SOS-06/07, F-NAV-01, F-HAZ-01, F-REP-01,
  F-MAP-03/05, F-UI-01/02, F-ADM-01/02/03) và F-PWA-05; mục 5 thêm cột + **5.1.5** bảng mới; mục 6.1
  màn hình thật; phụ lục A sự kiện socket thật; mục 8 rủi ro/giới hạn mới. Mỗi chỗ đổi ghi "(v1.1)".
- **CLAUDE.md:** viết lại Mục 5 (cấu trúc thư mục thật), 6 (thêm cột/bảng mới), 7 (đủ 43 route), 8
  (socket thật — 3 event client→server không có handler; phòng `sos:{id}` hiện KHÔNG ai join, victim
  theo dõi bằng poll 20s), 9 (VAPID), 10 (luồng SOS thật); Mục 2/11 bỏ `gis/queries.sql` (không tồn
  tại); Mục 4 + `.github/copilot-instructions.md` sửa luật localStorage. Đánh dấu 9 dòng nợ ở 15.3,
  15.4, 15.5, 15.6, 15.9 là "Hết lệch".
- `frontend/.gitignore`: sửa comment sai (`frontend/.env` thực tế BỊ ignore, cố ý); README dữ liệu
  bản đồ: 123 → 124 feature.

**Còn mở (cần quyết định, không phải lệch tài liệu):** victim chưa nhận `sos:updated` qua socket (phòng
`sos:{id}` không ai join) — đang dùng poll 20s, chạy được; muốn real-time thì thêm join. — **Đã làm (2026-12-16, Mục 15.41).**

### 15.28 Chuẩn bị deploy Render + Vercel (2026-11-25)

Chốt: FE **Vercel**, BE **Render free + ping** `/api/health` 5 phút/lần, tên miền mặc định, `SMS_DRY_RUN=true`
(chưa có Brandname eSMS). Hướng dẫn từng bước: `docs/HOSTING.md` Mục 0. Nhánh `chore/deploy-render-vercel`.
- **Bug chặn deploy đã sửa — rate limit dồn cả tỉnh vào 1 IP.** `UserThrottlerGuard` bucket theo `req.ip` cho
  route chưa có token (login/register), mà Express không tin `X-Forwarded-For` khi chưa bật `trust proxy` → sau
  proxy Render mọi request mang IP proxy → 5 lần đăng nhập của bất kỳ ai trong 15 phút là cả tỉnh bị 429. Sửa:
  `common/http/trust-proxy.ts` + biến `TRUST_PROXY_HOPS` (Joi: số nguyên 0–5, mặc định 0; Render đặt `1`).
  Đếm tầng từ phải nên client tự chèn IP giả ở đầu header không đổi được bucket. Test `test/trust-proxy.e2e-spec.ts`
  (HTTP thật, đỏ → xanh) + `env.validation.spec.ts`. ⚠️ **"Render = 1 tầng" CHƯA kiểm trên Render thật** — kiểm
  bằng HOSTING.md Mục 3 bước 7.
- `frontend/vercel.json` (mới): SPA fallback + `no-cache` cho `/`, `index.html`, SW + `immutable` cho `/assets/*`.
- `DATABASE_URL` trên Render dùng **Session pooler** của Supabase (host trực tiếp chỉ IPv6).
- Đề xuất proxy tile (`docs/tile-proxy-plan.md`) làm SAU, trên nhánh riêng, sau cờ bật/tắt — vì qua rewrite Vercel,
  IP Render thấy có thể là IP Vercel (cùng lớp lỗi trên) và Render free 0,1 CPU dùng chung với SOS.

**Kiểm chứng:** BE eslint sạch, 219/219 unit, 25/25 e2e (trừ `app.e2e-spec.ts` cần DB, đỏ sẵn), build sạch; FE build sạch.
**Còn nợ:** [ ] deploy thật + chạy HOSTING.md Mục 3 (bước 1–9), ghi kết quả vào đây. — **Một phần (2026-12-24, backend trên tài khoản
Render mới):** build/start đúng lệnh ở HOSTING.md, `/api/health` `database: up`, 3 tài khoản demo đăng nhập được, tạo SOS → tự giao đội → chỉ huy
và đội cùng thấy → huỷ không phạt, `gis/17–19` có hiệu lực. Bẫy gặp lại đúng như HOSTING.md: chuỗi `db.<ref>.supabase.co` → `ENETUNREACH`,
đổi sang Session pooler là chạy. Chưa kiểm frontend và bước 7 (IP sau proxy).

### 15.29 Proxy tile qua backend, cờ mặc định tắt (2026-11-25)

Nhánh `feature/tile-proxy`. Chi tiết + cách bật: `docs/tile-proxy-plan.md`. Làm SAU khi deploy (Mục 15.28)
theo yêu cầu người dùng; cờ `VITE_DUNG_PROXY_TILE` mặc định **tắt** nên merge không đổi hành vi production.
- BE `backend/src/tiles/`: `GET /api/tiles/:z/:x/:y.png` public, 600/phút/IP, chỉ ô trong tỉnh (+2 ô) — ngoài
  vùng `400` không gọi upstream (chặn dùng làm proxy bản đồ toàn cầu → IP Render bị OSM France chặn). Upstream
  404 → `404` (frontend lùi tile cha), lỗi/không phải ảnh → `502`. Trả `Cross-Origin-Resource-Policy: cross-origin`
  — **bắt buộc**: helmet mặc định `same-origin` làm trình duyệt chặn ảnh từ FE Vercel khác tên miền.
- **Khác đề xuất gốc 3 điểm:** (1) gọi thẳng Render, KHÔNG qua Vercel rewrite — qua rewrite IP Render thấy có thể
  là IP Vercel, rate limit dồn cả tỉnh (cùng lớp lỗi 15.28); (2) giới hạn vùng; (3) cầu dao chỉ đếm khi proxy lỗi
  MÀ upstream tải được cùng tile — `<img>` không đọc được mã HTTP, đếm mọi lỗi thì 404 hợp lệ ở vùng rừng zoom sâu
  sẽ ngắt oan. 4 lần/20 s → gọi thẳng upstream tới hết phiên + toast 1 lần.
- ⚠️ `LAMDONG_BBOX`/padding/max zoom có ở CẢ `backend/src/tiles/tile-bounds.ts` lẫn `frontend/src/constants/tileProvider.ts`
  — `tileProvider.spec.ts` import thẳng file backend để khoá trùng khít; sửa một bên là CI đỏ.
- Cache SW riêng `proxy-tiles` (`PROXY_TILE_PATTERN`).

**Kiểm chứng (TDD đỏ → xanh):** BE 231 unit + 32 e2e (thêm 12 + 7, e2e có `helmet()`), lint/build sạch; FE 306 test
(thêm 10), lint/build sạch. Backend thật ở máy gọi upstream thật: Đà Lạt z13 → 200 PNG (đã mở ảnh), header đúng; Hà
Nội → 400. **Còn nợ:** [ ] bật + chạy `docs/tile-proxy-plan.md` Mục 5 trên Render/Vercel thật, ghi kết quả vào đây.

**Bật lên production (2026-11-25) lộ bug — đã sửa trên nhánh `fix/tile-proxy-gioi-han-ket-noi`:** Chrome thật thấy
48/58 tile proxy `502`. Gốc: trình duyệt bắn ~40 tile song song → Render mở bấy nhiêu kết nối tới openstreetmap.fr →
26/40 bị từ chối/ngắt kết nối (đo thẳng Render); 6 song song thì 40/40. Sửa: `TilesService` giới hạn **6** request
upstream đồng thời (hàng đợi, > 200 chờ → `503`), thử lại 1 lần khi lỗi kết nối, keep-alive. ⚠️ Bài học: phép đo tải
lúc đầu chỉ 10 song song (1% lỗi) — **phải đo đúng kiểu tải của trình duyệt thật**, không chỉ một mức song song tuỳ chọn.
Chi tiết: `docs/tile-proxy-plan.md` Mục 4.1.

### 15.30 Mở tab mới bị "đăng xuất" — chia sẻ phiên giữa tab (2026-11-25)

Người dùng báo: đăng nhập ở 1 tab, mở tab khác thì thấy đã đăng xuất. Không phải bug mới — hệ quả của Mục 15.4:
phiên ở `sessionStorage`, **mỗi tab một bản** (chỉ "Nhân bản tab" mới chép sang). Nhánh `feature/phien-giua-tab`.
- **Đã cân nhắc + loại:** (1) `localStorage` — token sống cả sau khi đóng trình duyệt, rủi ro XSS cao hơn; (2) cookie
  httpOnly + `/api/auth/refresh` (người dùng chọn trước) — **không chạy được** với tên miền mặc định: `vercel.app` và
  `onrender.com` đều thuộc Public Suffix List → FE/BE là 2 site khác nhau → cookie bên thứ ba, Safari/iPhone (ITP) chặn
  hẳn, Chrome ẩn danh/Firefox chặn hoặc cô lập. Chỉ làm được khi có tên miền riêng (`app.x` + `api.x`) hoặc đưa REST qua
  Vercel rewrite (lại vướng IP Vercel — Mục 15.28).
- **Đã làm:** `utils/phienGiuaTab.ts` (BroadcastChannel, chỉ cùng origin). Tab chưa có phiên → `main.ts` hỏi các tab khác
  (chờ ≤ 300 ms) **trước** `app.use(router)` (router chạy guard ngay khi gắn). Đăng nhập/đăng xuất/đổi tên ở 1 tab → mọi
  tab làm theo (`auth.store` `setAuth`/`logout`/`capNhatUser` phát tin; `nhanPhien` nhận mà KHÔNG phát lại). Tab đang ở
  trang cần đăng nhập nhận tin đăng xuất → `App.vue` sẵn có tự đưa về trang chủ. Vẫn `sessionStorage`: đóng HẾT tab là mất
  phiên như cũ. Trình duyệt không có BroadcastChannel → hành vi y như trước.
- ⚠️ **Bẫy đã gặp:** `user.value` là Proxy reactive của Vue — `postMessage` ném `DataCloneError` khi clone Proxy, lỗi bị nuốt
  trong handler nên tab kia im lặng không nhận được gì. Phải gửi bản sao thường (`{ ...toRaw(user.value) }`). `postMessage` giờ
  bọc try/catch + `console.warn`.

**Kiểm chứng (TDD đỏ → xanh):** `phienGiuaTab.spec.ts` (8) + `auth.nhieuTab.spec.ts` (4, 2 Pinia = 2 tab — test "tab mới xin
được phiên" đỏ đúng vì lỗi Proxy trước khi sửa); FE 318 test, eslint + build sạch. **Chrome thật** (headless qua CDP, `vite
preview`, không backend để token giả không bị 401): tab mới mở thẳng `/ho-so` vẫn đăng nhập; đăng xuất ở tab 2 → tab 1 mất
phiên, tab 2 về `/`; đối chứng đóng hết tab → tab mới bị đẩy về trang chủ. **Chưa thử:** Safari/iPhone thật.

### 15.31 Nguồn tile chính Stadia Maps, openstreetmap.fr làm dự phòng (2026-11-25)

Nhánh `feature/tile-stadia` (tách từ `fix/tile-proxy-gioi-han-ket-noi` — merge PR đó trước). Người dùng chọn "nguồn
có key" thay vì proxy qua Render sau khi proxy lộ giới hạn kết nối (Mục 15.29) và hỏi vì sao trang lớn chịu được tải
(họ có cache/CDN/nguồn có hợp đồng; máy chủ tình nguyện không dành cho việc dồn tải).
- **Chọn Stadia** (so với MapTiler, Thunderforest — đọc trang giá 2026-11-25): Free 200.000 tile/tháng (1 tile = 1
  credit), phi thương mại được; MapTiler chỉ 100k + trần 5.000 phiên + dừng tới tháng sau khi vượt + bắt buộc logo.
  Tài khoản mới tự dùng thử Professional 14 ngày rồi **tự về Free, không cần thẻ** — nên CHỈ dùng style trong gói Free
  ("Standard Raster Basemaps"). Chọn style **`outdoors`**: có địa hình/độ cao, không vẽ ranh giới hành chính nét đứt
  chồng lên lớp ranh giới xã của app (`osm_bright` có).
- **Kiểm chứng trước khi code (MỞ ẢNH, không tin status — bài học Carto Mục 15.12):** 32 tile (Đà Lạt, rừng, Phú Quý,
  Phan Thiết × z11/14/16/18 × 2 style) đều 200 và là bản đồ thật, nhãn tiếng Việt, **có tới z18 ở cả rừng/Phú Quý**
  (openstreetmap.fr 404 từ z16). CORS `*`. Xác thực theo tên miền: không key từ `cuu-ho-ld.vercel.app` → 401 (chưa
  đăng ký tên miền ở Stadia lúc thử) → code hỗ trợ cả key (`?api_key=`) lẫn không key.
- **Code:** `tileProvider.ts` (`STADIA_TILE_URL`, `STADIA_ATTRIBUTION`, `STADIA_HOST_PATTERN`), cờ `coDungStadia()` /
  `khoaStadia()` (`tinhNangBackend.ts`, biến `VITE_TILE_STADIA`, `VITE_STADIA_API_KEY`). `tileLayer.ts`: cầu dao proxy
  tổng quát thành **"nguồn chính"** (Stadia > proxy) với dự phòng luôn là openstreetmap.fr — Stadia hết hạn mức/lỗi →
  4 lần/20 s → chuyển hẳn sang .fr + toast "nguồn bản đồ dự phòng". Ghi nguồn đổi theo (Stadia + dự phòng). Cache SW
  riêng `stadia-tiles` (tile lấy từ cache không trừ hạn mức). Bộ offline z8–10 giữ nguyên (style OSM, đổi style ở z11).
- ⚠️ **Key KHÔNG được commit** — chỉ đặt trên Vercel. Đã kiểm `grep` toàn repo + `dist` sau khi thử.

**Kiểm chứng (TDD đỏ → xanh):** 10 test mới (FE 328), eslint + build sạch. Chrome thật (`vite preview` build có bật
Stadia + key qua biến môi trường lệnh build): 100/100 tile Stadia 200 ở z12–18, 0 tile dự phòng, z8–10 vẫn offline,
ghi nguồn đúng. **Chưa thử:** mạng Viettel trên điện thoại (DNS Viettel từ chối truy vấn từ máy dev — không kiểm được
Viettel có chặn `stadiamaps.com` không); hành vi thật khi vượt 200.000 tile.

### 15.32 Bảng điều phối: thẻ SOS chi tiết + xếp theo mức độ, ghim đặt cảnh báo, lọc xã/phường, báo cáo mới tới commander (2026-11-10)

Nhánh `feature/ui-chi-huy-sos-canh-bao`. Bản đầu chỉ frontend; khi review (2026-11-26) thêm 1 route backend tra tên
đường (xem dòng "Tên đường qua backend" cuối mục), không đổi DB.
- **Thẻ SOS** (`DashboardView.vue`): tên xã thay mã số ("Phường Lâm Viên - Đà Lạt", không còn "Xã/phường 24778" —
  `composables/useXaPhuong.ts`, đọc từ chính `public/data/lamdong-wards.geojson`), tên đường (Nominatim
  qua backend — xem dòng "Tên đường qua backend" dưới; chỉ tra 30 thẻ đầu), ngày giờ đầy đủ + "x phút trước", số điện thoại bấm gọi được, nhãn mức độ.
- **Mức độ + sắp xếp** (`constants/sosMucDo.ts`): backend KHÔNG có cột mức độ → suy ra từ `type` (nguy kịch:
  đuối nước/cháy/sạt lở; nặng: lũ/y tế/tai nạn; vừa: lạc/dã ngoại; nhẹ: còn lại). Mặc định xếp khẩn cấp nhất trước,
  cùng mức thì ca `pending` trước rồi mới nhất; ca đã kết thúc luôn ở cuối. Có chọn "Mới nhất"/"Chờ lâu nhất". Viền
  trái + nền thẻ theo MỨC ĐỘ (trước đây theo trạng thái); SOS `pending` < 5 phút nhấp nháy; tab SOS đếm "N ca gấp".
- **"+ Đánh dấu cảnh báo"**: trước đây chỉ đổi con trỏ, click mò là mở form ngay. Giờ tái dùng ghim kéo được của
  báo hộ (`useGhimViTri`, nới kiểu tham số sang `Readonly<Ref>`) + bảng "Chọn vị trí cảnh báo" (tên đường, toạ độ,
  "Ghim tại tâm bản đồ", "Xác nhận vị trí"). Đang xem ≥ zoom 12 thì đặt sẵn ghim ở tâm. Dashboard không còn truyền
  `placing-hazard`/`@pick-location` cho `RescueMap` — prop đó giờ không ai dùng (chưa xoá).
- **Lọc xã/phường** (`components/map/ChonXaPhuong.vue`, control Leaflet dưới nút "Vị trí của tôi", tìm không dấu):
  chọn xã → `flyToBounds` khung xã (maxZoom 15). Dashboard: lọc luôn danh sách SOS (`useSosDashboard.locXa`, "Xoá
  lọc" bỏ cả lọc xã). MapView (victim): chỉ di chuyển bản đồ.
- **Báo cáo sự cố chờ duyệt**: backend ĐÃ có đủ (`hazard-report:new` tới `province:lamdong`, duyệt → `hazards.create`
  → `notification:system`). Lỗ hổng ở frontend: chỉ Dashboard nghe `hazard-report:new`. Giờ `NotificationListener`
  ghi vào chuông (loại `bao-cao-moi`, bấm → `/dashboard?tab=reports`) + toast ở mọi trang trừ Dashboard; Dashboard
  thêm dải vàng "Có N báo cáo chờ duyệt". MapView trước đây KHÔNG nghe `notification:system` → cảnh báo vừa duyệt
  không hiện cho người dân tới khi F5; giờ nghe + tải lại mỗi 60 s và khi quay lại tab (`layCanhBaoDangHoatDong(true)`
  không toast lỗi), vì sự kiện chỉ tới đúng xã của cảnh báo.
- **Test**: `vitest.config.ts` thêm `setupFiles: src/test-utils/setup.ts` chặn `diaChiService` cho MỌI test (không
  gọi Nominatim thật kể cả CI); spec riêng của service dùng `vi.unmock`. 21 test mới (xaPhuong, sosMucDo,
  diaChiService, ChonXaPhuong, NotificationListener, DashboardChiTietSos) → 317 test pass; eslint + vue-tsc + build
  sạch. Ảnh chụp Chrome headless với API giả: thẻ, sắp xếp, bay tới phường, ghim + tên đường đều đúng.
- **Còn nợ / giới hạn**:
  - [ ] Chưa test với backend/DB thật và điện thoại thật (kéo ghim trên màn cảm ứng).
  - [ ] Commander đóng hẳn trình duyệt vẫn không biết có báo cáo mới — cần B thêm Web Push cho `hazard-report:new`
    (đã có hạ tầng push Mục 15.24). Victim ở xã khác/không có xã không nhận `notification:system` (chỉ bắn
    `province:lamdong` + `ward:{xã}`), đang bù bằng tải lại 60 s; muốn tức thì thì B bắn thêm vào mọi victim.
  - [x] ~~Nominatim gọi thẳng từ trình duyệt~~ — **Đã chuyển qua backend (2026-11-26, review PR #15)**, xem dưới.
    Vẫn là máy chủ Nominatim công khai, không SLA; muốn bền hơn thì lưu `address` vào `sos_requests` lúc tạo SOS.
  - [ ] CSV vẫn xuất mã xã (chưa đổi sang tên).
- **Tên đường qua backend (review PR #15, 2026-11-26).** Bản đầu trình duyệt commander gọi thẳng
  `nominatim.openstreetmap.org`: (1) DNS Viettel chặn cả tên miền `openstreetmap.org` (Mục 15.12) → mạng Viettel
  không bao giờ có tên đường, im lặng; (2) toạ độ nạn nhân rời trình duyệt tới bên thứ ba kèm IP/Referer commander;
  (3) giới hạn 1 lượt/giây chỉ tính trong từng trình duyệt, không cho cả hệ thống. Giờ: `GET /api/geocode/reverse`
  (`backend/src/geocode/`, chỉ commander, chỉ toạ độ trong `LAMDONG_BBOX` → ngoài tỉnh 400) — cache chung 7 ngày
  (≤ 5000 mục, giữ cả kết quả "không có đường"), hàng đợi 1 lượt/1,1 s cho CẢ server (> 50 chờ → 503), Nominatim
  lỗi → 503 không cache, log không ghi toạ độ. User-Agent: `GEOCODE_USER_AGENT` → `TILE_PROXY_USER_AGENT` → chuỗi
  chung. Frontend `diaChiService.ts` gọi qua `http` (`khongHienToastLoi`), gửi tuần tự, timeout 15 s. Test: BE
  `geocode.service.spec.ts` (7) + `test/geocode.e2e-spec.ts` (4, RolesGuard thật); FE `diaChiService.spec.ts` viết
  lại (4). Chưa gọi Nominatim thật qua backend trên Render.

### 15.33 Chữ mờ ở chế độ tối + header đè nội dung + thống kê theo xã + tăng tốc chuyển trang (2026-11-18)

Cùng nhánh `feature/ui-chi-huy-sos-canh-bao`, chỉ frontend.
- **Chữ mờ khi bật chế độ tối** ở Hệ thống, Thống kê, Người dùng, Báo cáo: 4 trang nền `--fog` bị sót khỏi 3
  danh sách "vùng luôn nền sáng" trong `style.css` → tiêu đề/nút thành chữ kem trên nền kem. Đã thêm;
  `src/views/trangNenSang.spec.ts` tự quét mọi `*View.vue` nền `--fog` và đỏ nếu thiếu (đỏ 4 → xanh).
- **Chữ phụ dưới chuẩn tương phản**: ~45 chỗ `color: rgba(42,42,36, 0.45–0.69)` (≈ 2.7–4:1) nâng lên `0.75`
  (≈ 6:1) toàn `src/` (trừ placeholder). `.row-locked` opacity 0.6 → 0.8.
- **Header đè nội dung**: luật `header { position: fixed }` (Mục 15.9) đổi thành `header.site-header`;
  thanh trên các trang quản trị/cá nhân `position: sticky`.
- **MapStats** (`map-style.css .map-stats`): chế độ sáng giờ nền `--fog-dim` chữ tối; chế độ tối giữ xanh đen.
- **Thống kê theo xã** (Dashboard): trước cố định 30 ngày, chỉ vẽ vòng tròn, rỗng thì im lặng (dữ liệu
  thử cũ hơn 30 ngày → commander tưởng hỏng). Giờ có bảng xếp hạng xã nổi trên bản đồ, chọn 7/30/90/365
  ngày, câu báo khi rỗng, tự `fitBounds`, bấm xã → bay tới.
- **Ghim cảnh báo**: bỏ nút "Ghim tại tâm bản đồ"; bấm "+ Đánh dấu cảnh báo" là ghim đặt ngay ở tâm.
  `useGhimViTri` nhận thêm tham số chữ tooltip.
- **Chuyển trang**: hiệu ứng `out-in` trước đây 0.22s rời + 0.22s vào → giờ rời tức thì, vào 0.15s.
  `router/taiTruocTrang.ts` tải trước (lúc rảnh, theo vai trò) mã các trang hay mở. Đo Chrome headless
  (dev, API giả): Dashboard → Thống kê ~30 ms sau khi tải trước.
- **Victim báo cảnh báo chờ duyệt**: đã có sẵn (nút "Báo cáo sạt lở / chặn đường" trên `/map` khi đăng
  nhập → hàng "Báo cáo chờ duyệt"), không làm thêm.
- Kiểm chứng: 327 test, eslint, vue-tsc, build sạch; ảnh chụp sáng/tối 6 màn hình.

### 15.34 Khoá đăng nhập chỉ tính lần SAI + bản đồ chỉ trong tỉnh + mở lại trang nhanh (2026-11-18)

Cùng nhánh `feature/ui-chi-huy-sos-canh-bao`. **Có sửa backend (auth, users) — cần B review.**
- **Lỗi thật:** nhập sai 1–2 lần đã bị "thử lại sau vài phút", chờ 5 phút vẫn bị. Nguyên nhân: `@Throttle`
  của `POST /api/auth/login` là 5 lần/15 phút/IP và đếm CẢ lần đăng nhập ĐÚNG; test nhiều tài khoản trên một
  máy (chung IP) là hết lượt; khoá kéo dài 15 phút. Sửa: `auth/login-attempts.service.ts` chỉ đếm lần SAI theo
  (IP, số điện thoại), sai 5 lần trong 15 phút → khoá 15 phút (không so mật khẩu khi đang khoá), đăng nhập
  đúng xoá bộ đếm. 429 có câu tiếng Việt "thử lại sau N phút"; sai lần 4–5 → 401 "(còn N lần thử)". Trần chung
  của route nâng 5 → 30/15 phút/IP. Bộ đếm trong RAM (mất khi khởi động lại; nhiều instance thì đếm riêng).
  FE `thongBaoLoi.ts`: 429 có tiếng Việt thì hiện nguyên câu của backend.
- **Xác thực JWT nhanh hơn:** `JwtStrategy` trước đây đọc tài khoản từ DB ở MỌI request (~350 ms Supabase).
  `UsersService.findByIdForAuth` nhớ tạm 15 s; `updateRole/updateStatus/updateMyName/changeMyPassword` xoá bản
  nhớ tạm ngay. Thay đổi bằng SQL thẳng nơi khác (`is_flagged`/`late_cancel_count` trong `SosService.cancel`)
  có thể trễ tối đa 15 s trong `req.user`.
- **Bản đồ chỉ trong tỉnh** (`utils/gioiHanTinh.ts`, dùng ở `useLeafletMap` + `RescueMap`): `maxBounds` = viền
  tỉnh + 12%, `maxBoundsViscosity: 1`, `minZoom` = mức vừa khít tỉnh; lớp che KÍN (fillOpacity 1, màu nền
  `#eae3d0`) toàn bộ vùng ngoài tỉnh — không còn hiện nước láng giềng, tỉnh khác, địa danh biển đảo. Viền tỉnh:
  `public/data/lamdong-outline.geojson` (29 KB, đất liền + đảo Phú Quý) sinh bằng `npm run build:outline`
  (`scripts/build-province-outline.mjs`, mapshaper dissolve từ `lamdong-wards.geojson`) — chạy lại sau
  `build:wards`. Đã thêm vào runtime cache của service worker. Lớp che vẽ SVG pane riêng z-index 350.
- **Mở lại trang nhanh:** `utils/nhoTam.ts` nhớ tạm (RAM, không ghi ổ đĩa) kết quả API lần trước của Thống
  kê/Người dùng/Hệ thống/Bảng điều phối (SOS, đội, cảnh báo); mở lại hiện ngay rồi tải mới ở nền; "Đang tải..."
  chỉ hiện khi chưa có gì. Đăng xuất xoá hết (`auth.store` `xoaPhienCucBo`, chạy ở MỌI tab — kể cả tab nhận tin đăng xuất từ tab khác, Mục
  15.30); nhận phiên của tài khoản KHÁC từ tab khác cũng xoá (`nhanPhien`). Đo bản build (`vite preview`, API giả trễ
  400 ms): lần đầu ~450 ms, mở lại 40–110 ms.
- Kiểm chứng: BE 230 unit + 24 e2e (thêm `login-lockout.e2e-spec.ts` HTTP thật), FE 334 test, eslint/tsc/build
  sạch cả hai; ảnh chụp: kéo/thu nhỏ hết cỡ vẫn chỉ thấy tỉnh, nút "−" tự khoá.
- Review PR #15 (2026-11-26): cache xác thực `UsersService` giờ xoá SAU `save()` — xoá trước thì request chen vào
  giữa lúc lưu nạp lại bản cũ, tài khoản vừa khoá vẫn qua được tới 15 giây (test đỏ → xanh).
- Còn nợ: [ ] chưa thử trên điện thoại thật (kéo bản đồ sát biên); [ ] bộ đếm sai mật khẩu chưa dùng chung khi
  chạy nhiều instance backend.

### 15.35 Bug thật đã sửa (2026-12-10) — nạn nhân không thấy đường đi, SOS kẹt `pending`, rescuer chỉ còn đường chim bay khi cảnh báo chặn mất lối ra

Báo từ bản deploy (Vercel + Render + Supabase): đăng ký tài khoản, gọi cứu trợ → bản đồ nạn nhân không hiện đường
đi kiểu Google Maps/Grab; ảnh chụp màn hình rescuer chỉ có đường thẳng nét đứt. Điều tra bằng đọc DB thật (chỉ
SELECT) + gọi lại ORS thật, không đoán. Nhánh `fix/duong-di-khi-bi-canh-bao-chan` cắt từ `main` `4bfea59`.
- **Nguyên nhân (4 mắt xích, đều có số đo):**
  1. 3 cảnh báo đỏ đang hoạt động (2 sạt lở + 1 cây đổ, bán kính 200 m, do tài khoản commander thử tạo 18–25/11)
     làm `avoid_polygons` của ORS thành ràng buộc CỨNG không thoả được: ORS trả `404` mã `2009` "Route could not
     be found" cho tuyến đội Lâm Viên 1 → SOS. Chỉ cần sạt lở `7263fe0b` là đủ hỏng (đường tới nạn nhân phải đi
     qua vùng này); bỏ riêng nó thì 2 vùng còn lại ORS né được (3,10 km, ~4 phút).
  2. `RoutingService.findRoute` nuốt lỗi đó thành `503` → `RescuerView` lùi về đường thẳng nét đứt.
  3. Auto-assign: `pickBestTeamByRoad` coi đội duy nhất còn rảnh là "bị chặn" và loại (Mục 15.14.1 từng chủ ý "loại
     đội bị chặn") → một SOS `fire` gửi 14:29 ngày 26/11 kẹt `pending` suốt, không đội nào được giao.
  4. Phía nạn nhân vốn chỉ có ghim SOS + chấm đội, KHÔNG có đường/thời gian đến (`/api/routing/route` chỉ role
     `rescuer`) — dù ORS tốt, nạn nhân cũng không thấy đường.
- **Phát hiện kèm theo:** 2 đội (Xuân Hương 1 và 2) kẹt `busy` mà không có SOS nào đang chạy (từ 08/11 và 06/10 lúc
  10:16 giờ VN) nên cũng không nhận được SOS. Nguyên nhân chưa chứng minh được — khả năng cao là dữ liệu thử bị xoá
  bằng SQL: `cancel()` mới nhả đội, xoá SOS bằng SQL thì KHÔNG (cùng phút với lần thử giao diện ở Mục 15.18, nơi
  chèn rồi xoá SOS thử bằng SQL). **Dọn dữ liệu thử bằng SQL phải tự `UPDATE rescue_teams SET status='available'`.**
- **Đã sửa — 3 việc** (`docs/api-contract.md` Mục 2 + 3 cập nhật theo):
  1. **Không có đường tránh → vẫn có đường, nói rõ là xuyên vùng cảnh báo.** `RoutingService.findRoute`: ORS
     `404`/`2009` khi có `avoid_polygons` → thử lại MỘT lần KHÔNG né, trả tuyến kèm `crosses_hazard: true` +
     `hazards_crossed` (`HazardsService.findCrossedBy`: cảnh báo đỏ mà đường đi cắt vào, PostGIS `ST_DWithin` theo
     bán kính từng cảnh báo; tra DB lỗi → mảng rỗng). `503` giờ chỉ còn khi chính lần không né cũng không có tuyến.
     FE: `RescueMap` vẽ cam nét đứt (không vẽ tuyến thay thế — nó cũng không né), `RescuerView` ghi "⚠ xuyên vùng
     cảnh báo chặn đường" ở thẻ nhiệm vụ + chú thích bản đồ nêu loại cảnh báo (VD "Sạt lở"). Cam = "có đường
     nhưng thận trọng", xanh liền = đã né hết, xám nét đứt = không có đường bộ nào.
  2. **Auto-assign không bỏ SOS `pending` chỉ vì cảnh báo.** `pickBestTeamByRoad` thêm mode `through_hazard`. Thứ tự
     ưu tiên: đường tránh được cảnh báo > đội chưa kết luận được (ORS lỗi/điểm không gần đường — giữ hành vi cũ) >
     đường xuyên vùng cảnh báo nhanh nhất. Đội xuyên chỉ dùng khi hết CẢ 2 tầng (10/20 km) mà không có đội đường sạch
     — đội đường sạch ở tầng 20 km thắng đội xuyên ở tầng 10 km, vì xuyên sạt lở có thể không đi nổi. `sos_timeline`
     ghi "KHÔNG có đường tránh vùng cảnh báo chặn đường — tuyến đi xuyên vùng cảnh báo, cần thận trọng". SOS giờ chỉ
     còn `pending` khi không có đội `available` nào trong 20 km. **Đánh đổi có chủ đích:** SOS đã tự giao thì
     commander KHÔNG đổi đội được (`PATCH /:id/assign` chỉ nhận `pending`) — xem "Còn nợ".
  3. **Nạn nhân thấy đường + thời gian đội đang tới (kiểu Grab).** Endpoint mới `GET /api/sos/:id/team-route` (role
     `victim`, chỉ chủ SOS, 30/phút): tuyến từ vị trí GPS gần nhất của đội tới nạn nhân, bản nhẹ
     (`findRoute(..., { detailed: false })` — không chỉ dẫn rẽ/tuyến thay thế/`language`), cache RAM 25 giây theo SOS
     (chỉ cache lần thành công), `data:null` khi chưa có đội/đội chưa gửi GPS/đã `arrived`/SOS kết thúc/ORS lỗi.
     FE `useSos`: lấy tuyến NGAY khi SOS vừa được giao đội (kết quả tạo SOS đã `assigned`, socket báo vừa giao đội,
     khôi phục sau F5) thay vì chờ lượt poll 20 giây; lần tải lỗi thì GIỮ tuyến cũ (không để đường biến mất rồi hiện
     lại). `useLeafletMap.capNhatTuyenDoiToiNanNhan` vẽ xanh liền / cam nét đứt và tự thu khung nhìn đúng MỘT lần
     (các lượt poll sau không giật bản đồ khi người dùng đang xem chỗ khác); `SosTrackerPanel` ghi "Theo đường bộ
     còn ~3,1 km · dự kiến đến sau ~4 phút" + cảnh báo khi xuyên vùng. Thay thế câu "chỉ có vị trí, không có
     đường/thời gian đến" ở Mục 15.18.
- **Dữ liệu thật đã đổi (DB dùng chung — người dùng duyệt từng việc, 2026-12-10 ~19:52 giờ VN, 1 transaction):** gỡ
  cảnh báo sạt lở `7263fe0b` (`is_active=false`, `resolved_at`); đặt Xuân Hương 1 và 2 về `available` (điều kiện bảo
  vệ: đang `busy` VÀ không có SOS nào đang chạy). Ghi bằng SQL nên KHÔNG phát socket — màn hình đang mở cần F5.
- **Kiểm chứng:** test viết trước, đỏ → xanh. BE: `npm test` 25 suite / 295 test, eslint (không `--fix`) + `nest build`
  sạch; e2e mới `test/sos-team-route.e2e-spec.ts` (4 test, đỏ trước khi có endpoint). FE: 67 file / 427 test, eslint +
  `npm run build` (có `vue-tsc`) sạch. Với ORS THẬT + DB THẬT (chỉ đọc): `findCrossedBy` đúng SQL; tuyến Lâm Viên 1 →
  SOS y tế với cả 3 vùng chặn = 3,10 km / ~4 phút kèm `crosses_hazard`; `detailed:false` không có chỉ dẫn/tuyến thay
  thế; `pickBestTeamByRoad` trả `through_hazard` (~7,6 phút); bỏ `7263fe0b` → tuyến thường, không cờ. Giao diện
  (frontend từ nhánh + backend GIẢ dùng `RoutingService` thật và ORS thật, không đụng DB): nạn nhân desktop + điện
  thoại 375×812, rescuer — có vùng chặn: cam nét đứt + cảnh báo; bỏ vùng chặn: xanh liền và tuyến tự đổi ở lượt poll
  mà không giật khung nhìn; không còn link Google Maps; console không lỗi.
- **Lỗi chỉ lộ khi thử ORS thật:** với `instructions:false`, ORS BỎ HẲN `properties.segments` → `findRoute` ném
  "Cannot read properties of undefined (reading 'flatMap')". Mock trong test lúc đầu có `segments` nên test xanh giả;
  sửa mock cho khớp ORS thật (đỏ) rồi mới sửa mã (`segments?`). Cùng bài học Mục 15.11: **mock phải khớp response THẬT.**
- **Còn nợ / giới hạn:**
  - [ ] Chưa thử trên điện thoại thật và trên bản deploy Vercel/Render (mới thử trình duyệt giả lập); cần deploy sau
    khi merge. SOS đã kẹt `pending` từ trước không tự được giao lại (mã mới chỉ chạy lúc tạo SOS) — commander phân
    công tay hoặc nạn nhân huỷ/gửi lại.
  - [ ] **Quota ORS:** mỗi SOS đang có đội tốn ≤1 lượt tuyến/25 giây (+1 lượt "thử lại không né" khi bị chặn), cộng
    lượt của rescuer (30 giây) và lúc tạo SOS (tới 3+5 đội) — free tier có hạn mức theo ngày/phút: đủ demo, chưa đủ
    cho nhiều SOS đồng thời. Cache nằm trong RAM từng instance backend.
  - [x] **Commander chưa đổi được đội của SOS đã giao** — **Đã làm (2026-12-16): `PATCH /api/sos/:id/reassign`, Mục 15.40.** — với SOS giao qua tuyến xuyên vùng cảnh báo mà người điều
    phối thấy không đi nổi, chưa có cách giao lại.
  - [ ] Đầu tuyến ORS là điểm trên đường gần đội nhất (ORS "snap", mặc định tới 350 m) nên có thể lệch chấm đội vài
    chục–vài trăm mét; trên điện thoại, thẻ theo dõi (cao thêm do dòng cảnh báo) có thể che chấm đội — kéo bản đồ là thấy.
  - [ ] Cảnh báo bán kính lớn đặt sát vị trí đội/nạn nhân làm ORS "không có đường tránh" — có thể nới
    `avoid_polygons` cho vùng chứa điểm đầu/cuối (chưa làm, cần quyết định nghiệp vụ).

### 15.36 Hạn chế đăng ký bằng số điện thoại bất kỳ — bước 1, chưa có OTP (2026-12-10)

Trước đây `POST /api/auth/register` chỉ kiểm số dạng `0` + 9–10 chữ số → ai cũng đăng ký được bằng số
của người khác, và script đăng ký hàng loạt chỉ vướng rate limit 3/giờ/IP. Chưa làm được OTP vì eSMS
đang bị nhà mạng từ chối tin (docs/ket-qua-kiem-thu-va-hieu-nang.md, TC-12). Nhánh `feature/han-che-dang-ky-sdt`.
- **Chỉ số di động Việt Nam:** `RegisterDto` regex `^0[35789]\d{8}$` (10 số, đầu 03/05/07/08/09), câu lỗi
  tiếng Việt. Frontend `utils/soDienThoai.ts` chuẩn hoá (bỏ khoảng trắng/dấu, `+84`→`0`) và báo lỗi trước
  khi gửi. `LoginDto`/`AdminCreateUserDto` CỐ Ý giữ regex cũ để tài khoản đã có vẫn đăng nhập được.
- **CAPTCHA Cloudflare Turnstile** (miễn phí): `auth/captcha.service.ts` kiểm token qua `siteverify` TRƯỚC khi
  đụng DB. Bật bằng `TURNSTILE_SECRET_KEY` (backend) + `VITE_TURNSTILE_SITE_KEY` (frontend) — phải bật CÙNG
  LÚC; trống = tắt. Cloudflare không gọi được (mạng lỗi) → **cho qua** + log: chặn người dân tạo tài khoản lúc
  thiên tai vì dịch vụ ngoài lỗi tệ hơn lọt vài tài khoản rác. Token dùng 1 lần — `TurnstileWidget.vue` tự xin
  token mới sau mỗi lần gửi lỗi. CAPTCHA chỉ chặn bot, **không** chứng minh người dùng giữ số.
- **Cờ `users.phone_verified`** (`gis/14-add-phone-verified.sql`): tự đăng ký → `false`; commander tạo ở trang
  Người dùng → `true`; migration đặt `true` cho rescuer/commander đã có. `GET /api/sos`, `/api/sos/:id` trả
  `victim_phone_verified`, socket `sos:new` trả `victimPhoneVerified` (sửa đủ 3 bản `socket-events.types.ts`).
  Bảng điều phối, modal SOS, màn hình đội cứu hộ hiện nhãn vàng **"SĐT chưa xác minh"** khi cờ là `false`
  (backend cũ không gửi cờ → không hiện). **Không chặn gửi SOS** (cùng lý do Mục 15.1 với `is_flagged`).
- ⚠️ **Chạy `gis/14` trên Supabase TRƯỚC khi deploy backend này:** TypeORM SELECT mọi cột của entity `User`,
  thiếu cột `phone_verified` là mọi truy vấn users lỗi 500 — đăng nhập hỏng hết.

**Kiểm chứng (TDD đỏ → xanh):** BE 303 unit (thêm `captcha.service.spec.ts` 5 + đăng ký/SOS/users) + 62 e2e
(`auth-register.e2e-spec.ts`: 4 số sai → 400, CAPTCHA sai → 400 không đụng DB), lint/build sạch. FE 434 test
(thêm `soDienThoai.spec.ts`, 4 test `AuthModal`, 1 test nhãn ở `DashboardChiTietSos`), lint/build sạch.
Thật: `CaptchaService` gọi Cloudflare với khoá thử `1x…AA` → qua, `2x…AA` → 400; Chrome headless + khoá thử
site `1x00000000000000000000AA`: ô "Thành công!" hiện, số bàn `0212345678` bị chặn không gửi, `035 123 4567`
gửi thành `0351234567` kèm token (API giả). `RescuerView.spec.ts` (đổi tiến độ) đỏ 1 lần khi chạy cả bộ
song song, chạy riêng và chạy lại cả bộ 2 lần đều xanh — nghi chập chờn do thời gian, chưa điều tra.

**Còn nợ:**
- [ ] Chạy `gis/14` trên Supabase; tạo site Turnstile (khai báo tên miền Vercel), đặt 2 khoá trên Render + Vercel.
- [ ] Chưa chạy với DB thật (cột chưa có trên Supabase) và chưa thử trên điện thoại thật.
- [ ] Widget Turnstile rộng cố định 300 px — màn hình < 360 px có thể tràn modal.
- [ ] Bước 2: OTP qua SMS/Zalo khi eSMS gửi được → `phone_verified = true`; tài khoản victim cũ vẫn `false`.
- [ ] Trình duyệt không tải được script Cloudflare (bị chặn mạng) → không đăng ký được (backend chỉ cho qua khi
  CHÍNH backend không gọi được Cloudflare).

### 15.37 Phân loại mức độ khẩn cấp SOS cấp 1–4 (2026-12-13)

Giảng viên yêu cầu phân tích sâu từng loại SOS theo mức độ (VD cháy, cháy rừng cấp 1–4). Nghiên cứu nguồn chính thống
+ bảng câu hỏi: `docs/phan-loai-muc-do-sos.md` (QĐ 18/2021/QĐ-TTg, NĐ 156/2018 Điều 46 cấp dự báo cháy rừng, START,
MPDS...). Nhánh `feature/phan-loai-muc-do-sos` (cắt từ `main` `5c29c1b`, đã merge lại `main` sau PR #22 — Mục 15.36). TDD: mọi test mới viết trước, chạy đỏ rồi mới viết code.
- **Thang 4 cấp:** 4 Nguy kịch · 3 Nghiêm trọng · 2 Trung bình · 1 Thấp. Cấp mặc định theo loại = đúng bảng cũ
  (`sosMucDo.ts` trước đây) — SOS bỏ qua câu hỏi xếp y như trước, không ca nào bị hạ cấp.
- **Câu hỏi hỏi SAU khi SOS đã gửi** (`SosPhanLoaiPanel.vue` trên `/map`), bỏ qua được (nhớ theo id SOS qua
  `utils/khoLuuTru.ts`), không hiện khi SOS còn trong hàng đợi offline. Cháy hỏi "Cháy ở đâu?" trước (nhà/rừng — 2
  bộ câu khác nhau, cháy rừng mặc định cấp 3); không thêm loại SOS mới. Có số người (≥ 3 → +1), nút gọi 114 (cháy) /
  115 (y tế, đuối nước), sạt lở "chỉ chặn đường" gợi ý dùng báo cáo chặn đường.
- **Backend tính cấp** (`backend/src/sos/triage/sos-triage.ts`, TS thuần): cấp cao nhất trong các câu có cấp đã chọn,
  +1 mỗi câu "làm nặng thêm" và khi ≥ 3 người, tối đa 4. Frontend có bản sao `constants/sosPhanLoai.ts` chỉ để hiện
  câu hỏi; `sosPhanLoai.spec.ts` import thẳng file backend — **sửa một bên mà quên bên kia là CI đỏ**.
- **Điều phối chốt cấp** (`MucDoSosPanel.vue` trong modal Dashboard): thấy câu trả lời bằng câu chữ, chỉnh cấp + lý do.
  Đã chỉnh tay thì nạn nhân trả lời lại cũng KHÔNG đổi cấp (vẫn lưu câu trả lời). Mọi thay đổi ghi `sos_timeline`
  (`triage` / `severity_changed`) và phát `sos:severity-updated` (event riêng — handler `sos:updated` hiện toast).
- **Chống bỏ quên ca cấp thấp** (chỉ hiển thị + xếp, không đổi DB): ca `pending` cấp 1 chờ ≥ 60 phút, cấp 2 chờ ≥ 30
  phút được xếp như cấp trên, modal ghi rõ lý do. Dashboard đồng hồ 30 giây nên thứ tự tự đổi.
- Rescuer thấy nhãn mức độ + số người trên thẻ nhiệm vụ. Nhãn `.muc-tag` chuyển lên `style.css` dùng chung.
- **Thứ tự deploy:** chạy `gis/15-add-sos-severity.sql` trên Supabase TRƯỚC khi deploy backend. Cột `severity` cố ý
  cho NULL để backend cũ vẫn INSERT được; frontend gặp NULL/thiếu thì lấy cấp mặc định theo loại.

**Kiểm chứng:** BE 27 suite / 363 unit (`sos-triage.spec.ts` 55, `sos-severity.service.spec.ts` 13) + e2e
`sos-severity` + `sos-socket` + `sos-team-route` 20/20 (HTTP thật, RolesGuard thật), lint/build sạch. FE 70 file /
451 test, eslint + `vue-tsc` + build sạch. **Chưa chạy trên trình duyệt thật / DB thật** (chưa chạy `gis/15`).

**Lỗi thật sau khi chạy `gis/15` (2026-12-13):** bấm "Gửi thông tin" → toast "Máy chủ đang gặp sự cố". Đọc ràng buộc trên
DB thật (chỉ SELECT): CHECK của `severity_source` lưu `E'\r\ntriage'` — dòng SQL bị ngắt NGAY TRONG chuỗi lúc dán vào
Supabase SQL Editor, nên mọi `UPDATE ... severity_source = 'triage'` bị DB từ chối → 500. File trong repo đúng, test
không bắt được vì không chạy migration thật. Sửa: `gis/16-fix-severity-source-check.sql` (dựng lại ràng buộc, mỗi giá
trị một dòng, cuối file tự kiểm). **Bài học:** dán migration xong thì đọc lại `pg_get_constraintdef` của các CHECK mới.

**Còn nợ / giới hạn:**
- [ ] Chạy `gis/16` trên Supabase (gis/15 đã chạy, nhưng ràng buộc bị hỏng như trên); thử trọn luồng trên điện thoại (gửi SOS → trả lời → Dashboard đổi cấp tức thì).
- [ ] Câu trả lời do nạn nhân tự khai, có thể phóng đại — chỉ là cấp ban đầu, điều phối phải gọi xác minh.
- [x] Chưa dùng cấp để chọn đội theo chuyên môn (`specialties`) hay gửi push riêng cho ca cấp 4 (tài liệu mục 6.3–6.4). — **Đã làm (2026-12-16, Mục 15.41)**, chỉ lúc tự phân công khi tạo SOS.
- [ ] Ngưỡng nâng cấp 60/30 phút và câu hỏi chưa được giảng viên duyệt (4 câu hỏi ở tài liệu mục 9).

### 15.38 Giao diện điện thoại + bỏ marker minh hoạ, thanh thống kê và bảng chú thích ở /map (2026-12-03)

Nhánh `fix/giao-dien-dien-thoai`, chỉ frontend.
- **Bỏ dữ liệu minh hoạ**: `stores/mapData.ts` không còn 5 "điểm tiếp nhận" và 3 "báo cáo sự cố" giả — bắt đầu
  rỗng, chỉ có đội cứu hộ thật từ API (rescuer/commander). `useLeafletMap` vẽ lại lớp đội khi danh sách tải xong
  (trước đây lớp dựng 1 lần lúc khởi tạo, chỉ đúng nhờ có sẵn dữ liệu giả). Test `mapData.spec.ts` (đỏ → xanh).
- **Bỏ `MapStats` (thanh "N điểm hiển thị · 124 xã…") và `MapLegend` (bảng chú thích)** khỏi `/map` ở mọi màn hình,
  xoá luôn 2 file + CSS. Nút zoom/"Vị trí của tôi" kéo lên ngay dưới thanh trên (margin 70px). Hệ quả: 2 tab
  "Điểm cứu trợ"/"Báo cáo sự cố" của `/map` giờ rỗng với khách/victim (chỉ rescuer/commander thấy đội).
- **Điện thoại (≤720px), khối cuối `style.css`**: thanh trên các trang làm việc = dòng tiêu đề + 1 hàng nút vuốt
  ngang (trước xuống 3–4 dòng, tên người dùng gãy mỗi chữ một dòng); bảng người dùng cuộn ngang trong khung;
  ô số liệu SOS 3 cột; dòng ghi công Leaflet 1 dòng chữ 10px. `MapTopBar`: tab không còn bị đẩy ra ngoài màn hình.
  `QuickCallBar`: chỉ còn nút tròn 📞 trên điện thoại. Máy tính (≥721px) không đổi.
- **"Vị trí của tôi" bị bảng thông tin che (điện thoại)**: trước đây căn chấm xanh vào giữa khung, mà bảng
  (~240px, góc trên trái) phủ đúng giữa khung. Giờ `useViTriCuaToi.canGiua` đo bảng sau `nextTick` và đặt chấm vào
  giữa phần trống bên dưới/bên phải (`utils/diemTranhVungChe.ts`, có test); máy tính bảng không chạm giữa → như cũ.
- Kiểm chứng: 397 test, eslint, vue-tsc sạch; ảnh chụp Chrome headless 390×844 (8 trang) và 1366×768 (/map,
  /dashboard, /users) với API giả. Chưa thử điện thoại thật.

### 15.39 3 tab trên /map làm lại: Địa điểm, Cảnh báo đường, Đội cứu hộ (2026-12-16)

Nhánh `feature/ban-do-tim-dia-diem`. Trước đây 3 tab "Ranh giới / Điểm cứu trợ / Báo cáo sự cố" chỉ bật/tắt lớp
marker minh hoạ — sau Mục 15.38 (bỏ dữ liệu giả) gần như không làm gì. TDD: test viết trước, chạy đỏ rồi mới viết
code (trừ `TimDiaDiem.spec.ts` — viết trước nhưng chưa chạy đỏ trước khi có component).
- **Tab "Địa điểm"** (`components/map/TimDiaDiem.vue`, thay `ChonXaPhuong` trên `/map`; Dashboard vẫn dùng `ChonXaPhuong`):
  gợi ý theo TỪNG CHỮ gõ, tìm không dấu, chạy cả khi mất mạng, từ file đóng gói `public/data/lamdong-places.json`
  (10.209 địa điểm OSM: đường/hẻm, thôn, y tế, trường, chợ, cơ quan, du lịch, thờ tự; 0,5 MB, gzip ~155 KB; tải khi mở
  ô tìm; service worker cache `place-data`). Sinh bằng `npm run build:places` (Overpass → lọc trong 124 xã → gộp đoạn
  đường cùng tên trong xã). Chọn → bay tới (z17) + 1 chấm marker có tên; chọn xã → bay tới khung xã. **Không có số nhà**
  (OSM Việt Nam gần như không có) — ghi rõ cuối ô tìm. Không ra kết quả → "Tìm rộng hơn" (cần đăng nhập) gọi
  `GET /api/geocode/search` (`geocode/tim-dia-diem.service.ts`): ORS **Pelias** (`api.heigit.org/pelias/v1/search`, cùng
  `ORS_API_KEY`, 3000 lượt/ngày), khoanh khung tỉnh, rồi `GisService.findWardCodes()` (1 câu SQL `unnest`) **lọc bỏ** kết
  quả ngoài tỉnh — Pelias trả cả nơi trùng tên ở tỉnh khác. Cache 24 giờ, 20 lượt/phút/người. ⛔ KHÔNG dùng Nominatim
  cho gợi ý theo chữ gõ: chính sách Nominatim cấm autocomplete, và DNS Viettel chặn `openstreetmap.org` (Mục 15.12).
- **Tab "Cảnh báo đường"** (`components/map/CanhBaoDuongPanel.vue`): danh sách cảnh báo đã duyệt (cùng dữ liệu đang vẽ)
  xếp gần tâm bản đồ nhất trước, bấm → bay tới; "Báo cáo của tôi" (trạng thái + ghi chú người duyệt); nút báo cáo mới.
  Khách: mời đăng nhập. Nút nổi "Báo cáo sạt lở" ẩn ở tab này (bảng đã có nút). Điện thoại: bảng nằm ngay trên cụm SOS.
  Khoảng cách đo từ **vị trí người dùng** (nút "Vị trí của tôi" phát `vi-tri`) → ghi "Cách bạn …". Chưa có vị trí thì đo
  từ tâm bản đồ ("Cách tâm bản đồ …"), và tâm chỉ đổi khi kéo đi > 500 m (`capNhatDiemThamChieu`, `utils/geo.ts`) —
  bản đầu cập nhật mỗi lần `moveend` nên zoom bằng con lăn (phóng quanh con trỏ, tâm dịch) làm nhảy số (người dùng báo).
- **Tab "Đội cứu hộ"** (đổi tên "Điểm cứu trợ"): chỉ rescuer/commander thấy (`utils/lopBanDo.ts`); vai trò khác mở
  `?layer=diem-cuutro` thì về tab Địa điểm.
- 2 bảng mới luôn nền trắng → thêm `.cbd`, `.tim-dd` vào 3 danh sách "vùng luôn nền sáng" ở `style.css` (lộ ra khi chụp
  ở chế độ tối: tiêu đề chữ kem trên nền trắng); `vungNenSang.spec.ts` khoá. Thẻ trang chủ (`FeatureCards.vue`) viết lại.

**Kiểm chứng:** BE 379 unit + e2e `geocode` 8/8, lint/build sạch (`app.e2e-spec.ts` đỏ sẵn — cần DB). FE 495 test, lint
+ `vue-tsc` + build sạch. Thật: `findWardCodes` trên Supabase (chỉ SELECT); `GET /api/geocode/search?q=Thác Datanla` qua
backend chạy máy với ORS thật → 4 kết quả trong tỉnh. Chrome headless (backend máy + DB thật, JWT ký tạm cho victim demo,
đã xoá): 390×844 và 1366×768 — gợi ý "cho da lat" → Chợ Đà Lạt + chấm; danh sách cảnh báo xếp đúng, bấm bay tới;
"nha tho con ga" không có trong file → "Tìm rộng hơn" trả kết quả máy chủ; nạn nhân không thấy tab Đội cứu hộ; 0 lỗi JS.

**Còn nợ / giới hạn:**
- [ ] Chưa thử trên điện thoại thật; file địa điểm chưa cập nhật định kỳ (chạy lại `build:places` khi cần).
- [ ] Pelias đôi khi trả kết quả kém liên quan (VD "nha tho con ga" → "Nhà Thờ" ở xã khác) — chỉ là dự phòng.
- [x] Tab "Đội cứu hộ" vẫn chỉ là lớp marker đội, chưa có bảng danh sách. — **Đã làm (2026-12-16, Mục 15.41).**

### 15.40 Commander đổi đội cho SOS đã giao + dọn dữ liệu thử trên DB thật (2026-12-16)

Nhánh `feature/doi-doi-cuu-ho`. TDD: test viết trước, chạy đỏ rồi mới viết code.
- **`PATCH /api/sos/:id/reassign`** (commander, body `{ teamId, reason? }`, lý do ≤ 300 ký tự): trước đây `assign()` chỉ
  nhận SOS `pending` nên SOS đã tự phân công (kể cả qua tuyến xuyên vùng cảnh báo — Mục 15.35) thì không giao lại được.
  Chỉ đổi khi SOS `assigned`/`in_progress` (đội cũ chưa tới hiện trường); đội mới phải `available`; chọn lại đội cũ → 400.
  SOS về `assigned` cho đội mới (đội mới bắt đầu từ đầu), đội mới `busy`, đội cũ về `available` NẾU không còn SOS nào
  khác đang giao cho nó. UPDATE SOS có điều kiện `assigned_team_id = đội cũ AND status IN (assigned, in_progress)` —
  hai người đổi cùng lúc hoặc đội cũ vừa báo "đã tới" → 409, không ghi đè. Timeline `reassigned`: "Đổi đội: A → B.
  Lý do: …". Socket `sos:updated` có thêm `previousTeamId` (sửa đủ 3 bản `socket-events.types.ts`), gateway bắn thêm
  phòng `team:{đội cũ}` → RescuerView đội cũ bỏ thẻ + toast "đã chuyển cho đội khác". Đội mới nhận Web Push. Xoá cache
  tuyến đội của nạn nhân (Mục 15.35) để nạn nhân không thấy đường đội cũ thêm 25 giây.
- FE: modal Dashboard có nút "Đổi đội…" cho SOS `assigned`/`in_progress` → ô lý do + danh sách đội rảnh gần nhất.
- **Dọn DB thật (người dùng duyệt từng việc, 1 transaction):** gỡ 2 cảnh báo đỏ thử của "Test Commander" (`is_active=false`,
  vẫn còn lịch sử); đặt lại mật khẩu 3 tài khoản demo (Mục 12) về `demo1234` (bcrypt cost 12, đã kiểm `compare`). Giữ báo
  cáo chờ duyệt của người dùng. `gis/16` đã chạy từ trước (đọc lại `pg_get_constraintdef`: đúng) — không chạy lại.
- Phần frontend do một fork chạy song song làm; lúc đó `sos.controller.ts` bị ghi route 2 lần — đã khôi phục và ghi lại 1 lần.

**Kiểm chứng:** BE 391 unit + `test/sos-reassign.e2e-spec.ts` 5/5 (RolesGuard thật, UUID, ValidationPipe), lint/build sạch
(`app.e2e-spec.ts` đỏ sẵn — cần DB). FE 500 test, eslint + build sạch. **Chưa thử trên trình duyệt / DB thật** (cần SOS thật
đang giao — làm được với `SMS_DRY_RUN=true`).

**Còn nợ:**
- [ ] Thử thật: tạo SOS → tự giao đội A → đổi sang đội B; kiểm máy đội A mất thẻ, đội B nhận, nạn nhân thấy đường đội B.
- [ ] Không có bước xác nhận trước khi đổi (bấm "Giao cho đội này" là đổi ngay).

### 15.41 Nạn nhân nhận cập nhật qua socket + cấp 4 ưu tiên đội đúng chuyên môn + bảng Đội cứu hộ (2026-12-16)

Nhánh `feature/dieu-phoi-muc-do-realtime` (cắt từ `feature/doi-doi-cuu-ho`). TDD: test viết trước, chạy đỏ rồi mới
viết code. Không có migration.
- **Nạn nhân nhận tức thì qua socket.** Trước đây phòng `sos:{id}` có trong mọi lần emit nhưng KHÔNG AI join (Mục 8,
  15.27) — nạn nhân chỉ biết qua poll 20 giây. `SosGateway.handleConnection`: victim join `user:{id}` + `sos:{id}` cho
  mọi SOS chưa kết thúc của mình (1 câu SELECT; tra DB lỗi → vẫn giữ kết nối, còn poll dự phòng). SOS vừa tạo:
  `SosService.create()` gọi `gateway.vaoPhongSos(victimId, sosId)` (`server.in('user:{id}').socketsJoin`) — mọi máy
  đang mở của nạn nhân vào phòng. FE `useSos.capNhatTuSocket`: đổi trạng thái hoặc ĐỔI ĐỘI (Mục 15.40) → tải lại
  chi tiết + tuyến đội NGAY; đổi đội thì xoá tuyến/cờ "đang di chuyển" của đội cũ trước. Poll 20 giây giữ nguyên.
- **Cấp 4 ưu tiên đội đúng chuyên môn** (`sos/chuyen-mon.ts`: lũ/đuối nước → `flood`, y tế → `medical`, tai nạn →
  `accident`, cháy → `fire`, sạt lở → `landslide`). Lúc tự phân công, ca cấp 4: trong CÙNG bán kính xét trước các đội
  có chuyên môn đó; đi được (đường sạch/chưa có cảnh báo) thì giao, timeline ghi "ưu tiên đội đúng chuyên môn". Không
  có / bị chặn / chỉ có đường xuyên cảnh báo → chọn như cũ trên mọi đội của bán kính đó. **Không** vượt sang bán kính
  xa hơn chỉ để tìm đội chuyên. ⚠️ Chỉ áp lúc TẠO SOS với cấp mặc định theo loại (đuối nước, cháy, sạt lở = 4);
  nạn nhân trả lời câu hỏi nâng lên 4 SAU khi đã giao đội thì không đổi đội. DB demo: 3 đội đều `flood/medical/
  accident`, chưa đội nào `fire`/`landslide` → 2 loại này luôn lùi về chọn như cũ.
- **Push riêng cho chỉ huy khi ca cấp 4 chưa có đội**: `PushService.baoSosMoiChuaCoDoi(sosId, type, severity?)` —
  cấp 4 tiêu đề "SOS NGUY KỊCH (cấp 4) chưa có đội nhận". Gửi khi tạo SOS cấp 4 không có đội, VÀ khi nạn nhân trả lời
  (`/triage`) hoặc điều phối chỉnh (`/severity`) làm SOS `pending` chưa có đội lên cấp 4 từ cấp thấp hơn (vốn đã 4 →
  không gửi lại). Cùng tag `sos-{id}` nên thay chỗ thông báo thường, không chồng 2 cái.
- **Bảng "Đội cứu hộ"** (`components/map/DoiCuuHoPanel.vue`, tab Đội cứu hộ trên `/map`, chỉ rescuer/commander):
  đếm sẵn sàng/đang bận, mỗi đội: trạng thái, cách bạn/tâm bản đồ (gần trước, chưa có GPS xuống cuối), nhiệm vụ đang
  làm (loại + tiến độ), lần cập nhật cuối, trưởng đội + nút gọi; bấm → bay tới. `GET /api/rescue-teams` trả thêm
  `updated_at`, `active_sos_id/type/status` (LEFT JOIN LATERAL SOS chưa kết thúc mới nhất; đã chạy thử chỉ đọc trên
  Supabase). Store `mapData`: `doiCuuHo` (dữ liệu gốc), `diemCuuTro` thành computed, `capNhatViTriDoi` từ socket
  `team:location-updated`; bảng đang mở thì tải lại mỗi 30 giây (socket không báo đổi trạng thái đội). `.dch` thêm vào 3
  danh sách "vùng luôn nền sáng".

**Kiểm chứng:** BE 405 unit + e2e 86 qua (`app.e2e-spec.ts` đỏ sẵn — cần DB; `sos-socket.e2e-spec.ts` thêm test Socket.IO
THẬT: `vaoPhongSos` → máy nạn nhân nhận `sos:updated`), lint/build sạch. FE 510 test, eslint + build sạch. **Chưa thử trên
trình duyệt** (bảng đội, nạn nhân nhận socket thật) và chưa thử push trên điện thoại.

**Còn nợ:**
- [ ] Ca lên cấp 4 sau khi đã giao đội: chưa gợi ý commander đổi sang đội đúng chuyên môn.
- [ ] Gợi ý đội trong modal phân công tay (`GET /api/gis/nearest-teams`) chưa xếp theo chuyên môn.
- [ ] `updated_at` của đội đổi cả khi đổi trạng thái, không riêng GPS — "cập nhật X phút trước" không hẳn là tuổi vị trí.

---

### 15.42 Báo cáo cộng đồng: chỉ chụp trên điện thoại, ≥ 4 ảnh nhiều góc, đối chiếu xác minh + cảnh báo ảnh do AI tạo (2026-12-13)

Yêu cầu của người dùng: ảnh báo cáo chặn đường do 1 tấm chụp thì quá chủ quan → chỉ cho chụp trên điện thoại, **≥ 4
ảnh ở 4 góc khác nhau** (hoặc quay 360°) để commander xác minh nhanh hơn; thêm bộ kiểm tra "ảnh có do AI tạo không" để
**cảnh báo** commander. Nhánh `claude/festive-keller-m66jv4`.

**Đã làm**
- **Migration `gis/17-hazard-report-photos.sql` — ⚠️ cần tự chạy trên Supabase, SAU `11`** (agent không chạy migration):
  bảng `hazard_report_images` (1 hàng/ảnh: `position` 1..8, `data` BYTEA ≤ 2MB, `sha256`, giờ chụp, hướng la bàn,
  toạ độ + sai số, `ai_signals`, `ai_score`, `ai_provider`; xoá theo báo cáo — `ON DELETE CASCADE`; RLS bật không
  policy) + 2 cột `hazard_reports.verification_level` (`ok|warn|risk`, `NULL` = báo cáo cũ) và `verification_flags`.
  Báo cáo mới KHÔNG còn ghi `hazard_reports.image_data`; báo cáo cũ vẫn xem được (`photos/1` lùi về cột cũ).
  **Chưa chạy migration thì `POST /api/hazard-reports` lỗi 500** (bảng chưa có) — chạy trước khi triển khai bản này.
- **Backend** (`backend/src/hazard-reports/`): `POST` nhận `images` (4–8 file) + `photosMeta` (JSON); không nhận `image` cũ.
  `verification/capture-set.ts` — hàm thuần `evaluateCaptureSet` ra cờ + mức (`ok|warn|risk`): cần ≥ 4 góc khác nhau
  (hướng lệch ≥ 30° **hoặc** di chuyển ≥ 10 m), ảnh cách điểm báo > 300 m, giờ chụp lệch giờ server > 30 phút / các ảnh
  cách nhau > 10 phút, ảnh trùng byte trong báo cáo (`duplicate_photo`), ảnh từng gửi ở báo cáo khác (`reused_photo`,
  so `sha256`), User-Agent không phải di động (`desktop_device`). `verification/ai-detection.ts` — lớp 1 quét metadata
  (IPTC `trainedAlgorithmicMedia`, tên công cụ AI, tham số Stable Diffusion/ComfyUI trong JPEG/PNG/WebP); lớp 2 cổng
  `AiImageDetector` (`NullAiImageDetector` khi chưa cấu hình, `HttpAiImageDetector` gọi dịch vụ ngoài), chấm **nền**
  sau khi đã trả 201 (lỗi/chậm không làm mất báo cáo; điểm ≥ ngưỡng thì thêm cờ `ai_suspected` + nâng mức lên `risk`).
  Biến môi trường tuỳ chọn: `AI_IMAGE_DETECTOR_URL`, `AI_IMAGE_DETECTOR_KEY` (bí mật — chỉ đặt trên Render, KHÔNG
  commit), `AI_IMAGE_DETECTOR_THRESHOLD` (0..1, mặc định 0.7). Route mới `GET /api/hazard-reports/:id/photos/:position`.
  Chi tiết API: `docs/api-contract.md` Mục 3.
- **Frontend**: `components/report/ChupNhieuGoc.vue` (thay `CameraCapture.vue`) — camera mở liên tục, HUD hướng la bàn +
  `N/4`, gợi ý "xoay sang hướng Đông", **khoá nút chụp khi trùng góc và trùng chỗ với một ảnh đã chụp**, tối đa 8 ảnh,
  xoá/chụp lại từng ảnh; `useLaBan` (`DeviceOrientation`, xin quyền iOS trong cử chỉ bấm), `useGpsLienTuc`, `utils/huongLaBan.ts`,
  `utils/thietBi.ts`. `/report` trên máy tính chỉ hiện thẻ "hãy dùng điện thoại tại hiện trường". `ReportModerationPanel.vue`:
  mỗi người báo có huy hiệu xác minh + danh sách cờ + lưới ảnh kèm hướng/giờ; **ảnh nghi AI viền đỏ + cảnh báo đỏ**, ảnh
  chưa chấm ghi rõ "chưa kiểm tra AI — KHÔNG có nghĩa là ảnh thật". `SO_ANH_TOI_THIEU/TOI_DA` (frontend) có test khoá trùng
  `MIN_PHOTOS/MAX_PHOTOS` của backend.

**Giới hạn — nói thẳng, đừng để hội đồng/người dùng hiểu sai**
- **"Chỉ trên điện thoại" KHÔNG ép được ở server** (User-Agent giả được). Chỉ là cổng giao diện + cờ tham khảo `desktop_device`.
  Máy tính bảng iPad ở chế độ "xem như máy tính" khai UA máy tính nên bị gắn cờ `warn` ở backend (frontend cho qua nhờ
  kiểm cảm ứng).
- **Mọi siêu dữ liệu ảnh (hướng, giờ, GPS) do trình duyệt khai** → ai gọi thẳng API đều giả được. Kết quả xác minh chỉ là
  **cờ tham khảo cho commander**, KHÔNG BAO GIỜ tự duyệt hay tự từ chối. Chụp 4 góc giúp commander đối chiếu nhanh hơn chứ không
  chứng minh được cảnh có thật.
- **Chưa có mô hình học máy nào được huấn luyện hay đóng gói kèm.** Môi trường làm việc không có GPU/bộ dữ liệu ảnh thật–giả,
  và `huggingface.co` nằm ngoài danh sách host cho phép; tự nghĩ ra "mô hình" cho số liệu trông như thật còn tệ hơn không có. Cái
  có thật: quét metadata + cổng cắm dịch vụ chấm điểm ngoài. **Chưa cấu hình `AI_IMAGE_DETECTOR_URL` thì điểm AI luôn `null`
  ("chưa kiểm tra")**, ngoài lớp quét metadata.
- Ứng dụng nén lại ảnh qua canvas nên **EXIF/C2PA của ảnh gốc bị bỏ** — lớp quét metadata chủ yếu có tác dụng với file gửi thẳng vào API;
  ảnh AI đã được nén lại qua trình duyệt thì chỉ còn trông vào cổng chấm điểm ngoài. Các bộ phát hiện ảnh AI nói chung cũng có tỷ lệ
  nhầm cả hai chiều — vì vậy chỉ cảnh báo.
- **Camera 360° (tải file ảnh cầu từ thiết bị ngoài) không hỗ trợ** — mâu thuẫn quy tắc "chỉ chụp trực tiếp". Phương án thay: chụp có
  hướng dẫn quanh người bằng la bàn (≥ 4 hướng khác nhau).
- Nếu chọn dịch vụ bên thứ ba cho cổng chấm điểm, **ảnh hiện trường của người dân rời khỏi máy chủ của mình** và có thể tốn phí
  theo ảnh — cần quyết định riêng (hoặc tự dựng dịch vụ HTTP nội bộ nói `{ "ai_probability": 0..1 }`).

**Kiểm chứng (2026-12-13):** viết test trước, thấy đỏ rồi mới viết mã; thử đột biến (bỏ `plainToInstance`, đổi phép modulo
hướng, bỏ validator DTO, bỏ `|| trungGoc` ở nút chụp) → test đỏ đúng chỗ. Backend: eslint + `tsc --noEmit` + `nest build` sạch,
**413** unit (29 suite), **71** e2e HTTP thật qua supertest (15 suite; thêm 11 cho multi-file + `photosMeta` qua ValidationPipe thật).
Frontend: eslint + `vue-tsc`/build sạch, **500** test (76 file). Trình duyệt thật (Chromium qua Playwright, giả lập Pixel 7,
camera giả, backend giả `/api/**`): máy tính 1280×800 bị chặn bằng thẻ hướng dẫn; trên điện thoại nút chụp bị khoá khi trùng góc,
mở khoá sau khi xoay sang 90/180/270°, 4 ảnh → "Đã đủ 4 ảnh", POST multipart có đúng `images` ×4 + `photosMeta` (hướng `[0,90,180,270]`);
nút "Gọi khẩn cấp" nổi không che nút chụp ở khung 412×839. (Quyền cảm biến phải được cấp thì mới có hướng — bị từ chối thì ghi
`headingDeg: null` và hiện thông báo.)

**Còn nợ**
- [ ] **Chưa thử trên điện thoại thật** (iPhone Safari, Chrome Android qua HTTPS): la bàn từng máy lệch nhiều, iOS cần cử chỉ
  để xin quyền cảm biến, trình duyệt trong Zalo/Facebook hay chặn camera. Mới giả lập cảm biến bằng Playwright.
- [ ] **Chọn nhà cung cấp chấm điểm AI** (dịch vụ bên thứ ba hay tự dựng HTTP service) rồi điền `AI_IMAGE_DETECTOR_*` trên Render.
- [ ] Mở nhóm báo cáo gộp N người × tối đa 8 ảnh có thể kéo tới ~24 request ảnh cùng lúc (mỗi ảnh tải riêng bằng axios có JWT).
- [ ] Không giới hạn tổng dung lượng ảnh lưu trong DB (mỗi ảnh ≤ 2MB × 8 ảnh/báo cáo, tối đa 5 báo cáo chờ/người) — theo dõi dung lượng Supabase.
- [ ] Ngưỡng 30°/10 m/300 m/30 phút/10 phút là hằng số theo cảm tính hợp lý, chưa hiệu chỉnh bằng dữ liệu hiện trường.

### 15.43 Chọn phương tiện cho tuyến đường: ô tô, xe máy, đi bộ (2026-12-20)

Yêu cầu: "làm phần đường cho xe ô tô, xe máy và đi bộ". Trước đây `RoutingService` cố định `driving-car`. Nay rescuer chọn
phương tiện ở màn hình nhiệm vụ, tuyến + thời gian tính lại theo lựa chọn. Nhánh `claude/festive-keller-m66jv4`.

**Thiết kế**
- `backend/src/routing/route-profile.ts` — danh sách TRẮNG `ROUTE_PROFILES = car | motorcycle | foot` và bảng
  `ROUTE_PROFILE_SPECS` đổi tên phía app sang profile ORS: `car` → `driving-car`; `foot` → `foot-walking`;
  `motorcycle` → `driving-car` + `options.avoid_features: ['highways']` + `approximate: true`. Tên profile ORS đi vào
  **đường dẫn URL** gọi ORS nên KHÔNG BAO GIỜ lấy từ chuỗi client gửi: DTO `@IsIn(ROUTE_PROFILES)` (400 nếu lạ) và
  `findRoute` kiểm lại bằng `isRouteProfile` (lớp thứ hai cho nơi gọi nội bộ). Đi bộ KHÔNG gửi `avoid_features` vì ORS từ
  chối `highways` cho profile đi bộ.
- `GET /api/routing/route?...&profile=car|motorcycle|foot` (tuỳ chọn, bỏ trống = `car` nên client cũ không đổi hành vi).
  Response thêm `profile` và (chỉ xe máy) `profile_approximate: true`. Vùng cảnh báo đỏ (`avoid_polygons`) áp dụng cho CẢ 3
  phương tiện; nhánh "không có đường tránh → thử lại không né, cờ `crosses_hazard`" (Mục 15.35) giữ nguyên `avoid_features`
  của xe máy khi thử lại (chỉ bỏ `avoid_polygons`).
- **Chọn đội tự động** (`estimateTravel`, `pickBestTeamByRoad`) và **đường nạn nhân xem đội tới** (`/api/sos/:id/team-route`)
  ban đầu tính theo Ô TÔ vì chưa lưu phương tiện của đội lên server. ⚠️ **Đã sửa cùng ngày — xem Mục 15.44** (cột
  `rescue_teams.vehicle`); dòng này giữ làm lịch sử.
- Frontend: `RescuerView.vue` có thanh radio "Ô tô | Xe máy | Đi bộ" (`role="radiogroup"`, nút cao 44px, chữ 14px), đổi
  phương tiện → xoá tuyến cũ ngay + tải lại; lựa chọn nhớ ở localStorage `rescue.phuongTien` qua `utils/khoLuuTru.ts` (tuỳ
  chọn giao diện — được phép theo Mục 4; giá trị lạ → ô tô). `constants/phuongTien.ts` giữ nhãn, tốc độ ước tính dự phòng
  (ô tô 40 — khớp backend, xe máy 35, đi bộ 5 km/h; đường chim bay ghi rõ "ước tính N km/h") và chế độ link Google Maps dự
  phòng (`travelmode=two-wheeler` / `walking`; ô tô giữ nguyên link cũ).
- **Sửa kèm (lỗi tiềm ẩn lộ ra khi đổi nhanh):** `taiTuyenDuongThat` có số thứ tự lần tải — phản hồi MUỘN của lần tải cũ
  (đổi ô tô → đi bộ, đổi nhiệm vụ, hoặc đã dừng theo dõi GPS) không còn đè lên tuyến hiện tại.
- Thẻ nhiệm vụ đổi "theo đường bộ" → "theo đường ô tô" (tránh lẫn "đường bộ" với "đi bộ"); nhãn lấy theo phương tiện CỦA TUYẾN
  (`route.profile`), không theo lựa chọn hiện tại.

**Giới hạn — nói thẳng, đừng để hội đồng/người dùng hiểu sai**
- ⚠️ **Đã giải quyết một phần ở Mục 15.44 (Valhalla): đoạn này mô tả trạng thái KHI CHƯA cấu hình Valhalla — đó vẫn là
  hành vi dự phòng.** **Xe máy KHÔNG phải tuyến xe máy thật.** Không tìm thấy profile xe máy trong ORS (các profile: `driving-car`,
  `driving-hgv`, `cycling-*`, `foot-*`, `wheelchair`). Xấp xỉ = đường ô tô tránh cao tốc. Hệ quả: (1) bỏ sót lối nhỏ/hẻm mà
  xe máy đi được còn ô tô thì không → tuyến có thể dài hơn thực tế; (2) thời gian theo tốc độ ô tô → chỉ để tham khảo.
  Giao diện luôn ghi "xe máy (ước tính)" + giải thích dưới bản đồ. Muốn đúng phải đổi nhà cung cấp (Valhalla có
  `motorcycle`/`motor_scooter`; Stadia Maps có API Valhalla nhưng chưa kiểm hạn mức gói miễn phí của key hiện có) — cần lớp
  trừu tượng nhà cung cấp + làm lại phần né vùng cảnh báo; chưa làm.
- **`options.avoid_features: ["highways"]` + `foot-walking` — ĐÃ xác nhận với ORS THẬT (2026-12-20, `api.heigit.org`, ORS 10.2.0):**
  header `Authorization` nhận KEY TRẦN (không `Bearer`), đúng như `RoutingService` đang gửi. Gọi thẳng bằng curl **và** qua
  `RoutingService` thật (không mock), tuyến Đà Lạt (Xuân Hương → Lâm Viên): ô tô 18,2 km / 32 phút; xe máy xấp xỉ
  (`driving-car` + `avoid_features:["highways"]`) HTTP 200 và ra y hệt ô tô (khu này không có cao tốc nên đúng kỳ vọng);
  đi bộ 20,5 km / 246 phút, 74 bước rẽ; chỉ dẫn tiếng Việt (`language:"vi"`) hoạt động ("Đi về hướng Hướng tây nam" — câu
  "hướng Hướng" lặp là chữ của chính ORS, không phải lỗi của app). Tham số tránh cao tốc **có tác dụng thật** ở tuyến có cao
  tốc: Phan Thiết → La Gi 71,7 km → 68,1 km (cùng ~54 phút); Bảo Lộc → Tân Phú và Phan Thiết → Long Thành không đổi (tuyến
  vốn không đi cao tốc). ORS **từ chối** `avoid_features:["highways"]` với `foot-walking` (HTTP 400, mã 2003) — xác nhận lý do
  `ROUTE_PROFILE_SPECS` không gửi tham số này cho đi bộ. Né vùng cảnh báo qua `RoutingService` với cả 3 phương tiện:
  vùng 150 m và 600 m đặt giữa tuyến → ô tô/xe máy đi vòng 18,2 → 20,4 km, đi bộ 20,5 → 18,7 km (đi bộ có đường tắt
  không đi qua vùng đó); `estimateTravel` xe máy 18.155 m / 1.911 s. **Giới hạn của phép thử:** xe máy qua ORS vẫn chỉ là
  xấp xỉ (đường ô tô tránh cao tốc, thời gian theo tốc độ ô tô) — muốn đúng nghĩa dùng Valhalla (Mục 15.44).
  ⚠️ Key đã được dán vào khung chat nên coi như đã lộ ra ngoài repo: **nên tạo key mới trên openrouteservice.org rồi huỷ
  key cũ** trước khi demo. Key không được ghi vào file nào và không commit (đã `grep` toàn repo).
- Đi bộ trên ORS miễn phí có giới hạn khoảng cách mỗi lượt (mặc định ~100 km); tuyến dài hơn sẽ báo lỗi và rơi vào `503`.
- Tuyến đi bộ vẫn đọc to hướng dẫn rẽ khi cách điểm rẽ ≤ 60 m (ngưỡng chung cho mọi phương tiện, chưa tinh chỉnh cho đi bộ).

**Kiểm chứng (2026-12-20):** test viết trước, thấy đỏ rồi mới viết mã; đột biến (bỏ `@IsIn`) → 4 test e2e đỏ, khôi phục → xanh.
Backend: eslint + `tsc --noEmit` sạch, **437** unit (30 suite) + **80** e2e (16 suite; thêm `route-profile.spec.ts`, 8 test
`RoutingService — phương tiện`, `test/routing-profile.e2e-spec.ts` 9 test qua ValidationPipe + RolesGuard thật). Frontend: eslint +
`vue-tsc`/build sạch, **520** test (79 file; thêm `phuongTien.spec.ts`, `routingService.spec.ts`, `RescuerViewPhuongTien.spec.ts`).
Chromium thật (Playwright, khung 412×900, API giả theo `profile`): chọn Ô tô → Xe máy → Đi bộ gửi đúng `car → motorcycle → foot`, thẻ
ghi "theo đường ô tô / đi xe máy (ước tính) / đi bộ", ghi chú xe máy hiện đúng, F5 vẫn giữ lựa chọn "Đi bộ".

**Còn nợ**
- [x] Thử `avoid_features: ["highways"]` và `foot-walking` với `ORS_API_KEY` thật — **xong 2026-12-20, xem bullet trên.** Chưa thử trên điện thoại thật.
- [x] Lưu phương tiện của đội lên server — **xong, Mục 15.44.**
- [x] Xe máy đúng nghĩa (Valhalla `motorcycle`) — **xong phần mã, Mục 15.44** (cần chọn nhà cung cấp + cấu hình thì mới có hiệu lực).
- [ ] Ngưỡng đọc hướng dẫn rẽ cho đi bộ.

### 15.44 Phương tiện của đội lưu trên server + xe máy đúng nghĩa qua Valhalla (2026-12-20)

Hoàn thành 3 việc còn nợ của Mục 15.43: (1) chọn đội tự động và đường nạn nhân xem đội tới phải tính theo phương tiện đội đi,
không mặc định ô tô; (2) xe máy đúng nghĩa; (3) thử với key thật. Nhánh `claude/festive-keller-m66jv4`.

**1. Phương tiện của đội — cột `rescue_teams.vehicle` (`gis/18-add-team-vehicle.sql`)**
- ⚠️ **Migration cần tự chạy trên Supabase, SAU `14`, và PHẢI chạy TRƯỚC khi triển khai backend mới**: `GisService.findNearestTeams`
  và `GET /api/rescue-teams` đọc `rt.vehicle`, thiếu cột thì lỗi 500. Phần tạo SOS được bọc để lỗi chọn đội không làm mất SOS
  (SOS giữ `pending` + ghi log) và `findTeamRoute` tự lùi về ô tô nếu không đọc được phương tiện — nhưng đừng dựa vào đó.
- `PATCH /api/rescue-teams/:id/vehicle` (rescuer, đúng leader của đội; DTO `@IsIn(ROUTE_PROFILES)`). `RescuerView` lưu lên server khi
  đổi bộ chọn; **giá trị trên server thắng** khi tải lại (localStorage chỉ còn là giá trị tạm). Backend cũ chưa có cột → FE không gửi PATCH.
- `pickBestTeamByRoad` tính thời gian đi thật theo phương tiện TỪNG đội; khi không có cảnh báo và có ≥ 2 đội có xe khác ô tô cũng tính
  thật (trước đó bỏ qua để tiết kiệm lượt ORS). `GET /api/sos/:id/team-route` dùng phương tiện của đội được giao; thẻ theo dõi của
  nạn nhân ghi "Đội đi xe máy (ước tính)" / "Đội đi bộ".

**2. Xe máy đúng nghĩa — Valhalla (`backend/src/routing/valhalla/`)**
- ORS bản miễn phí không có profile xe máy; Valhalla có `costing: motorcycle` (BETA, theo thẻ truy cập OSM nên cao tốc gắn
  `motorcycle=no` — kiểu cao tốc Việt Nam — tự bị tránh, không cần danh sách tay).
- Bật bằng biến môi trường `VALHALLA_ROUTE_URL` (URL đầy đủ của action `route`, chỉ `https`) và `VALHALLA_API_KEY` (tuỳ chọn, gửi qua
  `api_key`). Chưa đặt URL → `profile=motorcycle` chạy như Mục 15.43 (ORS xấp xỉ, `profile_approximate: true`). Trang Hệ thống có dòng
  "Tuyến xe máy (Valhalla)".
- Chỉ xe máy dùng Valhalla; ô tô/đi bộ luôn ORS. `RoutingService` chuẩn hoá cả hai nhà cung cấp về `NormalizedRoute`
  (`route.types.ts`); logic chung "không có đường tránh cảnh báo → thử lại không né + `crosses_hazard`" dùng cho cả hai.
  Vùng cảnh báo đỏ truyền qua `exclude_polygons` (chỉ vành ngoài của từng polygon). Valhalla lỗi/hết hạn mức → lùi về ORS xấp xỉ trong
  cùng lượt (và không gọi lại Valhalla ở các lần thử sau của lượt đó để khỏi chờ timeout 2 lần). Thiếu `ORS_API_KEY` không còn là lỗi
  với xe máy khi Valhalla đã cấu hình.
- **Chỉ dẫn rẽ tiếng Việt do backend tự sinh** (`vietnamese-instructions.ts`) từ loại bước rẽ: Valhalla KHÔNG hỗ trợ `vi-VN` (thẻ lạ
  → tiếng Anh). Đã tra bảng loại bước rẽ 1–38 theo tài liệu API; loại lạ → "Tiếp tục đi". Không gửi `language`.
- Hình học Valhalla là polyline độ chính xác 6 (không phải 5) — `valhalla/polyline.ts` giải mã, chịu được chuỗi bị cắt cụt.

**Hạn mức / điều khoản — chỉ là thông tin tham khảo, CHƯA xác nhận trên trang chính thức** (máy làm việc không vào được
`stadiamaps.com`/`docs.stadiamaps.com`; số liệu lấy từ kết quả tìm kiếm): Stadia Maps gói Free có 200.000 credit/tháng, **chỉ phi thương mại**;
một lượt định tuyến thường tính 20 credit (≈ 10.000 lượt/tháng) — nhiều lượt hơn tuyến ORS vì mỗi SOS có thể gọi nhiều lần (chọn đội
+ rescuer làm mới 30 giây + nạn nhân 25 giây). Giới hạn số điểm/vùng `exclude_polygons` KHÔNG nằm trong tài liệu API reference.
Máy chủ Valhalla công cộng (nếu dùng) không có SLA, điều khoản chưa đọc. **Đừng nói với hội đồng rằng đã "có hạn mức đủ dùng" khi chưa
đo trên máy chủ thật.**

**Kiểm chứng**
- Test viết trước, thấy đỏ rồi mới viết mã. Backend: eslint (không `--fix`) + `tsc --noEmit` sạch, jest toàn bộ + e2e xanh (thêm: `valhalla/*.spec.ts`,
  `RoutingService — xe máy qua Valhalla`, `estimateTravel — phương tiện`, `rescue-teams` vehicle, `test/rescue-team-vehicle.e2e-spec.ts` (14 test: ValidationPipe,
  ParseUUIDPipe, RolesGuard, 403 từ service), `env.validation` + `system.service` cho biến Valhalla). Đột biến: bỏ `@IsIn(ROUTE_PROFILES)` → 4 test e2e đỏ.
- **Chạy với ĐỘNG CƠ VALHALLA THẬT** (PyPI `pyvalhalla` 3.9.3, dựng tile từ một mạng đường GIẢ quanh Đà Lạt: A→B qua cao tốc `maxspeed=80,
  motorcycle=no` hoặc qua đường vòng `residential 30 km/h`; vỏ HTTP mỏng bọc `valhalla.Actor`, chỉ phần phong bì lỗi do vỏ dựng lại). Kết quả: ô tô đi cao
  tốc (2,18 km / 98 s), **xe máy bị buộc đi đường vòng (4,04 km / 484 s)**; `ValhallaClient` giải mã polyline6 đúng toạ độ đầu/cuối, `distance_meters`/`duration_seconds`
  khớp động cơ, chỉ dẫn "Bắt đầu đi trên Đường Vòng" / "Đã đến nơi"; `exclude_polygons` chặn đường vòng duy nhất → động cơ trả `error_code 442`
  ("No path could be found for input", HTTP 400) → client trả `null`; `RoutingService.findRoute` thử lại không né và trả `crosses_hazard` + vùng bị cắt, không có
  `profile_approximate`; `estimateTravel` trả `null` khi bị chặn. **Bẫy phát hiện nhờ chạy thật:** tin vào test mô phỏng thì dễ nghĩ mã lỗi nằm trong chuỗi
  thông báo — thực tế `ValhallaError.code = 442`, `http_code = 400` là các thuộc tính riêng (máy chủ HTTP thật đưa chúng vào JSON `error_code`).
- **Đã kiểm chứng với Stadia Maps THẬT (2026-12-24)** — `https://api.stadiamaps.com/route/v1`, gọi qua chính `ValhallaClient` của backend (~70 lượt),
  trên mạng đường Lâm Đồng thật. Khoá do proxy của môi trường chèn vào header `Stadia-Auth` (agent không thấy giá trị khoá); đường `?api_key=` mà client dùng khi
  có `VALHALLA_API_KEY` **chưa tự thử** (cùng cơ chế key với tile ở Mục 15.31, và là cách Stadia ghi trong tài liệu).
  - **Xe máy thật khác ô tô ở đoạn cao tốc:** Đức Trọng → Đà Lạt, ô tô đi cao tốc Liên Khương–Prenn (17,5 km; tổng 30,7 km / 37 phút), xe máy bị buộc đi
    QL.20 (31,3 km / 49 phút). Phan Thiết → La Gi và nội thành Đà Lạt: xe máy = ô tô (66,2 km / 78 phút; 3,3 km / 6 phút). Bảo Lộc → Đà Lạt 112,4 km / 160 phút
    (ô tô 111,8 km / 148 phút).
  - **Độ trễ:** tuần tự p50 124 ms (lượt đầu ~470 ms), tuyến dài 110 km kèm chỉ dẫn ~147 ms; song song 6 lượt tối đa 640 ms, 12 lượt tối đa 891 ms, 0 lỗi.
  - **Chỉ dẫn tiếng Việt trên dữ liệu thật** (17 chỉ dẫn Bảo Lộc → Đà Lạt): 0 câu rơi vào mặc định "Tiếp tục đi", 0 chỉ dẫn thiếu toạ độ. Điểm giữa biển → `null`
    (không có đường) đúng thiết kế.
  - ⚠️ **Giới hạn `exclude_polygons`: tổng CHU VI các vùng ≤ 10.000 m** (`error_code 167`, HTTP 400, "Exceeded maximum circumference for exclude_polygons").
    Đo: 1 vùng r = 200 m / 1000 m ổn, r = 5000 m lỗi; 5 vùng r = 300 m ổn, 20 vùng r = 300 m lỗi. App cho bán kính cảnh báo tới 5000 m (chu vi ~31 km) và cộng dồn
    nhiều cảnh báo đỏ → khi tổng chu vi vượt 10 km, MỌI tuyến xe máy qua Valhalla bị từ chối. Client coi là lỗi dịch vụ (503) nên `RoutingService` lùi về ORS xấp xỉ
    (có `profile_approximate`) — không mất tuyến nhưng mất tính "đúng nghĩa". **Đã sửa (2026-12-24)** — xem "Sửa 2 vấn đề
    trên" ngay dưới.
  - ⚠️ **Phà được coi là đường:** Phú Quý → Phan Thiết trả 110,4 km / 229 phút, trong đó "Phan Thiết - Phú Quý" 105 km là phà (maneuver type 28). Với cứu hộ đường bộ thì
    thời gian này không đáng tin (phụ thuộc lịch phà). **Đã sửa (2026-12-24)**, xem dưới.
  - **Sửa 2 vấn đề trên (2026-12-24, TDD, đo lại bằng Stadia thật):**
    (1) `valhalla/exclude-polygons.ts` giữ tổng chu vi ≤ 9.500 m: gửi hết nếu đủ chỗ, không thì ưu tiên vùng gần đường thẳng đầu–cuối. **Vùng bị bỏ ra không được im
    lặng:** tuyến trả về bị kiểm có cắt vùng nào đã bỏ không; có → gọi lại một lần với các vùng đó ưu tiên trước; vẫn không gửi hết được → `ValhallaAvoidLimitError`, lượt đó
    dùng ORS (né được tất cả) mà KHÔNG coi Valhalla là hỏng. Đo thật: 50 vùng r = 300 m (trước đây lỗi 167) → 3,3 km / 6 phút, 5 vùng được gửi, tuyến cắt 0 vùng; 2 vùng ngay trên
    đường + 12 vùng xa → đi vòng 45,4 km, cắt 0/14.
    (2) Phà: Valhalla gửi `use_ferry: 0` và tuyến có `trip.summary.has_ferry` bị coi là "không có đường bộ" (Phú Quý → Phan Thiết giờ trả `null`); ORS nhận thêm
    `avoid_features: ["ferries"]` cho cả 3 phương tiện. ⚠️ Tham số ORS này **chưa thử với key ORS thật** (máy làm việc không có key) → có đường lùi: ORS từ chối (400 mã 2003) thì gọi
    lại không kèm và nhớ cho các lượt sau.
  - **Hạn mức:** phản hồi không có header hạn mức (chỉ `stadia-property`, `stadia-router`) → xem mục "Sử dụng tín dụng" ở trang property Stadia; chưa đọc số credit mỗi
    lượt tốn. Gói Free của Stadia chỉ cho dùng phi thương mại.
- ⚠️ **Chưa kiểm chứng:** (a) gọi từ máy chủ Render thật (độ trễ từ Render, IP bị chặn không); (b) phản hồi khi hết hạn mức; (c) điện thoại thật.

**Còn nợ**
- [ ] Đã chọn Stadia Maps và đo (xem trên). **Người dùng tự điền trên Render** (agent không có quyền vào Render): `VALHALLA_ROUTE_URL=https://api.stadiamaps.com/route/v1`
  và `VALHALLA_API_KEY=<khoá Stadia>`; sau đó thử xe máy trên bản deploy rồi ghi kết quả ở đây.
- [x] Giới hạn chu vi `exclude_polygons` 10 km và phà — **xong (2026-12-24)**, xem trên.
- [ ] Thử `avoid_features: ["ferries"]` với key ORS thật (log `ORS từ chối tham số tránh phà` là dấu hiệu bị từ chối).
- [x] ETA của commander theo phương tiện — **xong (2026-12-20)**: `estimateEtaMinutes` + `ROUTE_PROFILE_SPEED_KMH` (ô tô 40, xe máy 35, đi bộ 5 km/h) ở
  `route-profile.ts`; `GisService.findNearestTeams` không còn tự tính ETA trong SQL mà tính ở TypeScript theo `vehicle` từng đội, và **ép
  `distance_meters`/`eta_minutes` về số** (trước đó là chuỗi của driver pg — khớp đúng `docs/api-contract.md`); `RescueTeamsService.updateLocation`
  (`estimatedArrival` trong socket `team:location-updated`, cũng từng cố định 40 km/h) dùng cùng hàm, lấy `vehicle` qua JOIN. Modal phân công
  `DashboardView` ghi phương tiện từng đội ("Ô tô" / "Xe máy" / "Đi bộ"; backend cũ chưa có `vehicle` thì không ghi gì), `NearestTeam.vehicle?` có
  ở type frontend; `phuongTien.spec.ts` khoá tốc độ FE trùng backend. ⚠️ ETA vẫn là **đường chim bay** chia tốc độ, không phải tuyến thật — chỉ để
  chỉ huy so sánh nhanh; danh sách vẫn **xếp theo khoảng cách** (không xếp theo ETA), nên đội đi bộ ở gần có thể đứng trước đội ô tô ở xa hơn — chỉ huy
  nhìn ETA để chọn. Query `updateLocation` giờ đọc `rescue_teams.vehicle` nên **phụ thuộc migration `gis/18`** như `findNearestTeams` (chạy `gis/18` trước khi deploy).
- [x] Cache RAM 25 giây của `team-route` tách theo phương tiện — **xong (2026-12-20)**: `findTeamRoute` tra `vehicle` của đội TRƯỚC khi xét cache
  (1 truy vấn khoá chính, nhẹ), entry cache nhớ `profile`; đổi phương tiện trong 25 giây thì tính lại ngay, cùng phương tiện vẫn dùng cache (không tốn
  thêm lượt ORS).

### 15.45 Bộ phát hiện ảnh AI chạy cục bộ — `ml/ai-detector` (2026-12-20)

Yêu cầu: tự huấn luyện một mô hình local để cảnh báo ảnh báo cáo cộng đồng do AI tạo (Mục 15.42 chỉ có cổng cắm +
quét metadata). Nhánh `claude/festive-keller-m66jv4`. Toàn bộ nằm ở `ml/ai-detector/` (Python, **không** thuộc backend
NestJS, không nằm trong build/CI của dự án); chi tiết + số liệu đầy đủ: `ml/ai-detector/README.md`,
`ml/ai-detector/artifacts/model/report.json`. TDD: test viết trước, thấy đỏ rồi mới cài (78 test, ruff sạch).
- **Dây chuyền:** ảnh → chuẩn hoá giống app (`preprocess.py`: cạnh dài ≤ 1280, JPEG q75, bỏ EXIF — khớp
  `frontend/src/utils/image.ts`) → CLIP ViT-B/32 đóng băng → vector 512 chiều → hồi quy logistic → `ai_probability`.
  Đầu phân loại lưu `head.npz` + `head.json` (không pickle, nạp bằng `allow_pickle=False`). Dịch vụ `service/app.py`
  (FastAPI): `POST /detect` nhận byte ảnh thô + `Authorization: Bearer`, trả `{ "ai_probability": 0..1 }` — đúng hợp
  đồng của `HttpAiImageDetector`; `GET /health`. Mỗi lần suy luận xếp hàng 1 luồng, ảnh ≤ 5 MB.
- **Nối vào backend:** `AI_IMAGE_DETECTOR_URL=http://127.0.0.1:8088/detect`, `AI_IMAGE_DETECTOR_KEY` (cùng giá trị
  `DETECTOR_API_KEY` của dịch vụ), `AI_IMAGE_DETECTOR_THRESHOLD=0.626` (bản 2026-12-20 là 0.634). **Đã chạy thử đầu-cuối:** dịch vụ thật + mô hình
  thật + chính lớp `HttpAiImageDetector` của backend (ts-node) cho điểm đúng; khoá sai → `score: null` (không bao giờ
  thành "sạch"); 401/415/422/413 đúng như thiết kế. **Chưa** thử trên Render/Vercel và chưa thử với ảnh chụp bằng app.
- **Dữ liệu (tải qua Hugging Face, lưu NGOÀI repo; `data/`, `cache/` bị `.gitignore`):** thật = ImageNet 3500
  (Tiny-GenImage), Places365 2000, COCO 1500, FloodNet UAV 605; AI = 7 bộ GenImage 2022–23 × 500 + 7 bộ đời mới
  (SDXL-Turbo, SDXL, SD 1.5, FLUX.1/2/3, Z-Image-Turbo; 64–120 ảnh, 768 px, Apache-2.0). **Không cào mạng xã hội**
  (điều khoản, bản quyền, ảnh người thật). Đã loại UTSA-flood (ảnh vệ tinh), AI4G (SAR), kinit (LiDAR), Genova
  (khung hình YouTube, giấy phép "other"). Giấy phép phần lớn phi thương mại → mô hình chỉ dùng cho đồ án/nghiên cứu.
- **Mạng:** môi trường làm việc phải mở `huggingface.co`, `cdn-lfs.huggingface.co`, `cdn-lfs.hf.co`,
  `cas-bridge.xethub.hf.co`, `us.aws.cdn.hf.co` (đã duyệt cho môi trường cá nhân `CuuHoLD`) và đặt
  `HF_HUB_DISABLE_XET=1` (host `cas-server.xethub.hf.co` bị chặn; thiếu biến này tải treo ~7 phút rồi lỗi).
- **Kết quả trung thực (mô hình đóng gói: đặc trưng `final`, ngưỡng 0.634):**
  (A) bỏ từng bộ sinh ảnh: AUC 0.966, bắt 82% ở FPR 5% — **lạc quan giả** với bộ đời mới (bộ cùng họ còn trong huấn
  luyện); **(C) học từ bộ sinh cũ, thử trên bộ đời mới: AUC 0.81, chỉ bắt 19%** (FLUX/Z-Image 10–15%, SD/SDXL 27–33%);
  (B) báo động nhầm ở nguồn thật lạ: COCO 0.6%, FloodNet UAV 8.9%, Places365 28.9%, ImageNet 40.4% (ảnh nhỏ bị gắn cờ
  oan); lối tắt kích thước AUC 0.94. **Kết luận: bản nền để chứng minh dây chuyền chạy, CHƯA đủ tin cậy làm bộ lọc;**
  vì backend chỉ dùng điểm làm cờ cảnh báo cho commander (không tự duyệt/từ chối) nên dùng thử là an toàn, nhưng "không
  có cờ" ≠ "ảnh thật". Đã thử và không cứu được: đặc trưng nhiều tầng (A tốt hơn, B tệ hơn, C ngang), nén JPEG ngẫu nhiên
  ảnh AI, cắt gốc 224. Gốc rễ là dữ liệu (ảnh AI công khai ít cảnh, kích thước cố định), không phải thuật toán.
- **Bài học đánh giá:** gộp "bộ sinh ảnh lạ" với "nguồn ảnh thật lạ" vào cùng một phép đo từng làm SD 1.5 trông như
  không phát hiện được (AUC 0.476) chỉ vì nguồn thật đi kèm là ảnh UAV chưa từng thấy → tách thành (A)/(B)/(C), mỗi cái
  bỏ hẳn một nhóm khỏi huấn luyện. Muốn đo "công cụ mới ra" phải bỏ **cả họ** cùng lúc (phép C), không bỏ từng bộ.
- **Hạn chế quan trọng:** app chỉ nhận ảnh chụp trực tiếp bằng camera, nên cách vượt qua dễ nhất là *chụp lại ảnh AI
  đang hiện trên màn hình khác* — không có dữ liệu nào về trường hợp này, bộ phát hiện gần như vô hiệu; lớp đối chiếu
  nhiều góc/la bàn/GPS ở backend (Mục 15.42) mới là phòng tuyến chính. Máy chủ Render free 512 MB **không chạy nổi**
  PyTorch + CLIP (~1 GB RAM): chạy trên máy riêng của nhóm hoặc máy ≥ 2 GB; backend chịu được dịch vụ tắt (null).

**Bổ sung 2026-12-21 — gom ảnh thiên tai thật từ nguồn mở: kết quả NGƯỢC kỳ vọng, KHÔNG thay mô hình đóng gói.**
- **Không lấy ảnh từ bài báo/mạng xã hội** (bản quyền, ảnh người thật trong cảnh nạn, điều khoản cấm thu thập tự động;
  host báo chí cũng nằm ngoài danh sách cho phép). Dùng bộ ảnh công khai có giấy phép: QCRI/DisasterVQA (1.392 ảnh
  MEDIC/CrisisMMD/Incidents1M, CC BY-SA 4.0, thu thập 2017–2022), flood-depth-benchmark (300, 224 px), fire-smoke-seg
  (201, 256 px), Pyronear (300 ảnh camera rừng) và **300 ảnh cháy do FLUX.2 tạo** (athkot, nhãn GIẢ). Đã loại bộ có thể
  lẫn ảnh AI: Pyronear `synthetic_*`/`random_*`, `Vertex-Test/FireSmokeDataset` (tên tệp kiểu seed Stable Diffusion).
  Chi tiết nguồn/giấy phép ở đầu `ml/ai-detector/scripts/fetch_public_data.py`.
- **Ảnh thiên tai thật không phải điểm yếu:** mô hình cũ chưa từng thấy ảnh thiên tai vẫn chỉ gắn cờ nhầm 2–4% (ảnh
  256 px thì 79–94% — lối tắt kích thước, không phải nội dung).
- **Thêm ảnh thiên tai thật mà thiếu ảnh AI cùng chủ đề làm TỆ đi** (`scripts/ablate.py`, 6 seed, ngưỡng cố định ở FPR 5%):
  bắt ảnh cháy AI **53–61% → 13–16%**. Mô hình học lối tắt ngữ nghĩa "cảnh cháy/lũ ⇒ ảnh thật" — đúng loại ảnh kẻ gian
  sẽ tạo bằng AI. Một bộ sinh ảnh cùng chủ đề (FLUX) cũng chưa đủ: bỏ riêng nó thì chỉ bắt 23%.
- **Quyết định:** giữ `artifacts/model/` (bản 2026-12-20). Bản huấn luyện đủ dữ liệu mới lưu ở
  `ml/ai-detector/artifacts/experiments/v5_disaster/` chỉ để đối chiếu — **đừng triển khai**.
- Mã mới (test viết trước, đỏ → xanh, thử đột biến): `merge_features` (gộp tệp đặc trưng, từ chối khi lệch cấu hình),
  `real_group_ablation` + `scripts/ablate.py`, nguồn ảnh thiên tai ở `fetch_public_data.py --only-disaster`. 96 test, ruff sạch.

**Bổ sung 2026-12-24 — tự tạo ảnh AI "cùng nội dung" với ảnh thiên tai thật: giúp một phần, KHÔNG đủ, vẫn giữ mô hình đóng gói.**
- Yêu cầu: lấy ảnh từ trang báo rồi chỉnh để làm ảnh AI. **Không lấy ảnh báo** (như trên) và **không** chỉ chỉnh sáng/cắt/lọc
  rồi gắn nhãn AI (dạy mô hình "ảnh đã chỉnh ⇒ AI"). Thay vào đó `ml/ai-detector/scripts/make_aligned_fakes.py`
  (`ai_detector/aligned.py`, 27 test) cho 240 ảnh DisasterVQA đi qua mô hình sinh ảnh thật: VAE của SD-Turbo, VAE của
  SDXL, SD-Turbo img2img (strength 0,2/0,3/0,4, 10 bước — 0,5–0,75 xoá mất nội dung thiên tai, đã xem bằng mắt), kèm bản
  ảnh thật thu nhỏ cùng kích thước làm đối chứng → 963 ảnh, ~85 phút CPU. Dữ liệu để ở `data/` (không commit, CC BY-SA).
- **Kết quả** (bắt ảnh cháy FLUX.2 chưa vào huấn luyện, FPR 5%, 6 seed; không có ảnh thiên tai thật → có → có + cặp ảnh):
  resize đầy đủ 54,8% → 15,4% → 23,7%; resize 300 ảnh/nhóm 51,4% → 3,4% → 2,6%; cắt gốc 52,6% → 7,8% → 15,1%; đa tầng
  69,0% → 17,0% → 25,4%. Cặp ảnh chỉ kéo lại +7…8 điểm. Huấn luyện đầy đủ (`artifacts/experiments/v6_aligned/`, đừng
  triển khai): (A) AUC 0,911 (đóng gói 0,966), (C) AUC 0,686 bắt 11% (đóng gói 0,81 / 19%), cờ oan trên ảnh thiên tai thật
  11–14% (v5 ≤ 1,7%) vì tỉ lệ AI : thật trong miền này là 3 : 1. Bản AI do VAE tạo gần như không phát hiện được (AUC ~0,74)
  vì vector CLIP ở 224 px mất dấu vết bộ giải mã.
- **Quyết định:** giữ `artifacts/model/` (2026-12-20). Vẫn cần ảnh AI thiên tai từ nhiều công cụ thật sự được dùng.
  Mã mới: `group_ablation` (tổng quát hoá `real_group_ablation`, nhóm thêm có thể là ảnh AI), `ablate.py --config`.
  127 test, ruff sạch. `requirements.txt` thêm `diffusers`/`transformers`/`accelerate` (chỉ cho script sinh ảnh).

**Bổ sung 2026-12-24 (chiều) — bug cấu hình CLIP + bản nhẹ chạy bằng Node (`ml/ai-detector/lite/`).**
- **Bug thật:** mô hình 2026-12-20 ghép trọng số CLIP `openai` với hàm kích hoạt GELU (`ViT-B-32`), trong khi trọng số đó cần
  QuickGELU. open_clip chỉ in cảnh báo, không báo lỗi. Lộ ra khi so với bản ONNX chính thức (lệch 0,11 mỗi chiều; đúng cấu hình thì 3e-6).
  Sửa: `ViT-B-32-quickgelu`, `check_backbone()` từ chối ghép nhầm, huấn luyện lại trên đúng bộ ảnh cũ. Số đo gần như không đổi:
  (A) AUC 0,969 bắt 84%; (C) AUC 0,80 bắt **19%**; (B) COCO 0,3%, FloodNet 5,8%, Places365 41,3%, ImageNet 36,8%. Ngưỡng mới **0,626**.
  Các thí nghiệm v5/v6/đa tầng ở trên đo trước khi sửa.
- **Bản nhẹ:** Node ≥ 20 + `onnxruntime-node` + `sharp`, không cần Python/PyTorch. Bấm đúp `chay-ai.bat` trên Windows; lần đầu tải thân CLIP
  352 MB (ghim phiên bản + sha256). Có trang thả ảnh xem phần trăm (`/`, chỉ chấm cho chính máy đang chạy) và `POST /detect` cùng hợp đồng với
  backend. `src/image.js` tự viết phép co ảnh theo thuật toán Pillow nên điểm **trùng khít bản Python** (125 ảnh, lệch 0). Bản nén int8 89 MB bị
  loại: vector chỉ giống 0,94. RAM ~730 MB nên **không chạy được trên Render Free** (512 MB).
- Nối vào web trên Render: laptop chạy bản nhẹ + `cloudflared tunnel`, rồi đặt `AI_IMAGE_DETECTOR_*` (`lite/README.md`). ⚠️ Chưa thử qua đường hầm thật
  và chưa thử trên Windows; mới thử lớp `HttpAiImageDetector` của backend gọi thẳng bản nhẹ (8 ảnh cùng lúc 1,7 giây).

**Còn nợ:**
- [ ] **Việc đầu tiên: ảnh AI về thiên tai (lũ, cháy, sạt lở) từ NHIỀU công cụ** (ChatGPT, Gemini, Midjourney, Grok…,
  `data/fake/<tên>/`) — phải có TRƯỚC khi dùng thêm ảnh thiên tai thật, nếu không mô hình tệ hơn (xem bổ sung 2026-12-21).
- [ ] Thêm ảnh thật chụp bằng chính app (`data/real/anh_hien_truong/`), huấn luyện lại, chỉ tin khi (B) trên ảnh app
  ≤ ~10% và (C) bắt được phần lớn. Hiện chưa có dữ liệu thật của app.
- [ ] Chọn nơi chạy dịch vụ (máy nhóm / VPS ≥ 2 GB) rồi điền `AI_IMAGE_DETECTOR_*`; hoặc dùng dịch vụ thương mại cắm vào
  cùng giao diện `/detect`.
- [ ] Chưa đo độ trễ suy luận trên máy chủ thật (CPU 4 nhân ~25 ảnh/giây khi trích đặc trưng hàng loạt; 8 giây là hạn của backend).

### 15.46 Tuyến đường thuỷ cho xuồng/ca nô — A* tự viết trên dữ liệu sông, hồ, biển (2026-12-24)

Yêu cầu: "làm thêm tuyến đường thuỷ". Không dịch vụ nào nhóm đang dùng (ORS, Valhalla) có phương tiện xuồng, nên backend **tự tìm đường**.
Phương tiện thứ 4: `boat`, giao diện ghi **"Đường biển"** (người dùng chọn chữ này thay cho "Xuồng"; tuyến chạy cả trên sông và hồ nên chú thích dưới bản đồ ghi "gồm cả sông, hồ"). Nhánh `claude/festive-keller-m66jv4`, TDD.
- **Dữ liệu** `backend/src/routing/waterway/data/lamdong-waterways.json` (539 KB, gzip ~92 KB; `nest-cli.json` `assets` chép sang `dist`), sinh bằng
  `cd backend && npm run build:waterways` (`scripts/build-waterways.mjs`, ~35 giây). Nguồn: Overture Maps bản 2026-12-16.0, lấy từ OpenStreetMap (ODbL —
  ghi công OSM đã có ở góc bản đồ). Không sửa tay. Gồm ~2.000 km sông (124 xã + 3 km quanh ranh), 164 hồ ≥ 0,15 km² (lưới 55 m, hồ lớn 110 m), biển
  (lưới 1,1 km, cách bờ/đảo ≥ ~440 m), 354 chỗ nối sông–hồ–biển. **Bỏ kênh** (mương thuỷ lợi, kênh dẫn vào tua-bin), đoạn ngầm, `boat=no`, sông cạn theo mùa.
- ⛔ **An toàn: xuồng không bao giờ được chỉ qua đập hay thác.** Sông bị cắt tại 287 đập/tràn/thác. Test vài cặp hồ đều xanh nhưng phép kiểm độc lập **mọi cạnh** vẫn lộ
  13 cạnh lưới hồ vắt qua thân đập (Đồng Nai 3, Đa M'Bri...) và 19 cạnh sát một thác → ô hồ gần đập giờ bị loại (≥ 3/4 bước lưới), và script **tự kiểm lại
  toàn bộ cạnh, > 0 cạnh cắt đập thì không ghi file**. Kiểm lại bằng chương trình khác: 294.426 cạnh, 0 cắt đập, 0 sát thác.
- **Tìm đường** `waterway/water-graph.ts` (thuần, không phụ thuộc Nest): A* với hàng đợi ưu tiên; điểm xuất phát/đích nối vào mặt nước gần nhất ≤ 2 km **của vùng nước thông
  tới đích** (không mắc vào ao cụt); trên lưới thì kéo thẳng các đoạn nhìn thấy nhau, không lách khe chéo giữa hai mỏm đất. 103 nghìn nút, dựng ~90 ms ở lần hỏi
  đầu tiên, ~30 MB RAM, mỗi tuyến ≤ 15 ms.
- **`RoutingService`**: `boat` không cần `ORS_API_KEY`, không kiểm ranh giới tỉnh (nạn nhân ngoài khơi), không né cảnh báo chặn **đường bộ**. Tốc độ giả định 15 km/h trên
  nước, 5 km/h cho quãng khiêng xuồng/lên bờ. Luôn `profile_approximate: true`. Không có đường thuỷ → `503`, KHÔNG lùi sang đường bộ. Kiểu `LandProfile` chặn gửi nhầm `boat` cho ORS.
- **Chọn đội tự động**: đội xuồng tính thời gian bằng đường thuỷ, nên khi đường bộ bị chặn hết mà xuồng tới được thì xuồng thắng. Đội xuồng KHÔNG có đường thuỷ → chế độ
  `no_waterway`, xếp sau cả đội phải xuyên vùng cảnh báo, vẫn giao khi không còn ai (timeline ghi "đội cần đổi phương tiện"). ORS lỗi thì một chuyến xuồng dài không được
  thắng đội ô tô ở gần chỉ vì là đội duy nhất tính được thời gian.
- **Frontend**: nút thứ 4 "Đường biển" ở màn hình đội cứu hộ; đường liền là phần trên nước, nét đứt là quãng đưa xuồng ra nước và từ chỗ cập bờ tới nạn nhân; chú thích nói thẳng app
  không biết mực nước, dòng chảy, ghềnh đá, cầu thấp. Đọc chỉ dẫn từ 150 m (đường bộ 60 m). Nạn nhân thấy "Đội đi đường biển (ước tính)". Thời gian ≥ 90 phút hiện dạng giờ + phút.
- ⚠️ **Migration `gis/19-allow-boat-vehicle.sql` — cần tự chạy trên Supabase, SAU 18, TRƯỚC khi deploy.** Chưa chạy thì chọn "Đường biển" sẽ báo lỗi khi lưu (3 phương tiện kia không sao).

**Kiểm chứng:** BE 758 unit + 127 e2e, FE 649 test, eslint/tsc/build sạch cả hai; bản `dist` đọc được file dữ liệu. Chromium (390×844, API giả nhưng tuyến do `WaterwayService`
của `dist` tính trên dữ liệu thật): Phan Thiết → Phú Quý 102 km / ~7 giờ, Cát Tiên → hạ lưu Sông Đồng Nai 39,5 km, hồ Tuyền Lâm 4,2 km, hồ Xuân Hương 1,4 km.

**Đo trên Render Free thật (2026-12-24, backend deploy lại trên tài khoản mới):** tuyến thuỷ ĐẦU TIÊN sau khi khởi động mất
**10,8 giây** (0,1 CPU dựng đồ thị; máy dev chỉ ~0,1 giây) — quá 8 giây chờ của `http.ts`, và dựng một lượt làm đứng cả server. Các
lượt sau 0,4–0,7 giây. Sửa: `WaterwayService.onApplicationBootstrap` dựng sẵn ở nền, `WaterGraph.create` chạy từng lát 8 ms rồi nhường
event loop. ⚠️ Bản sửa này CHƯA đo lại trên Render.

**Giới hạn — nói thẳng khi bảo vệ:**
- Đây là đường trên BẢN ĐỒ, không phải luồng chạy tàu: không có độ sâu, dòng chảy, ghềnh, cầu thấp, thời tiết biển. Đập/thác **chưa có trên OSM** thì app không biết.
- **Không mô phỏng vùng ngập lũ**: đường/ruộng bị ngập mà xuồng đi được không có trong dữ liệu — chỉ có sông, hồ, biển cố định.
- Sông hẹp chỉ có trục giữa; nạn nhân ở xa mặt nước > 2 km thì không có tuyến.

**Còn nợ:**
- [ ] Chưa thử trên điện thoại/xuồng thật; tốc độ 15 km/h là giả định, nên hỏi lực lượng cứu hộ địa phương.
- [ ] Bản đồ nạn nhân chưa vẽ nét đứt từ chỗ cập bờ tới nạn nhân (màn hình đội cứu hộ có).
- [ ] Cảnh báo loại "nguy hiểm khác" đặt trên mặt nước chưa được tuyến thuỷ né.

---

*Phiên bản: 2.38.0 — Cập nhật: 2026-12-24 (Mục 15.45 — sửa CLIP ghép nhầm hàm kích hoạt + huấn luyện lại, bản nhẹ của bộ phát hiện ảnh AI chạy bằng Node; Mục 15.28 — bật Stadia, thông báo đẩy, Turnstile trên bản deploy)*
*Phiên bản: 2.37.2 — Cập nhật: 2026-12-24 (Mục 15.46 — dựng sẵn đồ thị đường thuỷ lúc khởi động, chia nhỏ để không đứng server; Mục 15.28 — kết quả deploy backend thật)*
*Phiên bản: 2.37.1 — Cập nhật: 2026-12-24 (Mục 15.46 — giao diện đổi chữ "Xuồng" thành "Đường biển")*
*Phiên bản: 2.37.0 — Cập nhật: 2026-12-24 (Mục 15.46 — tuyến đường thuỷ cho xuồng/ca nô: A* tự viết trên dữ liệu sông/hồ/biển OSM, cắt tại đập/thác, migration `gis/19`; Mục 15.44 — sửa giới hạn chu vi vùng né 10 km của Stadia và loại phà khỏi tuyến đường bộ)*
*Phiên bản: 2.36.0 — Cập nhật: 2026-12-24 (Mục 15.44 — đã gọi Stadia Maps Valhalla thật: xe máy tránh cao tốc Liên Khương–Prenn, độ trễ ~120–150 ms; phát hiện giới hạn tổng chu vi `exclude_polygons` 10 km và phà bị coi là đường)*
*Phiên bản: 2.35.0 — Cập nhật: 2026-12-24 (Mục 15.45 bổ sung — tự sinh ảnh AI cùng nội dung ảnh thiên tai thật bằng VAE SD/SDXL + SD-Turbo img2img; kéo lại +7…8 điểm bắt ảnh cháy AI nhưng vẫn thấp hơn nhiều so với khi chưa thêm ảnh thiên tai thật → giữ nguyên mô hình đóng gói)*
*Phiên bản: 2.34.0 — Cập nhật: 2026-12-21 (Mục 15.45 bổ sung — gom ảnh thiên tai thật từ nguồn mở có giấy phép; phép đối chứng cho thấy thêm ảnh thật mà thiếu ảnh AI cùng chủ đề làm bắt ảnh cháy AI tụt 57% → 15% nên giữ nguyên mô hình đóng gói)*
*Phiên bản: 2.33.0 — Cập nhật: 2026-12-20 (Mục 15.45 — bộ phát hiện ảnh AI chạy cục bộ `ml/ai-detector`: CLIP + hồi quy logistic, dịch vụ FastAPI khớp hợp đồng `HttpAiImageDetector`, đo trung thực (A)/(B)/(C): bắt chỉ 19% ảnh của bộ sinh đời mới → bản nền, chưa đủ tin cậy)*
*Phiên bản: 2.32.0 — Cập nhật: 2026-12-20 (merge `main` vào nhánh `claude/festive-keller-m66jv4`: mục của nhánh đổi số 15.36–15.38 → 15.42–15.44, migration của nhánh đổi `gis/14`/`gis/15` → `gis/17`/`gis/18` vì main đã dùng 14–16; tự phân công theo phương tiện giữ nguyên cùng chuyên môn cấp 4 và ghi đội trong transaction; khoá cache tuyến đội→nạn nhân gồm đội + phương tiện + vị trí đội)*
*Phiên bản: 2.31.0 — Cập nhật: 2026-12-16 (Mục 15.41 — nạn nhân nhận `sos:updated` qua phòng `sos:{id}`; cấp 4 ưu tiên đội đúng chuyên môn + push NGUY KỊCH cho chỉ huy; bảng Đội cứu hộ trên /map)*
*Phiên bản: 2.30.0 — Cập nhật: 2026-12-16 (Mục 15.40 — `PATCH /api/sos/:id/reassign` commander đổi đội cho SOS đã giao; dọn cảnh báo thử + đặt lại mật khẩu demo trên DB thật)*
*Phiên bản: 2.29.0 — Cập nhật: 2026-12-16 (Mục 15.39 — tab Địa điểm tìm theo từng chữ gõ từ file OSM + dự phòng `GET /api/geocode/search` (ORS Pelias), tab Cảnh báo đường, tab Đội cứu hộ chỉ rescuer/commander)*
*Phiên bản: 2.28.0 — Cập nhật: 2026-12-15 (Mục 15.38, merge PR #24 — đổi số từ 15.35 — giao diện điện thoại; bỏ marker minh hoạ, MapStats, MapLegend)*
*Phiên bản: 2.27.0 — Cập nhật: 2026-12-13 (Mục 15.37 — mức độ khẩn cấp SOS cấp 1–4: câu hỏi nhanh sau khi gửi, điều phối chỉnh cấp, `PATCH /api/sos/:id/triage|severity`, socket `sos:severity-updated`, migration `gis/15`)*
*Phiên bản: 2.26.0 — Cập nhật: 2026-12-10 (Mục 15.36 — đăng ký chỉ nhận số di động VN, CAPTCHA Turnstile, cờ `phone_verified` + nhãn "SĐT chưa xác minh" trên thẻ SOS)*
*(Nhánh claude/festive-keller, số mục cũ)* *Phiên bản: 2.28.2 — Cập nhật: 2026-12-20 (Mục 15.38 — ETA của chỉ huy (danh sách đội gợi ý + `estimatedArrival` qua socket) tính theo phương tiện của đội, modal phân công hiện phương tiện, cache tuyến đội → nạn nhân tách theo phương tiện)*
*(Nhánh claude/festive-keller, số mục cũ)* *Phiên bản: 2.28.1 — Cập nhật: 2026-12-20 (Mục 15.37 — đã kiểm chứng `avoid_features:["highways"]` (xe máy xấp xỉ) và `foot-walking` với ORS thật; ghi kết quả đo + nhắc đổi key đã lộ trong chat)*
*(Nhánh claude/festive-keller, số mục cũ)* *Phiên bản: 2.28.0 — Cập nhật: 2026-12-20 (Mục 15.38 — phương tiện của đội lưu trên server (migration `gis/15-add-team-vehicle.sql`, `PATCH /api/rescue-teams/:id/vehicle`) để chọn đội + đường nạn nhân xem tính đúng; xe máy đúng nghĩa qua Valhalla (`VALHALLA_ROUTE_URL`), chỉ dẫn rẽ tiếng Việt tự sinh, kiểm chứng với động cơ Valhalla thật trên mạng đường giả)*
*(Nhánh claude/festive-keller, số mục cũ)* *Phiên bản: 2.27.0 — Cập nhật: 2026-12-20 (Mục 15.37 — chọn phương tiện cho tuyến đường: ô tô / xe máy (xấp xỉ: đường ô tô tránh cao tốc) / đi bộ, `GET /api/routing/route?profile=`, thanh chọn ở màn hình rescuer, danh sách trắng chống ghép tên profile vào URL ORS)*
*(Nhánh claude/festive-keller, số mục cũ)* *Phiên bản: 2.26.0 — Cập nhật: 2026-12-13 (Mục 15.36 — báo cáo cộng đồng: chỉ chụp trên điện thoại, bắt buộc ≥ 4 ảnh nhiều góc có la bàn + GPS, đối chiếu xác minh `ok|warn|risk` cho commander, quét metadata ảnh AI + cổng cắm bộ chấm điểm ngoài; migration `gis/14-hazard-report-photos.sql`)*
*Phiên bản: 2.25.0 — Cập nhật: 2026-12-10 (Mục 15.35 — khi cảnh báo chặn mất lối ra: rescuer vẫn có đường bộ (cam, xuyên vùng cảnh báo) thay vì đường chim bay, auto-assign không bỏ SOS `pending`, nạn nhân thấy đường + thời gian đội tới qua `GET /api/sos/:id/team-route`)*

*Phiên bản: 2.24.0 — Cập nhật: 2026-11-26 (merge PR #15 với main: mục của PR đổi số 15.28–15.30 → 15.32–15.34; tra tên đường chuyển qua backend `GET /api/geocode/reverse`)*
*Phiên bản: 2.23.0 — Cập nhật: 2026-11-25 (Mục 15.31 — nguồn tile chính Stadia Maps `outdoors`, openstreetmap.fr dự phòng qua cầu dao chung với proxy)*
*Phiên bản: 2.22.0 — Cập nhật: 2026-11-25 (Mục 15.30 — chia sẻ phiên đăng nhập giữa các tab qua BroadcastChannel; ghi lý do không dùng cookie httpOnly với tên miền mặc định)*
*Phiên bản: 2.21.0 — Cập nhật: 2026-11-25 (Mục 15.29 — proxy tile qua backend `/api/tiles`, cờ `VITE_DUNG_PROXY_TILE` mặc định tắt, cầu dao phía client)*
*Phiên bản: 2.20.0 — Cập nhật: 2026-11-25 (Mục 15.28 — chuẩn bị deploy: TRUST_PROXY_HOPS sửa rate limit sau proxy, frontend/vercel.json, HOSTING.md Mục 0)*
*Phiên bản: 2.19.0 — Cập nhật: 2026-10-15 (Mục 15.27 — SRS 1.1.0 và CLAUDE.md Mục 2/4/5/6/7/8/9/10/11 cập nhật cho khớp code; không sửa code)*
*Phiên bản: 2.18.0 — Cập nhật: 2026-10-15 (thêm Mục 15.26 — commander không nhận sos:updated: cancel() không phát + thiếu phòng province:lamdong; sos:new trùng 2 lần)*
*Phiên bản: 2.17.0 — Cập nhật: 2026-10-15 (thêm Mục 15.25 — công tắc `SMS_DRY_RUN` tắt SMS thật khi chạy thử)*
*Phiên bản: 2.16.0 — Cập nhật: 2026-10-15 (thêm Mục 15.24 — backend lịch sử SOS, sửa tên/đổi mật khẩu, thông báo đẩy Web Push; migration `gis/13-create-push-subscriptions.sql`)*
*Phiên bản: 2.15.0 — Cập nhật: 2026-10-15 (merge PR #5 giữ cả hai phía: thêm Mục 15.23; mục của PR đổi số 15.13–15.15 → 15.20–15.22; migration ảnh SOS đổi `gis/10` → `gis/12`; ẩn tính năng chờ backend bằng cờ `VITE_BAT_*`)*
*Phiên bản: 2.14.0 — Cập nhật: 2026-10-07 (merge PR #4; mục bug marker/tự zoom SOS đổi số 15.13 → 15.19; bỏ `GET /api/health` trùng của SystemController)*
*Phiên bản: 2.13.1 — Cập nhật: 2026-10-06 (thêm Mục 15.18 — link Google Maps trên màn hình rescuer chỉ hiện khi đường bộ trong app không dùng được; ghi lại kết quả đo: tuyến ORS mặc định là tuyến NHANH nhất, không phải ngắn nhất theo km)*
*Phiên bản: 2.13.0 — Cập nhật: 2026-10-05 (thêm Mục 15.17 — báo cáo cộng đồng: camera bắt buộc chụp trực tiếp, thông báo realtime cho commander qua socket `hazard-report:*`, gộp báo cáo trùng trong 100 m, tab lịch sử đã duyệt/từ chối; migration `gis/11-hazard-reports-dedupe.sql`)*
*Phiên bản: 2.12.0 — Cập nhật: 2026-09-25 (thêm Mục 15.14 — Quản lý cảnh báo/chặn đường: bảng road_hazards, HazardsModule, tích hợp avoid_polygons vào RoutingService, UI đánh dấu trên DashboardView + xem read-only ở RescuerView; hoàn thiện luôn Thống kê tổng quan — StatsView.vue, route /stats)*
*Phiên bản: 2.11.1 — Cập nhật: 2026-09-22 (Mục 15.13 bổ sung: chặn `/api/routing/route` cho toạ độ ngoài tỉnh Lâm Đồng bằng `wards.boundary` sẵn có, không cần file ranh giới riêng)*
*Phiên bản: 2.11.0 — Cập nhật: 2026-09-22 (thêm Mục 15.13 — dẫn đường thật trên bản đồ RescuerView, thay cho đường chim bay + Google Maps ở Mục 15.9; đổi hướng trong cùng phiên từ tự host GraphHopper/Oracle VM sang gọi thẳng OpenRouteService free tier, không cần quản lý server)*
*(Nhánh PR #5, số mục cũ)* *Phiên bản: 2.13.0 — Cập nhật: 2026-10-02 (thêm Mục 15.15 — lệch SRS có chủ đích TC-15/F-RT-01/F-PWA-03, phụ thuộc backend của FE; cập nhật trạng thái 15.3/15.5/15.7/15.9 sau khi kiểm bằng lệnh: refresh, health, F-AUTH-02, F-PWA-04, tile)*
*(Nhánh PR #5, số mục cũ)* *Phiên bản: 2.12.0 — Cập nhật: 2026-09-28 (thêm Mục 15.14 — F-SOS-06 làm lại theo SRS: SOS trước ảnh sau, bảng sos_images + POST/GET /api/sos/:id/image kiểm quyền, siết imageUrl @IsUrl; commander xem được mô tả + ảnh)*
*(Nhánh PR #5, số mục cũ)* *Phiên bản: 2.11.0 — Cập nhật: 2026-09-28 (thêm Mục 15.13 — khôi phục marker RescueMap + 2 bản sửa bị chép đè sau merge; F-MAP-03 heatmap, F-MAP-05 gom cụm, F-SOS-07 báo hộ; nút Huỷ vô hình ở dark mode; nợ CAO: ảnh F-SOS-06 dạng data-URI vượt VARCHAR(500))*
*Phiên bản: 2.10.0 — Cập nhật: 2026-09-13 (thêm Mục 15.12 — GPS SOS lệch do thiếu enableHighAccuracy; tile z7 trỏ vào thư mục offline không tồn tại; Viettel chặn DNS openstreetmap.org → thử openstreetmap.de (404 ở z18) → chốt openstreetmap.fr/hot)*
*Phiên bản: 2.9.0 — Cập nhật: 2026-09-12 (Mục 15.11 thêm Fix #2 — victim thấy đội cứu hộ được giao đang tới, dùng poll 20s sẵn có thay vì socket mới)*
*Phiên bản: 2.8.0 — Cập nhật: 2026-09-12 (thêm Mục 15.11 — fix marker đội cứu hộ không di chuyển trên dashboard commander + bug TypeORM UPDATE...RETURNING trả tuple khiến PATCH location/status đội cứu hộ luôn 500; xác nhận + sửa cùng bug ở sos.service.ts: cancel/assign/updateStatus, mock test sửa đúng hình dạng driver)*
*Phiên bản: 2.7.0 — Cập nhật: 2026-09-11 (thêm Mục 15.10 — fix leader không thấy nhiệm vụ auto-assign ở xã khác; đánh dấu xong F-GIS-01 ở Mục 15.9 — mở rộng bán kính 10km→20km)*
*Phiên bản: 2.6.0 — Cập nhật: 2026-09-10 (thêm Mục 15.9 — audit đối chiếu SRS ↔ code thật: liệt kê checklist thiếu/lệch, chưa sửa code)*
*Phiên bản: 2.5.0 — Cập nhật: 2026-09-09 (thêm Mục 15.8 — fix "vỡ hình"/lag khi zoom: simplify ranh giới bằng mapshaper + ẩn ở zoom sâu, long task 684ms → 0ms)*
*Phiên bản: 2.4.0 — Cập nhật: 2026-09-08 (thêm Mục 15.7 — điều tra bản đồ trắng khi zoom: nguyên nhân gốc ở tile/service worker, KHÔNG phải CSS; kịch bản sửa + tiêu chí nghiệm thu, chưa sửa code)*
*Phiên bản: 2.3.0 — Cập nhật: 2026-09-06 (Mục 15.4/15.6 — fix đăng xuất khi F5, SOS active/offline-queue mất sau F5, leo thang đặc quyền qua register, GPS fallback âm thầm gửi toạ độ giả)*
*Phiên bản: 2.2.0 — Cập nhật: 2026-09-05 (thêm Mục 15 — checklist audit bảo mật/tooling/tài liệu, phát hiện qua rà code thật)*
*Phiên bản: 2.1.0 — Cập nhật: 2026-08-24 (chuyển district_code → ward_code sau sáp nhập hành chính 2025)*
*Tích hợp AI Skills từ: PatrickJS/awesome-cursorrules · Kadajett/agent-nestjs-skills · j4flmao/agent_skills_nodejs_nestjs · BehiSecc/awesome-claude-skills · Anthropic official skills*
