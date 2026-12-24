// Tiền xử lý ảnh, phải GIỐNG HỆT bản Python đã huấn luyện mô hình (ai_detector/preprocess.py + bước của CLIP):
// thu nhỏ cạnh dài ≤ 1280 → nén JPEG q75 → co cạnh ngắn về 224 (bicubic) → cắt giữa 224x224 → chuẩn hoá.
// Phép co ảnh tự viết theo đúng thuật toán của Pillow: dùng phép co có sẵn của sharp thì điểm số lệch.
import sharp from 'sharp'

const MAX_EDGE = 1280
const JPEG_QUALITY = 75
const MAX_INPUT_PIXELS = 60_000_000
const CLIP_SIZE = 224
const CLIP_MEAN = [0.48145466, 0.4578275, 0.40821073]
const CLIP_STD = [0.26862954, 0.26130258, 0.27577711]

export class ImageRejected extends Error {}

export function targetSize(w, h) {
  const longest = Math.max(w, h)
  if (longest <= MAX_EDGE) return [w, h]
  const ratio = MAX_EDGE / longest
  return [roundHalfEven(w * ratio), roundHalfEven(h * ratio)]
}

// round() của Python làm tròn .5 về số chẵn.
function roundHalfEven(x) {
  const f = Math.floor(x)
  const d = x - f
  if (d !== 0.5) return Math.round(x)
  return f % 2 === 0 ? f : f + 1
}

const FILTERS = {
  bilinear: { support: 1, at: (x) => Math.max(0, 1 - Math.abs(x)) },
  bicubic: {
    support: 2,
    at: (v) => {
      const x = Math.abs(v)
      const a = -0.5
      if (x < 1) return ((a + 2) * x - (a + 3)) * x * x + 1
      if (x < 2) return (((x - 5) * x + 8) * x - 4) * a
      return 0
    },
  },
}

const PRECISION = 22 // Pillow tính bằng số nguyên với 22 bit phần lẻ

function coefficients(inSize, outSize, filter) {
  const scale = inSize / outSize
  const filterScale = Math.max(scale, 1)
  const support = filter.support * filterScale
  const table = []
  for (let i = 0; i < outSize; i++) {
    const center = (i + 0.5) * scale
    const min = Math.max(0, Math.trunc(center - support + 0.5))
    const max = Math.min(inSize, Math.trunc(center + support + 0.5))
    const k = []
    let sum = 0
    for (let x = min; x < max; x++) {
      const w = filter.at((x - center + 0.5) / filterScale)
      k.push(w)
      sum += w
    }
    table.push({
      min,
      k: Int32Array.from(k, (w) => {
        const v = (w / sum) * 2 ** PRECISION
        return Math.trunc(v < 0 ? v - 0.5 : v + 0.5)
      }),
    })
  }
  return table
}

const clip8 = (v) => {
  const x = Math.floor(v / 2 ** PRECISION)
  return x < 0 ? 0 : x > 255 ? 255 : x
}

// Ảnh RGB 8 bit xen kẽ. Hai lượt như Pillow: ngang rồi dọc, làm tròn về 8 bit giữa hai lượt.
export function resizeLikePillow(image, toW, toH, filterName) {
  const { width, height } = image
  let { data } = image
  const filter = FILTERS[filterName]
  if (toW !== width) {
    const table = coefficients(width, toW, filter)
    const out = new Uint8Array(toW * height * 3)
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < toW; x++) {
        const { min, k } = table[x]
        for (let c = 0; c < 3; c++) {
          let sum = 2 ** (PRECISION - 1)
          for (let i = 0; i < k.length; i++) sum += data[(y * width + min + i) * 3 + c] * k[i]
          out[(y * toW + x) * 3 + c] = clip8(sum)
        }
      }
    }
    data = out
  }
  if (toH !== height) {
    const table = coefficients(height, toH, filter)
    const out = new Uint8Array(toW * toH * 3)
    for (let y = 0; y < toH; y++) {
      const { min, k } = table[y]
      for (let x = 0; x < toW * 3; x++) {
        let sum = 2 ** (PRECISION - 1)
        for (let i = 0; i < k.length; i++) sum += data[(min + i) * toW * 3 + x] * k[i]
        out[y * toW * 3 + x] = clip8(sum)
      }
    }
    data = out
  }
  return { data, width: toW, height: toH }
}

async function decodeRgb(bytes) {
  try {
    const { data, info } = await sharp(bytes, { limitInputPixels: MAX_INPUT_PIXELS, ignoreIcc: true, failOn: 'error' })
      .toColourspace('srgb')
      .removeAlpha()
      .raw({ depth: 'uchar' })
      .toBuffer({ resolveWithObject: true })
    if (info.channels !== 3) throw new Error(`số kênh màu lạ: ${info.channels}`)
    return { data, width: info.width, height: info.height }
  } catch (e) {
    throw new ImageRejected('không phải ảnh hợp lệ', { cause: e })
  }
}

const ALLOWED_FORMATS = new Set(['jpeg', 'png', 'webp'])

export async function toClipInput(bytes) {
  // Kiểm theo NỘI DUNG tệp: sharp đọc được cả SVG, thứ không bao giờ là ảnh chụp.
  const format = await sharp(bytes)
    .metadata()
    .then((m) => m.format)
    .catch(() => null)
  if (!ALLOWED_FORMATS.has(format)) throw new ImageRejected('chỉ nhận ảnh jpeg, png hoặc webp')

  let rgb = await decodeRgb(bytes)
  const [w, h] = targetSize(rgb.width, rgb.height)
  rgb = resizeLikePillow(rgb, w, h, 'bilinear')
  const jpeg = await sharp(rgb.data, { raw: { width: w, height: h, channels: 3 } })
    .jpeg({ quality: JPEG_QUALITY, chromaSubsampling: '4:2:0' })
    .toBuffer()
  rgb = await decodeRgb(jpeg)

  const short = Math.min(w, h)
  const long = Math.trunc((CLIP_SIZE * Math.max(w, h)) / short)
  const [rw, rh] = w <= h ? [CLIP_SIZE, long] : [long, CLIP_SIZE]
  const small = resizeLikePillow(rgb, rw, rh, 'bicubic')
  const left = roundHalfEven((rw - CLIP_SIZE) / 2)
  const top = roundHalfEven((rh - CLIP_SIZE) / 2)

  const plane = CLIP_SIZE * CLIP_SIZE
  const input = new Float32Array(3 * plane)
  for (let y = 0; y < CLIP_SIZE; y++) {
    for (let x = 0; x < CLIP_SIZE; x++) {
      const at = ((y + top) * rw + x + left) * 3
      for (let c = 0; c < 3; c++) {
        input[c * plane + y * CLIP_SIZE + x] = (small.data[at + c] / 255 - CLIP_MEAN[c]) / CLIP_STD[c]
      }
    }
  }
  return input
}
