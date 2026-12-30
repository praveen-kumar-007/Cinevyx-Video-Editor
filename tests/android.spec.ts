import { join } from 'node:path';
import { type AndroidDevice, type Page, _android, expect, test } from '@playwright/test';
import { addToTimeline, app, brightness, clips, exportToDisk, ffmpegFrame, ffprobe, importMedia, meanDiff, media, newProject, outDir, seek, snapshot } from './helpers';

// Runs against the real app on a phone connected by USB. Skipped when no phone is attached.
let device: AndroidDevice | undefined;
let page: Page;

test.beforeAll(async () => {
  [device] = await _android.devices();
  if (!device) return;
  await device.shell('am force-stop com.cinevyx.editor');
  await device.shell('am start -n com.cinevyx.editor/.MainActivity');
  const webview = await device.webView({ pkg: 'com.cinevyx.editor' });
  page = await webview.page();
  await expect(page.getByTestId('home')).toBeVisible({ timeout: 60_000 });
});

test.afterAll(async () => {
  await device?.close();
});

test('Android app starts and reports what the phone can do', async () => {
  test.skip(!device, 'No Android phone connected');
  console.log('phone:', device!.model(), '| Android', (await device!.shell('getprop ro.build.version.release')).toString().trim());
  const s = await app(page, ({ useStore }) => {
    const st = useStore.getState();
    return { backend: st.backend, db: st.dbPersistent, caps: st.caps, problems: st.problems };
  });
  console.log('device:', JSON.stringify(s));
  console.log('crossOriginIsolated:', await page.evaluate(() => crossOriginIsolated));
  expect(await page.evaluate(() => !!(globalThis as any).Capacitor?.Plugins?.CinevyxFiles)).toBe(true);
  expect(['webgpu', 'webgl2']).toContain(s.backend);
  expect(s.db).toBe(true);
});

test('Android app edits, previews, plays and exports a video that matches the preview', async () => {
  test.skip(!device, 'No Android phone connected');
  await newProject(page, `Phone test ${Date.now()}`);
  const [id] = await importMedia(page, [media('landscape-720p30.mp4')]);
  await addToTimeline(page, id!);
  await seek(page, 2);
  await page.getByTestId('split').click();
  expect(await clips(page)).toHaveLength(4);
  const before = await snapshot(page, 3);
  expect(brightness(before)).toBeGreaterThan(20);

  await page.getByTestId('play').click();
  await expect.poll(() => page.getByTestId('timecode').textContent(), { timeout: 10_000 }).toMatch(/00:00:0[3-4]/);
  await page.getByTestId('play').click();

  const path = await exportToDisk(page, 'mp4-avc', 720, 'export-android.mp4');
  const probe = ffprobe(path);
  const v = probe.streams.find((s) => s.codec_type === 'video')!;
  expect(v.codec_name).toBe('h264');
  expect([v.width, v.height]).toEqual([1280, 720]);
  expect(Number(v.nb_read_frames)).toBe(150);
  expect(probe.streams.some((s) => s.codec_type === 'audio')).toBe(true);
  expect(meanDiff(before, ffmpegFrame(path, 3, 320, 180))).toBeLessThan(10);
  await page.screenshot({ path: join(outDir, 'android-app.png') });
});
