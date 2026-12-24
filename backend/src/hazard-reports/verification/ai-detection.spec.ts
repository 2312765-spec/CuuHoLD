import axios from 'axios';
import {
  HttpAiImageDetector,
  NullAiImageDetector,
  aiFlagsFromMetadata,
  aiFlagsFromScores,
  scanAiMetadata,
} from './ai-detection';

jest.mock('axios');

// Xem ghi chú ở routing.service.spec.ts: axios đã bị jest.mock() thay hẳn nên cast về shape phẳng.
const axiosMock = axios as unknown as {
  post: jest.Mock<Promise<unknown>, unknown[]>;
};

// ---------- Dựng file ảnh tổng hợp (chỉ đủ cấu trúc để bộ quét đọc metadata) ----------

function u16(n: number): Buffer {
  const b = Buffer.alloc(2);
  b.writeUInt16BE(n);
  return b;
}
function u32(n: number): Buffer {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(n);
  return b;
}

// JPEG: SOI + (các đoạn APPn/COM) + SOS + dữ liệu ảnh giả + EOI.
function jpeg(segments: { marker: number; payload: Buffer }[] = []): Buffer {
  const parts: Buffer[] = [Buffer.from([0xff, 0xd8])];
  for (const s of segments) {
    parts.push(
      Buffer.from([0xff, s.marker]),
      u16(s.payload.length + 2),
      s.payload,
    );
  }
  parts.push(
    Buffer.from([0xff, 0xda, 0x00, 0x02]),
    Buffer.from('dulieuanhgia'),
    Buffer.from([0xff, 0xd9]),
  );
  return Buffer.concat(parts);
}

const xmp = (body: string): Buffer =>
  Buffer.from(
    `http://ns.adobe.com/xap/1.0/\0<x:xmpmeta>${body}</x:xmpmeta>`,
    'utf8',
  );
const exifWith = (text: string): Buffer =>
  Buffer.concat([
    Buffer.from('Exif\0\0'),
    Buffer.from(`II*\0${text}\0`, 'latin1'),
  ]);

// PNG: chữ ký + IHDR + (các chunk tuỳ ý) + IDAT + IEND. CRC để 0 vì bộ quét không kiểm CRC.
function pngChunk(type: string, data: Buffer): Buffer {
  return Buffer.concat([
    u32(data.length),
    Buffer.from(type, 'ascii'),
    data,
    u32(0),
  ]);
}
function png(extra: Buffer[] = []): Buffer {
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', Buffer.alloc(13)),
    ...extra,
    pngChunk('IDAT', Buffer.from('dulieuanhgia')),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}
const pngText = (keyword: string, text: string): Buffer =>
  pngChunk(
    'tEXt',
    Buffer.concat([Buffer.from(keyword), Buffer.from([0]), Buffer.from(text)]),
  );

// WebP: RIFF + kích thước + 'WEBP' + các chunk (tên 4 ký tự + kích thước LE + dữ liệu, đệm chẵn).
function webp(chunks: { type: string; data: Buffer }[]): Buffer {
  const body = Buffer.concat(
    chunks.map((c) => {
      const size = Buffer.alloc(4);
      size.writeUInt32LE(c.data.length);
      const pad = c.data.length % 2 === 1 ? Buffer.alloc(1) : Buffer.alloc(0);
      return Buffer.concat([Buffer.from(c.type, 'ascii'), size, c.data, pad]);
    }),
  );
  const riffSize = Buffer.alloc(4);
  riffSize.writeUInt32LE(body.length + 4);
  return Buffer.concat([
    Buffer.from('RIFF'),
    riffSize,
    Buffer.from('WEBP'),
    body,
  ]);
}

const IPTC = 'http://cv.iptc.org/newscodes/digitalsourcetype/';

describe('scanAiMetadata', () => {
  it('ảnh JPEG không có metadata đáng ngờ → không có tín hiệu', () => {
    expect(scanAiMetadata(jpeg())).toEqual([]);
  });

  it('XMP khai nguồn trainedAlgorithmicMedia (chuẩn IPTC cho ảnh do AI tạo) → iptc_ai_source', () => {
    const img = jpeg([
      {
        marker: 0xe1,
        payload: xmp(
          `<Iptc4xmpExt:DigitalSourceType>${IPTC}trainedAlgorithmicMedia</Iptc4xmpExt:DigitalSourceType>`,
        ),
      },
    ]);
    expect(scanAiMetadata(img)).toContain('iptc_ai_source');
  });

  it('compositeWithTrainedAlgorithmicMedia (ảnh thật có phần do AI chèn vào) cũng bị bắt', () => {
    const img = jpeg([
      {
        marker: 0xe1,
        payload: xmp(`${IPTC}compositeWithTrainedAlgorithmicMedia`),
      },
    ]);
    expect(scanAiMetadata(img)).toContain('iptc_ai_source');
  });

  it('khai báo "digitalCapture" (chụp bằng máy ảnh) KHÔNG bị coi là ảnh AI', () => {
    const img = jpeg([{ marker: 0xe1, payload: xmp(`${IPTC}digitalCapture`) }]);
    expect(scanAiMetadata(img)).toEqual([]);
  });

  it('manifest C2PA (APP11/JUMBF) của camera thật, không khai nguồn AI → không báo', () => {
    const jumbf = Buffer.concat([
      Buffer.from('JP'),
      Buffer.from('jumb'),
      Buffer.from('c2pa'),
      Buffer.from(`{"claim_generator":"Pixel Camera"} ${IPTC}digitalCapture`),
    ]);
    expect(scanAiMetadata(jpeg([{ marker: 0xeb, payload: jumbf }]))).toEqual(
      [],
    );
  });

  it('nguồn AI nằm trong manifest C2PA (APP11) → iptc_ai_source', () => {
    const jumbf = Buffer.concat([
      Buffer.from('jumb'),
      Buffer.from('c2pa'),
      Buffer.from(`"digitalSourceType":"${IPTC}trainedAlgorithmicMedia"`),
    ]);
    expect(scanAiMetadata(jpeg([{ marker: 0xeb, payload: jumbf }]))).toContain(
      'iptc_ai_source',
    );
  });

  it.each([
    ['Midjourney', 'Midjourney v6'],
    ['MIDJOURNEY viết hoa', 'MIDJOURNEY'],
    ['Adobe Firefly', 'Adobe Firefly'],
    ['Stable Diffusion', 'Stable Diffusion XL'],
    ['DALL-E', 'DALL-E 3'],
    ['ComfyUI', 'ComfyUI'],
  ])(
    'EXIF Software ghi công cụ tạo ảnh AI (%s) → ai_generator_name',
    (_name, software) => {
      const img = jpeg([{ marker: 0xe1, payload: exifWith(software) }]);
      expect(scanAiMetadata(img)).toContain('ai_generator_name');
    },
  );

  it('EXIF của điện thoại thật → không có tín hiệu', () => {
    const img = jpeg([
      { marker: 0xe1, payload: exifWith('Samsung SM-G991B G991BXXU9FWK1') },
    ]);
    expect(scanAiMetadata(img)).toEqual([]);
  });

  it('chữ "Dalles" (địa danh) không bị nhầm với DALL-E', () => {
    const img = jpeg([
      { marker: 0xe1, payload: exifWith('The Dalles, Oregon') },
    ]);
    expect(scanAiMetadata(img)).toEqual([]);
  });

  it('PNG có chunk "parameters" kiểu Automatic1111 (Steps/Sampler/CFG) → png_generation_params', () => {
    const img = png([
      pngText(
        'parameters',
        'a landslide, Steps: 20, Sampler: Euler a, CFG scale: 7, Seed: 1',
      ),
    ]);
    expect(scanAiMetadata(img)).toContain('png_generation_params');
  });

  it('PNG có chunk "prompt" kiểu ComfyUI (class_type) → png_generation_params', () => {
    const img = png([
      pngText('prompt', '{"3":{"class_type":"KSampler","inputs":{}}}'),
    ]);
    expect(scanAiMetadata(img)).toContain('png_generation_params');
  });

  it('PNG có chunk "parameters" nhưng nội dung không giống tham số sinh ảnh → bỏ qua', () => {
    const img = png([pngText('parameters', 'ghi chú của người dùng')]);
    expect(scanAiMetadata(img)).toEqual([]);
  });

  it('WebP có chunk XMP khai nguồn AI → iptc_ai_source', () => {
    const img = webp([
      { type: 'VP8 ', data: Buffer.from('dulieuanhgia') },
      { type: 'XMP ', data: xmp(`${IPTC}trainedAlgorithmicMedia`) },
    ]);
    expect(scanAiMetadata(img)).toContain('iptc_ai_source');
  });

  it('mỗi tín hiệu chỉ xuất hiện một lần', () => {
    const img = jpeg([
      {
        marker: 0xe1,
        payload: xmp(
          `${IPTC}trainedAlgorithmicMedia ${IPTC}trainedAlgorithmicMedia`,
        ),
      },
      { marker: 0xfe, payload: Buffer.from(`${IPTC}trainedAlgorithmicMedia`) },
    ]);
    expect(
      scanAiMetadata(img).filter((s) => s === 'iptc_ai_source'),
    ).toHaveLength(1);
  });

  it('file hỏng/cụt/không phải ảnh → trả mảng rỗng, không ném lỗi', () => {
    expect(scanAiMetadata(Buffer.alloc(0))).toEqual([]);
    expect(scanAiMetadata(Buffer.from('không phải ảnh'))).toEqual([]);
    expect(
      scanAiMetadata(Buffer.from([0xff, 0xd8, 0xff, 0xe1, 0xff, 0xff, 0x01])),
    ).toEqual([]);
    expect(scanAiMetadata(png().subarray(0, 20))).toEqual([]);
  });

  it('chỉ đọc metadata trước dữ liệu ảnh: chữ trùng hợp nằm trong điểm ảnh không bị tính', () => {
    const img = Buffer.concat([
      jpeg(),
      Buffer.from(`${IPTC}trainedAlgorithmicMedia Midjourney`),
    ]);
    expect(scanAiMetadata(img)).toEqual([]);
  });
});

describe('aiFlagsFromMetadata', () => {
  it('có bất kỳ tín hiệu nào → cờ ai_metadata', () => {
    expect(aiFlagsFromMetadata(['ai_generator_name'])).toEqual(['ai_metadata']);
  });
  it('không có tín hiệu → không cờ', () => {
    expect(aiFlagsFromMetadata([])).toEqual([]);
  });
});

describe('aiFlagsFromScores', () => {
  it('điểm cao nhất ≥ ngưỡng → ai_suspected', () => {
    expect(aiFlagsFromScores([0.1, 0.92, null], 0.7)).toEqual(['ai_suspected']);
  });
  it('mọi điểm dưới ngưỡng → không cờ', () => {
    expect(aiFlagsFromScores([0.1, 0.69], 0.7)).toEqual([]);
  });
  it('chưa có điểm nào (chưa cấu hình/ lỗi) → không cờ, KHÔNG suy ra ảnh sạch', () => {
    expect(aiFlagsFromScores([null, null], 0.7)).toEqual([]);
    expect(aiFlagsFromScores([], 0.7)).toEqual([]);
  });
});

describe('NullAiImageDetector', () => {
  it('luôn trả score null (chưa kiểm tra), không giả vờ biết', async () => {
    const r = await new NullAiImageDetector().detect({
      data: Buffer.from('x'),
      mime: 'image/jpeg',
    });
    expect(r).toEqual({ score: null, provider: 'none' });
  });

  it('báo chưa bật để nơi gọi khỏi tốn công gửi ảnh đi chấm', () => {
    expect(new NullAiImageDetector().isEnabled()).toBe(false);
  });
});

describe('HttpAiImageDetector', () => {
  const image = { data: Buffer.from('anh'), mime: 'image/jpeg' as const };

  beforeEach(() => axiosMock.post.mockReset());

  it('báo đã bật', () => {
    expect(
      new HttpAiImageDetector('https://detector.example/score').isEnabled(),
    ).toBe(true);
  });

  it('gửi nguyên byte ảnh kèm Content-Type và khoá, đọc ai_probability', async () => {
    axiosMock.post.mockResolvedValue({ data: { ai_probability: 0.83 } });
    const d = new HttpAiImageDetector(
      'https://detector.example/score',
      'khoa-bi-mat',
      5000,
    );

    const r = await d.detect(image);

    expect(r).toEqual({ score: 0.83, provider: 'http' });
    const [url, body, config] = axiosMock.post.mock.calls[0] as [
      string,
      Buffer,
      { headers: Record<string, string>; timeout: number },
    ];
    expect(url).toBe('https://detector.example/score');
    expect(body).toBe(image.data);
    expect(config.headers['Content-Type']).toBe('image/jpeg');
    expect(config.headers.Authorization).toBe('Bearer khoa-bi-mat');
    expect(config.timeout).toBe(5000);
  });

  it('không có khoá thì không gửi header Authorization', async () => {
    axiosMock.post.mockResolvedValue({ data: { ai_probability: 0.1 } });
    await new HttpAiImageDetector('https://detector.example/score').detect(
      image,
    );
    const config = axiosMock.post.mock.calls[0][2] as {
      headers: Record<string, string>;
    };
    expect(config.headers.Authorization).toBeUndefined();
  });

  it.each([
    ['thiếu trường', { data: {} }],
    ['không phải số', { data: { ai_probability: 'cao' } }],
    ['ngoài khoảng 0..1', { data: { ai_probability: 7 } }],
    ['không phải object', { data: 'ok' }],
  ])('phản hồi không hợp lệ (%s) → score null', async (_name, response) => {
    axiosMock.post.mockResolvedValue(response);
    const r = await new HttpAiImageDetector(
      'https://detector.example/score',
    ).detect(image);
    expect(r.score).toBeNull();
  });

  it('dịch vụ lỗi/quá hạn → score null, KHÔNG ném lỗi (không được làm hỏng việc gửi báo cáo)', async () => {
    axiosMock.post.mockRejectedValue(new Error('timeout of 5000ms exceeded'));
    const r = await new HttpAiImageDetector(
      'https://detector.example/score',
    ).detect(image);
    expect(r).toEqual({ score: null, provider: 'http' });
  });
});
