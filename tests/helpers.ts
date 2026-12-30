import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type Page, expect } from '@playwright/test';
// @ts-expect-error plain JS helper shared with the build scripts
import { FFMPEG, FFPROBE } from '../scripts/tools.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
export const media = (name: string) => join(root, 'test-media', name);
export const outDir = join(root, 'test-results', 'artifacts');
mkdirSync(outDir, { recursive: true });

export interface Shot {
  width: number;
  height: number;
  pixels: Buffer;
}

/** Runs code in the page with the app's controller and store. */
export function app<R, A>(page: Page, fn: (cx: { controller: any; useStore: any }, arg: A) => R | Promise<R>, arg?: A): Promise<R> {
  return page.evaluate(([src, a]) => (0, eval)(`(${src})`)((globalThis as any).__cinevyx, a), [fn.toString(), arg] as const) as Promise<R>;
}

export async function boot(page: Page, query = ''): Promise<void> {
  await page.goto(`/${query}`);
  await expect(page.getByTestId('home')).toBeVisible({ timeout: 30_000 });
  // Encoder support is measured beside start-up; tests wait for the real answer.
  await page.evaluate(() => (window as unknown as { __cinevyx: { controller: { limits: Promise<void> } } }).__cinevyx.controller.limits);
}

export async function newProject(page: Page, name = 'Test project', shape: '16:9' | '9:16' | '1:1' | '4:5' = '16:9'): Promise<void> {
  await page.getByTestId('new-name').fill(name);
  await page.getByTestId(`new-shape-${shape}`).click();
  await page.getByTestId('create-project').click();
  await expect(page.getByTestId('editor')).toBeVisible();
}

/** Imports files by sending their bytes into the page. Works in every app shell. Returns the new asset ids. */
export async function importMedia(page: Page, files: string[]): Promise<string[]> {
  const payload = files.map((f) => ({ name: f.split(/[\\/]/).pop()!, b64: readFileSync(f).toString('base64') }));
  return page.evaluate(async (items) => {
    const types: Record<string, string> = { mp4: 'video/mp4', webm: 'video/webm', wav: 'audio/wav', png: 'image/png', txt: 'text/plain' };
    const list = items.map((i) => new File([Uint8Array.from(atob(i.b64), (c) => c.charCodeAt(0))], i.name, { type: types[i.name.split('.').pop()!] ?? '' }));
    return (globalThis as any).__cinevyx.controller.importFiles(list);
  }, payload);
}

export const addToTimeline = (page: Page, assetId: string) => app(page, ({ controller }, id) => controller.addToTimeline(id), assetId);
export const seek = (page: Page, sec: number) => app(page, ({ controller }, s) => controller.seekSeconds(s), sec);

export interface ClipInfo {
  id: string;
  track: string;
  kind: string;
  start: number;
  duration: number;
  sourceIn: number;
}

/** The committed timeline as plain numbers (seconds). */
export function clips(page: Page): Promise<ClipInfo[]> {
  return app(page, ({ useStore }) =>
    useStore.getState().history.present.tracks.flatMap((t: any) =>
      t.clips.map((c: any) => ({ id: c.id, track: t.name, kind: t.kind, start: c.start.n / c.start.d, duration: c.duration.n / c.duration.d, sourceIn: c.sourceIn ? c.sourceIn.n / c.sourceIn.d : 0 })),
    ),
  );
}

export async function durationSec(page: Page): Promise<number> {
  const list = await clips(page);
  return list.reduce((m, c) => Math.max(m, c.start + c.duration), 0);
}

/** Renders the timeline frame at n/d seconds off-screen and returns its pixels. */
export async function snapshot(page: Page, n: number, d = 1, maxWidth = 320): Promise<Shot> {
  const r = await page.evaluate(
    async ([n, d, maxWidth]) => {
      const { controller } = (globalThis as any).__cinevyx;
      const s = await controller.snapshot({ n, d }, maxWidth);
      const bytes = new Uint8Array(s.pixels);
      let bin = '';
      for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      return { width: s.width, height: s.height, b64: btoa(bin) };
    },
    [n, d, maxWidth] as const,
  );
  return { width: r.width, height: r.height, pixels: Buffer.from(r.b64, 'base64') };
}

/** Mean absolute difference per colour channel (0 to 255). */
export function meanDiff(a: Shot, b: Shot): number {
  expect([a.width, a.height]).toEqual([b.width, b.height]);
  let sum = 0;
  for (let i = 0; i < a.pixels.length; i += 4) sum += Math.abs(a.pixels[i]! - b.pixels[i]!) + Math.abs(a.pixels[i + 1]! - b.pixels[i + 1]!) + Math.abs(a.pixels[i + 2]! - b.pixels[i + 2]!);
  return sum / ((a.pixels.length / 4) * 3);
}

export function brightness(a: Shot): number {
  let sum = 0;
  for (let i = 0; i < a.pixels.length; i += 4) sum += a.pixels[i]! + a.pixels[i + 1]! + a.pixels[i + 2]!;
  return sum / ((a.pixels.length / 4) * 3);
}

/** Exports to app storage (no save dialog), copies the file out of the browser, returns its path. */
export async function exportToDisk(page: Page, format: 'mp4-avc' | 'webm-vp9' | 'mp4-av1' | 'webm-av1' | 'm4a-aac' | 'wav-pcm', shortSide: number | null, saveAs: string): Promise<string> {
  void app(page, ({ controller }, c) => controller.export(c, true), { format, shortSide, quality: 1 });
  const done = async () => (await app(page, ({ useStore }) => useStore.getState().exportState.phase)) === 'done';
  await expect
    .poll(async () => {
      if (await page.getByTestId('error').count()) throw new Error(`Export failed: ${await page.getByTestId('error').textContent()}`);
      return done();
    }, { timeout: 840_000 })
    .toBe(true);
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
  streams: { codec_type: string; codec_name: string; width?: number; height?: number; r_frame_rate?: string; nb_read_frames?: string; sample_rate?: string; channels?: number; duration?: string; start_time?: string }[];
}

export function ffprobe(path: string): Probe {
  const out = execFileSync(FFPROBE, ['-v', 'error', '-count_frames', '-show_format', '-show_streams', '-of', 'json', path], { encoding: 'utf8' });
  return JSON.parse(out) as Probe;
}

/** Mean audio level in dB between two times, measured by FFmpeg. Silence is about -91. */
export function meanVolumeDb(path: string, from: number, to: number): number {
  const r = spawnSync(FFMPEG, ['-hide_banner', '-ss', String(from), '-t', String(to - from), '-i', path, '-vn', '-af', 'volumedetect', '-f', 'null', '-'], { encoding: 'utf8' });
  const m = /mean_volume:\s*(-?[\d.]+) dB/.exec(r.stderr);
  if (!m) throw new Error(`volumedetect gave no result: ${r.stderr.slice(-300)}`);
  return Number(m[1]);
}

/** One frame of a file decoded by FFmpeg (rotation applied), scaled to w x h, as RGBA. */
export function ffmpegFrame(path: string, sec: number, w: number, h: number): Shot {
  const pixels = execFileSync(FFMPEG, ['-v', 'error', '-ss', String(sec), '-i', path, '-frames:v', '1', '-vf', `scale=${w}:${h}`, '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'], { maxBuffer: 64 << 20 });
  return { width: w, height: h, pixels };
}

/** Loudness of a file's sound in LUFS, measured by FFmpeg's own EBU R128 meter (independent of Cinevyx). */
export function loudnessLufs(path: string): number {
  const r = spawnSync(FFMPEG, ['-hide_banner', '-nostats', '-i', path, '-vn', '-af', 'ebur128', '-f', 'null', '-'], { encoding: 'utf8' });
  const all = [...r.stderr.matchAll(/I:\s*(-?[\d.]+) LUFS/g)];
  if (all.length === 0) throw new Error(`ebur128 gave no result: ${r.stderr.slice(-300)}`);
  return Number(all[all.length - 1]![1]);
}

/** Highest sample peak of a file's sound, in dB below full scale. */
export function peakDb(path: string): number {
  const r = spawnSync(FFMPEG, ['-hide_banner', '-i', path, '-vn', '-af', 'volumedetect', '-f', 'null', '-'], { encoding: 'utf8' });
  const m = /max_volume:\s*(-?[\d.]+) dB/.exec(r.stderr);
  if (!m) throw new Error('volumedetect gave no result');
  return Number(m[1]);
}
