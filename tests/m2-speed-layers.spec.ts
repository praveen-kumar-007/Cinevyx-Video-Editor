import { join } from 'node:path';
import { type Page, expect, test } from '@playwright/test';
import { addToTimeline, app, boot, clips, durationSec, exportToDisk, ffmpegFrame, ffprobe, importMedia, meanDiff, meanVolumeDb, media, newProject, outDir, seek, snapshot } from './helpers';

test.beforeEach(({}, info) => test.skip(info.project.name !== 'desktop', 'same code path on both viewports'));

async function projectWithClip(page: Page): Promise<string> {
  await boot(page);
  await newProject(page, 'Speed test');
  const [id] = await importMedia(page, [media('landscape-720p30.mp4')]);
  await addToTimeline(page, id!);
  return id!;
}
const videoClip = async (page: Page, i = 0) => (await clips(page)).filter((c) => c.kind === 'video')[i]!;

test('2x speed halves the clip and shows the right pictures; the export agrees', async ({ page }) => {
  await projectWithClip(page);
  const at2 = await snapshot(page, 2);
  const at4 = await snapshot(page, 4);
  const v = await videoClip(page);
  await app(page, ({ controller }, id) => controller.select([id]), v.id);
  await page.getByTestId('speed-2').click();
  // Picture and its linked sound both become 2.5 s long.
  expect((await clips(page)).map((c) => [c.kind, c.duration])).toEqual([['video', 2.5], ['audio', 2.5]]);
  expect(meanDiff(await snapshot(page, 1), at2)).toBeLessThan(1);
  expect(meanDiff(await snapshot(page, 2), at4)).toBeLessThan(1);
  await expect(page.getByTestId('clip').first()).toContainText('2x');

  const path = await exportToDisk(page, 'mp4-avc', 720, 'm2-speed.mp4');
  const probe = ffprobe(path);
  expect(Number(probe.streams.find((s) => s.codec_type === 'video')!.nb_read_frames)).toBe(75);
  expect(Math.abs(Number(probe.format.duration) - 2.5)).toBeLessThan(0.1);
  expect(meanDiff(at4, ffmpegFrame(path, 2, 320, 180))).toBeLessThan(8);
  expect(meanVolumeDb(path, 0, 2.5)).toBeGreaterThan(-50);

  // Half speed: five seconds become ten, and undo restores each step.
  await page.getByTestId('speed-0.5').click();
  expect(await durationSec(page)).toBe(10);
  expect(meanDiff(await snapshot(page, 4), at2)).toBeLessThan(1);
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  expect(await durationSec(page)).toBe(5);
});

test('reverse plays the clip backwards, in the preview and in the export', async ({ page }) => {
  await projectWithClip(page);
  const at1 = await snapshot(page, 1);
  const at4 = await snapshot(page, 4);
  const v = await videoClip(page);
  await app(page, ({ controller }, id) => controller.select([id]), v.id);
  await page.getByTestId('reverse').check();
  await expect(page.getByTestId('speed-settings')).toContainText('silent for now');
  expect(meanDiff(await snapshot(page, 4), at1)).toBeLessThan(1);
  expect(meanDiff(await snapshot(page, 1), at4)).toBeLessThan(1);
  const path = await exportToDisk(page, 'mp4-avc', 720, 'm2-reverse.mp4');
  expect(Number(ffprobe(path).streams.find((s) => s.codec_type === 'video')!.nb_read_frames)).toBe(150);
  expect(meanDiff(at1, ffmpegFrame(path, 4, 320, 180))).toBeLessThan(8);
  expect(meanDiff(at4, ffmpegFrame(path, 1, 320, 180))).toBeLessThan(8);
  // It also plays (decoding backwards) without stalling the clock.
  await seek(page, 0);
  await page.getByTestId('play').click();
  await expect.poll(() => page.getByTestId('timecode').textContent(), { timeout: 15_000 }).toMatch(/00:00:0[2-4]/);
  await page.getByTestId('play').click();
});

test('freeze frame holds the picture for two seconds and moves the rest later', async ({ page }) => {
  await projectWithClip(page);
  const at2 = await snapshot(page, 2);
  const at3 = await snapshot(page, 3);
  await seek(page, 2);
  await page.getByTestId('freeze').click();
  expect((await clips(page)).map((c) => [c.kind, c.start, c.duration])).toEqual([
    ['video', 0, 2], ['video', 2, 2], ['video', 4, 3], ['audio', 0, 2], ['audio', 4, 3],
  ]);
  expect(meanDiff(await snapshot(page, 2), at2)).toBeLessThan(1);
  expect(meanDiff(await snapshot(page, 7, 2), at2)).toBeLessThan(1);
  expect(meanDiff(await snapshot(page, 5), at3)).toBeLessThan(1);
  await page.keyboard.press('Control+z');
  expect(await clips(page)).toHaveLength(2);
});

test('blend modes combine a layer with the one below', async ({ page }) => {
  await page.addInitScript(() => {
    const one = (v: number) => ({ v });
    (globalThis as any).mediaClip = (id: string, assetId: string, start: number, duration: number) => ({
      kind: 'media', id, assetId, start: { n: start, d: 1 }, duration: { n: duration, d: 1 }, sourceIn: { n: 0, d: 1 }, linkId: null,
      transform: { x: one(0), y: one(0), scale: one(1), rotation: one(0), opacity: one(1) }, volume: one(1), audio: { fadeIn: { n: 0, d: 1 }, fadeOut: { n: 0, d: 1 }, eqLow: 0, eqMid: 0, eqHigh: 0, compressor: false, compThreshold: -20, compRatio: 4, gate: false, gateThreshold: -50 }, effects: [], transitionIn: null, blend: 'normal', speed: { n: 1, d: 1 }, reverse: false, freeze: false,
    });
  });
  await projectWithClip(page);
  const below = await snapshot(page, 1);
  const [photo] = await importMedia(page, [media('photo.png')]);
  await app(page, ({ controller }) => controller.addTrack('video'));
  await app(page, ({ controller, useStore }, assetId) => {
    const top = useStore.getState().history.present.tracks.filter((t: any) => t.kind === 'video')[1];
    controller.edit({ type: 'insertClips', mode: 'overwrite', items: [{ trackId: top.id, clip: (globalThis as any).mediaClip('overlay', assetId, 0, 5) }] }, 'history.add-clip');
    controller.select(['overlay']);
  }, photo);
  const normal = await snapshot(page, 1);
  const bright = (s: { pixels: Buffer }) => s.pixels.reduce((a, b) => a + b, 0) / s.pixels.length;
  await page.getByTestId('blend').selectOption('multiply');
  const multiply = await snapshot(page, 1);
  await page.getByTestId('blend').selectOption('screen');
  const screen = await snapshot(page, 1);
  // Multiply can only darken, screen can only lighten, and both differ from plain layering.
  expect(bright(multiply)).toBeLessThan(Math.min(bright(below), bright(normal)) + 0.5);
  expect(bright(screen)).toBeGreaterThan(Math.max(bright(below), bright(normal)) - 0.5);
  expect(meanDiff(multiply, normal)).toBeGreaterThan(3);
  expect(meanDiff(screen, multiply)).toBeGreaterThan(3);
  await page.getByTestId('blend').selectOption('normal');
  expect(meanDiff(await snapshot(page, 1), normal)).toBeLessThan(0.5);
});

test('an adjustment layer applies its effects to everything below, only while it lasts', async ({ page }) => {
  await projectWithClip(page);
  const plain1 = await snapshot(page, 1);
  const plain4 = await snapshot(page, 4);
  await page.getByTestId('add-adjust').click();
  await expect(page.getByTestId('lane-fx')).toHaveCount(1);
  await expect(page.getByTestId('fx-panel-effects')).toBeVisible();
  await page.getByTestId('fx-invert').click();
  // The adjustment clip covers 0 to 3 s.
  const inverted = await snapshot(page, 1);
  expect(meanDiff(inverted, plain1)).toBeGreaterThan(40);
  expect(meanDiff(await snapshot(page, 4), plain4)).toBeLessThan(0.5);
  // Half strength sits between the two.
  const adj = (await clips(page)).find((c) => c.kind === 'fx')!;
  await app(page, ({ controller }, id) => controller.edit({ type: 'setProp', clipId: id, prop: 'opacity', value: 0.5, at: { n: 0, d: 1 } }, 'history.level'), adj.id);
  const half = await snapshot(page, 1);
  expect(meanDiff(half, plain1)).toBeGreaterThan(10);
  expect(meanDiff(half, inverted)).toBeGreaterThan(10);
  await page.screenshot({ path: join(outDir, 'm2-adjustment-layer.png') });
  const path = await exportToDisk(page, 'mp4-avc', 720, 'm2-adjust.mp4');
  expect(meanDiff(half, ffmpegFrame(path, 1, 320, 180))).toBeLessThan(8);
});
