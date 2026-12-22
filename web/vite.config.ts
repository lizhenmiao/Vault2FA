import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'
import path from 'path'
import { APP_DESCRIPTION, APP_NAME } from './src/config/app'

// 标题和双引号属性共用 HTML 转义后的展示名。
const htmlAppName = APP_NAME.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;')

export default defineConfig(({ mode }) => {
  // 加载环境变量（用于开发代理目标）
  const env = loadEnv(mode, process.cwd(), '')
  // 后端 API 地址（开发环境用于代理 /api 请求到后端）
  // 默认 http://localhost:3000，可通过 web/.env 的 VITE_DEV_API_TARGET 覆盖
  const apiTarget = env.VITE_DEV_API_TARGET || 'http://localhost:3000'

  return {
    plugins: [
      {
        name: 'app-title',
        transformIndexHtml: (html) => html.replaceAll('__APP_NAME__', () => htmlAppName),
      },
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: ['favicon.ico', 'apple-touch-icon.png'],
        manifest: {
          name: APP_NAME,
          short_name: APP_NAME,
          description: APP_DESCRIPTION,
          theme_color: '#1954ff',
          background_color: '#ffffff',
          display: 'standalone',
          orientation: 'portrait',
          scope: '/',
          start_url: '/',
          icons: [
            { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
            { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
            {
              src: '/icon-192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/icon-maskable-192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          navigateFallbackDenylist: [/^\/api\//, /^\/health/],
          globPatterns: ['**/*.{js,css,html,svg,png,ico}'],
          runtimeCaching: [
            {
              urlPattern: ({ sameOrigin, url }) => sameOrigin && url.pathname.startsWith('/api/brand-assets/'),
              handler: 'CacheFirst',
              options: {
                cacheName: 'vault:brand-images',
                cacheableResponse: { statuses: [200] },
                expiration: { maxEntries: 384, maxAgeSeconds: 60 * 60 * 24 * 60 },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365, // 1 year
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
        },
      }),
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, './src'),
      },
    },
    build: {
      // 提高 chunk 大小警告阈值（默认 500KB）
      chunkSizeWarningLimit: 1000,
      // 生产构建时移除 console 和 debugger
      minify: 'terser',
      terserOptions: {
        compress: {
          drop_console: true,
          drop_debugger: true,
        },
      },
      rollupOptions: {
        output: {
          // 手动分割代码
          manualChunks: (id: string) => {
            // React 核心库
            if (id.includes('node_modules')) {
              if (id.includes('react') || id.includes('react-dom') || id.includes('react-router-dom')) {
                return 'react-vendor'
              }
              // UI 组件库
              if (
                id.includes('lucide-react') ||
                id.includes('class-variance-authority') ||
                id.includes('clsx') ||
                id.includes('tailwind-merge')
              ) {
                return 'ui-vendor'
              }
              // 加密库
              if (id.includes('hash-wasm') || id.includes('otpauth')) {
                return 'crypto-vendor'
              }
              // 二维码相关
              if (id.includes('qr-scanner') || id.includes('qrcode')) {
                return 'qr-vendor'
              }
            }
          },
        },
      },
    },
    server: {
      port: 5555,
      host: env.VITE_DEV_HOST || '127.0.0.1',
      allowedHosts: env.VITE_ALLOWED_HOSTS?.split(',')
        .map((host) => host.trim())
        .filter(Boolean),
      proxy: {
        '/api': {
          target: apiTarget,
          changeOrigin: true,
        },
      },
    },
  }
})
