import { type Id, type Project, type Rational, clipAt, clipEnd, gt, lte, sourceTime, toSeconds } from '@cinevyx/core';
import type { VideoSample, VideoSampleSink } from 'mediabunny';
import type { MediaReader } from '../media/reader';
import type { LayerDraw } from '../render/renderer';

/** Decodes one clip's frames in order, keeping only the current and the next frame. */
class FrameSource {
  private iter: AsyncGenerator<VideoSample, void, unknown>;
  private cur: VideoSample | null = null;
  private next: VideoSample | null = null;
  private done = false;
  private primed = false;
  private busy: Promise<unknown> = Promise.resolve();

  constructor(private readonly sink: VideoSampleSink, startSec: number) {
    this.iter = sink.samples(Math.max(0, startSec));
  }

  private async pull(): Promise<VideoSample | null> {
    if (this.done) return null;
    const r = await this.iter.next();
    if (r.done) {
      this.done = true;
      return null;
    }
    return r.value;
  }

  private async restart(sec: number): Promise<void> {
    await this.iter.return();
    this.cur?.close();
    this.next?.close();
    this.cur = this.next = null;
    this.done = false;
    this.primed = false;
    this.iter = this.sink.samples(Math.max(0, sec));
  }

  /** The frame on screen at source time `sec`. The sample stays owned by this source. */
  frameAt(sec: number): Promise<VideoSample | null> {
    const run = async () => {
      // Going backwards or jumping far ahead is cheaper as a fresh seek than decoding through.
      if (this.primed && this.cur && (sec < this.cur.timestamp - 1e-4 || (this.next && sec > this.next.timestamp + 1.5))) await this.restart(sec);
      if (!this.primed) {
        this.cur = await this.pull();
        this.next = await this.pull();
        this.primed = true;
      }
      while (this.next && this.next.timestamp <= sec + 1e-4) {
        this.cur?.close();
        this.cur = this.next;
        this.next = await this.pull();
      }
      return this.cur;
    };
    // Calls are serialised so two ticks never advance the same decoder at once.
    const p = this.busy.then(run, run);
    this.busy = p.catch(() => undefined);
    return p;
  }

  dispose(): void {
    void this.busy.finally(async () => {
      await this.iter.return().catch(() => undefined);
      this.cur?.close();
      this.next?.close();
      this.cur = this.next = null;
    });
  }
}

export interface Frame {
  layers: LayerDraw[];
  /** Call after rendering to free the video frames. */
  release(): void;
}

/**
 * Turns "the project at time T" into a list of layers to draw. Preview playback, paused
 * seeking and export all go through this, so they always show the same picture.
 */
export class Compositor {
  private project: Project | null = null;
  private readonly sources = new Map<Id, FrameSource>();
  private readonly seekSinks = new Map<Id, VideoSampleSink>();

  constructor(private readonly assets: ReadonlyMap<Id, MediaReader>) {}

  setProject(project: Project | null): void {
    this.project = project;
    this.reset();
  }

  /** Drops all running decoders (after an edit, a seek, or when playback stops). */
  reset(): void {
    for (const s of this.sources.values()) s.dispose();
    this.sources.clear();
  }

  forgetAsset(assetId: Id): void {
    this.seekSinks.delete(assetId);
    this.reset();
  }

  /**
   * `sequential` keeps one running decoder per clip (playback and export). Otherwise each
   * frame is fetched by an independent seek (scrubbing while paused).
   */
  async frameAt(t: Rational, sequential: boolean): Promise<Frame> {
    const p = this.project;
    const layers: LayerDraw[] = [];
    const toClose: VideoFrame[] = [];
    const toCloseSamples: VideoSample[] = [];
    if (p) {
      const live = new Set<Id>();
      const jobs = p.tracks.map(async (track): Promise<LayerDraw | null> => {
        if (track.kind !== 'video' || track.hidden) return null;
        const clip = clipAt(track, t);
        if (sequential) this.preroll(track.clips, t, live);
        if (!clip) return null;
        const reader = this.assets.get(clip.assetId);
        if (!reader) return null;
        if (reader.image) return { source: reader.image, width: reader.image.width, height: reader.image.height, rotation: 0, opacity: clip.level };
        if (!reader.videoTrack) return null;
        const sec = toSeconds(sourceTime(clip, t));
        let sample: VideoSample | null;
        if (sequential) {
          live.add(clip.id);
          let src = this.sources.get(clip.id);
          if (!src) {
            src = new FrameSource(reader.videoSink(), sec);
            this.sources.set(clip.id, src);
          }
          sample = await src.frameAt(sec);
        } else {
          let sink = this.seekSinks.get(clip.assetId);
          if (!sink) {
            sink = reader.videoSink();
            this.seekSinks.set(clip.assetId, sink);
          }
          sample = await sink.getSample(sec);
          if (sample) toCloseSamples.push(sample);
        }
        if (!sample) return null;
        const frame = sample.toVideoFrame();
        toClose.push(frame);
        return { source: frame, width: frame.displayWidth, height: frame.displayHeight, rotation: sample.rotation, opacity: clip.level };
      });
      for (const layer of await Promise.all(jobs)) if (layer) layers.push(layer);
      if (sequential) {
        for (const [id, src] of this.sources) {
          if (!live.has(id)) {
            src.dispose();
            this.sources.delete(id);
          }
        }
      }
    }
    return {
      layers,
      release: () => {
        for (const f of toClose) f.close();
        for (const s of toCloseSamples) s.close();
      },
    };
  }

  /** Starts the decoder of a clip that begins within the next half second, so cuts do not stutter. */
  private preroll(clips: Project['tracks'][number]['clips'], t: Rational, live: Set<Id>): void {
    const now = toSeconds(t);
    for (const c of clips) {
      const start = toSeconds(c.start);
      if (start > now + 0.5) break;
      if (lte(c.start, t) || !gt(clipEnd(c), t)) continue;
      live.add(c.id);
      if (this.sources.has(c.id)) continue;
      const reader = this.assets.get(c.assetId);
      if (!reader?.videoTrack) continue;
      const src = new FrameSource(reader.videoSink(), toSeconds(c.sourceIn));
      this.sources.set(c.id, src);
      void src.frameAt(toSeconds(c.sourceIn)).catch(() => undefined);
    }
  }

  dispose(): void {
    this.reset();
    this.seekSinks.clear();
  }
}
