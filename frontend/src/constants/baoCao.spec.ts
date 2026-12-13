import { describe, it, expect } from 'vitest'
import { SO_ANH_TOI_DA, SO_ANH_TOI_THIEU } from './baoCao'
import * as BE from '../../../backend/src/hazard-reports/verification/capture-set'

// Lệch nhau thì người dùng chụp đủ ảnh theo giao diện nhưng server từ chối (hoặc ngược lại).
describe('số ảnh báo cáo — khớp với backend', () => {
  it('SO_ANH_TOI_THIEU / SO_ANH_TOI_DA trùng MIN_PHOTOS / MAX_PHOTOS', () => {
    expect(SO_ANH_TOI_THIEU).toBe(BE.MIN_PHOTOS)
    expect(SO_ANH_TOI_DA).toBe(BE.MAX_PHOTOS)
  })
})
