import { expect, test } from '@playwright/test';
import { addToTimeline, app, boot, clips, exportToDisk, ffmpegFrame, ffprobe, importMedia, meanDiff, media, newProject, snapshot } from './helpers';

/** A project holding a few frames of a photo with a Hindi title over it: enough to prove a size, quick to encode. */
async function shortProject(page: import('@playwright/test').Page, frames: number): Promise<void> {
  await boot(page);
  await newProject(page, 'Big export');
  const [photo] = await importMedia(page, [media('photo.png')]);
  await addToTimeline(page, photo!);
  const v = (await clips(page)).find((c) => c.kind === 'video')!;
  await app(page, ({ controller }, a) => {
    controller.edit({ type: 'trimClip', clipId: a.id, edge: 'end', to: { n: a.frames, d: 30 }, mode: 'normal' }, 'history.trim');
    controller.seekSeconds(0);
    controller.addText();
  }, { id: v.id, frames });
  const text = (await clips(page)).find((c) => c.kind === 'text')!;
  await app(page, ({ controller }, a) => controller.edit({ type: 'batch', commands: [
    { type: 'setText', clipId: a.id, text: { content: 'नमस्ते 16K', size: 0.2 } },
    { type: 'trimClip', clipId: a.id, edge: 'end', to: { n: a.frames, d: 30 }, mode: 'normal' },
  ] }, 'history.text'), { id: text.id, frames });
}

test('the device reports its real export limits and the dialog offers only those', async ({ page }) => {
  await shortProject(page, 3);
  await app(page, ({ controller }) => controller.limits);
  const caps = await app(page, ({ useStore }) => ({ max: useStore.getState().caps.maxEncode, tex: useStore.getState().caps.maxTexture }));
  console.log('export limits:', JSON.stringify(caps));
  expect(caps.tex).toBeGreaterThanOrEqual(4096);
  await page.getByTestId('export-open').click();
  await page.getByTestId('preset-custom').click();
  for (const format of ['mp4-avc', 'webm-vp9', 'webm-av1'] as const) {
    const codec = format === 'mp4-avc' ? 'avc' : format === 'webm-vp9' ? 'vp9' : 'av1';
    if (!caps.max[codec]) continue;
    await page.getByTestId('export-format').selectOption(format);
    const offered = (await page.getByTestId('export-size').locator('option').evaluateAll((os) => os.map((o) => Number((o as HTMLOptionElement).value)))).filter(Boolean);
    expect(Math.max(...offered, 1080), format).toBeLessThanOrEqual(Math.max(caps.max[codec], 1080));
    if (caps.max[codec] >= 4320 && caps.tex >= 7680) expect(offered, format).toContain(4320);
  }
});

test('8K export: 7680 x 4320, and the picture matches the preview', async ({ page }) => {
  await shortProject(page, 3);
  const caps = await app(page, ({ useStore }) => useStore.getState().caps);
  const format = caps.maxEncode.vp9 >= 4320 ? 'webm-vp9' : caps.maxEncode.av1 >= 4320 ? 'webm-av1' : null;
  test.skip(!format || caps.maxTexture < 7680, 'This device has no 8K encoder');
  const before = await snapshot(page, 0);
  const t0 = Date.now();
  const path = await exportToDisk(page, format!, 4320, 'heavy-8k.webm');
  const v = ffprobe(path).streams.find((s) => s.codec_type === 'video')!;
  console.log(`8K: ${v.codec_name} ${v.width}x${v.height}, ${v.nb_read_frames} frames in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  expect([v.width, v.height]).toEqual([7680, 4320]);
  expect(Number(v.nb_read_frames)).toBe(3);
  expect(meanDiff(before, ffmpegFrame(path, 0, 320, 180))).toBeLessThan(8);
});

test('16K export: 15360 x 8640 with AV1, and the picture matches the preview', async ({ page }) => {
  await shortProject(page, 2);
  const caps = await app(page, ({ useStore }) => useStore.getState().caps);
  test.skip(caps.maxEncode.av1 < 8640 || caps.maxTexture < 15360, 'This device cannot encode or hold a 16K frame');
  const before = await snapshot(page, 0);
  const t0 = Date.now();
  const path = await exportToDisk(page, 'webm-av1', 8640, 'heavy-16k.webm');
  const v = ffprobe(path).streams.find((s) => s.codec_type === 'video')!;
  console.log(`16K: ${v.codec_name} ${v.width}x${v.height}, ${v.nb_read_frames} frames in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  expect([v.width, v.height]).toEqual([15360, 8640]);
  expect(Number(v.nb_read_frames)).toBe(2);
  // A little looser than at 8K: AV1 smooths the test picture's fine noise patch more. The frame was also checked by eye.
  expect(meanDiff(before, ffmpegFrame(path, 0, 320, 180))).toBeLessThan(12);
});
