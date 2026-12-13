// Service báo cáo cộng đồng về sạt lở/chặn đường. Gửi báo cáo + xem "của tôi": mọi vai trò đã đăng
// nhập; hàng đợi/lịch sử kiểm duyệt / duyệt / từ chối / ảnh của người khác: chỉ commander (backend
// chặn sẵn). Backend trả { success, data, message } — unwrap .data.data. Response snake_case (wrap
// raw SQL).

import { http } from './http'
import { CONFIG } from '@/config'
import type {
  AnhGocChup,
  CreateReportResult,
  Hazard,
  HazardReport,
  HazardReportAdmin,
  HazardSeverity,
  HazardType,
  ReportStatus,
  ReviewOutcome
} from '@/types'

export interface SubmitReportInput {
  type: HazardType
  description?: string
  lat: number
  lng: number
  accuracyMeters?: number | null
  locationEstimated: boolean
  // BẮT BUỘC ≥ 4 ảnh chụp trực tiếp bằng camera điện thoại từ các góc khác nhau (server cũng từ
  // chối nếu thiếu), mỗi ảnh kèm hướng la bàn/GPS/giờ lúc chụp.
  photos: AnhGocChup[]
}

// POST multipart/form-data — phải ghi đè Content-Type mặc định 'application/json' của instance http
// (services/http.ts): giữ nguyên thì axios tự chuyển FormData thành JSON (mọi ảnh mất, server báo
// thiếu ảnh). Với 'multipart/form-data' trình duyệt tự thêm boundary đúng.
//
// Nhiều file cùng tên trường "images"; số đo của từng ảnh đi trong "photosMeta" (chuỗi JSON, CÙNG
// THỨ TỰ với các file) vì multipart không có kiểu mảng-đối-tượng.
export async function guiBaoCaoCongDong(input: SubmitReportInput): Promise<CreateReportResult> {
  const form = new FormData()
  form.append('type', input.type)
  if (input.description) form.append('description', input.description)
  form.append('lat', String(input.lat))
  form.append('lng', String(input.lng))
  if (input.accuracyMeters != null) form.append('accuracyMeters', String(input.accuracyMeters))
  form.append('locationEstimated', String(input.locationEstimated))
  input.photos.forEach((p, i) => form.append('images', p.blob, `goc-${i + 1}.jpg`))
  form.append(
    'photosMeta',
    JSON.stringify(
      input.photos.map((p) => ({
        capturedAt: p.capturedAt,
        headingDeg: p.headingDeg,
        lat: p.lat,
        lng: p.lng,
        accuracyM: p.accuracyM
      }))
    )
  )
  const { data } = await http.post(CONFIG.endpoints.hazardReports, form, {
    headers: { 'Content-Type': 'multipart/form-data' },
    timeout: 60000 // 4–8 ảnh tải lên qua 4G yếu cần lâu hơn 8s mặc định
  })
  return data.data as CreateReportResult
}

export async function layBaoCaoCuaToi(): Promise<HazardReport[]> {
  const { data } = await http.get(`${CONFIG.endpoints.hazardReports}/mine`)
  return data.data as HazardReport[]
}

// Commander: hàng đợi kiểm duyệt (pending) hoặc lịch sử đã duyệt/từ chối, có phân trang. Mỗi mục là
// 1 báo cáo chính; các báo cáo trùng đã gộp nằm trong `duplicates`.
export async function layBaoCaoDeKiemDuyet(
  status: ReportStatus = 'pending',
  phanTrang: { limit?: number; offset?: number } = {}
): Promise<HazardReportAdmin[]> {
  const { data } = await http.get(CONFIG.endpoints.hazardReports, {
    params: { status, ...phanTrang }
  })
  return data.data as HazardReportAdmin[]
}

// Ảnh cần JWT nên không dùng được thẻ <img src> trực tiếp (không gửi được header Authorization) —
// tải về dạng blob rồi tạo object URL. Người gọi chịu trách nhiệm URL.revokeObjectURL khi xong.
// `viTri` = số thứ tự ảnh trong báo cáo (1..8); báo cáo cũ chỉ có ảnh số 1.
export async function taiAnhBaoCao(id: string, viTri = 1): Promise<string> {
  const res = await http.get(`${CONFIG.endpoints.hazardReports}/${id}/photos/${viTri}`, {
    responseType: 'blob'
  })
  return URL.createObjectURL(res.data as Blob)
}

export async function duyetBaoCao(
  id: string,
  opts: { severity: HazardSeverity; radiusMeters?: number; note?: string }
): Promise<ReviewOutcome & { hazard: Hazard }> {
  const { data } = await http.patch(`${CONFIG.endpoints.hazardReports}/${id}/approve`, opts)
  return data.data as ReviewOutcome & { hazard: Hazard }
}

export async function tuChoiBaoCao(id: string, note?: string): Promise<ReviewOutcome> {
  const { data } = await http.patch(`${CONFIG.endpoints.hazardReports}/${id}/reject`, { note })
  return data.data as ReviewOutcome
}
