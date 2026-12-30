import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type Page, expect } from '@playwright/test';
// @ts-expect-error plain JS helper shared with the build scripts
import { FFPROBE } from '../scripts/tools.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
export const media = (name: string) => join(root, 'test-media', name);
export const outDir = join(root, 'test-results', 'artifacts');
mkdirSync(outDir, { recursive: true });

export interface Shot {
  width: number;
  height: number;
  frameTimeUs: number;
  pixels: Buffer;
}

export async function boot(page: Page, query = ''): Promise<void> {
  await page.goto(`/${query}`);
  await expect(page.getByTestId('backend')).not.toHaveText('-', { timeout: 30_000 });
}

export async function openMedia(page: Page, file: string): Promise<void> {
  const again = page.getByRole('button', { name: /Open another|दूसरा खोलें/ });
  const trigger = (await again.count()) ? again : page.getByTestId('open');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), trigger.click()]);
  await chooser.setFiles(file);
  await expect(page.getByTestId('clip-panel')).toContainText(file.split(/[\\/]/).pop()!, { timeout: 30_000 });
}

/** Renders the frame at time n/d seconds off-screen and returns its pixels. */
export async function snapshot(page: Page, n: number, d: number, maxWidth = 320): Promise<Shot> {
  const r = await page.evaluate(
    async ([n, d, maxWidth]) => {
      const { controller } = (globalThis as any).__cinevyx;
      const s = await controller.snapshot({ n, d }, maxWidth);
      const bytes = new Uint8Array(s.pixels);
      let bin = '';
      for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      return { width: s.width, height: s.height, frameTimeUs: s.frameTimeUs, b64: btoa(bin) };
    },
    [n, d, maxWidth] as const,
  );
  return { width: r.width, height: r.height, frameTimeUs: r.frameTimeUs, pixels: Buffer.from(r.b64, 'base64') };
}

/** Mean absolute difference per colour channel (0 to 255). */
export function meanDiff(a: Shot, b: Shot): number {
  expect(a.width).toBe(b.width);
  expect(a.height).toBe(b.height);
  let sum = 0;
  let count = 0;
  for (let i = 0; i < a.pixels.length; i += 4) {
    sum += Math.abs(a.pixels[i]! - b.pixels[i]!) + Math.abs(a.pixels[i + 1]! - b.pixels[i + 1]!) + Math.abs(a.pixels[i + 2]! - b.pixels[i + 2]!);
    count += 3;
  }
  return sum / count;
}

export function brightness(a: Shot): number {
  let sum = 0;
  for (let i = 0; i < a.pixels.length; i += 4) sum += a.pixels[i]! + a.pixels[i + 1]! + a.pixels[i + 2]!;
  return sum / ((a.pixels.length / 4) * 3);
}

/** Exports to app storage (no save dialog), copies the file out of the browser, returns its path. */
export async function exportToDisk(page: Page, format: 'mp4-avc' | 'webm-vp9', shortSide: number | null, saveAs: string): Promise<string> {
  await page.evaluate(([format, shortSide]) => (globalThis as any).__cinevyx.controller.export({ shortSide, format }, true), [format, shortSide] as const);
  // Fail fast with the app's own message if the export reports an error.
  await expect(page.getByTestId('export-done').or(page.getByTestId('error'))).toBeVisible({ timeout: 90_000 });
  if (await page.getByTestId('error').count()) throw new Error(`Export failed: ${await page.getByTestId('error').textContent()}`);
  const b64 = await page.evaluate(async () => {
    const st = (globalThis as any).__cinevyx.useStore.getState().exportState;
    const file: File = await st.target.handle.getFile();
    const bytes = new Uint8Array(await file.arrayBuffer());
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  });
  const path = join(outDir, saveAs);
  writeFileSync(path, Buffer.from(b64, 'base64'));
  return path;
}

export interface Probe {
  format: { duration: string; format_name: string; bit_rate: string };
  streams: { codec_type: string; codec_name: string; width?: number; height?: number; r_frame_rate?: string; nb_read_frames?: string; sample_rate?: string; duration?: string; start_time?: string }[];
}

export function ffprobe(path: string): Probe {
  const out = execFileSync(FFPROBE, ['-v', 'error', '-count_frames', '-show_format', '-show_streams', '-of', 'json', path], { encoding: 'utf8' });
  return JSON.parse(out) as Probe;
}

/** Opens a file by sending its bytes into the page (for app shells where the file dialog is native). */
export async function openBytes(page: Page, file: string): Promise<void> {
  const b64 = readFileSync(file).toString('base64');
  const name = file.split(/[\\/]/).pop()!;
  await page.evaluate(
    async ([b64, name]) => {
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      await (globalThis as any).__cinevyx.controller.openFile(new File([bytes], name, { type: 'video/mp4' }));
    },
    [b64, name] as const,
  );
  await expect(page.getByTestId('clip-panel')).toContainText(name, { timeout: 30_000 });
}
