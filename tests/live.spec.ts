import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { addToTimeline, app, boot, brightness, clips, exportToDisk, ffprobe, importMedia, media, newProject, outDir, seek, snapshot } from './helpers';

// Checks a deployed copy of Cinevyx. Run with:  CINEVYX_URL=https://your-address pnpm exec playwright test --project=live
test.skip(!process.env.CINEVYX_URL, 'Set CINEVYX_URL to the deployed address');

test('the deployed site is secure, isolated, installable, and edits and exports a video', async ({ page }) => {
  const response = await page.goto('/');
  expect(response!.status()).toBe(200);
  const cert = await response!.securityDetails();
  expect(cert?.issuer).toBeTruthy();
  await boot(page);
  const state = await page.evaluate(() => ({ secure: isSecureContext, isolated: crossOriginIsolated, protocol: location.protocol }));
  console.log('live:', JSON.stringify(state), 'certificate by', cert?.issuer, 'valid to', new Date((cert?.validTo ?? 0) * 1000).toISOString());
  expect(state).toEqual({ secure: true, isolated: true, protocol: 'https:' });
  const caps = await app(page, ({ useStore }) => ({ backend: useStore.getState().backend, db: useStore.getState().dbPersistent, problems: useStore.getState().problems.map((p: any) => p.id) }));
  console.log('device on the live site:', JSON.stringify(caps));
  expect(caps.db).toBe(true);
  expect(caps.problems).toEqual([]);
  // Offline support registers on a real https site.
  await expect.poll(() => page.evaluate(async () => !!(await navigator.serviceWorker.getRegistration())), { timeout: 30_000 }).toBe(true);

  await newProject(page, 'Live check');
  const [id] = await importMedia(page, [media('landscape-720p30.mp4')]);
  await addToTimeline(page, id!);
  await seek(page, 2);
  await page.getByTestId('split').click();
  expect(await clips(page)).toHaveLength(4);
  expect(brightness(await snapshot(page, 1))).toBeGreaterThan(20);
  const path = await exportToDisk(page, 'mp4-avc', 720, 'live-export.mp4');
  const v = ffprobe(path).streams.find((s) => s.codec_type === 'video')!;
  expect([v.codec_name, v.width, v.height, Number(v.nb_read_frames)]).toEqual(['h264', 1280, 720, 150]);
  await page.screenshot({ path: join(outDir, 'live-site.png') });
});
