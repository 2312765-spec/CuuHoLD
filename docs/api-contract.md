# API Contract — Rescue GIS Lâm Đồng

> Nguồn: đọc trực tiếp từ code (`backend/src`), cập nhật lần cuối sau khi `SosController`,
> `RescueTeamsController` được code đầy đủ (không còn là stub). Chỉ liệt kê endpoint
> **đã implement** — endpoint nào không có ở đây nghĩa là chưa tồn tại trong code, đừng
> gọi. Đối chiếu domain model (enum, field) với `shared/socket-events.types.ts` — 2 file
> đó và file này phải luôn khớp nhau.
>
> Base URL: `http://localhost:3000/api` (dev, xem `main.ts` — `app.setGlobalPrefix('api')`).

---

## 0. Quy ước chung (đọc trước khi code bất kỳ service nào ở frontend)

### Response thành công
```json
{ "success": true, "data": /* T */, "message": "..." }
```
`data` không bao giờ `null`/thiếu khi `success:true`. Luôn unwrap `response.data.data`.

> ⚠️ **Ngoại lệ duy nhất:** `GET /api/sos/mine/active` (Mục 2) trả `data: null` có chủ đích
> khi victim không có SOS nào đang hoạt động — đây là kết quả hợp lệ (giống "get current
> cart" trả rỗng), không phải lỗi, nên không ép về `404`. Mọi route khác vẫn giữ đúng quy
> ước "data không bao giờ null" ở trên.

### Response lỗi — **KHÔNG cùng shape với response thành công**
Backend chưa có global exception filter, nên lỗi trả về đúng format mặc định của NestJS,
**không có field `success`**:
```json
{ "statusCode": 400, "message": "Sai thông tin đăng nhập", "error": "Bad Request" }
```
Với lỗi validate DTO (`class-validator`, `whitelist: true, forbidNonWhitelisted: true`),
`message` là **mảng string**, không phải string đơn:
```json
{ "statusCode": 400, "message": ["lat must not be less than -90", "type must be a valid enum value"], "error": "Bad Request" }
```
→ Ở frontend, interceptor lỗi trong `http.ts` phải xử lý cả 2 dạng `message` (string | string[]),
không được giả định `error.response.data.success === false`.

### Mã lỗi chuẩn dùng trong toàn bộ API
| Status | Khi nào |
|---|---|
| `400 Bad Request` | DTO validate fail, hoặc business rule fail (VD: sai transition trạng thái SOS) |
| `401 Unauthorized` | Thiếu/sai `Authorization: Bearer <token>`, sai phone/password (kể cả khi số điện thoại không tồn tại) |
| `403 Forbidden` | Đúng JWT nhưng sai role, không sở hữu resource (VD: rescuer cập nhật SOS không phải đội mình), **hoặc đăng nhập đúng mật khẩu nhưng tài khoản bị khoá** (`isActive=false`) |
| `404 Not Found` | Không tìm thấy SOS / đội cứu hộ theo `id` |
| `409 Conflict` | `phone` đã tồn tại khi đăng ký |

### Auth header
Mọi route có 🔒 bên dưới đều cần:
```
Authorization: Bearer <accessToken>
```
Thiếu → `401`. Đúng token nhưng sai role → `403` (`RolesGuard`, message `"Không có quyền truy cập"`).

### PostGIS — quy ước toạ độ
Mọi request/response body dùng `lat`/`lng` riêng biệt (không phải GeoJSON). Nội bộ backend
convert sang `ST_MakePoint(lng, lat)` — **frontend không cần quan tâm thứ tự này, chỉ cần
gửi đúng field `lat`/`lng` như spec dưới**.

### Rate limit — ĐÃ implement (từ 2026-09-06)
`@nestjs/throttler` đã bật: `POST /api/auth/login` (trần 30/15 phút/IP — chống dò mật khẩu nằm ở
`LoginAttemptsService`: **sai** 5 lần/15 phút theo IP + số điện thoại → `429` kèm câu tiếng Việt
"thử lại sau N phút"; đăng nhập đúng không tính và xoá bộ đếm; sai lần 4–5 → `401` có "(còn N lần
thử)" — CLAUDE.md 15.34), `POST /api/auth/register`
(3/giờ), `POST /api/sos` (5/giờ), `GET /api/sos/:id/team-route` (30/phút), mọi route khác baseline 100/phút. Bucket theo `user.id`
khi có Bearer token hợp lệ, fallback IP cho route công khai. Xem CLAUDE.md Mục 15.1.
(Dòng này từng ghi "CHƯA implement" — đã lỗi thời so với code, sửa lại 2026-09-06.)

### GET /api/health
Public, **không rate limit** (`@SkipThrottle()`). Thêm 2026-09-18 cho Render.com/UptimeRobot.

```json
{ "success": true, "message": "OK", "data": { "status": "ok", "uptime": 1234, "database": "up" } }
```

`uptime` = số giây process đã chạy. `database` = `"up"`/`"down"` (thử `SELECT 1`).

> ⚠️ **DB hỏng vẫn trả `200`**, chỉ đổi `database` thành `"down"` — cố ý. Render dùng health
> check để quyết định restart, mà restart app không sửa được sự cố Supabase; trả lỗi ở đây
> chỉ tạo vòng restart vô ích. Ai giám sát thì đọc field `database`, đừng chỉ nhìn status code.
>
> ⚠️ **Đừng gỡ `@SkipThrottle()`**: baseline 100 req/phút áp lên mọi route, Render ping health
> rất dày lúc deploy → chạm ngưỡng → `429` → Render đọc là "không khoẻ" → restart lặp vô hạn.

### GET /api/tiles/:z/:x/:y.png
Public (thẻ `<img>` không gửi được Bearer token), rate limit **600/phút/IP**. Proxy tile nền
`openstreetmap.fr/hot` — frontend chỉ dùng khi bật `VITE_DUNG_PROXY_TILE=true`
(`docs/tile-proxy-plan.md`).

| Status | Khi nào |
|---|---|
| `200` | Ảnh PNG, `Cache-Control: public, max-age=86400`, `Cross-Origin-Resource-Policy: cross-origin` |
| `400` | z/x/y không phải số nguyên, z > 18, hoặc ô **nằm ngoài vùng tỉnh Lâm Đồng** (+2 ô quanh biên — `backend/src/tiles/tile-bounds.ts`) |
| `404` | Upstream không có tile ở mức zoom này (vùng thưa dữ liệu) — frontend tự lùi về tile cha |
| `502` | Upstream lỗi mạng/timeout 8s/5xx/429, hoặc trả về thứ không phải ảnh |

Body lỗi là JSON chuẩn (Mục 0), không phải ảnh.

---

## 1. Auth (`/api/auth`)

### POST /api/auth/register
Public. **Luôn tạo tài khoản role `victim`** — KHÔNG có field `role` trong body (đã cố ý xoá
2026-09-06, xem CLAUDE.md Mục 15: từng là lỗ hổng leo thang đặc quyền — ai gọi thẳng API
cũng tự phong mình làm `commander`/`rescuer` được). Gửi kèm `role` trong body bị `400` (
`ValidationPipe` `forbidNonWhitelisted: true`). Muốn tạo tài khoản `rescuer`/`commander`:
chạy `gis/06-seed-demo-users.sql` (demo) hoặc thao tác trực tiếp trên DB — không có endpoint
public nào tạo được.

**Body**
```json
{
  "phone": "0901234567",       // bắt buộc, di động VN 10 số: regex ^0[35789]\d{8}$ (từ 2026-12-10)
  "name": "Nguyễn Văn A",      // bắt buộc, 2-100 ký tự
  "password": "matkhau123",    // bắt buộc, tối thiểu 8 ký tự
  "wardCode": "24823",         // optional — mã xã/phường (ma_xa)
  "captchaToken": "..."        // bắt buộc KHI server có TURNSTILE_SECRET_KEY — token Cloudflare Turnstile
}
```
Đăng nhập (`POST /api/auth/login`) và tạo tài khoản của commander (`POST /api/users`) giữ regex cũ
`^0\d{9,10}$` để tài khoản đã có vẫn dùng được. CAPTCHA kiểm TRƯỚC khi đụng DB; Cloudflare không
gọi được thì cho qua (CLAUDE.md Mục 15.36).

**201 Created**
```json
{
  "success": true,
  "message": "Đăng ký thành công",
  "data": {
    "user": {
      "id": "uuid", "phone": "0901234567", "name": "Nguyễn Văn A",
      "role": "victim", "wardCode": "24823", "isActive": true,
      "createdAt": "...", "updatedAt": "..."
    },
    "accessToken": "...",
    "refreshToken": "...",
    "expiresIn": 86400
  }
}
```
`user` không chứa `passwordHash`; có `phoneVerified: false` (chưa xác minh SĐT — chưa có OTP).
Lỗi: `400` nếu số không phải di động VN, thiếu/sai `captchaToken`; `409` nếu `phone` đã tồn tại.

`GET /api/sos`, `GET /api/sos/:id` trả thêm `victim_phone_verified`; socket `sos:new` thêm
`victimPhoneVerified` — `false` thì bảng điều phối hiện nhãn "SĐT chưa xác minh".

### POST /api/auth/login
Public. `@HttpCode(200)` — trả **200**, không phải 201.

**Body**: `{ "phone": "0901234567", "password": "matkhau123" }`

**200 OK**: shape `data` giống hệt `/register` (`user`, `accessToken`, `refreshToken`, `expiresIn`).
Lỗi:
- `401` — sai phone/password. Số không tồn tại và sai mật khẩu dùng **chung một message**
  (`"Sai thông tin đăng nhập"`), cố ý không phân biệt để không lộ tài khoản nào tồn tại.
- `403` — đúng mật khẩu nhưng tài khoản bị khoá (`isActive=false`), message
  `"Tài khoản đã bị khóa"` (SRS 3.1.2, đổi từ `401` ngày 2026-09-18).

> **Vì sao chấp nhận để `403` lộ ra "số này có tài khoản đang bị khoá":** dòng này trước đây
> ghi là cả 2 case đều trả `401` "cùng message... tránh lộ thông tin tài khoản tồn tại" —
> thực tế code chưa bao giờ đúng như vậy (2 message đã khác nhau từ đầu), và quan trọng hơn:
> `POST /api/auth/register` vẫn trả `409` cho mọi số đã đăng ký, tức ai cũng dò được sự tồn
> tại của một số mà không cần mật khẩu. Giữ `401` ở login chỉ là khoá cửa sổ trong khi cửa
> chính đang mở. Nếu sau này thật sự cần chống account enumeration, phải xử lý **đồng bộ cả
> register lẫn login** (và forgot-password nếu có) — không vá lẻ ở đây.

### GET /api/auth/me 🔒
**200 OK**
```json
{ "success": true, "message": "OK", "data": { "id": "...", "phone": "...", "role": "...", "wardCode": "...", "isActive": true, "createdAt": "...", "updatedAt": "..." } }
```
(không có `passwordHash`)

### POST /api/auth/refresh
Public. `@HttpCode(200)`. Rate limit 20/15 phút. **Có từ 2026-09-18** (trước đó không tồn tại).

**Body**: `{ "refreshToken": "<token nhận từ /login hoặc /register>" }`

**200 OK**: `data` = `{ "accessToken": "...", "expiresIn": 86400 }`

Lỗi: `401` nếu token sai/hết hạn hoặc user không còn tồn tại; `403` nếu tài khoản bị khoá
(`isActive=false`) — cùng lý do với `/login`, không cho tài khoản đã khoá tự gia hạn token.

**KHÔNG cấp `refreshToken` mới** (không rotation): chưa có bảng lưu refresh token nên rotation
cũng không phát hiện được tái sử dụng. Hệ quả phải biết: **refreshToken bị lộ dùng được đủ
7 ngày, không có đường thu hồi** — muốn thu hồi phải thêm bảng `refresh_tokens` + migration.

> ⚠️ **Frontend CỐ Ý chưa gọi route này — vẫn đừng code luồng silent-refresh.** Lý do không
> phải vì route thiếu (giờ đã có), mà vì phiên đăng nhập lưu ở `sessionStorage` nên bị xoá
> khi đóng tab, trong khi `accessToken` sống 24h → luồng refresh chỉ có cơ hội chạy khi một
> tab mở liên tục hơn 24 tiếng, gần như không xảy ra. Muốn refresh có giá trị thật thì phải
> chuyển `refreshToken` sang cookie `httpOnly` trước (xem CLAUDE.md Mục 15.4), rồi mới làm
> interceptor. Hiện `accessToken` hết hạn → bắt user đăng nhập lại như cũ.

### PATCH /api/users/me
🔒 Mọi role. **F-UI-01** — tự sửa hồ sơ của chính mình. **Chỉ sửa được `name`.**

**Body**: `{ "name": "Nguyễn Văn B" }` — trim, 2–100 ký tự. Gửi kèm `phone`, `wardCode`, `role`
hay field nào khác → `400` (`forbidNonWhitelisted`): số điện thoại là tên đăng nhập, xã/phường
quyết định rescuer xem được SOS xã nào — cho tự đổi là tự mở quyền xem SOS xã khác.

**200 OK**: `data` = user sau khi sửa (cùng shape `GET /api/auth/me`, không có `passwordHash`).

### PATCH /api/users/me/password
🔒 Mọi role. **F-UI-01**. Rate limit **5 lần/15 phút/user**.

**Body**: `{ "currentPassword": "...", "newPassword": "..." }` — `newPassword` 8–72 ký tự
(bcrypt chỉ dùng 72 byte đầu), băm bcrypt cost 12.

**200 OK**: `data: null`. Lỗi: **`400`** khi sai mật khẩu hiện tại hoặc mật khẩu mới trùng mật
khẩu cũ — cố ý **không** dùng `401`, vì interceptor `http.ts` của frontend gặp `401` sẽ tự đăng
xuất người đang đăng nhập.

> ⚠️ JWT không trạng thái: `accessToken`/`refreshToken` cấp **trước** khi đổi mật khẩu vẫn dùng
> được tới khi hết hạn (24h / 7 ngày). Muốn thu hồi ngay phải lưu phiên ở DB (chưa có).

---

## 2. SOS (`/api/sos`) 🔒 — tất cả route đều cần JWT

### POST /api/sos
Role: `victim`.

**Body**
```json
{
  "lat": 11.9465,             // bắt buộc, -90..90
  "lng": 108.4419,            // bắt buộc, -180..180
  "type": "flood",            // bắt buộc, enum: flood|landslide|accident|medical|fire|lost|drowning|agricultural|adventure|other
  "description": "...",       // optional
  "imageUrl": "https://...",  // optional — CHỈ nhận URL https ≤ 500 ký tự (SRS: VARCHAR(500)).
                               // Ảnh chụp từ app KHÔNG gửi ở đây — dùng POST /api/sos/:id/image.
  "locationEstimated": false  // optional, default false — true nếu toạ độ chỉ là ước tính
                               // (GPS thất bại/bị từ chối quyền ở client), xem CLAUDE.md Mục 15 (fix P0 an toàn)
}
```
Backend **tự suy ra `wardCode`** từ `lat/lng` qua trigger DB (`ST_Contains`) — không gửi
`wardCode` trong body, có gửi cũng bị `ValidationPipe` (`forbidNonWhitelisted`) từ chối với `400`.

**201 Created**
```json
{
  "success": true,
  "message": "Đã gửi tín hiệu SOS",
  "data": {
    "id": "uuid",
    "type": "flood",
    "status": "pending",
    "ward_code": "24823",
    "created_at": "2026-09-03T08:00:00.000Z",
    "cancel_deadline": "2026-09-03T08:03:00.000Z",
    "location_estimated": false
  }
}
```
⚠️ **Field trong `data` là `snake_case`** (`ward_code`, `created_at`, `cancel_deadline`) —
khác với payload Socket.io tương ứng (`SosNewPayload`) là `camelCase`. Đừng dùng chung 1
interface cho cả 2, map riêng.

**Tự động phân công đội (từ 2026-09-06; chọn theo đường bộ từ 2026-10-05; CLAUDE.md Mục 15.14.1 + 15.35).**
Ngay sau khi INSERT, backend lấy vài đội `available` gần nhất theo đường chim bay (tối đa 3 đội trong
10km, nếu chưa chọn được thì tối đa 5 đội trong 20km — SRS F-GIS-01), tính thời gian đi đường bộ THẬT
của từng đội qua OpenRouteService (đã né các vùng cảnh báo `blocked`) rồi chọn đội ĐẾN NHANH NHẤT. Đội được
chọn tự gán luôn (`status` trong `data` trả về đã là `"assigned"`, không phải `"pending"`) và backend emit
thêm `sos:updated` (ngoài `sos:new`) để rescuer đội đó nhận nhiệm vụ ngay qua đúng luồng UI sẵn có cho
phân công tay. Thứ tự ưu tiên:
1. Đội có đường tránh được vùng cảnh báo → chọn đội nhanh nhất trong tầng bán kính đó, dừng ngay.
2. Đội chưa kết luận được (ORS lỗi/hết quota, hoặc điểm không nằm gần đường nào) → như trước: đội gần nhất theo chim bay.
3. **Phương án cuối (từ 2026-12-10):** nếu MỌI đội ở cả 2 tầng chỉ có đường XUYÊN vùng cảnh báo chặn đường (không có
   đường tránh), vẫn giao đội đến nhanh nhất thay vì để SOS `"pending"` im lặng. `sos_timeline` ghi rõ "KHÔNG có
   đường tránh vùng cảnh báo chặn đường"; rescuer và nạn nhân thấy tuyến màu cam kèm cảnh báo (`crosses_hazard`,
   xem `GET /api/routing/route` và `GET /api/sos/:id/team-route`). Đội có đường sạch ở tầng 20km vẫn được ưu tiên hơn
   đội chỉ có đường xuyên vùng ở tầng 10km.

Không có đội `available` nào trong 20km → giữ nguyên `"pending"`, commander phân công tay như cũ qua
`PATCH /:id/assign` (route này chỉ nhận SOS `pending` — SOS đã tự giao thì commander không đổi đội được).
`sos_timeline` ghi 1 dòng `action:"assigned"` với `actor_id` = chính victim (không có actor "hệ thống" tách riêng)
và `note` phân biệt rõ đây là tự động, không phải victim tự thao tác.

Ngay sau khi tạo, backend emit Socket.io `sos:new` vào room `ward:{wardCode}` +
`province:lamdong`, và gọi SMS dự phòng (không block response).

### GET /api/sos
Role: `rescuer` (SOS trong `wardCode` của mình **HOẶC** đã giao cho đội mình làm leader —
xem Mục 15.10 CLAUDE.md) hoặc `commander` (toàn tỉnh).
`victim` gọi route này bị `403` (không có trong `@Roles`) — victim dùng `GET /api/sos/:id`
để xem SOS của chính mình.

**Query params**
| Tên | Bắt buộc | Ghi chú |
|---|---|---|
| `status` | optional | 1 hoặc nhiều status cách nhau bởi dấu phẩy, VD `status=pending,assigned`. Giá trị không hợp lệ bị lọc bỏ âm thầm (không lỗi). |

**200 OK** — tối đa 50 kết quả, sắp xếp mới nhất trước:
```json
{
  "success": true, "message": "OK",
  "data": [
    {
      "id": "uuid", "type": "flood", "status": "pending", "ward_code": "24823",
      "created_at": "...", "lat": 11.9465, "lng": 108.4419, "location_estimated": false,
      "victim_name": "Nguyễn Văn A", "victim_phone": "0901234567"
    }
  ]
}
```

### GET /api/sos/mine/active
Role: `victim`. Trả về SOS **chưa kết thúc** (khác `resolved`/`cancelled`/`false_alarm`) mới
nhất của chính người gọi, kèm `timeline` — cùng shape với `GET /api/sos/:id`. Dùng để
frontend khôi phục marker/thẻ theo dõi SOS sau khi F5 xoá sạch state RAM (`useSos.ts` —
trước đây không có cách hỏi lại vì `GET /api/sos` chặn role `victim`, còn `GET /api/sos/:id`
cần biết trước `id`, đúng cái bị mất lúc reload).

**200 OK — có SOS đang hoạt động**: shape giống hệt `GET /api/sos/:id`.
**200 OK — không có SOS nào đang hoạt động**: `{ "success": true, "data": null, "message": "Không có SOS nào đang hoạt động" }`
(xem ngoại lệ `data:null` ở Mục 0).

### GET /api/sos/mine/history
Role: `victim`. **F-UI-02** — lịch sử SOS của **chính người gọi**, mọi trạng thái (kể cả đã huỷ/
hoàn tất — khác `mine/active`), mới nhất trước.

Query (đều tuỳ chọn): `page` (số nguyên ≥ 1, mặc định 1), `limit` (1–50, mặc định 10). Sai → `400`.

Response `200`:
```json
{
  "success": true,
  "data": {
    "items": [
      {
        "id": "uuid", "type": "flood", "status": "resolved", "description": "...",
        "image_url": "/api/sos/<id>/image", "location_estimated": false,
        "created_at": "...", "resolved_at": "...", "lat": 11.94, "lng": 108.44,
        "team_name": "Đội cứu hộ Xuân Hương 2"
      }
    ],
    "total": 7, "page": 1, "limit": 10
  },
  "message": "OK"
}
```
Cố ý **không** trả tên/SĐT (chính người gọi) và **không** trả toạ độ hiện tại của đội (SOS đã
xong thì đội đang làm việc khác). Timeline từng SOS: `GET /api/sos/:id`.

### POST /api/sos/:id/image
Role: `victim` (chủ SOS). **F-SOS-06 — gửi SAU khi `POST /api/sos` thành công**, để ảnh chậm/lỗi
không bao giờ làm chậm hay làm hỏng tín hiệu cứu hộ (CLAUDE.md Mục 15.21).

`multipart/form-data`, 1 field `image`: JPEG/PNG/WebP, tối đa **2 MB**. Loại ảnh được nhận diện
theo nội dung file (magic bytes), không theo mimetype/đuôi file client khai. Mỗi SOS 1 ảnh —
gửi lại thì thay ảnh cũ. Rate limit 10 lần/giờ/user.

Response `201`:
```json
{ "success": true, "data": { "imageUrl": "/api/sos/<id>/image" }, "message": "Đã đính kèm ảnh hiện trường" }
```
Lỗi: `400` (thiếu file, không phải ảnh, id không phải UUID, SOS đã kết thúc) · `403` (SOS của
người khác) · `404` (không có SOS) · `413` (ảnh > 2 MB). Sau khi thành công, `image_url` của SOS
= `/api/sos/<id>/image`.

### GET /api/sos/:id/image
Trả **file ảnh** (không bọc `{ success, data }`), `Content-Type` đúng loại ảnh,
`Cache-Control: private`. Quyền xem **y hệt** `GET /api/sos/:id` (victim chủ SOS; rescuer cùng
xã hoặc leader đội được giao; commander). `404` nếu SOS không có ảnh.
⚠️ Frontend phải tải bằng axios (`responseType: 'blob'`, có Bearer token) rồi hiện bằng object
URL — `<img src="/api/sos/...">` trực tiếp sẽ bị `401` vì thẻ img không gửi được token.

### GET /api/sos/:id
JWT bắt buộc, không giới hạn role trong decorator — nhưng service tự kiểm tra quyền:
`victim` chỉ xem được SOS của chính mình (`403` nếu không phải), `commander` xem được tất cả.
`rescuer` xem được nếu **cùng `wardCode`** (đi tuần khu vực) **HOẶC** SOS đã được giao cho
đội mà rescuer đó làm leader (`403` nếu cả hai đều không đúng) — từ 2026-09-11 (Mục 15.10):
phân công tự động/tay chọn đội gần nhất theo GPS (`findNearestTeams`), không theo ranh giới
xã, nên đội có thể được giao SOS ở xã khác `wardCode` của leader. `GET /api/sos` (role
rescuer/commander) áp cùng quy tắc OR này cho `rescuer`.

**200 OK**
```json
{
  "success": true, "message": "OK",
  "data": {
    "id": "uuid", "victim_id": "uuid", "type": "flood", "status": "assigned",
    "description": null, "image_url": null, "ward_code": "24823",
    "false_alarm_count": 0, "cancel_deadline": "...", "location_estimated": false,
    "created_at": "...", "updated_at": "...", "resolved_at": null,
    "lat": 11.9465, "lng": 108.4419,
    "assigned_team_id": "uuid", "team_name": "Đội cứu hộ Đà Lạt 1", "team_status": "busy",
    "team_leader_id": "uuid",
    "team_lat": 11.9618, "team_lng": 108.4412, // vị trí GPS gần nhất của đội được giao — null nếu chưa giao đội/đội chưa gửi GPS (CLAUDE.md Mục 15.11, Fix #2)
    "victim_name": "Nguyễn Văn A", "victim_phone": "0901234567",
    "timeline": [
      { "id": "uuid", "actor_id": "uuid", "action": "assigned", "note": null, "created_at": "..." }
    ]
  }
}
```

### GET /api/sos/:id/team-route
Role: `victim`, phải là chủ SOS (`403` nếu không phải, `404` nếu không có SOS). Đường bộ + thời gian đến của đội
cứu hộ được giao tới CHÍNH nạn nhân (kiểu Grab) — CLAUDE.md Mục 15.35. Frontend gọi trong lượt poll theo dõi 20
giây (`useSos.ts`) và NGAY khi SOS vừa được giao đội; vẽ lên bản đồ nạn nhân (`useLeafletMap.capNhatTuyenDoiToiNanNhan`).
Thêm vào vì `GET /api/routing/route` chỉ dành cho `rescuer`.

**200 OK — có tuyến**: shape `data` giống `GET /api/routing/route` nhưng là bản nhẹ — `instructions` luôn là `[]` (nạn
nhân không cần chỉ dẫn rẽ) và không có tuyến thay thế:
```json
{
  "success": true, "message": "OK",
  "data": {
    "distance_meters": 3100, "duration_seconds": 228,
    "geometry": [[11.9559, 108.4466], [11.9669, 108.4531]],   // [lat, lng]
    "instructions": [],
    "crosses_hazard": true,     // optional — chỉ khi đội buộc phải đi xuyên vùng cảnh báo chặn đường
    "hazards_crossed": [{ "id": "uuid", "type": "landslide", "radius_meters": 200 }]   // optional, đi kèm crosses_hazard
  }
}
```
**200 OK — chưa có tuyến để vẽ**: `{ "success": true, "data": null, "message": "Chưa có tuyến đường của đội cứu hộ" }`
(ngoại lệ `data:null` như `mine/active`, xem Mục 0). Xảy ra khi SOS chưa giao đội (`pending`), đội chưa gửi GPS lần nào,
đội đã tới nơi (`arrived`) hoặc SOS đã kết thúc, hoặc OpenRouteService lỗi/hết quota/mất mạng — backend nuốt lỗi vì đây
chỉ là thông tin phụ, không được làm hỏng màn theo dõi SOS (vẫn còn trạng thái + chấm vị trí đội).

Backend cache kết quả thành công trong RAM 25 giây theo SOS + phương tiện của đội (đội đổi phương tiện thì tính lại ngay, không trả
tuyến cũ; nên số liệu có thể trễ ~25 giây + chu kỳ gửi GPS 30 giây của đội; lần lỗi không được cache). Mỗi lượt không cache tốn 1 lượt OpenRouteService (2 lượt khi bị cảnh báo chặn).

### PATCH /api/sos/:id/cancel
Role: `victim`, phải là chủ SOS (`403` nếu không phải).

**Body**
```json
{ "reason": "mistake" }   // bắt buộc, enum: mistake | resolved_myself | other
```

**200 OK**
```json
{ "success": true, "message": "Đã hủy SOS", "data": { "sosId": "uuid", "status": "cancelled", "penaltyApplied": false, "accountFlagged": false } }
```
`penaltyApplied = true` nếu hủy **sau** `cancel_deadline` (3 phút kể từ lúc tạo) — khi đó
`sos_requests.false_alarm_count` (+1) và `users.late_cancel_count` (+1) đều tăng, `accountFlagged`
lên `true` khi `late_cancel_count` đạt ngưỡng 3 (`users.is_flagged`). Lỗi `400` nếu SOS đã ở
trạng thái kết thúc (`resolved`/`cancelled`/`false_alarm`). Message trả về đổi thành
`"Đã hủy SOS. Cảnh báo: tài khoản đã huỷ trễ nhiều lần và bị đánh dấu."` khi `accountFlagged`.

### PATCH /api/sos/:id/triage
Role: `victim`, phải là chủ SOS (`403` nếu không). 10 lần/giờ. Câu hỏi nhanh để xếp **mức độ khẩn cấp**
(CLAUDE.md Mục 15.37, bảng câu hỏi + cách tính: `docs/phan-loai-muc-do-sos.md`). Gửi SAU `POST /api/sos` — không bao
giờ làm chậm việc gửi SOS.

**Body**
```json
{
  "fireLocation": "forest",   // CHỈ cho SOS loại fire: building | forest. Loại khác gửi → 400
  "items": ["mac_ket"],        // mã câu đã chọn (≤ 20, mỗi mã ≤ 40 ký tự); mảng rỗng = không câu nào đúng.
                                // Mã lạ / không thuộc nhóm câu hỏi của loại SOS đó → 400
  "peopleCount": 2             // optional, số nguyên 1..500; ≥ 3 người thì cấp +1
}
```
Danh mục mã câu hỏi: `backend/src/sos/triage/sos-triage.ts` (frontend có bản sao `constants/sosPhanLoai.ts`, test
khoá hai bên trùng khít). Cấp = cấp cao nhất trong các câu có cấp đã chọn (không chọn câu nào → cấp mặc định theo
loại), cộng 1 cho mỗi câu “làm nặng thêm” và khi ≥ 3 người, tối đa 4.

**200 OK**
```json
{ "success": true, "message": "Đã ghi nhận thông tin tình huống",
  "data": { "sosId": "uuid", "severity": 4, "severitySource": "triage", "peopleCount": 2 } }
```
Gửi lại được (ghi đè câu trả lời cũ). Nếu điều phối đã chỉnh cấp (`severitySource = commander`) thì câu trả lời
vẫn được lưu nhưng **cấp giữ nguyên**. SOS đã kết thúc → `400`. Ghi `sos_timeline` action `triage`, phát socket
`sos:severity-updated`.

### PATCH /api/sos/:id/severity
Role: `commander`. Điều phối chốt mức độ sau khi gọi xác minh.

**Body**
```json
{ "severity": 2, "note": "Đã gọi, đám cháy nhỏ" }   // severity: số nguyên 1|2|3|4; note optional ≤ 200 ký tự
```
**200 OK** — `data` cùng dạng `/triage`, `severitySource: "commander"`. SOS đã kết thúc → `400`. Ghi `sos_timeline`
action `severity_changed` (`note`: “Điều phối chỉnh mức độ: cấp X → cấp Y. Lý do: …”), phát `sos:severity-updated`.

**Các field mức độ trong response SOS** (`GET /api/sos`, `/:id`, `/mine/active`, `POST /api/sos`): `severity` (1–4; SOS
tạo trước `gis/15` và backend cũ có thể `null`/thiếu → frontend lấy cấp mặc định theo loại), `severity_source`
(`default` | `triage` | `commander`), `people_count`; chi tiết (`/:id`, `/mine/active`) thêm `triage_answers`
(`{ fireLocation?, items, peopleCount?, answeredAt }` hoặc `null`). `sos:new` mang `severity`.

### PATCH /api/sos/:id/assign
Role: `commander`.

**Body**
```json
{ "teamId": "uuid" }   // bắt buộc, UUID hợp lệ
```

**200 OK**
```json
{
  "success": true, "message": "Đã phân công đội cứu hộ",
  "data": { "sosId": "uuid", "teamId": "uuid", "status": "assigned", "wardCode": "24823", "updatedAt": "..." }
}
```
⚠️ Field trong `data` ở đây là **camelCase** (khác `create`/`findAll` là snake_case).
Lỗi `400` nếu SOS không ở trạng thái `pending`, hoặc đội cứu hộ không `available`.
Lỗi `404` nếu `sosId`/`teamId` không tồn tại.
Emit Socket.io `sos:updated` vào room `sos:{sosId}` + `ward:{wardCode}`.

### PATCH /api/sos/:id/reassign
Role: `commander`. Đổi đội cho SOS đã giao mà đội cũ **chưa tới hiện trường** (CLAUDE.md 15.40).
```json
{ "teamId": "uuid-doi-moi", "reason": "Đường bị sạt lở chặn" }
```
`reason` tuỳ chọn, ≤ 300 ký tự, ghi vào timeline (`action: "reassigned"`).

**200 OK**
```json
{ "success": true, "message": "Đã đổi đội cứu hộ",
  "data": { "sosId": "uuid", "teamId": "uuid-doi-moi", "previousTeamId": "uuid-doi-cu",
            "status": "assigned", "wardCode": "24781", "updatedAt": "2026-12-16T05:00:00.000Z" } }
```
SOS về `assigned` cho đội mới; đội mới `busy`; đội cũ `available` nếu không còn SOS nào khác. Phát `sos:updated` kèm
`previousTeamId` (tới cả phòng `team:{đội cũ}`), Web Push cho trưởng đội mới.

Lỗi: `400` id/teamId không phải UUID, lý do quá dài, SOS không ở `assigned`/`in_progress`, chọn lại đội đang giao, đội mới
không `available`; `403` không phải commander; `404` không có SOS/đội; `409` SOS vừa đổi ở nơi khác (2 người đổi cùng lúc,
đội cũ vừa báo đã tới) — tải lại rồi thử lại.

### PATCH /api/sos/:id/status
Role: `rescuer`, và phải là **leader của đội đang được assign** SOS đó (`403` nếu không
phải, kể cả nếu SOS chưa có đội nào được assign).

**Body**
```json
{ "status": "in_progress", "note": "..." }  // status bắt buộc, enum: in_progress|arrived|resolved. note optional
```

Thứ tự chuyển trạng thái **duy nhất hợp lệ**: `assigned → in_progress → arrived → resolved`.
Gửi sai thứ tự (VD nhảy cóc `assigned → resolved`) → `400`
(`"Không thể chuyển trạng thái từ 'assigned' sang 'resolved'"`).
Khi chuyển sang `resolved`, backend tự set `resolved_at` và đưa đội cứu hộ về `status='available'`.

**200 OK**
```json
{ "success": true, "message": "Đã cập nhật tiến độ", "data": { "sosId": "uuid", "status": "in_progress", "updatedAt": "..." } }
```

---

## 3. GIS + Routing + Hazards 🔒 — `/api/gis/*` role `commander`, `/api/routing/route` role
`rescuer`, `/api/hazards*` xem được mọi role, sửa role `commander` (CLAUDE.md Mục 15.14)

### GET /api/gis/nearest-teams
Tìm đội cứu hộ `available` gần một toạ độ (PostGIS `ST_DWithin` + `ST_Distance`).

**Query params**
| Tên | Bắt buộc | Ghi chú |
|---|---|---|
| `lat` | ✅ | -90..90 |
| `lng` | ✅ | -180..180 |
| `radiusMeters` | optional | mặc định 10000 nếu bỏ trống ở query string, tối thiểu 1 |
| `limit` | optional | mặc định 5, 1..50 |

**200 OK**
```json
{
  "success": true, "message": "OK",
  "data": [
    {
      "id": "uuid", "name": "Đội cứu hộ Đà Lạt 1", "status": "available",
      "specialties": ["flood", "medical"],
      "lat": 11.9465, "lng": 108.4419,
      "distance_meters": 1234, "eta_minutes": 2,
      "vehicle": "car",
      "leader_name": "Trần Văn B", "leader_phone": "0901234567"
    }
  ]
}
```
`eta_minutes` là ước tính thô theo đường CHIM BAY, không phải routing thật; tính theo `vehicle` của từng đội (ô tô 40, xe máy 35,
đi bộ 5, xuồng 15 km/h — `ROUTE_PROFILE_SPEED_KMH`; đội chưa có phương tiện tính như ô tô). `distance_meters`/`eta_minutes` là SỐ (không còn là
chuỗi của driver pg). Sự kiện socket `team:location-updated` có `estimatedArrival` tính cùng công thức, theo phương tiện của đội.
`vehicle` (`car` | `motorcycle` | `foot` | `boat`, CLAUDE.md Mục 15.44, 15.46) là phương tiện đội đã đăng ký — để biết đội
đi bằng gì; chọn đội tự động dùng đúng giá trị này khi tính thời gian đi thật.

### GET /api/gis/sos-heatmap
Tổng hợp số lượng SOS theo vị trí + xã/phường trong khoảng thời gian.

**Query params**
| Tên | Bắt buộc | Ghi chú |
|---|---|---|
| `from` | ✅ | ISO 8601, VD `2026-08-01T00:00:00.000Z` |
| `to` | ✅ | ISO 8601 |

**200 OK**
```json
{
  "success": true, "message": "OK",
  "data": [ { "lat": 11.9465, "lng": 108.4419, "ward_code": "24823", "incident_count": 7 } ]
}
```
Sắp xếp `incident_count` giảm dần.

### GET /api/geocode/reverse?lat=&lng=
Role: `commander`. Tên đường gần toạ độ (thẻ SOS, ghim đặt cảnh báo) — backend gọi Nominatim,
cache chung theo toạ độ làm tròn 4 chữ số (~11 m), hàng đợi 1 lượt/1,1 giây cho cả server
(CLAUDE.md 15.32). Frontend KHÔNG gọi thẳng Nominatim.
```json
{ "success": true, "data": { "tenDuong": "12 Đường Trần Hưng Đạo" }, "message": "OK" }
```
`tenDuong`: tên đường (kèm số nhà nếu có), `"Gần <thôn/khu phố>"` khi không có đường, hoặc
`null` khi không tra được gì. Lỗi: `400` lat/lng sai hoặc **ngoài tỉnh Lâm Đồng**, `403` không
phải commander, `503` Nominatim lỗi/hàng đợi đầy (không cache — gọi lại sau được).

### GET /api/geocode/search?q=
Role: `victim`, `rescuer`, `commander`; 20 lượt/phút/người. Tìm địa điểm theo tên — DỰ PHÒNG cho ô
"Tìm địa điểm" trên `/map` khi file trên máy (`/data/lamdong-places.json`) không có kết quả
(CLAUDE.md 15.39). Backend gọi OpenRouteService Pelias (cùng `ORS_API_KEY` với tìm đường), khoanh
trong khung tỉnh, rồi LỌC BỎ kết quả không nằm trong xã/phường nào (PostGIS `wards`) — Pelias trả
cả nơi ngoài tỉnh cùng tên. Cache 24 giờ theo chuỗi tìm (chữ thường).
```json
{ "success": true, "data": [{ "ten": "Thác Datanla", "lat": 11.898659, "lng": 108.449481, "maXa": "24781" }], "message": "OK" }
```
Tối đa 5 kết quả; `[]` khi không có. Lỗi: `400` `q` thiếu / < 2 / > 100 ký tự, `401` chưa đăng nhập,
`503` thiếu `ORS_API_KEY` hoặc ORS lỗi (không cache).

### GET /api/routing/route
Role: `rescuer`. Tuyến đường bộ THẬT từ vị trí rescuer tới nạn nhân — gọi OpenRouteService
(dựa trên OSM, free tier, CLAUDE.md Mục 15.13), không phải Google Maps.

**Query params**
| Tên | Bắt buộc | Ghi chú |
|---|---|---|
| `fromLat` | ✅ | -90..90 — vị trí rescuer |
| `fromLng` | ✅ | -180..180 |
| `toLat` | ✅ | -90..90 — vị trí nạn nhân |
| `toLng` | ✅ | -180..180 |
| `profile` | ❌ | Phương tiện: `car` (ô tô, mặc định) \| `motorcycle` (xe máy — **xấp xỉ**) \| `foot` (đi bộ) \| `boat` (xuồng/ca nô — đường thuỷ). Giá trị khác → `400`. Xem "Phương tiện" bên dưới |

**200 OK**
```json
{
  "success": true, "message": "OK",
  "data": {
    "distance_meters": 1626,
    "duration_seconds": 145,
    "profile": "car",            // phương tiện tuyến được tính cho
    "profile_approximate": true, // optional — xe máy chưa có Valhalla, và MỌI tuyến "boat": chỉ là ước tính
    "access_start_meters": 520,  // optional — CHỈ "boat": quãng đưa xuồng ra mặt nước (không nằm trong geometry)
    "access_end_meters": 780,    // optional — CHỈ "boat": quãng từ chỗ cập bờ tới nạn nhân
    "geometry": [[11.94, 108.44], [11.941, 108.441]],
    "instructions": [{ "text": "Rẽ phải vào Trần Phú", "distance_meters": 500 }],
    "crosses_hazard": true,   // optional — CHỈ có khi không có đường nào tránh được vùng cảnh báo chặn đường (xem dưới)
    "hazards_crossed": [{ "id": "uuid", "type": "landslide", "radius_meters": 200 }]   // optional, đi kèm crosses_hazard
  }
}
```
`geometry` là mảng `[lat, lng]` (đã đảo từ GeoJSON `[lng, lat]` của OpenRouteService — dùng
thẳng cho Leaflet).

**400 Bad Request** — `fromLat/fromLng` hoặc `toLat/toLng` nằm ngoài ranh giới tỉnh Lâm Đồng
(kiểm tra bằng `ST_Contains` trên `wards.boundary` — hợp của 123 xã/phường, không có
bảng/file ranh giới tỉnh riêng). Kiểm tra này chạy TRƯỚC khi gọi OpenRouteService, đỡ tốn
quota free tier cho toạ độ chắc chắn sai (demo, lỗi client...).

**503 Service Unavailable** — thiếu `ORS_API_KEY`, OpenRouteService lỗi/timeout/hết quota,
hoặc không tìm được tuyến đường. **Đây là trạng thái BÌNH THƯỜNG**, không phải
lỗi hệ thống — frontend tự lùi về đường chim bay (`utils/geo.ts`), không hiện toast (xem
`routingService.ts`/`http.ts` cờ `khongHienToastLoi`). Cả lỗi 400 lẫn 503 đều bị nuốt ở
`routingService.ts` phía frontend — không phân biệt 2 trạng thái này, cùng lùi về chim bay.

Khi có cảnh báo đỏ (`blocked`) đang active (xem `/api/hazards` bên dưới), request gửi ORS kèm
thêm `options.avoid_polygons` (MultiPolygon, buffer PostGIS quanh mỗi cảnh báo theo bán kính
mét thật) — thuật toán tự tránh vùng đó (đã xác nhận với ORS thật, CLAUDE.md Mục 15.14). Cảnh báo
vàng (`caution`) không vào `avoid_polygons`.

**Không có đường nào tránh được vùng cảnh báo (từ 2026-12-10, CLAUDE.md Mục 15.35).** `avoid_polygons`
là ràng buộc CỨNG: nếu các vùng chặn cắt hết lối ra/vào của điểm đầu hoặc điểm cuối, ORS trả `404` mã
`2009` "Route could not be found". Trước đây backend gộp lỗi này vào `503` nên màn hình rescuer chỉ còn
đường chim bay nét đứt. Nay backend thử lại MỘT lần KHÔNG né vùng cảnh báo rồi trả tuyến đó kèm
`crosses_hazard: true` + `hazards_crossed` (các cảnh báo đỏ mà đường đi cắt vào, tra bằng PostGIS
`ST_DWithin` theo bán kính từng cảnh báo; có thể rỗng nếu tra DB lỗi). Frontend vẽ cam nét đứt thay vì
xanh liền, không vẽ tuyến thay thế (cũng không né vùng đó) và ghi rõ "xuyên vùng cảnh báo" ở chú thích bản
đồ + thẻ nhiệm vụ. `503` giờ chỉ còn khi chính lần thử không né cũng không có tuyến.

**Phương tiện (`profile`, từ 2026-12-20, CLAUDE.md Mục 15.43).** Tên `car`/`motorcycle`/`foot`/`boat` là tên phía app, backend
tự đổi sang profile OpenRouteService từ một bảng cố định (client không chọn được tên profile ORS):
`car` → `driving-car`; `foot` → `foot-walking`; `motorcycle` → `driving-car` kèm `options.avoid_features: ["highways"]`
(ORS không có profile xe máy; xấp xỉ = đường ô tô tránh cao tốc, nên có thể bỏ sót lối nhỏ xe máy đi được và thời gian tính theo
tốc độ ô tô — vì vậy response có `profile_approximate: true`). Vùng cảnh báo đỏ áp dụng cho cả 3 phương tiện đường bộ. Chọn đội tự động và
`GET /api/sos/:id/team-route` giờ tính theo phương tiện ĐỘI đã đăng ký (`PATCH /api/rescue-teams/:id/vehicle`, Mục 4).

**Xe máy đúng nghĩa qua Valhalla (từ 2026-12-20, CLAUDE.md Mục 15.44).** Khi `VALHALLA_ROUTE_URL` được cấu hình, tuyến
`motorcycle` tính bằng Valhalla (`costing: motorcycle`, theo thẻ truy cập OSM — VD cao tốc gắn `motorcycle=no` bị tránh) và
response KHÔNG có `profile_approximate`; vùng cảnh báo đỏ truyền qua `exclude_polygons`. Chưa cấu hình, hoặc Valhalla lỗi/hết hạn
mức → tự lùi về ORS như mô tả trên (kèm `profile_approximate: true`). Valhalla không có tiếng Việt, nên `instructions[].text`
của tuyến xe máy do backend tự sinh theo loại bước rẽ (VD "Rẽ phải vào Đường Vòng").
Máy chủ Stadia giới hạn TỔNG CHU VI các vùng né ≤ 10 km: backend chỉ gửi các vùng gần tuyến nhất trong hạn mức, rồi tự kiểm
tuyến trả về có cắt vùng nào đã bỏ ra không (có thì gọi lại kèm vùng đó; vẫn không được thì lùi về ORS).

**Phà không phải đường bộ (từ 2026-12-24).** Tuyến `car`/`motorcycle`/`foot` không đi phà: ORS nhận thêm
`options.avoid_features: ["ferries"]`, tuyến Valhalla có `has_ferry` bị coi là không có đường (VD Phan Thiết → đảo Phú Quý → `503`).

**Đường thuỷ `boat` (từ 2026-12-24, CLAUDE.md Mục 15.46).** Backend tự tìm đường (A*) trên dữ liệu sông, hồ, biển đóng gói sẵn —
không gọi dịch vụ ngoài, không cần `ORS_API_KEY`. Khác đường bộ:
- `geometry` chỉ là phần trên mặt nước; `distance_meters`/`duration_seconds` ĐÃ gồm hai quãng `access_*_meters` (đường chim bay).
- Không kiểm ranh giới tỉnh (nạn nhân có thể ở ngoài khơi) và không né cảnh báo chặn đường bộ → không bao giờ có `crosses_hazard`.
- Không có tuyến thay thế; luôn có `profile_approximate: true` (bản đồ không biết mực nước, dòng chảy, ghềnh đá, cầu thấp).
- `503` khi một đầu cách mặt nước > 2 km, hoặc hai mặt nước không thông nhau (đập, thác). KHÔNG lùi sang đường bộ.

### GET /api/hazards
Cảnh báo/chặn đường đang hoạt động (sạt lở, cây đổ, ngập lụt, nguy hiểm khác). Mọi role đã
đăng nhập gọi được — an toàn thực địa, không chỉ commander.

**200 OK**
```json
{
  "success": true, "message": "OK",
  "data": [
    {
      "id": "uuid", "type": "landslide", "description": "Sạt lở taluy dương",
      "lat": 11.9465, "lng": 108.4419, "radius_meters": 200,
      "severity": "blocked", "ward_code": "24781", "is_active": true,
      "created_at": "2026-09-25T00:00:00.000Z", "resolved_at": null
    }
  ]
}
```
`type` ∈ `landslide | fallen_tree | flood | danger | other`.

### GET /api/hazards/all
Role: `commander`. Giống trên nhưng gồm cả cảnh báo đã gỡ (`is_active: false`) — dùng cho màn
quản lý, không dùng để vẽ bản đồ (bản đồ chỉ nên vẽ `GET /api/hazards`).

### POST /api/hazards
Role: `commander`. Tạo cảnh báo mới.

**Body**
| Tên | Bắt buộc | Ghi chú |
|---|---|---|
| `type` | ✅ | 1 trong 5 giá trị ở trên |
| `description` | optional | tối đa 500 ký tự |
| `lat` | ✅ | -90..90 |
| `lng` | ✅ | -180..180 |
| `radiusMeters` | optional | mặc định 200, 10..5000 |
| `severity` | optional | `blocked` (ĐỎ, mặc định — chặn đường, tuyến đi né) \| `caution` (VÀNG — chỉ hiển thị, KHÔNG đổi tuyến) |

**201/200 OK** — trả object hazard vừa tạo (cùng shape `GET /api/hazards`). `ward_code` tự suy
ra qua trigger PostGIS (`ST_Contains`), không nhận từ client — null nếu toạ độ ngoài mọi
xã/phường (vẫn tạo được, chỉ không có ward_code). Phát socket `notification:system` (level
`warning`) tới `province:lamdong` + `ward:{code}` nếu có.

### Báo cáo cộng đồng (crowdsourcing) — `/api/hazard-reports` 🔒 (CLAUDE.md Mục 15.16, 15.17, 15.42)
Người dân/tình nguyện viên báo sạt lở, cây đổ... từ hiện trường; báo cáo ở trạng thái `pending` và
**KHÔNG hiện lên bản đồ chung, KHÔNG ảnh hưởng tuyến đường** cho tới khi commander duyệt. Commander
đang online được báo ngay qua socket (xem "Sự kiện socket" ngay dưới bảng).

| Route | Role | Ghi chú |
|---|---|---|
| `POST /hazard-reports` | mọi role đã đăng nhập | `multipart/form-data`: `type`, `lat`, `lng`, **`images` (4–8 file, mỗi file ≤ 2MB)** và **`photosMeta`** (chuỗi JSON, mảng đúng bằng số ảnh theo thứ tự, mỗi phần tử `{ capturedAt, headingDeg, lat, lng, accuracyM }`, các trường có thể `null`) **bắt buộc**; `description`, `accuracyMeters`, `locationEstimated` tuỳ chọn. Field `image` (1 ảnh) của phiên bản cũ **không còn được nhận** → 400. Rate limit 10/giờ/user. → 201 |
| `GET /hazard-reports/mine` | mọi role | 50 báo cáo mới nhất của chính mình, kèm trạng thái duyệt + ghi chú của quản trị viên |
| `GET /hazard-reports?status=&limit=&offset=` | commander | hàng đợi (`status=pending`, mặc định) hoặc lịch sử (`approved` \| `rejected`), mới nhất trước. `limit` 1..100 (mặc định 50), `offset` ≥ 0. Không bao giờ chứa dữ liệu ảnh, chỉ cờ `has_image` |
| `GET /hazard-reports/:id/photos/:position` | commander hoặc chính người gửi | stream ảnh thứ `position` (1..8; ngoài khoảng → 400) — `image/jpeg` \| `png` \| `webp`, `Cache-Control: private`, `X-Content-Type-Options: nosniff`; người khác 403, báo cáo/ảnh không tồn tại 404. Báo cáo cũ (trước migration 14) chỉ có ảnh 1 |
| `GET /hazard-reports/:id/image` | commander hoặc chính người gửi | giữ cho tương thích: = `photos/1` |
| `PATCH /hazard-reports/:id/approve` | commander | body `{ severity: "blocked" \| "caution", radiusMeters?, note? }` → tạo cảnh báo thật (`road_hazards`), gắn `hazard_id`, áp dụng luôn cho các báo cáo đã gộp. Data: `{ report, hazard, merged_count }` |
| `PATCH /hazard-reports/:id/reject` | commander | body `{ note? }`, áp dụng luôn cho các báo cáo đã gộp. Data: `{ report, merged_count }` |

**Lỗi của `POST /hazard-reports`**
- `400` — toạ độ nằm ngoài tỉnh Lâm Đồng; dưới 4 hoặc trên 8 ảnh; `photosMeta` không phải JSON mảng,
  số phần tử khác số ảnh, hoặc có trường lạ / `headingDeg` ngoài 0..359; file không phải JPEG/PNG/WebP (kiểm
  bằng magic bytes nên SVG/HTML giả danh ảnh bị chặn).
- `413` — một ảnh > 2MB.
- `409` — bạn đã có báo cáo **chờ duyệt** cùng loại trong bán kính 100 m (không cần báo lại); hoặc đã
  có 5 báo cáo chờ duyệt.
- `429` — quá 10 báo cáo/giờ.

**Ảnh "chụp trực tiếp, trên điện thoại, nhiều góc" là ràng buộc của UI, không phải của server.** Form
`/report` (`ChupNhieuGoc.vue`) chỉ dùng `getUserMedia` (không có ô chọn file), chỉ mở trên điện thoại/máy
tính bảng, bắt chụp ≥ 4 ảnh ở các hướng khác nhau (la bàn `DeviceOrientation` + GPS; ảnh trùng góc và trùng
chỗ bị chặn nút chụp). Ảnh được nén JPEG và bỏ EXIF trên trình duyệt. Server chỉ kiểm định dạng và **đối chiếu**
các `photosMeta` do client khai — mọi thông tin đó giả được nếu gọi thẳng API, nên kết quả chỉ là **cờ
tham khảo** cho commander, KHÔNG BAO GIỜ tự duyệt hay tự từ chối báo cáo.

**Xác minh (`verification`).** Mỗi báo cáo mới có `verification: { level: "ok" | "warn" | "risk" | null, flags[] }`
(`null` = báo cáo cũ chưa từng đối chiếu). Cờ: `heading_missing`, `views_not_distinct` (< 4 hướng/vị trí khác
nhau — hướng lệch ≥ 30° hoặc di chuyển ≥ 10 m), `gps_missing`, `gps_far_from_report` (ảnh chụp cách điểm báo
> 300 m), `time_missing`, `time_stale` (giờ chụp lệch giờ server > 30 phút), `time_spread` (các ảnh chụp cách nhau
> 10 phút), `desktop_device` (User-Agent không phải thiết bị di động; có thể giả), và 4 cờ **`risk`**:
`duplicate_photo` (2 ảnh trùng byte trong cùng báo cáo), `reused_photo` (ảnh từng được gửi ở báo cáo khác),
`ai_metadata` (metadata của file khai là ảnh AI hoặc ghi tên công cụ sinh ảnh), `ai_suspected` (bộ chấm điểm AI
cho xác suất ≥ ngưỡng `AI_IMAGE_DETECTOR_THRESHOLD`, mặc định 0.7). Có cờ `risk` → level `risk`; có cờ khác →
`warn`; không cờ → `ok`.

**Phát hiện ảnh do AI tạo** gồm 2 lớp: (1) quét metadata (IPTC `trainedAlgorithmicMedia`, tên công cụ AI,
tham số Stable Diffusion/ComfyUI trong JPEG/PNG/WebP) chạy ngay khi nhận; (2) cổng `AiImageDetector` gọi một dịch
vụ HTTP bên ngoài nếu cấu hình `AI_IMAGE_DETECTOR_URL` (xem `backend/.env.example`; dịch vụ nhận ảnh, trả
`{ "ai_probability": 0..1 }`), chạy **nền** sau khi trả 201 nên lỗi/chậm không làm mất báo cáo; điểm số ghi vào
`photos[].ai_score`. Chưa cấu hình → `ai_score = null`, nghĩa là **"chưa kiểm tra"**, không phải "ảnh thật". Lưu ý:
ứng dụng nén lại ảnh qua canvas nên EXIF/C2PA của ảnh gốc bị bỏ; lớp quét metadata chủ yếu có tác dụng với file
gửi thẳng vào API.

**Gộp báo cáo trùng.** Báo cáo mới **cùng `type`**, cách ≤ 100 m so với báo cáo **chờ duyệt cũ nhất**
(chưa bị gộp) sẽ tự gộp vào báo cáo đó: `duplicate_of` = id báo cáo chính, response có `merged: true`.
Hàng đợi chỉ hiện báo cáo chính; các báo cáo gộp nằm trong `duplicates[]`. Duyệt/từ chối báo cáo chính
áp dụng cho cả nhóm; duyệt/từ chối trực tiếp một báo cáo đã gộp → `409` ("hãy duyệt/từ chối báo cáo
chính"). Báo cáo đã xử lý rồi → `409` ("đã được xử lý trước đó", không sinh cảnh báo trùng). Báo cáo
"mồ côi" (gộp vào báo cáo chính nhưng báo cáo chính đã ở trạng thái khác, VD gửi đúng lúc báo cáo chính
vừa được duyệt) vẫn hiện thành mục riêng để không bị bỏ sót.

**Response**
- Báo cáo (snake_case): `id, type, description, lat, lng, accuracy_m, location_estimated, has_image,
  photo_count, status, ward_code, created_at, reviewed_at, review_note, hazard_id, duplicate_of`.
- `POST` (201) thêm: `merged` (boolean), `group_reporter_count` (số người khác nhau đã báo điểm này,
  tính cả mình), `nearby_hazard` (`{ id, type, severity, distance_m }` hoặc `null` — cảnh báo đang hoạt
  động đã phủ khu vực này, để báo cho người gửi biết).
- `GET /hazard-reports` (commander) thêm: `reporter_id, reporter_name, reporter_phone,
  reviewed_by_name, hazard_severity, hazard_is_active` (khi đã duyệt), `duplicate_count,
  reporter_count`, `nearby_hazard` (chỉ báo cáo chờ duyệt), **`verification`** (`{ level, flags[] }`), **`photos[]`**
  (mỗi phần tử: `position, heading_deg, captured_at, accuracy_m, ai_score, ai_signals[]` — KHÔNG có byte ảnh; tải
  từng ảnh bằng `GET /hazard-reports/:id/photos/:position`), `duplicates[]` (mỗi phần tử: `id,
  reporter_id, reporter_name, reporter_phone, description, accuracy_m, has_image, photo_count, verification,
  photos[], created_at`). Báo cáo cũ có `has_image` nhưng không có hàng ảnh nào thì `photos` gồm 1 phần tử tổng hợp
  (chỉ `position: 1`).

**Sự kiện socket** (kiểu dùng chung ở `shared/socket-events.types.ts`; chỉ phát vào room
`province:lamdong` = commander, người dân/rescuer KHÔNG nhận)

| Event | Payload (camelCase) | Khi nào |
|---|---|---|
| `hazard-report:new` | `{ reportId, mergedIntoReportId \| null, type, reporterName, wardCode \| null, reporterCount, createdAt }` | có báo cáo mới; khi bị gộp thì `mergedIntoReportId` = báo cáo chính (`reportId` vẫn là báo cáo mới) |
| `hazard-report:reviewed` | `{ reportId, status: "approved" \| "rejected", hazardId \| null, reviewerName, mergedCount, updatedAt }` | một commander vừa duyệt/từ chối (`reportId` = báo cáo chính) |

Dashboard chỉ nhận realtime khi đang mở (toast, tab nhấp nháy, `(N)` ở tiêu đề tab trình duyệt, tự làm
mới hàng đợi); ngoài Dashboard không có thông báo đẩy.

### PATCH /api/hazards/:id/resolve
Role: `commander`. Gỡ cảnh báo — soft (`is_active=false`, `resolved_at=NOW()`), không xoá hẳn
(giữ lịch sử audit). **404** nếu id không tồn tại. Phát `notification:system` (level `info`).

### GET /api/system/status
Role: `commander`. `data`: `node_env`, `uptime_seconds`, `database {ok, latency_ms}`,
`integrations {ors_configured, esms_configured, esms_brandname_configured}` (chỉ boolean —
KHÔNG bao giờ trả giá trị key/secret), `counts {users_by_role[{key,count}], flagged_users,
inactive_users, rescue_teams, active_hazards}`.

### GET /api/system/activity?limit=50
Role: `commander`. `limit` 1..200 (mặc định 50). Nhật ký gộp từ `sos_timeline` + `road_hazards`,
mới nhất trước: `[{ at, kind: "sos"|"hazard", action, actor_name|null, detail|null }]`.
`action` ∈ `created|assigned|in_progress|arrived|resolved|cancelled|hazard_created|hazard_resolved`.
`actor_name=null` ở `hazard_resolved` (bảng chưa lưu ai gỡ).

---

## 4. Rescue Teams (`/api/rescue-teams`) 🔒

### GET /api/rescue-teams
Role: `rescuer`, `commander`.

**200 OK**
```json
{
  "success": true, "message": "OK",
  "data": [
    {
      "id": "uuid", "name": "Đội cứu hộ Đà Lạt 1", "status": "available",
      "specialties": ["flood", "medical"], "ward_code": "24823",
      "lat": 11.9465, "lng": 108.4419,
      "vehicle": "car",
      "leader_id": "uuid", "leader_name": "Trần Văn B", "leader_phone": "0901234567",
      "updated_at": "2026-12-16T05:00:00.000Z",
      "active_sos_id": "uuid", "active_sos_type": "drowning", "active_sos_status": "in_progress"
    }
  ]
}
```
`lat`/`lng` có thể là `null` nếu đội chưa từng gửi vị trí (`current_location IS NULL`).
`active_sos_*` (CLAUDE.md 15.41): SOS chưa kết thúc mới nhất giao cho đội — cả 3 là `null` khi đội rảnh.
`updated_at` đổi cả khi đội gửi GPS lẫn khi đổi trạng thái. `vehicle`
(`car` | `motorcycle` | `foot` | `boat`, mặc định `car`) cần migration `gis/18-add-team-vehicle.sql` và
`gis/19-allow-boat-vehicle.sql` (giá trị `boat`) — **chạy migration TRƯỚC khi
triển khai backend mới**, nếu không các truy vấn đọc cột này lỗi 500.

### PATCH /api/rescue-teams/:id/location
Role: `rescuer`, phải là **leader** của đội đó (`403` nếu không phải, `404` nếu `id` không tồn tại).

**Body**: `{ "lat": 11.9465, "lng": 108.4419 }` — cả 2 bắt buộc, đúng range như SOS.

**200 OK**
```json
{ "success": true, "message": "Đã cập nhật vị trí", "data": { "teamId": "uuid", "wardCode": "24823", "lat": 11.9465, "lng": 108.4419, "updatedAt": "..." } }
```
Emit Socket.io `team:location-updated` vào `ward:{wardCode}` + `province:lamdong`.

> Cùng logic này còn dùng được qua Socket.io event `team:update-location` (xem Mục 5) —
> rescuer có thể chọn gọi REST hoặc emit socket, kết quả tương đương. CLAUDE.md gợi ý dùng
> socket để gửi GPS mỗi 30s (đỡ overhead HTTP), dùng REST cho các thao tác rời rạc.

### PATCH /api/rescue-teams/:id/vehicle
Role: `rescuer`, phải là **leader** của đội đó (`403` nếu không phải, `404` nếu `id` không tồn tại, `400` nếu `id` không phải
UUID). Lưu phương tiện của đội lên server để chọn đội tự động (`POST /api/sos`) và đường nạn nhân xem đội tới
(`GET /api/sos/:id/team-route`) tính đúng phương tiện thay vì mặc định ô tô — CLAUDE.md Mục 15.44.

**Body**: `{ "vehicle": "motorcycle" }` — enum `car | motorcycle | foot | boat` (`boat` cần `gis/19`); giá trị khác (hoặc có field lạ) → `400`.

**200 OK**
```json
{ "success": true, "message": "Đã cập nhật phương tiện", "data": { "teamId": "uuid", "vehicle": "motorcycle", "updatedAt": "..." } }
```
Frontend (`RescuerView.vue`) gọi khi rescuer đổi bộ chọn phương tiện; nhớ lựa chọn ở máy làm giá trị tạm, **giá trị trên server
thắng** khi tải lại trang.

### PATCH /api/rescue-teams/:id/status
Role: `rescuer`, phải là leader của đội đó.

**Body**: `{ "status": "available" }` — enum `available | busy | offline`.

**200 OK**
```json
{ "success": true, "message": "Đã cập nhật trạng thái", "data": { "teamId": "uuid", "status": "available", "updatedAt": "..." } }
```

---

## 4b. Thông báo đẩy (`/api/push`) 🔒 — mọi role đã đăng nhập (F-PWA-05)

Cần bảng `push_subscriptions` (`gis/13-create-push-subscriptions.sql`) và khoá VAPID trong
`backend/.env` (`VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`). Thiếu khoá → server vẫn
chạy, thông báo đẩy tắt, `GET /vapid-public-key` trả `503`.

### GET /api/push/vapid-public-key
**200 OK**: `data` = `{ "publicKey": "B..." }` (base64url). `503` khi chưa cấu hình VAPID.

### POST /api/push/subscriptions
**Body**: nguyên `PushSubscription.toJSON()` của trình duyệt —
`{ "endpoint": "https://...", "expirationTime": null, "keys": { "p256dh": "...", "auth": "..." } }`.
`endpoint` phải là `https`. Upsert theo `endpoint` và **gán lại `user_id` cho người đang gọi** (đổi
tài khoản trên cùng máy thì người trước không nhận tin nữa). **201**, `data: null`.

### DELETE /api/push/subscriptions
**Body**: `{ "endpoint": "https://..." }` (trong body, không phải query). Chỉ xoá đăng ký **của
chính người gọi**. **200**, `data: null`.

### Khi nào backend gửi
| Sự kiện | Người nhận | `url` mở khi bấm |
|---|---|---|
| SOS mới, không tự phân công được đội | mọi commander đang hoạt động | `/dashboard` |
| SOS được phân công (tự động hoặc commander) | trưởng đội được giao | `/rescuer` |
| SOS được phân công / đội tới nơi (`arrived`) / hoàn tất (`resolved`) | nạn nhân | `/map` |

Nội dung `{ title, body, url, tag }` (`tag = sos-<id>`: tin mới thay tin cũ cùng SOS). **Không**
chứa tên, số điện thoại hay toạ độ nạn nhân — tin đi qua dịch vụ push bên thứ 3 và hiện trên màn
hình khoá. Thiết bị trả `404/410` → backend tự xoá đăng ký. Lỗi gửi push không bao giờ làm hỏng
hay làm chậm luồng SOS.

---

## 5. Socket.IO — thông tin cần cho frontend (chi tiết event xem CLAUDE.md Mục 8)

Backend chỉ có **1 gateway**, chạy chung port với HTTP (`http://localhost:3000`, không
phải port riêng).

**Handshake bắt buộc** — `handleConnection()` verify JWT ngay khi connect, disconnect nếu
sai/thiếu:
```ts
io('http://localhost:3000', { auth: { token: accessToken } })
```
Token **không có tiền tố `Bearer `** trong `handshake.auth.token` (backend tự strip nếu có,
nhưng gửi token trần là chuẩn). Sai/thiếu token → server gọi `client.disconnect()` ngay,
không có error event nào bắn ra — phía frontend chỉ thấy `disconnect`.

Room được tự động join theo JWT payload, **frontend không tự `emit('join', ...)`**:
- `ward:{wardCode}` — nếu user có `wardCode`
- `province:lamdong` — nếu `role === 'commander'`

`sos:severity-updated` (CLAUDE.md Mục 15.37) — `{ sosId, severity, severitySource, peopleCount, wardCode, assignedTeamId?,
updatedAt }`, gửi cùng các phòng với `sos:updated`. Là event RIÊNG (không gộp vào `sos:updated`) vì các handler
`sos:updated` hiện toast “đổi trạng thái”.

Danh sách event + payload: dùng đúng `SOCKET_EVENTS` từ `shared/socket-events.types.ts`,
không tự định nghĩa lại tên event hay field (xem checklist tích hợp Phase 1/4 tại
`docs/frontend-integration-checklist.md`). Toàn bộ payload socket dùng **camelCase**
(khác với response REST của `POST /api/sos` là snake_case — xem cảnh báo ở Mục 2).

---

## 6. Chưa implement / khác với CLAUDE.md

- ~~`POST /api/auth/refresh` — không có route.~~ **Đã thêm 2026-09-18** (chỉ backend; frontend
  cố ý chưa dùng — xem ghi chú ở Mục 1).
- `GET /api/ranhgioi` (ranh giới xã/phường qua API) — không tồn tại và **sẽ không được thêm**;
  dùng file tĩnh `public/data/lamdong-wards.geojson` ở frontend (theo CLAUDE.md Mục 5).
- `GET /api/gis/sos-heatmap` — có route, có SQL, nhưng **không có nơi nào ở frontend gọi**
  (`DashboardView.vue` chưa vẽ heatmap); SQL đang `GROUP BY location` (toạ độ tuyệt đối)
  nên `incident_count` gần như luôn = 1 kể cả khi nối dây xong — xem CLAUDE.md Mục 15.6.
- 3 socket event client→server ở CLAUDE.md Mục 8 (`sos:victim-cancel`, `commander:assign-team`,
  `rescuer:update-status`) — không có `@SubscribeMessage` nào trong `sos.gateway.ts` khớp;
  chỉ `team:update-location` là thật. Frontend dùng REST cho 3 việc kia, đúng.

> Đã sửa khỏi danh sách này (từng ghi ở đây, nay đã implement — xem CLAUDE.md Mục 15.1/15.6):
> rate limiting (`@nestjs/throttler`, từ 2026-09-06), `false_alarm_count`/auto-flag tài khoản
> sau 3 lần huỷ trễ (từ 2026-09-06), tự động phân công đội gần nhất lúc tạo SOS (từ 2026-09-06).

---

*File này phải được cập nhật lại mỗi khi controller/DTO backend đổi — đọc code, không suy
đoán từ CLAUDE.md, vì CLAUDE.md mô tả spec dự kiến còn file này mô tả **những gì code thật
đang trả về**.*
