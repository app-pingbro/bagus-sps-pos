import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [react(), VitePWA({
    registerType: 'autoUpdate',
    includeAssets: ['icon.svg'],
    manifest: { name: 'BAGUS SPS POS', short_name: 'BAGUS SPS', lang: 'id', theme_color: '#303943', background_color: '#F7F8FA', display: 'standalone', start_url: '/',
      icons: [{ src: 'icon-192.png', sizes: '192x192', type: 'image/png' }, { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' }] },
    workbox: {
      globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
      maximumFileSizeToCacheInBytes: 3_000_000,
      // mesin demo (besar) tidak ikut di-precache
      globIgnores: ['**/pglite*', '**/backend.demo*', '**/initdb*', '**/html2canvas*'],
      runtimeCaching: [{ urlPattern: /\/assets\/.*\.(wasm|data|tar\.gz|js)$/, handler: 'CacheFirst', options: { cacheName: 'lazy-assets' } }],
      navigateFallback: '/index.html',
    },
  })],
  optimizeDeps: { exclude: ['@electric-sql/pglite'] },
  build: { target: 'es2022', chunkSizeWarningLimit: 900 },
});
