/// <reference lib="webworker" />
import { type Id, type Project, type Rational, ZERO, frameAt, frameTime, fromSeconds, projectDuration, toSeconds } from '@cinevyx/core';
import { type ExportJob, runExport } from '../media/export';
import { registerBuiltinFx } from '../fx/builtin';
import { listFx, packParams } from '../fx/registry';
import { MediaReader } from '../media/reader';
import { EngineError, type EngineCall, type EngineReplies, type FromWorker, type FxTestResult, type FxThumbnails, MIX_RATE, type Snapshot, type ToWorker, type Waveform } from '../protocol';
import { type DrawItem, type LayerDraw, type Renderer, type RendererBackend, createRenderer } from '../render/renderer';
import { Compositor } from './composition';
import { Mixer } from './mixer';

const ctx = self as unknown as DedicatedWorkerGlobalScope;
const post = (msg: FromWorker, transfer: Transferable[] = []) => ctx.postMessage(msg, transfer);
const epochNow = () => performance.timeOrigin + performance.now();
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const reportError = (err: unknown) => post({ type: 'error', message: err instanceof Error ? err.message : String(err) });

/** Longest side of the preview canvas backing store. The interface may ask for less on a phone. */
let previewMax = 1280;

registerBuiltinFx();

const assets = new Map<Id, MediaReader>();
const compositor = new Compositor(assets);
const mixer = new Mixer(assets);
let project: Project | null = null;
let preview: Renderer | null = null;
let aux: Renderer | null = null;
let backendPref: RendererBackend | undefined;
let playToken = 0;
let anchorEpochMs = 0;
let playFromSec = 0;
let position: Rational = ZERO;
let pendingSeek: { t: Rational; seq: number | null } | null = null;
let seeking = false;
let exportJob: ExportJob | null = null;

/** Off-screen renderer used for export and snapshots, with the same back end as the preview. */
async function auxRenderer(): Promise<Renderer> {
  aux ??= await createRenderer(new OffscreenCanvas(16, 16), preview?.backend ?? backendPref);
  return aux;
}

function sizePreview(): void {
  if (!preview || !project) return;
  const { width, height } = project.canvas;
  const s = Math.min(1, previewMax / Math.max(width, height));
  preview.resize(Math.max(2, Math.round(width * s)), Math.max(2, Math.round(height * s)));
}

/** `seq` is the client's seek number; null for internal redraws, which report no position. */
function requestSeek(t: Rational, seq: number | null): void {
  pendingSeek = { t, seq };
  void runSeeks();
}

async function runSeeks(): Promise<void> {
  if (seeking) return;
  seeking = true;
  try {
    while (pendingSeek !== null && preview) {
      const { t, seq } = pendingSeek;
      pendingSeek = null;
      const frame = await compositor.frameAt(t, false, preview.canvas.height);
      try {
        // Skip drawing if a newer seek arrived while this one was decoding.
        if (pendingSeek === null && preview) {
          preview.render(frame.items, toSeconds(t));
          position = t;
          if (seq !== null) post({ type: 'time', timeUs: Math.round(toSeconds(t) * 1e6), seq });
        }
      } finally {
        frame.release();
      }
    }
  } catch (err) {
    reportError(err);
  } finally {
    seeking = false;
  }
}

const clockSec = () => playFromSec + (epochNow() - anchorEpochMs) / 1000;

async function videoLoop(token: number): Promise<void> {
  const p = project;
  if (!p || !preview) return;
  const rate = p.frameRate;
  const durationSec = toSeconds(projectDuration(p));
  while (token === playToken) {
    const now = clockSec();
    if (now >= durationSec) break;
    if (now < playFromSec) {
      await sleep(Math.min(20, (playFromSec - now) * 1000 + 1));
      continue;
    }
    const index = frameAt(fromSeconds(now), rate);
    const t = frameTime(index, rate);
    const frame = await compositor.frameAt(t, true, preview.canvas.height);
    try {
      if (token !== playToken || !preview) return;
      preview.render(frame.items, toSeconds(t));
      position = t;
      post({ type: 'time', timeUs: Math.round(toSeconds(t) * 1e6), playId: token });
    } finally {
      frame.release();
    }
    // Sleep until the next frame boundary on the audio clock.
    const nextDue = anchorEpochMs + (toSeconds(frameTime(index + 1, rate)) - playFromSec) * 1000;
    const wait = nextDue - epochNow();
    if (wait > 1) await sleep(wait);
  }
  if (token === playToken) {
    compositor.reset();
    post({ type: 'ended', playId: token });
  }
}

async function audioLoop(token: number): Promise<void> {
  const p = project;
  if (!p) return;
  const total = Math.round(toSeconds(projectDuration(p)) * MIX_RATE);
  const CHUNK = 4800;
  mixer.reset();
  for (let pos = Math.round(playFromSec * MIX_RATE); pos < total && token === playToken; pos += CHUNK) {
    const n = Math.min(CHUNK, total - pos);
    const [l, r] = await mixer.mix(pos, n);
    if (token !== playToken) return;
    post({ type: 'audio', playId: token, timestamp: pos / MIX_RATE, sampleRate: MIX_RATE, channels: [l, r] }, [l.buffer, r.buffer]);
    // Stay about one second ahead of the clock.
    while (token === playToken && pos / MIX_RATE - clockSec() > 1) await sleep(50);
  }
}

async function snapshot(t: Rational, maxWidth: number): Promise<Snapshot> {
  if (!project) throw new EngineError('no-media', 'No project is open');
  const renderer = await auxRenderer();
  const scale = Math.min(1, maxWidth / project.canvas.width);
  const w = Math.max(2, Math.round(project.canvas.width * scale));
  const h = Math.max(2, Math.round(project.canvas.height * scale));
  renderer.resize(w, h);
  const frame = await compositor.frameAt(t, false, h);
  try {
    renderer.render(frame.items, toSeconds(t));
    // Read back in the same task, before the canvas is presented and cleared.
    const c2d = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true })!;
    c2d.drawImage(renderer.canvas, 0, 0);
    return { width: w, height: h, pixels: c2d.getImageData(0, 0, w, h).data.buffer };
  } finally {
    frame.release();
  }
}

async function thumbnails(assetId: Id, times: number[], height: number): Promise<ImageBitmap[]> {
  const reader = assets.get(assetId);
  if (!reader?.info.video) throw new EngineError('no-video', 'No picture in this media');
  const { width: vw, height: vh } = reader.info.video;
  const w = Math.max(2, Math.round((vw / vh) * height));
  const canvas = new OffscreenCanvas(w, height);
  const c2d = canvas.getContext('2d')!;
  const out: ImageBitmap[] = [];
  if (reader.image) {
    c2d.drawImage(reader.image, 0, 0, w, height);
    const bmp = canvas.transferToImageBitmap();
    for (let i = 0; i < times.length; i++) out.push(i === 0 ? bmp : await createImageBitmap(bmp));
    return out;
  }
  for await (const sample of reader.videoSink().samplesAtTimestamps(times)) {
    c2d.clearRect(0, 0, w, height);
    if (sample) {
      sample.draw(c2d, 0, 0, w, height);
      sample.close();
    }
    out.push(canvas.transferToImageBitmap());
  }
  return out;
}

async function waveform(assetId: Id, bucketsPerSecond: number): Promise<Waveform> {
  const reader = assets.get(assetId);
  const sink = reader?.audioSink();
  if (!reader || !sink) return { peaks: new Float32Array(0), bucketsPerSecond };
  const peaks = new Float32Array(Math.max(1, Math.ceil(toSeconds(reader.info.duration) * bucketsPerSecond)));
  let scratch = new Float32Array(0);
  for await (const s of sink.samples()) {
    try {
      const n = s.numberOfFrames;
      if (scratch.length < n) scratch = new Float32Array(n);
      s.copyTo(scratch, { planeIndex: 0, format: 'f32-planar' });
      const perBucket = s.sampleRate / bucketsPerSecond;
      const first = s.timestamp * s.sampleRate;
      for (let i = 0; i < n; i++) {
        const b = Math.floor((first + i) / perBucket);
        if (b < 0 || b >= peaks.length) continue;
        const v = Math.abs(scratch[i]!);
        if (v > peaks[b]!) peaks[b] = v;
      }
    } finally {
      s.close();
    }
  }
  return { peaks, bucketsPerSecond };
}

/** A busy, colourful test picture: gradients, hard edges, saturated and neutral areas, bright spots. */
function testPicture(variant: number): OffscreenCanvas {
  const w = 160;
  const h = 96;
  const canvas = new OffscreenCanvas(w, h);
  const c = canvas.getContext('2d')!;
  const g = c.createLinearGradient(0, 0, w, h);
  const hue = variant * 150;
  g.addColorStop(0, `hsl(${hue + 10}, 80%, 45%)`);
  g.addColorStop(0.5, `hsl(${hue + 130}, 70%, 55%)`);
  g.addColorStop(1, `hsl(${hue + 250}, 75%, 35%)`);
  c.fillStyle = g;
  c.fillRect(0, 0, w, h);
  c.fillStyle = variant ? '#f8f8f0' : '#101014';
  c.fillRect(12, 10, 44, 30);
  c.fillStyle = '#00d000';
  c.fillRect(100, 8, 40, 26);
  c.fillStyle = variant ? '#202028' : '#ffffff';
  c.beginPath();
  c.arc(w * 0.62, h * 0.66, 20, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = '#e02020';
  c.fillRect(20, 60, 50, 22);
  // A patch of fine texture, so smoothing and sharpening have detail to work on.
  let seed = 12345 + variant;
  for (let y = 44; y < 60; y++) {
    for (let x = 84; x < 150; x++) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      const v = 90 + (seed % 120);
      c.fillStyle = `rgb(${v}, ${v - 20}, ${v - 40})`;
      c.fillRect(x, y, 1, 1);
    }
  }
  c.strokeStyle = '#ffe14a';
  c.lineWidth = 4;
  c.beginPath();
  c.moveTo(0, h);
  c.lineTo(w, 0);
  c.stroke();
  return canvas;
}

/** Compiles and renders every registered effect once. Lets tests compare back ends and catch broken shaders. */
async function fxSelfTest(): Promise<FxTestResult[]> {
  const renderer = await auxRenderer();
  const w = 160;
  const h = 96;
  renderer.resize(w, h);
  const pics = [testPicture(0), testPicture(1)];
  // The same picture cut to a circle with transparent surroundings, for effects that act on a shape's edge.
  const shaped = new OffscreenCanvas(w, h);
  const sc = shaped.getContext('2d')!;
  sc.beginPath();
  sc.arc(w / 2, h / 2, h * 0.36, 0, Math.PI * 2);
  sc.clip();
  sc.drawImage(pics[0]!, 0, 0);
  pics.push(shaped);
  const layer = (i: number): LayerDraw => ({ source: pics[i]!, width: w, height: h, rotation: 0, opacity: 1, effects: [], place: { cx: 0.5, cy: 0.5, w: 1, h: 1, rotation: 0 } });
  const c2d = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true })!;
  let px: Uint8ClampedArray = new Uint8ClampedArray(0);
  const meanAbs = (a: Uint8ClampedArray, b: Uint8ClampedArray): number => {
    let sum = 0;
    for (let i = 0; i < a.length; i += 4) sum += Math.abs(a[i]! - b[i]!) + Math.abs(a[i + 1]! - b[i + 1]!) + Math.abs(a[i + 2]! - b[i + 2]!);
    return sum / ((a.length / 4) * 3);
  };
  const peakAbs = (a: Uint8ClampedArray, b: Uint8ClampedArray): number => {
    let peak = 0;
    for (let i = 0; i < a.length; i += 4) peak = Math.max(peak, Math.abs(a[i]! - b[i]!), Math.abs(a[i + 1]! - b[i + 1]!), Math.abs(a[i + 2]! - b[i + 2]!));
    return peak;
  };
  const grid = (items: DrawItem[], time = 1.37): number[] => {
    renderer.render(items, time);
    c2d.drawImage(renderer.canvas, 0, 0);
    px = c2d.getImageData(0, 0, w, h).data;
    const cells: number[] = [];
    for (let gy = 0; gy < 6; gy++) {
      for (let gx = 0; gx < 8; gx++) {
        const sum = [0, 0, 0];
        for (let y = gy * 16; y < gy * 16 + 16; y++) {
          for (let x = gx * 20; x < gx * 20 + 20; x++) {
            const i = (y * w + x) * 4;
            sum[0]! += px[i]!;
            sum[1]! += px[i + 1]!;
            sum[2]! += px[i + 2]!;
          }
        }
        cells.push(sum[0]! / 320, sum[1]! / 320, sum[2]! / 320);
      }
    }
    return cells;
  };
  const cellsA = grid([layer(0)]);
  const pxA = px;
  const cellsB = grid([layer(1)]);
  const pxB = px;
  grid([layer(2)]);
  const pxShaped = px;
  const out: FxTestResult[] = [
    { id: 'plain-a', kind: 'effect', error: null, cells: cellsA, change: 0, peak: 0 },
    { id: 'plain-b', kind: 'effect', error: null, cells: cellsB, change: 0, peak: 0 },
  ];
  for (const def of listFx()) {
    const error = await renderer.check(def);
    if (error) {
      out.push({ id: def.id, kind: def.kind, error, cells: [], change: 0, peak: 0 });
      continue;
    }
    const params = packParams(def);
    if (def.kind === 'transition') {
      const at = (progress: number) => grid([{ transition: { def, params }, progress, a: layer(0), b: layer(1) }]);
      const start = at(0);
      const end = at(1);
      const cells = at(0.4);
      out.push({ id: def.id, kind: def.kind, error: null, cells, change: meanAbs(px, pxA), peak: peakAbs(px, pxA), changeB: meanAbs(px, pxB), start, end });
    } else {
      const item = { ...layer(0), effects: [{ def, params }] };
      // Effects that pulse or flicker may be idle at one instant; take the largest change over a few.
      let change = 0;
      let peak = 0;
      for (const time of [2.6, 3.13, 0.71]) {
        grid([item], time);
        change = Math.max(change, meanAbs(px, pxA));
        peak = Math.max(peak, peakAbs(px, pxA));
      }
      // And once on the cut-out picture, where edge effects have something to do.
      grid([{ ...layer(2), effects: [{ def, params }] }]);
      change = Math.max(change, meanAbs(px, pxShaped));
      peak = Math.max(peak, peakAbs(px, pxShaped));
      const cells = grid([item]);
      out.push({ id: def.id, kind: def.kind, error: null, cells, change: Math.max(change, meanAbs(px, pxA)), peak: Math.max(peak, peakAbs(px, pxA)) });
    }
  }
  return out;
}

/** Renders the frame at `t` through every effect at thumbnail size, for the effects browser. */
async function fxThumbnails(t: Rational): Promise<FxThumbnails> {
  const renderer = await auxRenderer();
  const aspect = project ? project.canvas.width / project.canvas.height : 16 / 9;
  const tileH = 60;
  const tileW = Math.max(34, Math.min(107, Math.round(tileH * aspect)));
  renderer.resize(tileW * 2, tileH * 2);
  // The picture the effects are shown on: the current frame, or a test picture if the timeline is empty there.
  const base = new OffscreenCanvas(tileW * 2, tileH * 2);
  const b2d = base.getContext('2d')!;
  const frame = await compositor.frameAt(t, false, tileH * 2);
  try {
    if (frame.items.length) {
      renderer.render(frame.items, toSeconds(t));
      b2d.drawImage(renderer.canvas, 0, 0);
    } else {
      b2d.drawImage(testPicture(0), 0, 0, base.width, base.height);
    }
  } finally {
    frame.release();
  }
  // Transitions need a second picture; a recoloured copy makes the change easy to see.
  const other = new OffscreenCanvas(base.width, base.height);
  const o2d = other.getContext('2d')!;
  o2d.filter = 'hue-rotate(150deg) brightness(0.75) contrast(1.2)';
  o2d.drawImage(base, 0, 0);
  const defs = listFx();
  const cols = 12;
  const sprite = new OffscreenCanvas(cols * tileW, Math.ceil(defs.length / cols) * tileH);
  const s2d = sprite.getContext('2d')!;
  renderer.resize(tileW, tileH);
  const layer = (source: OffscreenCanvas): LayerDraw => ({ source, width: source.width, height: source.height, rotation: 0, opacity: 1, effects: [], place: { cx: 0.5, cy: 0.5, w: 1, h: 1, rotation: 0 } });
  defs.forEach((def, i) => {
    const params = packParams(def);
    const items: DrawItem[] = def.kind === 'transition' ? [{ transition: { def, params }, progress: 0.5, a: layer(base), b: layer(other) }] : [{ ...layer(base), effects: [{ def, params }] }];
    renderer.render(items, toSeconds(t) + 0.4);
    s2d.drawImage(renderer.canvas, (i % cols) * tileW, Math.floor(i / cols) * tileH);
  });
  return { sprite: await sprite.convertToBlob({ type: 'image/webp', quality: 0.82 }), ids: defs.map((d) => d.id), tileW, tileH, cols };
}

/** Mixes the timeline's sound for a time range and returns it as mono at 16 kHz. */
async function mixAudio(fromSec: number, toSec: number): Promise<Float32Array> {
  if (!project) throw new EngineError('no-media', 'No project is open');
  const m = new Mixer(assets);
  m.setProject(project);
  const start = Math.round(fromSec * MIX_RATE);
  // A whole number of output samples: three mix samples make one.
  const outLen = Math.max(0, Math.floor(((toSec - fromSec) * MIX_RATE) / 3));
  const out = new Float32Array(outLen);
  const CHUNK = 48000;
  try {
    for (let done = 0; done < outLen * 3; done += CHUNK) {
      const n = Math.min(CHUNK, outLen * 3 - done);
      const [l, r] = await m.mix(start + done, n);
      for (let i = 0; i + 2 < n; i += 3) out[(done + i) / 3] = (l[i]! + l[i + 1]! + l[i + 2]! + r[i]! + r[i + 1]! + r[i + 2]!) / 6;
    }
  } finally {
    m.reset();
  }
  return out;
}

async function handleCall(msg: EngineCall): Promise<{ value: EngineReplies[EngineCall['type']]; transfer?: Transferable[] }> {
  switch (msg.type) {
    case 'init': {
      backendPref = msg.prefer;
      if (msg.previewMax) previewMax = Math.max(320, Math.min(1920, msg.previewMax));
      preview = await createRenderer(msg.canvas, msg.prefer);
      sizePreview();
      return { value: { backend: preview.backend } };
    }
    case 'addAsset': {
      const reader = await MediaReader.open(msg.file);
      assets.get(msg.assetId)?.dispose();
      assets.set(msg.assetId, reader);
      return { value: reader.info };
    }
    case 'removeAsset': {
      playToken++;
      compositor.forgetAsset(msg.assetId);
      mixer.reset();
      assets.get(msg.assetId)?.dispose();
      assets.delete(msg.assetId);
      return { value: null };
    }
    case 'snapshot': {
      const snap = await snapshot(msg.t, msg.maxWidth);
      return { value: snap, transfer: [snap.pixels] };
    }
    case 'thumbnails': {
      const list = await thumbnails(msg.assetId, msg.times, msg.height);
      return { value: list, transfer: list };
    }
    case 'waveform': {
      const w = await waveform(msg.assetId, msg.bucketsPerSecond);
      return { value: w, transfer: [w.peaks.buffer] };
    }
    case 'clipLoudness': {
      const m = new Mixer(assets);
      m.setProject(project);
      try {
        return { value: await m.clipLoudness(msg.clipId) };
      } finally {
        m.reset();
      }
    }
    case 'mixAudio': {
      const audio = await mixAudio(msg.fromSec, msg.toSec);
      return { value: audio, transfer: [audio.buffer] };
    }
    case 'fxSelfTest':
      return { value: await fxSelfTest() };
    case 'fxThumbnails':
      return { value: await fxThumbnails(msg.t) };
    case 'export': {
      if (exportJob) throw new EngineError('internal', 'An export is already running');
      if (!project) throw new EngineError('no-media', 'No project is open');
      const job: ExportJob = { cancelled: false };
      exportJob = job;
      try {
        const result = await runExport(project, assets, await auxRenderer(), msg.settings, msg.handle, job, (frame, totalFrames) =>
          post({ type: 'exportProgress', frame, totalFrames }),
        );
        return { value: result };
      } finally {
        exportJob = null;
      }
    }
  }
}

ctx.onmessage = (ev: MessageEvent<ToWorker>) => {
  const msg = ev.data;
  if (msg.id !== undefined) {
    handleCall(msg).then(
      ({ value, transfer }) => post({ type: 'reply', id: msg.id, ok: true, value }, transfer),
      (err: unknown) =>
        post({ type: 'reply', id: msg.id, ok: false, error: err instanceof Error ? err.message : String(err), code: err instanceof EngineError ? err.code : 'internal' }),
    );
    return;
  }
  switch (msg.type) {
    case 'setProject': {
      // An edit stops playback; the frame under the playhead is redrawn from the new project.
      playToken++;
      const sizeChanged = !project || project.canvas.width !== msg.project.canvas.width || project.canvas.height !== msg.project.canvas.height;
      project = msg.project;
      compositor.setProject(project);
      mixer.setProject(project);
      if (sizeChanged) sizePreview();
      requestSeek(pendingSeek?.t ?? position, pendingSeek?.seq ?? null);
      break;
    }
    case 'seek':
      playToken++;
      compositor.reset();
      requestSeek(msg.t, msg.seq);
      break;
    case 'play':
      if (!project) break;
      playToken = msg.playId;
      pendingSeek = null;
      anchorEpochMs = msg.anchorEpochMs;
      playFromSec = toSeconds(msg.from);
      compositor.reset();
      videoLoop(msg.playId).catch(reportError);
      audioLoop(msg.playId).catch(reportError);
      break;
    case 'anchor':
      if (msg.playId === playToken) anchorEpochMs = msg.anchorEpochMs;
      break;
    case 'pause':
      playToken++;
      compositor.reset();
      break;
    case 'cancelExport':
      if (exportJob) exportJob.cancelled = true;
      break;
  }
};
