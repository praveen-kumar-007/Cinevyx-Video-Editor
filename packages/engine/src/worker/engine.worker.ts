/// <reference lib="webworker" />
import { type Id, type Project, type Rational, ZERO, frameAt, frameTime, fromSeconds, projectDuration, toSeconds } from '@cinevyx/core';
import { type ExportJob, runExport } from '../media/export';
import { MediaReader } from '../media/reader';
import { EngineError, type EngineCall, type EngineReplies, type FromWorker, MIX_RATE, type Snapshot, type ToWorker, type Waveform } from '../protocol';
import { type Renderer, type RendererBackend, createRenderer } from '../render/renderer';
import { Compositor } from './composition';
import { Mixer } from './mixer';

const ctx = self as unknown as DedicatedWorkerGlobalScope;
const post = (msg: FromWorker, transfer: Transferable[] = []) => ctx.postMessage(msg, transfer);
const epochNow = () => performance.timeOrigin + performance.now();
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const reportError = (err: unknown) => post({ type: 'error', message: err instanceof Error ? err.message : String(err) });

/** Longest side of the preview canvas backing store. */
const PREVIEW_MAX = 1280;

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
  const s = Math.min(1, PREVIEW_MAX / Math.max(width, height));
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
          preview.render(frame.layers);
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
      preview.render(frame.layers);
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
    renderer.render(frame.layers);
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

async function handleCall(msg: EngineCall): Promise<{ value: EngineReplies[EngineCall['type']]; transfer?: Transferable[] }> {
  switch (msg.type) {
    case 'init': {
      backendPref = msg.prefer;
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
