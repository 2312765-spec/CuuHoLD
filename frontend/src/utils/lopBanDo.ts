// Tab lớp bản đồ trên /map (?layer=...). Giữ nguyên khoá URL cũ ('ranh-gioi', 'bao-cao',
// 'diem-cuutro') để liên kết sẵn có (thẻ trang chủ, bookmark) vẫn chạy; chỉ đổi nhãn cho đúng
// với việc tab làm:
//  - 'ranh-gioi'  → "Địa điểm": ô tìm đường/hẻm/thôn/chợ... + chấm marker (TimDiaDiem.vue);
//  - 'bao-cao'    → "Cảnh báo đường": cảnh báo đã duyệt + báo cáo của tôi (CanhBaoDuongPanel.vue);
//  - 'diem-cuutro'→ "Đội cứu hộ": CHỈ rescuer/commander — dữ liệu là GET /api/rescue-teams, role
//    khác bị chặn nên trước đây khách/nạn nhân thấy tab "Điểm cứu trợ" luôn rỗng.

import type { LayerTab, MapLayerKey } from '@/types'
import type { UserRole } from '@/shared/socket-events.types'

export function cacTabBanDo(role: UserRole | null): LayerTab[] {
  const tabs: LayerTab[] = [
    { key: 'ranh-gioi', label: 'Địa điểm' },
    { key: 'bao-cao', label: 'Cảnh báo đường' }
  ]
  if (role === 'rescuer' || role === 'commander') tabs.push({ key: 'diem-cuutro', label: 'Đội cứu hộ' })
  return tabs
}

export function lopHopLe(layer: unknown, role: UserRole | null): MapLayerKey {
  const hopLe = cacTabBanDo(role).find((t) => t.key === layer)
  return hopLe ? hopLe.key : 'ranh-gioi'
}
