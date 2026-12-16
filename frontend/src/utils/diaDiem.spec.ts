// Tìm địa điểm ngay trên máy (file public/data/lamdong-places.json, sinh bằng npm run build:places)
// cho ô "Tìm địa điểm" ở tab Địa điểm trên /map — gõ không dấu, gõ lộn thứ tự từ vẫn ra.
import { describe, it, expect, vi, afterEach } from 'vitest'
import { giaiNenDiaDiem, taoChiMuc, timDiaDiem, taiDanhSachDiaDiem, type DiaDiem } from './diaDiem'

const FILE = {
  v: 1,
  nguon: 'OpenStreetMap',
  loai: ['duong', 'thon', 'yte', 'truong', 'cho', 'co-quan', 'du-lich', 'ton-giao', 'khac'],
  d: [
    ['Chợ Đà Lạt', 11.94352, 108.43721, 4, '24781'],
    ['Hẻm 119 Đường Trần Hưng Đạo', 11.93, 108.44, 0, '24781'],
    ['Trường Đại học Đà Lạt', 11.9562, 108.44543, 3, '24778'],
    ['Cửa hàng Chợ Đà Lạt Xanh', 11.95, 108.45, 8, '24781'],
    ['Đường Trần Hưng Đạo', 11.5, 107.8, 0, '24823'],
    ['dòng hỏng', 'x', 108, 0, '1'],
    ['Loại lạ', 11, 108, 99, '1']
  ]
}

const TEN_XA: Record<string, string> = {
  '24781': 'Phường Xuân Hương - Đà Lạt',
  '24778': 'Phường Lâm Viên - Đà Lạt',
  '24823': 'Phường 1 Bảo Lộc'
}
const chiMuc = () => taoChiMuc(giaiNenDiaDiem(FILE), (ma) => TEN_XA[ma] ?? '')
const ten = (ds: DiaDiem[]) => ds.map((d) => d.ten)

describe('giaiNenDiaDiem', () => {
  it('đọc dòng hợp lệ, bỏ dòng hỏng / loại lạ; sai phiên bản → rỗng', () => {
    const ds = giaiNenDiaDiem(FILE)
    expect(ds).toHaveLength(5)
    expect(ds[0]).toEqual({ ten: 'Chợ Đà Lạt', lat: 11.94352, lng: 108.43721, loai: 'cho', maXa: '24781' })
    expect(giaiNenDiaDiem({ ...FILE, v: 2 })).toEqual([])
    expect(giaiNenDiaDiem(null)).toEqual([])
  })

  it('đọc loại theo bảng `loai` trong file, không theo thứ tự cứng', () => {
    const ds = giaiNenDiaDiem({ v: 1, loai: ['cho', 'duong'], d: [['Chợ X', 11, 108, 0, '1']] })
    expect(ds[0].loai).toBe('cho')
  })
})

describe('timDiaDiem', () => {
  it('gõ không dấu vẫn ra; khớp đúng tên đứng trước khớp một phần', () => {
    expect(ten(timDiaDiem(chiMuc(), 'cho da lat'))).toEqual(['Chợ Đà Lạt', 'Cửa hàng Chợ Đà Lạt Xanh'])
  })

  it('các từ không liền nhau / tìm kèm tên xã', () => {
    expect(ten(timDiaDiem(chiMuc(), 'hem 119 tran hung dao'))).toEqual(['Hẻm 119 Đường Trần Hưng Đạo'])
    // "Trần Hưng Đạo" ở Bảo Lộc, không phải hẻm ở Đà Lạt.
    expect(ten(timDiaDiem(chiMuc(), 'tran hung dao bao loc'))).toEqual(['Đường Trần Hưng Đạo'])
  })

  it('từ khoá < 2 ký tự → rỗng; giới hạn số kết quả', () => {
    expect(timDiaDiem(chiMuc(), ' a ')).toEqual([])
    expect(timDiaDiem(chiMuc(), 'da lat', 2)).toHaveLength(2)
  })
})

describe('taiDanhSachDiaDiem', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('tải 1 lần rồi dùng lại; lỗi mạng → rỗng và lần sau thử lại', async () => {
    const fetchGia = vi
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue(
        new Response(JSON.stringify(FILE), { headers: { 'content-type': 'application/json' } })
      )
    vi.stubGlobal('fetch', fetchGia)

    expect(await taiDanhSachDiaDiem()).toEqual([])
    expect(await taiDanhSachDiaDiem()).toHaveLength(5)
    expect(await taiDanhSachDiaDiem()).toHaveLength(5)
    expect(fetchGia).toHaveBeenCalledTimes(2)
    expect(fetchGia).toHaveBeenCalledWith('/data/lamdong-places.json')
  })
})
