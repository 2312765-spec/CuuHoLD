// Phát hiện ảnh do AI tạo — hai lớp độc lập, đều chỉ là TÍN HIỆU cho quản trị viên chứ không bao
// giờ tự từ chối ảnh:
//
//  1) scanAiMetadata(): đọc metadata nhúng trong file (XMP/EXIF/C2PA/chunk PNG) tìm dấu hiệu công cụ
//     tạo ảnh tự khai. Chính xác khi có (công cụ ghi rõ "trainedAlgorithmicMedia", "Midjourney",
//     tham số Stable Diffusion...), nhưng chỉ bắt được ảnh còn nguyên metadata — chụp lại màn hình,
//     nén lại hay xoá EXIF là mất. Ảnh chụp qua camera trong app cũng đã bị vẽ lại qua canvas (xoá
//     metadata) nên lớp này chủ yếu có tác dụng với file gửi thẳng vào API.
//  2) AiImageDetector: cổng cắm một mô hình/dịch vụ phân loại ảnh AI bên ngoài (cấu hình bằng
//     AI_IMAGE_DETECTOR_URL). Chưa cấu hình thì trả score=null ("chưa kiểm tra") — KHÔNG được suy ra
//     "ảnh sạch" từ việc không có điểm.
//
// ⚠️ Không có bộ phát hiện ảnh AI nào đáng tin tuyệt đối: ảnh mới từ công cụ mới thường qua mặt
// được, và ảnh thật bị nén mạnh đôi khi bị chấm oan. Vì thế mọi kết quả chỉ hiện dưới dạng cảnh báo.

import { Logger } from '@nestjs/common';
import axios from 'axios';
import type { AllowedImageMime } from '../../common/image-validation';
import { detectImageMime } from '../../common/image-validation';
import type { VerificationFlag } from './capture-set';

export type AiSignal =
  'iptc_ai_source' | 'ai_generator_name' | 'png_generation_params';

// Chỉ quét tối đa ngần này byte metadata mỗi ảnh — chặn file được dựng để làm chậm bộ quét.
const MAX_METADATA_BYTES = 1024 * 1024;

// Giá trị DigitalSourceType (IPTC) dành cho ảnh do AI tạo hoặc có phần do AI tạo. Cố ý KHÔNG tính
// "algorithmicMedia" (sinh bằng thuật toán không phải học máy) hay "digitalCapture" (chụp thật).
const IPTC_AI_SOURCE =
  /digitalsourcetype\/(?:trainedAlgorithmicMedia|compositeWithTrainedAlgorithmicMedia)/i;

// Tên công cụ tạo ảnh AI hay xuất hiện trong EXIF Software / XMP CreatorTool / claim_generator.
// Danh sách mang tính tham khảo, chưa đầy đủ. Ký tự giữa chữ DALL và E có thể là gạch nối, khoảng
// trắng, chấm hoặc dấu chấm giữa "·" (UTF-8 hai byte, đọc thành "Â·" khi giải mã latin1).
const AI_TOOL_PATTERNS: readonly RegExp[] = [
  /midjourney/i,
  /dall(?:[-\s.]|Â?·)?e\b/i,
  /stable[\s_-]?diffusion/i,
  /firefly/i,
  /leonardo\.ai/i,
  /ideogram/i,
  /novelai/i,
  /comfyui/i,
  /automatic1111/i,
  /invokeai/i,
];

// Chunk văn bản PNG mà các giao diện Stable Diffusion/ComfyUI ghi tham số sinh ảnh vào.
const PNG_PARAM_KEYWORDS = new Set([
  'parameters',
  'prompt',
  'workflow',
  'invokeai_metadata',
  'sd-metadata',
  'dream',
]);
const PNG_PARAM_CONTENT =
  /Steps:\s*\d|Sampler:|CFG scale:|"class_type"|positive_prompt|negative_prompt/i;

interface PngTextChunk {
  keyword: string;
  text: string;
}

interface ExtractedMetadata {
  text: string;
  pngText: PngTextChunk[];
}

function extractJpeg(buf: Buffer, out: ExtractedMetadata): void {
  let pos = 2;
  let budget = MAX_METADATA_BYTES;
  while (pos + 4 <= buf.length && budget > 0) {
    if (buf[pos] !== 0xff) return;
    const marker = buf[pos + 1];
    if (marker === 0xff) {
      pos += 1; // byte đệm
      continue;
    }
    // SOS: bắt đầu dữ liệu ảnh nén; EOI: hết file. Từ đây trở đi là điểm ảnh, không phải metadata.
    if (marker === 0xda || marker === 0xd9) return;
    // RSTn và TEM không có độ dài.
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      pos += 2;
      continue;
    }
    const length = buf.readUInt16BE(pos + 2);
    if (length < 2) return;
    const end = pos + 2 + length;
    if (end > buf.length) return; // đoạn bị cắt cụt
    // APP1 (EXIF/XMP), APP11 (JUMBF/C2PA), APP13 (IPTC/Photoshop), COM (chú thích).
    if (
      marker === 0xe1 ||
      marker === 0xeb ||
      marker === 0xed ||
      marker === 0xfe
    ) {
      const payload = buf.subarray(pos + 4, end);
      out.text += `${payload.toString('latin1')}\n`;
      budget -= payload.length;
    }
    pos = end;
  }
}

function extractPng(buf: Buffer, out: ExtractedMetadata): void {
  let pos = 8;
  let budget = MAX_METADATA_BYTES;
  while (pos + 8 <= buf.length && budget > 0) {
    const length = buf.readUInt32BE(pos);
    const type = buf.toString('ascii', pos + 4, pos + 8);
    const start = pos + 8;
    const end = start + length;
    if (end > buf.length) return; // chunk bị cắt cụt
    if (type === 'IDAT' || type === 'IEND') return; // hết phần metadata trước ảnh
    const data = buf.subarray(start, end);
    budget -= data.length;
    if (type === 'tEXt') {
      const nul = data.indexOf(0);
      if (nul > 0) {
        const keyword = data.toString('latin1', 0, nul);
        const text = data.toString('latin1', nul + 1);
        out.pngText.push({ keyword, text });
        out.text += `${keyword}\n${text}\n`;
      }
    } else if (type === 'iTXt') {
      // keyword\0 cờ-nén(1) phương-pháp(1) ngôn-ngữ\0 từ-dịch\0 văn-bản
      const nul = data.indexOf(0);
      if (nul > 0 && nul + 2 < data.length && data[nul + 1] === 0) {
        const keyword = data.toString('latin1', 0, nul);
        const langEnd = data.indexOf(0, nul + 3);
        const transEnd = langEnd >= 0 ? data.indexOf(0, langEnd + 1) : -1;
        if (transEnd >= 0) {
          const text = data.toString('utf8', transEnd + 1);
          out.pngText.push({ keyword, text });
          out.text += `${keyword}\n${text}\n`;
        }
      }
    } else if (type === 'eXIf' || type === 'caBX') {
      out.text += `${data.toString('latin1')}\n`;
    }
    pos = end + 4; // bỏ qua CRC
  }
}

function extractWebp(buf: Buffer, out: ExtractedMetadata): void {
  let pos = 12;
  let budget = MAX_METADATA_BYTES;
  while (pos + 8 <= buf.length && budget > 0) {
    const type = buf.toString('ascii', pos, pos + 4);
    const size = buf.readUInt32LE(pos + 4);
    const start = pos + 8;
    const end = start + size;
    if (end > buf.length) return;
    if (type === 'EXIF' || type === 'XMP ' || type === 'C2PA') {
      const data = buf.subarray(start, end);
      out.text += `${data.toString('latin1')}\n`;
      budget -= data.length;
    }
    pos = end + (size % 2); // chunk RIFF được đệm cho chẵn byte
  }
}

function extractMetadata(buf: Buffer): ExtractedMetadata {
  const out: ExtractedMetadata = { text: '', pngText: [] };
  try {
    const mime = detectImageMime(buf);
    if (mime === 'image/jpeg') extractJpeg(buf, out);
    else if (mime === 'image/png') extractPng(buf, out);
    else if (mime === 'image/webp') extractWebp(buf, out);
  } catch {
    // File dựng sai cấu trúc: coi như không có metadata, không để lỗi làm hỏng việc gửi báo cáo.
  }
  return out;
}

export function scanAiMetadata(buf: Buffer): AiSignal[] {
  const { text, pngText } = extractMetadata(buf);
  const signals = new Set<AiSignal>();
  if (IPTC_AI_SOURCE.test(text)) signals.add('iptc_ai_source');
  if (AI_TOOL_PATTERNS.some((p) => p.test(text)))
    signals.add('ai_generator_name');
  if (
    pngText.some(
      (c) =>
        PNG_PARAM_KEYWORDS.has(c.keyword.toLowerCase()) &&
        PNG_PARAM_CONTENT.test(c.text),
    )
  ) {
    signals.add('png_generation_params');
  }
  return [...signals];
}

export function aiFlagsFromMetadata(
  signals: readonly AiSignal[],
): VerificationFlag[] {
  return signals.length > 0 ? ['ai_metadata'] : [];
}

// Điểm null (chưa cấu hình / dịch vụ lỗi) bị bỏ qua: không có điểm không có nghĩa là ảnh sạch.
export function aiFlagsFromScores(
  scores: readonly (number | null)[],
  threshold: number,
): VerificationFlag[] {
  const known = scores.filter((s): s is number => s !== null);
  if (known.length === 0) return [];
  return Math.max(...known) >= threshold ? ['ai_suspected'] : [];
}

// ---------- Cổng cắm bộ phát hiện bên ngoài ----------

// Token DI cho ngưỡng điểm AI (số 0..1) — cấu hình bằng AI_IMAGE_DETECTOR_THRESHOLD.
export const AI_SCORE_THRESHOLD = Symbol('AI_SCORE_THRESHOLD');
export const DEFAULT_AI_SCORE_THRESHOLD = 0.7;

export interface DetectableImage {
  data: Buffer;
  mime: AllowedImageMime;
}

export interface AiDetectionResult {
  // Xác suất ảnh do AI tạo (0..1); null = chưa kiểm tra được.
  score: number | null;
  provider: string;
}

// Lớp trừu tượng làm token DI của NestJS.
export abstract class AiImageDetector {
  // false = chưa cấu hình: nơi gọi bỏ qua việc chấm điểm, không gửi ảnh đi đâu cả.
  abstract isEnabled(): boolean;
  abstract detect(image: DetectableImage): Promise<AiDetectionResult>;
}

export class NullAiImageDetector extends AiImageDetector {
  isEnabled(): boolean {
    return false;
  }

  detect(_image: DetectableImage): Promise<AiDetectionResult> {
    return Promise.resolve({ score: null, provider: 'none' });
  }
}

function parseScore(data: unknown): number | null {
  if (
    typeof data !== 'object' ||
    data === null ||
    !('ai_probability' in data)
  ) {
    return null;
  }
  const value = data.ai_probability;
  return typeof value === 'number' &&
    Number.isFinite(value) &&
    value >= 0 &&
    value <= 1
    ? value
    : null;
}

// Gọi một dịch vụ do nhóm tự dựng (hoặc bọc dịch vụ có sẵn): POST nguyên byte ảnh, phản hồi JSON
// { "ai_probability": 0..1 }. Dịch vụ lỗi/quá hạn → score null, không bao giờ ném lỗi.
export class HttpAiImageDetector extends AiImageDetector {
  private readonly logger = new Logger(HttpAiImageDetector.name);

  constructor(
    private readonly url: string,
    private readonly apiKey?: string,
    private readonly timeoutMs: number = 8000,
  ) {
    super();
  }

  isEnabled(): boolean {
    return true;
  }

  async detect(image: DetectableImage): Promise<AiDetectionResult> {
    try {
      const headers: Record<string, string> = { 'Content-Type': image.mime };
      if (this.apiKey) headers.Authorization = `Bearer ${this.apiKey}`;
      const res = await axios.post<unknown>(this.url, image.data, {
        headers,
        timeout: this.timeoutMs,
        maxBodyLength: Infinity,
      });
      return { score: parseScore(res.data), provider: 'http' };
    } catch (e) {
      // Chỉ ghi thông điệp lỗi: không ghi URL (có thể chứa khoá) lẫn nội dung ảnh.
      this.logger.warn(
        `Bộ phát hiện ảnh AI không phản hồi: ${e instanceof Error ? e.message : 'lỗi không rõ'}`,
      );
      return { score: null, provider: 'http' };
    }
  }
}
