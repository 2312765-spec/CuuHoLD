import { fileURLToPath, URL } from 'node:url'
import { defineConfig, type Plugin } from 'vite'
import vue from '@vitejs/plugin-vue'
import { VitePWA } from 'vite-plugin-pwa'
// File này CHỈ được chứa hằng số thuần (không import.meta.env) — xem comment đầu file
// tileProvider.ts để biết lý do: import.meta.env không tồn tại đúng cách trong ngữ cảnh
// Node của vite.config.ts, import nhầm file có dùng nó sẽ làm vỡ ngay lúc build/dev.
import { TILE_HOST_PATTERN, PROXY_TILE_PATTERN, STADIA_HOST_PATTERN } from './src/constants/tileProvider'

// Đo được: /data/lamdong-wards.geojson (file nặng nhất khi mở /map) đi NGUYÊN 1,1 MB qua
// `vite preview` — trong khi gzip chỉ còn ~270 KB. Nguyên nhân (đã kiểm chứng bằng curl và đọc
// source Vite 5.4): preview gửi Content-Type 'application/geo+json', mà bộ nén của nó chỉ nén
// loại khớp /text|javascript|\/json|xml/ — '+json' không khớp '/json'. Đổi sang
// 'application/json' (GeoJSON là JSON hợp lệ, fetch().json() xử lý y hệt) → được nén.
// Rất đáng kể khi test trên điện thoại qua ngrok. Chỉ ảnh hưởng server của Vite; `npm run dev`
// vốn KHÔNG nén gì (nên test điện thoại bằng build + preview), còn nơi deploy (Vercel) tự quyết
// Content-Type/nén theo cấu hình riêng.
function geojsonContentType(): Plugin {
  const gan = (req: { url?: string }, res: { setHeader: (k: string, v: string) => void }, next: () => void) => {
    if (req.url?.split('?')[0].endsWith('.geojson')) {
      res.setHeader('Content-Type', 'application/json; charset=utf-8')
    }
    next()
  }
  return {
    name: 'geojson-content-type',
    configureServer(server) {
      server.middlewares.use(gan)
    },
    configurePreviewServer(server) {
      server.middlewares.use(gan)
    }
  }
}

export default defineConfig({
  plugins: [
    vue(),
    geojsonContentType(),
    VitePWA({
      // 'autoUpdate': tự tải bản Service Worker mới khi có, không bắt người dùng
      // xoá cache tay — phù hợp với web tra cứu, khác 'prompt' (hỏi trước khi cập nhật).
      registerType: 'autoUpdate',
      // Mặc định plugin chèn <script src="/registerSW.js"> KHÔNG defer vào <head> → chặn hiển thị
      // ~300 ms ở lần mở đầu trên 4G (Lighthouse, NF-PERF-02). Đăng ký service worker không cần
      // xong trước khi trang hiện (nó tự chờ sự kiện load) nên chèn dạng defer.
      injectRegister: 'script-defer',

      // BẮT BUỘC để test được ngay lúc `npm run dev` — mặc định vite-plugin-pwa
      // TẮT Service Worker khi ở chế độ dev (tránh cache đè lên code đang sửa dở).
      // Bật cờ này chỉ để tiện kiểm tra khi đang học/làm đồ án; cân nhắc tắt lại
      // (xoá cả khối devOptions) khi đã ổn định, để đúng hành vi mặc định an toàn hơn.
      devOptions: { enabled: true },

      manifest: {
        name: 'Bản Đồ Cứu Trợ Lâm Đồng',
        short_name: 'Cứu Trợ LĐ',
        description:
          'Bản đồ ranh giới hành chính, điểm cứu trợ và cảnh báo sự cố cho tỉnh Lâm Đồng.',
        lang: 'vi',
        start_url: '/',
        display: 'standalone', // mở như app thật, ẩn thanh địa chỉ trình duyệt
        background_color: '#f5f1e6', // --fog, màu hiện lúc app đang tải (splash screen)
        theme_color: '#142720', // --pine-deep, màu thanh trạng thái hệ thống
        icons: [
          { src: '/icons/pwa-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icons/pwa-512.png', sizes: '512x512', type: 'image/png' },
          {
            src: '/icons/pwa-maskable-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable'
          }
        ]
      },

      workbox: {
        // ⚠️ Khai globPatterns là GHI ĐÈ mặc định của Workbox (`**/*.{js,wasm,css,html}`),
        // KHÔNG phải thêm vào. Bỏ sót 4 đuôi gốc đó = app shell không còn được precache =
        // mất offline hoàn toàn, mà build vẫn xanh nên rất khó phát hiện. Phải giữ nguyên
        // dòng đầu khi sửa dòng thứ hai.
        //
        // 'tiles/**/*.png' là bộ tile nền Lâm Đồng z8–10 (96 tile, ~1,6 MB) tải sẵn bằng
        // `npm run build:tiles` và commit vào public/tiles/ — SRS F-PWA-03. Xem lý do chọn
        // z8–10 thay vì z8–14 trong src/constants/tileProvider.ts.
        globPatterns: ['**/*.{js,wasm,css,html}', 'tiles/**/*.png'],

        // F-PWA-05: nạp thêm public/push-sw.js (xử lý sự kiện 'push' + 'notificationclick')
        // vào service worker Workbox sinh ra — không phải chuyển sang injectManifest, phần
        // precache/offline ở trên giữ nguyên. Xem CLAUDE.md Mục 15.22.
        // F-PWA-02: public/sos-sync-sw.js — tự gửi SOS trong hàng đợi offline bằng Background
        // Sync, kể cả khi app đã đóng (trình duyệt hỗ trợ: Chrome/Edge/Android).
        importScripts: ['/push-sw.js', '/sos-sync-sw.js'],

        // Chiến lược cache riêng cho từng loại dữ liệu — xem giải thích trong hội thoại:
        // tile bản đồ & dữ liệu ranh giới không nên xử lý giống nhau.
        runtimeCaching: [
          {
            // Tile nền (nguồn: TILE_URL trong tileProvider.ts): ưu tiên MẠNG trước,
            // cache chỉ để dự phòng lúc mất mạng — và giới hạn số lượng, tự hết hạn sau
            // 30 ngày, tránh cache phình to vô hạn vì có rất nhiều tile khác nhau.
            urlPattern: TILE_HOST_PATTERN,
            handler: 'NetworkFirst',
            options: {
              cacheName: 'osm-tiles',
              // Không có cờ này, NetworkFirst chờ mạng VÔ THỜI HẠN trước khi chịu dùng
              // cache — mạng chập chờn thì bản đồ trắng kéo dài dù tile đã có sẵn trong máy.
              // AN TOÀN với mạng chậm, đã kiểm chứng trong source workbox-strategies
              // (NetworkFirst.ts): khi hết 3s mà cache RỖNG, nó KHÔNG bỏ cuộc — rơi tiếp
              // vào `await networkPromise`, tức vẫn chờ mạng như cũ. Nên cờ này chỉ có tác
              // dụng "rút ngắn chờ khi đã có cache", không bao giờ làm hỏng tile lẽ ra tải
              // được. Hệ quả cần biết: lần truy cập ĐẦU TIÊN (cache rỗng) không nhanh lên.
              networkTimeoutSeconds: 3,
              expiration: { maxEntries: 200, maxAgeSeconds: 60 * 60 * 24 * 30 },
              // statuses:[200] — CHỈ hợp lệ vì L.tileLayer đã bật crossOrigin:'anonymous'
              // (useLeafletMap.ts, RescueMap.vue). Không có crossOrigin, request là no-cors,
              // response luôn 'opaque' với status hiển thị =0 bất kể server trả 200 hay 429
              // — guard statuses sẽ vô nghĩa, bắt buộc phải nhận cả 0 mới cache được gì.
              // Có crossOrigin, giờ đọc được status thật: trang lỗi 429 KHÔNG bị cache nhầm
              // thành tile hợp lệ nữa (trước đây bị cache 30 ngày do statuses cho qua cả 0).
              cacheableResponse: { statuses: [200] }
            }
          },
          {
            // Tile đi qua proxy backend (VITE_DUNG_PROXY_TILE, docs/tile-proxy-plan.md) — cùng
            // chiến lược với tile upstream ở trên, cache riêng. Backend trả 404 cho vùng không có
            // tile chi tiết; statuses:[200] nên 404 không bị cache.
            urlPattern: PROXY_TILE_PATTERN,
            handler: 'NetworkFirst',
            options: {
              cacheName: 'proxy-tiles',
              networkTimeoutSeconds: 3,
              expiration: { maxEntries: 200, maxAgeSeconds: 60 * 60 * 24 * 30 },
              cacheableResponse: { statuses: [200] }
            }
          },
          {
            // Tile nguồn chính Stadia (VITE_TILE_STADIA, CLAUDE.md Mục 15.31) — cùng chiến lược,
            // cache riêng. Mỗi tile lấy từ cache là 1 tile KHÔNG trừ vào hạn mức 200.000/tháng.
            urlPattern: STADIA_HOST_PATTERN,
            handler: 'NetworkFirst',
            options: {
              cacheName: 'stadia-tiles',
              networkTimeoutSeconds: 3,
              expiration: { maxEntries: 200, maxAgeSeconds: 60 * 60 * 24 * 30 },
              cacheableResponse: { statuses: [200] }
            }
          },
          {
            // Dữ liệu ranh giới hành chính: tĩnh, hiếm khi đổi — ưu tiên CACHE trước,
            // vẫn cập nhật ngầm phía sau (stale-while-revalidate) để không kẹt bản quá cũ.
            //
            // PHẢI khớp CẢ HAI file, không chỉ một: useLeafletMap.ts tải
            // `/data/lamdong-wards.geojson` (ranh giới xã/phường — nguồn CHÍNH, 1.05 MB),
            // và chỉ khi file đó lỗi mới lùi về `/lamdong_tinh.geojson` (ranh giới tỉnh,
            // 42 KB). Trước đây pattern chỉ khớp file FALLBACK, nên nguồn chính — thứ gần
            // như luôn được dùng — không được cache byte nào: mất mạng là mất sạch ranh
            // giới, trái với đúng lời hứa "ưu tiên cache" ghi ngay trên dòng này.
            urlPattern: /\/(lamdong-wards|lamdong-outline|lamdong_tinh)\.geojson$/,
            handler: 'StaleWhileRevalidate',
            options: { cacheName: 'boundary-data' }
          },
          {
            // Danh sách địa điểm có tên cho ô "Tìm địa điểm" (utils/diaDiem.ts, ~0,5 MB) — chỉ tải
            // khi mở ô tìm; cache để lần sau (và lúc mất mạng) vẫn tìm được.
            urlPattern: /\/data\/lamdong-places\.json$/,
            handler: 'StaleWhileRevalidate',
            options: { cacheName: 'place-data' }
          }
        ]
      }
    })
  ],
  // Cho phép truy cập qua tunnel ngrok (Vite mặc định chỉ cho localhost).
  // '.ngrok-free.dev' và '.ngrok-free.app' khớp mọi subdomain ngrok, không cần
  // sửa lại mỗi lần đổi link. Chỉ ảnh hưởng dev server, không ảnh hưởng bản build.
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url))
    }
  },

  // Proxy + allowedHosts cho DEV server (npm run dev, cổng 5173).
  server: {
    host: true,
    allowedHosts: ['.ngrok-free.dev', '.ngrok-free.app', '.ngrok.io'],
    proxy: {
      '/api': { target: 'http://localhost:3000', changeOrigin: true },
      '/socket.io': { target: 'http://localhost:3000', ws: true, changeOrigin: true }
    }
  },

  // Proxy + allowedHosts cho PREVIEW server (npm run preview, cổng 4173).
  // BẮT BUỘC khai báo riêng — khối server: ở trên KHÔNG áp dụng cho preview.
  preview: {
    host: true,
    allowedHosts: ['.ngrok-free.dev', '.ngrok-free.app', '.ngrok.io'],
    proxy: {
      '/api': { target: 'http://localhost:3000', changeOrigin: true },
      '/socket.io': { target: 'http://localhost:3000', ws: true, changeOrigin: true }
    }
  }
})