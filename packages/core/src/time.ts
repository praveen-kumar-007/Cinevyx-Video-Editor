/**
 * Rational time. Every position and duration in Cinevyx is an exact fraction of a second,
 * stored as two safe integers. Floating-point seconds exist only at the edges (media APIs),
 * via `toSeconds` / `fromSeconds`.
 */
export interface Rational {
  readonly n: number;
  readonly d: number;
}

function gcd(a: number, b: number): number {
  a = Math.abs(a);
  b = Math.abs(b);
  while (b !== 0) {
    const t = a % b;
    a = b;
    b = t;
  }
  return a;
}

function safe(x: number): number {
  if (!Number.isSafeInteger(x)) throw new RangeError(`Rational overflow: ${x}`);
  return x;
}

export function rat(n: number, d = 1): Rational {
  if (!Number.isInteger(n) || !Number.isInteger(d)) throw new TypeError('Rational parts must be integers');
  if (d === 0) throw new RangeError('Rational denominator is zero');
  if (d < 0) {
    n = -n;
    d = -d;
  }
  const g = gcd(n, d) || 1;
  // `+ 0` turns -0 into 0 so equal values are structurally equal.
  return { n: safe(n / g) + 0, d: safe(d / g) };
}

export const ZERO: Rational = rat(0);

export function add(a: Rational, b: Rational): Rational {
  if (a.d === b.d) return rat(safe(a.n + b.n), a.d);
  const g = gcd(a.d, b.d);
  const bd = b.d / g;
  return rat(safe(safe(a.n * bd) + safe(b.n * (a.d / g))), safe(a.d * bd));
}

export function neg(a: Rational): Rational {
  return rat(-a.n, a.d);
}

export function sub(a: Rational, b: Rational): Rational {
  return add(a, neg(b));
}

export function mul(a: Rational, b: Rational): Rational {
  // Cross-reduce first to keep intermediates small.
  const g1 = gcd(a.n, b.d) || 1;
  const g2 = gcd(b.n, a.d) || 1;
  return rat(safe((a.n / g1) * (b.n / g2)), safe((a.d / g2) * (b.d / g1)));
}

export function div(a: Rational, b: Rational): Rational {
  if (b.n === 0) throw new RangeError('Division by zero');
  return mul(a, rat(b.d, b.n));
}

export function cmp(a: Rational, b: Rational): -1 | 0 | 1 {
  const s = sub(a, b).n;
  return s < 0 ? -1 : s > 0 ? 1 : 0;
}

export const eq = (a: Rational, b: Rational): boolean => a.n === b.n && a.d === b.d;
export const lt = (a: Rational, b: Rational): boolean => cmp(a, b) < 0;
export const lte = (a: Rational, b: Rational): boolean => cmp(a, b) <= 0;
export const gt = (a: Rational, b: Rational): boolean => cmp(a, b) > 0;
export const gte = (a: Rational, b: Rational): boolean => cmp(a, b) >= 0;
export const min = (a: Rational, b: Rational): Rational => (lte(a, b) ? a : b);
export const max = (a: Rational, b: Rational): Rational => (gte(a, b) ? a : b);
export const clamp = (x: Rational, lo: Rational, hi: Rational): Rational => max(lo, min(x, hi));

/** Edge conversion only. Do not feed the result back into timeline maths. */
export function toSeconds(a: Rational): number {
  return a.n / a.d;
}

/** Edge conversion from a media API's float seconds, snapped to microseconds. */
export function fromSeconds(seconds: number): Rational {
  if (!Number.isFinite(seconds)) throw new RangeError('Non-finite seconds');
  return rat(Math.round(seconds * 1_000_000), 1_000_000);
}

export function toMicros(a: Rational): number {
  return Math.round((a.n * 1_000_000) / a.d);
}

/** Index of the frame that is on screen at time `t` (floor). `rate` is frames per second. */
export function frameAt(t: Rational, rate: Rational): number {
  const f = mul(t, rate);
  return Math.floor(f.n / f.d);
}

/** Index of the frame nearest to time `t`. */
export function nearestFrame(t: Rational, rate: Rational): number {
  const f = mul(t, rate);
  return Math.floor((2 * f.n + f.d) / (2 * f.d));
}

/** Exact start time of frame `index`. */
export function frameTime(index: number, rate: Rational): Rational {
  return div(rat(index), rate);
}

export function snapToFrame(t: Rational, rate: Rational): Rational {
  return frameTime(nearestFrame(t, rate), rate);
}

/** Common frame rates, exact. */
export const FPS = {
  f24: rat(24),
  f25: rat(25),
  f30: rat(30),
  f50: rat(50),
  f60: rat(60),
  ntsc24: rat(24000, 1001),
  ntsc30: rat(30000, 1001),
  ntsc60: rat(60000, 1001),
} as const;

/** `HH:MM:SS:FF` timecode (non-drop). */
export function toTimecode(t: Rational, rate: Rational): string {
  const fpsInt = Math.round(rate.n / rate.d);
  const total = Math.max(0, frameAt(t, rate));
  const ff = total % fpsInt;
  const s = Math.floor(total / fpsInt);
  const p = (x: number) => String(x).padStart(2, '0');
  return `${p(Math.floor(s / 3600))}:${p(Math.floor(s / 60) % 60)}:${p(s % 60)}:${p(ff)}`;
}
