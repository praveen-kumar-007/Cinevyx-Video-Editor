import { type Rational, ZERO, add, frameTime, rat, toSeconds } from '@cinevyx/core';
import { EngineClient, EngineError, type ExportSettings, type RendererBackend, type Snapshot } from '@cinevyx/engine';
import { type ExportTarget, findProblems, getPlatform } from '@cinevyx/platform';
import { type Lang, isMessageKey } from './i18n';
import { type AppError, useStore } from './store';

export interface ExportChoice {
  /** Length of the output's short side in pixels ("1080" means 1080p), or null to keep the clip's size. */
  shortSide: number | null;
  format: 'mp4-avc' | 'webm-vp9';
}

const even = (x: number) => Math.max(2, Math.round(x / 2) * 2);

function toAppError(err: unknown): AppError {
  if (err instanceof EngineError) {
    const key = `error.${err.code}`;
    if (isMessageKey(key)) return { key };
  }
  return { key: 'error.generic', vars: { msg: err instanceof Error ? err.message : String(err) } };
}

/**
 * Owns the engine and platform. Components call these methods and read the store;
 * they never talk to the engine or platform directly.
 */
class Controller {
  readonly canvas = document.createElement('canvas');
  private engine: EngineClient | null = null;
  private started = false;
  private readonly platform = getPlatform();
  private readonly set = useStore.setState;

  async start(): Promise<void> {
    if (this.started) return;
    this.started = true;
    this.canvas.className = 'cx-preview-canvas';
    try {
      const caps = await this.platform.detectCapabilities();
      const problems = findProblems(caps);
      this.set({ caps, problems });
      if (!problems.some((p) => p.blocking)) {
        const prefer = new URLSearchParams(location.search).get('gpu') as RendererBackend | null;
        this.engine = new EngineClient(
          this.canvas,
          {
            onTime: (time) => this.set({ time }),
            onPlayingChange: (playing) => this.set({ playing }),
            onError: (message) => this.set({ error: { key: 'error.generic', vars: { msg: message } } }),
          },
          prefer === 'webgl2' || prefer === 'webgpu' ? prefer : undefined,
        );
        const { backend } = await this.engine.ready;
        this.set({ backend });
      }
      void this.refreshDb();
    } catch (err) {
      this.set({ error: toAppError(err) });
    } finally {
      this.set({ booting: false });
    }
  }

  private async refreshDb(): Promise<void> {
    try {
      const db = await this.platform.openDb();
      const rows = await db.exec('SELECT COUNT(*) AS n FROM exports');
      this.set({ db: { persistent: db.persistent, version: db.sqliteVersion, exportCount: Number(rows[0]?.['n'] ?? 0) } });
    } catch (err) {
      console.warn('[db] unavailable:', err);
    }
  }

  setLang(lang: Lang): void {
    try {
      localStorage.setItem('cinevyx.lang', lang);
    } catch {
      /* storage blocked: language just is not remembered */
    }
    document.documentElement.lang = lang;
    this.set({ lang });
  }

  dismissError(): void {
    this.set({ error: null });
  }

  async pickAndOpen(): Promise<void> {
    const files = await this.platform.pickMediaFiles();
    if (files[0]) await this.openFile(files[0]);
  }

  async openFile(file: File): Promise<void> {
    if (!this.engine) return;
    this.set({ loadingMedia: true, error: null, exportState: { phase: 'idle' } });
    try {
      const media = await this.engine.open(file);
      this.set({ media, time: ZERO, playing: false });
    } catch (err) {
      this.set({ error: toAppError(err) });
    } finally {
      this.set({ loadingMedia: false });
    }
  }

  togglePlay(): void {
    if (!this.engine) return;
    if (this.engine.playing) this.engine.pause();
    else void this.engine.play();
  }

  seek(t: Rational): void {
    this.engine?.seek(t);
    if (this.engine) this.set({ time: this.engine.currentTime });
  }

  stepFrames(delta: number): void {
    const { media, time } = useStore.getState();
    if (!media?.video) return;
    this.seek(add(time, frameTime(delta, media.video.frameRate)));
  }

  snapshot(t: Rational, maxWidth: number): Promise<Snapshot> {
    if (!this.engine) throw new Error('Engine not ready');
    return this.engine.snapshot(t, maxWidth);
  }

  buildSettings(choice: ExportChoice): ExportSettings | null {
    const { media } = useStore.getState();
    if (!media?.video) return null;
    const v = media.video;
    const srcShort = Math.min(v.width, v.height);
    const scale = choice.shortSide ? Math.min(1, choice.shortSide / srcShort) : 1;
    const width = even(v.width * scale);
    const height = even(v.height * scale);
    const fps = v.frameRate.n / v.frameRate.d;
    // About 0.13 bits per pixel per frame: 8 Mbit/s at 1080p30.
    const videoBitrate = Math.round(Math.min(60_000_000, Math.max(800_000, width * height * fps * 0.13)));
    return {
      container: choice.format === 'mp4-avc' ? 'mp4' : 'webm',
      videoCodec: choice.format === 'mp4-avc' ? 'avc' : 'vp9',
      width,
      height,
      frameRate: v.frameRate,
      videoBitrate,
      audioBitrate: 160_000,
    };
  }

  async export(choice: ExportChoice, forceAppStorage = false): Promise<void> {
    const { media } = useStore.getState();
    const settings = this.buildSettings(choice);
    if (!this.engine || !media || !settings) return;
    const base = media.name.replace(/\.[^.]+$/, '');
    const name = `${base}-cinevyx.${settings.container}`;
    const mime = settings.container === 'mp4' ? 'video/mp4' : 'video/webm';
    let target: ExportTarget | null;
    try {
      target = forceAppStorage ? await this.appStorageTarget(name) : await this.platform.createExportTarget(name, mime);
    } catch (err) {
      this.set({ error: toAppError(err) });
      return;
    }
    if (!target) return;
    this.set({ exportState: { phase: 'running', frame: 0, total: 0 }, error: null });
    try {
      const result = await this.engine.export(settings, target.handle, (frame, total) =>
        this.set({ exportState: { phase: 'running', frame, total } }),
      );
      const probe = await this.platform.probeExport(target).catch(() => null);
      this.set({ exportState: { phase: 'done', result, target, probe, delivered: target.location === 'user-file' ? 'saved' : null } });
      const db = await this.platform.openDb();
      await db.exec('INSERT INTO exports (project_id, name, settings, frames, bytes, elapsed_ms, created_at) VALUES (NULL, ?, ?, ?, ?, ?, ?)', [
        target.name, JSON.stringify(settings), result.frames, result.bytes, result.elapsedMs, Date.now(),
      ]);
      void this.refreshDb();
    } catch (err) {
      if (err instanceof EngineError && err.code === 'cancelled') {
        await this.removeTarget(target);
        this.set({ exportState: { phase: 'cancelled' } });
      } else {
        await this.removeTarget(target);
        this.set({ exportState: { phase: 'idle' }, error: toAppError(err) });
      }
    }
  }

  private async appStorageTarget(name: string): Promise<ExportTarget> {
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle('exports', { create: true });
    return { handle: await dir.getFileHandle(name, { create: true }), name, location: 'app-storage' };
  }

  private async removeTarget(target: ExportTarget): Promise<void> {
    try {
      await (target.handle as FileSystemFileHandle & { remove?: () => Promise<void> }).remove?.();
    } catch {
      /* best effort */
    }
  }

  cancelExport(): void {
    this.engine?.cancelExport();
  }

  async deliver(): Promise<void> {
    const st = useStore.getState().exportState;
    if (st.phase !== 'done') return;
    try {
      const delivered = await this.platform.deliverExport(st.target);
      this.set({ exportState: { ...st, delivered } });
    } catch (err) {
      this.set({ error: toAppError(err) });
    }
  }

  resetExport(): void {
    this.set({ exportState: { phase: 'idle' } });
  }

  /** Position as a fraction 0..1 of the clip, for the scrub bar. */
  seekFraction(f: number): void {
    const { media } = useStore.getState();
    if (!media) return;
    const us = Math.round(toSeconds(media.duration) * Math.min(1, Math.max(0, f)) * 1e6);
    this.seek(rat(us, 1_000_000));
  }
}

export const controller = new Controller();
