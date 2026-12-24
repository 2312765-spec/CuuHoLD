import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import sharp from 'sharp'
import { ImageRejected, resizeLikePillow, targetSize, toClipInput } from '../src/image.js'

const cases = JSON.parse(readFileSync(new URL('./pillow-resize.json', import.meta.url), 'utf8'))

for (const c of cases) {
  test(`co ảnh ${c.w}x${c.h} → ${c.toW}x${c.toH} (${c.filter}) trùng TỪNG điểm ảnh với Pillow`, () => {
    const out = resizeLikePillow(
      { data: Buffer.from(c.in, 'base64'), width: c.w, height: c.h },
      c.toW,
      c.toH,
      c.filter,
    )
    assert.equal(Buffer.from(out.data).toString('base64'), c.out)
  })
}

test('kích thước như app: chỉ thu nhỏ khi cạnh dài > 1280, không bao giờ phóng to', () => {
  assert.deepEqual(targetSize(800, 600), [800, 600])
  assert.deepEqual(targetSize(4000, 3000), [1280, 960])
  assert.deepEqual(targetSize(3000, 4000), [960, 1280])
})

test('đầu vào của CLIP: 3x224x224, chuẩn hoá đúng trung bình/độ lệch', async () => {
  const xam = await sharp({ create: { width: 640, height: 480, channels: 3, background: { r: 128, g: 128, b: 128 } } })
    .png()
    .toBuffer()
  const x = await toClipInput(xam)
  assert.equal(x.length, 3 * 224 * 224)
  assert.ok(Math.abs(x[0] - (128 / 255 - 0.48145466) / 0.26862954) < 0.02)
  assert.ok(Math.abs(x[2 * 224 * 224] - (128 / 255 - 0.40821073) / 0.27577711) < 0.02)
})

test('không phải ảnh → ImageRejected', async () => {
  await assert.rejects(toClipInput(Buffer.from('<svg onload=alert(1)>')), ImageRejected)
})
