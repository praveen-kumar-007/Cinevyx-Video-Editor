import { type Id, type Project, evalAnim, rat, sub, toSeconds } from '@cinevyx/core';
import type { AudioSample, AudioSampleSink } from 'mediabunny';
import type { MediaReader } from '../media/reader';
import { ClipChain, Limiter, LoudnessMeter, chainIsNeutral } from '../audio/dsp';
import { MIX_RATE } from '../protocol';

/** How a stretch of a clip is shaped on its way into the mix. */
export interface Shape {
  /** Volume at the first and last sample (ramped in between). */
  gain0: number;
  gain1: number;
  /** Position of the first sample inside the clip, and the clip's length, in mix frames. */
  posInClip: number;
  clipFrames: number;
  fadeInFrames: number;
  fadeOutFrames: number;
  /** Equaliser and dynamics for this clip, or null when it has none. */
  chain: ClipChain | null;
}

/**
 * Reads one clip's audio in order and resamples it to the mix rate. Output frame k corresponds
 * to source time `startSec + k / MIX_RATE` exactly, so long clips never drift.
 */
class ClipAudio {
  private readonly iter: AsyncGenerator<AudioSample, void, unknown>;
  private readonly srcRate: number;
  private left = new Float32Array(0);
  private right = new Float32Array(0);
  /** Absolute source-sample index of buffer[0]. */
  private bufStart: number;
  private bufLen = 0;
  private ended = false;
  /** Number of output frames produced so far. */
  produced = 0;

  /** `speed` 2 reads the source twice as fast (and, like tape, raises the pitch). */
  constructor(sink: AudioSampleSink, srcRate: number, private readonly startSec: number, private readonly speed = 1) {
    this.srcRate = srcRate;
    this.iter = sink.samples(Math.max(0, startSec));
    this.bufStart = Math.floor(startSec * srcRate);
  }

  private append(l: Float32Array, r: Float32Array, n: number): void {
    if (this.bufLen + n > this.left.length) {
      const cap = Math.max(this.bufLen + n, this.left.length * 2, 16384);
      const nl = new Float32Array(cap);
      const nr = new Float32Array(cap);
      nl.set(this.left.subarray(0, this.bufLen));
      nr.set(this.right.subarray(0, this.bufLen));
      this.left = nl;
      this.right = nr;
    }
    this.left.set(l.subarray(0, n), this.bufLen);
    this.right.set(r.subarray(0, n), this.bufLen);
    this.bufLen += n;
  }

  /** Decodes until the buffer covers source index `needEnd` (exclusive), padding gaps with silence. */
  private async fill(needEnd: number): Promise<void> {
    while (!this.ended && this.bufStart + this.bufLen < needEnd) {
      const r = await this.iter.next();
      if (r.done) {
        this.ended = true;
        break;
      }
      const s = r.value;
      try {
        const n = s.numberOfFrames;
        const first = Math.round(s.timestamp * this.srcRate);
        const l = new Float32Array(n);
        s.copyTo(l, { planeIndex: 0, format: 'f32-planar' });
        let rr = l;
        if (s.numberOfChannels > 1) {
          rr = new Float32Array(n);
          s.copyTo(rr, { planeIndex: 1, format: 'f32-planar' });
        }
        const bufEnd = this.bufStart + this.bufLen;
        if (first > bufEnd) {
          const gap = Math.min(first - bufEnd, this.srcRate * 30);
          this.append(new Float32Array(gap), new Float32Array(gap), gap);
          this.append(l, rr, n);
        } else {
          const skip = bufEnd - first;
          if (skip < n) this.append(l.subarray(skip), rr.subarray(skip), n - skip);
        }
      } finally {
        s.close();
      }
    }
  }

  /** Adds the next `n` output frames into the mix buffers at `offset`, processed and faded as `shape` says. */
  async readInto(outL: Float32Array, outR: Float32Array, offset: number, n: number, shape: Shape): Promise<void> {
    const ratio = (this.srcRate / MIX_RATE) * this.speed;
    const base = this.startSec * this.srcRate;
    const lastPos = base + (this.produced + n - 1) * ratio;
    await this.fill(Math.floor(lastPos) + 2);
    const { left, right, bufStart, bufLen } = this;
    const tl = new Float32Array(n);
    const tr = new Float32Array(n);
    for (let k = 0; k < n; k++) {
      const pos = base + (this.produced + k) * ratio - bufStart;
      const i = Math.floor(pos);
      if (i < 0 || i >= bufLen) continue;
      const f = pos - i;
      const j = i + 1 < bufLen ? i + 1 : i;
      tl[k] = left[i]! * (1 - f) + left[j]! * f;
      tr[k] = right[i]! * (1 - f) + right[j]! * f;
    }
    shape.chain?.run(tl, tr);
    const { gain0, gain1, posInClip, clipFrames, fadeInFrames, fadeOutFrames } = shape;
    for (let k = 0; k < n; k++) {
      let gain = gain0 + ((gain1 - gain0) * k) / n;
      const at = posInClip + k;
      // Fades follow a quarter sine, which sounds even where a straight line would dip.
      if (at < fadeInFrames) gain *= Math.sin((at / fadeInFrames) * (Math.PI / 2));
      if (clipFrames - at < fadeOutFrames) gain *= Math.sin((Math.max(0, clipFrames - at) / fadeOutFrames) * (Math.PI / 2));
      outL[offset + k]! += tl[k]! * gain;
      outR[offset + k]! += tr[k]! * gain;
    }
    this.produced += n;
    // Drop what will never be read again.
    const keepFrom = Math.floor(base + this.produced * ratio) - bufStart - 1;
    if (keepFrom > 8192) {
      this.left.copyWithin(0, keepFrom, bufLen);
      this.right.copyWithin(0, keepFrom, bufLen);
      this.bufStart += keepFrom;
      this.bufLen -= keepFrom;
    }
  }

  dispose(): void {
    void this.iter.return().catch(() => undefined);
  }
}

/** Mixes every audible audio clip into stereo at MIX_RATE. Used by preview and by export. */
export class Mixer {
  private project: Project | null = null;
  private readonly clips = new Map<Id, { reader: ClipAudio; nextFrame: number; chain: ClipChain | null }>();
  /** Keeps the finished mix under full scale, whatever the clips add up to. */
  private readonly limiter = new Limiter(MIX_RATE);

  constructor(private readonly assets: ReadonlyMap<Id, MediaReader>) {}

  setProject(project: Project | null): void {
    this.project = project;
    this.reset();
  }

  reset(): void {
    for (const c of this.clips.values()) c.reader.dispose();
    this.clips.clear();
    this.limiter.reset();
  }

  /** Mixes timeline frames [start, start + n). Call with increasing `start` for gapless output. */
  async mix(start: number, n: number): Promise<[Float32Array, Float32Array]> {
    const outL = new Float32Array(n);
    const outR = new Float32Array(n);
    const p = this.project;
    if (!p) return [outL, outR];
    const end = start + n;
    const live = new Set<Id>();
    const jobs: Promise<void>[] = [];
    for (const track of p.tracks) {
      if (track.kind !== 'audio' || track.muted) continue;
      for (const clip of track.clips) {
        // Reversed and frozen clips are silent for now (reverse audio is not implemented yet).
        if (clip.kind !== 'media' || clip.reverse || clip.freeze) continue;
        const speed = toSeconds(clip.speed);
        const cs = Math.round(toSeconds(clip.start) * MIX_RATE);
        const ce = Math.round(toSeconds(clip.start) * MIX_RATE + toSeconds(clip.duration) * MIX_RATE);
        if (ce <= start) continue;
        if (cs >= end) break;
        const asset = this.assets.get(clip.assetId);
        const info = asset?.info.audio;
        if (!asset || !info) continue;
        const from = Math.max(start, cs);
        const count = Math.min(end, ce) - from;
        if (count <= 0) continue;
        live.add(clip.id);
        let entry = this.clips.get(clip.id);
        if (!entry || entry.nextFrame !== from) {
          entry?.reader.dispose();
          const sink = asset.audioSink();
          if (!sink) continue;
          entry = { reader: new ClipAudio(sink, info.sampleRate, toSeconds(clip.sourceIn) + ((from - cs) / MIX_RATE) * speed, speed), nextFrame: from, chain: chainIsNeutral(clip.audio) ? null : new ClipChain(clip.audio, MIX_RATE) };
          this.clips.set(clip.id, entry);
        }
        entry.nextFrame = from + count;
        // Volume keyframes: evaluated at both ends of the chunk and ramped in between, so fades are smooth.
        const g0 = Math.max(0, evalAnim(clip.volume, sub(rat(from, MIX_RATE), clip.start)));
        const g1 = Math.max(0, evalAnim(clip.volume, sub(rat(from + count, MIX_RATE), clip.start)));
        jobs.push(
          entry.reader.readInto(outL, outR, from - start, count, {
            gain0: g0,
            gain1: g1,
            posInClip: from - cs,
            clipFrames: ce - cs,
            fadeInFrames: Math.round(toSeconds(clip.audio.fadeIn) * MIX_RATE),
            fadeOutFrames: Math.round(toSeconds(clip.audio.fadeOut) * MIX_RATE),
            chain: entry.chain,
          }),
        );
      }
    }
    await Promise.all(jobs);
    for (const [id, c] of this.clips) {
      if (!live.has(id) && c.nextFrame <= start) {
        c.reader.dispose();
        this.clips.delete(id);
      }
    }
    this.limiter.run(outL, outR);
    return [outL, outR];
  }

  /**
   * Integrated loudness (LUFS) of one clip's sound as it enters the mix: its own equaliser and
   * dynamics applied, before its volume and fades. Reads the clip in pieces.
   */
  async clipLoudness(clipId: Id): Promise<number> {
    const p = this.project;
    for (const track of p?.tracks ?? []) {
      const clip = track.clips.find((c) => c.id === clipId);
      if (!clip || clip.kind !== 'media' || clip.reverse || clip.freeze) continue;
      const asset = this.assets.get(clip.assetId);
      const sink = asset?.audioSink();
      if (!asset?.info.audio || !sink) break;
      const speed = toSeconds(clip.speed);
      const reader = new ClipAudio(sink, asset.info.audio.sampleRate, toSeconds(clip.sourceIn), speed);
      const chain = chainIsNeutral(clip.audio) ? null : new ClipChain(clip.audio, MIX_RATE);
      const meter = new LoudnessMeter(MIX_RATE);
      const total = Math.round(toSeconds(clip.duration) * MIX_RATE);
      try {
        for (let done = 0; done < total; done += MIX_RATE) {
          const n = Math.min(MIX_RATE, total - done);
          const l = new Float32Array(n);
          const r = new Float32Array(n);
          await reader.readInto(l, r, 0, n, { gain0: 1, gain1: 1, posInClip: done, clipFrames: total, fadeInFrames: 0, fadeOutFrames: 0, chain });
          meter.push(l, r);
        }
      } finally {
        reader.dispose();
      }
      return meter.result();
    }
    return -Infinity;
  }
}
