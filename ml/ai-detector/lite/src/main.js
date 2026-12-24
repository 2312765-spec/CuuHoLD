import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { ensureBackbone, loadScorer } from './model.js'
import { createServer } from './server.js'

const PORT = Number(process.env.PORT ?? 8088)
const MAX_BYTES = 20 * 1024 * 1024
const KEY_FILE = new URL('../model/khoa.txt', import.meta.url)

// Khoá cho /detect: lấy từ môi trường, không có thì tự sinh một lần rồi giữ lại (tệp này không commit).
function detectorKey() {
  if (process.env.DETECTOR_API_KEY) return process.env.DETECTOR_API_KEY
  if (!existsSync(KEY_FILE)) writeFileSync(KEY_FILE, randomBytes(24).toString('base64url'), { mode: 0o600 })
  return readFileSync(KEY_FILE, 'utf8').trim()
}

function openBrowser(url) {
  const [cmd, args] =
    process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]] : [process.platform === 'darwin' ? 'open' : 'xdg-open', [url]]
  spawn(cmd, args, { stdio: 'ignore', detached: true }).on('error', () => undefined).unref()
}

try {
  await ensureBackbone()
  console.log('Đang nạp mô hình...')
  const scorer = await loadScorer()
  const server = createServer({ scorer, apiKey: detectorKey(), maxBytes: MAX_BYTES })
  server.on('error', (e) => {
    console.error(e.code === 'EADDRINUSE' ? `Cổng ${PORT} đang bận: con AI đã chạy ở cửa sổ khác?` : e)
    process.exit(1)
  })
  server.listen(PORT, '127.0.0.1', () => {
    const url = `http://127.0.0.1:${PORT}`
    console.log(`\nCon AI đã sẵn sàng: ${url}\nPhiên bản mô hình: ${scorer.version}\nĐể nguyên cửa sổ này; bấm Ctrl+C để tắt.`)
    if (!process.env.NO_BROWSER) openBrowser(url)
  })
} catch (e) {
  console.error(`\nKhông chạy được: ${e.message}`)
  process.exit(1)
}
