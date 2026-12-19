# AGENTS.md — Rescue GIS Lâm Đồng

Bản tóm tắt cho mọi AI agent. Chi tiết, lịch sử audit và lý do của từng quyết định: `CLAUDE.md`
(đọc Mục 4 và Mục 15 trước khi sửa code). Hợp đồng API: `docs/api-contract.md`.

## Stack
- `backend/` — NestJS 10 + TypeScript strict, TypeORM (chủ yếu raw SQL có tham số), Socket.IO, Jest.
- `frontend/` — Vue 3 `<script setup lang="ts">`, Vite, Pinia, Leaflet, PWA (Workbox), Vitest.
- DB — PostgreSQL 15 + PostGIS trên Supabase. Migration ở `gis/NN-*.sql`, **chạy tay** trên SQL Editor.
- Dịch vụ ngoài: OpenRouteService (đường bộ, Pelias), eSMS (SMS), Web Push, Stadia/openstreetmap.fr (tile), Nominatim (qua backend).

## Lệnh (chạy trong từng thư mục)
| | backend | frontend |
|---|---|---|
| Lint (như CI, không `--fix`) | `npx eslint "{src,apps,libs,test}/**/*.ts"` | `npx eslint "src/**/*.{ts,vue}"` |
| Test | `npm test` · `npm run test:e2e` (`app.e2e-spec.ts` cần DB, đỏ sẵn) | `npm test` |
| Build | `npm run build` | `npm run build` (gồm `vue-tsc`) |
| Dev | `npm run start:dev` (cổng 3000) | `npm run dev` (cổng 5173) |

Node 26 trên máy dev: chạy test frontend với `NODE_OPTIONS=--no-experimental-webstorage`. CI dùng Node 20.

## Quy ước bắt buộc
- `ST_MakePoint(lng, lat)` — kinh độ trước. SQL luôn có tham số (`$1`), không nối chuỗi.
- Không `any`; DTO luôn có class-validator; route bảo vệ có `JwtAuthGuard` + `@Roles`; mọi route có `@ApiOperation`.
- `UPDATE/DELETE ... RETURNING` qua `dataSource.query` trả `[rows, count]` — destructure, và mock phải đúng hình dạng đó.
- Kiểu socket ở 3 bản phải sửa đồng bộ: `shared/`, `backend/src/common/`, `frontend/src/shared/socket-events.types.ts`. Payload camelCase.
- Frontend: API qua `src/services/*`, logic dùng lại qua `src/composables/use*.ts`, không lưu mật khẩu/PII vào Web Storage.
- Lỗi API đã có toast ở `services/http.ts`; component chỉ `catch {}`, không tự hiện toast lỗi trùng.
- TDD: test viết trước, chạy đỏ rồi mới sửa. Commit nhỏ, tên tiếng Việt không dấu theo kiểu `fix(sos): ...`.

## Ranh giới
- Không commit/push, không chạy migration lên Supabase, không gửi SMS/gọi dịch vụ trả phí khi chưa được người dùng cho phép.
- Không thêm thư viện, không đổi schema DB khi chưa hỏi.
- Không commit `.env`. Ngoài phạm vi: Docker, Redis, microservices, GraphQL, MongoDB.
