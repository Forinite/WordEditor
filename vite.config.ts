import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  // Relative paths let one build run on GitHub Pages, any sub-folder, and the desktop app.
  base: './',
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: null,
      includeAssets: ['icon.svg', 'icon-192.png'],
      manifest: {
        name: 'Mingyin',
        short_name: 'Mingyin',
        description: 'Reshape how a Chinese name is pronounced.',
        start_url: '.',
        display: 'standalone',
        background_color: '#dfece4',
        theme_color: '#dfece4',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg}', 'assets/fira-sans-latin*.woff2'],
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.pathname.includes('/voices/'),
            handler: 'CacheFirst',
            options: { cacheName: 'voices-v1', expiration: { maxEntries: 80 }, cacheableResponse: { statuses: [200] } },
          },
          {
            urlPattern: ({ request }) => request.destination === 'font',
            handler: 'CacheFirst',
            options: { cacheName: 'fonts-v1', expiration: { maxEntries: 140 }, cacheableResponse: { statuses: [200] } },
          },
        ],
      },
    }),
  ],
  build: { target: 'es2022', assetsInlineLimit: 0, chunkSizeWarningLimit: 900 },
  test: { include: ['tests/**/*.test.ts'], environment: 'node' },
} as Parameters<typeof defineConfig>[0]);
