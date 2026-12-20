import { describe, it, expect } from 'vitest'
import { thoatHtml } from './thoatHtml'

describe('thoatHtml', () => {
  it('thoát 5 ký tự đặc biệt của HTML', () => {
    expect(thoatHtml(`<img src=x onerror="a('b')">&`)).toBe(
      '&lt;img src=x onerror=&quot;a(&#39;b&#39;)&quot;&gt;&amp;'
    )
  })

  it('giữ nguyên chữ tiếng Việt và chuỗi rỗng', () => {
    expect(thoatHtml('Nguyễn Văn A')).toBe('Nguyễn Văn A')
    expect(thoatHtml('')).toBe('')
  })

  it('nhận null/undefined/số mà không ném lỗi', () => {
    expect(thoatHtml(null)).toBe('')
    expect(thoatHtml(undefined)).toBe('')
    expect(thoatHtml(12)).toBe('12')
  })
})
