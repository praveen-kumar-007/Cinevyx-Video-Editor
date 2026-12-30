/**
 * Sound processing used by the mixer, for preview and export alike. Plain arithmetic on sample
 * arrays, no browser APIs, so it is unit-tested in Node.
 */

/** Second-order filter section (transposed direct form II). */
export class Biquad {
  private z1 = 0;
  private z2 = 0;
  constructor(private readonly b0: number, private readonly b1: number, private readonly b2: number, private readonly a1: number, private readonly a2: number) {}

  run(x: Float32Array | Float64Array): void {
    let { z1, z2 } = this;
    const { b0, b1, b2, a1, a2 } = this;
    for (let i = 0; i < x.length; i++) {
      const v = x[i]!;
      const y = b0 * v + z1;
      z1 = b1 * v - a1 * y + z2;
      z2 = b2 * v - a2 * y;
      x[i] = y;
    }
    // Flush tiny values so silence does not slow the CPU down with denormal numbers.
    this.z1 = Math.abs(z1) < 1e-20 ? 0 : z1;
    this.z2 = Math.abs(z2) < 1e-20 ? 0 : z2;
  }
}

/** Shelf and bell filters after the well-known "Audio EQ Cookbook" formulas. */
export function shelf(kind: 'low' | 'high', freq: number, gainDb: number, rate: number): Biquad {
  const A = 10 ** (gainDb / 40);
  const w = (2 * Math.PI * freq) / rate;
  const cos = Math.cos(w);
  const alpha = (Math.sin(w) / 2) * Math.SQRT2;
  const k = 2 * Math.sqrt(A) * alpha;
  const s = kind === 'low' ? 1 : -1;
  const b0 = A * (A + 1 - s * (A - 1) * cos + k);
  const b1 = s * 2 * A * (A - 1 - s * (A + 1) * cos);
  const b2 = A * (A + 1 - s * (A - 1) * cos - k);
  const a0 = A + 1 + s * (A - 1) * cos + k;
  const a1 = -s * 2 * (A - 1 + s * (A + 1) * cos);
  const a2 = A + 1 + s * (A - 1) * cos - k;
  return new Biquad(b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0);
}

export function bell(freq: number, gainDb: number, q: number, rate: number): Biquad {
  const A = 10 ** (gainDb / 40);
  const w = (2 * Math.PI * freq) / rate;
  const alpha = Math.sin(w) / (2 * q);
  const a0 = 1 + alpha / A;
  return new Biquad((1 + alpha * A) / a0, (-2 * Math.cos(w)) / a0, (1 - alpha * A) / a0, (-2 * Math.cos(w)) / a0, (1 - alpha / A) / a0);
}

export interface ChainSettings {
  eqLow: number;
  eqMid: number;
  eqHigh: number;
  compressor: boolean;
  compThreshold: number;
  compRatio: number;
  gate: boolean;
  gateThreshold: number;
}

export const chainIsNeutral = (s: ChainSettings): boolean => s.eqLow === 0 && s.eqMid === 0 && s.eqHigh === 0 && !s.compressor && !s.gate;

/** One clip's processing: gate, then equaliser, then compressor. Keeps its state between calls. */
export class ClipChain {
  private readonly filters: [Biquad, Biquad][] = [];
  private env = 0;
  private gateGain = 1;
  private gateHold = 0;
  private readonly attack: number;
  private readonly release: number;
  private readonly gateOpen: number;
  private readonly gateClose: number;

  constructor(private readonly s: ChainSettings, private readonly rate: number) {
    const pair = (make: () => Biquad): [Biquad, Biquad] => [make(), make()];
    if (s.eqLow !== 0) this.filters.push(pair(() => shelf('low', 200, s.eqLow, rate)));
    if (s.eqMid !== 0) this.filters.push(pair(() => bell(1000, s.eqMid, 0.9, rate)));
    if (s.eqHigh !== 0) this.filters.push(pair(() => shelf('high', 4000, s.eqHigh, rate)));
    this.attack = Math.exp(-1 / (0.005 * rate));
    this.release = Math.exp(-1 / (0.12 * rate));
    this.gateOpen = Math.exp(-1 / (0.002 * rate));
    this.gateClose = Math.exp(-1 / (0.08 * rate));
  }

  run(l: Float32Array, r: Float32Array): void {
    const { s } = this;
    if (s.gate) {
      const limit = 10 ** (s.gateThreshold / 20);
      const hold = Math.round(0.12 * this.rate);
      let { gateGain, gateHold } = this;
      for (let i = 0; i < l.length; i++) {
        const peak = Math.max(Math.abs(l[i]!), Math.abs(r[i]!));
        if (peak >= limit) gateHold = hold;
        else if (gateHold > 0) gateHold--;
        // Opens fast so word starts are kept; closes gently so tails are not chopped.
        const target = gateHold > 0 ? 1 : 0;
        const k = target > gateGain ? this.gateOpen : this.gateClose;
        gateGain = target + (gateGain - target) * k;
        l[i]! *= gateGain;
        r[i]! *= gateGain;
      }
      this.gateGain = gateGain;
      this.gateHold = gateHold;
    }
    for (const [fl, fr] of this.filters) {
      fl.run(l);
      fr.run(r);
    }
    if (s.compressor) {
      const slope = 1 - 1 / Math.max(1, s.compRatio);
      // Make-up gain: gives back about half of what a full-scale signal loses, so the result is louder, not quieter.
      const makeup = 10 ** ((-s.compThreshold * slope * 0.5) / 20);
      let env = this.env;
      for (let i = 0; i < l.length; i++) {
        const peak = Math.max(Math.abs(l[i]!), Math.abs(r[i]!));
        env = peak > env ? peak + (env - peak) * this.attack : peak + (env - peak) * this.release;
        const over = 20 * Math.log10(Math.max(env, 1e-9)) - s.compThreshold;
        const g = (over > 0 ? 10 ** ((-over * slope) / 20) : 1) * makeup;
        l[i]! *= g;
        r[i]! *= g;
      }
      this.env = env;
    }
  }
}

/** Safety limiter on the final mix: nothing leaves louder than the ceiling, so the export never clips. */
export class Limiter {
  private gain = 1;
  private readonly release: number;
  constructor(rate: number, private readonly ceiling = 0.89) {
    this.release = Math.exp(-1 / (0.1 * rate));
  }

  run(l: Float32Array, r: Float32Array): void {
    let g = this.gain;
    const c = this.ceiling;
    for (let i = 0; i < l.length; i++) {
      const peak = Math.max(Math.abs(l[i]!), Math.abs(r[i]!));
      const need = peak > c ? c / peak : 1;
      // Drops at once when a peak arrives, recovers slowly.
      g = need < g ? need : need + (g - need) * this.release;
      l[i]! *= g;
      r[i]! *= g;
    }
    this.gain = g;
  }

  reset(): void {
    this.gain = 1;
  }
}

/**
 * Programme loudness (integrated, in LUFS) after ITU-R BS.1770: K-weighting, 400 ms blocks with
 * 75% overlap, an absolute gate at -70 and a relative gate 10 below the first average.
 * Feed it sound in pieces with `push`; it keeps only one small number per block.
 */
export class LoudnessMeter {
  private readonly pre: [Biquad, Biquad];
  private readonly rlb: [Biquad, Biquad];
  private readonly step: number;
  private acc = 0;
  private count = 0;
  private readonly steps: number[] = [];

  constructor(rate = 48000) {
    if (rate !== 48000) throw new Error('LoudnessMeter is defined for 48 kHz');
    const p = () => new Biquad(1.53512485958697, -2.69169618940638, 1.19839281085285, -1.69065929318241, 0.73248077421585);
    const h = () => new Biquad(1, -2, 1, -1.99004745483398, 0.99007225036621);
    this.pre = [p(), p()];
    this.rlb = [h(), h()];
    this.step = rate / 10;
  }

  push(left: Float32Array, right: Float32Array): void {
    const l = Float64Array.from(left);
    const r = Float64Array.from(right);
    this.pre[0].run(l);
    this.pre[1].run(r);
    this.rlb[0].run(l);
    this.rlb[1].run(r);
    for (let i = 0; i < l.length; i++) {
      this.acc += l[i]! * l[i]! + r[i]! * r[i]!;
      if (++this.count === this.step) {
        this.steps.push(this.acc / this.step);
        this.acc = 0;
        this.count = 0;
      }
    }
  }

  /** Integrated loudness in LUFS, or -Infinity for silence or less than 400 ms of sound. */
  result(): number {
    const blocks: number[] = [];
    for (let i = 0; i + 4 <= this.steps.length; i++) blocks.push((this.steps[i]! + this.steps[i + 1]! + this.steps[i + 2]! + this.steps[i + 3]!) / 4);
    const lufs = (ms: number) => -0.691 + 10 * Math.log10(ms);
    const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
    const loud = blocks.filter((b) => b > 0 && lufs(b) > -70);
    if (loud.length === 0) return -Infinity;
    const gate = lufs(mean(loud)) - 10;
    const kept = loud.filter((b) => lufs(b) > gate);
    return kept.length ? lufs(mean(kept)) : -Infinity;
  }
}
