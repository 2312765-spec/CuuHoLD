// Máy chủ HTTP nhỏ, cùng hợp đồng với service/app.py và HttpAiImageDetector của backend:
//   POST /detect       byte ảnh + Authorization: Bearer <khoá> → { ai_probability, model_version }
//   POST /demo/detect  cho trang thả ảnh mở trên CHÍNH máy này (không cần khoá, không nhận yêu cầu chuyển tiếp)
//   GET  /  và  /health
import { createHash, timingSafeEqual } from 'node:crypto'
import { readFileSync } from 'node:fs'
import http from 'node:http'
import { ImageRejected } from './image.js'

const PAGE = readFileSync(new URL('../public/index.html', import.meta.url))
const ALLOWED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp'])
// Tunnel (cloudflared, ngrok) và proxy luôn thêm một trong các tiêu đề này.
const FORWARDED_HEADERS = ['cf-connecting-ip', 'x-forwarded-for', 'x-real-ip', 'forwarded']

class HttpError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

function sameSecret(a, b) {
  const digest = (s) => createHash('sha256').update(s).digest()
  return timingSafeEqual(digest(a), digest(b))
}

function readBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > maxBytes) {
        reject(new HttpError(413, 'ảnh quá lớn'))
        req.resume()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => resolve(Buffer.concat(chunks)))
    req.on('error', reject)
  })
}

export function createServer({ scorer, apiKey, maxBytes }) {
  // Mỗi lần chấm dùng hết CPU: xếp hàng thay vì chạy song song làm chậm tất cả.
  let queue = Promise.resolve()
  const scoreInTurn = (bytes) => {
    const turn = queue.then(() => scorer.score(bytes))
    queue = turn.catch(() => undefined)
    return turn
  }

  async function detect(req) {
    const type = (req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase()
    if (!ALLOWED_TYPES.has(type)) throw new HttpError(415, 'chỉ nhận ảnh jpeg, png hoặc webp')
    const bytes = await readBody(req, maxBytes)
    if (bytes.length === 0) throw new HttpError(400, 'thân yêu cầu rỗng')
    try {
      return { ai_probability: await scoreInTurn(bytes), model_version: scorer.version }
    } catch (e) {
      if (e instanceof ImageRejected) throw new HttpError(422, 'ảnh không hợp lệ')
      throw e
    }
  }

  function checkKey(req) {
    const header = req.headers.authorization ?? ''
    const given = header.toLowerCase().startsWith('bearer ') ? header.slice(7) : ''
    if (!sameSecret(given, apiKey)) throw new HttpError(401, 'thiếu hoặc sai khoá truy cập')
  }

  async function route(req) {
    const path = (req.url ?? '/').split('?')[0]
    if (req.method === 'GET' && path === '/') return { page: PAGE }
    if (req.method === 'GET' && path === '/health') {
      return { json: { status: 'ok', model_version: scorer.version, threshold: scorer.threshold } }
    }
    if (req.method === 'POST' && path === '/detect') {
      checkKey(req)
      return { json: await detect(req) }
    }
    if (req.method === 'POST' && path === '/demo/detect') {
      if (FORWARDED_HEADERS.some((name) => name in req.headers)) {
        throw new HttpError(403, 'trang thử chỉ dùng trên máy đang chạy con AI')
      }
      return { json: await detect(req) }
    }
    throw new HttpError(404, 'không có đường dẫn này')
  }

  return http.createServer((req, res) => {
    const send = (status, type, body) => {
      res.writeHead(status, {
        'content-type': type,
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
        'content-security-policy':
          "default-src 'none'; img-src blob:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'",
      })
      res.end(body)
    }
    route(req).then(
      ({ page, json }) =>
        page
          ? send(200, 'text/html; charset=utf-8', page)
          : send(200, 'application/json; charset=utf-8', JSON.stringify(json)),
      (e) => {
        const status = e instanceof HttpError ? e.status : 500
        if (status === 500) console.error('Lỗi khi chấm ảnh:', e)
        send(status, 'application/json; charset=utf-8', JSON.stringify({ detail: status === 500 ? 'lỗi máy chủ' : e.message }))
      },
    )
  })
}
