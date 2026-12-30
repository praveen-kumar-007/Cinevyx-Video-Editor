import { type Clip, type Id, type Project, type Rational, type Track, ZERO, add, clipAt, clipEnd, div, eq, evalAnim, gte, lt, max, min, rat, sourceTime, sub, toSeconds } from '@cinevyx/core';
import type { VideoSample, VideoSampleSink } from 'mediabunny';
import { getFx, packParams } from '../fx/registry';
import type { MediaReader } from '../media/reader';
import { type DrawItem, type FxPass, type LayerDraw, fitPlacement } from '../render/renderer';
import { ensureFont, rasterizeText } from './text';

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
  items: DrawItem[];
  /** Call after rendering to free the video frames. */
  release(): void;
}

interface Collect {
  frames: VideoFrame[];
  samples: VideoSample[];
  live: Set<Id>;
}

/** The transition running on a track at time `t`, if any: both clips, its window and progress. */
function activeTransition(track: Track, t: Rational): { a: Clip; b: Clip; half: Rational; progress: number } | null {
  for (let i = 1; i < track.clips.length; i++) {
    const b = track.clips[i]!;
    const tr = b.transitionIn;
    if (!tr) continue;
    const a = track.clips[i - 1]!;
    if (!eq(clipEnd(a), b.start)) continue;
    // Never longer than the shorter of the two clips.
    const half = min(div(tr.duration, rat(2)), div(min(a.duration, b.duration), rat(2)));
    const from = sub(b.start, half);
    if (gte(t, from) && lt(t, add(b.start, half))) {
      return { a, b, half, progress: toSeconds(sub(t, from)) / (2 * toSeconds(half)) };
    }
  }
  return null;
}

/**
 * Turns "the project at time T" into a list of things to draw. Preview playback, paused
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

  /** Effect passes of a clip with settings evaluated at clip-relative time `rel`. Unknown effects are skipped. */
  private passes(clip: Clip, rel: Rational): FxPass[] {
    const out: FxPass[] = [];
    for (const e of clip.effects) {
      if (!e.enabled) continue;
      const def = getFx(e.type);
      if (def && def.kind !== 'transition') out.push({ def, params: packParams(def, e.values, e.colors, rel) });
    }
    return out;
  }

  /**
   * One clip as a layer at timeline time `t`. `t` may lie just outside the clip (during a
   * transition); the picture then holds on the clip's first or last frame if the source has
   * nothing more to give.
   */
  private async layer(p: Project, clip: Clip, t: Rational, sequential: boolean, renderHeight: number, c: Collect): Promise<LayerDraw | null> {
    const { width: cw, height: ch } = p.canvas;
    const rel = sub(t, clip.start);
    const tr = clip.transform;
    const now = { x: evalAnim(tr.x, rel), y: evalAnim(tr.y, rel), scale: evalAnim(tr.scale, rel), rotation: evalAnim(tr.rotation, rel) };
    const opacity = Math.min(1, Math.max(0, evalAnim(tr.opacity, rel)));
    if (opacity <= 0 || now.scale <= 0) return null;
    const effects = this.passes(clip, rel);
    const blend = clip.blend;
    if (clip.kind === 'adjust') return null;
    if (clip.kind === 'text') {
      if (!clip.text.content.trim()) return null;
      await ensureFont(clip.text.font);
      // Rasterise near the size it will be shown at; steps of a quarter avoid redrawing on every frame of a zoom.
      const rasterScale = Math.min(4, Math.max(0.25, Math.ceil(now.scale * 4) / 4));
      // For captions with word timing: the word being spoken right now (the latest one that has started).
      let active = -1;
      if (clip.words && clip.text.highlight && clip.words.length === clip.text.content.split(/\s+/).filter(Boolean).length) {
        for (let i = 0; i < clip.words.length && gte(rel, clip.words[i]!.t0); i++) active = i;
      }
      const bmp = rasterizeText(clip.text, clip.text.size * renderHeight * rasterScale, active);
      const k = now.scale / rasterScale;
      const renderWidth = (renderHeight * cw) / ch;
      return { source: bmp, width: bmp.width, height: bmp.height, rotation: 0, opacity, effects, blend, place: { cx: 0.5 + now.x, cy: 0.5 + now.y, w: (bmp.width * k) / renderWidth, h: (bmp.height * k) / renderHeight, rotation: now.rotation } };
    }
    const reader = this.assets.get(clip.assetId);
    if (!reader) return null;
    if (reader.image) return { source: reader.image, width: reader.image.width, height: reader.image.height, rotation: 0, opacity, effects, blend, place: fitPlacement(reader.image.width, reader.image.height, cw, ch, now) };
    if (!reader.videoTrack) return null;
    // Outside the clip, keep within the source file (one frame short of its end).
    const lastFrame = max(ZERO, sub(reader.info.duration, div(rat(1), p.frameRate)));
    const sec = toSeconds(min(max(ZERO, sourceTime(clip, t)), lastFrame));
    let sample: VideoSample | null;
    if (sequential) {
      c.live.add(clip.id);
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
      if (sample) c.samples.push(sample);
    }
    if (!sample) return null;
    const frame = sample.toVideoFrame();
    c.frames.push(frame);
    const sideways = sample.rotation === 90 || sample.rotation === 270;
    const dw = sideways ? frame.displayHeight : frame.displayWidth;
    const dh = sideways ? frame.displayWidth : frame.displayHeight;
    return { source: frame, width: frame.displayWidth, height: frame.displayHeight, rotation: sample.rotation, opacity, effects, blend, place: fitPlacement(dw, dh, cw, ch, now) };
  }

  /**
   * `sequential` keeps one running decoder per clip (playback and export). Otherwise each
   * frame is fetched by an independent seek (scrubbing while paused).
   * `renderHeight` is the height in pixels of the canvas being drawn to; text is rasterised
   * for that size so it is sharp in the preview and in a 4K export alike.
   */
  async frameAt(t: Rational, sequential: boolean, renderHeight: number): Promise<Frame> {
    const p = this.project;
    const c: Collect = { frames: [], samples: [], live: new Set() };
    const items: DrawItem[] = [];
    if (p) {
      const jobs = p.tracks.map(async (track): Promise<DrawItem | null> => {
        if (track.kind === 'audio' || track.hidden) return null;
        if (track.kind === 'fx') {
          const adj = clipAt(track, t);
          if (!adj) return null;
          const rel = sub(t, adj.start);
          return { adjust: this.passes(adj, rel), strength: Math.min(1, Math.max(0, evalAnim(adj.transform.opacity, rel))) };
        }
        if (sequential && track.kind === 'video') this.preroll(track.clips, t, c.live);
        const tr = activeTransition(track, t);
        if (tr) {
          const def = getFx(tr.b.transitionIn!.type);
          if (def?.kind === 'transition') {
            const [a, b] = await Promise.all([this.layer(p, tr.a, t, sequential, renderHeight, c), this.layer(p, tr.b, t, sequential, renderHeight, c)]);
            return { transition: { def, params: packParams(def) }, progress: tr.progress, a, b };
          }
        }
        const clip = clipAt(track, t);
        return clip ? this.layer(p, clip, t, sequential, renderHeight, c) : null;
      });
      for (const item of await Promise.all(jobs)) if (item) items.push(item);
      if (sequential) {
        for (const [id, src] of this.sources) {
          if (!c.live.has(id)) {
            src.dispose();
            this.sources.delete(id);
          }
        }
      }
    }
    return {
      items,
      release: () => {
        for (const f of c.frames) f.close();
        for (const s of c.samples) s.close();
      },
    };
  }

  /** Starts the decoder of a clip that begins within the next half second, so cuts do not stutter. */
  private preroll(clips: readonly Clip[], t: Rational, live: Set<Id>): void {
    const now = toSeconds(t);
    for (const c of clips) {
      const lead = c.transitionIn ? toSeconds(c.transitionIn.duration) / 2 : 0;
      const start = toSeconds(c.start) - lead;
      if (start > now + 0.5) break;
      if (c.kind !== 'media' || start <= now) continue;
      live.add(c.id);
      if (this.sources.has(c.id)) continue;
      const reader = this.assets.get(c.assetId);
      if (!reader?.videoTrack) continue;
      // Where this clip's first picture is in its source (the far end for a reversed clip).
      const from = Math.max(0, toSeconds(sourceTime(c, c.start)) - (c.reverse ? 0 : lead * toSeconds(c.speed)));
      const src = new FrameSource(reader.videoSink(), from);
      this.sources.set(c.id, src);
      void src.frameAt(from).catch(() => undefined);
    }
  }

  dispose(): void {
    this.reset();
    this.seekSinks.clear();
  }
}
