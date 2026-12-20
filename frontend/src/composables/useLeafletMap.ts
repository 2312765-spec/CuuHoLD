// Composable chứa toàn bộ logic Leaflet.
// Điểm mới so với bản trước: marker giờ dùng L.marker + icon tuỳ biến (thay L.circleMarker
// chấm tròn), và nội dung popup được RENDER BẰNG COMPONENT VUE THẬT (MarkerPopupCard.vue)
// thay vì chuỗi HTML tĩnh — có thể bấm nút, gọi thẳng action của Pinia store.

import { h, render, ref, shallowRef, watch } from 'vue'
import L from 'leaflet'
import { apDungGioiHanTinh } from '@/utils/gioiHanTinh'
import { thoatHtml } from '@/utils/thoatHtml'
import { KHUNG_TINH } from '@/utils/khungTinh'
import { khiTrangRanh, SU_KIEN_BAN_DO_DA_VE } from '@/utils/khiTrangRanh'
import { taiFileRanhGioiXa } from '@/utils/xaPhuong'
import type { DiemCuuTro, BaoCaoSuCo, MapLayerKey, SosStatus, SosType, Hazard } from '@/types'
import { SOS_TYPE_ICON } from '@/constants/sosLabels'
import { useMapDataStore } from '@/stores/mapData'
import { useToastStore } from '@/stores/toast'
import { useAuthStore } from '@/stores/auth.store'
import { taoIconMarker, type MarkerKind } from '@/utils/markerIcon'
import MarkerPopupCard from '@/components/map/MarkerPopupCard.vue'
import { taoLopTileNen } from '@/utils/tileLayer'

interface GeoJsonProps {
  TinhThanh: string
  SoXa: number
  Dtich_km2: number
  SapNhap: string
}

// Mức zoom khi tự đưa victim tới SOS vừa gửi: đủ sâu để thấy đường phố quanh mình và chấm
// đội cứu hộ khi tới gần, mà vẫn còn đủ bối cảnh xung quanh. Sâu hơn ZOOM_AN_RANH_GIOI nên
// lớp ranh giới tự ẩn — đúng ý, lúc này người dùng cần vị trí chứ không cần ranh giới xã.
export const ZOOM_THEO_DOI_SOS = 16

export function useLeafletMap() {
  const store = useMapDataStore()
  const toastStore = useToastStore()
  const authStore = useAuthStore()

  const soDiemHienThi = ref(0)
  const boundaryError = ref<string | null>(null)
  // true khi tile nền OSM đang lỗi (mất mạng, OSM chặn...) — KHÔNG dùng chung với
  // boundaryError vì đây là 2 lỗi khác nhau (nền bản đồ vs lớp ranh giới xã/phường).
  // MapView.vue watch ref này để hiện toast, đúng pattern boundaryError đã có sẵn.
  const tileError = ref(false)
  const mapInstance = shallowRef<L.Map | null>(null)

  let diemCuuTroLayer: L.LayerGroup | null = null
  let baoCaoLayer: L.LayerGroup | null = null
  let sosOwnMarker: L.Marker | null = null
  let teamMarker: L.CircleMarker | null = null
  let tuyenDoiLine: L.Polyline | null = null
  // Tự thu khung nhìn ôm trọn tuyến đúng MỘT lần cho mỗi lần "có tuyến" (xem capNhatTuyenDoiToiNanNhan).
  let daThuKhungTuyen = false
  let boundaryLayer: L.GeoJSON | null = null

  // Từ mức zoom này trở lên thì ẩn hẳn lớp ranh giới hành chính. Hai lý do, theo thứ tự
  // quan trọng:
  //
  // 1. NỘI DUNG: zoom ≥ 14 là mức nhìn từng con phố. Lúc đó người dùng đang tìm vị trí SOS
  //    hoặc đội cứu hộ cụ thể, không phải tra xem đang ở xã nào — đường ranh giới hành chính
  //    chạy ngang màn hình lúc này chỉ thêm nhiễu.
  // 2. HIỆU NĂNG + ĐỘ CHÍNH XÁC: lớp ranh giới vẽ bằng canvas (preferCanvas) nên mỗi lần
  //    zoom nó phải chiếu lại toàn bộ toạ độ; ẩn ở zoom sâu là bỏ hẳn phần việc đó đúng lúc
  //    người dùng zoom liên tục nhất. Đồng thời dữ liệu đã simplify với sai số ~25m
  //    (scripts/build-wards-geojson.mjs) — ở vĩ độ Lâm Đồng 1 pixel ≈ 18.7m tại zoom 13,
  //    nên giữ ngưỡng ở 14 đảm bảo sai số luôn dưới 1.3 pixel ở mọi mức còn hiển thị.
  //    ⚠️ Đổi ngưỡng này thì phải xem lại SAI_SO_MET trong build-wards-geojson.mjs cho khớp.
  const ZOOM_AN_RANH_GIOI = 14

  const SOS_STATUS_COLOR: Record<SosStatus, string> = {
    pending: '#dc2626',
    assigned: '#f97316',
    in_progress: '#eab308',
    arrived: '#3b82f6',
    resolved: '#16a34a',
    cancelled: '#9ca3af',
    false_alarm: '#9ca3af'
  }

  // Marker cho ĐÚNG SOS mà victim đang xem đang theo dõi (useSos.ts) — luôn hiện trên mọi
  // lớp, không phụ thuộc tab layer nào, vì đây là thông tin quan trọng nhất với victim lúc này.
  function capNhatMarkerSosCuaMinh(
    sos: { lat: number; lng: number; status: SosStatus; type: SosType; label: string } | null
  ) {
    if (sosOwnMarker) {
      sosOwnMarker.remove()
      sosOwnMarker = null
    }
    if (!sos || !mapInstance.value) return
    sosOwnMarker = L.marker([sos.lat, sos.lng], {
      icon: taoIconMarker(SOS_STATUS_COLOR[sos.status], 'khan-cap', SOS_TYPE_ICON[sos.type]),
      zIndexOffset: 1000
    })
      .bindPopup(`<div class="pin-popup"><b>SOS của bạn</b><span>${thoatHtml(sos.label)}</span></div>`)
      .addTo(mapInstance.value)
  }

  // Gọi NGAY SAU KHI victim bấm gửi SOS (gửi được, hoặc lưu hàng đợi lúc mất mạng) — không
  // gắn vào capNhatMarkerSosCuaMinh() vì hàm đó chạy lại mỗi lượt poll/cập nhật trạng thái,
  // gắn vào đó sẽ giật bản đồ về SOS mỗi 20s dù người dùng đang tự kéo xem chỗ khác.
  // Không zoom RA nếu người dùng đang xem sâu hơn — chỉ đưa tâm về đúng chỗ.
  function phongToToiSosCuaMinh(lat: number, lng: number): void {
    const map = mapInstance.value
    if (!map) return
    map.setView([lat, lng], Math.max(map.getZoom(), ZOOM_THEO_DOI_SOS))
  }

  // ---- Cảnh báo chặn đường đã được quản trị viên DUYỆT (đỏ = chặn đường, vàng = cẩn trọng) ----
  // Bản đồ chung chỉ nhận cảnh báo THẬT (GET /api/hazards, đã qua kiểm duyệt) — báo cáo cộng đồng
  // đang chờ duyệt không bao giờ tới được đây. Nhớ danh sách gần nhất để vẽ lại sau khi initMap()
  // xong (danh sách có thể về trước bản đồ).
  let canhBaoLayer: L.LayerGroup | null = null
  let canhBaoHienTai: Hazard[] = []
  const NHAN_LOAI: Record<string, string> = {
    landslide: 'Sạt lở',
    fallen_tree: 'Cây đổ',
    flood: 'Ngập lụt',
    danger: 'Nguy hiểm',
    other: 'Cảnh báo khác'
  }

  function veCanhBaoDuong() {
    if (canhBaoLayer) {
      canhBaoLayer.remove()
      canhBaoLayer = null
    }
    const map = mapInstance.value
    if (!map) return
    canhBaoLayer = L.layerGroup().addTo(map)
    for (const h of canhBaoHienTai) {
      const vang = h.severity === 'caution'
      const nhan = `${vang ? 'Cẩn trọng' : 'Chặn đường'}: ${NHAN_LOAI[h.type] ?? h.type}${
        h.description ? ' — ' + thoatHtml(h.description) : ''
      }`
      L.circle([h.lat, h.lng], {
        radius: h.radius_meters,
        color: vang ? '#a16207' : '#b91c1c',
        weight: 2,
        dashArray: '4 6',
        fillColor: vang ? '#facc15' : '#ef4444',
        fillOpacity: 0.18
      })
        .bindTooltip(nhan, { direction: 'top' })
        .addTo(canhBaoLayer)
      L.marker([h.lat, h.lng], {
        icon: L.divIcon({
          className: 'hz-icon-wrap',
          html: `<span class="hz-icon hz-icon--${vang ? 'vang' : 'do'}">!</span>`,
          iconSize: [26, 26],
          iconAnchor: [13, 13]
        }),
        keyboard: false
      })
        .bindTooltip(nhan, { direction: 'top' })
        .addTo(canhBaoLayer)
    }
  }

  function capNhatCanhBaoDuong(danhSach: Hazard[]) {
    canhBaoHienTai = danhSach
    veCanhBaoDuong()
  }

  // Marker đội cứu hộ được giao cho SOS của victim (Fix #2, CLAUDE.md Mục 15.11) — chấm xanh
  // dương, cùng quy ước màu "đội cứu hộ" với RescueMap.vue. Vị trí có thể trễ tới ~50s (poll
  // 20s + GPS đội gửi mỗi 30s): đủ để thấy "đội đang tới", không phải để dẫn đường.
  function capNhatMarkerDoiCuuHo(viTri: { lat: number; lng: number } | null) {
    if (teamMarker) {
      teamMarker.remove()
      teamMarker = null
    }
    if (!viTri || !mapInstance.value) return
    teamMarker = L.circleMarker([viTri.lat, viTri.lng], {
      radius: 8,
      color: '#ffffff',
      weight: 2,
      fillColor: '#2563eb',
      fillOpacity: 1
    })
      .bindTooltip('Đội cứu hộ được phân công', { direction: 'top' })
      .addTo(mapInstance.value)
  }

  // Đường đi từ đội cứu hộ được giao tới nạn nhân (kiểu Grab/Google Maps) — vẽ DƯỚI các marker (overlayPane nằm
  // dưới markerPane) nên chấm đội và ghim SOS vẫn nổi trên đường. Xanh liền nét = tuyến bình thường (đã tránh vùng
  // cảnh báo); cam nét đứt = buộc phải đi XUYÊN vùng cảnh báo chặn đường (cùng màu với RescueMap.vue của đội).
  //
  // Thu khung nhìn ôm trọn cả đội lẫn nạn nhân đúng MỘT lần (lần đầu có tuyến): để thấy ngay đường đi mà không
  // bắt người đang hoảng loạn tự zoom. Các lần cập nhật sau (poll 20 giây) chỉ đổi nét vẽ — nếu lần nào cũng
  // fitBounds thì bản đồ giật về chỗ cũ đúng lúc người dùng đang kéo/zoom xem chỗ khác.
  function capNhatTuyenDoiToiNanNhan(
    tuyen: { geometry: [number, number][]; crossesHazard: boolean } | null
  ) {
    if (tuyenDoiLine) {
      tuyenDoiLine.remove()
      tuyenDoiLine = null
    }
    const map = mapInstance.value
    if (!tuyen || tuyen.geometry.length < 2 || !map) {
      daThuKhungTuyen = false
      return
    }
    tuyenDoiLine = L.polyline(
      tuyen.geometry,
      tuyen.crossesHazard
        ? { color: '#f59e0b', weight: 5, opacity: 0.95, dashArray: '10 8' }
        : { color: '#2563eb', weight: 5, opacity: 0.9 }
    ).addTo(map)
    if (!daThuKhungTuyen) {
      map.fitBounds(tuyenDoiLine.getBounds(), { padding: [70, 70], maxZoom: ZOOM_THEO_DOI_SOS })
      daThuKhungTuyen = true
    }
  }

  function markerTuDuLieu(p: DiemCuuTro | BaoCaoSuCo): L.Marker {
    const isDiem = 'loai' in p
    const kind: MarkerKind = isDiem ? 'tiep-nhan' : p.mucDo === 'Khẩn cấp' ? 'khan-cap' : 'canh-bao'

    const marker = L.marker([p.lat, p.lng], { icon: taoIconMarker(p.mau, kind) })

    // Container rỗng đưa cho Leaflet — Vue sẽ "bơm" nội dung thật vào đây lúc popup mở.
    const popupContainer = document.createElement('div')
    marker.bindPopup(popupContainer, { minWidth: 170 })

    marker.on('popupopen', () => {
      // Chỉ rescuer/commander được đánh dấu báo cáo đã xử lý — victim chỉ được GỬI SOS,
      // không được tự đóng sự cố của mình hay của người khác (xem CLAUDE.md Mục 2 — phân vai).
      const coQuyenXuLy = authStore.role === 'rescuer' || authStore.role === 'commander'
      const vnode = h(MarkerPopupCard, {
        title: p.ten,
        // Điểm cứu trợ: subtitle là loại điểm. Báo cáo sự cố: không có mô tả riêng ngoài tên,
        // nên bỏ subtitle (tránh lặp), chỉ dùng badge cho mức độ (Khẩn cấp/Cảnh báo).
        subtitle: isDiem ? p.loai : undefined,
        badge: isDiem ? undefined : p.mucDo,
        showAction: !isDiem && coQuyenXuLy,
        onAction: () => {
          if (!isDiem && coQuyenXuLy) {
            store.xacNhanDaXuLy(p)
            baoCaoLayer?.removeLayer(marker)
            toastStore.showToast('Đã đánh dấu báo cáo là hoàn tất xử lý.')
          }
        }
      })
      render(vnode, popupContainer)
      // Leaflet đo kích thước popup NGAY lúc mở — nhưng lúc đó Vue chưa kịp bơm nội dung
      // vào (dòng render() ở trên chạy SAU khi Leaflet đã đo xong div rỗng). Nếu không gọi
      // update() ở đây, Leaflet giữ nguyên kích thước cũ (quá nhỏ), khiến chữ tràn ra ngoài
      // khung trắng. update() bảo Leaflet đo lại đúng kích thước sau khi có nội dung thật.
      marker.getPopup()?.update()
    })

    // BẮT BUỘC gỡ component khi popup đóng — không gỡ sẽ rò rỉ bộ nhớ vì Vue vẫn giữ
    // instance component cũ dù người dùng không còn thấy nó trên màn hình nữa.
    marker.on('popupclose', () => {
      render(null, popupContainer)
    })

    return marker
  }

  function buildMarkerLayers() {
    diemCuuTroLayer = L.layerGroup(store.diemCuuTro.map(markerTuDuLieu))
    baoCaoLayer = L.layerGroup(store.baoCaoSuCo.map(markerTuDuLieu))
  }

  // Danh sách đội cứu hộ tải về SAU khi bản đồ đã dựng (taiDiemCuuTroTuServer) → vẽ lại lớp này.
  // Trước đây không cần vì lớp luôn có sẵn dữ liệu minh hoạ; giờ ban đầu rỗng.
  watch(
    () => store.diemCuuTro,
    (ds) => {
      if (!diemCuuTroLayer) return
      diemCuuTroLayer.clearLayers()
      ds.forEach((p) => markerTuDuLieu(p).addTo(diemCuuTroLayer as L.LayerGroup))
    }
  )

  function applyLayerVisibility(map: L.Map, activeLayer: MapLayerKey) {
    if (!diemCuuTroLayer || !baoCaoLayer) return
    map.removeLayer(diemCuuTroLayer)
    map.removeLayer(baoCaoLayer)

    if (activeLayer === 'diem-cuutro') {
      diemCuuTroLayer.addTo(map)
    } else if (activeLayer === 'bao-cao') {
      baoCaoLayer.addTo(map)
    } else {
      diemCuuTroLayer.addTo(map)
      baoCaoLayer.addTo(map)
    }
    soDiemHienThi.value = store.soDiemTheoLop(activeLayer)
  }

  function themMarkerBaoCao(baoCao: BaoCaoSuCo, activeLayer: MapLayerKey) {
    if (!baoCaoLayer || !mapInstance.value) return
    markerTuDuLieu(baoCao).addTo(baoCaoLayer)
    applyLayerVisibility(mapInstance.value, activeLayer)
  }

  // Nhận diện phản hồi JSON thật, tránh nuốt nhầm index.html do SPA fallback trả về.
  // GeoJSON có thể được phục vụ dưới 'application/json' hoặc 'application/geo+json'.
  function laJson(res: Response): boolean {
    return (res.headers.get('content-type') ?? '').includes('json')
  }

  // Ẩn/hiện lớp ranh giới theo mức zoom hiện tại. Idempotent — gọi thừa không sao, nên
  // dùng được cho cả lần khởi tạo lẫn mỗi sự kiện zoomend.
  function capNhatHienThiRanhGioi(map: L.Map): void {
    if (!boundaryLayer) return
    const nenHien = map.getZoom() < ZOOM_AN_RANH_GIOI
    const dangHien = map.hasLayer(boundaryLayer)
    if (nenHien && !dangHien) boundaryLayer.addTo(map)
    else if (!nenHien && dangHien) map.removeLayer(boundaryLayer)
  }

  async function initMap(containerId: string, activeLayer: MapLayerKey) {
    // preferCanvas: lớp ranh giới 123 xã/phường có ~510.000 điểm toạ độ. Renderer SVG mặc
    // định tạo mỗi vùng một phần tử DOM và giật rõ khi pan/zoom ở mật độ này; canvas vẽ
    // toàn bộ vào một thẻ <canvas> nên mượt hơn hẳn.
    // Mở THẲNG vào khung tỉnh (utils/khungTinh.ts) — trước đây mở ở Đà Lạt zoom 8 rồi đợi tải
    // xong file ranh giới ~1 MB mới fitBounds: đổi tâm + zoom lúc đó bắt tải lại cả loạt tile,
    // LCP /map trên PageSpeed 6,3 s (NF-PERF-02).
    const map = L.map(containerId, { zoomControl: false, preferCanvas: true }).fitBounds(
      KHUNG_TINH,
      { padding: [30, 30] }
    )
    // bottomleft chứ không phải bottomright: góc dưới PHẢI nay dành cho nút SOS (hành động
    // Nút zoom đặt góc phải TRÊN — tránh legend (góc trái dưới) và chỉ báo real-time
    // (góc phải dưới). Đây là góc trống duy nhất không vướng thành phần nào.
    // Nút zoom +/− — GIỮ: SRS mục 3.3 yêu cầu "Zoom in/out"; là cách phóng to duy nhất khi dùng
    // bàn phím hoặc chuột không có con lăn. Vị trí chỉnh trong map-style.css (.leaflet-control-zoom).
    L.control.zoom({ position: 'topright' }).addTo(map)
    // Chỉ hiện vùng tỉnh Lâm Đồng: khoá kéo/thu nhỏ + che kín phần ngoài tỉnh (utils/gioiHanTinh.ts).
    apDungGioiHanTinh(map)

    // 'load' bắn ĐÚNG MỘT LẦN khi mọi tile trong khung nhìn hiện tại đã xong (thành công
    // hoặc lỗi) — khác 'tileload'/'tileerror' vốn bắn RIÊNG cho TỪNG tile, xen kẽ không
    // theo thứ tự khi nhiều tile tải song song (tile cache trả về ngay, tile khác đang chờ
    // mạng). Bản trước gán thẳng tileError.value trong 'tileload'/'tileerror' — mỗi lần
    // NHIỀU tile hoàn tất đan xen nhau, ref bật/tắt liên tục trong CÙNG một lượt zoom, mỗi
    // lần đổi giá trị là 1 toast xếp hàng ở toastStore (CLAUDE.md Mục 15 kiểu lỗi tương tự:
    // hàng chục tile lỗi/thành công xen kẽ → hàng chục toast tồn đọng, phát nối tiếp nhau
    // rất lâu SAU KHI mạng đã ổn định trở lại — bài học từ lỗi thật đã gặp, xem git log).
    // Đếm lỗi trong một "đợt" (giữa 'loading' và 'load') rồi chỉ gán tileError.value MỘT
    // LẦN khi đợt đó xong mới đúng ý đồ dedupe ban đầu.
    // Cấu hình tile (URL, attribution, crossOrigin, ưu tiên bộ offline z8–10) nằm trong
    // utils/tileLayer.ts — dùng chung với RescueMap.vue, xem giải thích đầy đủ ở đó.
    let coLoiTrongDot = false
    const lopNen = taoLopTileNen()
      .on('loading', () => {
        coLoiTrongDot = false
      })
      .on('tileerror', () => {
        coLoiTrongDot = true
      })
      .on('load', () => {
        tileError.value = coLoiTrongDot
      })
      .addTo(map)

    buildMarkerLayers()
    applyLayerVisibility(map, activeLayer)

    // Ranh giới xã/phường (file ~1 MB) tải SAU khi lượt tile đầu tiên xong (chậm nhất 1,5 s),
    // KHÔNG chặn initMap: trước đây tải song song với tile — trên 4G chậm hai bên tranh băng
    // thông, rồi parse + vẽ thành một tác vụ dài đúng lúc tile vừa về, nền bản đồ (LCP của
    // /map) hiện muộn tới 6,3 s trên PageSpeed (NF-PERF-02). Ranh giới chỉ để minh hoạ — marker
    // SOS, vùng cảnh báo, nền bản đồ không phụ thuộc vào nó.
    let daNapRanhGioi = false
    const napRanhGioiMotLan = (): void => {
      if (daNapRanhGioi) return
      daNapRanhGioi = true
      void napRanhGioi(map)
    }
    // 'load' của tile bắn khi ảnh TẢI xong, chưa phải lúc đã VẼ — chờ thêm tới lúc trang rảnh
    // để tile kịp hiện trước khi parse file ranh giới chiếm main thread.
    lopNen.once('load', () => {
      // Báo cho việc không gấp ở trang bản đồ (font — main.ts) là nền đã có (khiTrangRanh.ts).
      window.dispatchEvent(new Event(SU_KIEN_BAN_DO_DA_VE))
      khiTrangRanh(napRanhGioiMotLan)
    })
    setTimeout(napRanhGioiMotLan, 1500)

    mapInstance.value = map
    veCanhBaoDuong()
    return map
  }

  async function napRanhGioi(map: L.Map): Promise<void> {
    // Ưu tiên ranh giới XÃ/PHƯỜNG (dữ liệu tĩnh, api-contract: không có API ranh giới).
    // Nếu file wards chưa có (đang chờ nhóm cung cấp), fallback về ranh giới TỈNH để
    // bản đồ không trống. Khi có file wards thật, tự động dùng, không cần sửa code.
    try {
      let geojson: unknown
      let laRanhGioiXa = true

      // Dùng chung lần tải với danh sách tên xã (utils/xaPhuong.ts) — file ~1 MB chỉ tải 1 lần.
      // null khi file không tồn tại: host SPA trả index.html kèm 200, .json() ném lỗi → null,
      // nhánh fallback bên dưới chạy (không mất sạch ranh giới).
      const geojsonXa = await taiFileRanhGioiXa()
      if (geojsonXa) {
        geojson = geojsonXa
      } else {
        // Fallback: file xã/phường chưa có → dùng ranh giới tỉnh tạm.
        laRanhGioiXa = false
        const resTinh = await fetch('/lamdong_tinh.geojson')
        if (!resTinh.ok || !laJson(resTinh)) {
          throw new Error(`Không tải được ranh giới (mã ${resTinh.status})`)
        }
        geojson = await resTinh.json()
      }

      // Rời trang trong lúc đang tải → bản đồ này đã bị huỷ (destroyMap), không vẽ lên nó nữa.
      if (mapInstance.value !== map) return

      // Ghi công nguồn dữ liệu ranh giới ngay trên bản đồ, cạnh attribution của
      // OpenStreetMap (xem public/data/README.md để biết nguồn đầy đủ).
      if (laRanhGioiXa) {
        map.attributionControl.addAttribution('Ranh giới: gis.vn')
      }

      boundaryLayer = L.geoJSON(geojson as GeoJSON.GeoJsonObject, {
        // Ranh giới xã: đường mảnh, nhạt (nhiều vùng). Ranh giới tỉnh: đường đậm hơn.
        style: laRanhGioiXa
          ? { color: '#a8462b', weight: 1, fillColor: '#1f3d2e', fillOpacity: 0.03 }
          : { color: '#a8462b', weight: 2, fillColor: '#1f3d2e', fillOpacity: 0.06 },
        onEachFeature: (feature, layer) => {
          const p = feature.properties ?? {}
          if (laRanhGioiXa) {
            // Tên field tuỳ nguồn dữ liệu wards — thử vài tên phổ biến (ten_xa, TenXa, name...).
            const tenXa = p.ten_xa ?? p.TenXa ?? p.name ?? p.NAME ?? 'Xã/phường'
            const maXa = p.ma_xa ?? p.MaXa ?? p.ward_code ?? ''
            // loai/dtich_km2/dan_so/sap_nhap có sẵn trong nguồn (và khớp đúng các cột của
            // bảng `wards`) nhưng trước đây bị bỏ phí — popup chỉ hiện mỗi tên + mã.
            const dongMoTa = [
              p.loai,
              typeof p.dtich_km2 === 'number'
                ? `${p.dtich_km2.toLocaleString('vi-VN')} km²`
                : null,
              typeof p.dan_so === 'number'
                ? `${p.dan_so.toLocaleString('vi-VN')} dân`
                : null
            ]
              .filter(Boolean)
              .join(' · ')
            layer.bindPopup(
              `<div class="pin-popup"><b>${tenXa}</b>` +
                (dongMoTa ? `<span>${dongMoTa}</span>` : '') +
                (maXa ? `<span>Mã xã: ${maXa}</span>` : '') +
                (p.sap_nhap ? `<span>Sáp nhập từ: ${p.sap_nhap}</span>` : '') +
                `</div>`
            )
          } else {
            const gp = p as GeoJsonProps
            layer.bindPopup(
              `<div class="pin-popup"><b>${gp.TinhThanh}</b>` +
                `<span>${gp.SoXa} xã/phường · ${gp.Dtich_km2.toLocaleString('vi-VN')} km²</span>` +
                `<span>Hợp nhất từ: ${gp.SapNhap}</span></div>`
            )
          }
        }
      }).addTo(map)
      // KHÔNG fitBounds ở đây nữa: bản đồ đã mở sẵn đúng khung tỉnh lúc khởi tạo (xem initMap).

      // ⚠️ BẮT BUỘC dùng 'zoomend', KHÔNG dùng 'zoom'/'zoomstart'.
      // Trong lúc đang animate zoom, Leaflet cố tình không cho canvas renderer vẽ lại
      // (Canvas._update() thoát sớm khi map._animatingZoom) và kéo giãn cả pane bằng CSS
      // transform trong 250ms. Gọi addLayer/removeLayer giữa lúc đó là ép Leaflet làm thêm
      // việc đúng vào khung thời gian vốn đã không đủ — làm hiện tượng "vỡ hình" khi zoom
      // NẶNG THÊM thay vì nhẹ đi. 'zoomend' chạy sau khi animation kết thúc, an toàn.
      map.on('zoomend', () => capNhatHienThiRanhGioi(map))
      // Áp ngay một lần: khung tỉnh lúc khởi tạo có thể đã ở mức zoom ≥ ngưỡng
      // (tỉnh nhỏ, màn hình lớn), lúc đó ranh giới phải ẩn ngay chứ không đợi người dùng
      // zoom lần đầu mới đúng trạng thái.
      capNhatHienThiRanhGioi(map)
    } catch (err) {
      console.error(err)
      boundaryError.value =
        'Không tải được lớp ranh giới — kiểm tra file public/data/lamdong-wards.geojson hoặc public/lamdong_tinh.geojson.'
    }
  }

  function destroyMap() {
    // Không cần off('zoomend') thủ công: map.remove() tự gỡ mọi listener gắn trên map.
    mapInstance.value?.remove()
    mapInstance.value = null
    sosOwnMarker = null
    teamMarker = null
    tuyenDoiLine = null
    daThuKhungTuyen = false
    boundaryLayer = null
    canhBaoLayer = null
  }

  return {
    mapInstance,
    soDiemHienThi,
    boundaryError,
    tileError,
    initMap,
    applyLayerVisibility,
    themMarkerBaoCao,
    capNhatMarkerSosCuaMinh,
    capNhatMarkerDoiCuuHo,
    capNhatTuyenDoiToiNanNhan,
    phongToToiSosCuaMinh,
    capNhatCanhBaoDuong,
    // F-SOS-07: khung bao ranh giới tỉnh — dùng chặn ghim báo hộ nằm ngoài tỉnh.
    // Ranh giới chưa tải xong (nạp sau lượt tile đầu) → dùng khung tỉnh tính sẵn.
    layKhungTinh: (): L.LatLngBounds | null =>
      boundaryLayer?.getBounds() ?? L.latLngBounds(KHUNG_TINH),
    destroyMap
  }
}