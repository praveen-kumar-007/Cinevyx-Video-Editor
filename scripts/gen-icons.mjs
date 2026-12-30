// Renders the Cinevyx logo SVG to the PNG sizes the installers and the PWA need.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const svg = readFileSync(join(root, 'apps/web/public/icon.svg'), 'utf8');
const targets = [
  ['apps/desktop/build/icon.png', 512],
  ['apps/web/public/icon-192.png', 192],
  ['apps/web/public/icon-512.png', 512],
];
const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage();
for (const [file, size] of targets) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<style>html,body{margin:0;background:transparent}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`);
  const out = join(root, file);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, await page.screenshot({ omitBackground: true }));
  console.log(file);
}
await browser.close();
