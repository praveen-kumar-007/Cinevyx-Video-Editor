import { defineConfig } from '@playwright/test';

// System Chrome is used (not bundled Chromium) because it ships the H.264 and AAC codecs.
const gpuArgs = ['--enable-gpu', '--ignore-gpu-blocklist', '--enable-unsafe-webgpu', '--autoplay-policy=no-user-gesture-required'];

export default defineConfig({
  testDir: 'tests',
  // Only Playwright specs; the MCP tests in the same folder are plain Node scripts.
  testMatch: /.*\.spec\.ts/,
  timeout: 120_000,
  workers: 1,
  reporter: [['list']],
  outputDir: 'test-results',
  use: {
    baseURL: 'http://localhost:5173',
    channel: 'chrome',
    launchOptions: { args: gpuArgs },
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'desktop', testIgnore: /(desktop|android|pwa|ai|heavy|live)\.spec/, use: { viewport: { width: 1440, height: 900 } } },
    { name: 'phone', testIgnore: /(desktop|android|pwa|ai|heavy|live)\.spec/, use: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 } },
    // The Electron app, driven directly. Needs "pnpm build" first.
    { name: 'windows', testMatch: /desktop\.spec/ },
    // On-device AI: downloads a speech model from the internet, so it is slow and kept out of the default run.
    { name: 'ai', testMatch: /ai\.spec/, timeout: 900_000, use: { viewport: { width: 1440, height: 900 } } },
    // 8K and 16K exports: minutes of encoding and gigabytes of memory, so not part of the default run.
    { name: 'heavy', testMatch: /heavy\.spec/, timeout: 900_000, use: { viewport: { width: 1440, height: 900 } } },
    // A deployed copy on the internet: set CINEVYX_URL to its address (see tests/live.spec.ts).
    { name: 'live', testMatch: /live\.spec/, use: { baseURL: process.env.CINEVYX_URL, viewport: { width: 1440, height: 900 } } },
    // The production build served like a real site: service worker, install manifest, offline use.
    { name: 'pwa', testMatch: /pwa\.spec/, use: { baseURL: 'http://localhost:4173', viewport: { width: 1280, height: 800 } } },
    // The installed Android app on a phone connected by USB (USB debugging on). Needs "pnpm android:install" first.
    { name: 'android', testMatch: /android\.spec/ },
  ],
  webServer: [
    { command: 'pnpm dev', url: 'http://localhost:5173', reuseExistingServer: true, timeout: 60_000 },
    // Serves apps/web/dist; run "pnpm build" first when testing the pwa project.
    { command: 'pnpm --filter @cinevyx/web preview', url: 'http://localhost:4173', reuseExistingServer: true, timeout: 60_000 },
  ],
});
