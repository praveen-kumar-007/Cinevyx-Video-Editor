import type { Anim, Clip, Ease, Keyframe } from './model';
import { type Rational, ZERO, add, cmp, eq, sub, toSeconds } from './time';

// Keys may lie before the clip's start or after its end. That is deliberate: trimming or
// splitting a clip only shifts key times, so the animation over the remaining pictures is
// unchanged (Bezier easing included) and un-trimming brings the rest back.

/** y for a given x on the cubic Bezier easing curve (0,0) (x1,y1) (x2,y2) (1,1). */
export function bezierEase(x: number, x1: number, y1: number, x2: number, y2: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const bx = (t: number) => 3 * (1 - t) * (1 - t) * t * x1 + 3 * (1 - t) * t * t * x2 + t * t * t;
  const by = (t: number) => 3 * (1 - t) * (1 - t) * t * y1 + 3 * (1 - t) * t * t * y2 + t * t * t;
  // Bisection: x(t) is monotonic when x1 and x2 are within 0..1.
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (bx(mid) < x) lo = mid;
    else hi = mid;
  }
  return by((lo + hi) / 2);
}

function easeFraction(ease: Ease, f: number): number {
  if (ease === 'linear') return f;
  if (ease === 'hold') return 0;
  return bezierEase(f, ease[0], ease[1], ease[2], ease[3]);
}

/** Value of an animated number at clip-relative time `t`. */
export function evalAnim(a: Anim, t: Rational): number {
  const keys = a.keys;
  if (!keys || keys.length === 0) return a.v;
  if (cmp(t, keys[0]!.t) <= 0) return keys[0]!.v;
  const last = keys[keys.length - 1]!;
  if (cmp(t, last.t) >= 0) return last.v;
  let lo = 0;
  let hi = keys.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (cmp(keys[mid]!.t, t) <= 0) lo = mid;
    else hi = mid;
  }
  const k0 = keys[lo]!;
  const k1 = keys[hi]!;
  const f = toSeconds(sub(t, k0.t)) / toSeconds(sub(k1.t, k0.t));
  return k0.v + (k1.v - k0.v) * easeFraction(k0.ease, f);
}

export const hasKeys = (a: Anim): boolean => !!a.keys && a.keys.length > 0;
export const keyAt = (a: Anim, t: Rational): Keyframe | undefined => a.keys?.find((k) => eq(k.t, t));

/** Sets the value. With keys present (or `forceKey`), writes a key at `t`; otherwise sets the constant. */
export function setValue(a: Anim, v: number, t: Rational, forceKey = false): Anim {
  if (!hasKeys(a) && !forceKey) return { v };
  const keys = [...(a.keys ?? [])];
  const i = keys.findIndex((k) => eq(k.t, t));
  if (i >= 0) keys[i] = { ...keys[i]!, v };
  else keys.push({ t, v, ease: 'linear' });
  keys.sort((p, q) => cmp(p.t, q.t));
  return { v, keys };
}

/** Removes the key at `t`. Removing the last key leaves a constant with the value it had there. */
export function removeKey(a: Anim, t: Rational): Anim {
  if (!a.keys) return a;
  const keys = a.keys.filter((k) => !eq(k.t, t));
  if (keys.length === a.keys.length) return a;
  return keys.length ? { v: a.v, keys } : { v: evalAnim(a, t) };
}

export function setEase(a: Anim, t: Rational, ease: Ease): Anim {
  if (!a.keys) return a;
  return { v: a.v, keys: a.keys.map((k) => (eq(k.t, t) ? { ...k, ease } : k)) };
}

/** Moves every key by `-delta` (used when a clip's start is trimmed, so animation stays on the same pictures). */
export function shiftKeys(a: Anim, delta: Rational): Anim {
  if (!hasKeys(a) || eq(delta, ZERO)) return a;
  return { v: a.v, keys: a.keys!.map((k) => ({ ...k, t: sub(k.t, delta) })) };
}

/** Moves the key at `from` to `to`, replacing a key already there. */
export function moveKey(a: Anim, from: Rational, to: Rational): Anim {
  const key = keyAt(a, from);
  if (!key || eq(from, to)) return a;
  const keys = a.keys!.filter((k) => !eq(k.t, from) && !eq(k.t, to));
  keys.push({ ...key, t: to });
  keys.sort((p, q) => cmp(p.t, q.t));
  return { v: a.v, keys };
}

/** Named easings. The curves with values beyond 0..1 overshoot or pull back before moving. */
export const EASES: Record<'linear' | 'hold' | 'easeIn' | 'easeOut' | 'easeInOut' | 'overshoot' | 'anticipate', Ease> = {
  linear: 'linear',
  hold: 'hold',
  easeIn: [0.42, 0, 1, 1],
  easeOut: [0, 0, 0.58, 1],
  easeInOut: [0.42, 0, 0.58, 1],
  overshoot: [0.34, 1.56, 0.64, 1],
  anticipate: [0.36, -0.56, 0.66, 1],
};

/** Every animated number of a clip: transform, volume and effect settings. */
export function clipAnims(clip: Clip): Anim[] {
  const tr = clip.transform;
  return [tr.x, tr.y, tr.scale, tr.rotation, tr.opacity, ...(clip.kind === 'media' ? [clip.volume] : []), ...clip.effects.flatMap((e) => Object.values(e.values))];
}

/** Timeline times of all keyframes on a clip, in order, without duplicates. */
export function clipKeyTimes(clip: Clip): Rational[] {
  const out: Rational[] = [];
  for (const an of clipAnims(clip)) for (const k of an.keys ?? []) if (!out.some((t) => eq(t, k.t))) out.push(k.t);
  return out.sort(cmp).map((t) => add(clip.start, t));
}

/** The easing of the keys at clip-relative time `t`, if they agree; null if there is no key or they differ. */
export function easeAt(clip: Clip, t: Rational): Ease | null {
  const eases = clipAnims(clip).map((an) => keyAt(an, t)?.ease).filter((e): e is Ease => e !== undefined);
  if (eases.length === 0) return null;
  const same = eases.every((e) => JSON.stringify(e) === JSON.stringify(eases[0]));
  return same ? eases[0]! : null;
}
