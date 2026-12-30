import { type FxDef } from '../lang';
import { amount, angle, b, c, cx, cy, effect, f, size, soft, speed } from './helpers';

/** Blur, detail and stylise effects. All shaders here are original to Cinevyx. */
export const EFFECTS_A: FxDef[] = [
  effect('soft-blur', 'blur', 'Soft blur', 'हल्का धुंधलापन', [f('radius', 'Radius', 'फैलाव', 0.02, 0, 0.12, 0.001)], `
fn effect(uv: vec2f) -> vec4f {
  var acc: vec4f = vec4f(0.0);
  let r: f32 = $radius;
  for (var i: i32 = 0; i < 48; i++) {
    let k: f32 = f32(i) + 0.5;
    let rad: f32 = sqrt(k / 48.0) * r;
    let a: f32 = k * 2.39996323;
    acc = acc + src(uv + vec2f(cos(a) / $aspect, sin(a)) * rad);
  }
  return acc / 48.0;
}`),

  effect('motion-blur', 'blur', 'Motion blur', 'गति धुंधलापन', [f('length', 'Length', 'लंबाई', 0.06, 0, 0.3, 0.001), angle(0)], `
fn effect(uv: vec2f) -> vec4f {
  let a: f32 = radians($angle);
  let dir: vec2f = vec2f(cos(a) / $aspect, sin(a)) * $length;
  var acc: vec4f = vec4f(0.0);
  for (var i: i32 = 0; i < 32; i++) {
    acc = acc + src(uv + dir * (f32(i) / 31.0 - 0.5));
  }
  return acc / 32.0;
}`),

  effect('zoom-blur', 'blur', 'Zoom blur', 'ज़ूम धुंधलापन', [amount(0.25, 0, 1), cx(), cy()], `
fn effect(uv: vec2f) -> vec4f {
  let ctr: vec2f = vec2f($cx, $cy);
  var acc: vec4f = vec4f(0.0);
  for (var i: i32 = 0; i < 32; i++) {
    let s: f32 = 1.0 - $amount * 0.5 * (f32(i) / 31.0);
    acc = acc + src(ctr + (uv - ctr) * s);
  }
  return acc / 32.0;
}`),

  effect('spin-blur', 'blur', 'Spin blur', 'घूमता धुंधलापन', [amount(0.2, 0, 1), cx(), cy()], `
fn effect(uv: vec2f) -> vec4f {
  let ctr: vec2f = vec2f($cx, $cy);
  let d: vec2f = (uv - ctr) * vec2f($aspect, 1.0);
  var acc: vec4f = vec4f(0.0);
  for (var i: i32 = 0; i < 32; i++) {
    let r: vec2f = rot(d, (f32(i) / 31.0 - 0.5) * $amount);
    acc = acc + src(ctr + r / vec2f($aspect, 1.0));
  }
  return acc / 32.0;
}`),

  effect('tilt-shift', 'blur', 'Tilt shift', 'टिल्ट शिफ्ट', [f('radius', 'Blur', 'धुंधलापन', 0.03, 0, 0.1, 0.001), cy(), f('band', 'Sharp band', 'साफ़ पट्टी', 0.2, 0, 1), angle(0)], `
fn effect(uv: vec2f) -> vec4f {
  let p: vec2f = rot((uv - vec2f(0.5, $cy)) * vec2f($aspect, 1.0), radians(-$angle));
  let k: f32 = sstep($band * 0.5, $band * 0.5 + 0.25, abs(p.y));
  let r: f32 = $radius * k;
  var acc: vec4f = vec4f(0.0);
  for (var i: i32 = 0; i < 40; i++) {
    let q: f32 = f32(i) + 0.5;
    let a: f32 = q * 2.39996323;
    acc = acc + src(uv + vec2f(cos(a) / $aspect, sin(a)) * sqrt(q / 40.0) * r);
  }
  return acc / 40.0;
}`),

  effect('bokeh', 'blur', 'Bokeh', 'बोकेह', [f('radius', 'Radius', 'फैलाव', 0.03, 0, 0.1, 0.001), f('glow', 'Highlights', 'चमकीले हिस्से', 0.6, 0, 1)], `
fn effect(uv: vec2f) -> vec4f {
  var acc: vec4f = vec4f(0.0);
  var wsum: f32 = 0.0;
  for (var i: i32 = 0; i < 64; i++) {
    let q: f32 = f32(i) + 0.5;
    let a: f32 = q * 2.39996323;
    let s: vec4f = src(uv + vec2f(cos(a) / $aspect, sin(a)) * sqrt(q / 64.0) * $radius);
    let w: f32 = 1.0 + pow(luma(s.rgb), 4.0) * $glow * 24.0;
    acc = acc + s * w;
    wsum = wsum + w;
  }
  return acc / wsum;
}`),

  effect('frosted-glass', 'blur', 'Frosted glass', 'धुंधला काँच', [amount(0.3, 0, 1), size(0.5, 0.05, 1)], `
fn effect(uv: vec2f) -> vec4f {
  let cell: f32 = mix(900.0, 60.0, $size);
  let n: vec2f = hash22(floor(uv * vec2f($aspect, 1.0) * cell)) - vec2f(0.5);
  return src(uv + n * $amount * 0.08);
}`),

  effect('sharpen', 'detail', 'Sharpen', 'तीखापन', [amount(0.6, 0, 3)], `
fn effect(uv: vec2f) -> vec4f {
  let px: vec2f = vec2f(1.0) / $res;
  let m: vec4f = src(uv);
  let n: vec4f = (src(uv + vec2f(px.x, 0.0)) + src(uv - vec2f(px.x, 0.0)) + src(uv + vec2f(0.0, px.y)) + src(uv - vec2f(0.0, px.y))) * 0.25;
  return vec4f(clamp(m.rgb + (m.rgb - n.rgb) * $amount, vec3f(0.0), vec3f(m.a)), m.a);
}`),

  effect('clarity', 'detail', 'Clarity', 'स्पष्टता', [amount(0.5, -1, 2)], `
fn effect(uv: vec2f) -> vec4f {
  let m: vec4f = src(uv);
  var acc: vec4f = vec4f(0.0);
  for (var i: i32 = 0; i < 24; i++) {
    let q: f32 = f32(i) + 0.5;
    let a: f32 = q * 2.39996323;
    acc = acc + src(uv + vec2f(cos(a) / $aspect, sin(a)) * sqrt(q / 24.0) * 0.03);
  }
  let wide: vec4f = acc / 24.0;
  // Strongest in the mid-tones, so highlights and shadows are not clipped.
  let l: f32 = luma(unpremul(m));
  let w: f32 = 1.0 - abs(l * 2.0 - 1.0);
  return vec4f(clamp(m.rgb + (m.rgb - wide.rgb) * $amount * w, vec3f(0.0), vec3f(m.a)), m.a);
}`),

  effect('smooth-skin', 'detail', 'Smooth', 'चिकनापन', [amount(0.6, 0, 1), f('keep', 'Keep edges', 'किनारे बचाएँ', 0.5, 0.05, 1)], `
fn effect(uv: vec2f) -> vec4f {
  let m: vec4f = src(uv);
  var acc: vec4f = vec4f(0.0);
  var wsum: f32 = 0.0;
  for (var i: i32 = 0; i < 32; i++) {
    let q: f32 = f32(i) + 0.5;
    let a: f32 = q * 2.39996323;
    let s: vec4f = src(uv + vec2f(cos(a) / $aspect, sin(a)) * sqrt(q / 32.0) * 0.012);
    // Only average with pixels of a similar colour: flat areas smooth out, edges stay.
    let diff: f32 = length(s.rgb - m.rgb);
    let w: f32 = exp(-diff * diff / (0.02 * $keep * $keep + 0.0005));
    acc = acc + s * w;
    wsum = wsum + w;
  }
  return mix(m, acc / max(wsum, 0.0001), $amount);
}`),

  effect('pixelate', 'stylise', 'Pixelate', 'पिक्सेल', [size(0.3, 0.01, 1)], `
fn effect(uv: vec2f) -> vec4f {
  let n: f32 = mix(240.0, 8.0, sqrt($size));
  let g: vec2f = vec2f(n * $aspect, n);
  return src((floor(uv * g) + vec2f(0.5)) / g);
}`),

  effect('hex-mosaic', 'stylise', 'Hex mosaic', 'षट्कोण मोज़ेक', [size(0.3, 0.02, 1)], `
fn effect(uv: vec2f) -> vec4f {
  let s: f32 = mix(0.006, 0.08, $size);
  let p: vec2f = uv * vec2f($aspect, 1.0) / s;
  let r: vec2f = vec2f(1.0, 1.7320508);
  let a: vec2f = (floor(p / r) + vec2f(0.5)) * r;
  let bq: vec2f = (floor((p - r * 0.5) / r) + vec2f(0.5)) * r + r * 0.5;
  var ctr: vec2f = a;
  if (distance(p, bq) < distance(p, a)) { ctr = bq; }
  return src(ctr * s / vec2f($aspect, 1.0));
}`),

  effect('posterise', 'stylise', 'Posterise', 'पोस्टर', [f('levels', 'Levels', 'स्तर', 5, 2, 16, 1)], `
fn effect(uv: vec2f) -> vec4f {
  let m: vec4f = src(uv);
  let n: f32 = max(2.0, floor($levels));
  return premul(floor(unpremul(m) * n + vec3f(0.5)) / n, m.a);
}`),

  effect('halftone', 'stylise', 'Halftone', 'हाफ़टोन', [size(0.3, 0.05, 1), angle(30), c('ink', 'Ink', 'स्याही', '#101018'), c('paper', 'Paper', 'काग़ज़', '#f4efe2')], `
fn effect(uv: vec2f) -> vec4f {
  let n: f32 = mix(220.0, 30.0, $size);
  let p: vec2f = rot((uv - vec2f(0.5)) * vec2f($aspect, 1.0), radians($angle)) * n;
  let cellp: vec2f = fract(p) - vec2f(0.5);
  let ctr: vec2f = rot((floor(p) + vec2f(0.5)) / n, radians(-$angle)) / vec2f($aspect, 1.0) + vec2f(0.5);
  let m: vec4f = src(uv);
  let l: f32 = luma(unpremul(src(ctr)));
  let dotr: f32 = sqrt(1.0 - l) * 0.72;
  let k: f32 = sstep(dotr + 0.06, dotr - 0.06, length(cellp));
  return premul(mix($paper, $ink, k), m.a);
}`),

  effect('dither', 'stylise', 'Dither', 'डिदर', [size(0.2, 0, 1), c('dark', 'Dark', 'गहरा', '#1b1b2f'), c('light', 'Light', 'हल्का', '#e8e6d9')], `
fn bayer(p: vec2f) -> f32 {
  let a: vec2f = floor(p);
  var v: f32 = 0.0;
  var s: f32 = 0.5;
  var q: vec2f = a;
  for (var i: i32 = 0; i < 3; i++) {
    let m: vec2f = vec2f(fmod(q.x, 2.0), fmod(q.y, 2.0));
    v = v + s * (m.x * 0.5 + fmod(m.x + m.y, 2.0) * 0.25 + 0.125);
    q = floor(q * 0.5);
    s = s * 0.25;
  }
  return v * 1.333;
}
fn effect(uv: vec2f) -> vec4f {
  let n: f32 = mix(360.0, 60.0, $size);
  let g: vec2f = vec2f(n * $aspect, n);
  let cuv: vec2f = (floor(uv * g) + vec2f(0.5)) / g;
  let m: vec4f = src(cuv);
  let l: f32 = luma(unpremul(m));
  let k: f32 = step(bayer(uv * g), l);
  return premul(mix($dark, $light, k), src(uv).a);
}`),

  effect('neon-edges', 'stylise', 'Neon edges', 'नियॉन किनारे', [amount(1.5, 0, 4), c('tint', 'Colour', 'रंग', '#39f3ff'), f('keep', 'Keep picture', 'तस्वीर रखें', 0.15, 0, 1)], `
fn lum(uv: vec2f) -> f32 { return luma(src(uv).rgb); }
fn effect(uv: vec2f) -> vec4f {
  let px: vec2f = vec2f(1.5) / $res;
  let gx: f32 = lum(uv + vec2f(px.x, -px.y)) + 2.0 * lum(uv + vec2f(px.x, 0.0)) + lum(uv + px) - lum(uv + vec2f(-px.x, -px.y)) - 2.0 * lum(uv - vec2f(px.x, 0.0)) - lum(uv + vec2f(-px.x, px.y));
  let gy: f32 = lum(uv + vec2f(-px.x, px.y)) + 2.0 * lum(uv + vec2f(0.0, px.y)) + lum(uv + px) - lum(uv - px) - 2.0 * lum(uv - vec2f(0.0, px.y)) - lum(uv + vec2f(px.x, -px.y));
  let e: f32 = sat(length(vec2f(gx, gy)) * $amount);
  let m: vec4f = src(uv);
  return premul(unpremul(m) * $keep + $tint * e, m.a);
}`),

  effect('pencil-sketch', 'stylise', 'Pencil sketch', 'पेंसिल स्केच', [amount(1.2, 0.2, 4), c('paper', 'Paper', 'काग़ज़', '#f3efe6'), c('lead', 'Pencil', 'पेंसिल', '#2a2a30')], `
fn lum(uv: vec2f) -> f32 { return luma(src(uv).rgb); }
fn effect(uv: vec2f) -> vec4f {
  let px: vec2f = vec2f(1.2) / $res;
  let gx: f32 = lum(uv + vec2f(px.x, 0.0)) - lum(uv - vec2f(px.x, 0.0));
  let gy: f32 = lum(uv + vec2f(0.0, px.y)) - lum(uv - vec2f(0.0, px.y));
  let e: f32 = sat(length(vec2f(gx, gy)) * 6.0 * $amount);
  let m: vec4f = src(uv);
  // Light hatching in the darker tones, drawn along one diagonal.
  let shade: f32 = 1.0 - luma(unpremul(m));
  let hatch: f32 = step(0.5, fract((uv.x * $aspect + uv.y) * 120.0)) * sstep(0.45, 0.9, shade) * 0.35;
  let grain: f32 = (hash21(uv * $res) - 0.5) * 0.06;
  return premul(mix($paper + vec3f(grain), $lead, sat(e + hatch)), m.a);
}`),

  effect('ink', 'stylise', 'Ink', 'स्याही', [f('cut', 'Threshold', 'सीमा', 0.45, 0, 1), soft(0.05, 0.005, 0.3), c('ink', 'Ink', 'स्याही', '#0c0c12'), c('paper', 'Paper', 'काग़ज़', '#f7f4ec')], `
fn effect(uv: vec2f) -> vec4f {
  let m: vec4f = src(uv);
  let l: f32 = luma(unpremul(m));
  return premul(mix($ink, $paper, sstep($cut - $soft, $cut + $soft, l)), m.a);
}`),

  effect('cartoon', 'stylise', 'Cartoon', 'कार्टून', [f('levels', 'Colours', 'रंग', 6, 2, 12, 1), f('lines', 'Lines', 'रेखाएँ', 1, 0, 3)], `
fn lum(uv: vec2f) -> f32 { return luma(src(uv).rgb); }
fn effect(uv: vec2f) -> vec4f {
  let m: vec4f = src(uv);
  let hsv: vec3f = rgb2hsv(unpremul(m));
  let n: f32 = max(2.0, floor($levels));
  let flatc: vec3f = hsv2rgb(vec3f(hsv.x, min(1.0, hsv.y * 1.25), floor(hsv.z * n + 0.5) / n));
  let px: vec2f = vec2f(1.5) / $res;
  let gx: f32 = lum(uv + vec2f(px.x, 0.0)) - lum(uv - vec2f(px.x, 0.0));
  let gy: f32 = lum(uv + vec2f(0.0, px.y)) - lum(uv - vec2f(0.0, px.y));
  let e: f32 = sstep(0.08, 0.25, length(vec2f(gx, gy)) * $lines);
  return premul(flatc * (1.0 - e), m.a);
}`),

  effect('emboss', 'stylise', 'Emboss', 'उभार', [amount(1.5, 0, 5), angle(135)], `
fn effect(uv: vec2f) -> vec4f {
  let a: f32 = radians($angle);
  let d: vec2f = vec2f(cos(a), sin(a)) * 1.5 / $res;
  let m: vec4f = src(uv);
  let v: f32 = (luma(src(uv + d).rgb) - luma(src(uv - d).rgb)) * $amount + 0.5;
  return premul(vec3f(v), m.a);
}`),

  effect('oil-paint', 'stylise', 'Oil paint', 'तैल चित्र', [size(0.4, 0.05, 1)], `
fn effect(uv: vec2f) -> vec4f {
  // Four overlapping quadrants around the pixel; keep the mean of the least varied one.
  let r: vec2f = vec2f(mix(1.0, 7.0, $size)) / $res;
  var best: vec4f = src(uv);
  var bestVar: f32 = 1000.0;
  for (var q: i32 = 0; q < 4; q++) {
    let sx: f32 = f32(q - (q / 2) * 2) * 2.0 - 1.0;
    let sy: f32 = f32(q / 2) * 2.0 - 1.0;
    var mean: vec4f = vec4f(0.0);
    var sq: f32 = 0.0;
    for (var i: i32 = 0; i < 9; i++) {
      let o: vec2f = vec2f(f32(i - (i / 3) * 3), f32(i / 3)) * vec2f(sx, sy) * r;
      let s: vec4f = src(uv + o);
      mean = mean + s;
      sq = sq + dot(s.rgb, s.rgb);
    }
    mean = mean / 9.0;
    let v: f32 = sq / 9.0 - dot(mean.rgb, mean.rgb);
    if (v < bestVar) { bestVar = v; best = mean; }
  }
  return best;
}`),

  effect('crosshatch', 'stylise', 'Crosshatch', 'क्रॉसहैच', [size(0.4, 0.05, 1), c('ink', 'Ink', 'स्याही', '#161620'), c('paper', 'Paper', 'काग़ज़', '#f2eee3')], `
fn effect(uv: vec2f) -> vec4f {
  let m: vec4f = src(uv);
  let l: f32 = luma(unpremul(m));
  let n: f32 = mix(260.0, 60.0, $size);
  let p: vec2f = uv * vec2f($aspect, 1.0) * n;
  var k: f32 = 0.0;
  if (l < 0.8) { k = max(k, step(0.72, fract(p.x + p.y))); }
  if (l < 0.6) { k = max(k, step(0.72, fract(p.x - p.y))); }
  if (l < 0.4) { k = max(k, step(0.72, fract(p.x + p.y + 0.5))); }
  if (l < 0.2) { k = max(k, step(0.72, fract(p.x - p.y + 0.5))); }
  return premul(mix($paper, $ink, k), m.a);
}`),

  effect('glow', 'light', 'Glow', 'चमक', [amount(0.7, 0, 3), f('radius', 'Radius', 'फैलाव', 0.04, 0.005, 0.15, 0.001), f('cut', 'Only above', 'इससे ऊपर', 0.6, 0, 1)], `
fn effect(uv: vec2f) -> vec4f {
  let m: vec4f = src(uv);
  var acc: vec3f = vec3f(0.0);
  for (var i: i32 = 0; i < 48; i++) {
    let q: f32 = f32(i) + 0.5;
    let a: f32 = q * 2.39996323;
    let s: vec4f = src(uv + vec2f(cos(a) / $aspect, sin(a)) * sqrt(q / 48.0) * $radius);
    acc = acc + s.rgb * sstep($cut, $cut + 0.3, luma(s.rgb));
  }
  return vec4f(min(m.rgb + acc / 48.0 * $amount, vec3f(m.a)), m.a);
}`),

  effect('dream', 'light', 'Dream', 'स्वप्निल', [amount(0.6, 0, 1), f('radius', 'Softness', 'कोमलता', 0.03, 0.005, 0.1, 0.001)], `
fn effect(uv: vec2f) -> vec4f {
  let m: vec4f = src(uv);
  var acc: vec4f = vec4f(0.0);
  for (var i: i32 = 0; i < 40; i++) {
    let q: f32 = f32(i) + 0.5;
    let a: f32 = q * 2.39996323;
    acc = acc + src(uv + vec2f(cos(a) / $aspect, sin(a)) * sqrt(q / 40.0) * $radius);
  }
  let blur: vec4f = acc / 40.0;
  // Screen blend of the blurred picture over the sharp one.
  let scr: vec3f = vec3f(m.a) - (vec3f(m.a) - m.rgb) * (vec3f(1.0) - blur.rgb);
  return vec4f(mix(m.rgb, scr, $amount), m.a);
}`),

  effect('vignette', 'light', 'Vignette', 'विनेट', [amount(0.6, 0, 1), size(0.6, 0, 1.5), soft(0.5, 0.01, 1), c('tint', 'Colour', 'रंग', '#000000')], `
fn effect(uv: vec2f) -> vec4f {
  let m: vec4f = src(uv);
  let d: f32 = length((uv - vec2f(0.5)) * vec2f(min($aspect, 1.6) , 1.0)) * 1.4142;
  let k: f32 = sstep($size, $size + $soft, d) * $amount;
  return vec4f(mix(m.rgb, $tint * m.a, k), m.a);
}`),

  effect('light-leak', 'light', 'Light leak', 'रोशनी का रिसाव', [amount(0.6, 0, 1.5), speed(0.6, 0, 3), c('warm', 'Colour 1', 'रंग 1', '#ff8a3c'), c('hot', 'Colour 2', 'रंग 2', '#ff3d7a')], `
fn effect(uv: vec2f) -> vec4f {
  let m: vec4f = src(uv);
  let t: f32 = $time * $speed;
  let p: vec2f = uv * vec2f($aspect, 1.0);
  let a: f32 = fbm(p * 1.3 + vec2f(t * 0.21, -t * 0.13));
  let bq: f32 = fbm(p * 0.9 + vec2f(-t * 0.17, t * 0.09) + vec2f(4.7, 1.3));
  let edge: f32 = sstep(0.75, 0.0, uv.x) * 0.6 + sstep(0.2, 1.0, uv.y) * 0.4;
  let leak: vec3f = ($warm * sstep(0.35, 0.9, a) + $hot * sstep(0.45, 0.95, bq)) * edge * $amount;
  // Screen blend keeps highlights from clipping harshly.
  return vec4f(vec3f(m.a) - (vec3f(m.a) - m.rgb) * (vec3f(1.0) - clamp(leak, vec3f(0.0), vec3f(1.0))), m.a);
}`),

  effect('lens-flare', 'light', 'Lens flare', 'लेंस फ़्लेयर', [amount(0.8, 0, 2), cx(0.25), cy(0.25), c('tint', 'Colour', 'रंग', '#ffd9a0')], `
fn effect(uv: vec2f) -> vec4f {
  let m: vec4f = src(uv);
  let asp: vec2f = vec2f($aspect, 1.0);
  let sun: vec2f = vec2f($cx, $cy);
  let p: vec2f = (uv - sun) * asp;
  let d: f32 = length(p);
  var fl: f32 = 0.012 / (d * d + 0.004);
  let ang: f32 = atan2(p.y, p.x);
  fl = fl + pow(abs(sin(ang * 6.0)), 24.0) * 0.25 / (d * 4.0 + 0.2);
  // Ghosts along the line through the centre of the frame.
  let axis: vec2f = (vec2f(0.5) - sun) * asp;
  for (var i: i32 = 1; i < 5; i++) {
    let g: vec2f = p - axis * (f32(i) * 0.45 + 0.3);
    let r: f32 = 0.03 + f32(i) * 0.018;
    fl = fl + sstep(r, r * 0.6, length(g)) * 0.12;
  }
  let add: vec3f = $tint * fl * $amount;
  return vec4f(vec3f(m.a) - (vec3f(m.a) - m.rgb) * (vec3f(1.0) - clamp(add, vec3f(0.0), vec3f(1.0))), m.a);
}`),

  effect('sun-rays', 'light', 'Sun rays', 'सूर्य किरणें', [amount(0.8, 0, 2), cx(0.5), cy(0.1), f('cut', 'Only above', 'इससे ऊपर', 0.6, 0, 1)], `
fn effect(uv: vec2f) -> vec4f {
  let m: vec4f = src(uv);
  let sun: vec2f = vec2f($cx, $cy);
  var acc: vec3f = vec3f(0.0);
  var w: f32 = 1.0;
  for (var i: i32 = 0; i < 40; i++) {
    let s: vec4f = src(sun + (uv - sun) * (1.0 - f32(i) / 40.0 * 0.85));
    acc = acc + s.rgb * sstep($cut, 1.0, luma(s.rgb)) * w;
    w = w * 0.95;
  }
  return vec4f(min(m.rgb + acc / 12.0 * $amount, vec3f(m.a)), m.a);
}`),

  effect('sparkle', 'light', 'Sparkle', 'जगमगाहट', [amount(0.8, 0, 2), size(0.4, 0.05, 1), speed(1.5, 0, 6)], `
fn effect(uv: vec2f) -> vec4f {
  let m: vec4f = src(uv);
  let n: f32 = mix(60.0, 12.0, $size);
  let p: vec2f = uv * vec2f($aspect, 1.0) * n;
  let id: vec2f = floor(p);
  let o: vec2f = hash22(id) * 0.6 + vec2f(0.2);
  let q: vec2f = fract(p) - o;
  let tw: f32 = pow(0.5 + 0.5 * sin($time * $speed * (2.0 + hash21(id + vec2f(3.1)) * 4.0) + hash21(id) * 40.0), 6.0);
  let star: f32 = (0.002 / (abs(q.x * q.y) + 0.002)) * sstep(0.45, 0.0, length(q));
  // Stars only appear over the bright parts of the picture.
  let lit: f32 = sstep(0.55, 0.9, luma(src((id + o) / n / vec2f($aspect, 1.0)).rgb));
  return vec4f(min(m.rgb + vec3f(star * tw * lit * $amount * 0.5), vec3f(m.a)), m.a);
}`),

  effect('strobe', 'light', 'Strobe', 'स्ट्रोब', [speed(6, 0.5, 30), amount(0.8, 0, 1), c('tint', 'Colour', 'रंग', '#ffffff')], `
fn effect(uv: vec2f) -> vec4f {
  let m: vec4f = src(uv);
  let k: f32 = step(0.5, fract($time * $speed)) * $amount;
  return vec4f(mix(m.rgb, $tint * m.a, k), m.a);
}`),

  effect('spotlight', 'light', 'Spotlight', 'स्पॉटलाइट', [cx(), cy(), size(0.3, 0.02, 1), soft(0.3, 0.01, 1), f('dark', 'Darkness', 'अँधेरा', 0.8, 0, 1)], `
fn effect(uv: vec2f) -> vec4f {
  let m: vec4f = src(uv);
  let d: f32 = length((uv - vec2f($cx, $cy)) * vec2f($aspect, 1.0));
  let k: f32 = sstep($size, $size + $soft, d) * $dark;
  return vec4f(m.rgb * (1.0 - k), m.a);
}`),

  effect('flip', 'frame', 'Flip', 'पलटें', [b('h', 'Left to right', 'बाएँ से दाएँ', true), b('v', 'Top to bottom', 'ऊपर से नीचे', false)], `
fn effect(uv: vec2f) -> vec4f {
  return src(vec2f(mix(uv.x, 1.0 - uv.x, $h), mix(uv.y, 1.0 - uv.y, $v)));
}`),
];
