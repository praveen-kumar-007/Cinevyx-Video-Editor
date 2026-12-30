import { type ChildProcess, spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type Browser, type ElectronApplication, type Page, _electron, chromium, expect, test } from '@playwright/test';
import { brightness, exportToDisk, ffprobe, meanDiff, media, outDir, snapshot } from './helpers';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
/** Set CINEVYX_EXE to the installed or unpacked .exe to test the packaged app instead of the source tree. */
const packagedExe = process.env.CINEVYX_EXE;

let app: ElectronApplication | null = null;
let child: ChildProcess | null = null;
let browser: Browser | null = null;
let page: Page;
const CDP_PORT = 9347;

test.beforeAll(async () => {
  if (packagedExe) {
    // Playwright's Electron launcher does not attach to packaged apps, so start the .exe
    // ourselves and connect to its DevTools port.
    child = spawn(packagedExe, [`--remote-debugging-port=${CDP_PORT}`], { stdio: 'ignore' });
    await expect
      .poll(async () => {
        try {
          browser = await chromium.connectOverCDP(`http://127.0.0.1:${CDP_PORT}`);
          return browser.contexts()[0]?.pages().length ?? 0;
        } catch {
          return 0;
        }
      }, { timeout: 60_000 })
      .toBeGreaterThan(0);
    page = browser!.contexts()[0]!.pages()[0]!;
  } else {
    app = await _electron.launch({ args: [join(root, 'apps', 'desktop')], cwd: join(root, 'apps', 'desktop') });
    page = await app.firstWindow();
  }
  await expect(page.getByTestId('backend')).not.toHaveText('-', { timeout: 60_000 });
});

test.afterAll(async () => {
  await app?.close();
  await browser?.close().catch(() => undefined);
  child?.kill();
});

async function openBytes(file: string): Promise<void> {
  const b64 = readFileSync(file).toString('base64');
  const name = file.split(/[\\/]/).pop()!;
  await page.evaluate(
    async ([b64, name]) => {
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      await (globalThis as any).__cinevyx.controller.openFile(new File([bytes], name, { type: 'video/mp4' }));
    },
    [b64, name] as const,
  );
  await expect(page.getByTestId('clip-panel')).toContainText(name);
}

test('Windows app starts isolated, with GPU rendering, on-disk SQLite and native helpers', async () => {
  expect(await page.evaluate(() => location.protocol)).toBe('app:');
  expect(await page.evaluate(() => crossOriginIsolated)).toBe(true);
  await expect(page.getByTestId('backend')).toHaveText(/WebGPU|WebGL2/);
  await expect(page.getByTestId('db')).toContainText('saved on device', { timeout: 20_000 });
  await expect(page.getByTestId('device-panel')).toContainText('Available');
  expect(await page.evaluate(() => typeof (globalThis as any).showSaveFilePicker)).toBe('function');
  console.log('device panel:', (await page.getByTestId('device-panel').textContent())?.replace(/\s+/g, ' '));
});

test('Windows app decodes, previews and exports; native FFprobe accepts the result', async () => {
  await openBytes(media('landscape-720p30.mp4'));
  const before = await snapshot(page, 2, 1);
  expect(brightness(before)).toBeGreaterThan(20);

  await page.getByTestId('play').click();
  await expect.poll(() => page.getByTestId('timecode').textContent(), { timeout: 10_000 }).toMatch(/00:00:0[1-4]/);
  await page.getByTestId('play').click();

  const path = await exportToDisk(page, 'mp4-avc', null, 'export-windows.mp4');
  const v = ffprobe(path).streams.find((s) => s.codec_type === 'video')!;
  expect(v.codec_name).toBe('h264');
  expect(Number(v.nb_read_frames)).toBe(150);

  // The bundled FFprobe, called through the preload bridge.
  const native = await page.evaluate((p) => (globalThis as any).cinevyxNative.probe(p), path);
  console.log('native probe:', JSON.stringify(native));
  expect(native.tool).toContain('FFprobe');
  expect(native.streams.find((s: { type: string }) => s.type === 'video')).toMatchObject({ codec: 'h264', width: 1280, height: 720, frames: 150 });
  expect(native.streams.some((s: { type: string; codec: string }) => s.type === 'audio' && s.codec === 'aac')).toBe(true);

  await openBytes(path);
  expect(meanDiff(before, await snapshot(page, 2, 1))).toBeLessThan(8);
  await page.screenshot({ path: join(outDir, packagedExe ? 'windows-packaged.png' : 'windows-app.png') });
});

test('Windows app finds working hardware encoders through bundled FFmpeg', async () => {
  const list: string[] = await page.evaluate(() => (globalThis as any).cinevyxNative.encoders());
  console.log('hardware encoders:', list.join(', ') || '(none)');
  expect(Array.isArray(list)).toBe(true);
  // Every Windows PC has the Media Foundation H.264 encoder.
  expect(list).toContain('h264_mf');
});
