import type { FxDef } from '../lang';
import { c, f, soft, transition } from './helpers';

const lit = (n: number) => (Number.isInteger(n) ? `${n}.0` : String(n));
const DIRS = [
  { id: 'right', en: 'right', hi: 'दाएँ', x: 1, y: 0 },
  { id: 'left', en: 'left', hi: 'बाएँ', x: -1, y: 0 },
  { id: 'down', en: 'down', hi: 'नीचे', x: 0, y: 1 },
  { id: 'up', en: 'up', hi: 'ऊपर', x: 0, y: -1 },
] as const;

/** Soft-edged wipe travelling in direction (x, y). */
const wipe = (d: (typeof DIRS)[number] | { id: string; en: string; hi: string; x: number; y: number }) =>
  transition(`wipe-${d.id}`, 'tr-wipe', `Wipe ${d.en}`, `वाइप ${d.hi}`, [soft(0.08, 0, 0.5)], `
fn effect(uv: vec2f) -> vec4f {
  let dir: vec2f = normalize(vec2f(${lit(d.x)}, ${lit(d.y)}));
  let span: f32 = abs(dir.x) + abs(dir.y);
  let s: f32 = dot(uv - vec2f(0.5), dir) / span + 0.5;
  let e: f32 = $progress * (1.0 + $soft);
  return mix(srcB(uv), srcA(uv), sstep(e - $soft - 0.0001, e, s));
}`);

/** The new clip slides in over the old one. */
const slide = (d: (typeof DIRS)[number]) =>
  transition(`slide-${d.id}`, 'tr-move', `Slide ${d.en}`, `स्लाइड ${d.hi}`, [], `
fn effect(uv: vec2f) -> vec4f {
  let p: f32 = $progress * $progress * (3.0 - 2.0 * $progress);
  let bu: vec2f = uv - vec2f(${lit(d.x)}, ${lit(d.y)}) * (p - 1.0);
  let k: f32 = inside(bu);
  return mix(srcA(uv), srcB(bu), k);
}`);

/** The new clip pushes the old one out of the frame. */
const push = (d: (typeof DIRS)[number]) =>
  transition(`push-${d.id}`, 'tr-move', `Push ${d.en}`, `पुश ${d.hi}`, [], `
fn effect(uv: vec2f) -> vec4f {
  let p: f32 = $progress * $progress * (3.0 - 2.0 * $progress);
  let dir: vec2f = vec2f(${lit(d.x)}, ${lit(d.y)});
  let au: vec2f = uv - dir * p;
  let bu: vec2f = uv - dir * (p - 1.0);
  return srcA(au) * inside(au) + srcB(bu) * inside(bu);
}`);

/** Fast pan with motion blur, as if the camera whipped sideways. */
const whip = (d: (typeof DIRS)[number]) =>
  transition(`whip-${d.id}`, 'tr-move', `Whip ${d.en}`, `तेज़ घुमाव ${d.hi}`, [f('blur', 'Blur', 'धुंधलापन', 0.5, 0, 1)], `
fn effect(uv: vec2f) -> vec4f {
  let p: f32 = $progress * $progress * (3.0 - 2.0 * $progress);
  let dir: vec2f = vec2f(${lit(d.x)}, ${lit(d.y)});
  let len: f32 = sin($progress * 3.14159) * 0.35 * $blur;
  var acc: vec4f = vec4f(0.0);
  for (var i: i32 = 0; i < 16; i++) {
    let o: f32 = (f32(i) / 15.0 - 0.5) * len;
    let au: vec2f = uv - dir * (p + o);
    let bu: vec2f = uv - dir * (p - 1.0 + o);
    acc = acc + srcA(fract(au)) * inside(au) + srcB(fract(bu)) * inside(bu);
  }
  return acc / 16.0;
}`);

/** All transitions are original to Cinevyx. `$progress` runs 0 to 1; srcA is the outgoing clip, srcB the incoming one. */
export const TRANSITIONS: FxDef[] = [
  // ---------------------------------------------------------------- basic
  transition('dissolve', 'tr-basic', 'Dissolve', 'घुलना', [], `
fn effect(uv: vec2f) -> vec4f { return mix(srcA(uv), srcB(uv), $progress); }`),

  transition('dip-colour', 'tr-basic', 'Dip to colour', 'रंग में डूबना', [c('tint', 'Colour', 'रंग', '#000000')], `
fn effect(uv: vec2f) -> vec4f {
  let k: f32 = 1.0 - abs($progress * 2.0 - 1.0);
  var m: vec4f = srcA(uv);
  if ($progress > 0.5) { m = srcB(uv); }
  return mix(m, vec4f($tint, 1.0), k);
}`),

  transition('dip-white', 'tr-basic', 'Dip to white', 'सफ़ेद में डूबना', [], `
fn effect(uv: vec2f) -> vec4f {
  let k: f32 = 1.0 - abs($progress * 2.0 - 1.0);
  var m: vec4f = srcA(uv);
  if ($progress > 0.5) { m = srcB(uv); }
  return mix(m, vec4f(1.0), k * k);
}`),

  transition('add-dissolve', 'tr-basic', 'Bright dissolve', 'उजला घुलना', [], `
fn effect(uv: vec2f) -> vec4f {
  let a: vec4f = srcA(uv) * min(1.0, 2.0 - $progress * 2.0);
  let bq: vec4f = srcB(uv) * min(1.0, $progress * 2.0);
  return min(a + bq, vec4f(1.0));
}`),

  transition('luma-fade', 'tr-basic', 'Bright parts first', 'पहले उजले हिस्से', [soft(0.15, 0.01, 0.5)], `
fn effect(uv: vec2f) -> vec4f {
  let bq: vec4f = srcB(uv);
  let e: f32 = (1.0 - $progress) * (1.0 + $soft) - $soft;
  return mix(srcA(uv), bq, sstep(e, e + $soft, luma(bq.rgb)));
}`),

  transition('blur-through', 'tr-basic', 'Blur through', 'धुंधलेपन से', [f('blur', 'Blur', 'धुंधलापन', 0.5, 0.05, 1)], `
fn effect(uv: vec2f) -> vec4f {
  let r: f32 = (1.0 - abs($progress * 2.0 - 1.0)) * 0.06 * $blur;
  var acc: vec4f = vec4f(0.0);
  for (var i: i32 = 0; i < 32; i++) {
    let q: f32 = f32(i) + 0.5;
    let a: f32 = q * 2.39996323;
    let o: vec2f = vec2f(cos(a) / $aspect, sin(a)) * sqrt(q / 32.0) * r;
    acc = acc + mix(srcA(uv + o), srcB(uv + o), $progress);
  }
  return acc / 32.0;
}`),

  // ---------------------------------------------------------------- wipes
  ...DIRS.map(wipe),
  wipe({ id: 'diagonal-down', en: 'diagonal down', hi: 'तिरछा नीचे', x: 1, y: 1 }),
  wipe({ id: 'diagonal-up', en: 'diagonal up', hi: 'तिरछा ऊपर', x: 1, y: -1 }),

  transition('clock', 'tr-wipe', 'Clock', 'घड़ी', [soft(0.02, 0, 0.3)], `
fn effect(uv: vec2f) -> vec4f {
  let p: vec2f = (uv - vec2f(0.5)) * vec2f($aspect, 1.0);
  let a: f32 = fract(atan2(p.x, -p.y) / 6.28318 + 1.0);
  let e: f32 = $progress * (1.0 + $soft);
  return mix(srcB(uv), srcA(uv), sstep(e - $soft - 0.0001, e, a));
}`),

  transition('fan', 'tr-wipe', 'Fan', 'पंखा', [soft(0.02, 0, 0.3)], `
fn effect(uv: vec2f) -> vec4f {
  let p: vec2f = (uv - vec2f(0.5, 1.0)) * vec2f($aspect, 1.0);
  let a: f32 = abs(atan2(p.x, -p.y)) / 1.5708;
  let e: f32 = $progress * (1.0 + $soft);
  return mix(srcB(uv), srcA(uv), sstep(e - $soft - 0.0001, e, a));
}`),

  transition('doors', 'tr-wipe', 'Doors open', 'दरवाज़े खुलना', [soft(0.03, 0, 0.3)], `
fn effect(uv: vec2f) -> vec4f {
  let s: f32 = abs(uv.x - 0.5) * 2.0;
  let e: f32 = $progress * (1.0 + $soft);
  return mix(srcB(uv), srcA(uv), sstep(e - $soft - 0.0001, e, s));
}`),

  transition('curtain', 'tr-wipe', 'Curtain close', 'पर्दा गिरना', [soft(0.03, 0, 0.3)], `
fn effect(uv: vec2f) -> vec4f {
  let s: f32 = 1.0 - abs(uv.y - 0.5) * 2.0;
  let e: f32 = $progress * (1.0 + $soft);
  return mix(srcB(uv), srcA(uv), sstep(e - $soft - 0.0001, e, s));
}`),

  transition('wind', 'tr-wipe', 'Wind', 'हवा', [f('rough', 'Roughness', 'खुरदरापन', 0.3, 0.02, 0.8)], `
fn effect(uv: vec2f) -> vec4f {
  let r: f32 = hash21(vec2f(floor(uv.y * $res.y / 2.0), 3.0));
  let s: f32 = (uv.x + r * $rough) / (1.0 + $rough);
  let e: f32 = $progress * 1.03;
  return mix(srcB(uv), srcA(uv), sstep(e - 0.03, e, s));
}`),

  // ---------------------------------------------------------------- movement
  ...DIRS.map(slide),
  ...DIRS.map(push),
  whip(DIRS[0]),
  whip(DIRS[1]),

  transition('flip-across', 'tr-move', 'Flip across', 'पलटना', [], `
fn effect(uv: vec2f) -> vec4f {
  let k: f32 = abs(cos($progress * 3.14159));
  let q: vec2f = vec2f((uv.x - 0.5) / max(k, 0.0001) + 0.5, uv.y);
  var m: vec4f = srcA(q);
  if ($progress > 0.5) { m = srcB(q); }
  return m * inside(q) * (0.6 + 0.4 * k);
}`),

  transition('flip-over', 'tr-move', 'Flip over', 'उलटना', [], `
fn effect(uv: vec2f) -> vec4f {
  let k: f32 = abs(cos($progress * 3.14159));
  let q: vec2f = vec2f(uv.x, (uv.y - 0.5) / max(k, 0.0001) + 0.5);
  var m: vec4f = srcA(q);
  if ($progress > 0.5) { m = srcB(q); }
  return m * inside(q) * (0.6 + 0.4 * k);
}`),

  transition('squeeze', 'tr-move', 'Squeeze', 'सिकुड़ना', [], `
fn effect(uv: vec2f) -> vec4f {
  let p: f32 = $progress * $progress * (3.0 - 2.0 * $progress);
  let au: vec2f = vec2f(uv.x / max(1.0 - p, 0.0001), uv.y);
  let bu: vec2f = vec2f((uv.x - (1.0 - p)) / max(p, 0.0001), uv.y);
  return srcA(au) * inside(au) + srcB(bu) * inside(bu);
}`),

  transition('slices', 'tr-move', 'Slices', 'टुकड़े', [f('count', 'Slices', 'टुकड़े', 8, 2, 30, 1)], `
fn effect(uv: vec2f) -> vec4f {
  let n: f32 = max(2.0, floor($count));
  let row: f32 = floor(uv.y * n);
  // Each row starts a little later than the one above, and alternate rows go opposite ways.
  let lp: f32 = sat($progress * 1.6 - row / n * 0.6);
  let e: f32 = lp * lp * (3.0 - 2.0 * lp);
  let dirx: f32 = fmod(row, 2.0) * 2.0 - 1.0;
  let bu: vec2f = vec2f(uv.x + dirx * (1.0 - e), uv.y);
  return mix(srcA(uv), srcB(bu), inside(bu));
}`),

  // ---------------------------------------------------------------- zoom
  transition('zoom-in', 'tr-zoom', 'Zoom in', 'ज़ूम इन', [], `
fn effect(uv: vec2f) -> vec4f {
  let p: f32 = $progress * $progress;
  let a: vec4f = srcA((uv - vec2f(0.5)) / (1.0 + p * 1.5) + vec2f(0.5));
  return mix(a, srcB((uv - vec2f(0.5)) / (0.6 + 0.4 * $progress) + vec2f(0.5)) * inside((uv - vec2f(0.5)) / (0.6 + 0.4 * $progress) + vec2f(0.5)), sstep(0.3, 0.9, $progress));
}`),

  transition('zoom-out', 'tr-zoom', 'Zoom out', 'ज़ूम आउट', [], `
fn effect(uv: vec2f) -> vec4f {
  let q: f32 = 1.0 - $progress;
  let bu: vec2f = (uv - vec2f(0.5)) / (1.0 + q * q * 1.5) + vec2f(0.5);
  let au: vec2f = (uv - vec2f(0.5)) / (1.0 - 0.4 * $progress) + vec2f(0.5);
  return mix(srcA(au) * inside(au), srcB(bu), sstep(0.1, 0.7, $progress));
}`),

  transition('punch-through', 'tr-zoom', 'Punch through', 'तेज़ ज़ूम', [f('blur', 'Blur', 'धुंधलापन', 0.6, 0, 1)], `
fn effect(uv: vec2f) -> vec4f {
  let k: f32 = sin($progress * 3.14159) * $blur * 0.5;
  var acc: vec4f = vec4f(0.0);
  for (var i: i32 = 0; i < 24; i++) {
    let s: f32 = 1.0 - k * f32(i) / 23.0;
    let q: vec2f = vec2f(0.5) + (uv - vec2f(0.5)) * s;
    acc = acc + mix(srcA(q), srcB(q), sstep(0.35, 0.65, $progress));
  }
  return acc / 24.0;
}`),

  transition('cross-zoom', 'tr-zoom', 'Cross zoom', 'क्रॉस ज़ूम', [], `
fn effect(uv: vec2f) -> vec4f {
  let za: f32 = 1.0 + $progress * $progress * 3.0;
  let zb: f32 = 1.0 + (1.0 - $progress) * (1.0 - $progress) * 3.0;
  let a: vec4f = srcA((uv - vec2f(0.5)) / za + vec2f(0.5));
  let bq: vec4f = srcB((uv - vec2f(0.5)) / zb + vec2f(0.5));
  return mix(a, bq, sstep(0.25, 0.75, $progress));
}`),

  transition('spin', 'tr-zoom', 'Spin', 'घुमाव', [f('turns', 'Turns', 'चक्कर', 1, -3, 3, 0.25)], `
fn effect(uv: vec2f) -> vec4f {
  let ang: f32 = $turns * 6.28318;
  let p: vec2f = (uv - vec2f(0.5)) * vec2f($aspect, 1.0);
  var acc: vec4f = vec4f(0.0);
  let spread: f32 = sin($progress * 3.14159) * 0.35 * abs($turns);
  for (var i: i32 = 0; i < 16; i++) {
    let o: f32 = (f32(i) / 15.0 - 0.5) * spread;
    let au: vec2f = rot(p, -$progress * $progress * ang + o) / vec2f($aspect, 1.0) + vec2f(0.5);
    let bu: vec2f = rot(p, (1.0 - $progress) * (1.0 - $progress) * ang + o) / vec2f($aspect, 1.0) + vec2f(0.5);
    acc = acc + mix(srcA(au) * inside(au), srcB(bu) * inside(bu), sstep(0.3, 0.7, $progress));
  }
  return acc / 16.0;
}`),

  // ---------------------------------------------------------------- shapes
  transition('circle-open', 'tr-shape', 'Circle open', 'गोला खुलना', [soft(0.03, 0, 0.3)], `
fn effect(uv: vec2f) -> vec4f {
  let d: f32 = length((uv - vec2f(0.5)) * vec2f($aspect, 1.0)) / (length(vec2f($aspect, 1.0)) * 0.5);
  let e: f32 = $progress * (1.0 + $soft);
  return mix(srcB(uv), srcA(uv), sstep(e - $soft - 0.0001, e, d));
}`),

  transition('circle-close', 'tr-shape', 'Circle close', 'गोला बंद', [soft(0.03, 0, 0.3)], `
fn effect(uv: vec2f) -> vec4f {
  let d: f32 = 1.0 - length((uv - vec2f(0.5)) * vec2f($aspect, 1.0)) / (length(vec2f($aspect, 1.0)) * 0.5);
  let e: f32 = $progress * (1.0 + $soft);
  return mix(srcB(uv), srcA(uv), sstep(e - $soft - 0.0001, e, d));
}`),

  transition('diamond', 'tr-shape', 'Diamond', 'हीरा', [soft(0.03, 0, 0.3)], `
fn effect(uv: vec2f) -> vec4f {
  let p: vec2f = abs(uv - vec2f(0.5)) * 2.0;
  let d: f32 = (p.x + p.y) * 0.5;
  let e: f32 = $progress * (1.0 + $soft);
  return mix(srcB(uv), srcA(uv), sstep(e - $soft - 0.0001, e, d));
}`),

  transition('box-open', 'tr-shape', 'Box open', 'चौकोर खुलना', [soft(0.03, 0, 0.3)], `
fn effect(uv: vec2f) -> vec4f {
  let p: vec2f = abs(uv - vec2f(0.5)) * 2.0;
  let d: f32 = max(p.x, p.y);
  let e: f32 = $progress * (1.0 + $soft);
  return mix(srcB(uv), srcA(uv), sstep(e - $soft - 0.0001, e, d));
}`),

  transition('star-open', 'tr-shape', 'Star open', 'तारा खुलना', [f('points', 'Points', 'नोकें', 5, 3, 12, 1)], `
fn effect(uv: vec2f) -> vec4f {
  let p: vec2f = (uv - vec2f(0.5)) * vec2f($aspect, 1.0);
  let n: f32 = max(3.0, floor($points));
  let seg: f32 = 6.28318 / n;
  let f2: f32 = abs(fmod(atan2(p.x, -p.y), seg) / seg - 0.5) * 2.0;
  let reach: f32 = mix(0.45, 1.0, f2) * $progress * 2.6;
  return mix(srcA(uv), srcB(uv), sstep(reach, reach - 0.02, length(p)));
}`),

  transition('heart-open', 'tr-shape', 'Heart open', 'दिल खुलना', [], `
fn effect(uv: vec2f) -> vec4f {
  let s: f32 = $progress * $progress * 3.2 + 0.0001;
  var p: vec2f = (uv - vec2f(0.5)) * vec2f($aspect, 1.0) / s;
  p = vec2f(abs(p.x), -p.y + 0.5);
  var d: f32 = 0.0;
  if (p.y + p.x > 1.0) {
    d = length(p - vec2f(0.25, 0.75)) - 0.35355;
  } else {
    let a: vec2f = p - vec2f(0.0, 1.0);
    let bq: vec2f = p - vec2f(0.5) * max(p.x + p.y, 0.0);
    d = sqrt(min(dot(a, a), dot(bq, bq))) * sign(p.x - p.y);
  }
  return mix(srcA(uv), srcB(uv), sstep(0.01, -0.01, d));
}`),

  // ---------------------------------------------------------------- patterns
  transition('blinds', 'tr-pattern', 'Blinds', 'झिलमिली', [f('count', 'Slats', 'पट्टियाँ', 10, 2, 40, 1)], `
fn effect(uv: vec2f) -> vec4f {
  return mix(srcA(uv), srcB(uv), step(fract(uv.y * max(2.0, floor($count))), $progress));
}`),

  transition('blinds-across', 'tr-pattern', 'Upright blinds', 'खड़ी झिलमिली', [f('count', 'Slats', 'पट्टियाँ', 12, 2, 40, 1)], `
fn effect(uv: vec2f) -> vec4f {
  return mix(srcA(uv), srcB(uv), step(fract(uv.x * max(2.0, floor($count))), $progress));
}`),

  transition('checker', 'tr-pattern', 'Checkerboard', 'शतरंज', [f('count', 'Squares', 'खाने', 8, 2, 30, 1)], `
fn effect(uv: vec2f) -> vec4f {
  let n: f32 = max(2.0, floor($count));
  let g: vec2f = uv * vec2f(n * $aspect, n);
  let odd: f32 = fmod(floor(g.x) + floor(g.y), 2.0);
  // One colour of squares wipes during the first half, the other during the second.
  let lp: f32 = sat($progress * 2.0 - odd);
  return mix(srcA(uv), srcB(uv), step(fract(g.x), lp));
}`),

  transition('random-blocks', 'tr-pattern', 'Random blocks', 'बिखरे ब्लॉक', [f('count', 'Blocks', 'ब्लॉक', 14, 2, 60, 1)], `
fn effect(uv: vec2f) -> vec4f {
  let n: f32 = max(2.0, floor($count));
  let r: f32 = hash21(floor(uv * vec2f(n * $aspect, n)));
  return mix(srcA(uv), srcB(uv), step(r, $progress * 1.02 - 0.01));
}`),

  transition('pixel-melt', 'tr-pattern', 'Pixelate', 'पिक्सेल', [], `
fn effect(uv: vec2f) -> vec4f {
  let k: f32 = 1.0 - abs($progress * 2.0 - 1.0);
  let n: f32 = mix(400.0, 12.0, k * k);
  let g: vec2f = vec2f(n * $aspect, n);
  let q: vec2f = mix(uv, (floor(uv * g) + vec2f(0.5)) / g, step(0.001, k));
  return mix(srcA(q), srcB(q), sstep(0.4, 0.6, $progress));
}`),

  transition('dots', 'tr-pattern', 'Growing dots', 'बढ़ते बिंदु', [f('count', 'Dots', 'बिंदु', 14, 3, 50, 1)], `
fn effect(uv: vec2f) -> vec4f {
  let n: f32 = max(3.0, floor($count));
  let g: vec2f = uv * vec2f(n * $aspect, n);
  let d: f32 = length(fract(g) - vec2f(0.5));
  // Dots near the left grow first, so the change sweeps across.
  let lp: f32 = sat($progress * 1.5 - uv.x * 0.5);
  return mix(srcA(uv), srcB(uv), sstep(lp * 0.75, lp * 0.75 - 0.03, d));
}`),

  transition('burn', 'tr-pattern', 'Paper burn', 'काग़ज़ जलना', [c('fire', 'Edge colour', 'किनारे का रंग', '#ff7a1a'), f('scale', 'Detail', 'बारीकी', 4, 1, 12)], `
fn effect(uv: vec2f) -> vec4f {
  let n: f32 = fbm(uv * vec2f($aspect, 1.0) * $scale);
  let e: f32 = $progress * 1.3 - 0.15;
  let k: f32 = sstep(e - 0.02, e + 0.02, n);
  let glow: f32 = sstep(0.1, 0.0, abs(n - e)) * step(0.001, $progress) * step($progress, 0.999);
  let m: vec4f = mix(srcB(uv), srcA(uv), k);
  return vec4f(min(m.rgb + $fire * glow * 1.5, vec3f(1.0)), max(m.a, glow));
}`),

  transition('ink-spread', 'tr-pattern', 'Ink spread', 'स्याही फैलना', [f('scale', 'Detail', 'बारीकी', 3, 1, 10)], `
fn effect(uv: vec2f) -> vec4f {
  let p: vec2f = (uv - vec2f(0.5)) * vec2f($aspect, 1.0);
  let n: f32 = length(p) * 0.9 + fbm(uv * vec2f($aspect, 1.0) * $scale) * 0.5;
  let e: f32 = $progress * 1.6 - 0.1;
  return mix(srcB(uv), srcA(uv), sstep(e - 0.04, e + 0.04, n));
}`),

  // ---------------------------------------------------------------- warps
  transition('ripple-through', 'tr-warp', 'Ripple', 'तरंग', [f('rings', 'Rings', 'छल्ले', 12, 2, 40)], `
fn effect(uv: vec2f) -> vec4f {
  let p: vec2f = (uv - vec2f(0.5)) * vec2f($aspect, 1.0);
  let d: f32 = length(p);
  let k: f32 = sin($progress * 3.14159);
  let o: vec2f = normalize(p + vec2f(0.00001)) * sin(d * $rings * 6.28318 - $progress * 20.0) * 0.03 * k / vec2f($aspect, 1.0);
  return mix(srcA(uv + o), srcB(uv + o), sstep(0.2, 0.8, $progress));
}`),

  transition('swirl-through', 'tr-warp', 'Swirl', 'भँवर', [f('turn', 'Turn', 'घुमाव', 4, -10, 10)], `
fn effect(uv: vec2f) -> vec4f {
  let p: vec2f = (uv - vec2f(0.5)) * vec2f($aspect, 1.0);
  let k: f32 = sin($progress * 3.14159);
  let q: vec2f = rot(p, $turn * k * sat(1.0 - length(p) * 1.2)) / vec2f($aspect, 1.0) + vec2f(0.5);
  return mix(srcA(q), srcB(q), sstep(0.3, 0.7, $progress));
}`),

  transition('wave-through', 'tr-warp', 'Wave', 'लहर', [f('count', 'Waves', 'लहरें', 6, 1, 30)], `
fn effect(uv: vec2f) -> vec4f {
  let k: f32 = sin($progress * 3.14159);
  let q: vec2f = uv + vec2f(sin(uv.y * $count * 6.28318 + $progress * 12.0) * 0.06 * k, 0.0);
  return mix(srcA(q), srcB(q), sstep(0.25, 0.75, $progress));
}`),

  transition('melt', 'tr-warp', 'Melt', 'पिघलना', [], `
fn effect(uv: vec2f) -> vec4f {
  // Columns of the old picture slide down at different speeds and reveal the new one.
  let r: f32 = hash21(vec2f(floor(uv.x * $res.x / 6.0), 1.0));
  let dy: f32 = max(0.0, $progress * (1.4 + r * 0.6) - r * 0.4);
  let au: vec2f = vec2f(uv.x, uv.y - dy);
  return mix(srcB(uv), srcA(au), step(0.0, au.y));
}`),

  transition('stretch', 'tr-warp', 'Stretch', 'खिंचाव', [], `
fn effect(uv: vec2f) -> vec4f {
  let k: f32 = sin($progress * 3.14159);
  let q: vec2f = vec2f(mix(uv.x, 0.5 + (uv.x - 0.5) * (uv.x - 0.5) * (uv.x - 0.5) * 4.0, k), uv.y);
  return mix(srcA(q), srcB(q), sstep(0.35, 0.65, $progress));
}`),

  // ---------------------------------------------------------------- light
  transition('flash', 'tr-light', 'Flash', 'चमक', [c('tint', 'Colour', 'रंग', '#ffffff')], `
fn effect(uv: vec2f) -> vec4f {
  let k: f32 = pow(1.0 - abs($progress * 2.0 - 1.0), 2.0);
  let m: vec4f = mix(srcA(uv), srcB(uv), sstep(0.4, 0.6, $progress));
  return vec4f(min(m.rgb * (1.0 + k * 2.0) + $tint * k, vec3f(1.0)), max(m.a, k));
}`),

  transition('light-sweep', 'tr-light', 'Light sweep', 'रोशनी की लहर', [c('tint', 'Colour', 'रंग', '#ffb060')], `
fn effect(uv: vec2f) -> vec4f {
  let s: f32 = uv.x + uv.y * 0.3 + fbm(uv * 3.0) * 0.25;
  let e: f32 = $progress * 1.9 - 0.3;
  let band: f32 = sstep(0.35, 0.0, abs(s - e));
  let m: vec4f = mix(srcB(uv), srcA(uv), sstep(e - 0.05, e + 0.05, s));
  return vec4f(min(m.rgb + $tint * band * 1.2, vec3f(1.0)), max(m.a, band));
}`),

  transition('glow-through', 'tr-light', 'Glow', 'आभा', [], `
fn effect(uv: vec2f) -> vec4f {
  let k: f32 = 1.0 - abs($progress * 2.0 - 1.0);
  var acc: vec4f = vec4f(0.0);
  for (var i: i32 = 0; i < 24; i++) {
    let q: f32 = f32(i) + 0.5;
    let a: f32 = q * 2.39996323;
    let o: vec2f = vec2f(cos(a) / $aspect, sin(a)) * sqrt(q / 24.0) * 0.05 * k;
    acc = acc + mix(srcA(uv + o), srcB(uv + o), $progress);
  }
  let m: vec4f = acc / 24.0;
  return vec4f(min(m.rgb * (1.0 + k * 0.9), vec3f(1.0)), m.a);
}`),

  // ---------------------------------------------------------------- glitch
  transition('glitch-cut', 'tr-glitch', 'Glitch', 'ग्लिच', [], `
fn effect(uv: vec2f) -> vec4f {
  let k: f32 = 1.0 - abs($progress * 2.0 - 1.0);
  let fr: f32 = floor($progress * 18.0);
  let row: f32 = floor(uv.y * 24.0);
  let dx: f32 = (hash21(vec2f(row, fr)) - 0.5) * 0.3 * k * step(0.5, hash21(vec2f(fr, row * 0.3)));
  let q: vec2f = vec2f(fract(uv.x + dx), uv.y);
  let sw: f32 = step(hash21(vec2f(row * 1.7, fr + 4.0)), $progress);
  let m: vec4f = mix(srcA(q), srcB(q), sw);
  let r: vec4f = mix(srcA(q + vec2f(0.02 * k, 0.0)), srcB(q + vec2f(0.02 * k, 0.0)), sw);
  return vec4f(r.r, m.g, m.b, max(m.a, r.a));
}`),

  transition('colour-split-cut', 'tr-glitch', 'Colour split', 'रंग विभाजन', [], `
fn effect(uv: vec2f) -> vec4f {
  let k: f32 = sin($progress * 3.14159) * 0.06;
  let t: f32 = sstep(0.3, 0.7, $progress);
  let r: vec4f = mix(srcA(uv + vec2f(k, 0.0)), srcB(uv + vec2f(k, 0.0)), t);
  let g: vec4f = mix(srcA(uv), srcB(uv), t);
  let bl: vec4f = mix(srcA(uv - vec2f(k, 0.0)), srcB(uv - vec2f(k, 0.0)), t);
  return vec4f(r.r, g.g, bl.b, max(g.a, max(r.a, bl.a)));
}`),

  transition('static-cut', 'tr-glitch', 'Static', 'स्टैटिक', [], `
fn effect(uv: vec2f) -> vec4f {
  let k: f32 = pow(1.0 - abs($progress * 2.0 - 1.0), 0.6);
  var m: vec4f = srcA(uv);
  if ($progress > 0.5) { m = srcB(uv); }
  let n: f32 = hash21(uv * $res + vec2f(floor($progress * 40.0) * 13.0));
  return mix(m, vec4f(vec3f(n), 1.0), k * 0.9);
}`),

  transition('scan-roll', 'tr-glitch', 'Picture roll', 'तस्वीर लुढ़कना', [], `
fn effect(uv: vec2f) -> vec4f {
  let p: f32 = $progress * $progress * (3.0 - 2.0 * $progress);
  let y: f32 = uv.y + p;
  let bar: f32 = sstep(0.0, 0.01, abs(fract(y) - 0.5) - 0.49) * sin($progress * 3.14159);
  var m: vec4f = srcA(vec2f(uv.x, fract(y)));
  if (y > 1.0) { m = srcB(vec2f(uv.x, fract(y))); }
  return mix(m, vec4f(0.0, 0.0, 0.0, 1.0), bar);
}`),

  // ---------------------------------------------------------------- more movement and shapes
  transition('turn', 'tr-move', 'Turn', 'मोड़', [], `
fn effect(uv: vec2f) -> vec4f {
  // Two faces of a box turning: the old one narrows to the left edge as the new one widens from the right.
  let p: f32 = $progress * $progress * (3.0 - 2.0 * $progress);
  let edge: f32 = 1.0 - p;
  let au: vec2f = vec2f(uv.x / max(edge, 0.0001), 0.5 + (uv.y - 0.5) * (1.0 + (1.0 - uv.x / max(edge, 0.0001)) * p * 0.25));
  let bu: vec2f = vec2f((uv.x - edge) / max(p, 0.0001), 0.5 + (uv.y - 0.5) * (1.0 + ((uv.x - edge) / max(p, 0.0001)) * (1.0 - p) * 0.25));
  let a: vec4f = srcA(au) * inside(au) * (1.0 - p * 0.5);
  let bq: vec4f = srcB(bu) * inside(bu) * (0.5 + p * 0.5);
  return a * step(uv.x, edge) + bq * step(edge, uv.x);
}`),

  transition('split-slide', 'tr-move', 'Split slide', 'दो हिस्सों में स्लाइड', [], `
fn effect(uv: vec2f) -> vec4f {
  let p: f32 = $progress * $progress * (3.0 - 2.0 * $progress);
  // The top half leaves to the left and the bottom half to the right.
  let dirx: f32 = step(0.5, uv.y) * 2.0 - 1.0;
  let au: vec2f = vec2f(uv.x - dirx * p, uv.y);
  return mix(srcB(uv), srcA(au), inside(au));
}`),

  transition('zoom-turn', 'tr-zoom', 'Zoom and turn', 'ज़ूम और घुमाव', [], `
fn effect(uv: vec2f) -> vec4f {
  let p: vec2f = (uv - vec2f(0.5)) * vec2f($aspect, 1.0);
  let e: f32 = $progress * $progress;
  let au: vec2f = rot(p, e * 1.6) / (1.0 + e * 3.0) / vec2f($aspect, 1.0) + vec2f(0.5);
  let f2: f32 = (1.0 - $progress) * (1.0 - $progress);
  let bu: vec2f = rot(p, -f2 * 1.6) * (1.0 + f2 * 3.0) / vec2f($aspect, 1.0) + vec2f(0.5);
  return mix(srcA(au), srcB(bu) * inside(bu), sstep(0.35, 0.65, $progress));
}`),

  transition('kaleido-through', 'tr-warp', 'Kaleidoscope', 'बहुरूपदर्शक', [f('slices', 'Slices', 'टुकड़े', 6, 3, 16, 1)], `
fn effect(uv: vec2f) -> vec4f {
  let k: f32 = sin($progress * 3.14159);
  let p: vec2f = (uv - vec2f(0.5)) * vec2f($aspect, 1.0);
  let seg: f32 = 6.28318 / max(3.0, floor($slices));
  var a: f32 = atan2(p.y, p.x) + $progress * 2.0;
  a = abs(fmod(a, seg) - seg * 0.5);
  let w: vec2f = vec2f(cos(a), sin(a)) * length(p) / vec2f($aspect, 1.0) + vec2f(0.5);
  let q: vec2f = mix(uv, vec2f(1.0) - abs(vec2f(1.0) - vec2f(fmod(w.x, 2.0), fmod(w.y, 2.0))), k);
  return mix(srcA(q), srcB(q), sstep(0.3, 0.7, $progress));
}`),

  transition('shrink-tiles', 'tr-pattern', 'Shrinking tiles', 'सिकुड़ती टाइलें', [f('count', 'Tiles', 'टाइलें', 8, 2, 30, 1)], `
fn effect(uv: vec2f) -> vec4f {
  let n: f32 = max(2.0, floor($count));
  let g: vec2f = uv * vec2f(n * $aspect, n);
  let cellp: vec2f = abs(fract(g) - vec2f(0.5)) * 2.0;
  // Tiles nearer the top-left go first.
  let delay: f32 = (floor(g.x) / (n * $aspect) + floor(g.y) / n) * 0.35;
  let lp: f32 = sat(($progress - delay) / 0.65);
  return mix(srcB(uv), srcA(uv), step(max(cellp.x, cellp.y), 1.0 - lp) * step(lp, 0.9999));
}`),

  transition('pinwheel', 'tr-wipe', 'Pinwheel', 'फिरकी', [f('blades', 'Blades', 'पंखुड़ियाँ', 6, 2, 16, 1)], `
fn effect(uv: vec2f) -> vec4f {
  let p: vec2f = (uv - vec2f(0.5)) * vec2f($aspect, 1.0);
  let n: f32 = max(2.0, floor($blades));
  let a: f32 = fract((atan2(p.y, p.x) / 6.28318 + 1.0) * n);
  return mix(srcA(uv), srcB(uv), step(a, $progress * 1.001));
}`),

  transition('liquid-through', 'tr-warp', 'Liquid', 'तरल', [], `
fn effect(uv: vec2f) -> vec4f {
  let k: f32 = sin($progress * 3.14159);
  let p: vec2f = uv * vec2f($aspect, 1.0) * 3.0;
  let d: vec2f = (vec2f(fbm(p + vec2f($progress * 2.0, 0.0)), fbm(p + vec2f(4.0, $progress * 2.0))) - vec2f(0.47)) * 0.3 * k;
  return mix(srcA(uv + d), srcB(uv + d), sstep(0.3, 0.7, $progress));
}`),

  transition('glow-wipe', 'tr-light', 'Glowing wipe', 'चमकता वाइप', [c('tint', 'Colour', 'रंग', '#8fd3ff')], `
fn effect(uv: vec2f) -> vec4f {
  let e: f32 = $progress * 1.2 - 0.1;
  let m: vec4f = mix(srcB(uv), srcA(uv), sstep(e - 0.01, e + 0.01, uv.x));
  let line: f32 = sstep(0.08, 0.0, abs(uv.x - e)) * sin($progress * 3.14159);
  return vec4f(min(m.rgb + $tint * line * 1.4, vec3f(1.0)), max(m.a, line));
}`),

  transition('film-roll', 'tr-move', 'Film roll', 'फ़िल्म रील', [], `
fn effect(uv: vec2f) -> vec4f {
  // Both pictures on one strip of film running upward, with a dark gap and blur while it moves.
  let p: f32 = $progress * $progress * (3.0 - 2.0 * $progress);
  let len: f32 = sin($progress * 3.14159) * 0.12;
  var acc: vec4f = vec4f(0.0);
  for (var i: i32 = 0; i < 12; i++) {
    let y: f32 = uv.y + p * 1.08 + (f32(i) / 11.0 - 0.5) * len;
    let au: vec2f = vec2f(uv.x, y);
    let bu: vec2f = vec2f(uv.x, y - 1.08);
    acc = acc + srcA(au) * inside(au) + srcB(bu) * inside(bu) + vec4f(0.0, 0.0, 0.0, 1.0) * (1.0 - inside(au)) * (1.0 - inside(bu));
  }
  return acc / 12.0;
}`),

  transition('bounce-in', 'tr-zoom', 'Bounce in', 'उछलकर आना', [], `
fn effect(uv: vec2f) -> vec4f {
  // The new picture grows from the centre, overshoots a little and settles.
  let s: f32 = $progress * (1.0 + 2.6 * (1.0 - $progress) * (1.0 - $progress) * sin($progress * 9.0) * 0.3 + 0.0) ;
  let scale: f32 = max(0.0001, mix(s, 1.0, sstep(0.85, 1.0, $progress)));
  let bu: vec2f = (uv - vec2f(0.5)) / scale + vec2f(0.5);
  return mix(srcA(uv) * (1.0 - $progress * 0.4), srcB(bu), inside(bu));
}`),
];

