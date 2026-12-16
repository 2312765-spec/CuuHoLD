// Sinh public/data/lamdong-places.json — danh sách địa điểm CÓ TÊN trong tỉnh Lâm Đồng (đường,
// hẻm, thôn, chợ, trường, trạm y tế, UBND, điểm du lịch...) cho ô "Tìm địa điểm" trên /map.
// Trình duyệt tìm thẳng trong file này khi đang gõ (không tốn lượt gọi dịch vụ ngoài, chạy cả
// lúc mất mạng). Không thấy thì mới hỏi backend GET /api/geocode/search (OpenRouteService).
//
// Nguồn: OpenStreetMap qua Overpass API (dữ liệu © OpenStreetMap contributors, giấy phép ODbL).
// Chỉ giữ địa điểm nằm trong một xã/phường của public/data/lamdong-wards.geojson — khung toạ độ
// truy vấn lấn sang tỉnh lân cận. KHÔNG có số nhà (OSM Việt Nam rất thiếu).
//
// Chạy: npm run build:places
//   OVERPASS_RAW=<đường dẫn file JSON đã tải> npm run build:places   (dùng lại bản đã tải, khỏi gọi Overpass)

import { readFile, writeFile, stat } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const FILE_XA = path.join(ROOT, 'public/data/lamdong-wards.geojson')
const FILE_RA = path.join(ROOT, 'public/data/lamdong-places.json')
const OVERPASS_URL = 'https://overpass-api.de/api/interpreter'
const BBOX = '9.95,107.2,12.85,109.1' // nam,tây,bắc,đông — bao trọn tỉnh

const DUONG =
  'motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|service|track|pedestrian'
const TRUY_VAN = `[out:json][timeout:300];
(
  nwr["name"]["amenity"](${BBOX});
  nwr["name"]["tourism"](${BBOX});
  nwr["name"]["shop"](${BBOX});
  nwr["name"]["healthcare"](${BBOX});
  nwr["name"]["office"](${BBOX});
  nwr["name"]["leisure"](${BBOX});
  nwr["name"]["historic"](${BBOX});
  node["name"]["place"](${BBOX});
  node["name"]["natural"~"^(peak|waterfall|spring|cape|beach|bay)$"](${BBOX});
  way["name"]["waterway"="waterfall"](${BBOX});
  way["name"]["natural"="water"](${BBOX});
  way["name"]["highway"~"^(${DUONG})$"](${BBOX});
);
out tags center qt;`

// THỨ TỰ PHẢI KHỚP frontend/src/utils/diaDiem.ts (LOAI_DIA_DIEM) — file lưu chỉ số, không lưu chữ.
const LOAI = ['duong', 'thon', 'yte', 'truong', 'cho', 'co-quan', 'du-lich', 'ton-giao', 'khac']
const idx = (k) => LOAI.indexOf(k)

function phanLoai(t) {
  if (t.highway) return idx('duong')
  if (t.place) return idx('thon')
  const a = t.amenity
  if (['hospital', 'clinic', 'doctors', 'pharmacy', 'dentist'].includes(a) || t.healthcare) return idx('yte')
  if (['school', 'university', 'college', 'kindergarten'].includes(a)) return idx('truong')
  if (a === 'marketplace' || ['supermarket', 'mall'].includes(t.shop)) return idx('cho')
  if (
    ['townhall', 'police', 'fire_station', 'courthouse', 'post_office'].includes(a) ||
    t.office === 'government'
  )
    return idx('co-quan')
  if (a === 'place_of_worship') return idx('ton-giao')
  if (t.tourism || t.historic || t.natural || t.waterway || t.leisure === 'park') return idx('du-lich')
  return idx('khac')
}

// ---------- điểm thuộc xã nào (ray casting, lọc trước theo khung bao) ----------
function trongVong(lng, lat, vong) {
  let trong = false
  for (let i = 0, j = vong.length - 1; i < vong.length; j = i++) {
    const [xi, yi] = vong[i]
    const [xj, yj] = vong[j]
    if (yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) trong = !trong
  }
  return trong
}
function trongDaGiac(lng, lat, daGiac) {
  if (!trongVong(lng, lat, daGiac[0])) return false
  for (let k = 1; k < daGiac.length; k++) if (trongVong(lng, lat, daGiac[k])) return false // lỗ
  return true
}
function dungXa(geo) {
  return geo.features.map((f) => {
    const g = f.geometry
    const daGiac = g.type === 'Polygon' ? [g.coordinates] : g.coordinates
    let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity
    for (const p of daGiac) for (const [x, y] of p[0]) {
      if (x < w) w = x; if (x > e) e = x; if (y < s) s = y; if (y > n) n = y
    }
    return { ma: String(f.properties.ma_xa), daGiac, w, s, e, n }
  })
}
function timXa(dsXa, lng, lat) {
  for (const x of dsXa) {
    if (lng < x.w || lng > x.e || lat < x.s || lat > x.n) continue
    if (x.daGiac.some((dg) => trongDaGiac(lng, lat, dg))) return x.ma
  }
  return null
}

async function taiOverpass() {
  if (process.env.OVERPASS_RAW) return JSON.parse(await readFile(process.env.OVERPASS_RAW, 'utf8'))
  console.log('Đang tải từ Overpass (có thể mất 1–3 phút)...')
  const res = await fetch(OVERPASS_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'rescue-gis-build/1.0' },
    body: new URLSearchParams({ data: TRUY_VAN })
  })
  if (!res.ok) throw new Error(`Overpass HTTP ${res.status}`)
  return res.json()
}

const chuan = (s) => s.normalize('NFC').trim().replace(/\s+/g, ' ')

async function main() {
  const dsXa = dungXa(JSON.parse(await readFile(FILE_XA, 'utf8')))
  const raw = await taiOverpass()
  const nhom = new Map() // khoá loại|tên|xã → các điểm
  let ngoaiTinh = 0
  for (const e of raw.elements ?? []) {
    const t = e.tags ?? {}
    const ten = chuan(t['name:vi'] ?? t.name ?? '')
    const lat = e.lat ?? e.center?.lat
    const lng = e.lon ?? e.center?.lon
    if (!ten || lat == null || lng == null) continue
    const maXa = timXa(dsXa, lng, lat)
    if (!maXa) { ngoaiTinh++; continue }
    const loai = phanLoai(t)
    // Một con đường OSM bị cắt thành nhiều đoạn (way) cùng tên → gộp theo (tên, xã).
    const khoa = `${loai}|${ten.toLowerCase()}|${maXa}`
    const g = nhom.get(khoa)
    if (g) g.diem.push([lat, lng])
    else nhom.set(khoa, { ten, loai, maXa, diem: [[lat, lng]] })
  }

  const d = []
  for (const { ten, loai, maXa, diem } of nhom.values()) {
    // Đại diện = điểm gần tâm nhóm nhất (luôn nằm trên con đường thật, không rơi ra ngoài).
    const tb = diem.reduce((a, [la, ln]) => [a[0] + la / diem.length, a[1] + ln / diem.length], [0, 0])
    let tot = diem[0], kc = Infinity
    for (const p of diem) {
      const k = (p[0] - tb[0]) ** 2 + (p[1] - tb[1]) ** 2
      if (k < kc) { kc = k; tot = p }
    }
    d.push([ten, Math.round(tot[0] * 1e5) / 1e5, Math.round(tot[1] * 1e5) / 1e5, loai, maXa])
  }
  d.sort((a, b) => a[3] - b[3] || a[0].localeCompare(b[0], 'vi'))

  if (d.length < 1000) throw new Error(`Chỉ có ${d.length} địa điểm — dữ liệu Overpass có vẻ thiếu, không ghi đè`)
  const ngay = new Date().toISOString().slice(0, 10)
  const ra = {
    v: 1,
    nguon: `OpenStreetMap (© OpenStreetMap contributors, ODbL) qua Overpass, tải ${ngay}`,
    loai: LOAI,
    d
  }
  await writeFile(FILE_RA, JSON.stringify(ra))
  const dem = LOAI.map((k, i) => `${k}=${d.filter((x) => x[3] === i).length}`).join(' ')
  console.log(`Đã ghi ${d.length} địa điểm (${(await stat(FILE_RA)).size} byte), bỏ ${ngoaiTinh} ngoài tỉnh. ${dem}`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
