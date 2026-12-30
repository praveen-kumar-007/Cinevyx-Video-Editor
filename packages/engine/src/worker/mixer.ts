import { type Id, type Project, evalAnim, rat, sub, toSeconds } from '@cinevyx/core';
import type { AudioSample, AudioSampleSink } from 'mediabunny';
import type { MediaReader } from '../media/reader';
import { MIX_RATE } from '../protocol';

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

  /** Adds the next `n` output frames into the mix buffers at `offset`, with gain ramping from `gain0` to `gain1`. */
  async readInto(outL: Float32Array, outR: Float32Array, offset: number, n: number, gain0: number, gain1: number): Promise<void> {
    const ratio = (this.srcRate / MIX_RATE) * this.speed;
    const base = this.startSec * this.srcRate;
    const lastPos = base + (this.produced + n - 1) * ratio;
    await this.fill(Math.floor(lastPos) + 2);
    const { left, right, bufStart, bufLen } = this;
    for (let k = 0; k < n; k++) {
      const pos = base + (this.produced + k) * ratio - bufStart;
      const i = Math.floor(pos);
      if (i < 0 || i >= bufLen) continue;
      const f = pos - i;
      const j = i + 1 < bufLen ? i + 1 : i;
      const gain = gain0 + ((gain1 - gain0) * k) / n;
      outL[offset + k]! += (left[i]! * (1 - f) + left[j]! * f) * gain;
      outR[offset + k]! += (right[i]! * (1 - f) + right[j]! * f) * gain;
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
  private readonly clips = new Map<Id, { reader: ClipAudio; nextFrame: number }>();

  constructor(private readonly assets: ReadonlyMap<Id, MediaReader>) {}

  setProject(project: Project | null): void {
    this.project = project;
    this.reset();
  }

  reset(): void {
    for (const c of this.clips.values()) c.reader.dispose();
    this.clips.clear();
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
          entry = { reader: new ClipAudio(sink, info.sampleRate, toSeconds(clip.sourceIn) + ((from - cs) / MIX_RATE) * speed, speed), nextFrame: from };
          this.clips.set(clip.id, entry);
        }
        entry.nextFrame = from + count;
        // Volume keyframes: evaluated at both ends of the chunk and ramped in between, so fades are smooth.
        const g0 = Math.max(0, evalAnim(clip.volume, sub(rat(from, MIX_RATE), clip.start)));
        const g1 = Math.max(0, evalAnim(clip.volume, sub(rat(from + count, MIX_RATE), clip.start)));
        jobs.push(entry.reader.readInto(outL, outR, from - start, count, g0, g1));
      }
    }
    await Promise.all(jobs);
    for (const [id, c] of this.clips) {
      if (!live.has(id) && c.nextFrame <= start) {
        c.reader.dispose();
        this.clips.delete(id);
      }
    }
    return [outL, outR];
  }
}
