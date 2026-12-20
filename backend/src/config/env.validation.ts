import * as Joi from 'joi';

// Validate lúc ConfigModule.forRoot() boot (main.ts chưa kịp gọi app.listen()),
// KHÔNG đợi tới lúc có request đầu tiên mới getOrThrow() nổ lỗi (JWT_SECRET thiếu
// trước đây chỉ lộ ra khi user đầu tiên login/gọi SOS).
export const envValidationSchema = Joi.object({
  NODE_ENV: Joi.string()
    .valid('development', 'production', 'test')
    .default('development'),
  PORT: Joi.number().default(3000),
  FRONTEND_URL: Joi.string().uri().default('http://localhost:5173'),
  // Số tầng proxy trước app — Render: 1. Thiếu thì sau proxy mọi người dùng chung 1 IP và chung
  // 1 bucket rate limit (login 5/15 phút cho CẢ tỉnh). Xem common/http/trust-proxy.ts.
  TRUST_PROXY_HOPS: Joi.number().integer().min(0).max(5).default(0),

  DATABASE_URL: Joi.string()
    .uri({ scheme: ['postgres', 'postgresql'] })
    .required(),

  JWT_SECRET: Joi.string().min(16).required(),
  JWT_EXPIRES_IN: Joi.string().default('24h'),
  JWT_REFRESH_SECRET: Joi.string().min(16).required(),
  JWT_REFRESH_EXPIRES_IN: Joi.string().default('7d'),

  // eSMS: không bắt buộc — NotificationsService tự nuốt lỗi khi thiếu, SMS chỉ là
  // kênh dự phòng, không được chặn boot của cả server vì thiếu cấu hình SMS.
  ESMS_API_KEY: Joi.string().allow('').optional(),
  ESMS_SECRET_KEY: Joi.string().allow('').optional(),
  // 8 = đầu số cố định 10 số (không cần Brandname, mặc định), 2 = CSKH (cần Brandname đã đăng ký).
  ESMS_SMS_TYPE: Joi.string().valid('2', '8', '').optional(),
  ESMS_BRANDNAME: Joi.string().allow('').optional(),
  RESCUE_CENTER_PHONE: Joi.string().allow('').optional(),
  // Chạy thử: 'true' thì KHÔNG gửi SMS thật (NotificationsService chỉ ghi log). Chỉ nhận đúng
  // 'true'/'false'/rỗng — gõ nhầm 'yes'/'1' sẽ crash lúc boot thay vì âm thầm vẫn gửi SMS thật.
  SMS_DRY_RUN: Joi.string().valid('true', 'false', '').optional(),
  // true = gửi Sandbox=1: eSMS kiểm yêu cầu nhưng không gửi tin, không trừ tiền.
  ESMS_SANDBOX: Joi.string().valid('true', 'false', '').optional(),

  // OpenRouteService (CLAUDE.md Mục 15.13) — không bắt buộc, giống eSMS: RoutingService tự
  // trả 503 khi thiếu, không được chặn boot của cả server vì Quang có thể chưa đăng ký key.
  ORS_API_KEY: Joi.string().allow('').optional(),

  // Valhalla — chỉ để tính tuyến XE MÁY đúng nghĩa (CLAUDE.md Mục 15.44); ORS không có profile xe máy. Không bắt
  // buộc: để trống thì xe máy lùi về đường ô tô tránh cao tốc của ORS (ghi rõ "ước tính"). ROUTE_URL là URL đầy đủ
  // của action `route` (VD https://<máy-chủ>/route); chỉ nhận https vì key đi theo request. KEY (nếu máy chủ yêu
  // cầu) gửi qua tham số `api_key`.
  VALHALLA_ROUTE_URL: Joi.string()
    .uri({ scheme: ['https'] })
    .allow('')
    .optional(),
  VALHALLA_API_KEY: Joi.string().allow('').optional(),

  // Bộ phát hiện ảnh do AI tạo (hazard-reports/verification/ai-detection.ts) — không bắt buộc. Để
  // trống thì báo cáo chỉ được quét metadata, điểm AI hiện "chưa kiểm tra". URL là dịch vụ nhận
  // POST nguyên byte ảnh và trả { "ai_probability": 0..1 }. THRESHOLD: điểm ≥ ngưỡng thì gắn cờ
  // "nghi ảnh AI" cho quản trị viên (mặc định 0.7).
  AI_IMAGE_DETECTOR_URL: Joi.string()
    .uri({ scheme: ['http', 'https'] })
    .allow('')
    .optional(),
  AI_IMAGE_DETECTOR_KEY: Joi.string().allow('').optional(),
  AI_IMAGE_DETECTOR_THRESHOLD: Joi.number().min(0).max(1).allow('').optional(),

  // Proxy tile (TilesService) — User-Agent gửi lên openstreetmap.fr. Không bắt buộc.
  TILE_PROXY_USER_AGENT: Joi.string().allow('').optional(),
  GEOCODE_USER_AGENT: Joi.string().allow('').optional(),

  // Cloudflare Turnstile (CAPTCHA form đăng ký) — không bắt buộc: trống thì tắt CAPTCHA.
  TURNSTILE_SECRET_KEY: Joi.string().allow('').optional(),

  // Web Push (F-PWA-05) — không bắt buộc, giống ESMS: thiếu thì PushService tắt thông báo đẩy,
  // server vẫn khởi động. Tạo cặp khoá: npx web-push generate-vapid-keys
  VAPID_PUBLIC_KEY: Joi.string().allow('').optional(),
  VAPID_PRIVATE_KEY: Joi.string().allow('').optional(),
  // Bắt buộc dạng mailto: hoặc https: theo chuẩn VAPID (dịch vụ push dùng để liên hệ khi lạm dụng).
  VAPID_SUBJECT: Joi.string()
    .pattern(/^(mailto:|https:\/\/)/)
    .allow('')
    .optional(),
});
