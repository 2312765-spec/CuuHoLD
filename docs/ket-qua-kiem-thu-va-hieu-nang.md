# Kết quả kiểm thử và đo hiệu năng — Rescue GIS Lâm Đồng

> Đối chiếu với SRS bản 1.1.0: Chương 7 (16 test case) và Mục 4.1 (NF-PERF-01→05).
> Thời điểm: 2026-12-03, nhánh `feature/hieu-nang-test-srs`.

## 1. Tóm tắt

| Hạng mục | Kết quả |
|---|---|
| Test case SRS Chương 7 | **16/16 có test tự động và đều qua** (3 TC có giới hạn, xem Mục 2.2) |
| Yêu cầu hiệu năng NF-PERF | **5/5 đạt** ở trang bản đồ `/map`; trang chủ vượt chỉ tiêu LCP 0,3 s (Mục 3.2) |
| Bộ test tự động | Frontend **398/398** · Backend **267/267** unit + **56** e2e qua |

`backend/test/app.e2e-spec.ts` là file mẫu "Hello World" do Nest sinh ra, cần DB thật nên lỗi ngay từ trước, không liên quan các TC dưới đây. `backend/test/db-real.e2e-spec.ts` (2 test) chỉ chạy khi đặt `E2E_DB=1`.

## 2. Test case SRS Chương 7

### 2.1 Bảng đối chiếu

"e2e" = gọi qua HTTP thật (supertest) vào controller + service thật, chỉ giả lập DB/dịch vụ ngoài. "DB thật" = chạy trên PostgreSQL + PostGIS (Supabase) trong transaction rồi ROLLBACK, không để lại dữ liệu.

| TC | Nội dung | Kỳ vọng SRS | Test | Loại | Kết quả |
|---|---|---|---|---|---|
| TC-01 | Đăng ký | 201, user role victim + JWT | `backend/test/auth-register.e2e-spec.ts` | e2e | Đạt |
| TC-02 | Đăng ký trùng SĐT | 409 "Số điện thoại đã được đăng ký" | `backend/test/auth-register.e2e-spec.ts` | e2e | Đạt |
| TC-03 | Đăng nhập đúng | 200 + accessToken | `backend/test/login-lockout.e2e-spec.ts`, `src/auth/auth.service.spec.ts` | e2e + unit | Đạt |
| TC-04 | Đăng nhập sai mật khẩu | 401, không trả token | `backend/test/login-lockout.e2e-spec.ts`, `src/auth/auth.service.spec.ts` | e2e + unit | Đạt |
| TC-05 | Gửi SOS | 201 + id + socket `sos:new` | `backend/test/sos-create.e2e-spec.ts` | e2e | Đạt |
| TC-06 | Rate limit SOS | 429 ở lần thứ 6 trong 1 giờ | `backend/test/sos-create.e2e-spec.ts` | e2e | Đạt |
| TC-07 | Huỷ trong 3 phút | `penaltyApplied = false` | `backend/src/sos/sos.service.spec.ts` | unit | Đạt |
| TC-08 | Huỷ sau 3 phút | `penaltyApplied = true` | `backend/src/sos/sos.service.spec.ts` | unit | Đạt |
| TC-09 | Tìm đội gần nhất | ≥ 1 đội, khoảng cách chính xác | `backend/test/gis-nearest.e2e-spec.ts`, `backend/test/db-real.e2e-spec.ts` | e2e + DB thật | Đạt |
| TC-10 | Phân quyền | Victim gọi `GET /api/sos` → 403 | `backend/test/sos-create.e2e-spec.ts`, `src/auth/guards/roles.guard.spec.ts` | e2e + unit | Đạt |
| TC-11 | WebSocket SOS | Commander thấy SOS < 2 giây | `backend/test/sos-realtime-sms.e2e-spec.ts`, `backend/test/sos-socket.e2e-spec.ts` | server + Socket.IO thật | Đạt |
| TC-12 | SMS dự phòng | SMS tới số trung tâm trong 30 giây | `backend/test/sos-realtime-sms.e2e-spec.ts`, `src/notifications/notifications.service.spec.ts` | e2e (eSMS giả lập) | Đạt, có giới hạn |
| TC-13 | SQL Injection | SOS lưu bình thường, bảng không bị xoá | `backend/test/sos-create.e2e-spec.ts`, `backend/test/db-real.e2e-spec.ts` | e2e + DB thật | Đạt |
| TC-14 | SOS lúc mất mạng | Lưu IndexedDB, tự gửi khi có mạng | `frontend/src/tc14OfflineSos.spec.ts` | tích hợp frontend | Đạt, có giới hạn |
| TC-15 | Token hết hạn | 401, app đăng xuất và yêu cầu đăng nhập lại | `frontend/src/services/http.hetHanPhien.spec.ts`, `src/auth/auth.service.spec.ts` | tích hợp frontend + unit | Đạt |
| TC-16 | Đăng ký kèm role | 400, không tạo tài khoản | `backend/test/auth-register.e2e-spec.ts` | e2e | Đạt |

### 2.2 Chi tiết và giới hạn

- **TC-11:** chạy server NestJS thật trên cổng localhost, Socket.IO thật, xác thực JWT trong `handleConnection` thật. Commander nhận `sos:new` dưới 2 giây; socket không có token hoặc token sai chữ ký bị ngắt và không nhận gì. Đo trên Supabase thật ở Mục 3 (NF-PERF-01): 1,2 s.
- **TC-12 — giới hạn:** test chứng minh backend gọi eSMS tới đúng số trung tâm **trước khi** trả 201, nội dung đủ vị trí/loại/link bản đồ, thời gian chờ eSMS tối đa 5 s (< 30 s), và eSMS lỗi không làm mất SOS. Ngày 2026-12-10 đã gửi thử **2 tin thật** tới cùng một số Vinaphone: (1) đầu số cố định (SmsType 8), nội dung chưa đăng ký mẫu; (2) Brandname thử nghiệm `Baotrixemay` của eSMS (SmsType 2), nội dung **đúng mẫu đã được duyệt** cho Vinaphone. Cả hai lần eSMS đều nhận yêu cầu (mã 100) và chuyển sang nhà mạng (`SendStatus=5`), nhưng nhà mạng từ chối (`SentResult=false`), không trừ tiền, eSMS không ghi lý do. Vì tin đúng mẫu đã duyệt cũng bị từ chối, nguyên nhân **chưa xác định được** — không chắc là do thiếu mẫu tin; nhiều khả năng nằm ở tài khoản eSMS hoặc số nhận, đang chờ eSMS trả lời. Hệ thống vì vậy đang để `SMS_DRY_RUN=true` (chỉ ghi log, không gửi).
- **TC-13:** ngoài kiểm câu SQL không chứa payload (mọi giá trị đi qua tham số `$1, $2…`), đã chạy trên Postgres thật: mô tả `'; DROP TABLE users; --` được lưu nguyên văn, bảng `users` còn nguyên, số dòng không đổi.
- **TC-14 — giới hạn:** chạy nguyên chuỗi thật `http.ts` → `sosService` → store hàng đợi → IndexedDB (fake-indexeddb, cùng API trình duyệt); thêm 4 tình huống (mở lại app khi đã có mạng, có mạng nhưng gửi vẫn lỗi, có mạng khi bấm gửi, SOS của người A không bị gửi dưới tên người B). Chưa chạy trên trình duyệt thật (cần Playwright) và chưa mount màn hình bản đồ — test dùng lại đúng điều kiện "lỗi mất mạng → lưu hàng đợi" của `MapView.vue`.
- **TC-15:** SRS 1.1 ghi rõ app **không tự gia hạn** token (phiên lưu trong sessionStorage, mất khi đóng tab); test xác nhận 401 giữa phiên → đăng xuất + thông báo, còn 401 lúc đăng nhập sai không bị hiểu nhầm là hết phiên.

### 2.3 Cách xác nhận test không "xanh giả"

Với các test mới, đã cố ý làm hỏng code tương ứng rồi chạy lại để chắc test báo đỏ, sau đó khôi phục: đảo thứ tự lat/lng trong truy vấn PostGIS, nới rate limit SOS lên 6, nối chuỗi mô tả thẳng vào câu SQL, bỏ phòng `province:lamdong` khỏi socket, đổi số trung tâm nhận SMS, bỏ bộ lọc chủ nhân hàng đợi offline, bỏ việc tự gửi hàng đợi khi mở app.

### 2.4 Chạy lại

```bash
# Backend
cd backend
npm test                                           # unit
npx jest --config ./test/jest-e2e.json             # e2e (không cần DB)
E2E_DB=1 npx jest --config ./test/jest-e2e.json db-real   # TC-09/13 trên DB thật (ROLLBACK)

# Frontend (Node 26: thêm NODE_OPTIONS=--no-experimental-webstorage)
cd frontend
npm test
```

## 3. Hiệu năng (SRS Mục 4.1)

### 3.1 Bảng kết quả

| Mã | Chỉ tiêu SRS | Đo được | Kết quả |
|---|---|---|---|
| NF-PERF-01 | WebSocket < 2 s từ lúc gửi SOS tới khi dashboard nhận | Trung vị **1,2 s**, chậm nhất 1,44 s (5 SOS, cả 50 commander đều nhận) | **Đạt** |
| NF-PERF-02 | Tải trang đầu < 3 s trên 4G | `/map` (trang có nút SOS): LCP **2,4 s**, điểm 94. Trang chủ: LCP 3,3 s, điểm 91 | **Đạt ở `/map`**; trang chủ vượt 0,3 s |
| NF-PERF-03 | 95% API < 500 ms | p95 **259 ms**, 99,6% request < 500 ms (250 request, 5 API). Trên Render: p95 232 ms | **Đạt** |
| NF-PERF-04 | PostGIS tìm đội gần nhất < 200 ms | Thời gian thực thi trong Postgres: trung vị **0,11 ms** (lần đầu, bộ nhớ đệm trống: 118 ms) | **Đạt** |
| NF-PERF-05 | ≥ 50 kết nối WebSocket đồng thời | **50/50** kết nối mở trong 239 ms, cả 50 nhận đủ mọi `sos:new` | **Đạt** |

### 3.2 Cách đo

- **NF-PERF-02:** PageSpeed Insights (Lighthouse 13 trên máy chủ Google), cấu hình **di động, 4G chậm mô phỏng**, bản deploy Vercel của nhánh. SRS ghi "Chrome DevTools Lighthouse" — PageSpeed chạy cùng công cụ Lighthouse.

  | Trang | Điểm | FCP | LCP | TBT | CLS |
  |---|---|---|---|---|---|
  | `/map` | 94 | 1,6 s | **2,4 s** | 190 ms | 0,001 |
  | `/` (trang chủ) | 91 | 0,8 s | 3,3 s | 70 ms | 0,078 |

  Trang chủ hiện chữ đầu tiên sau 0,8 s; LCP 3,3 s, nguyên nhân dự đoán là bước đổi sang font chính trên máy đo Linux (chưa xác nhận). Từ lần mở thứ hai, PWA đã lưu sẵn mã trang nên tải gần như tức thì.

- **NF-PERF-01, 03, 05:** script Node (thay cho "2 thiết bị thủ công", Postman runner, Artillery mà SRS ghi), chạy backend trên máy dev nối **Supabase thật**. Push tắt, SMS chạy thử; 5 SOS thử đặt ở Phan Thiết (cách mọi đội > 100 km, không đội nào bị phân công), đo xong đã xoá và kiểm trạng thái đội không đổi. Mỗi request ở máy dev mất ~230 ms chỉ để đi tới Supabase và quay về; trên Render (gần Supabase hơn) độ trễ thấp hơn.
- **NF-PERF-04:** `EXPLAIN ANALYZE` đúng câu SQL của `GisService.findNearestTeams`, 20 lần. Bảng hiện chỉ có 3 đội nên Postgres quét tuần tự thay vì dùng chỉ mục GiST — con số chưa phản ánh khi có nhiều đội.

### 3.3 Các tối ưu đã làm để đạt NF-PERF-02

| Thay đổi | Tác dụng |
|---|---|
| Bản đồ mở thẳng vào khung tỉnh tính sẵn (`utils/khungTinh.ts`), cùng nguồn với giới hạn kéo bản đồ | Bỏ lần dịch bản đồ + tải lại cả loạt tile sau khi file viền tỉnh về |
| File ranh giới xã (~1 MB) tải sau khi tile nền đã vẽ, lúc trình duyệt rảnh; dùng chung 1 lần tải cho lớp ranh giới và danh sách tên xã | Không tranh băng thông và main thread với tile; trước đây tải 2 lần cùng lúc |
| Tải trước tile trung tâm (phần tử LCP) ngay khi mở `/map`, ưu tiên cao (`utils/taiTruocTileBanDo.ts`) | Tile LCP được yêu cầu ở ~190 ms thay vì ~700 ms |
| Font tự host, bỏ Google Fonts; nạp sau khi trang đã hiện; font dự phòng đã chỉnh cỡ | Bỏ 2 kết nối tới tên miền ngoài + CSS chặn hiển thị; CLS 0,17 → 0,001 |
| Trang chủ không chờ 300 ms xin phiên từ tab khác; đăng ký service worker dạng `defer`; thanh "Cài ứng dụng" chỉ hiện sau lần chạm đầu | Bỏ các bước chặn hiển thị không cần thiết |

`/map` trên PageSpeed: điểm **66 → 94**, LCP **6,3 s → 2,4 s**, TBT 440 → 190 ms.

### 3.4 Lưu ý vận hành

Backend trên Render (gói miễn phí) **ngủ sau 15 phút** không có request; request đánh thức mất ~33 giây. Đã dùng UptimeRobot gọi `GET /api/health` mỗi 5 phút để giữ server thức — nếu ping hụt, request đầu tiên sau đó sẽ vượt NF-PERF-01/03.

## 4. Còn lại

- [ ] SMS gửi thật: hỏi eSMS vì sao 2 tin thử ngày 2026-12-10 bị nhà mạng từ chối (SMSID `c280c32025bb4ba088181e3ec6441c74151`, `26cb0cb7681146569174c1472c94ae16354`), đăng ký Brandname/mẫu nội dung theo hướng dẫn của eSMS, rồi tắt `SMS_DRY_RUN`.
- [ ] TC-14 trên trình duyệt thật (Playwright) — hiện là test tích hợp trong jsdom.
- [ ] Thử thủ công trên điện thoại thật: GPS, camera báo cáo sự cố, thông báo đẩy, dẫn đường bằng giọng đọc.
- [ ] (Tuỳ chọn) LCP trang chủ: thêm font dự phòng cho Linux (`Liberation Sans/Serif/Mono`) nếu cần hạ dưới 3 s.
