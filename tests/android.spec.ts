import { join } from 'node:path';
import { type AndroidDevice, type Page, _android, expect, test } from '@playwright/test';
import { brightness, exportToDisk, ffprobe, meanDiff, media, openBytes, outDir, snapshot } from './helpers';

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
  await expect(page.getByTestId('backend')).not.toHaveText('-', { timeout: 60_000 });
});

test.afterAll(async () => {
  await device?.close();
});

test('Android app starts and reports what the phone can do', async () => {
  test.skip(!device, 'No Android phone connected');
  console.log('phone:', device!.model(), '| Android', (await device!.shell('getprop ro.build.version.release')).toString().trim());
  console.log('device panel:', (await page.getByTestId('device-panel').textContent())?.replace(/\s+/g, ' '));
  console.log('crossOriginIsolated:', await page.evaluate(() => crossOriginIsolated));
  expect(await page.evaluate(() => !!(globalThis as any).Capacitor?.Plugins?.CinevyxFiles)).toBe(true);
  await expect(page.getByTestId('backend')).toHaveText(/WebGPU|WebGL2/);
  await expect(page.getByTestId('db')).toContainText('saved on device', { timeout: 20_000 });
});

test('Android app decodes, previews, plays and exports a clip that matches the preview', async () => {
  test.skip(!device, 'No Android phone connected');
  await openBytes(page, media('landscape-720p30.mp4'));
  const before = await snapshot(page, 2, 1);
  expect(brightness(before)).toBeGreaterThan(20);

  await page.getByTestId('play').click();
  await expect.poll(() => page.getByTestId('timecode').textContent(), { timeout: 10_000 }).toMatch(/00:00:0[1-4]/);
  await page.getByTestId('play').click();

  const path = await exportToDisk(page, 'mp4-avc', null, 'export-android.mp4');
  const probe = ffprobe(path);
  const v = probe.streams.find((s) => s.codec_type === 'video')!;
  expect(v.codec_name).toBe('h264');
  expect([v.width, v.height]).toEqual([1280, 720]);
  expect(Number(v.nb_read_frames)).toBe(150);
  expect(probe.streams.some((s) => s.codec_type === 'audio')).toBe(true);

  await openBytes(page, path);
  expect(meanDiff(before, await snapshot(page, 2, 1))).toBeLessThan(10);
  await page.screenshot({ path: join(outDir, 'android-app.png') });
});
