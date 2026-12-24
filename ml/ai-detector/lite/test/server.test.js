import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { ImageRejected } from '../src/image.js'
import { createServer } from '../src/server.js'

// Cùng hợp đồng với service/app.py và HttpAiImageDetector của backend.
const KHOA = 'khoa-thu-nghiem'
let dangChay = 0
let toiDa = 0
const scorer = {
  version: 'thu-1',
  threshold: 0.6,
  async score(bytes) {
    dangChay++
    toiDa = Math.max(toiDa, dangChay)
    await new Promise((r) => setTimeout(r, 20))
    dangChay--
    if (bytes.toString() === 'hỏng') throw new ImageRejected('không phải ảnh hợp lệ')
    return 0.87
  },
}
let goc = ''
const server = createServer({ scorer, apiKey: KHOA, maxBytes: 50 })
before(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  goc = `http://127.0.0.1:${server.address().port}`
})
after(() => server.close())

const gui = (body, headers = {}) =>
  fetch(`${goc}/detect`, {
    method: 'POST',
    headers: { 'content-type': 'image/jpeg', authorization: `Bearer ${KHOA}`, ...headers },
    body,
  })

test('ảnh hợp lệ → ai_probability trong 0..1', async () => {
  const res = await gui('anh')
  assert.equal(res.status, 200)
  assert.deepEqual(await res.json(), { ai_probability: 0.87, model_version: 'thu-1' })
})

test('sai khoá → 401; sai kiểu tệp → 415; quá lớn → 413; rỗng → 400; không phải ảnh → 422', async () => {
  assert.equal((await gui('anh', { authorization: 'Bearer sai' })).status, 401)
  assert.equal((await gui('anh', { authorization: '' })).status, 401)
  assert.equal((await gui('anh', { 'content-type': 'image/svg+xml' })).status, 415)
  assert.equal((await gui('x'.repeat(51))).status, 413)
  assert.equal((await gui('')).status, 400)
  assert.equal((await gui('hỏng')).status, 422)
})

test('nhiều ảnh cùng lúc được xếp hàng, mỗi lần chấm một ảnh', async () => {
  toiDa = 0
  const kq = await Promise.all([gui('a'), gui('b'), gui('c')])
  assert.deepEqual(kq.map((r) => r.status), [200, 200, 200])
  assert.equal(toiDa, 1)
})

test('trang thả ảnh và /health mở được không cần khoá; đường dẫn lạ → 404, không đọc được tệp khác', async () => {
  const trang = await fetch(`${goc}/`)
  assert.equal(trang.status, 200)
  assert.match(trang.headers.get('content-type'), /text\/html/)
  assert.deepEqual(await (await fetch(`${goc}/health`)).json(), { status: 'ok', model_version: 'thu-1', threshold: 0.6 })
  assert.equal((await fetch(`${goc}/..%2fpackage.json`)).status, 404)
  assert.equal((await fetch(`${goc}/package.json`)).status, 404)
})

test('trang chạy trên chính máy này chấm được qua /demo/detect, không lộ khoá; máy khác thì không', async () => {
  const res = await fetch(`${goc}/demo/detect`, { method: 'POST', headers: { 'content-type': 'image/png' }, body: 'anh' })
  assert.equal(res.status, 200)
  // Qua tunnel, yêu cầu mang tiêu đề chuyển tiếp: phải dùng /detect kèm khoá.
  const quaTunnel = await fetch(`${goc}/demo/detect`, {
    method: 'POST',
    headers: { 'content-type': 'image/png', 'cf-connecting-ip': '203.0.113.9' },
    body: 'anh',
  })
  assert.equal(quaTunnel.status, 403)
  assert.doesNotMatch(await (await fetch(`${goc}/`)).text(), new RegExp(KHOA))
})
