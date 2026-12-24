import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { coDauHieuAi, mucAiCuaAnh, moTaAnh, NGUONG_AI_CAO, tomTatXacMinh } from './xacMinhBaoCao'
import type { ReportPhotoInfo } from '@/types'

const anh = (over: Partial<ReportPhotoInfo> = {}): ReportPhotoInfo => ({
  position: 1,
  heading_deg: 45,
  captured_at: '2026-12-13T08:05:00.000Z',
  accuracy_m: 8,
  ai_score: null,
  ai_signals: [],
  ...over
})

describe('mucAiCuaAnh', () => {
  it('chưa chấm (null) → "chua", KHÔNG phải "thap": thiếu điểm không có nghĩa là ảnh thật', () => {
    expect(mucAiCuaAnh(anh())).toBe('chua')
  })
  it('điểm thấp / vừa / cao theo ngưỡng 0.4 và ngưỡng gắn cờ', () => {
    expect(mucAiCuaAnh(anh({ ai_score: 0.1 }))).toBe('thap')
    expect(mucAiCuaAnh(anh({ ai_score: 0.39 }))).toBe('thap')
    expect(mucAiCuaAnh(anh({ ai_score: 0.4 }))).toBe('vua')
    expect(mucAiCuaAnh(anh({ ai_score: 0.62 }))).toBe('vua')
    expect(mucAiCuaAnh(anh({ ai_score: 0.68 }))).toBe('cao')
    expect(mucAiCuaAnh(anh({ ai_score: 1 }))).toBe('cao')
  })
  it('metadata khai do AI tạo → "cao" bất kể điểm', () => {
    expect(mucAiCuaAnh(anh({ ai_signals: ['iptc_ai_source'], ai_score: 0.05 }))).toBe('cao')
    expect(mucAiCuaAnh(anh({ ai_signals: ['ai_generator_name'] }))).toBe('cao')
  })
})

describe('coDauHieuAi', () => {
  it('có ít nhất một ảnh mức cao', () => {
    expect(coDauHieuAi([anh(), anh({ ai_score: 0.9 })])).toBe(true)
  })
  it('không ảnh nào mức cao (kể cả mức vừa/chưa chấm) → false', () => {
    expect(coDauHieuAi([anh(), anh({ ai_score: 0.5 })])).toBe(false)
    expect(coDauHieuAi([])).toBe(false)
  })
})

describe('moTaAnh', () => {
  it('hướng (tên + độ), sai số GPS, điểm AI', () => {
    const t = moTaAnh(anh({ heading_deg: 45, accuracy_m: 8, ai_score: 0.123 }))
    expect(t).toContain('Đông Bắc')
    expect(t).toContain('45°')
    expect(t).toContain('±8 m')
    expect(t).toContain('AI 12%')
  })
  it('thiếu số đo → nói rõ là không có, không để trống im lặng', () => {
    const t = moTaAnh(anh({ heading_deg: null, captured_at: null, accuracy_m: null }))
    expect(t).toContain('không rõ hướng')
    expect(t).toContain('chưa kiểm tra AI')
  })
})

describe('tomTatXacMinh', () => {
  it('3 mức + báo cáo cũ chưa đối chiếu', () => {
    expect(tomTatXacMinh({ level: 'ok', flags: [] }).nhan).toMatch(/Khớp/)
    expect(tomTatXacMinh({ level: 'warn', flags: ['gps_missing'] }).nhan).toMatch(/xem kỹ/)
    expect(tomTatXacMinh({ level: 'risk', flags: ['reused_photo'] }).nhan).toMatch(/Nghi ngờ/)
    expect(tomTatXacMinh({ level: null, flags: [] }).nhan).toMatch(/Chưa đối chiếu/)
  })
  it('lớp CSS theo mức để tô màu', () => {
    expect(tomTatXacMinh({ level: 'ok', flags: [] }).lop).toBe('ver--ok')
    expect(tomTatXacMinh({ level: 'warn', flags: [] }).lop).toBe('ver--warn')
    expect(tomTatXacMinh({ level: 'risk', flags: [] }).lop).toBe('ver--risk')
    expect(tomTatXacMinh({ level: null, flags: [] }).lop).toBe('ver--none')
  })
})

// Lệch nhau thì commander thấy báo cáo bị gắn cờ mà không ảnh nào hiện đỏ.
describe('ngưỡng ảnh nghi AI', () => {
  it('trùng ngưỡng của mô hình đang dùng (ml/ai-detector/lite)', () => {
    const { threshold } = JSON.parse(
      readFileSync('../ml/ai-detector/lite/model/head.json', 'utf8')
    ) as { threshold: number }
    expect(NGUONG_AI_CAO).toBeCloseTo(threshold, 3)
  })
})
