// Câu hỏi nhanh sau khi gửi SOS (CLAUDE.md Mục 15.37) — phát đúng body cho PATCH /api/sos/:id/triage.
import { describe, it, expect } from 'vitest'
import { mount, RouterLinkStub } from '@vue/test-utils'
import SosPhanLoaiPanel from './SosPhanLoaiPanel.vue'

function moPanel(type: 'fire' | 'flood' | 'landslide' | 'lost') {
  return mount(SosPhanLoaiPanel, {
    props: { type, dangGui: false },
    global: { stubs: { RouterLink: RouterLinkStub } }
  })
}

function nhan(w: ReturnType<typeof moPanel>, chu: string) {
  const nhanMuc = w.findAll('label.phan-loai-muc').find((l) => l.text().includes(chu))
  if (!nhanMuc) throw new Error('không có câu: ' + chu)
  return nhanMuc.find('input')
}

describe('SosPhanLoaiPanel', () => {
  it('cháy: hỏi cháy ở đâu TRƯỚC, chọn rừng thì hiện câu hỏi cháy rừng và gửi kèm fireLocation', async () => {
    const w = moPanel('fire')
    expect(w.find('form').exists()).toBe(false)
    expect(w.text()).toContain('Gọi ngay 114')

    await w.findAll('button.phan-loai-lua-chon').find((b) => b.text().includes('Rừng'))!.trigger('click')
    expect(w.text()).toContain('Lửa đang tiến về phía nhà dân')
    await nhan(w, 'Lửa đang tiến về phía nhà dân').setValue(true)
    await w.find('form').trigger('submit')

    expect(w.emitted('gui')?.[0]).toEqual([{ fireLocation: 'forest', items: ['tien_ve_khu_dan_cu'] }])
  })

  it('gửi kèm số người khi có nhập; số không hợp lệ thì bỏ', async () => {
    const w = moPanel('flood')
    await nhan(w, 'bị nước cuốn').setValue(true)
    await w.find('input[type="number"]').setValue(3)
    await w.find('form').trigger('submit')
    expect(w.emitted('gui')?.[0]).toEqual([{ items: ['duoi_nuoc'], peopleCount: 3 }])

    await w.find('input[type="number"]').setValue(0)
    await w.find('form').trigger('submit')
    expect(w.emitted('gui')?.[1]).toEqual([{ items: ['duoi_nuoc'] }])
  })

  it('bỏ chọn một câu thì không gửi câu đó', async () => {
    const w = moPanel('lost')
    const o = nhan(w, 'Trời sắp tối')
    await o.setValue(true)
    await o.setValue(false)
    await w.find('form').trigger('submit')
    expect(w.emitted('gui')?.[0]).toEqual([{ items: [] }])
  })

  it('sạt lở chỉ chặn đường: gợi ý dùng báo cáo chặn đường', async () => {
    const w = moPanel('landslide')
    expect(w.text()).not.toContain('Báo cáo sạt lở / chặn đường')
    await nhan(w, 'Chỉ chặn đường').setValue(true)
    expect(w.findComponent(RouterLinkStub).props('to')).toBe('/report')
  })

  it('nút Bỏ qua phát bo-qua, không gửi gì', async () => {
    const w = moPanel('flood')
    await w.findAll('button').find((b) => b.text() === 'Bỏ qua')!.trigger('click')
    expect(w.emitted('bo-qua')).toHaveLength(1)
    expect(w.emitted('gui')).toBeUndefined()
  })
  it('thu gọn để xem bản đồ (điện thoại), mở lại vẫn giữ lựa chọn đã chọn', async () => {
    // isVisible() chỉ đúng khi component gắn vào document.
    const w = mount(SosPhanLoaiPanel, {
      props: { type: 'flood', dangGui: false },
      global: { stubs: { RouterLink: RouterLinkStub } },
      attachTo: document.body
    })
    await nhan(w, 'bị nước cuốn').setValue(true)
    const nutThuGon = w.find('button.phan-loai-thu-gon')
    expect(nutThuGon.attributes('aria-expanded')).toBe('true')

    await nutThuGon.trigger('click')
    expect(w.find('section').classes()).toContain('thu-gon')
    expect(w.find('.phan-loai-than').isVisible()).toBe(false)
    expect(nutThuGon.attributes('aria-expanded')).toBe('false')

    await nutThuGon.trigger('click')
    expect(w.find('.phan-loai-than').isVisible()).toBe(true)
    await w.find('form').trigger('submit')
    expect(w.emitted('gui')?.[0]).toEqual([{ items: ['duoi_nuoc'] }])

    w.unmount()
  })
})
