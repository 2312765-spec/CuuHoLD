import type { ConfigService } from '@nestjs/config';
import {
  DEFAULT_AI_SCORE_THRESHOLD,
  HttpAiImageDetector,
  NullAiImageDetector,
} from './ai-detection';
import { createAiDetector, readAiThreshold } from './ai-config';

const config = (values: Record<string, unknown>): ConfigService =>
  ({ get: (key: string) => values[key] }) as unknown as ConfigService;

describe('createAiDetector', () => {
  it('chưa cấu hình URL → bộ phát hiện rỗng, không gửi ảnh đi đâu', () => {
    const d = createAiDetector(config({}));
    expect(d).toBeInstanceOf(NullAiImageDetector);
    expect(d.isEnabled()).toBe(false);
  });

  it('URL rỗng (để trống trong .env) cũng coi là chưa cấu hình', () => {
    expect(
      createAiDetector(config({ AI_IMAGE_DETECTOR_URL: '' })),
    ).toBeInstanceOf(NullAiImageDetector);
  });

  it('có URL → bộ phát hiện HTTP đã bật', () => {
    const d = createAiDetector(
      config({
        AI_IMAGE_DETECTOR_URL: 'https://detector.example/score',
        AI_IMAGE_DETECTOR_KEY: 'khoa',
      }),
    );
    expect(d).toBeInstanceOf(HttpAiImageDetector);
    expect(d.isEnabled()).toBe(true);
  });
});

describe('readAiThreshold', () => {
  it('không đặt hoặc để trống → mặc định 0.7', () => {
    expect(DEFAULT_AI_SCORE_THRESHOLD).toBe(0.7);
    expect(readAiThreshold(config({}))).toBe(0.7);
    expect(readAiThreshold(config({ AI_IMAGE_DETECTOR_THRESHOLD: '' }))).toBe(
      0.7,
    );
  });

  it('đọc được cả chuỗi lẫn số', () => {
    expect(
      readAiThreshold(config({ AI_IMAGE_DETECTOR_THRESHOLD: '0.85' })),
    ).toBe(0.85);
    expect(readAiThreshold(config({ AI_IMAGE_DETECTOR_THRESHOLD: 0.5 }))).toBe(
      0.5,
    );
  });

  it('giá trị hỏng hoặc ngoài 0..1 → rơi về mặc định (không để ngưỡng vô nghĩa)', () => {
    expect(
      readAiThreshold(config({ AI_IMAGE_DETECTOR_THRESHOLD: 'cao' })),
    ).toBe(0.7);
    expect(readAiThreshold(config({ AI_IMAGE_DETECTOR_THRESHOLD: '3' }))).toBe(
      0.7,
    );
  });
});
