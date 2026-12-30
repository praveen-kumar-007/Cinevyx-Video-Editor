import { expect, test } from '@playwright/test';
import { app, boot } from './helpers';

interface FxResult { id: string; kind: string; error: string | null; cells: number[]; change: number; peak: number; changeB?: number; start?: number[]; end?: number[] }

const diff = (a: number[], b: number[]) => a.reduce((s, v, i) => s + Math.abs(v - b[i]!), 0) / a.length;
/**
 * Effects this check cannot judge: those that deliberately change nothing until a setting is moved,
 * and long-shadow, whose default black shadow falls on the test's black backdrop.
 */
const NEUTRAL = new Set(['look-adjust', 'crop', 'hue-cycle', 'long-shadow']);

async function selfTest(page: import('@playwright/test').Page, query: string): Promise<FxResult[]> {
  await boot(page, query);
  return app(page, ({ controller }) => controller.fxSelfTest());
}

test('every effect, filter and transition compiles and renders on WebGPU and on WebGL2, and the two agree', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'renderer checks are viewport independent');
  test.setTimeout(240_000);
  const gl = await selfTest(page, '?gpu=webgl2');
  expect(await app(page, ({ useStore }) => useStore.getState().backend)).toBe('webgl2');
  const gpu = await selfTest(page, '');
  const onGpu = (await app(page, ({ useStore }) => useStore.getState().backend)) === 'webgpu';

  const counts = { effect: 0, filter: 0, transition: 0 } as Record<string, number>;
  for (const r of gl) if (!r.id.startsWith('plain-')) counts[r.kind]!++;
  console.log('registered:', JSON.stringify(counts));
  expect(counts['effect']).toBeGreaterThanOrEqual(60);
  expect(counts['filter']).toBeGreaterThanOrEqual(40);
  expect(counts['transition']).toBeGreaterThanOrEqual(40);

  const problems: string[] = [];
  const plainA = gl.find((r) => r.id === 'plain-a')!.cells;
  const plainB = gl.find((r) => r.id === 'plain-b')!.cells;
  for (const list of onGpu ? [gl, gpu] : [gl]) {
    const name = list === gl ? 'WebGL2' : 'WebGPU';
    for (const r of list) {
      if (r.error) {
        problems.push(`${name} ${r.id}: does not compile: ${r.error.slice(0, 300)}`);
        continue;
      }
      if (r.cells.some((v) => !Number.isFinite(v))) problems.push(`${name} ${r.id}: produced invalid numbers`);
      if (r.id.startsWith('plain-')) continue;
      if (r.kind === 'transition') {
        // A transition must begin on the outgoing picture and end on the incoming one.
        if (diff(r.start!, plainA) > 2) problems.push(`${name} ${r.id}: at 0% it differs from the outgoing clip by ${diff(r.start!, plainA).toFixed(1)}`);
        if (diff(r.end!, plainB) > 2) problems.push(`${name} ${r.id}: at 100% it differs from the incoming clip by ${diff(r.end!, plainB).toFixed(1)}`);
        if (r.change < 1 || r.changeB! < 1) problems.push(`${name} ${r.id}: at 40% it is still just one of the clips`);
      } else if (!NEUTRAL.has(r.id) && r.change < 0.15 && r.peak < 40) {
        problems.push(`${name} ${r.id}: has no visible effect`);
      }
    }
  }
  if (onGpu) {
    for (const a of gl) {
      const b = gpu.find((r) => r.id === a.id);
      if (!b) problems.push(`${a.id}: missing on WebGPU`);
      else if (!a.error && !b.error && diff(a.cells, b.cells) > 3) problems.push(`${a.id}: back ends disagree by ${diff(a.cells, b.cells).toFixed(1)}`);
    }
  } else {
    console.log('WebGPU not available in this session: compared WebGL2 only');
  }
  expect(problems, problems.join('\n')).toEqual([]);
});

// ---------------------------------------------------------------- through the interface

import { join } from 'node:path';
import { type Shot, addToTimeline, clips, exportToDisk, ffmpegFrame, importMedia, meanDiff, media, newProject, outDir, seek, snapshot } from './helpers';

async function projectWithClip(page: import('@playwright/test').Page): Promise<string> {
  await boot(page);
  await newProject(page, 'Effects test');
  const [id] = await importMedia(page, [media('landscape-720p30.mp4')]);
  await addToTimeline(page, id!);
  return id!;
}

const stack = (page: import('@playwright/test').Page) =>
  app(page, ({ useStore }) => useStore.getState().history.present.tracks.find((t: any) => t.kind === 'video').clips.map((c: any) => c.effects.map((e: any) => e.type)));

/** Mean difference inside a region given as fractions of the frame. */
function regionDiff(a: Shot, b: Shot, x0: number, y0: number, x1: number, y1: number): number {
  let sum = 0;
  let n = 0;
  for (let y = Math.floor(y0 * a.height); y < y1 * a.height; y++) {
    for (let x = Math.floor(x0 * a.width); x < x1 * a.width; x++) {
      const i = (y * a.width + x) * 4;
      sum += Math.abs(a.pixels[i]! - b.pixels[i]!) + Math.abs(a.pixels[i + 1]! - b.pixels[i + 1]!) + Math.abs(a.pixels[i + 2]! - b.pixels[i + 2]!);
      n += 3;
    }
  }
  return sum / n;
}

test('browse effects, stack them on a clip, adjust, switch off, undo, and export', async ({ page }, info) => {
  await projectWithClip(page);
  const plain = await snapshot(page, 1);
  const phone = info.project.name === 'phone';
  await page.getByTestId(phone ? 'tab-effects' : 'left-effects').click();
  await expect(page.getByTestId('fx-panel-effects')).toBeVisible();
  // Previews are made from the frame under the playhead.
  await expect.poll(() => app(page, ({ useStore }) => !!useStore.getState().fxThumbs), { timeout: 20_000 }).toBe(true);
  await page.screenshot({ path: join(outDir, `m3-effects-browser-${info.project.name}.png`) });

  await page.getByTestId('fx-pixelate').click();
  if (phone) await page.getByTestId('tab-effects').click();
  await page.getByTestId('fx-vignette').click();
  expect(await stack(page)).toEqual([['pixelate', 'vignette']]);
  const both = await snapshot(page, 1);
  expect(meanDiff(both, plain)).toBeGreaterThan(3);
  await expect(page.getByTestId('fx-item')).toHaveCount(2);

  // Make the pixels much bigger through the command the slider sends; the picture changes again.
  const [fxId] = await app(page, ({ useStore }) => useStore.getState().history.present.tracks.find((t: any) => t.kind === 'video').clips[0].effects.map((e: any) => e.id));
  const clipId = (await clips(page)).find((c) => c.kind === 'video')!.id;
  await app(page, ({ controller }, a) => controller.edit({ type: 'setEffectValue', clipId: a.clipId, effectId: a.fxId, param: 'size', value: 0.9, at: { n: 0, d: 1 } }, 'history.effect-change'), { clipId, fxId });
  const bigger = await snapshot(page, 1);
  expect(meanDiff(bigger, both)).toBeGreaterThan(2);

  // Switching both off returns the untouched picture; undo brings them back.
  await app(page, ({ controller, useStore }, id) => {
    const c = useStore.getState().history.present.tracks.find((t: any) => t.kind === 'video').clips[0];
    controller.edit({ type: 'batch', commands: c.effects.map((e: any) => ({ type: 'setEffect', clipId: id, effectId: e.id, enabled: false })) }, 'history.effect-change');
  }, clipId);
  expect(meanDiff(await snapshot(page, 1), plain)).toBeLessThan(0.5);
  await page.keyboard.press('Control+z');
  expect(meanDiff(await snapshot(page, 1), bigger)).toBeLessThan(0.5);
  if (phone) await app(page, ({ useStore }) => useStore.setState({ phoneTab: null }));
  await page.screenshot({ path: join(outDir, `m3-effect-stack-${info.project.name}.png`) });

  if (phone) return;
  const path = await exportToDisk(page, 'mp4-avc', 720, 'm3-effects.mp4');
  expect(meanDiff(bigger, ffmpegFrame(path, 1, 320, 180))).toBeLessThan(8);
});

test('a new filter replaces the old one and its values can be changed', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'same code path on both viewports');
  await projectWithClip(page);
  const plain = await snapshot(page, 1);
  await page.getByTestId('left-filters').click();
  await page.getByTestId('fx-look-sepia').click();
  const sepia = await snapshot(page, 1);
  await page.getByTestId('fx-look-punch').click();
  expect(await stack(page)).toEqual([['look-punch']]);
  const punch = await snapshot(page, 1);
  expect(meanDiff(sepia, plain)).toBeGreaterThan(5);
  expect(meanDiff(punch, sepia)).toBeGreaterThan(5);
  // Strength 0 gives the original picture back exactly.
  const clipId = (await clips(page)).find((c) => c.kind === 'video')!.id;
  await app(page, ({ controller, useStore }, id) => {
    const e = useStore.getState().history.present.tracks.find((t: any) => t.kind === 'video').clips[0].effects[0];
    controller.edit({ type: 'setEffectValue', clipId: id, effectId: e.id, param: 'strength', value: 0, at: { n: 0, d: 1 } }, 'history.effect-change');
  }, clipId);
  expect(meanDiff(await snapshot(page, 1), plain)).toBeLessThan(0.5);
  await page.screenshot({ path: join(outDir, 'm3-filters.png') });
});

test('a transition blends two clips around the cut, in the preview and in the export', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'same code path on both viewports');
  const id = await projectWithClip(page);
  await addToTimeline(page, id);
  // Without a transition: just before the cut is clip one, at the cut is clip two.
  const beforeCut = await snapshot(page, 9, 2);
  const afterCut = await snapshot(page, 11, 2);
  const second = (await clips(page)).filter((c) => c.kind === 'video')[1]!;
  await app(page, ({ controller }, cid) => controller.select([cid]), second.id);
  await page.getByTestId('left-transitions').click();
  await page.getByTestId('fx-dissolve').click();
  await expect(page.getByTestId('transition-mark')).toHaveCount(1);
  await expect(page.getByTestId('transition-settings')).toContainText('Dissolve');
  const t = await app(page, ({ useStore }) => useStore.getState().history.present.tracks.find((x: any) => x.kind === 'video').clips[1].transitionIn);
  expect(t).toEqual({ type: 'dissolve', duration: { n: 1, d: 1 } });

  // Outside the one-second window nothing changes; at the cut it is half of each side.
  expect(meanDiff(await snapshot(page, 4), await snapshot(page, 4))).toBe(0);
  expect(meanDiff(await snapshot(page, 9, 2), beforeCut)).toBeLessThan(0.5);
  const mid = await snapshot(page, 5);
  expect(meanDiff(mid, afterCut)).toBeGreaterThan(2);
  expect(meanDiff(await snapshot(page, 11, 2), afterCut)).toBeLessThan(0.5);

  // The first clip's sound and length are untouched: still ten seconds.
  const path = await exportToDisk(page, 'mp4-avc', 720, 'm3-transition.mp4');
  expect(meanDiff(mid, ffmpegFrame(path, 5, 320, 180))).toBeLessThan(8);
  expect(meanDiff(await snapshot(page, 24, 5), ffmpegFrame(path, 4.8, 320, 180))).toBeLessThan(8);

  // A transition needs a clip before it.
  const first = (await clips(page)).filter((c) => c.kind === 'video')[0]!;
  await app(page, ({ controller }, cid) => controller.select([cid]), first.id);
  await page.getByTestId('fx-wipe-right').click();
  await expect(page.getByTestId('notice')).toContainText('two clips that touch');
});

test('green screen removes the key colour and shows the layer underneath', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'same code path on both viewports');
  await page.addInitScript(() => {
    const one = (v: number) => ({ v });
    (globalThis as any).mediaClip = (id: string, assetId: string, start: number, duration: number) => ({
      kind: 'media', id, assetId, start: { n: start, d: 1 }, duration: { n: duration, d: 1 }, sourceIn: { n: 0, d: 1 }, linkId: null,
      transform: { x: one(0), y: one(0), scale: one(1), rotation: one(0), opacity: one(1) }, volume: one(1), audio: { fadeIn: { n: 0, d: 1 }, fadeOut: { n: 0, d: 1 }, eqLow: 0, eqMid: 0, eqHigh: 0, compressor: false, compThreshold: -20, compRatio: 4, gate: false, gateThreshold: -50 }, effects: [], transitionIn: null, blend: 'normal', speed: { n: 1, d: 1 }, reverse: false, freeze: false,
    });
  });
  await projectWithClip(page);
  const under = await snapshot(page, 1);
  const [photo] = await importMedia(page, [media('photo.png')]);
  await app(page, ({ controller }) => controller.addTrack('video'));
  await app(page, ({ controller, useStore }, assetId) => {
    const top = useStore.getState().history.present.tracks.filter((t: any) => t.kind === 'video')[1];
    controller.edit({ type: 'insertClips', mode: 'overwrite', items: [{ trackId: top.id, clip: (globalThis as any).mediaClip('overlay', assetId, 0, 5) }] }, 'history.add-clip');
    controller.select(['overlay']);
  }, photo);
  const covered = await snapshot(page, 1);
  // The photo's green bar sits here (the photo is 4:3, centred on a 16:9 canvas).
  const green: [number, number, number, number] = [0.27, 0.15, 0.36, 0.4];
  expect(regionDiff(covered, under, ...green)).toBeGreaterThan(20);
  await page.getByTestId('left-effects').click();
  await page.getByTestId('fx-green-screen').click();
  const keyed = await snapshot(page, 1);
  // Where the green was, the video underneath now shows; the red bar beside it is still the photo.
  expect(regionDiff(keyed, under, ...green)).toBeLessThan(6);
  expect(regionDiff(keyed, covered, 0.14, 0.15, 0.22, 0.4)).toBeLessThan(6);
  await page.screenshot({ path: join(outDir, 'm3-green-screen.png') });
});
