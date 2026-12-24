// Giữ vị trí GPS mới nhất bằng watchPosition trong lúc người báo chụp quanh hiện trường, để mỗi ảnh
// gắn được toạ độ NGAY lúc bấm chụp mà không phải chờ getCurrentPosition (có thể mất tới 15 giây).
// Điểm quá cũ bị bỏ (diemConMoi) — không gắn vị trí của vài phút trước vào ảnh vừa chụp.

import { ref } from 'vue'

export interface DiemGps {
  lat: number
  lng: number
  doChinhXacM: number
  // Date.now() lúc nhận điểm.
  luc: number
}

const TUOI_TOI_DA_MS = 20_000

type GeolocationWatch = Pick<Geolocation, 'watchPosition' | 'clearWatch'>

export function useGpsLienTuc(geolocation: GeolocationWatch | undefined) {
  const diem = ref<DiemGps | null>(null)
  const loi = ref(false)
  let maWatch: number | null = null

  function batDau(): void {
    if (maWatch !== null) return
    if (!geolocation) {
      loi.value = true
      return
    }
    maWatch = geolocation.watchPosition(
      (pos) => {
        diem.value = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          doChinhXacM: Math.round(pos.coords.accuracy),
          luc: Date.now()
        }
        loi.value = false
      },
      () => {
        loi.value = true
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 20_000 }
    )
  }

  function dung(): void {
    if (maWatch !== null) geolocation?.clearWatch(maWatch)
    maWatch = null
  }

  function diemConMoi(): DiemGps | null {
    const d = diem.value
    return d !== null && Date.now() - d.luc <= TUOI_TOI_DA_MS ? d : null
  }

  return { diem, loi, batDau, dung, diemConMoi }
}
