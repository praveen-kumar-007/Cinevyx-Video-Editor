import { expect, test } from '@playwright/test';
import { app, boot, newProject } from './helpers';

test('Import goes straight to the picker when the device has only files', async ({ page }) => {
  await boot(page);
  await newProject(page);
  if (!(await page.getByTestId('import').isVisible())) await page.getByTestId('tab-media').click();
  await app(page, ({ controller }) => { (window as any).__picked = []; controller.platform.pickMediaFiles = async (s?: string) => { (window as any).__picked.push(s ?? 'default'); return []; }; });
  await page.getByTestId('import').click();
  await expect(page.getByTestId('import-menu')).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).__picked)).toEqual(['default']);
});

test('Import asks gallery or files when the device has a gallery', async ({ page }) => {
  await boot(page);
  await newProject(page);
  if (!(await page.getByTestId('import').isVisible())) await page.getByTestId('tab-media').click();
  await app(page, ({ controller, useStore }) => {
    (window as any).__picked = [];
    controller.platform.pickMediaFiles = async (s?: string) => { (window as any).__picked.push(s ?? 'default'); return []; };
    useStore.setState({ pickSources: ['gallery', 'files'] });
  });
  await page.getByTestId('import').click();
  await expect(page.getByTestId('import-gallery')).toBeVisible();
  await expect(page.getByTestId('import-files')).toBeVisible();
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/import-menu-${test.info().project.name}.png` });
  await page.getByTestId('import-gallery').click();
  await expect(page.getByTestId('import-menu')).toHaveCount(0);
  await page.getByTestId('import').click();
  await page.getByTestId('import-files').click();
  expect(await page.evaluate(() => (window as any).__picked)).toEqual(['gallery', 'files']);
});
