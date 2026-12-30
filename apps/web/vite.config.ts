import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

/** Cross-origin isolation: required for SharedArrayBuffer and multi-threaded WASM. */
const isolation = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
  'Cross-Origin-Resource-Policy': 'same-origin',
};

export default defineConfig({
  // Relative asset paths so the same build loads from a URL, from Electron and from Capacitor.
  base: './',
  plugins: [
    react(),
    tailwindcss(),
    // Installable app that keeps working offline after the first visit. The service worker is
    // registered only in real browsers (see src/main.tsx), not inside the Windows or Android shells.
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: false,
      includeAssets: ['icon.svg'],
      manifest: {
        name: 'Cinevyx Video Editor',
        short_name: 'Cinevyx',
        description: 'Edit videos on your own device. No login, no watermark.',
        lang: 'en',
        start_url: './',
        scope: './',
        display: 'standalone',
        background_color: '#0d0f14',
        theme_color: '#0d0f14',
        categories: ['photo', 'video', 'productivity'],
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          { src: 'icon.svg', sizes: 'any', type: 'image/svg+xml' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,wasm,woff2,ttf}'],
        maximumFileSizeToCacheInBytes: 12 * 1024 * 1024,
        // The speech runtime is large and only needed for captions: not downloaded up front,
        // but kept for offline use from the first time it is fetched.
        globIgnores: ['**/ort-wasm-*.wasm'],
        runtimeCaching: [{ urlPattern: /\/assets\/ort-wasm-.*\.wasm$/, handler: 'CacheFirst', options: { cacheName: 'cinevyx-ai-runtime', expiration: { maxEntries: 4 } } }],
        navigateFallback: 'index.html',
        cleanupOutdatedCaches: true,
        skipWaiting: true,
        clientsClaim: true,
      },
    }),
  ],
  server: { port: 5173, strictPort: true, headers: isolation },
  preview: { port: 4173, strictPort: true, headers: isolation },
  worker: { format: 'es' },
  // Pre-bundle the speech library at start-up: discovering it mid-session makes the dev server reload the page.
  optimizeDeps: { exclude: ['@sqlite.org/sqlite-wasm'], include: ['@cinevyx/ui > @cinevyx/ai > @huggingface/transformers'] },
  build: { target: 'es2023', sourcemap: true },
});
