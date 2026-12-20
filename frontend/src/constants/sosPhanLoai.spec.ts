import { describe, it, expect } from 'vitest'
import { CAP_MAC_DINH, NHOM_PHAN_LOAI, nhanCauTraLoi, nhomCauHoi } from './sosPhanLoai'
import { MUC_DO_THEO_CAP } from './sosMucDo'
import * as BE from '../../../backend/src/sos/triage/sos-triage'

// Backend tính cấp, frontend hiện câu hỏi: hai bảng phải trùng khít (CLAUDE.md Mục 15.37).
describe('câu hỏi phân loại SOS khớp backend', () => {
  it('cấp mặc định theo loại', () => {
    expect(CAP_MAC_DINH).toEqual(BE.DEFAULT_SEVERITY)
  })

  it('từng nhóm câu hỏi: cùng mã, cùng câu chữ, cùng cấp', () => {
    expect(NHOM_PHAN_LOAI).toEqual(BE.TRIAGE_GROUPS)
  })

  // Bảng cũ (trước Mục 15.37) xếp loại → mức độ cố định. Cấp mặc định phải cho ra ĐÚNG mức cũ, để SOS
  // nạn nhân bỏ qua câu hỏi vẫn xếp y như trước — không ca nào bị hạ cấp.
  it('cấp mặc định cho ra đúng mức độ của bảng cũ', () => {
    const BANG_CU = {
      drowning: 'nguy-kich', fire: 'nguy-kich', landslide: 'nguy-kich',
      flood: 'nang', medical: 'nang', accident: 'nang',
      lost: 'vua', adventure: 'vua',
      agricultural: 'nhe', other: 'nhe'
    } as const
    for (const [type, mucDo] of Object.entries(BANG_CU)) {
      expect(MUC_DO_THEO_CAP[CAP_MAC_DINH[type as keyof typeof BANG_CU]]).toBe(mucDo)
    }
  })

  it('chọn nhóm cháy theo nơi cháy', () => {
    expect(nhomCauHoi('fire', 'forest')).toBe('fire_forest')
    expect(nhomCauHoi('fire')).toBe('fire_building')
    expect(nhomCauHoi('flood', 'forest')).toBe('flood')
  })

  it('đọc lại câu trả lời thành câu chữ; mã lạ giữ nguyên', () => {
    expect(nhanCauTraLoi('flood', undefined, ['duoi_nuoc', 'xyz'])).toEqual([
      'Có người đang ở dưới nước hoặc bị nước cuốn',
      'xyz'
    ])
  })
})
