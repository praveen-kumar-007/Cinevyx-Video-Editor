import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { boot, brightness, exportToDisk, ffprobe, meanDiff, media, openMedia, outDir, snapshot } from './helpers';

test('starts, detects the device and opens the SQLite database on disk', async ({ page }, info) => {
  await boot(page);
  await expect(page.getByTestId('backend')).toHaveText(/WebGPU|WebGL2/);
  await expect(page.getByTestId('db')).toContainText('saved on device', { timeout: 20_000 });
  expect(await page.evaluate(() => crossOriginIsolated)).toBe(true);
  await page.screenshot({ path: join(outDir, `empty-${info.project.name}.png`) });
});

test('opens a clip, previews it, plays it and steps frames', async ({ page }, info) => {
  await boot(page);
  await openMedia(page, media('landscape-720p30.mp4'));
  await expect(page.getByTestId('clip-panel')).toContainText('1280×720');
  await expect(page.getByTestId('clip-panel')).toContainText('30 fps');

  const shot = await snapshot(page, 1, 1);
  expect(shot.frameTimeUs).toBe(1_000_000);
  expect(brightness(shot)).toBeGreaterThan(20);

  await page.getByTestId('play').click();
  await expect.poll(() => page.getByTestId('timecode').textContent(), { timeout: 10_000 }).toMatch(/00:00:0[1-4]/);
  await page.getByTestId('play').click();
  const paused = await page.getByTestId('timecode').textContent();
  await page.waitForTimeout(400);
  expect(await page.getByTestId('timecode').textContent()).toBe(paused);

  await page.keyboard.press('ArrowRight');
  await expect(page.getByTestId('timecode')).not.toHaveText(paused!);
  await page.screenshot({ path: join(outDir, `clip-${info.project.name}.png`) });
});

test('plays in step with the clock', async ({ page }) => {
  await boot(page);
  await openMedia(page, media('landscape-720p30.mp4'));
  await page.getByTestId('play').click();
  const t0 = Date.now();
  await expect.poll(() => page.evaluate(() => (globalThis as any).__cinevyx.useStore.getState().time.n), { timeout: 10_000 }).toBeGreaterThan(0);
  await page.waitForTimeout(2000);
  const [n, d] = await page.evaluate(() => {
    const t = (globalThis as any).__cinevyx.useStore.getState().time;
    return [t.n, t.d];
  });
  const elapsed = (Date.now() - t0) / 1000;
  // Media time must track wall time closely (start-up lead and polling leave some slack).
  expect(Math.abs(n / d - elapsed)).toBeLessThan(0.5);
});

test('exports MP4 that ffprobe accepts and that matches the preview', async ({ page }, info) => {
  await boot(page);
  await openMedia(page, media('landscape-720p30.mp4'));
  const before = await snapshot(page, 2, 1);
  const neighbour = await snapshot(page, 61, 30);

  const path = await exportToDisk(page, 'mp4-avc', null, `export-${info.project.name}.mp4`);
  const probe = ffprobe(path);
  const v = probe.streams.find((s) => s.codec_type === 'video')!;
  const a = probe.streams.find((s) => s.codec_type === 'audio')!;
  expect(v.codec_name).toBe('h264');
  expect([v.width, v.height]).toEqual([1280, 720]);
  expect(v.r_frame_rate).toBe('30/1');
  expect(Number(v.nb_read_frames)).toBe(150);
  expect(a.codec_name).toBe('aac');
  expect(Math.abs(Number(probe.format.duration) - 5)).toBeLessThan(0.1);
  // The requested 8 Mbit/s video bitrate is respected (within encoder tolerance).
  expect(Number(probe.format.bit_rate)).toBeLessThan(12_000_000);
  // Audio and video start within one frame of each other.
  expect(Math.abs(Number(v.start_time) - Number(a.start_time))).toBeLessThan(1 / 30);

  // Re-open the export and compare the same moment with the original preview.
  await openMedia(page, path);
  const after = await snapshot(page, 2, 1);
  expect(after.frameTimeUs).toBe(2_000_000);
  const same = meanDiff(before, after);
  expect(same).toBeLessThan(8);
  expect(same).toBeLessThan(meanDiff(neighbour, after));
  await page.screenshot({ path: join(outDir, `exported-${info.project.name}.png`) });
});

test('exports a downscaled WebM (VP9)', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'codec path is the same on both viewports');
  await boot(page);
  await openMedia(page, media('portrait-1080p30.mp4'));
  const path = await exportToDisk(page, 'webm-vp9', 720, 'export-portrait.webm');
  const probe = ffprobe(path);
  const v = probe.streams.find((s) => s.codec_type === 'video')!;
  expect(v.codec_name).toBe('vp9');
  expect([v.width, v.height]).toEqual([720, 1280]);
  expect(Number(v.nb_read_frames)).toBe(90);
  expect(probe.streams.some((s) => s.codec_type === 'audio' && s.codec_name === 'opus')).toBe(true);
});

test('opens NTSC, VP9 and silent clips', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'decode path is the same on both viewports');
  await boot(page);
  await openMedia(page, media('ntsc-360p.mp4'));
  await expect(page.getByTestId('clip-panel')).toContainText('29.97 fps');
  await openMedia(page, media('vp9-360p.webm'));
  await expect(page.getByTestId('clip-panel')).toContainText('VP9');
  expect(brightness(await snapshot(page, 1, 1))).toBeGreaterThan(20);
  await openMedia(page, media('silent-360p.mp4'));
  expect(brightness(await snapshot(page, 1, 1))).toBeGreaterThan(20);
});

test('WebGL2 fallback draws the same picture as WebGPU', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'renderer parity is viewport independent');
  await boot(page);
  const first = await page.getByTestId('backend').textContent();
  test.skip(first !== 'WebGPU', 'WebGPU is not available in this browser session');
  await openMedia(page, media('landscape-720p30.mp4'));
  const gpu = await snapshot(page, 2, 1);
  await boot(page, '?gpu=webgl2');
  await expect(page.getByTestId('backend')).toHaveText('WebGL2');
  await openMedia(page, media('landscape-720p30.mp4'));
  const gl = await snapshot(page, 2, 1);
  expect(meanDiff(gpu, gl)).toBeLessThan(2);
});

test('rejects a file that is not media with a clear message, in Hindi too', async ({ page }) => {
  await boot(page);
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByTestId('open').click()]);
  await chooser.setFiles({ name: 'notes.mp4', mimeType: 'video/mp4', buffer: Buffer.from('this is not a video') });
  await expect(page.getByTestId('error')).toContainText('cannot read this file type');
  await page.getByTestId('lang').click();
  await expect(page.getByTestId('error')).toContainText('नहीं पढ़ सकता');
  await expect(page.getByTestId('open')).toHaveText('वीडियो खोलें');
});
