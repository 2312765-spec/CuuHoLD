// Nạp mô hình: thân CLIP (ONNX, tải một lần rồi giữ lại) + đầu phân loại tự huấn luyện (model/head.json).
import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream, existsSync, readFileSync, renameSync, rmSync } from 'node:fs'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { fileURLToPath } from 'node:url'
import * as ort from 'onnxruntime-node'
import { toClipInput } from './image.js'

const HEAD_FILE = new URL('../model/head.json', import.meta.url)
export const BACKBONE_FILE = fileURLToPath(new URL('../model/clip-vision.onnx', import.meta.url))
// Bản ONNX của openai/clip-vit-base-patch32 (giấy phép MIT). Ghim phiên bản + mã băm: tệp bị thay là từ chối nạp.
const BACKBONE_URL =
  'https://huggingface.co/Xenova/clip-vit-base-patch32/resolve/6b7c523703ae26e39be4b03774966f8571c7f523/onnx/vision_model.onnx'
const BACKBONE_SHA256 = 'fd6e1402a588279d1723c7534d4bcba5bc0b14b47dfab0e46f8c47b8270d7d40'
const BACKBONE_BYTES = 351_685_709

async function sha256Of(file) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(file)) hash.update(chunk)
  return hash.digest('hex')
}

export async function ensureBackbone(log = console.log) {
  if (existsSync(BACKBONE_FILE)) {
    if ((await sha256Of(BACKBONE_FILE)) === BACKBONE_SHA256) return
    log('Tệp mô hình bị hỏng hoặc tải dở, tải lại...')
    rmSync(BACKBONE_FILE)
  }
  log('Lần đầu chạy: tải mô hình CLIP (352 MB), chờ vài phút...')
  const res = await fetch(BACKBONE_URL).catch((e) => {
    throw new Error('Không tải được mô hình. Kiểm tra mạng rồi chạy lại.', { cause: e })
  })
  if (!res.ok || !res.body) throw new Error(`Không tải được mô hình (máy chủ trả ${res.status}). Đợi vài phút rồi chạy lại.`)
  let done = 0
  let shown = 0
  const progress = new Transform({
    transform(chunk, _enc, next) {
      done += chunk.length
      const percent = Math.floor((done / BACKBONE_BYTES) * 100)
      if (percent >= shown + 10) {
        shown = percent
        log(`  ${percent}%`)
      }
      next(null, chunk)
    },
  })
  const temp = `${BACKBONE_FILE}.tai`
  await pipeline(Readable.fromWeb(res.body), progress, createWriteStream(temp))
  if ((await sha256Of(temp)) !== BACKBONE_SHA256) {
    rmSync(temp)
    throw new Error('Tệp mô hình tải về không đúng mã băm — thử lại, đừng dùng tệp này')
  }
  renameSync(temp, BACKBONE_FILE)
}

export async function loadScorer(backboneFile = BACKBONE_FILE) {
  const head = JSON.parse(readFileSync(HEAD_FILE, 'utf8'))
  const weights = new Float32Array(new Uint8Array(Buffer.from(head.weights, 'base64')).buffer)
  const session = await ort.InferenceSession.create(backboneFile, { executionProviders: ['cpu'] })
  return {
    version: head.meta.version,
    threshold: head.threshold,
    async score(bytes) {
      const input = await toClipInput(bytes)
      const output = await session.run({ pixel_values: new ort.Tensor('float32', input, [1, 3, 224, 224]) })
      const v = output.image_embeds.data
      if (v.length !== weights.length) throw new Error('mô hình CLIP không khớp đầu phân loại')
      let norm = 0
      let dot = 0
      for (let i = 0; i < v.length; i++) {
        norm += v[i] * v[i]
        dot += v[i] * weights[i]
      }
      return 1 / (1 + Math.exp(-(dot / Math.sqrt(norm) + head.bias)))
    },
  }
}
