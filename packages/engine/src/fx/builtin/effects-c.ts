import { type FxDef } from '../lang';
import { amount, angle, c, cx, cy, effect, f, size, soft, speed } from './helpers';

/** Third batch: stylised looks, overlays and text-friendly effects. All original to Cinevyx. */
export const EFFECTS_C: FxDef[] = [
  effect('red-cyan-3d', 'glitch', 'Red-cyan 3D', 'लाल-नीला 3D', [amount(0.3, 0, 1)], `
fn effect(uv: vec2f) -> vec4f {
  let d: vec2f = vec2f($amount * 0.03, 0.0);
  let l: vec4f = src(uv + d);
  let r: vec4f = src(uv - d);
  return vec4f(luma(l.rgb), luma(r.rgb), luma(r.rgb), max(l.a, r.a));
}`),

  effect('prism', 'glitch', 'Prism', 'प्रिज़्म', [amount(0.4, 0, 1), angle(0)], `
fn effect(uv: vec2f) -> vec4f {
  let a: f32 = radians($angle);
  let d: vec2f = vec2f(cos(a) / $aspect, sin(a)) * $amount * 0.12;
  var acc: vec3f = vec3f(0.0);
  var alpha: f32 = 0.0;
  for (var i: i32 = 0; i < 7; i++) {
    let k: f32 = f32(i) / 6.0;
    let s: vec4f = src(uv + d * (k - 0.5));
    // Each copy carries one band of the spectrum.
    let tint: vec3f = clamp(vec3f(1.5 - abs(k * 4.0 - 1.0), 1.5 - abs(k * 4.0 - 2.0), 1.5 - abs(k * 4.0 - 3.0)), vec3f(0.0), vec3f(1.0));
    acc = acc + s.rgb * tint;
    alpha = max(alpha, s.a);
  }
  return vec4f(min(acc / 2.6, vec3f(alpha)), alpha);
}`),

  effect('ghost-trail', 'stylise', 'Ghost trail', 'छाया निशान', [amount(0.5, 0, 1), angle(0), f('copies', 'Copies', 'प्रतियाँ', 5, 2, 10, 1)], `
fn effect(uv: vec2f) -> vec4f {
  let a: f32 = radians($angle);
  let d: vec2f = vec2f(cos(a) / $aspect, sin(a)) * $amount * 0.06;
  var outc: vec4f = vec4f(0.0);
  let n: f32 = max(2.0, floor($copies));
  // Farthest copy first, the real picture last and on top.
  for (var i: i32 = 9; i >= 0; i--) {
    if (f32(i) < n) {
      let s: vec4f = srcT(uv + d * f32(i)) * (1.0 - f32(i) / n * 0.85);
      outc = s + outc * (1.0 - s.a);
    }
  }
  return outc;
}`),

  effect('speed-lines', 'stylise', 'Speed lines', 'गति रेखाएँ', [amount(0.6, 0, 1), cx(), cy(), size(0.35, 0, 1), speed(8, 0, 30), c('ink', 'Colour', 'रंग', '#ffffff')], `
fn effect(uv: vec2f) -> vec4f {
  let m: vec4f = src(uv);
  let p: vec2f = (uv - vec2f($cx, $cy)) * vec2f($aspect, 1.0);
  let a: f32 = atan2(p.y, p.x);
  let fr: f32 = floor($time * $speed);
  let ray: f32 = hash21(vec2f(floor(a * 60.0), fr));
  let reach: f32 = $size + ray * 0.35;
  let k: f32 = step(0.72, ray) * sstep(reach, reach + 0.25, length(p)) * $amount;
  return vec4f(mix(m.rgb, $ink * m.a, k), m.a);
}`),

  effect('comic', 'stylise', 'Comic print', 'कॉमिक छपाई', [size(0.3, 0.05, 1), f('levels', 'Colours', 'रंग', 4, 2, 8, 1)], `
fn lum(uv: vec2f) -> f32 { return luma(src(uv).rgb); }
fn effect(uv: vec2f) -> vec4f {
  let m: vec4f = src(uv);
  let rgb: vec3f = unpremul(m);
  let n: f32 = max(2.0, floor($levels));
  let flatc: vec3f = floor(rgb * n + vec3f(0.5)) / n;
  // Dots that grow in the darker tones, as in printed comics.
  let g: f32 = mix(200.0, 50.0, $size);
  let q: vec2f = fract(rot(uv * vec2f($aspect, 1.0), 0.6) * g) - vec2f(0.5);
  let dots: f32 = sstep(0.02, -0.02, length(q) - (1.0 - luma(rgb)) * 0.42);
  let px: vec2f = vec2f(1.5) / $res;
  let e: f32 = sstep(0.1, 0.3, abs(lum(uv + vec2f(px.x, 0.0)) - lum(uv - vec2f(px.x, 0.0))) + abs(lum(uv + vec2f(0.0, px.y)) - lum(uv - vec2f(0.0, px.y))));
  return premul(flatc * (1.0 - dots * 0.35) * (1.0 - e), m.a);
}`),

  effect('outline-glow', 'light', 'Outline glow', 'किनारे की चमक', [f('radius', 'Radius', 'फैलाव', 0.02, 0.002, 0.1, 0.001), amount(1, 0, 3), c('tint', 'Colour', 'रंग', '#39f3ff')], `
fn effect(uv: vec2f) -> vec4f {
  // For text, stickers and cut-outs: light spreads outward from the shape's edge.
  let m: vec4f = src(uv);
  var a: f32 = 0.0;
  for (var i: i32 = 0; i < 40; i++) {
    let q: f32 = f32(i) + 0.5;
    let an: f32 = q * 2.39996323;
    a = a + srcT(uv + vec2f(cos(an) / $aspect, sin(an)) * sqrt(q / 40.0) * $radius).a;
  }
  let g: f32 = sat(a / 40.0 * $amount * 1.5);
  return m + vec4f($tint * g, g) * (1.0 - m.a);
}`),

  effect('long-shadow', 'frame', 'Long shadow', 'लंबी छाया', [f('length', 'Length', 'लंबाई', 0.08, 0, 0.4, 0.001), angle(45), c('shade', 'Colour', 'रंग', '#000000'), f('dark', 'Strength', 'असर', 0.7, 0, 1)], `
fn effect(uv: vec2f) -> vec4f {
  let m: vec4f = src(uv);
  let a: f32 = radians($angle);
  let d: vec2f = vec2f(cos(a) / $aspect, sin(a)) * $length;
  var s: f32 = 0.0;
  for (var i: i32 = 1; i <= 32; i++) {
    s = max(s, srcT(uv - d * f32(i) / 32.0).a * (1.0 - f32(i) / 40.0));
  }
  let sh: f32 = s * $dark;
  return m + vec4f($shade * sh, sh) * (1.0 - m.a);
}`),

  effect('neon-sign', 'light', 'Neon sign', 'नियॉन साइन', [c('tube', 'Colour', 'रंग', '#ff3df0'), f('radius', 'Glow', 'चमक', 0.03, 0.005, 0.1, 0.001), f('flicker', 'Flicker', 'झिलमिलाहट', 0.3, 0, 1)], `
fn effect(uv: vec2f) -> vec4f {
  let m: vec4f = src(uv);
  var a: f32 = 0.0;
  for (var i: i32 = 0; i < 40; i++) {
    let q: f32 = f32(i) + 0.5;
    let an: f32 = q * 2.39996323;
    a = a + srcT(uv + vec2f(cos(an) / $aspect, sin(an)) * sqrt(q / 40.0) * $radius).a;
  }
  let fl: f32 = 1.0 - $flicker * 0.6 * step(0.86, hash21(vec2f(floor($time * 14.0), 4.0)));
  let glow: f32 = sat(a / 40.0 * 1.6) * fl;
  // The shape itself becomes a bright tube: almost white in the middle, coloured at the rim.
  let core: vec3f = mix($tube, vec3f(1.0), 0.75) * m.a * fl;
  return vec4f(core + $tube * glow * (1.0 - m.a), max(m.a, glow));
}`),

  effect('gradient-map', 'colour', 'Gradient map', 'ग्रेडिएंट मैप', [c('low', 'Shadows', 'छाया', '#12092e'), c('mid', 'Middle', 'मध्य', '#d93a6e'), c('high', 'Highlights', 'उजाले', '#ffe9a8'), amount(1, 0, 1)], `
fn effect(uv: vec2f) -> vec4f {
  let m: vec4f = src(uv);
  let rgb: vec3f = unpremul(m);
  let l: f32 = luma(rgb);
  let g: vec3f = mix(mix($low, $mid, sat(l * 2.0)), $high, sat(l * 2.0 - 1.0));
  return premul(mix(rgb, g, $amount), m.a);
}`),

  effect('hologram', 'glitch', 'Hologram', 'होलोग्राम', [amount(0.7, 0, 1), c('tint', 'Colour', 'रंग', '#39d8ff'), speed(1, 0, 5)], `
fn effect(uv: vec2f) -> vec4f {
  let t: f32 = $time * $speed;
  let jit: f32 = (hash21(vec2f(floor(uv.y * 80.0), floor(t * 12.0))) - 0.5) * 0.012 * $amount * step(0.8, hash21(vec2f(floor(t * 6.0), 1.0)));
  let m: vec4f = src(vec2f(uv.x + jit, uv.y));
  let l: f32 = luma(unpremul(m));
  let lines: f32 = 0.75 + 0.25 * sin((uv.y + t * 0.05) * $res.y * 1.2);
  let sweep: f32 = sstep(0.06, 0.0, abs(fract(uv.y - t * 0.2) - 0.5)) * 0.35;
  let rgb: vec3f = mix(unpremul(m), $tint * (l * 1.3 + 0.1), $amount) * lines + $tint * sweep * $amount;
  let a: f32 = m.a * mix(1.0, 0.72 + 0.1 * sin(t * 9.0), $amount);
  return premul(rgb, a);
}`),

  effect('code-rain', 'weather', 'Code rain', 'कोड वर्षा', [amount(0.6, 0, 1), speed(1, 0.1, 4), size(0.4, 0.1, 1), c('tint', 'Colour', 'रंग', '#37ff7a')], `
fn effect(uv: vec2f) -> vec4f {
  let m: vec4f = src(uv);
  let n: f32 = mix(90.0, 24.0, $size);
  let g: vec2f = vec2f(n * $aspect, n);
  let cellp: vec2f = floor(uv * g);
  let colSpeed: f32 = 0.4 + hash21(vec2f(cellp.x, 7.0)) * 1.2;
  let head: f32 = fract(hash21(vec2f(cellp.x, 3.0)) + $time * $speed * colSpeed * 0.25);
  let dist: f32 = fract(head - uv.y);
  let trail: f32 = pow(1.0 - dist, 6.0);
  // Each cell shows a changing blocky glyph: a few of its sub-squares are lit.
  let sub: vec2f = floor(fract(uv * g) * vec2f(3.0, 4.0));
  let glyph: f32 = step(0.45, hash21(cellp * 3.7 + sub + vec2f(floor($time * 6.0 * hash21(cellp)))));
  let k: f32 = trail * glyph * $amount;
  return vec4f(min(m.rgb * (1.0 - 0.5 * $amount) + mix($tint, vec3f(1.0), sstep(0.9, 1.0, trail)) * k * m.a, vec3f(m.a)), m.a);
}`),

  effect('paused-tape', 'retro', 'Paused tape', 'रुका हुआ टेप', [amount(0.6, 0, 1)], `
fn effect(uv: vec2f) -> vec4f {
  let fr: f32 = floor($time * 30.0);
  // A torn band near the bottom jumps about, as on a paused video tape.
  let band: f32 = 0.82 + hash21(vec2f(fr, 2.0)) * 0.1;
  let inBand: f32 = sstep(band, band + 0.01, uv.y) * sstep(band + 0.08, band + 0.07, uv.y);
  let dx: f32 = (hash21(vec2f(floor(uv.y * 200.0), fr)) - 0.5) * 0.2 * inBand * $amount + sin(uv.y * 40.0 + fr) * 0.002 * $amount;
  let m: vec4f = src(vec2f(fract(uv.x + dx), uv.y + (hash21(vec2f(fr, 9.0)) - 0.5) * 0.004 * $amount));
  let n: f32 = hash21(uv * $res + vec2f(fr * 3.0));
  return vec4f(mix(m.rgb, vec3f(n * m.a), inBand * 0.6 * $amount), m.a);
}`),

  effect('static', 'retro', 'TV static', 'टीवी स्टैटिक', [amount(0.4, 0, 1), size(0.2, 0, 1)], `
fn effect(uv: vec2f) -> vec4f {
  let m: vec4f = src(uv);
  let g: vec2f = floor(uv * $res / mix(1.0, 6.0, $size));
  let n: f32 = hash21(g + vec2f(floor($time * 30.0) * 17.0, floor($time * 30.0) * 5.0));
  return vec4f(mix(m.rgb, vec3f(n * m.a), $amount), m.a);
}`),

  effect('stage-lights', 'light', 'Stage lights', 'मंच की रोशनी', [amount(0.6, 0, 1.5), speed(1, 0, 5), size(0.35, 0.05, 1)], `
fn effect(uv: vec2f) -> vec4f {
  let m: vec4f = src(uv);
  let p: vec2f = uv * vec2f($aspect, 1.0);
  var add: vec3f = vec3f(0.0);
  for (var i: i32 = 0; i < 5; i++) {
    let k: f32 = f32(i);
    let ctr: vec2f = vec2f((0.5 + 0.45 * sin($time * $speed * (0.5 + k * 0.17) + k * 2.1)) * $aspect, 0.5 + 0.4 * cos($time * $speed * (0.4 + k * 0.13) + k * 1.3));
    let hue: vec3f = hsv2rgb(vec3f(fract(k * 0.21 + $time * $speed * 0.05), 0.85, 1.0));
    add = add + hue * sstep($size, 0.0, distance(p, ctr));
  }
  let lit: vec3f = clamp(add * $amount * 0.6, vec3f(0.0), vec3f(1.0));
  return vec4f(vec3f(m.a) - (vec3f(m.a) - m.rgb) * (vec3f(1.0) - lit), m.a);
}`),

  effect('confetti', 'weather', 'Confetti', 'कंफ़ेटी', [amount(0.6, 0, 1), speed(1, 0.1, 4), size(0.4, 0.1, 1)], `
fn effect(uv: vec2f) -> vec4f {
  let m: vec4f = src(uv);
  var outc: vec4f = m;
  for (var i: i32 = 0; i < 3; i++) {
    let layer: f32 = f32(i);
    let n: f32 = 9.0 + layer * 5.0;
    let p: vec2f = uv * vec2f($aspect, 1.0) * n + vec2f(sin($time * 1.3 + layer * 2.0) * 0.3, -$time * $speed * (1.2 + layer * 0.5));
    let id: vec2f = floor(p);
    if (hash21(id + vec2f(layer * 5.0, 1.0)) > 1.0 - $amount * 0.7) {
      let o: vec2f = hash22(id + vec2f(layer)) * 0.6 + vec2f(0.2);
      // Each piece is a small rectangle that tumbles as it falls.
      let q: vec2f = rot(fract(p) - o, $time * (2.0 + hash21(id) * 4.0) + hash21(id) * 6.0);
      let w: f32 = 0.16 * $size * (0.4 + 0.6 * abs(cos($time * 3.0 + hash21(id) * 9.0)));
      let k: f32 = step(abs(q.x), w) * step(abs(q.y), 0.09 * $size);
      let col: vec3f = hsv2rgb(vec3f(hash21(id + vec2f(9.0)), 0.8, 1.0));
      outc = mix(outc, vec4f(col, 1.0), k);
    }
  }
  return outc;
}`),

  effect('bubbles', 'weather', 'Bubbles', 'बुलबुले', [amount(0.6, 0, 1), speed(1, 0.1, 4), size(0.5, 0.1, 1)], `
fn effect(uv: vec2f) -> vec4f {
  let m: vec4f = src(uv);
  var add: f32 = 0.0;
  for (var i: i32 = 0; i < 3; i++) {
    let layer: f32 = f32(i);
    let n: f32 = 4.0 + layer * 3.0;
    let p: vec2f = uv * vec2f($aspect, 1.0) * n + vec2f(sin($time * 0.8 + layer * 3.0) * 0.25, $time * $speed * (0.3 + layer * 0.15));
    let id: vec2f = floor(p);
    let o: vec2f = hash22(id + vec2f(layer * 3.0)) * 0.5 + vec2f(0.25);
    let r: f32 = (0.12 + hash21(id) * 0.16) * $size;
    let d: f32 = length(fract(p) - o);
    let rim: f32 = sstep(r, r * 0.86, d) * sstep(r * 0.62, r * 0.9, d);
    let shine: f32 = sstep(r * 0.3, 0.0, length(fract(p) - o + vec2f(r * 0.4, r * 0.4)));
    add = add + (rim * 0.6 + shine * 0.8) * step(1.0 - $amount * 0.8, hash21(id + vec2f(2.0, layer)));
  }
  return vec4f(min(m.rgb + vec3f(add) * m.a, vec3f(m.a)), m.a);
}`),

  effect('lens-drops', 'distort', 'Drops on the lens', 'लेंस पर बूँदें', [amount(0.6, 0, 1), size(0.4, 0.1, 1)], `
fn effect(uv: vec2f) -> vec4f {
  let n: f32 = mix(22.0, 6.0, $size);
  let p: vec2f = uv * vec2f($aspect, 1.0) * n;
  let id: vec2f = floor(p);
  let o: vec2f = hash22(id) * 0.5 + vec2f(0.25);
  let r: f32 = 0.12 + hash21(id + vec2f(5.0)) * 0.2;
  let q: vec2f = fract(p) - o;
  let d: f32 = length(q);
  let on: f32 = step(1.0 - $amount * 0.7, hash21(id + vec2f(3.0))) * sstep(r, r * 0.8, d);
  // Inside a drop the picture is seen upside down and magnified, as through a small lens.
  let bent: vec2f = uv - q / n / vec2f($aspect, 1.0) * 2.4 * on;
  let m: vec4f = src(bent);
  let rim: f32 = sstep(r * 0.6, r, d) * on;
  return vec4f(m.rgb * (1.0 - rim * 0.35) + vec3f(sstep(r * 0.25, 0.0, length(q + vec2f(r * 0.35))) * on * 0.35) * m.a, m.a);
}`),

  effect('aged-photo', 'retro', 'Aged photo', 'पुरानी तस्वीर', [amount(0.8, 0, 1), f('wear', 'Wear', 'घिसावट', 0.5, 0, 1)], `
fn effect(uv: vec2f) -> vec4f {
  let m: vec4f = src(uv);
  let rgb: vec3f = unpremul(m);
  let l: f32 = luma(rgb);
  var tone: vec3f = mix(rgb, mix(vec3f(0.24, 0.15, 0.08), vec3f(1.0, 0.93, 0.78), l), $amount);
  // Stains, a crease and darkened edges.
  let stain: f32 = sstep(0.55, 0.85, fbm(uv * vec2f($aspect, 1.0) * 3.0));
  tone = tone * (1.0 - stain * 0.25 * $wear);
  let crease: f32 = sstep(0.004, 0.0, abs(uv.x - 0.52 + (noise(vec2f(uv.y * 6.0, 1.0)) - 0.5) * 0.02));
  tone = tone + vec3f(crease * 0.25 * $wear);
  let e: vec2f = smoothstep(vec2f(0.0), vec2f(0.12), uv) * smoothstep(vec2f(0.0), vec2f(0.12), vec2f(1.0) - uv);
  tone = tone * mix(1.0, 0.45 + 0.55 * e.x * e.y, $amount);
  return premul(tone, m.a);
}`),

  effect('instant-photo', 'frame', 'Instant photo', 'इंस्टेंट फ़ोटो', [f('edge', 'Border', 'बॉर्डर', 0.05, 0.01, 0.15, 0.001), f('foot', 'Bottom strip', 'नीचे की पट्टी', 0.16, 0.02, 0.35, 0.001), c('paper', 'Paper', 'काग़ज़', '#f6f3ea'), angle(0)], `
fn effect(uv: vec2f) -> vec4f {
  let p: vec2f = rot((uv - vec2f(0.5)) * vec2f($aspect, 1.0), radians(-$angle));
  let hs: vec2f = vec2f($aspect, 1.0) * 0.5 * 0.92;
  let card: f32 = step(abs(p.x), hs.x) * step(abs(p.y), hs.y);
  // The picture sits in a window inside the card, above a wider strip at the bottom.
  let lo: vec2f = vec2f(-hs.x + $edge, -hs.y + $edge);
  let hi: vec2f = vec2f(hs.x - $edge, hs.y - $foot);
  let q: vec2f = (p - lo) / (hi - lo);
  let inWin: f32 = inside(q);
  let pic: vec4f = src(q);
  let paperc: vec4f = vec4f($paper * (0.97 + 0.03 * hash21(uv * $res)), 1.0);
  return mix(paperc, mix(paperc, pic, pic.a), inWin) * card;
}`),

  effect('tunnel', 'distort', 'Tunnel', 'सुरंग', [f('layers', 'Layers', 'परतें', 5, 2, 10, 1), f('shrink', 'Step', 'अंतर', 0.72, 0.4, 0.95), speed(0, -2, 2)], `
fn effect(uv: vec2f) -> vec4f {
  // The picture repeated inside itself, each copy smaller than the last.
  let n: f32 = max(2.0, floor($layers));
  let ph: f32 = fract($time * $speed * 0.25);
  var outc: vec4f = vec4f(0.0);
  // Largest first, so each smaller copy is drawn over the one before.
  for (var i: i32 = 0; i < 10; i++) {
    if (f32(i) < n) {
      let s: f32 = pow($shrink, f32(i) + ph);
      let q: vec2f = (uv - vec2f(0.5)) / s + vec2f(0.5);
      let m: vec4f = srcT(q) * (1.0 - f32(i) / n * 0.5);
      outc = outc * (1.0 - m.a) + m;
    }
  }
  return outc;
}`),

  effect('liquid', 'distort', 'Liquid', 'तरल', [amount(0.4, 0, 1), size(0.5, 0.05, 1), speed(0.6, 0, 4)], `
fn effect(uv: vec2f) -> vec4f {
  let s: f32 = mix(9.0, 1.5, $size);
  let t: f32 = $time * $speed;
  let p: vec2f = uv * vec2f($aspect, 1.0) * s;
  let d: vec2f = vec2f(fbm(p + vec2f(t * 0.3, 0.0)), fbm(p + vec2f(5.2, t * 0.3 + 1.7))) - vec2f(0.47);
  return srcT(uv + d * $amount * 0.25);
}`),

  effect('channel-wave', 'glitch', 'Colour waves', 'रंग लहरें', [amount(0.4, 0, 1), f('count', 'Waves', 'लहरें', 6, 1, 30), speed(1, -5, 5)], `
fn effect(uv: vec2f) -> vec4f {
  let t: f32 = $time * $speed * 3.0;
  let k: f32 = $amount * 0.03;
  let m: vec4f = src(uv + vec2f(sin(uv.y * $count * 6.28318 + t + 2.1) * k, 0.0));
  let r: vec4f = src(uv + vec2f(sin(uv.y * $count * 6.28318 + t) * k, 0.0));
  let bl: vec4f = src(uv + vec2f(sin(uv.y * $count * 6.28318 + t + 4.2) * k, 0.0));
  return vec4f(r.r, m.g, bl.b, max(m.a, max(r.a, bl.a)));
}`),

  effect('focus-pull', 'blur', 'Soft surround', 'धुंधला घेरा', [cx(), cy(), size(0.3, 0.02, 1), soft(0.3, 0.02, 1), f('radius', 'Blur', 'धुंधलापन', 0.03, 0, 0.1, 0.001)], `
fn effect(uv: vec2f) -> vec4f {
  // Sharp inside a circle, blurred around it: draws the eye to one spot.
  let d: f32 = length((uv - vec2f($cx, $cy)) * vec2f($aspect, 1.0));
  let r: f32 = $radius * sstep($size, $size + $soft, d);
  var acc: vec4f = vec4f(0.0);
  for (var i: i32 = 0; i < 40; i++) {
    let q: f32 = f32(i) + 0.5;
    let a: f32 = q * 2.39996323;
    acc = acc + src(uv + vec2f(cos(a) / $aspect, sin(a)) * sqrt(q / 40.0) * r);
  }
  return acc / 40.0;
}`),

  effect('blur-fill', 'frame', 'Blurred background fill', 'धुंधला पृष्ठभूमि भराव', [f('zoom', 'Picture size', 'तस्वीर का आकार', 0.6, 0.2, 1), f('radius', 'Blur', 'धुंधलापन', 0.05, 0, 0.12, 0.001), f('dim', 'Darken', 'गहरा करें', 0.35, 0, 1)], `
fn effect(uv: vec2f) -> vec4f {
  // The picture shown smaller over a blurred, enlarged copy of itself: fills a frame of another shape.
  var acc: vec4f = vec4f(0.0);
  for (var i: i32 = 0; i < 40; i++) {
    let q: f32 = f32(i) + 0.5;
    let a: f32 = q * 2.39996323;
    acc = acc + src(uv + vec2f(cos(a) / $aspect, sin(a)) * sqrt(q / 40.0) * $radius);
  }
  let back: vec4f = acc / 40.0 * (1.0 - $dim);
  let q2: vec2f = (uv - vec2f(0.5)) / $zoom + vec2f(0.5);
  let front: vec4f = srcT(q2);
  return vec4f(front.rgb + back.rgb * (1.0 - front.a), max(front.a, acc.a / 40.0));
}`),
];
