import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { addToTimeline, app, boot, clips, durationSec, exportToDisk, ffprobe, importMedia, meanVolumeDb, media, newProject, outDir } from './helpers';

test.beforeEach(({}, info) => test.skip(info.project.name !== 'desktop', 'same code path on both viewports'));

test('silences are found in the sound and cut out of every track', async ({ page }) => {
  await boot(page);
  await newProject(page, 'Silence test');
  const [tone, photo] = await importMedia(page, [media('tone.wav'), media('photo.png')]);
  // Sound: tone 0-4 s, nothing 4-7 s, tone 7-11 s. Picture: a photo across all of it.
  await addToTimeline(page, tone!);
  await addToTimeline(page, tone!);
  await app(page, ({ controller, useStore }, id) => {
    const a = useStore.getState().history.present.tracks.find((t: any) => t.kind === 'audio');
    controller.edit({ type: 'moveClips', onOverlap: 'reject', moves: [{ clipId: a.clips[1].id, trackId: a.id, start: { n: 7, d: 1 } }] }, 'history.move');
    controller.addToTimeline(id);
    const v = useStore.getState().history.present.tracks.find((t: any) => t.kind === 'video');
    controller.edit({ type: 'batch', commands: [
      { type: 'moveClips', onOverlap: 'reject', moves: [{ clipId: v.clips[0].id, trackId: v.id, start: { n: 0, d: 1 } }] },
      { type: 'trimClip', clipId: v.clips[0].id, edge: 'end', to: { n: 11, d: 1 }, mode: 'normal' },
    ] }, 'history.move');
  }, photo);
  expect(await durationSec(page)).toBe(11);

  await page.getByTestId('left-captions').click();
  await page.getByTestId('remove-silences').click();
  await expect(page.getByTestId('notice')).toContainText('1 silences removed');
  // Three seconds of quiet less a little kept on each side of the sound.
  const d = await durationSec(page);
  expect(d).toBeGreaterThan(8.1);
  expect(d).toBeLessThan(8.4);
  const list = await clips(page);
  const sound = list.filter((c) => c.kind === 'audio');
  expect(sound[0]!.start).toBe(0);
  // The second tone moved from 7 s to just after the first, with a short breath of quiet kept.
  expect(sound[1]!.start).toBeGreaterThan(4.1);
  expect(sound[1]!.start).toBeLessThan(4.4);
  // The picture was cut by the same amount, in two pieces that still meet.
  const v = list.filter((c) => c.kind === 'video');
  expect(v).toHaveLength(2);
  expect(v[0]!.start + v[0]!.duration).toBeCloseTo(v[1]!.start, 5);

  const path = await exportToDisk(page, 'mp4-avc', 480, 'm4-silence.mp4');
  expect(Math.abs(Number(ffprobe(path).format.duration) - d)).toBeLessThan(0.1);
  // No long quiet stretch is left in the middle.
  expect(meanVolumeDb(path, 3.5, 5)).toBeGreaterThan(-45);
  await page.keyboard.press('Control+z');
  expect(await durationSec(page)).toBe(11);
  // Nothing to do when the bar is set so low that the gap does not count as long enough.
  await app(page, ({ controller }) => controller.removeSilences({ thresholdDb: -40, minSilence: 5, padding: 0.12 }));
  await expect(page.getByTestId('notice')).toContainText('No silences');
});

test('edit by transcript: removing words removes their video, sound and caption text', async ({ page }) => {
  await boot(page);
  await newProject(page, 'Transcript test');
  const [id] = await importMedia(page, [media('landscape-720p30.mp4')]);
  await addToTimeline(page, id!);
  // A caption with word timing, as speech recognition would make it: one word per second from 0.5 s.
  await app(page, ({ controller, useStore }) => {
    const { core } = (globalThis as any).__cinevyx;
    const words = ['यह', 'वीडियो', 'um', 'बहुत', 'अच्छा'];
    const track = core.createTrack('text', 'CC1');
    const clip = {
      ...core.makeTextClip({ id: 'cap', start: core.rat(1, 2), duration: core.rat(9, 2), content: words.join(' ') }),
      caption: true,
      words: words.map((text: string, i: number) => ({ text, t0: core.rat(i * 8, 10), t1: core.rat(i * 8 + 7, 10) })),
    };
    controller.edit({ type: 'batch', commands: [{ type: 'addTrack', track }, { type: 'insertClips', mode: 'overwrite', items: [{ trackId: track.id, clip }] }] }, 'history.captions');
    void useStore;
  });
  await page.getByTestId('left-captions').click();
  await expect(page.getByTestId('word')).toHaveCount(5);
  await page.screenshot({ path: join(outDir, 'm4-transcript.png') });

  // Filler removal takes out "um" only.
  await page.getByTestId('remove-fillers').click();
  await expect(page.getByTestId('notice')).toContainText('1 filler sounds removed');
  await expect(page.getByTestId('word')).toHaveText(['यह', 'वीडियो', 'बहुत', 'अच्छा']);
  expect(await durationSec(page)).toBeCloseTo(5 - 0.7, 1);

  // Select "वीडियो" to "बहुत" with Shift and remove them.
  const before = await durationSec(page);
  await page.getByTestId('word').nth(1).click();
  await page.getByTestId('word').nth(2).click({ modifiers: ['Shift'] });
  await expect(page.getByTestId('remove-words')).toContainText('2');
  await page.getByTestId('remove-words').click();
  await expect(page.getByTestId('word')).toHaveText(['यह', 'अच्छा']);
  const after = await durationSec(page);
  expect(before - after).toBeGreaterThan(1.4);
  expect(before - after).toBeLessThan(2);
  const caption = await app(page, ({ useStore }) => useStore.getState().history.present.tracks.filter((t: any) => t.kind === 'text').flatMap((t: any) => t.clips.map((c: any) => c.text.content)));
  expect(caption.join(' ')).toBe('यह अच्छा');
  // Picture and its sound were cut together and are still the same length.
  const list = await clips(page);
  const end = (kind: string) => Math.max(...list.filter((c) => c.kind === kind).map((c) => c.start + c.duration));
  expect(end('video')).toBeCloseTo(end('audio'), 5);
  await page.keyboard.press('Control+z');
  await expect(page.getByTestId('word')).toHaveCount(4);
});
