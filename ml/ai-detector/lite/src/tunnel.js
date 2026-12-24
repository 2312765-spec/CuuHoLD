// Mở đường hầm tạm của Cloudflare tới con AI đang chạy trên máy này và in ra địa chỉ để điền vào backend.
import { spawn, spawnSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

const PORT = Number(process.env.PORT ?? 8088)

export function findTunnelUrl(text) {
  const m = /https:\/\/(?!api\.)[a-z0-9-]+\.trycloudflare\.com/.exec(text)
  return m ? m[0] : null
}

// winget cài xong thì PATH của cửa sổ đang mở chưa đổi, nên tìm thêm ở nơi nó cài vào.
export function cloudflaredPaths(env) {
  const paths = ['cloudflared']
  for (const base of [env['ProgramFiles(x86)'], env.ProgramFiles]) {
    if (base) paths.push(`${base}\\cloudflared\\cloudflared.exe`)
  }
  if (env.LOCALAPPDATA) paths.push(`${env.LOCALAPPDATA}\\Microsoft\\WinGet\\Links\\cloudflared.exe`)
  return paths
}

const findCloudflared = () =>
  cloudflaredPaths(process.env).find((p) => spawnSync(p, ['--version'], { stdio: 'ignore' }).status === 0)

function installCloudflared() {
  if (process.platform !== 'win32') return
  console.log('Lần đầu chạy: đang cài cloudflared của Cloudflare...')
  spawnSync(
    'winget',
    ['install', '--id', 'Cloudflare.cloudflared', '-e', '--accept-source-agreements', '--accept-package-agreements'],
    { stdio: 'inherit' },
  )
}

async function main() {
  const running = await fetch(`http://127.0.0.1:${PORT}/health`).then((r) => r.ok, () => false)
  if (!running) throw new Error('Con AI chưa chạy. Mở chay-ai.bat trước, đợi hiện "đã sẵn sàng" rồi chạy lại tệp này.')

  if (!findCloudflared()) installCloudflared()
  const exe = findCloudflared()
  if (!exe) throw new Error('Chưa có cloudflared. Cài ở https://developers.cloudflare.com/cloudflare-one/ rồi chạy lại.')

  console.log('Đang mở đường hầm...')
  const child = spawn(exe, ['tunnel', '--url', `http://127.0.0.1:${PORT}`], { stdio: ['ignore', 'pipe', 'pipe'] })
  let shown = false
  let log = ''
  const onData = (chunk) => {
    if (shown) return
    log = (log + chunk).slice(-20_000)
    const url = findTunnelUrl(log)
    if (!url) return
    shown = true
    console.log(`\nĐịa chỉ con AI:\n\n    ${url}/detect\n\nGiữ cửa sổ này và cửa sổ con AI mở suốt buổi demo. Đóng rồi mở lại thì địa chỉ sẽ đổi.`)
  }
  child.stdout.on('data', onData)
  child.stderr.on('data', onData)
  child.on('exit', (code) => {
    if (!shown) console.error(`Không mở được đường hầm:\n${log.slice(-1500)}`)
    console.log('Đường hầm đã đóng.')
    process.exit(code ?? 1)
  })
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => {
    console.error(`\n${e.message}`)
    process.exit(1)
  })
}
