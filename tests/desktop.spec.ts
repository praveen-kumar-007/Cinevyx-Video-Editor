import { type ChildProcess, spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type Browser, type ElectronApplication, type Page, _electron, chromium, expect, test } from '@playwright/test';
import { addToTimeline, app, brightness, clips, exportToDisk, ffmpegFrame, ffprobe, importMedia, meanDiff, media, newProject, outDir, seek, snapshot } from './helpers';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
/** Set CINEVYX_EXE to the installed or unpacked .exe to test the packaged app instead of the source tree. */
const packagedExe = process.env.CINEVYX_EXE;

let electronApp: ElectronApplication | null = null;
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
    electronApp = await _electron.launch({ args: [join(root, 'apps', 'desktop')], cwd: join(root, 'apps', 'desktop') });
    page = await electronApp.firstWindow();
  }
  await expect(page.getByTestId('home')).toBeVisible({ timeout: 60_000 });
});

async function projectWithClip(page: Page): Promise<void> {
  await expect(page.getByTestId('home')).toBeVisible({ timeout: 60_000 });
  await newProject(page, `Shell test ${Date.now()}`);
  const [id] = await importMedia(page, [media('landscape-720p30.mp4')]);
  await addToTimeline(page, id!);
}


test.afterAll(async () => {
  await electronApp?.close();
  await browser?.close().catch(() => undefined);
  child?.kill();
});

test('Windows app starts isolated, with GPU rendering, on-disk SQLite and native helpers', async () => {
  expect(await page.evaluate(() => location.protocol)).toBe('app:');
  expect(await page.evaluate(() => crossOriginIsolated)).toBe(true);
  const s = await app(page, ({ useStore }) => {
    const st = useStore.getState();
    return { backend: st.backend, db: st.dbPersistent, native: st.caps.nativeExport, gpu: st.caps.gpuName, encode: st.caps.encode };
  });
  console.log('device:', JSON.stringify(s));
  expect(['webgpu', 'webgl2']).toContain(s.backend);
  expect(s.db).toBe(true);
  expect(s.native).toBe(true);
  expect(await page.evaluate(() => typeof (globalThis as any).showSaveFilePicker)).toBe('function');
});

test('Windows app edits, previews and exports; native FFprobe accepts the result', async () => {
  await projectWithClip(page);
  // Split with the toolbar, undo and redo with the keyboard.
  await seek(page, 2);
  await page.getByTestId('split').click();
  expect(await clips(page)).toHaveLength(4);
  await page.keyboard.press('Control+z');
  expect(await clips(page)).toHaveLength(2);
  await page.keyboard.press('Control+Shift+z');
  expect(await clips(page)).toHaveLength(4);
  await expect(page.getByTestId('save-state')).toHaveText('Saved', { timeout: 10_000 });
  const before = await snapshot(page, 2);
  expect(brightness(before)).toBeGreaterThan(20);

  await page.getByTestId('play').click();
  await expect.poll(() => page.getByTestId('timecode').textContent(), { timeout: 10_000 }).toMatch(/00:00:0[1-4]/);
  await page.getByTestId('play').click();

  const path = await exportToDisk(page, 'mp4-avc', 720, 'export-windows.mp4');
  const v = ffprobe(path).streams.find((s) => s.codec_type === 'video')!;
  expect(v.codec_name).toBe('h264');
  expect(Number(v.nb_read_frames)).toBe(150);

  // The bundled FFprobe, called through the preload bridge.
  const native = await page.evaluate((p) => (globalThis as any).cinevyxNative.probe(p), path);
  console.log('native probe:', JSON.stringify(native));
  expect(native.tool).toContain('FFprobe');
  expect(native.streams.find((s: { type: string }) => s.type === 'video')).toMatchObject({ codec: 'h264', width: 1280, height: 720, frames: 150 });
  expect(native.streams.some((s: { type: string; codec: string }) => s.type === 'audio' && s.codec === 'aac')).toBe(true);

  expect(meanDiff(before, ffmpegFrame(path, 2, 320, 180))).toBeLessThan(8);
  await page.screenshot({ path: join(outDir, packagedExe ? 'windows-packaged.png' : 'windows-app.png') });
});

test('Windows app finds working hardware encoders through bundled FFmpeg', async () => {
  const list: string[] = await page.evaluate(() => (globalThis as any).cinevyxNative.encoders());
  console.log('hardware encoders:', list.join(', ') || '(none)');
  expect(Array.isArray(list)).toBe(true);
  // Every Windows PC has the Media Foundation H.264 encoder.
  expect(list).toContain('h264_mf');
});
