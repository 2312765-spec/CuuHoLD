// Thanh "Cài ứng dụng" chỉ hiện SAU lần tương tác đầu tiên (chạm/cuộn/gõ phím). Trước đây nó hiện
// ngay khi trình duyệt bắn 'beforeinstallprompt' (lúc service worker vừa đăng ký xong, cuối giai
// đoạn tải trang) — Lighthouse tính nó là nội dung lớn nhất hiện muộn nhất, đẩy LCP lên
// (NF-PERF-02), và nó chen vào đúng lúc người dùng còn đang đọc trang.
import { describe, it, expect, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createRouter, createMemoryHistory } from 'vue-router'
import InstallPromptBar from './InstallPromptBar.vue'

async function gan() {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/', name: 'home', component: { template: '<div />' } }]
  })
  await router.push('/')
  const w = mount(InstallPromptBar, { global: { plugins: [router] }, attachTo: document.body })
  // Trình duyệt báo app đủ điều kiện cài đặt.
  const e = new Event('beforeinstallprompt')
  Object.assign(e, { prompt: async () => undefined, userChoice: Promise.resolve({ outcome: 'dismissed' }) })
  window.dispatchEvent(e)
  await flushPromises()
  return w
}

describe('InstallPromptBar — chỉ hiện sau lần tương tác đầu tiên', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} })
    })
  })

  it('đủ điều kiện cài nhưng người dùng chưa chạm/cuộn → chưa hiện', async () => {
    const w = await gan()
    expect(w.find('.install-bar').exists()).toBe(false)
    w.unmount()
  })

  it.each(['pointerdown', 'keydown', 'scroll'])('sau sự kiện %s đầu tiên → hiện', async (loai) => {
    const w = await gan()
    window.dispatchEvent(new Event(loai))
    await flushPromises()
    expect(w.find('.install-bar').exists()).toBe(true)
    w.unmount()
  })
})
