import { expect, test } from '@playwright/test';
import { addToTimeline, boot, brightness, importMedia, media, newProject, snapshot } from './helpers';

test('the built site is installable and keeps working with no network', async ({ page, context }) => {
  await boot(page);
  // Install manifest with the icons a browser needs to offer "Install app".
  const manifestUrl = await page.locator('link[rel="manifest"]').getAttribute('href');
  const manifest = await (await page.request.get(new URL(manifestUrl!, page.url()).href)).json();
  expect(manifest.name).toBe('Cinevyx Video Editor');
  expect(manifest.display).toBe('standalone');
  expect(manifest.icons.map((i: { sizes: string }) => i.sizes)).toEqual(expect.arrayContaining(['192x192', '512x512']));

  // Wait until the service worker controls the page, then cut the network.
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller), { timeout: 30_000 }).toBe(true);
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByTestId('home')).toBeVisible({ timeout: 30_000 });
  expect(await page.evaluate(() => crossOriginIsolated)).toBe(true);

  // Full editing still works offline: database, decode, render.
  await newProject(page, 'Offline');
  const [id] = await importMedia(page, [media('landscape-720p30.mp4')]);
  await addToTimeline(page, id!);
  expect(brightness(await snapshot(page, 1))).toBeGreaterThan(20);
  await expect(page.getByTestId('save-state')).toHaveText('Saved', { timeout: 10_000 });
});
