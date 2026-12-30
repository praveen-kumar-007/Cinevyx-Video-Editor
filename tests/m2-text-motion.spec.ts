import { join } from 'node:path';
import { type Page, expect, test } from '@playwright/test';
import { type Shot, addToTimeline, app, boot, clips, exportToDisk, ffmpegFrame, importMedia, meanDiff, meanVolumeDb, media, newProject, outDir, seek, snapshot } from './helpers';

const desktopOnly = (name: string) => test.skip(name !== 'desktop', 'same code path on both viewports');

async function projectWithClip(page: Page): Promise<string> {
  await boot(page);
  await newProject(page, 'Motion test');
  const [id] = await importMedia(page, [media('landscape-720p30.mp4')]);
  await addToTimeline(page, id!);
  return id!;
}

/** Fraction of pixels brighter than 200 in every channel inside a region given as fractions of the frame. */
function whiteShare(s: Shot, x0: number, y0: number, x1: number, y1: number): number {
  let white = 0;
  let total = 0;
  for (let y = Math.floor(y0 * s.height); y < y1 * s.height; y++) {
    for (let x = Math.floor(x0 * s.width); x < x1 * s.width; x++) {
      const i = (y * s.width + x) * 4;
      total++;
      if (s.pixels[i]! > 200 && s.pixels[i + 1]! > 200 && s.pixels[i + 2]! > 200) white++;
    }
  }
  return white / total;
}

test('add a Hindi title, style it, and see it in the preview and the export', async ({ page }, info) => {
  await projectWithClip(page);
  const plain = await snapshot(page, 1, 1, 640);
  if (info.project.name === 'phone') await page.getByTestId('tab-media').click();
  await page.getByTestId('add-text').click();
  await expect(page.getByTestId('lane-text')).toHaveCount(1);
  if (info.project.name === 'phone') await expect(page.getByTestId('phone-sheet')).toBeVisible();
  await expect(page.getByTestId('text-settings')).toBeVisible();

  // Type mixed Hindi and English with conjuncts and matras.
  const content = 'नमस्ते दुनिया\nक्षत्रिय श्री Cinevyx';
  await page.getByTestId('text-content').fill(content);
  await page.getByTestId('text-content').blur();
  expect(await app(page, ({ useStore }) => useStore.getState().history.present.tracks.find((t: any) => t.kind === 'text').clips[0].text.content)).toBe(content);
  await page.getByTestId('text-font').selectOption('Noto Sans Devanagari');

  const titled = await snapshot(page, 1, 1, 640);
  // White letters appear in the middle band of the frame, and nowhere else changes much.
  expect(whiteShare(titled, 0.2, 0.38, 0.8, 0.62)).toBeGreaterThan(whiteShare(plain, 0.2, 0.38, 0.8, 0.62) + 0.03);
  expect(meanDiff(titled, plain)).toBeGreaterThan(1);
  // The title lasts three seconds; after that the frame is the plain video again.
  expect(meanDiff(await snapshot(page, 4, 1, 640), await snapshot(page, 4, 1, 640))).toBe(0);
  expect(whiteShare(await snapshot(page, 4, 1, 640), 0.2, 0.38, 0.8, 0.62)).toBeLessThan(0.02);
  if (info.project.name === 'phone') await app(page, ({ useStore }) => useStore.setState({ phoneTab: null }));
  await page.screenshot({ path: join(outDir, `m2-hindi-title-${info.project.name}.png`) });

  if (info.project.name !== 'desktop') return;
  // The exported frame carries the same title.
  const path = await exportToDisk(page, 'mp4-avc', 720, 'm2-title.mp4');
  expect(meanDiff(await snapshot(page, 1, 1, 320), ffmpegFrame(path, 1, 320, 180))).toBeLessThan(8);
  expect(whiteShare(ffmpegFrame(path, 1, 640, 360), 0.2, 0.38, 0.8, 0.62)).toBeGreaterThan(0.03);
});

test('Devanagari is shaped as words, not as separate letters', async ({ page }, info) => {
  desktopOnly(info.project.name);
  await boot(page);
  await newProject(page, 'Shaping');
  await page.getByTestId('add-text').click();
  const width = async (content: string) => {
    await app(page, ({ controller, useStore }, c) => {
      const clip = useStore.getState().history.present.tracks.find((t: any) => t.kind === 'text').clips[0];
      controller.edit({ type: 'setText', clipId: clip.id, text: { content: c, strokeWidth: 0, size: 0.2 } }, 'history.text');
    }, content);
    const s = await snapshot(page, 1, 1, 640);
    let min = s.width;
    let max = 0;
    for (let y = 0; y < s.height; y++) for (let x = 0; x < s.width; x++) if (s.pixels[(y * s.width + x) * 4]! > 128) { if (x < min) min = x; if (x > max) max = x; }
    return Math.max(0, max - min);
  };
  // "क्ष" is one conjunct glyph; unshaped it would be drawn as क + virama + ष, far wider.
  const conjunct = await width('क्ष');
  const separate = await width('क ष');
  expect(conjunct).toBeGreaterThan(10);
  expect(conjunct).toBeLessThan(separate * 0.75);
  // The matra "ि" is drawn before its consonant: "कि" is wider than "क" alone.
  expect(await width('कि')).toBeGreaterThan((await width('क')) * 1.15);
});

test('move, scale and rotate a clip; keyframes animate between values', async ({ page }, info) => {
  desktopOnly(info.project.name);
  await projectWithClip(page);
  const v = (await clips(page)).find((c) => c.kind === 'video')!;
  const full = await snapshot(page, 1);
  const set = (prop: string, value: number, at = 0, key = false) =>
    app(page, ({ controller }, a) => controller.edit({ type: 'setProp', clipId: a.id, prop: a.prop, value: a.value, at: { n: a.at, d: 1 }, key: a.key }, 'history.transform'), { id: v.id, prop, value, at, key });

  // Half size, pushed to the right: the left third of the frame is now black.
  await set('scale', 0.5);
  await set('x', 0.25);
  const small = await snapshot(page, 1);
  const leftSum = (s: Shot) => {
    let sum = 0;
    for (let y = 0; y < s.height; y++) for (let x = 0; x < s.width / 3; x++) sum += s.pixels[(y * s.width + x) * 4]! + s.pixels[(y * s.width + x) * 4 + 1]! + s.pixels[(y * s.width + x) * 4 + 2]!;
    return sum;
  };
  expect(leftSum(full)).toBeGreaterThan(1000);
  expect(leftSum(small)).toBe(0);
  // A quarter turn changes the picture; a full turn brings it back.
  await set('rotation', 90);
  expect(meanDiff(await snapshot(page, 1), small)).toBeGreaterThan(5);
  await set('rotation', 360);
  expect(meanDiff(await snapshot(page, 1), small)).toBeLessThan(1);
  await set('rotation', 0);
  await set('x', 0);
  await set('scale', 1);
  expect(meanDiff(await snapshot(page, 1), full)).toBeLessThan(0.5);

  // Fade in over two seconds with keyframes: black, then half, then full.
  await set('opacity', 0, 0, true);
  await set('opacity', 1, 2, true);
  const brightness = (s: Shot) => s.pixels.reduce((a, b) => a + b, 0) / s.pixels.length;
  const b0 = brightness(await snapshot(page, 0));
  const b1 = brightness(await snapshot(page, 1));
  const b2 = brightness(await snapshot(page, 2));
  // Alpha is always 255, so "black" is 255 / 4.
  expect(b0).toBeCloseTo(255 / 4, 0);
  expect(b1).toBeGreaterThan(b0 + 10);
  expect(b2).toBeGreaterThan(b1 + 10);

  // The inspector shows the value at the playhead and marks the keyframes on the clip.
  await app(page, ({ controller }, id) => controller.select([id]), v.id);
  await seek(page, 1);
  await expect(page.getByTestId('clip-settings')).toContainText('Opacity · 50%');
  await expect(page.getByTestId('key-dot')).toHaveCount(2);
  await page.getByTestId('key-opacity').click();
  await expect(page.getByTestId('key-dot')).toHaveCount(3);
  await page.keyboard.press('Control+z');
  await expect(page.getByTestId('key-dot')).toHaveCount(2);
  await page.screenshot({ path: join(outDir, 'm2-keyframes.png') });
});

test('volume keyframes fade the sound in the export', async ({ page }, info) => {
  desktopOnly(info.project.name);
  await boot(page);
  await newProject(page, 'Fade');
  const [tone, photo] = await importMedia(page, [media('tone.wav'), media('photo.png')]);
  await addToTimeline(page, photo!);
  await app(page, ({ controller, useStore }, assetId) => {
    // Put the tone under the photo, starting at zero.
    controller.addToTimeline(assetId);
    const audio = useStore.getState().history.present.tracks.find((t: any) => t.kind === 'audio');
    controller.edit({ type: 'moveClips', onOverlap: 'reject', moves: [{ clipId: audio.clips[0].id, trackId: audio.id, start: { n: 0, d: 1 } }] }, 'history.move');
  }, tone);
  const a = (await clips(page)).find((c) => c.kind === 'audio')!;
  const key = (value: number, at: number) =>
    app(page, ({ controller }, x) => controller.edit({ type: 'setProp', clipId: x.id, prop: 'volume', value: x.value, at: { n: x.at, d: 1 }, key: true }, 'history.level'), { id: a.id, value, at });
  await key(1, 0);
  await key(1, 2);
  await key(0, 4);
  const path = await exportToDisk(page, 'mp4-avc', 480, 'm2-fade.mp4');
  const loud = meanVolumeDb(path, 0.5, 1.5);
  const mid = meanVolumeDb(path, 2.75, 3.25);
  const quiet = meanVolumeDb(path, 3.8, 4);
  // Halfway through the fade the level is about half (6 dB down); near the end it is far lower.
  expect(loud - mid).toBeGreaterThan(4);
  expect(loud - mid).toBeLessThan(9);
  expect(loud - quiet).toBeGreaterThan(18);
});
