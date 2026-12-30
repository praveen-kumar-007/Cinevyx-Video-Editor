import { join } from 'node:path';
import { type Page, expect, test } from '@playwright/test';
import { addToTimeline, app, boot, clips, importMedia, media, newProject, outDir, seek, snapshot } from './helpers';

test.beforeEach(({}, info) => test.skip(info.project.name !== 'desktop', 'same code path on both viewports'));

async function projectWithKeys(page: Page): Promise<string> {
  await boot(page);
  await newProject(page, 'Keyframe test');
  const [id] = await importMedia(page, [media('landscape-720p30.mp4')]);
  await addToTimeline(page, id!);
  const v = (await clips(page)).find((c) => c.kind === 'video')!;
  // Size animates from 30% at 1 s to 100% at 3 s.
  await app(page, ({ controller }, cid) => {
    controller.edit({ type: 'batch', commands: [
      { type: 'setProp', clipId: cid, prop: 'scale', value: 0.3, at: { n: 1, d: 1 }, key: true },
      { type: 'setProp', clipId: cid, prop: 'scale', value: 1, at: { n: 3, d: 1 }, key: true },
    ] }, 'history.keyframe');
    controller.select([cid]);
  }, v.id);
  return v.id;
}
const keyTimes = (page: Page, id: string) =>
  app(page, ({ useStore }, cid) => {
    const c = useStore.getState().history.present.tracks.flatMap((t: any) => t.clips).find((x: any) => x.id === cid);
    return (c.transform.scale.keys ?? []).map((k: any) => (c.start.n / c.start.d) + k.t.n / k.t.d);
  }, id);
const scaleAt = (page: Page, id: string, n: number, d = 1) =>
  app(page, ({ useStore }, a) => {
    const { core } = (globalThis as any).__cinevyx;
    const c = useStore.getState().history.present.tracks.flatMap((t: any) => t.clips).find((x: any) => x.id === a.id);
    return core.evalAnim(c.transform.scale, core.sub(core.rat(a.n, a.d), c.start));
  }, { id, n, d });
const now = (page: Page) => app(page, ({ useStore }) => useStore.getState().time.n / useStore.getState().time.d);

test('keyframes: jump between them, drag one to retime it, and remove one', async ({ page }) => {
  const id = await projectWithKeys(page);
  await expect(page.getByTestId('key-dot')).toHaveCount(2);
  await expect(page.getByTestId('key-status')).toHaveText('2 keyframes on this clip');

  // Next and previous, by button and by keyboard.
  await seek(page, 0);
  await page.getByTestId('key-next').click();
  expect(await now(page)).toBe(1);
  await expect(page.getByTestId('key-status')).toHaveText('Keyframe 1 of 2');
  await page.keyboard.press(']');
  expect(await now(page)).toBe(3);
  await page.keyboard.press('[');
  expect(await now(page)).toBe(1);

  // Clicking a diamond jumps to it.
  await page.getByTestId('key-dot').nth(1).click();
  expect(await now(page)).toBe(3);

  // Dragging the second diamond one second to the right retimes it; undo puts it back.
  const zoom = await app(page, ({ useStore }) => useStore.getState().zoom);
  const box = (await page.getByTestId('key-dot').nth(1).boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + zoom, box.y + box.height / 2, { steps: 6 });
  await page.mouse.up();
  expect(await keyTimes(page, id)).toEqual([1, 4]);
  await page.keyboard.press('Control+z');
  expect(await keyTimes(page, id)).toEqual([1, 3]);

  // Double-click removes a keyframe; so does the button.
  await page.getByTestId('key-dot').nth(1).dblclick();
  expect(await keyTimes(page, id)).toEqual([1]);
  await page.keyboard.press('Control+z');
  await seek(page, 1);
  await page.getByTestId('key-delete').click();
  expect(await keyTimes(page, id)).toEqual([3]);
});

test('easing: presets and the curve editor change how the value moves between keyframes', async ({ page }) => {
  const id = await projectWithKeys(page);
  await seek(page, 1);
  // Even movement: half way in time is half way in size.
  expect(await scaleAt(page, id, 2)).toBeCloseTo(0.65, 5);
  const linear = await snapshot(page, 2);

  await page.getByTestId('ease-hold').click();
  expect(await scaleAt(page, id, 2)).toBeCloseTo(0.3, 5);
  await page.getByTestId('ease-easeIn').click();
  const easedIn = await scaleAt(page, id, 2);
  expect(easedIn).toBeLessThan(0.6);
  expect(easedIn).toBeGreaterThan(0.3);
  await page.getByTestId('ease-overshoot').click();
  // Overshoot passes the target size before settling on it.
  expect(Math.max(await scaleAt(page, id, 5, 2), await scaleAt(page, id, 11, 4))).toBeGreaterThan(1);
  expect(await scaleAt(page, id, 3)).toBe(1);
  // The picture itself changes with the easing.
  const over = await snapshot(page, 2);
  let diff = 0;
  for (let i = 0; i < linear.pixels.length; i += 4) diff += Math.abs(linear.pixels[i]! - over.pixels[i]!);
  expect(diff / (linear.pixels.length / 4)).toBeGreaterThan(1);

  // Curve editor: dragging the first handle to the bottom right makes a slow start.
  await page.getByTestId('ease-easeInOut').click();
  await expect(page.getByTestId('bezier')).toBeVisible();
  await page.screenshot({ path: join(outDir, 'm2-keyframe-editor.png') });
  const svg = (await page.getByTestId('bezier').boundingBox())!;
  const h1 = (await page.getByTestId('bezier-h1').boundingBox())!;
  await page.mouse.move(h1.x + h1.width / 2, h1.y + h1.height / 2);
  await page.mouse.down();
  await page.mouse.move(svg.x + svg.width * 0.85, svg.y + svg.height * 0.74, { steps: 8 });
  await page.mouse.up();
  const ease = await app(page, ({ useStore }, cid) => useStore.getState().history.present.tracks.flatMap((t: any) => t.clips).find((x: any) => x.id === cid).transform.scale.keys[0].ease, id);
  expect(ease[0]).toBeGreaterThan(0.7);
  expect(Math.abs(ease[1])).toBeLessThan(0.2);
  expect(await scaleAt(page, id, 2)).toBeLessThan(0.45);
  // One undo step for the whole drag.
  await page.keyboard.press('Control+z');
  expect(await app(page, ({ useStore }, cid) => useStore.getState().history.present.tracks.flatMap((t: any) => t.clips).find((x: any) => x.id === cid).transform.scale.keys[0].ease, id)).toEqual([0.42, 0, 0.58, 1]);
});

test('auto keyframe records a keyframe whenever a setting is changed at the playhead', async ({ page }) => {
  await boot(page);
  await newProject(page, 'Auto key');
  const [asset] = await importMedia(page, [media('landscape-720p30.mp4')]);
  await addToTimeline(page, asset!);
  const v = (await clips(page)).find((c) => c.kind === 'video')!;
  await app(page, ({ controller }, cid) => controller.select([cid]), v.id);
  const opacityKeys = () => app(page, ({ useStore }, cid) => {
    const c = useStore.getState().history.present.tracks.flatMap((t: any) => t.clips).find((x: any) => x.id === cid);
    return (c.transform.opacity.keys ?? []).map((k: any) => [k.t.n / k.t.d, k.v]);
  }, v.id);

  // Off: moving the slider just sets the value.
  await page.getByTestId('prop-opacity').fill('80');
  await page.getByTestId('prop-opacity').blur();
  expect(await opacityKeys()).toEqual([]);

  // On: each change at a new time becomes a keyframe.
  await page.getByTestId('auto-key').check();
  await seek(page, 1);
  await page.getByTestId('prop-opacity').fill('20');
  await page.getByTestId('prop-opacity').blur();
  await seek(page, 3);
  await page.getByTestId('prop-opacity').fill('100');
  await page.getByTestId('prop-opacity').blur();
  expect(await opacityKeys()).toEqual([[1, 0.2], [3, 1]]);
  await expect(page.getByTestId('key-dot')).toHaveCount(2);
});
