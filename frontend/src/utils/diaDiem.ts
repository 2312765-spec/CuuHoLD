// Địa điểm có tên trong tỉnh (đường, hẻm, thôn, chợ, trường, trạm y tế, UBND, điểm du lịch...)
// cho ô "Tìm địa điểm" ở tab Địa điểm trên /map. Dữ liệu: public/data/lamdong-places.json, sinh từ
// OpenStreetMap bằng `npm run build:places` (scripts/build-places.mjs). Tìm ngay trên máy khi đang
// gõ — không gọi dịch vụ ngoài nào, chạy cả lúc mất mạng (file được service worker cache). Không
// thấy thì component gọi backend GET /api/geocode/search (OpenRouteService) làm dự phòng.

import { boDau } from './xaPhuong'

// Nhãn hiển thị; file lưu tên loại trong mảng `loai` của chính nó nên thứ tự ở đây không quan trọng.
export const NHAN_LOAI_DIA_DIEM = {
  duong: 'Đường, hẻm',
  thon: 'Thôn, khu phố',
  yte: 'Y tế',
  truong: 'Trường học',
  cho: 'Chợ, siêu thị',
  'co-quan': 'Cơ quan',
  'du-lich': 'Địa danh',
  'ton-giao': 'Tôn giáo',
  khac: 'Địa điểm'
} as const

export type LoaiDiaDiem = keyof typeof NHAN_LOAI_DIA_DIEM

export interface DiaDiem {
  ten: string
  lat: number
  lng: number
  loai: LoaiDiaDiem
  maXa: string
}

export interface ChiMucDiaDiem {
  dd: DiaDiem
  tenKd: string // tên không dấu, chữ thường
  tatCaKd: string // tên + tên xã, không dấu — để gõ kèm tên xã ("tran hung dao bao loc")
}

const DUONG_DAN = '/data/lamdong-places.json'
const PHIEN_BAN = 1
const DO_DAI_TOI_THIEU = 2
// Nơi người cần tìm thường là mốc dễ nhận biết — xếp trên cửa hàng/đường cùng mức khớp.
const UU_TIEN_LOAI: Partial<Record<LoaiDiaDiem, number>> = {
  yte: 6,
  'co-quan': 5,
  cho: 4,
  truong: 4,
  thon: 3,
  'du-lich': 2,
  duong: 1
}

function laLoai(s: unknown): s is LoaiDiaDiem {
  return typeof s === 'string' && s in NHAN_LOAI_DIA_DIEM
}

export function giaiNenDiaDiem(json: unknown): DiaDiem[] {
  const f = json as { v?: unknown; loai?: unknown; d?: unknown } | null
  if (!f || f.v !== PHIEN_BAN || !Array.isArray(f.loai) || !Array.isArray(f.d)) return []
  const bangLoai: unknown[] = f.loai
  const ds: DiaDiem[] = []
  for (const dong of f.d as unknown[]) {
    if (!Array.isArray(dong)) continue
    const [ten, lat, lng, chiSo, maXa] = dong as unknown[]
    const loai = typeof chiSo === 'number' ? bangLoai[chiSo] : undefined
    if (
      typeof ten !== 'string' ||
      !ten ||
      typeof lat !== 'number' ||
      typeof lng !== 'number' ||
      typeof maXa !== 'string' ||
      !laLoai(loai)
    )
      continue
    ds.push({ ten, lat, lng, loai, maXa })
  }
  return ds
}

export function taoChiMuc(ds: DiaDiem[], tenXa: (ma: string) => string): ChiMucDiaDiem[] {
  return ds.map((dd) => {
    const tenKd = boDau(dd.ten)
    return { dd, tenKd, tatCaKd: `${tenKd} ${boDau(tenXa(dd.maXa))}` }
  })
}

function diem(m: ChiMucDiaDiem, kw: string, tu: string[]): number {
  let d: number
  if (m.tenKd === kw) d = 100
  else if (m.tenKd.startsWith(kw)) d = 80
  else if (m.tenKd.includes(kw)) d = 60
  else if (tu.every((t) => m.tenKd.includes(t))) d = 40
  else d = 20 // có từ chỉ khớp ở tên xã
  return d + (UU_TIEN_LOAI[m.dd.loai] ?? 0)
}

export function timDiaDiem(chiMuc: ChiMucDiaDiem[], tuKhoa: string, gioiHan = 8): DiaDiem[] {
  const kw = boDau(tuKhoa).trim().replace(/\s+/g, ' ')
  if (kw.length < DO_DAI_TOI_THIEU) return []
  const tu = kw.split(' ')
  const khop: { m: ChiMucDiaDiem; d: number }[] = []
  for (const m of chiMuc) {
    if (tu.every((t) => m.tatCaKd.includes(t))) khop.push({ m, d: diem(m, kw, tu) })
  }
  khop.sort((a, b) => b.d - a.d || a.m.dd.ten.length - b.m.dd.ten.length)
  return khop.slice(0, gioiHan).map((k) => k.m.dd)
}

let dangTai: Promise<DiaDiem[]> | null = null

// Tải 1 lần cho cả app, chỉ khi người dùng mở ô tìm (file ~0,5 MB, ~155 KB khi nén).
export function taiDanhSachDiaDiem(): Promise<DiaDiem[]> {
  if (!dangTai) {
    dangTai = fetch(DUONG_DAN)
      .then((res) => {
        // SPA fallback trả index.html (200) khi thiếu file → kiểm tra đúng là JSON.
        if (!res.ok || !(res.headers.get('content-type') ?? '').includes('json')) return []
        return res.json().then(giaiNenDiaDiem)
      })
      .catch(() => [] as DiaDiem[])
      .then((ds) => {
        if (ds.length === 0) dangTai = null // lỗi/mất mạng → lần mở sau thử lại
        return ds
      })
  }
  return dangTai
}
