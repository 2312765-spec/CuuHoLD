// Đọc cấu hình bộ phát hiện ảnh AI từ biến môi trường. Tách riêng khỏi module để test được.

import type { ConfigService } from '@nestjs/config';
import {
  AiImageDetector,
  DEFAULT_AI_SCORE_THRESHOLD,
  HttpAiImageDetector,
  NullAiImageDetector,
} from './ai-detection';

// Có AI_IMAGE_DETECTOR_URL thì dùng dịch vụ đó; không thì bộ rỗng (chỉ quét metadata, điểm AI
// hiện "chưa kiểm tra"). Không bao giờ gửi ảnh đi đâu khi chưa cấu hình.
export function createAiDetector(config: ConfigService): AiImageDetector {
  const url = config.get<string>('AI_IMAGE_DETECTOR_URL');
  if (!url) return new NullAiImageDetector();
  const key = config.get<string>('AI_IMAGE_DETECTOR_KEY');
  return new HttpAiImageDetector(url, key || undefined);
}

export function readAiThreshold(config: ConfigService): number {
  const raw = config.get<string | number>('AI_IMAGE_DETECTOR_THRESHOLD');
  if (raw === undefined || raw === '') return DEFAULT_AI_SCORE_THRESHOLD;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 && n <= 1
    ? n
    : DEFAULT_AI_SCORE_THRESHOLD;
}
