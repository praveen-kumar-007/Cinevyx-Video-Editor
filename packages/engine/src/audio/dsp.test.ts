import { describe, expect, it } from 'vitest';
import { ClipChain, Limiter, LoudnessMeter, bell, shelf } from './dsp';

const RATE = 48000;
function sine(freq: number, amp: number, seconds: number): Float32Array {
  const out = new Float32Array(Math.round(seconds * RATE));
  for (let i = 0; i < out.length; i++) out[i] = amp * Math.sin((2 * Math.PI * freq * i) / RATE);
  return out;
}
/** Level in dB of the second half of a signal (after filters have settled). */
function db(x: Float32Array): number {
  let e = 0;
  const from = Math.floor(x.length / 2);
  for (let i = from; i < x.length; i++) e += x[i]! * x[i]!;
  return 10 * Math.log10(e / (x.length - from));
}
const base = { eqLow: 0, eqMid: 0, eqHigh: 0, compressor: false, compThreshold: -20, compRatio: 4, gate: false, gateThreshold: -50 };

describe('sound processing', () => {
  it('equaliser bands change their own range and leave the others', () => {
    const through = (make: () => { run(x: Float32Array): void }, freq: number) => {
      const x = sine(freq, 0.25, 1);
      const before = db(x);
      make().run(x);
      return db(x) - before;
    };
    expect(through(() => shelf('low', 200, 9, RATE), 50)).toBeCloseTo(9, 0);
    expect(Math.abs(through(() => shelf('low', 200, 9, RATE), 5000))).toBeLessThan(0.3);
    expect(through(() => bell(1000, -12, 0.9, RATE), 1000)).toBeCloseTo(-12, 0);
    expect(Math.abs(through(() => bell(1000, -12, 0.9, RATE), 80))).toBeLessThan(0.6);
    expect(through(() => shelf('high', 4000, 6, RATE), 12000)).toBeCloseTo(6, 0);
    expect(Math.abs(through(() => shelf('high', 4000, 6, RATE), 100))).toBeLessThan(0.3);
  });

  it('the compressor narrows the gap between loud and quiet', () => {
    const level = (amp: number) => {
      const l = sine(440, amp, 1);
      const r = l.slice();
      new ClipChain({ ...base, compressor: true, compThreshold: -24, compRatio: 4 }, RATE).run(l, r);
      return db(l);
    };
    const quiet = level(0.02); // about -34 dBFS peak: under the threshold
    const loud = level(0.8);
    // 32 dB apart going in; clearly less coming out, and the quiet one is not made quieter.
    expect(loud - quiet).toBeLessThan(20);
    expect(loud - quiet).toBeGreaterThan(8);
    expect(quiet).toBeGreaterThan(db(sine(440, 0.02, 1)));
  });

  it('the gate silences what is under the threshold and passes what is over it', () => {
    const run = (amp: number) => {
      const l = sine(300, amp, 1);
      const r = l.slice();
      new ClipChain({ ...base, gate: true, gateThreshold: -40 }, RATE).run(l, r);
      return db(l);
    };
    expect(run(0.001)).toBeLessThan(-100);
    expect(run(0.2)).toBeCloseTo(db(sine(300, 0.2, 1)), 1);
  });

  it('the limiter never lets a peak past the ceiling', () => {
    const l = sine(200, 1.9, 0.5);
    const r = sine(310, 1.7, 0.5);
    new Limiter(RATE, 0.89).run(l, r);
    let peak = 0;
    for (let i = 0; i < l.length; i++) peak = Math.max(peak, Math.abs(l[i]!), Math.abs(r[i]!));
    expect(peak).toBeLessThanOrEqual(0.8901);
    const quiet = sine(200, 0.3, 0.5);
    const copy = quiet.slice();
    new Limiter(RATE).run(quiet, quiet.slice());
    expect(quiet).toEqual(copy);
  });

  it('measures loudness as the standard defines it', () => {
    // A 997 Hz tone at -23 dBFS in both channels reads -23 LUFS.
    const amp = 10 ** (-23 / 20);
    const m = new LoudnessMeter();
    const tone = sine(997, amp, 3);
    for (let i = 0; i < tone.length; i += 7000) m.push(tone.subarray(i, i + 7000), tone.subarray(i, i + 7000));
    expect(m.result()).toBeCloseTo(-23, 0);
    // Silence added before and after does not drag the reading down (gating).
    const g = new LoudnessMeter();
    const quiet = new Float32Array(RATE * 3);
    g.push(quiet, quiet);
    g.push(tone, tone);
    g.push(quiet, quiet);
    expect(g.result()).toBeCloseTo(-23, 0);
    expect(new LoudnessMeter().result()).toBe(-Infinity);
  });
});
