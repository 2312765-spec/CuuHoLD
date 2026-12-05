// Bấm "Vị trí của tôi" → bản đồ căn chấm xanh vào GIỮA khung. Trên điện thoại bảng thông tin
// (rộng ~240px, góc trên trái) phủ đúng giữa khung → chấm nằm dưới bảng, phải vuốt mới thấy.
// Hàm này chọn điểm đặt chấm (toạ độ pixel trong khung bản đồ) tránh vùng bảng đang che.

export interface KichThuoc {
  x: number
  y: number
}

export interface VungChe {
  left: number
  top: number
  right: number
  bottom: number
}

// Chấm cách mép bảng ít hơn chừng này vẫn tính là bị che (chấm + vòng sai số cần chỗ).
const LE_PX = 24

// Trả null khi giữa khung không bị che → cứ căn giữa như thường.
export function diemTranhVungChe(khung: KichThuoc, che: VungChe | null): KichThuoc | null {
  if (!che || che.right <= che.left || che.bottom <= che.top) return null
  const tamX = khung.x / 2
  const tamY = khung.y / 2
  const biChe =
    tamX >= che.left - LE_PX && tamX <= che.right + LE_PX && tamY >= che.top - LE_PX && tamY <= che.bottom + LE_PX
  if (!biChe) return null

  // Phần trống bên dưới hoặc bên phải bảng — chọn phần rộng hơn, đặt chấm vào giữa phần đó.
  const trongDuoi = khung.y - che.bottom
  const trongPhai = khung.x - che.right
  if (trongDuoi <= 0 && trongPhai <= 0) return null
  if (trongDuoi >= trongPhai) return { x: tamX, y: che.bottom + trongDuoi / 2 }
  return { x: che.right + trongPhai / 2, y: tamY }
}
