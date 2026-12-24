import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cloudflaredPaths, findTunnelUrl } from '../src/tunnel.js'

test('lấy đúng địa chỉ đường hầm trong nhật ký của cloudflared', () => {
  assert.equal(findTunnelUrl('INF |  https://seasonal-deck-organisms-sf.trycloudflare.com       |'), 'https://seasonal-deck-organisms-sf.trycloudflare.com')
  assert.equal(findTunnelUrl('INF Requesting new quick Tunnel on trycloudflare.com...'), null)
  assert.equal(findTunnelUrl('ERR failed: Post "https://api.trycloudflare.com/tunnel": timeout'), null)
})

test('tìm cloudflared cả ở chỗ winget vừa cài (PATH của cửa sổ đang mở chưa cập nhật)', () => {
  const paths = cloudflaredPaths({ 'ProgramFiles(x86)': 'C:\\PF86', LOCALAPPDATA: 'C:\\L' })
  assert.equal(paths[0], 'cloudflared')
  assert.ok(paths.includes('C:\\PF86\\cloudflared\\cloudflared.exe'))
  assert.ok(paths.includes('C:\\L\\Microsoft\\WinGet\\Links\\cloudflared.exe'))
})
