// Đọc hướng la bàn của điện thoại (hướng camera sau đang nhìn) để biết người báo đã chụp quanh hiện
// trường đủ các góc chưa. Cần thao tác của người dùng: iOS 13+ bắt buộc gọi
// DeviceOrientationEvent.requestPermission() TRONG một sự kiện bấm — nên batDau() phải được gọi từ
// handler bấm nút "Mở camera", không phải lúc mount.
//
// Máy không có la bàn / người dùng từ chối quyền → vẫn chụp được, chỉ thiếu hướng và bị server gắn
// cờ "thiếu hướng" cho người duyệt (không chặn gửi).

import { ref } from 'vue'
import { huongTuSuKienLaBan } from '@/utils/huongLaBan'

export type TrangThaiLaBan = 'chua_bat' | 'dang_nghe' | 'bi_tu_choi' | 'khong_ho_tro'

// Sau chừng này mà chưa nhận được hướng hợp lệ nào → coi như máy không có la bàn dùng được.
const CHO_HUONG_DAU_TIEN_MS = 3000

type DeviceOrientationEventIOS = typeof DeviceOrientationEvent & {
  requestPermission?: () => Promise<'granted' | 'denied'>
}
type SuKienHuong = DeviceOrientationEvent & { webkitCompassHeading?: number }

export function useLaBan() {
  const huong = ref<number | null>(null)
  const trangThai = ref<TrangThaiLaBan>('chua_bat')
  let dangNghe = false
  let hen: ReturnType<typeof setTimeout> | null = null

  function khiCoSuKien(e: Event): void {
    const s = e as SuKienHuong
    const h = huongTuSuKienLaBan({
      alpha: s.alpha,
      beta: s.beta,
      gamma: s.gamma,
      absolute: s.absolute,
      webkitCompassHeading: s.webkitCompassHeading
    })
    // Chrome Android bắn cả sự kiện tương đối (không phải la bàn → null): bỏ qua, đừng xoá hướng đã có.
    if (h !== null) huong.value = h
  }

  function goLangNghe(): void {
    if (!dangNghe) return
    window.removeEventListener('deviceorientationabsolute', khiCoSuKien)
    window.removeEventListener('deviceorientation', khiCoSuKien)
    dangNghe = false
  }

  async function batDau(): Promise<void> {
    if (dangNghe) return
    const Ctor = (typeof DeviceOrientationEvent === 'undefined'
      ? undefined
      : DeviceOrientationEvent) as DeviceOrientationEventIOS | undefined
    if (!Ctor) {
      trangThai.value = 'khong_ho_tro'
      return
    }
    if (typeof Ctor.requestPermission === 'function') {
      try {
        if ((await Ctor.requestPermission()) !== 'granted') {
          trangThai.value = 'bi_tu_choi'
          return
        }
      } catch {
        trangThai.value = 'bi_tu_choi'
        return
      }
    }
    window.addEventListener('deviceorientationabsolute', khiCoSuKien)
    window.addEventListener('deviceorientation', khiCoSuKien)
    dangNghe = true
    trangThai.value = 'dang_nghe'
    hen = setTimeout(() => {
      if (huong.value === null && trangThai.value === 'dang_nghe') trangThai.value = 'khong_ho_tro'
    }, CHO_HUONG_DAU_TIEN_MS)
  }

  function dung(): void {
    goLangNghe()
    if (hen) clearTimeout(hen)
    hen = null
  }

  return { huong, trangThai, batDau, dung }
}
