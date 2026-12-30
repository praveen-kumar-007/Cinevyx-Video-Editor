import { type Id, type Project, type Rational, ZERO, clamp, projectDuration, rat, toSeconds } from '@cinevyx/core';
import { AudioPlayer } from './audio/player';
import { EngineError, type EngineCall, type EngineReplies, type ExportResult, type ExportSettings, type FromWorker, type FxTestResult, type FxThumbnails, type MediaInfo, type Snapshot, type ToWorker, type Waveform } from './protocol';
import type { RendererBackend } from './render/renderer';

export interface EngineEvents {
  onTime?(t: Rational): void;
  onPlayingChange?(playing: boolean): void;
  onError?(message: string): void;
}

/** Main-thread handle to the engine worker. All decoding, rendering, mixing and export happen in the worker. */
export class EngineClient {
  private readonly worker: Worker;
  private readonly audio = new AudioPlayer();
  private readonly pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
  private nextId = 1;
  private playId = 0;
  private seekSeq = 0;
  private anchorTimer: ReturnType<typeof setInterval> | null = null;
  private exportProgress: ((frame: number, total: number) => void) | null = null;
  private duration: Rational = ZERO;
  private time: Rational = ZERO;
  private isPlaying = false;
  readonly ready: Promise<{ backend: RendererBackend }>;

  constructor(canvas: HTMLCanvasElement, private readonly events: EngineEvents = {}, prefer?: RendererBackend, previewMax?: number) {
    this.worker = new Worker(new URL('./worker/engine.worker.ts', import.meta.url), { type: 'module', name: 'cinevyx-engine' });
    this.worker.onmessage = (ev: MessageEvent<FromWorker>) => this.onMessage(ev.data);
    this.worker.onerror = (ev) => this.events.onError?.(ev.message || 'Engine worker crashed');
    const offscreen = canvas.transferControlToOffscreen();
    this.ready = this.call({ type: 'init', canvas: offscreen, prefer, previewMax }, [offscreen]);
  }

  get playing(): boolean {
    return this.isPlaying;
  }

  get currentTime(): Rational {
    return this.time;
  }

  private call<C extends EngineCall>(msg: C, transfer: Transferable[] = []): Promise<EngineReplies[C['type']]> {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
      this.worker.postMessage({ id, ...msg } as ToWorker, transfer);
    });
  }

  private send(msg: ToWorker): void {
    this.worker.postMessage(msg);
  }

  private onMessage(msg: FromWorker): void {
    switch (msg.type) {
      case 'reply': {
        const p = this.pending.get(msg.id);
        if (!p) return;
        this.pending.delete(msg.id);
        if (msg.ok) p.resolve(msg.value);
        else p.reject(new EngineError((msg.code as EngineError['code']) ?? 'internal', msg.error));
        break;
      }
      case 'time':
        // Drop reports from an older seek or a playback that has since stopped.
        if (msg.playId !== undefined ? !this.isPlaying || msg.playId !== this.playId : msg.seq !== this.seekSeq) break;
        this.time = rat(msg.timeUs, 1_000_000);
        this.events.onTime?.(this.time);
        break;
      case 'audio':
        this.audio.push(msg.playId, msg.timestamp, msg.sampleRate, msg.channels);
        break;
      case 'ended':
        if (msg.playId === this.playId) {
          this.setPlaying(false);
          this.time = this.duration;
          this.events.onTime?.(this.time);
        }
        break;
      case 'exportProgress':
        this.exportProgress?.(msg.frame, msg.totalFrames);
        break;
      case 'error':
        this.events.onError?.(msg.message);
        break;
    }
  }

  private setPlaying(playing: boolean): void {
    if (this.anchorTimer) clearInterval(this.anchorTimer);
    this.anchorTimer = null;
    if (!playing) this.audio.stop();
    if (this.isPlaying !== playing) {
      this.isPlaying = playing;
      this.events.onPlayingChange?.(playing);
    }
  }

  /** Registers a media file with the engine and returns what it contains. */
  addAsset(assetId: Id, file: File): Promise<MediaInfo> {
    return this.call({ type: 'addAsset', assetId, file });
  }

  removeAsset(assetId: Id): Promise<null> {
    return this.call({ type: 'removeAsset', assetId });
  }

  /** Gives the engine the current project. Stops playback and redraws the frame under the playhead. */
  setProject(project: Project): void {
    if (this.isPlaying) {
      this.playId++;
      this.setPlaying(false);
    }
    this.duration = projectDuration(project);
    this.send({ type: 'setProject', project });
  }

  /** Call from the user's first click or key press: starts the sound output so the first Play is prompt. */
  warmAudio(): void {
    void this.audio.warm();
  }

  async play(): Promise<void> {
    if (this.isPlaying || toSeconds(this.duration) <= 0) return;
    // Restart from the beginning when at (or within a frame of) the end.
    const nearEnd = toSeconds(this.duration) - toSeconds(this.time) < 0.05;
    const from = nearEnd ? ZERO : this.time;
    const playId = ++this.playId;
    this.setPlaying(true);
    const anchorEpochMs = await this.audio.start(playId, toSeconds(from));
    if (playId !== this.playId || !this.isPlaying) return;
    this.send({ type: 'play', playId, from, anchorEpochMs });
    this.anchorTimer = setInterval(() => this.send({ type: 'anchor', playId, anchorEpochMs: this.audio.anchor() }), 1000);
  }

  pause(): void {
    if (!this.isPlaying) return;
    this.playId++;
    this.send({ type: 'pause' });
    this.setPlaying(false);
  }

  seek(t: Rational): void {
    if (this.isPlaying) {
      this.playId++;
      this.setPlaying(false);
    }
    this.time = clamp(t, ZERO, this.duration);
    this.send({ type: 'seek', t: this.time, seq: ++this.seekSeq });
  }

  snapshot(t: Rational, maxWidth: number): Promise<Snapshot> {
    return this.call({ type: 'snapshot', t, maxWidth });
  }

  thumbnails(assetId: Id, times: number[], height: number): Promise<ImageBitmap[]> {
    return this.call({ type: 'thumbnails', assetId, times, height });
  }

  waveform(assetId: Id, bucketsPerSecond = 50): Promise<Waveform> {
    return this.call({ type: 'waveform', assetId, bucketsPerSecond });
  }

  async export(settings: ExportSettings, handle: FileSystemFileHandle, onProgress: (frame: number, total: number) => void): Promise<ExportResult> {
    this.pause();
    this.exportProgress = onProgress;
    try {
      return await this.call({ type: 'export', settings, handle });
    } finally {
      this.exportProgress = null;
    }
  }

  /** Integrated loudness of a clip's sound in LUFS; -Infinity if it is silent. */
  clipLoudness(clipId: Id): Promise<number> {
    return this.call({ type: 'clipLoudness', clipId });
  }

  /** The timeline's sound between two times as mono 16 kHz samples, for speech recognition. */
  mixAudio(fromSec: number, toSec: number): Promise<Float32Array> {
    return this.call({ type: 'mixAudio', fromSec, toSec, rate: 16000 });
  }

  /** Compiles and renders every effect once on the active back end (for automated tests). */
  fxSelfTest(): Promise<FxTestResult[]> {
    return this.call({ type: 'fxSelfTest' });
  }

  /** Previews of every effect on the frame at `t`. */
  fxThumbnails(t: Rational): Promise<FxThumbnails> {
    return this.call({ type: 'fxThumbnails', t });
  }

  cancelExport(): void {
    this.send({ type: 'cancelExport' });
  }

  dispose(): void {
    this.setPlaying(false);
    this.audio.dispose();
    this.worker.terminate();
    for (const p of this.pending.values()) p.reject(new EngineError('internal', 'Engine disposed'));
    this.pending.clear();
  }
}
