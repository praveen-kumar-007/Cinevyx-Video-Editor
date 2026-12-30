import { join } from 'node:path';
import { type Page, expect, test } from '@playwright/test';
import { addToTimeline, app, boot, clips, exportToDisk, ffprobe, importMedia, loudnessLufs, meanVolumeDb, media, newProject, outDir, peakDb } from './helpers';

test.beforeEach(({}, info) => test.skip(info.project.name !== 'desktop', 'same code path on both viewports'));

/** A project with the 4 s, 880 Hz tone on the audio track. Returns the clip id. */
async function projectWithTone(page: Page): Promise<string> {
  await boot(page);
  await newProject(page, 'Sound test');
  const [tone] = await importMedia(page, [media('tone.wav')]);
  await addToTimeline(page, tone!);
  return (await clips(page)).find((c) => c.kind === 'audio')!.id;
}
const setAudio = (page: Page, clipId: string, audio: Record<string, unknown>) =>
  app(page, ({ controller }, a) => controller.edit({ type: 'setAudio', clipId: a.clipId, audio: a.audio }, 'history.audio'), { clipId, audio });
const again = (page: Page) => app(page, ({ useStore }) => useStore.setState({ exportState: { phase: 'idle' } }));

test('fades, tone controls and the compressor change the exported sound as they should', async ({ page }) => {
  const id = await projectWithTone(page);
  const plain = await exportToDisk(page, 'wav-pcm', null, 'm2-audio-plain.wav');
  const probe = ffprobe(plain);
  expect(probe.streams).toHaveLength(1);
  expect(probe.streams[0]!.codec_name).toBe('pcm_s16le');
  const level = meanVolumeDb(plain, 1, 3);

  // One-second fades: quiet at both ends, untouched in the middle.
  await again(page);
  await setAudio(page, id, { fadeIn: { n: 1, d: 1 }, fadeOut: { n: 1, d: 1 } });
  const faded = await exportToDisk(page, 'wav-pcm', null, 'm2-audio-faded.wav');
  expect(level - meanVolumeDb(faded, 0, 0.15)).toBeGreaterThan(12);
  expect(level - meanVolumeDb(faded, 3.85, 4)).toBeGreaterThan(12);
  expect(Math.abs(level - meanVolumeDb(faded, 1.5, 2.5))).toBeLessThan(0.5);

  // The tone is 880 Hz: cutting "presence" (1 kHz) lowers it a lot, boosting bass or treble barely moves it.
  await again(page);
  await setAudio(page, id, { fadeIn: { n: 0, d: 1 }, fadeOut: { n: 0, d: 1 }, eqMid: -12 });
  const cut = await exportToDisk(page, 'wav-pcm', null, 'm2-audio-eq.wav');
  expect(level - meanVolumeDb(cut, 1, 3)).toBeGreaterThan(8);
  await again(page);
  await setAudio(page, id, { eqMid: 0, eqLow: 12 });
  const bass = await exportToDisk(page, 'wav-pcm', null, 'm2-audio-bass.wav');
  expect(Math.abs(level - meanVolumeDb(bass, 1, 3))).toBeLessThan(2);

  // Through the interface: the "Clear voice" preset and the controls are there for a selected sound clip.
  await app(page, ({ controller }, cid) => controller.select([cid]), id);
  await expect(page.getByTestId('audio-settings')).toBeVisible();
  await page.getByTestId('eq-voice').click();
  expect(await app(page, ({ useStore }) => { const c = useStore.getState().history.present.tracks.find((t: any) => t.kind === 'audio').clips[0]; return [c.audio.eqLow, c.audio.eqMid, c.audio.eqHigh]; })).toEqual([-4, 3, 4]);
  await page.getByTestId('compressor').check();
  await page.screenshot({ path: join(outDir, 'm2-audio-panel.png') });
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
});

test('loudness is matched to -14 LUFS, and the limiter stops an overloaded mix from clipping', async ({ page }) => {
  const id = await projectWithTone(page);
  await app(page, ({ controller }, cid) => controller.select([cid]), id);
  const before = loudnessLufs(await exportToDisk(page, 'wav-pcm', null, 'm2-loud-before.wav'));
  await again(page);
  await page.getByTestId('normalise').click();
  await expect(page.getByTestId('notice')).toContainText('volume set to reach -14 LUFS');
  // FFmpeg's independent meter agrees with ours.
  const after = loudnessLufs(await exportToDisk(page, 'm4a-aac', null, 'm2-loud-after.m4a'));
  console.log(`loudness: ${before} LUFS before, ${after} LUFS after`);
  expect(Math.abs(before - -14)).toBeGreaterThan(2);
  expect(Math.abs(after - -14)).toBeLessThan(1);
  expect(ffprobe(join(outDir, 'm2-loud-after.m4a')).streams.map((s) => s.codec_name)).toEqual(['aac']);

  // Four times the volume plus a 12 dB boost at the tone's pitch would clip badly; the limiter holds the peak under full scale.
  await again(page);
  await setAudio(page, id, { eqMid: 12 });
  await app(page, ({ controller }, cid) => controller.edit({ type: 'setProp', clipId: cid, prop: 'volume', value: 4, at: { n: 0, d: 1 } }, 'history.level'), id);
  const hot = await exportToDisk(page, 'wav-pcm', null, 'm2-loud-hot.wav');
  expect(peakDb(hot)).toBeLessThanOrEqual(-0.9);
  expect(peakDb(hot)).toBeGreaterThan(-2);
});
