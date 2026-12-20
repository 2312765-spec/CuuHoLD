// Test cho phần state quan trọng nhất với victim: gửi/huỷ/theo dõi SOS. useSos.ts trước đây
// không tồn tại — MapView.vue gọi thẳng guiSos() rồi bỏ quên kết quả. Các test này khoá lại
// đúng hành vi đã thêm: lưu kết quả, lọc đúng sự kiện socket của mình, và luồng hàng đợi
// offline (gửi tạm → thay bằng dữ liệu thật khi có mạng).

import { defineComponent, h } from 'vue'
import { mount, flushPromises, type VueWrapper } from '@vue/test-utils'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { useSos } from './useSos'
import * as sosService from '@/services/sosService'
import type { CreateSosResult, CancelSosResult, SosRequest, RouteResult } from '@/types'

vi.mock('@/services/sosService', () => ({
  guiSos: vi.fn(),
  huySos: vi.fn(),
  xemChiTietSos: vi.fn(),
  xemSosDangHoatDongCuaToi: vi.fn(),
  layTuyenDoiToiNanNhan: vi.fn(),
  guiPhanLoaiSos: vi.fn()
}))

// useSos() gọi onUnmounted() để dọn interval polling — cần một component instance THẬT
// (không phải effectScope trần) để hook đó gắn được, nên dùng @vue/test-utils mount().
let wrapper: VueWrapper | null = null

function setupUseSos() {
  let ketQua!: ReturnType<typeof useSos>
  wrapper = mount(
    defineComponent({
      setup() {
        ketQua = useSos()
        return () => h('div')
      }
    })
  )
  return ketQua
}

const KET_QUA_MAU: CreateSosResult = {
  id: 'sos-1',
  type: 'flood',
  status: 'pending',
  ward_code: '24781',
  created_at: '2026-01-01T00:00:00.000Z',
  cancel_deadline: '2026-01-01T00:03:00.000Z',
  location_estimated: false
}

describe('useSos', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  afterEach(() => {
    wrapper?.unmount() // dọn interval polling, tránh rò rỉ giữa các test
    wrapper = null
  })

  it('guiYeuCauSos() lưu lại kết quả — trước đây bị bỏ qua nên victim không theo dõi được', async () => {
    vi.mocked(sosService.guiSos).mockResolvedValue(KET_QUA_MAU)
    const sos = setupUseSos()

    await sos.guiYeuCauSos({ lat: 11.9, lng: 108.4, type: 'flood' })

    expect(sos.activeSos.value).toMatchObject({
      id: 'sos-1',
      type: 'flood',
      status: 'pending',
      lat: 11.9,
      lng: 108.4
    })
    expect(sos.dangGui.value).toBe(false)
    expect(sos.dangHoatDong.value).toBe(true)
  })

  it('guiYeuCauSos() lưu lại locationEstimated từ response server (fix P0 an toàn — cảnh báo vị trí ước tính)', async () => {
    vi.mocked(sosService.guiSos).mockResolvedValue({ ...KET_QUA_MAU, location_estimated: true })
    const sos = setupUseSos()

    await sos.guiYeuCauSos({ lat: 11.94, lng: 108.44, type: 'flood', locationEstimated: true })

    expect(sos.activeSos.value?.locationEstimated).toBe(true)
  })

  it('dangHoatDong là false khi SOS đã ở trạng thái kết thúc (resolved/cancelled/false_alarm)', async () => {
    vi.mocked(sosService.guiSos).mockResolvedValue({ ...KET_QUA_MAU, status: 'resolved' })
    const sos = setupUseSos()

    await sos.guiYeuCauSos({ lat: 11.9, lng: 108.4, type: 'flood' })

    expect(sos.dangHoatDong.value).toBe(false)
  })

  it('huyYeuCauSos() cập nhật đúng trạng thái trả về từ server', async () => {
    vi.mocked(sosService.guiSos).mockResolvedValue(KET_QUA_MAU)
    const ketQuaHuy: CancelSosResult = {
      sosId: 'sos-1',
      status: 'cancelled',
      penaltyApplied: false,
      accountFlagged: false
    }
    vi.mocked(sosService.huySos).mockResolvedValue(ketQuaHuy)

    const sos = setupUseSos()
    await sos.guiYeuCauSos({ lat: 11.9, lng: 108.4, type: 'flood' })
    const result = await sos.huyYeuCauSos('mistake')

    expect(result).toEqual(ketQuaHuy)
    expect(sos.activeSos.value?.status).toBe('cancelled')
    expect(sos.dangHoatDong.value).toBe(false)
    expect(sos.dangHuy.value).toBe(false)
  })

  it('capNhatTuSocket() bỏ qua sự kiện của SOS khác, chỉ áp dụng đúng SOS đang theo dõi', async () => {
    vi.mocked(sosService.guiSos).mockResolvedValue(KET_QUA_MAU)
    const sos = setupUseSos()
    await sos.guiYeuCauSos({ lat: 11.9, lng: 108.4, type: 'flood' })

    const boQua = sos.capNhatTuSocket({
      sosId: 'sos-khac',
      status: 'assigned',
      wardCode: '24781',
      updatedAt: '2026-01-01T00:01:00.000Z'
    })
    expect(boQua).toBe(false)
    expect(sos.activeSos.value?.status).toBe('pending')

    const apDung = sos.capNhatTuSocket({
      sosId: 'sos-1',
      status: 'assigned',
      wardCode: '24781',
      updatedAt: '2026-01-01T00:01:00.000Z'
    })
    expect(apDung).toBe(true)
    expect(sos.activeSos.value?.status).toBe('assigned')
  })

  it('datSosChoGui() rồi ghiNhanKetQuaThatTuHangDoi() thay id tạm bằng dữ liệu thật (luồng hàng đợi offline)', () => {
    const sos = setupUseSos()

    sos.datSosChoGui({ localId: 'local-1', lat: 11.9, lng: 108.4, type: 'flood', locationEstimated: false })
    expect(sos.activeSos.value?.localId).toBe('local-1')
    expect(sos.activeSos.value?.status).toBe('pending')
    expect(sos.dangHoatDong.value).toBe(true)

    sos.ghiNhanKetQuaThatTuHangDoi(KET_QUA_MAU, 11.9, 108.4)

    expect(sos.activeSos.value?.id).toBe('sos-1')
    expect(sos.activeSos.value?.localId).toBeUndefined()
  })

  it('datSosChoGui() với taoLuc tính cancelDeadline từ thời điểm gốc, không phải lúc gọi lại (khôi phục sau F5)', () => {
    const sos = setupUseSos()
    // Item đã nằm trong hàng đợi offline từ 2 phút trước (còn 1 phút miễn phạt) — nếu tính
    // sai từ "bây giờ" sẽ vô tình cho thêm 3 phút mới, sai với hạn huỷ miễn phạt thật.
    const taoLuc = new Date(Date.now() - 2 * 60_000).toISOString()

    sos.datSosChoGui({ localId: 'local-1', lat: 11.9, lng: 108.4, type: 'flood', locationEstimated: true, taoLuc })

    expect(sos.activeSos.value?.locationEstimated).toBe(true)
    expect(sos.activeSos.value?.createdAt).toBe(taoLuc)
    expect(sos.activeSos.value?.cancelDeadline).toBe(
      new Date(new Date(taoLuc).getTime() + 3 * 60_000).toISOString()
    )
  })

  it('dongTheoDoi() xoá thẻ theo dõi hiện tại', async () => {
    vi.mocked(sosService.guiSos).mockResolvedValue(KET_QUA_MAU)
    const sos = setupUseSos()
    await sos.guiYeuCauSos({ lat: 11.9, lng: 108.4, type: 'flood' })

    sos.dongTheoDoi()

    expect(sos.activeSos.value).toBeNull()
  })

  // ---- Fix #2 (CLAUDE.md Mục 15.11): victim thấy đội cứu hộ đang tới ----
  const CHI_TIET_MAU: SosRequest = {
    id: 'sos-1',
    victim_id: 'victim-1',
    type: 'flood',
    status: 'assigned',
    description: null,
    image_url: null,
    ward_code: '24781',
    cancel_deadline: '2026-01-01T00:03:00.000Z',
    location_estimated: false,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:01:00.000Z',
    resolved_at: null,
    lat: 11.9,
    lng: 108.4,
    assigned_team_id: 'team-1',
    team_lat: 11.95,
    team_lng: 108.45
  }

  it('khoiPhucSosDangHoatDong() mang theo toạ độ đội được giao', async () => {
    vi.mocked(sosService.xemSosDangHoatDongCuaToi).mockResolvedValue(CHI_TIET_MAU)
    const sos = setupUseSos()

    await sos.khoiPhucSosDangHoatDong()

    // assignedTeamId từng bị bỏ quên ở đây — chỉ gán qua socket 'sos:updated', nên F5 đúng
    // lúc miss socket khiến victim mất luôn dấu hiệu "đã có đội" (badge 🚑 lẫn ETA mới thêm).
    expect(sos.activeSos.value).toMatchObject({
      teamLat: 11.95,
      teamLng: 108.45,
      assignedTeamId: 'team-1'
    })
  })

  it('mỗi lượt poll cập nhật toạ độ đội — đội di chuyển thì marker đi theo', async () => {
    vi.useFakeTimers()
    try {
      vi.mocked(sosService.guiSos).mockResolvedValue(KET_QUA_MAU)
      vi.mocked(sosService.xemChiTietSos).mockResolvedValue({
        ...CHI_TIET_MAU,
        team_lat: 11.93,
        team_lng: 108.43
      })
      const sos = setupUseSos()
      await sos.guiYeuCauSos({ lat: 11.9, lng: 108.4, type: 'flood' })

      await vi.advanceTimersByTimeAsync(20000)

      expect(sos.activeSos.value).toMatchObject({
        status: 'assigned',
        teamLat: 11.93,
        teamLng: 108.43,
        // Cùng lý do với test khoiPhucSosDangHoatDong() ở trên — poll cũng từng quên gán.
        assignedTeamId: 'team-1'
      })
    } finally {
      vi.useRealTimers()
    }
  })

  // ---- Đường đội cứu hộ đang tới (kiểu Grab) + làm mới NGAY khi vừa được giao đội ----
  // Bản deploy 11/2026: nạn nhân vừa gửi SOS (đã được tự động giao đội ngay lúc tạo) phải chờ tới 20 giây mới
  // thấy đội — nhìn như "không hiện gì". Giờ làm mới ngay, và kèm luôn đường đi + thời gian đến.
  const TUYEN: RouteResult = {
    distance_meters: 3100,
    duration_seconds: 228,
    geometry: [
      [11.95, 108.45],
      [11.9, 108.4]
    ],
    instructions: []
  }

  it('lượt poll: đã có đội + vị trí đội → tải tuyến đội → nạn nhân và lưu vào activeSos.tuyenDoi', async () => {
    vi.useFakeTimers()
    try {
      vi.mocked(sosService.guiSos).mockResolvedValue(KET_QUA_MAU) // pending
      vi.mocked(sosService.xemChiTietSos).mockResolvedValue(CHI_TIET_MAU)
      vi.mocked(sosService.layTuyenDoiToiNanNhan).mockResolvedValue(TUYEN)
      const sos = setupUseSos()
      await sos.guiYeuCauSos({ lat: 11.9, lng: 108.4, type: 'flood' })
      expect(sos.activeSos.value?.tuyenDoi).toBeUndefined()

      await vi.advanceTimersByTimeAsync(20000)

      expect(sosService.layTuyenDoiToiNanNhan).toHaveBeenCalledWith('sos-1')
      expect(sos.activeSos.value?.tuyenDoi).toEqual(TUYEN)
    } finally {
      vi.useRealTimers()
    }
  })

  it('SOS vừa gửi ĐÃ được tự động giao đội → làm mới ngay (không chờ 20 giây): thấy vị trí đội + tuyến', async () => {
    vi.mocked(sosService.guiSos).mockResolvedValue({ ...KET_QUA_MAU, status: 'assigned' })
    vi.mocked(sosService.xemChiTietSos).mockResolvedValue(CHI_TIET_MAU)
    vi.mocked(sosService.layTuyenDoiToiNanNhan).mockResolvedValue(TUYEN)
    const sos = setupUseSos()

    await sos.guiYeuCauSos({ lat: 11.9, lng: 108.4, type: 'flood' })
    await flushPromises()

    expect(sos.activeSos.value).toMatchObject({
      teamLat: 11.95,
      teamLng: 108.45,
      assignedTeamId: 'team-1',
      tuyenDoi: TUYEN
    })
  })

  it('SOS vẫn pending (chưa có đội) → không hỏi server hay tải tuyến ngay lúc gửi', async () => {
    vi.mocked(sosService.guiSos).mockResolvedValue(KET_QUA_MAU)
    const sos = setupUseSos()

    await sos.guiYeuCauSos({ lat: 11.9, lng: 108.4, type: 'flood' })
    await flushPromises()

    expect(sosService.xemChiTietSos).not.toHaveBeenCalled()
    expect(sosService.layTuyenDoiToiNanNhan).not.toHaveBeenCalled()
  })

  it('socket báo vừa được giao đội (commander phân công tay) → làm mới ngay, không chờ lượt poll', async () => {
    vi.mocked(sosService.guiSos).mockResolvedValue(KET_QUA_MAU)
    vi.mocked(sosService.xemChiTietSos).mockResolvedValue(CHI_TIET_MAU)
    vi.mocked(sosService.layTuyenDoiToiNanNhan).mockResolvedValue(TUYEN)
    const sos = setupUseSos()
    await sos.guiYeuCauSos({ lat: 11.9, lng: 108.4, type: 'flood' })

    sos.capNhatTuSocket({
      sosId: 'sos-1',
      status: 'assigned',
      wardCode: '24781',
      assignedTeamId: 'team-1',
      updatedAt: '2026-01-01T00:01:00.000Z'
    })
    await flushPromises()

    expect(sos.activeSos.value).toMatchObject({ teamLat: 11.95, tuyenDoi: TUYEN })
  })

  // Mục 15.41: socket giờ tới máy nạn nhân thật (phòng sos:{id}) → phải tận dụng, không chờ poll 20 giây.
  it('socket báo ĐỔI đội (commander giao lại) → làm mới ngay, nạn nhân thấy đội mới', async () => {
    vi.mocked(sosService.guiSos).mockResolvedValue(KET_QUA_MAU)
    vi.mocked(sosService.xemChiTietSos).mockResolvedValue(CHI_TIET_MAU)
    vi.mocked(sosService.layTuyenDoiToiNanNhan).mockResolvedValue(TUYEN)
    const sos = setupUseSos()
    await sos.guiYeuCauSos({ lat: 11.9, lng: 108.4, type: 'flood' })
    const goi = { sosId: 'sos-1', wardCode: '24781', updatedAt: '2026-01-01T00:01:00.000Z' }
    sos.capNhatTuSocket({ ...goi, status: 'assigned', assignedTeamId: 'team-1' })
    await flushPromises()
    const truoc = vi.mocked(sosService.xemChiTietSos).mock.calls.length

    // Server thật lúc này trả đội mới.
    vi.mocked(sosService.xemChiTietSos).mockResolvedValueOnce({ ...CHI_TIET_MAU, assigned_team_id: 'team-2' })
    sos.capNhatTuSocket({ ...goi, status: 'assigned', assignedTeamId: 'team-2', previousTeamId: 'team-1' })
    await flushPromises()

    expect(vi.mocked(sosService.xemChiTietSos).mock.calls.length).toBe(truoc + 1)
    expect(sos.activeSos.value?.assignedTeamId).toBe('team-2')
  })

  it('socket báo đổi trạng thái (đang di chuyển / đã tới) → làm mới ngay', async () => {
    vi.mocked(sosService.guiSos).mockResolvedValue(KET_QUA_MAU)
    vi.mocked(sosService.xemChiTietSos).mockResolvedValue(CHI_TIET_MAU)
    vi.mocked(sosService.layTuyenDoiToiNanNhan).mockResolvedValue(TUYEN)
    const sos = setupUseSos()
    await sos.guiYeuCauSos({ lat: 11.9, lng: 108.4, type: 'flood' })
    const goi = { sosId: 'sos-1', wardCode: '24781', updatedAt: '2026-01-01T00:01:00.000Z', assignedTeamId: 'team-1' }
    sos.capNhatTuSocket({ ...goi, status: 'assigned' })
    await flushPromises()
    const truoc = vi.mocked(sosService.xemChiTietSos).mock.calls.length

    vi.mocked(sosService.xemChiTietSos).mockResolvedValueOnce({ ...CHI_TIET_MAU, status: 'arrived' })
    sos.capNhatTuSocket({ ...goi, status: 'arrived' })
    await flushPromises()

    expect(vi.mocked(sosService.xemChiTietSos).mock.calls.length).toBe(truoc + 1)
    expect(sos.activeSos.value?.status).toBe('arrived')
  })

  // Lượt tải chi tiết bắt đầu TRƯỚC khi socket báo 'resolved' nhưng trả về SAU: trước đây ghi đè lại
  // trạng thái cũ, mà poll đã dừng (dungTheoDoi) nên thẻ theo dõi kẹt "đang hoạt động" mãi.
  it('kết quả tải cũ về sau socket mới → không ghi đè trạng thái socket vừa báo', async () => {
    vi.mocked(sosService.guiSos).mockResolvedValue(KET_QUA_MAU)
    vi.mocked(sosService.xemChiTietSos).mockResolvedValue(CHI_TIET_MAU)
    vi.mocked(sosService.layTuyenDoiToiNanNhan).mockResolvedValue(TUYEN)
    const sos = setupUseSos()
    await sos.guiYeuCauSos({ lat: 11.9, lng: 108.4, type: 'flood' })
    await flushPromises()
    const goi = { sosId: 'sos-1', wardCode: '24781', updatedAt: '2026-01-01T00:01:00.000Z', assignedTeamId: 'team-1' }

    let traVe!: (v: SosRequest) => void
    vi.mocked(sosService.xemChiTietSos).mockReturnValueOnce(new Promise<SosRequest>((r) => { traVe = r }))
    sos.capNhatTuSocket({ ...goi, status: 'arrived' }) // bắt đầu tải chi tiết, chưa trả về
    sos.capNhatTuSocket({ ...goi, status: 'resolved' })
    traVe({ ...CHI_TIET_MAU, status: 'arrived' })
    await flushPromises()

    expect(sos.activeSos.value?.status).toBe('resolved')
  })

  it('lần tải tuyến sau thất bại (null do ORS chập chờn) → GIỮ tuyến cũ, không để đường biến mất', async () => {
    vi.useFakeTimers()
    try {
      vi.mocked(sosService.guiSos).mockResolvedValue(KET_QUA_MAU)
      vi.mocked(sosService.xemChiTietSos).mockResolvedValue(CHI_TIET_MAU)
      vi.mocked(sosService.layTuyenDoiToiNanNhan)
        .mockResolvedValueOnce(TUYEN)
        .mockResolvedValueOnce(null)
      const sos = setupUseSos()
      await sos.guiYeuCauSos({ lat: 11.9, lng: 108.4, type: 'flood' })

      await vi.advanceTimersByTimeAsync(20000) // lượt 1: có tuyến
      await vi.advanceTimersByTimeAsync(20000) // lượt 2: null

      expect(sosService.layTuyenDoiToiNanNhan).toHaveBeenCalledTimes(2)
      expect(sos.activeSos.value?.tuyenDoi).toEqual(TUYEN)
    } finally {
      vi.useRealTimers()
    }
  })

  it('đội chưa gửi GPS (không có vị trí đội) → không tải tuyến', async () => {
    vi.useFakeTimers()
    try {
      vi.mocked(sosService.guiSos).mockResolvedValue(KET_QUA_MAU)
      vi.mocked(sosService.xemChiTietSos).mockResolvedValue({
        ...CHI_TIET_MAU,
        team_lat: null,
        team_lng: null
      })
      const sos = setupUseSos()
      await sos.guiYeuCauSos({ lat: 11.9, lng: 108.4, type: 'flood' })

      await vi.advanceTimersByTimeAsync(20000)

      expect(sosService.layTuyenDoiToiNanNhan).not.toHaveBeenCalled()
      expect(sos.activeSos.value?.tuyenDoi ?? null).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it('đội đã tới nơi (arrived) hoặc SOS kết thúc → xoá tuyến, không còn đường để vẽ', async () => {
    vi.useFakeTimers()
    try {
      vi.mocked(sosService.guiSos).mockResolvedValue(KET_QUA_MAU)
      vi.mocked(sosService.xemChiTietSos).mockResolvedValueOnce(CHI_TIET_MAU)
      vi.mocked(sosService.layTuyenDoiToiNanNhan).mockResolvedValue(TUYEN)
      const sos = setupUseSos()
      await sos.guiYeuCauSos({ lat: 11.9, lng: 108.4, type: 'flood' })
      await vi.advanceTimersByTimeAsync(20000)
      expect(sos.activeSos.value?.tuyenDoi).toEqual(TUYEN)

      vi.mocked(sosService.xemChiTietSos).mockResolvedValueOnce({
        ...CHI_TIET_MAU,
        status: 'arrived'
      })
      await vi.advanceTimersByTimeAsync(20000)
      expect(sos.activeSos.value?.tuyenDoi ?? null).toBeNull()

      // đã kết thúc → dừng poll luôn
      vi.mocked(sosService.xemChiTietSos).mockResolvedValueOnce({
        ...CHI_TIET_MAU,
        status: 'resolved'
      })
      await vi.advanceTimersByTimeAsync(20000)
      const soLanHoi = vi.mocked(sosService.xemChiTietSos).mock.calls.length
      await vi.advanceTimersByTimeAsync(60000)
      expect(vi.mocked(sosService.xemChiTietSos).mock.calls.length).toBe(soLanHoi)
    } finally {
      vi.useRealTimers()
    }
  })

  it('khoiPhucSosDangHoatDong() (sau F5) cũng tải tuyến ngay, không đợi lượt poll', async () => {
    vi.mocked(sosService.xemSosDangHoatDongCuaToi).mockResolvedValue(CHI_TIET_MAU)
    vi.mocked(sosService.layTuyenDoiToiNanNhan).mockResolvedValue(TUYEN)
    const sos = setupUseSos()

    await sos.khoiPhucSosDangHoatDong()
    await flushPromises()

    expect(sosService.layTuyenDoiToiNanNhan).toHaveBeenCalledWith('sos-1')
    expect(sos.activeSos.value?.tuyenDoi).toEqual(TUYEN)
  })

  // Câu hỏi phân loại mức độ (CLAUDE.md Mục 15.37) — hỏi SAU khi gửi, mỗi SOS chỉ hỏi 1 lần.
  describe('câu hỏi phân loại', () => {
    beforeEach(() => localStorage.clear())

    it('SOS vừa gửi: cần hỏi; gửi câu trả lời xong thì thôi hỏi', async () => {
      vi.mocked(sosService.guiSos).mockResolvedValue(KET_QUA_MAU)
      vi.mocked(sosService.guiPhanLoaiSos).mockResolvedValue({
        sosId: 'sos-1', severity: 4, severitySource: 'triage', peopleCount: 2
      })
      const sos = setupUseSos()
      await sos.guiYeuCauSos({ lat: 11.9, lng: 108.4, type: 'flood' })
      expect(sos.canHoiPhanLoai.value).toBe(true)

      await sos.guiPhanLoai({ items: ['duoi_nuoc'], peopleCount: 2 })

      expect(sosService.guiPhanLoaiSos).toHaveBeenCalledWith('sos-1', { items: ['duoi_nuoc'], peopleCount: 2 })
      expect(sos.canHoiPhanLoai.value).toBe(false)
    })

    it('gửi câu trả lời lỗi thì vẫn hỏi lại được, không mất SOS', async () => {
      vi.mocked(sosService.guiSos).mockResolvedValue(KET_QUA_MAU)
      vi.mocked(sosService.guiPhanLoaiSos).mockRejectedValue(new Error('mất mạng'))
      const sos = setupUseSos()
      await sos.guiYeuCauSos({ lat: 11.9, lng: 108.4, type: 'flood' })

      await sos.guiPhanLoai({ items: [] })

      expect(sos.canHoiPhanLoai.value).toBe(true)
      expect(sos.activeSos.value?.id).toBe('sos-1')
    })

    it('bỏ qua được ghi nhớ — F5 không hỏi lại', async () => {
      vi.mocked(sosService.guiSos).mockResolvedValue(KET_QUA_MAU)
      const sos = setupUseSos()
      await sos.guiYeuCauSos({ lat: 11.9, lng: 108.4, type: 'flood' })
      sos.boQuaPhanLoai()
      expect(sos.canHoiPhanLoai.value).toBe(false)
      wrapper?.unmount()

      vi.mocked(sosService.xemSosDangHoatDongCuaToi).mockResolvedValue({ ...CHI_TIET_MAU, id: 'sos-1', triage_answers: null })
      const sauF5 = setupUseSos()
      await sauF5.khoiPhucSosDangHoatDong()
      expect(sauF5.canHoiPhanLoai.value).toBe(false)
    })

    it('khôi phục sau F5: đã trả lời trên server thì không hỏi, chưa thì hỏi', async () => {
      vi.mocked(sosService.xemSosDangHoatDongCuaToi).mockResolvedValue({
        ...CHI_TIET_MAU,
        triage_answers: { items: [], answeredAt: '2026-01-01T00:01:00.000Z' }
      })
      const daTraLoi = setupUseSos()
      await daTraLoi.khoiPhucSosDangHoatDong()
      expect(daTraLoi.canHoiPhanLoai.value).toBe(false)
      wrapper?.unmount()

      vi.mocked(sosService.xemSosDangHoatDongCuaToi).mockResolvedValue({ ...CHI_TIET_MAU, triage_answers: null })
      const chuaTraLoi = setupUseSos()
      await chuaTraLoi.khoiPhucSosDangHoatDong()
      expect(chuaTraLoi.canHoiPhanLoai.value).toBe(true)
    })

    it('SOS còn nằm trong hàng đợi offline: chưa hỏi (chưa có id trên server)', () => {
      const sos = setupUseSos()
      sos.datSosChoGui({ localId: 'l1', lat: 11.9, lng: 108.4, type: 'flood', locationEstimated: false })
      expect(sos.canHoiPhanLoai.value).toBe(false)
    })
  })
})
