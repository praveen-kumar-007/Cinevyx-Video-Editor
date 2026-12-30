import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { addToTimeline, app, boot, importMedia, meanDiff, media, newProject, outDir, snapshot } from './helpers';

interface Cap { id: string; text: string; start: number; end: number; caption: boolean; words: { text: string; t0: number; t1: number }[] }

test('captions are made from real speech, word by word, and saved as subtitles', async ({ page }) => {
  await boot(page);
  await newProject(page, 'Caption test');
  const [photo, speech] = await importMedia(page, [media('photo.png'), media('speech-en.wav')]);
  await addToTimeline(page, speech!);
  await app(page, ({ controller, useStore }, id) => {
    // A picture under the speech, so captions have something to sit on.
    controller.addToTimeline(id);
    const v = useStore.getState().history.present.tracks.find((t: any) => t.kind === 'video');
    controller.edit({ type: 'batch', commands: [
      { type: 'moveClips', onOverlap: 'reject', moves: [{ clipId: v.clips[0].id, trackId: v.id, start: { n: 0, d: 1 } }] },
      { type: 'trimClip', clipId: v.clips[0].id, edge: 'end', to: { n: 9, d: 1 }, mode: 'normal' },
    ] }, 'history.move');
  }, photo);

  await page.getByTestId('left-captions').click();
  await page.getByTestId('caption-language').selectOption('en');
  await page.getByTestId('caption-model').selectOption('tiny');
  await page.screenshot({ path: join(outDir, 'm4-captions-panel.png') });
  await page.getByTestId('caption-generate').click();
  await expect(page.getByTestId('caption-progress')).toBeVisible();
  await expect(page.getByTestId('caption-done')).toBeVisible({ timeout: 800_000 });

  const caps: Cap[] = await app(page, ({ useStore }) =>
    useStore.getState().history.present.tracks.filter((t: any) => t.kind === 'text').flatMap((t: any) => t.clips).map((c: any) => ({
      id: c.id, text: c.text.content, start: c.start.n / c.start.d, end: (c.start.n / c.start.d) + c.duration.n / c.duration.d, caption: c.caption,
      words: c.words.map((w: any) => ({ text: w.text, t0: w.t0.n / w.t0.d, t1: w.t1.n / w.t1.d })),
    })),
  );
  console.log('captions:', caps.map((c) => `[${c.start.toFixed(2)}-${c.end.toFixed(2)}] ${c.text}`).join(' | '));
  expect(caps.length).toBeGreaterThanOrEqual(3);
  const all = caps.map((c) => c.text).join(' ').toLowerCase();
  // The spoken sentence is recognised (a small model may miss a word, not most of them).
  const heard = ['hello', 'today', 'edit', 'video', 'together', 'quick', 'brown', 'fox', 'lazy', 'dog'].filter((w) => all.includes(w));
  expect(heard.length, `heard: ${all}`).toBeGreaterThanOrEqual(8);
  // Captions are in order, never overlap, and every word has a time inside its caption.
  for (let i = 0; i < caps.length; i++) {
    const c = caps[i]!;
    expect(c.caption).toBe(true);
    expect(c.end).toBeGreaterThan(c.start);
    if (i > 0) expect(c.start).toBeGreaterThanOrEqual(caps[i - 1]!.end - 1e-6);
    expect(c.words.length).toBe(c.text.split(/\s+/).length);
    for (let k = 1; k < c.words.length; k++) expect(c.words[k]!.t0).toBeGreaterThanOrEqual(c.words[k - 1]!.t0);
    expect(c.words[c.words.length - 1]!.t0).toBeLessThanOrEqual(c.end - c.start + 0.05);
  }

  // Word-by-word highlight: within one caption the picture changes as the spoken word moves on.
  const long = caps.find((c) => c.words.length >= 3)!;
  const at = (t: number) => snapshot(page, Math.round(t * 30), 30, 640);
  const first = await at(long.start + long.words[0]!.t0 + 0.02);
  const last = await at(long.start + long.words[long.words.length - 1]!.t0 + 0.02);
  expect(meanDiff(first, last)).toBeGreaterThan(0.05);
  // With the highlight switched off the two moments look the same.
  await app(page, ({ controller }, id) => controller.edit({ type: 'setText', clipId: id, text: { highlight: '' } }, 'history.text'), long.id);
  expect(meanDiff(await at(long.start + long.words[0]!.t0 + 0.02), await at(long.start + long.words[long.words.length - 1]!.t0 + 0.02))).toBe(0);
  await page.keyboard.press('Control+z');
  await app(page, ({ controller }, t) => controller.seekSeconds(t), long.start + long.words[1]!.t0 + 0.05);
  await page.screenshot({ path: join(outDir, 'm4-captions.png') });

  // Subtitle text carries the same captions, and one undo removes them all.
  const srt: string = await app(page, ({ controller }) => controller.subtitleText('srt'));
  expect(srt.split('-->').length - 1).toBe(caps.length);
  expect(srt).toContain(caps[0]!.text);
  expect(await app(page, ({ controller }) => controller.subtitleText('vtt'))).toMatch(/^WEBVTT/);
  await page.keyboard.press('Control+z');
  expect(await app(page, ({ useStore }) => useStore.getState().history.present.tracks.some((t: any) => t.kind === 'text'))).toBe(false);
  await page.keyboard.press('Control+Shift+z');

  // A subtitle file can be read back in as captions.
  const added = await page.evaluate(async (text) => (globalThis as any).__cinevyx.controller.importSubtitles(new File([text], 'subs.srt')), srt);
  expect(added).toBe(caps.length);
});
