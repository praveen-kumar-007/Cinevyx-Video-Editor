import { type Rational, ZERO, clamp, rat, toSeconds } from '@cinevyx/core';
import { AudioPlayer } from './audio/player';
import { EngineError, type EngineCall, type EngineReplies, type ExportResult, type ExportSettings, type FromWorker, type MediaInfo, type Snapshot, type ToWorker } from './protocol';
import type { RendererBackend } from './render/renderer';

export interface EngineEvents {
  onTime?(t: Rational): void;
  onPlayingChange?(playing: boolean): void;
  onError?(message: string): void;
}

/** Main-thread handle to the engine worker. All decoding, rendering and export happen in the worker. */
export class EngineClient {
  private readonly worker: Worker;
  private readonly audio = new AudioPlayer();
  private readonly pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
  private nextId = 1;
  private playId = 0;
  private anchorTimer: ReturnType<typeof setInterval> | null = null;
  private exportProgress: ((frame: number, total: number) => void) | null = null;
  private info: MediaInfo | null = null;
  private time: Rational = ZERO;
  private isPlaying = false;
  readonly ready: Promise<{ backend: RendererBackend }>;

  constructor(canvas: HTMLCanvasElement, private readonly events: EngineEvents = {}, prefer?: RendererBackend) {
    this.worker = new Worker(new URL('./worker/engine.worker.ts', import.meta.url), { type: 'module', name: 'cinevyx-engine' });
    this.worker.onmessage = (ev: MessageEvent<FromWorker>) => this.onMessage(ev.data);
    this.worker.onerror = (ev) => this.events.onError?.(ev.message || 'Engine worker crashed');
    const offscreen = canvas.transferControlToOffscreen();
    this.ready = this.call({ type: 'init', canvas: offscreen, prefer }, [offscreen]);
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
        this.time = rat(msg.timeUs, 1_000_000);
        this.events.onTime?.(this.time);
        break;
      case 'audio':
        this.audio.push(msg.playId, msg.timestamp, msg.sampleRate, msg.channels);
        break;
      case 'ended':
        if (msg.playId === this.playId) this.setPlaying(false);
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

  async open(file: File): Promise<MediaInfo> {
    this.pause();
    this.info = await this.call({ type: 'open', file });
    this.time = ZERO;
    return this.info;
  }

  async close(): Promise<void> {
    this.pause();
    this.info = null;
    await this.call({ type: 'close' });
  }

  async play(): Promise<void> {
    if (!this.info || this.isPlaying) return;
    // Restart from the beginning when at (or within a frame of) the end.
    const nearEnd = toSeconds(this.info.duration) - toSeconds(this.time) < 0.05;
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
    if (!this.info) return;
    if (this.isPlaying) {
      this.playId++;
      this.setPlaying(false);
    }
    this.time = clamp(t, ZERO, this.info.duration);
    this.send({ type: 'seek', t: this.time });
  }

  snapshot(t: Rational, maxWidth: number): Promise<Snapshot> {
    return this.call({ type: 'snapshot', t, maxWidth });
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
