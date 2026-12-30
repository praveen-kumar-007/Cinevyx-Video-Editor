/// <reference lib="webworker" />
import { toSeconds } from '@cinevyx/core';
import type { VideoSample, VideoSampleSink } from 'mediabunny';
import { type ExportJob, runExport } from '../media/export';
import { MediaReader } from '../media/reader';
import { EngineError, type EngineCall, type EngineReplies, type FromWorker, type Snapshot, type ToWorker } from '../protocol';
import { type Renderer, type RendererBackend, createRenderer } from '../render/renderer';

const ctx = self as unknown as DedicatedWorkerGlobalScope;
const post = (msg: FromWorker, transfer: Transferable[] = []) => ctx.postMessage(msg, transfer);
const epochNow = () => performance.timeOrigin + performance.now();
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Longest side of the preview canvas backing store. */
const PREVIEW_MAX = 1280;

let preview: Renderer | null = null;
let aux: Renderer | null = null;
let backendPref: RendererBackend | undefined;
let reader: MediaReader | null = null;
let seekSink: VideoSampleSink | null = null;
let playToken = 0;
let anchorEpochMs = 0;
let playFromSec = 0;
let pendingSeek: number | null = null;
let seeking = false;
let exportJob: ExportJob | null = null;

function draw(renderer: Renderer, sample: VideoSample): void {
  const frame = sample.toVideoFrame();
  try {
    renderer.render([{ source: frame, width: frame.displayWidth, height: frame.displayHeight, rotation: sample.rotation, opacity: 1 }]);
  } finally {
    frame.close();
  }
}

/** Off-screen renderer used for export and snapshots, with the same back end as the preview. */
async function auxRenderer(): Promise<Renderer> {
  aux ??= await createRenderer(new OffscreenCanvas(16, 16), preview?.backend ?? backendPref);
  return aux;
}

function requireReader(): MediaReader {
  if (!reader) throw new EngineError('no-media', 'No media is open');
  return reader;
}

async function runSeeks(): Promise<void> {
  if (seeking) return;
  seeking = true;
  try {
    while (pendingSeek !== null && reader?.videoTrack && preview) {
      const t = pendingSeek;
      pendingSeek = null;
      seekSink ??= reader.videoSink();
      const sample = await seekSink.getSample(t);
      if (sample) {
        // Skip drawing if a newer seek arrived or playback started while decoding.
        if (pendingSeek === null && preview) {
          draw(preview, sample);
          post({ type: 'time', timeUs: Math.round(t * 1e6) });
        }
        sample.close();
      }
    }
  } catch (err) {
    post({ type: 'error', message: err instanceof Error ? err.message : String(err) });
  } finally {
    seeking = false;
  }
}

async function videoLoop(token: number, fromSec: number): Promise<void> {
  const r = requireReader();
  const durationSec = toSeconds(r.info.duration);
  if (r.videoTrack && preview) {
    const frameMs = 1000 / (r.info.video!.frameRate.n / r.info.video!.frameRate.d);
    for await (const sample of r.videoSink().samples(fromSec)) {
      try {
        if (token !== playToken) return;
        const due = anchorEpochMs + (sample.timestamp - playFromSec) * 1000;
        const wait = due - epochNow();
        if (wait > 1) await sleep(wait);
        else if (wait < -2 * frameMs) continue; // Late: drop this frame to catch up with the audio clock.
        if (token !== playToken || !preview) return;
        draw(preview, sample);
        post({ type: 'time', timeUs: sample.microsecondTimestamp });
      } finally {
        sample.close();
      }
    }
  }
  // Hold until the clock reaches the end (audio may be longer than video).
  while (token === playToken && epochNow() < anchorEpochMs + (durationSec - playFromSec) * 1000) await sleep(20);
  if (token === playToken) post({ type: 'ended', playId: token });
}

async function audioLoop(token: number, fromSec: number): Promise<void> {
  const sink = requireReader().audioSink();
  if (!sink) return;
  for await (const sample of sink.samples(fromSec)) {
    let ts: number;
    try {
      if (token !== playToken) return;
      ts = sample.timestamp;
      const channels: Float32Array[] = [];
      for (let c = 0; c < sample.numberOfChannels; c++) {
        const data = new Float32Array(sample.numberOfFrames);
        sample.copyTo(data, { planeIndex: c, format: 'f32-planar' });
        channels.push(data);
      }
      post({ type: 'audio', playId: token, timestamp: ts, sampleRate: sample.sampleRate, channels }, channels.map((c) => c.buffer));
    } finally {
      sample.close();
    }
    // Stay about one second ahead of the clock; no need to decode the whole file up front.
    while (token === playToken && ts - (playFromSec + (epochNow() - anchorEpochMs) / 1000) > 1) await sleep(50);
  }
}

async function snapshot(tSec: number, maxWidth: number): Promise<Snapshot> {
  const r = requireReader();
  if (!r.info.video) throw new EngineError('no-video', 'No video track');
  const renderer = await auxRenderer();
  const scale = Math.min(1, maxWidth / r.info.video.width);
  const w = Math.max(2, Math.round(r.info.video.width * scale));
  const h = Math.max(2, Math.round(r.info.video.height * scale));
  renderer.resize(w, h);
  const sample = await r.videoSink().getSample(tSec);
  if (!sample) throw new EngineError('internal', 'No frame at that time');
  try {
    draw(renderer, sample);
    // Read back in the same task, before the canvas is presented and cleared.
    const c2d = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true })!;
    c2d.drawImage(renderer.canvas, 0, 0);
    const pixels = c2d.getImageData(0, 0, w, h).data.buffer;
    return { width: w, height: h, pixels, frameTimeUs: sample.microsecondTimestamp };
  } finally {
    sample.close();
  }
}

async function handleCall(msg: EngineCall): Promise<{ value: EngineReplies[EngineCall['type']]; transfer?: Transferable[] }> {
  switch (msg.type) {
    case 'init': {
      backendPref = msg.prefer;
      preview = await createRenderer(msg.canvas, msg.prefer);
      return { value: { backend: preview.backend } };
    }
    case 'open': {
      playToken++;
      reader?.dispose();
      reader = null;
      seekSink = null;
      reader = await MediaReader.open(msg.file);
      const v = reader.info.video;
      if (v && preview) {
        const s = Math.min(1, PREVIEW_MAX / Math.max(v.width, v.height));
        preview.resize(Math.max(2, Math.round(v.width * s)), Math.max(2, Math.round(v.height * s)));
        pendingSeek = 0;
        void runSeeks();
      }
      return { value: reader.info };
    }
    case 'close': {
      playToken++;
      reader?.dispose();
      reader = null;
      seekSink = null;
      preview?.render([]);
      return { value: null };
    }
    case 'snapshot': {
      const snap = await snapshot(toSeconds(msg.t), msg.maxWidth);
      return { value: snap, transfer: [snap.pixels] };
    }
    case 'export': {
      if (exportJob) throw new EngineError('internal', 'An export is already running');
      const job: ExportJob = { cancelled: false };
      exportJob = job;
      try {
        const result = await runExport(requireReader(), await auxRenderer(), msg.settings, msg.handle, job, (frame, totalFrames) =>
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
        post({
          type: 'reply',
          id: msg.id,
          ok: false,
          error: err instanceof Error ? err.message : String(err),
          code: err instanceof EngineError ? err.code : 'internal',
        }),
    );
    return;
  }
  switch (msg.type) {
    case 'seek':
      playToken++;
      pendingSeek = toSeconds(msg.t);
      void runSeeks();
      break;
    case 'play': {
      if (!reader) break;
      playToken = msg.playId;
      pendingSeek = null;
      anchorEpochMs = msg.anchorEpochMs;
      playFromSec = toSeconds(msg.from);
      const onErr = (err: unknown) => post({ type: 'error', message: err instanceof Error ? err.message : String(err) });
      videoLoop(msg.playId, playFromSec).catch(onErr);
      audioLoop(msg.playId, playFromSec).catch(onErr);
      break;
    }
    case 'anchor':
      if (msg.playId === playToken) anchorEpochMs = msg.anchorEpochMs;
      break;
    case 'pause':
      playToken++;
      break;
    case 'cancelExport':
      if (exportJob) exportJob.cancelled = true;
      break;
  }
};
