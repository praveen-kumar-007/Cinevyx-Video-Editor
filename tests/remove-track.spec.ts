import { expect, test } from '@playwright/test';
import { addToTimeline, app, boot, clips, importMedia, media, newProject } from './helpers';

const tracks = (page: any) => app(page, ({ controller }) => controller.project.tracks.map((t: any) => `${t.kind}:${t.clips.length}`));

test('a layer can be deleted with its clips, and undo brings it back', async ({ page }) => {
  await boot(page);
  await newProject(page);
  const [id] = await importMedia(page, [media('landscape-720p30.mp4')]);
  await addToTimeline(page, id!);
  const before = await tracks(page);
  // The only video and the only audio layer cannot be deleted.
  for (const b of await page.getByTestId('remove-track').all()) await expect(b).toBeDisabled();

  // An adjustment layer arrives on its own layer; that one can go.
  await page.getByTestId('add-adjust').click();
  expect((await tracks(page)).length).toBe(before.length + 1);
  const enabled = page.locator('[data-testid="remove-track"]:not([disabled])');
  await expect(enabled).toHaveCount(1);
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/remove-track-${test.info().project.name}.png` });
  await enabled.click();
  expect(await tracks(page)).toEqual(before);
  expect(await app(page, ({ useStore }) => useStore.getState().selection.length)).toBe(0);

  // A second video layer with a clip: deleting it removes the clip too, and one undo restores both.
  await app(page, ({ controller }) => controller.addTrack('video'));
  const withExtra = await tracks(page);
  const n = (await clips(page)).length;
  await page.locator('[data-testid="remove-track"]:not([disabled])').first().click();
  expect((await tracks(page)).length).toBe(withExtra.length - 1);
  await app(page, ({ controller }) => controller.undo());
  expect(await tracks(page)).toEqual(withExtra);
  expect((await clips(page)).length).toBe(n);
});
