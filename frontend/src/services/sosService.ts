// Service SOS. Backend trả { success, data, message } — unwrap .data.data.
// Field response một số route snake_case, số khác camelCase (api-contract Mục 2) — mỗi
// hàm trả đúng shape route đó, không ép chung 1 interface.

import { http } from './http'
import { CONFIG } from '@/config'
import type {
  SosRequest,
  SosListItem,
  SosType,
  CreateSosResult,
  CancelSosResult,
  AssignSosResult,
  UpdateSosStatusResult,
  TrangLichSuSos,
  TriageSosBody,
  SosSeverityResult,
  SosSeverity,
  RouteResult,
  ReassignSosResult
} from '@/types'

// POST /api/sos (role victim). KHÔNG gửi wardCode — backend tự suy từ lat/lng.
export async function guiSos(payload: {
  lat: number
  lng: number
  type: SosType
  description?: string
  imageUrl?: string
  locationEstimated?: boolean
}): Promise<CreateSosResult> {
  const { data } = await http.post(CONFIG.endpoints.sos, payload)
  return data.data as CreateSosResult
}

// POST /api/sos/:id/image (role victim) — F-SOS-06, gửi SAU khi SOS đã tạo xong (CLAUDE.md
// Mục 15.21): ảnh chậm/lỗi không được làm chậm hay làm hỏng tín hiệu cứu hộ.
// - Content-Type phải ghi rõ multipart: http.ts đặt mặc định application/json, và axios 1.x
//   gặp FormData + header JSON sẽ TỰ ĐỔI FormData thành JSON → file bị mất.
// - Timeout riêng 30s: mặc định 8s quá ngắn để tải vài trăm KB qua 3G vùng núi.
export async function dinhKemAnhSos(id: string, anh: Blob): Promise<{ imageUrl: string }> {
  const form = new FormData()
  form.append('image', anh, 'hien-truong.jpg')
  const { data } = await http.post(`${CONFIG.endpoints.sos}/${id}/image`, form, {
    headers: { 'Content-Type': 'multipart/form-data' },
    timeout: 30000
  })
  return data.data as { imageUrl: string }
}

// GET /api/sos/:id/image — trả Blob (không dùng thẳng <img src>: thẻ img không gửi được
// Bearer token, mà ảnh nạn nhân bắt buộc kiểm quyền).
export async function taiAnhSos(id: string): Promise<Blob> {
  const { data } = await http.get(`${CONFIG.endpoints.sos}/${id}/image`, {
    responseType: 'blob',
    timeout: 30000
  })
  return data as Blob
}

// GET /api/sos (role rescuer/commander) — danh sách tối đa 50, mới nhất trước.
export async function layDanhSachSos(status?: string): Promise<SosListItem[]> {
  const { data } = await http.get(CONFIG.endpoints.sos, { params: status ? { status } : {} })
  return data.data as SosListItem[]
}

// GET /api/sos/mine/history (role victim) — F-UI-02, lịch sử SOS của chính mình, mọi trạng
// thái, mới nhất trước. Timeline từng SOS xem qua xemChiTietSos() như cũ.
export async function layLichSuSosCuaToi(page = 1, limit = 10): Promise<TrangLichSuSos> {
  const { data } = await http.get(`${CONFIG.endpoints.sos}/mine/history`, { params: { page, limit } })
  return data.data as TrangLichSuSos
}

// GET /api/sos/:id — chi tiết, kèm timeline (service tự kiểm quyền theo role).
export async function xemChiTietSos(id: string): Promise<SosRequest> {
  const { data } = await http.get(`${CONFIG.endpoints.sos}/${id}`)
  return data.data as SosRequest
}

// GET /api/sos/mine/active (role victim) — SOS chưa kết thúc mới nhất của chính mình, dùng
// khôi phục marker/thẻ theo dõi sau khi F5 xoá sạch state RAM (useSos.ts). data:null là kết
// quả HỢP LỆ (không phải lỗi) khi victim không có SOS nào đang hoạt động — xem sos.controller.ts.
export async function xemSosDangHoatDongCuaToi(): Promise<SosRequest | null> {
  const { data } = await http.get(`${CONFIG.endpoints.sos}/mine/active`)
  return data.data as SosRequest | null
}

// GET /api/sos/:id/team-route (role victim, chủ SOS) — đường đi + thời gian đến của đội được giao tới MÌNH
// (kiểu Grab). Nuốt lỗi, trả null thay vì throw: đây chỉ là thông tin PHỤ — chưa có tuyến / ORS lỗi / mất mạng
// đều không được làm hỏng màn theo dõi SOS (vẫn còn trạng thái + chấm vị trí đội), và không toast lỗi cho việc
// này (khongHienToastLoi, cùng pattern routingService.ts). data:null là kết quả hợp lệ (chưa có tuyến để vẽ).
export async function layTuyenDoiToiNanNhan(id: string): Promise<RouteResult | null> {
  try {
    const { data } = await http.get(`${CONFIG.endpoints.sos}/${id}/team-route`, {
      khongHienToastLoi: true
    })
    return (data.data as RouteResult | null) ?? null
  } catch {
    return null
  }
}

// PATCH /api/sos/:id/cancel (role victim, chủ SOS). Body reason bắt buộc.
export async function huySos(
  id: string,
  reason: 'mistake' | 'resolved_myself' | 'other'
): Promise<CancelSosResult> {
  const { data } = await http.patch(`${CONFIG.endpoints.sos}/${id}/cancel`, { reason })
  return data.data as CancelSosResult
}

// PATCH /api/sos/:id/assign (role commander). Response data camelCase — khác create/findAll.
// Mức độ khẩn cấp (CLAUDE.md Mục 15.37). Nạn nhân trả lời câu hỏi phân loại SAU khi SOS đã gửi.
export async function guiPhanLoaiSos(id: string, body: TriageSosBody): Promise<SosSeverityResult> {
  const { data } = await http.patch(`${CONFIG.endpoints.sos}/${id}/triage`, body)
  return data.data
}

export async function chinhMucDoSos(id: string, severity: SosSeverity, note?: string): Promise<SosSeverityResult> {
  const { data } = await http.patch(`${CONFIG.endpoints.sos}/${id}/severity`, { severity, note })
  return data.data
}

export async function phanCongDoi(id: string, teamId: string): Promise<AssignSosResult> {
  const { data } = await http.patch(`${CONFIG.endpoints.sos}/${id}/assign`, { teamId })
  return data.data as AssignSosResult
}

// PATCH /api/sos/:id/reassign (role commander) — đổi đội cho SOS đã giao mà đội cũ chưa tới nơi.
export async function doiDoiCuuHo(id: string, teamId: string, lyDo?: string): Promise<ReassignSosResult> {
  const reason = lyDo?.trim()
  const { data } = await http.patch(`${CONFIG.endpoints.sos}/${id}/reassign`, reason ? { teamId, reason } : { teamId })
  return data.data as ReassignSosResult
}

// PATCH /api/sos/:id/status (role rescuer, leader đội được assign).
export async function capNhatTienDo(
  id: string,
  status: 'in_progress' | 'arrived' | 'resolved',
  note?: string
): Promise<UpdateSosStatusResult> {
  const { data } = await http.patch(`${CONFIG.endpoints.sos}/${id}/status`, { status, note })
  return data.data as UpdateSosStatusResult
}
