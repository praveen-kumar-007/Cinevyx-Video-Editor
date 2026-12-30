import { type FxDef } from '../lang';
import { amount, angle, b, c, cx, cy, effect, f, size, soft, speed } from './helpers';

/** Retro, glitch, distortion, weather, colour, frame, keying and mask effects. All original to Cinevyx. */
export const EFFECTS_B: FxDef[] = [
  // ---------------------------------------------------------------- retro
  effect('tape', 'retro', 'Video tape', 'वीडियो टेप', [amount(0.6, 0, 1), f('wobble', 'Wobble', 'डगमगाहट', 0.4, 0, 1), f('noise', 'Noise', 'शोर', 0.4, 0, 1)], `
fn effect(uv: vec2f) -> vec4f {
  let t: f32 = $time;
  // Slow horizontal wobble plus a tracking band that rolls down the picture.
  let line: f32 = floor(uv.y * 240.0);
  let wob: f32 = (noise(vec2f(line * 0.07, t * 3.0)) - 0.5) * 0.006 * $wobble;
  let band: f32 = sstep(0.03, 0.0, abs(fract(uv.y - t * 0.13) - 0.5) - 0.46) * 0.02 * $wobble;
  let u2: vec2f = vec2f(uv.x + wob + band, uv.y);
  let sh: f32 = 0.004 * $amount;
  let m: vec4f = src(u2);
  var rgb: vec3f = vec3f(src(u2 + vec2f(sh, 0.0)).r, m.g, src(u2 - vec2f(sh, 0.0)).b);
  // Bleed colour sideways, keep brightness sharp.
  let soft2: vec3f = (src(u2 + vec2f(0.006, 0.0)).rgb + src(u2 - vec2f(0.006, 0.0)).rgb) * 0.5;
  rgb = mix(rgb, vec3f(luma(rgb)) + (soft2 - vec3f(luma(soft2))), 0.6 * $amount);
  rgb = rgb * (1.0 - 0.12 * $amount * step(0.5, fract(uv.y * $res.y * 0.5)));
  rgb = rgb + vec3f(hash21(vec2f(uv.x * 400.0, line + t * 60.0)) - 0.5) * 0.18 * $noise;
  return vec4f(clamp(rgb, vec3f(0.0), vec3f(m.a)), m.a);
}`),

  effect('tube-tv', 'retro', 'Tube TV', 'पुराना टीवी', [f('curve', 'Curve', 'गोलाई', 0.25, 0, 1), f('lines', 'Scan lines', 'स्कैन रेखाएँ', 0.5, 0, 1), f('glass', 'Colour mask', 'रंग जाली', 0.4, 0, 1)], `
fn effect(uv: vec2f) -> vec4f {
  var p: vec2f = uv * 2.0 - vec2f(1.0);
  p = p * (vec2f(1.0) + vec2f(p.y * p.y, p.x * p.x) * $curve * 0.25);
  let q: vec2f = p * 0.5 + vec2f(0.5);
  let m: vec4f = srcT(q);
  var rgb: vec3f = m.rgb;
  rgb = rgb * (1.0 - $lines * 0.45 * (0.5 + 0.5 * sin(q.y * $res.y * 3.14159)));
  let tri: f32 = fmod(floor(q.x * $res.x), 3.0);
  var maskc: vec3f = vec3f(1.0, 0.75, 0.75);
  if (tri > 0.5) { maskc = vec3f(0.75, 1.0, 0.75); }
  if (tri > 1.5) { maskc = vec3f(0.75, 0.75, 1.0); }
  rgb = rgb * mix(vec3f(1.0), maskc * 1.2, $glass);
  let vig: f32 = sat(1.0 - dot(p, p) * 0.18);
  return vec4f(clamp(rgb * vig, vec3f(0.0), vec3f(1.0)), max(m.a, 1.0 - inside(q)) * inside(uv));
}`),

  effect('film-grain', 'retro', 'Film grain', 'फ़िल्म ग्रेन', [amount(0.35, 0, 1), size(0.3, 0, 1), b('mono', 'Black and white grain', 'सादा ग्रेन', true)], `
fn effect(uv: vec2f) -> vec4f {
  let m: vec4f = src(uv);
  let g: vec2f = uv * $res / mix(1.0, 4.0, $size);
  let fr: f32 = floor($time * 24.0);
  let n1: f32 = hash21(floor(g) + vec2f(fr * 7.3, fr * 3.1)) - 0.5;
  let n3: vec3f = vec3f(n1, hash21(floor(g) + vec2f(fr * 1.7, fr * 9.1)) - 0.5, hash21(floor(g) + vec2f(fr * 5.9, fr * 2.3)) - 0.5);
  let l: f32 = luma(unpremul(m));
  // Grain shows most in the mid-tones, as on real film.
  let w: f32 = (1.0 - abs(l * 2.0 - 1.0) * 0.6) * $amount * 0.5;
  return vec4f(clamp(m.rgb + mix(n3, vec3f(n1), $mono) * w * m.a, vec3f(0.0), vec3f(m.a)), m.a);
}`),

  effect('old-film', 'retro', 'Old film', 'पुरानी फ़िल्म', [amount(0.8, 0, 1), f('scratches', 'Scratches', 'खरोंचें', 0.5, 0, 1), f('flicker', 'Flicker', 'झिलमिलाहट', 0.4, 0, 1)], `
fn effect(uv: vec2f) -> vec4f {
  let fr: f32 = floor($time * 18.0);
  let jit: vec2f = (hash22(vec2f(fr, 1.0)) - vec2f(0.5)) * 0.004 * $amount;
  let m: vec4f = src(uv + jit);
  let l: f32 = luma(unpremul(m));
  var rgb: vec3f = mix(unpremul(m), vec3f(l) * vec3f(1.08, 0.94, 0.74), $amount);
  rgb = rgb * (1.0 - $flicker * 0.25 * (hash21(vec2f(fr, 7.0)) - 0.3));
  // Vertical scratches that jump every frame, and a few dust specks.
  let sx: f32 = hash21(vec2f(fr, 3.0));
  let scr: f32 = sstep(0.0015, 0.0, abs(uv.x - sx)) * step(0.6, hash21(vec2f(fr, 5.0)));
  let dust: f32 = step(0.9985, hash21(floor(uv * vec2f(160.0 * $aspect, 160.0)) + vec2f(fr)));
  rgb = rgb + vec3f(scr * 0.5 - dust * 0.6) * $scratches;
  let d: f32 = length(uv - vec2f(0.5));
  rgb = rgb * (1.0 - sstep(0.35, 0.8, d) * 0.6 * $amount);
  return premul(rgb, m.a);
}`),

  effect('home-movie', 'retro', 'Home movie', 'घरेलू फ़िल्म', [amount(0.7, 0, 1), f('weave', 'Gate weave', 'हिलना', 0.5, 0, 1)], `
fn effect(uv: vec2f) -> vec4f {
  let t: f32 = $time;
  let w: vec2f = vec2f(noise(vec2f(t * 5.0, 0.0)) - 0.5, noise(vec2f(0.0, t * 6.0)) - 0.5) * 0.008 * $weave;
  let m: vec4f = srcT((uv - vec2f(0.5)) * 1.03 + vec2f(0.5) + w);
  var rgb: vec3f = unpremul(m);
  // Warm highlights, lifted greenish shadows, soft contrast.
  rgb = mix(rgb, rgb * vec3f(1.12, 1.0, 0.82) + vec3f(0.03, 0.05, 0.02), $amount);
  rgb = mix(vec3f(0.5), rgb, 1.0 - 0.12 * $amount);
  let edge: vec2f = smoothstep(vec2f(0.0), vec2f(0.06), uv) * smoothstep(vec2f(0.0), vec2f(0.06), vec2f(1.0) - uv);
  rgb = rgb * mix(1.0, edge.x * edge.y, 0.8 * $amount);
  rgb = rgb + vec3f(hash21(uv * $res * 0.5 + vec2f(floor(t * 18.0))) - 0.5) * 0.1 * $amount;
  return premul(rgb, m.a);
}`),

  effect('scan-lines', 'retro', 'Scan lines', 'स्कैन रेखाएँ', [amount(0.4, 0, 1), f('count', 'Lines', 'रेखाएँ', 240, 40, 1080, 1), speed(0, -4, 4)], `
fn effect(uv: vec2f) -> vec4f {
  let m: vec4f = src(uv);
  let k: f32 = 0.5 + 0.5 * sin((uv.y + $time * $speed * 0.02) * $count * 6.28318);
  return vec4f(m.rgb * (1.0 - $amount * k), m.a);
}`),

  effect('game-screen', 'retro', 'Handheld game', 'गेम स्क्रीन', [size(0.4, 0.05, 1), c('dark', 'Darkest', 'सबसे गहरा', '#0f380f'), c('light', 'Lightest', 'सबसे हल्का', '#9bbc0f')], `
fn effect(uv: vec2f) -> vec4f {
  let n: f32 = mix(240.0, 48.0, $size);
  let g: vec2f = vec2f(n * $aspect, n);
  let cuv: vec2f = (floor(uv * g) + vec2f(0.5)) / g;
  let m: vec4f = src(cuv);
  let l: f32 = floor(luma(unpremul(m)) * 3.999) / 3.0;
  let cellp: vec2f = abs(fract(uv * g) - vec2f(0.5));
  let grid: f32 = 1.0 - 0.25 * step(0.42, max(cellp.x, cellp.y));
  return premul(mix($dark, $light, l) * grid, src(uv).a);
}`),

  // ---------------------------------------------------------------- glitch
  effect('colour-split', 'glitch', 'Colour split', 'रंग विभाजन', [amount(0.3, 0, 1), angle(0), f('jitter', 'Jitter', 'कंपन', 0.5, 0, 1)], `
fn effect(uv: vec2f) -> vec4f {
  let a: f32 = radians($angle);
  let j: f32 = 1.0 + (hash21(vec2f(floor($time * 20.0), 2.0)) - 0.5) * 2.0 * $jitter;
  let d: vec2f = vec2f(cos(a) / $aspect, sin(a)) * $amount * 0.04 * j;
  let m: vec4f = src(uv);
  let r: vec4f = src(uv + d);
  let bl: vec4f = src(uv - d);
  return vec4f(r.r, m.g, bl.b, max(m.a, max(r.a, bl.a)));
}`),

  effect('block-glitch', 'glitch', 'Block glitch', 'ब्लॉक ग्लिच', [amount(0.5, 0, 1), size(0.4, 0.05, 1), speed(8, 1, 30)], `
fn effect(uv: vec2f) -> vec4f {
  let fr: f32 = floor($time * $speed);
  let n: f32 = mix(40.0, 5.0, $size);
  let cellp: vec2f = floor(uv * vec2f(n * 0.5, n));
  let r: f32 = hash21(cellp + vec2f(fr * 1.3, fr * 0.7));
  var off: vec2f = vec2f(0.0);
  if (r < $amount * 0.35) { off = vec2f((hash21(cellp + vec2f(fr)) - 0.5) * 0.25 * $amount, 0.0); }
  let m: vec4f = src(uv + off);
  // Displaced blocks also lose a colour channel now and then.
  let drop: f32 = step(r, $amount * 0.12);
  return vec4f(m.r, mix(m.g, src(uv + off * 1.5).g * 0.4, drop), m.b, m.a);
}`),

  effect('line-tear', 'glitch', 'Line tear', 'रेखा फटना', [amount(0.4, 0, 1), speed(10, 1, 30)], `
fn effect(uv: vec2f) -> vec4f {
  let fr: f32 = floor($time * $speed);
  let line: f32 = floor(uv.y * 90.0);
  let r: f32 = hash21(vec2f(line, fr));
  let big: f32 = step(0.92 - $amount * 0.4, hash21(vec2f(floor(uv.y * 9.0), fr)));
  let dx: f32 = (r - 0.5) * 0.02 * $amount + big * (hash21(vec2f(fr, line * 0.1)) - 0.5) * 0.3 * $amount;
  return src(vec2f(fract(uv.x + dx), uv.y));
}`),

  effect('data-streaks', 'glitch', 'Data streaks', 'डेटा धारियाँ', [amount(0.5, 0, 1), f('cut', 'Starts above', 'इससे ऊपर शुरू', 0.6, 0, 1), speed(6, 0, 30)], `
fn effect(uv: vec2f) -> vec4f {
  // Bright pixels smear downward in columns: a cheap stand-in for pixel sorting.
  let fr: f32 = floor($time * $speed);
  let col: f32 = floor(uv.x * $res.x / 3.0);
  let len: f32 = hash21(vec2f(col, fr)) * 0.35 * $amount;
  var outc: vec4f = src(uv);
  for (var i: i32 = 1; i < 24; i++) {
    let s: vec4f = src(vec2f(uv.x, uv.y - len * f32(i) / 24.0));
    if (luma(s.rgb) > $cut && luma(s.rgb) > luma(outc.rgb)) { outc = s; }
  }
  return outc;
}`),

  effect('signal-loss', 'glitch', 'Signal loss', 'सिग्नल टूटना', [amount(0.5, 0, 1), speed(4, 0.5, 20)], `
fn effect(uv: vec2f) -> vec4f {
  let fr: f32 = floor($time * $speed);
  let k: f32 = step(1.0 - $amount * 0.6, hash21(vec2f(fr, 11.0)));
  let roll: f32 = k * hash21(vec2f(fr, 13.0));
  let q: vec2f = vec2f(uv.x, fract(uv.y + roll));
  let m: vec4f = src(q);
  let snow: f32 = hash21(uv * $res + vec2f(fr * 17.0, fr * 31.0));
  let l: f32 = luma(m.rgb);
  return vec4f(mix(m.rgb, mix(vec3f(l), vec3f(snow * m.a), 0.5), k * 0.8), m.a);
}`),

  effect('lens-fringe', 'glitch', 'Lens fringe', 'लेंस किनारा रंग', [amount(0.4, 0, 2)], `
fn effect(uv: vec2f) -> vec4f {
  let d: vec2f = uv - vec2f(0.5);
  let k: f32 = dot(d, d) * $amount * 0.08;
  let m: vec4f = src(uv);
  return vec4f(src(uv + d * k).r, m.g, src(uv - d * k).b, m.a);
}`),

  // ---------------------------------------------------------------- distort
  effect('wave', 'distort', 'Wave', 'लहर', [amount(0.3, 0, 1), f('count', 'Waves', 'लहरें', 4, 0.5, 30, 0.1), speed(1, -5, 5), b('vertical', 'Up and down', 'ऊपर नीचे', false)], `
fn effect(uv: vec2f) -> vec4f {
  let t: f32 = $time * $speed;
  let dx: f32 = sin(uv.y * $count * 6.28318 + t * 3.0) * $amount * 0.06;
  let dy: f32 = sin(uv.x * $count * 6.28318 + t * 3.0) * $amount * 0.06;
  return srcT(uv + vec2f(dx * (1.0 - $vertical), dy * $vertical));
}`),

  effect('ripple', 'distort', 'Ripple', 'तरंग', [amount(0.4, 0, 1), f('count', 'Rings', 'छल्ले', 10, 1, 40, 0.5), speed(1.5, -6, 6), cx(), cy()], `
fn effect(uv: vec2f) -> vec4f {
  let p: vec2f = (uv - vec2f($cx, $cy)) * vec2f($aspect, 1.0);
  let d: f32 = length(p);
  let k: f32 = sin(d * $count * 6.28318 - $time * $speed * 4.0) * $amount * 0.03 / (1.0 + d * 3.0);
  return srcT(uv + normalize(p + vec2f(0.00001)) * k / vec2f($aspect, 1.0));
}`),

  effect('swirl', 'distort', 'Swirl', 'भँवर', [f('turn', 'Turn', 'घुमाव', 1.5, -8, 8), size(0.5, 0.05, 1.5), cx(), cy()], `
fn effect(uv: vec2f) -> vec4f {
  let ctr: vec2f = vec2f($cx, $cy);
  let p: vec2f = (uv - ctr) * vec2f($aspect, 1.0);
  let k: f32 = sat(1.0 - length(p) / $size);
  return srcT(ctr + rot(p, $turn * k * k) / vec2f($aspect, 1.0));
}`),

  effect('bulge', 'distort', 'Bulge and pinch', 'उभार और चुटकी', [amount(0.5, -1, 1), size(0.5, 0.05, 1.5), cx(), cy()], `
fn effect(uv: vec2f) -> vec4f {
  let ctr: vec2f = vec2f($cx, $cy);
  let p: vec2f = (uv - ctr) * vec2f($aspect, 1.0);
  let r: f32 = length(p) / $size;
  var k: f32 = 1.0;
  if (r < 1.0) { k = mix(1.0, pow(max(r, 0.0001), $amount * 0.9), 1.0 - r * r); }
  return srcT(ctr + p * k / vec2f($aspect, 1.0));
}`),

  effect('fisheye', 'distort', 'Fisheye', 'फ़िशआई', [amount(0.5, -1, 1)], `
fn effect(uv: vec2f) -> vec4f {
  let p: vec2f = (uv - vec2f(0.5)) * 2.0;
  let r2: f32 = dot(p * vec2f($aspect, 1.0), p * vec2f($aspect, 1.0)) / ($aspect * $aspect + 1.0);
  let k: f32 = 1.0 + $amount * 0.9 * r2;
  return srcT(p * k / (1.0 + max($amount, 0.0) * 0.9) * 0.5 + vec2f(0.5));
}`),

  effect('kaleidoscope', 'distort', 'Kaleidoscope', 'बहुरूपदर्शक', [f('slices', 'Slices', 'टुकड़े', 6, 2, 24, 1), angle(0), speed(0, -3, 3)], `
fn effect(uv: vec2f) -> vec4f {
  let p: vec2f = (uv - vec2f(0.5)) * vec2f($aspect, 1.0);
  let seg: f32 = 6.28318 / max(2.0, floor($slices));
  var a: f32 = atan2(p.y, p.x) + radians($angle) + $time * $speed * 0.5;
  a = fmod(a, seg);
  a = abs(a - seg * 0.5);
  let q: vec2f = vec2f(cos(a), sin(a)) * length(p);
  // Reflect coordinates that leave the picture so the pattern never shows an edge.
  let w: vec2f = q / vec2f($aspect, 1.0) + vec2f(0.5);
  return src(vec2f(1.0) - abs(vec2f(1.0) - vec2f(fmod(w.x, 2.0), fmod(w.y, 2.0))));
}`),

  effect('mirror', 'distort', 'Mirror', 'दर्पण', [b('h', 'Left and right', 'बाएँ और दाएँ', true), b('v', 'Top and bottom', 'ऊपर और नीचे', false), f('line', 'Mirror line', 'दर्पण रेखा', 0.5, 0.05, 0.95)], `
fn effect(uv: vec2f) -> vec4f {
  var q: vec2f = uv;
  if ($h > 0.5 && q.x > $line) { q = vec2f($line - (q.x - $line), q.y); }
  if ($v > 0.5 && q.y > $line) { q = vec2f(q.x, $line - (q.y - $line)); }
  return srcT(q);
}`),

  effect('tile', 'distort', 'Tile', 'टाइल', [f('count', 'Tiles', 'टाइलें', 3, 1, 12, 1), b('flip', 'Flip every other', 'एक छोड़कर पलटें', false)], `
fn effect(uv: vec2f) -> vec4f {
  let n: f32 = max(1.0, floor($count));
  let p: vec2f = uv * n;
  var q: vec2f = fract(p);
  let odd: vec2f = vec2f(fmod(floor(p.x), 2.0), fmod(floor(p.y), 2.0));
  if ($flip > 0.5) { q = mix(q, vec2f(1.0) - q, odd); }
  return src(q);
}`),

  effect('camera-shake', 'distort', 'Camera shake', 'कैमरा कंपन', [amount(0.4, 0, 1), speed(3, 0.2, 12), f('twist', 'Twist', 'मरोड़', 0.3, 0, 1)], `
fn effect(uv: vec2f) -> vec4f {
  let t: f32 = $time * $speed;
  let o: vec2f = vec2f(noise(vec2f(t, 3.7)) - 0.5, noise(vec2f(8.1, t)) - 0.5) * 0.06 * $amount;
  let a: f32 = (noise(vec2f(t * 0.8, 21.0)) - 0.5) * 0.08 * $twist * $amount;
  // Zoom in a little so the moving edges never show.
  let p: vec2f = rot((uv - vec2f(0.5)) * vec2f($aspect, 1.0), a) / vec2f($aspect, 1.0) / (1.0 + 0.14 * $amount);
  return src(p + vec2f(0.5) + o);
}`),

  effect('pulse-zoom', 'distort', 'Pulse zoom', 'धड़कता ज़ूम', [amount(0.3, 0, 1), speed(2, 0.2, 8)], `
fn effect(uv: vec2f) -> vec4f {
  let ph: f32 = fract($time * $speed);
  let k: f32 = 1.0 + $amount * 0.2 * exp(-ph * 6.0);
  return src((uv - vec2f(0.5)) / k + vec2f(0.5));
}`),

  effect('heat-haze', 'distort', 'Heat haze', 'गर्मी की लहर', [amount(0.4, 0, 1), size(0.4, 0.05, 1), speed(1, 0, 5)], `
fn effect(uv: vec2f) -> vec4f {
  let s: f32 = mix(40.0, 6.0, $size);
  let t: f32 = $time * $speed;
  let n: vec2f = vec2f(noise(uv * vec2f($aspect, 1.0) * s + vec2f(0.0, -t * 2.0)), noise(uv * vec2f($aspect, 1.0) * s + vec2f(9.3, -t * 2.0 + 4.1))) - vec2f(0.5);
  return src(uv + n * 0.03 * $amount);
}`),

  effect('under-water', 'distort', 'Under water', 'पानी के नीचे', [amount(0.5, 0, 1), speed(1, 0, 4), c('tint', 'Water colour', 'पानी का रंग', '#1f8fb0')], `
fn effect(uv: vec2f) -> vec4f {
  let t: f32 = $time * $speed;
  let p: vec2f = uv * vec2f($aspect, 1.0);
  let d: vec2f = vec2f(sin(p.y * 9.0 + t * 1.7) + sin(p.y * 17.0 - t * 1.1), cos(p.x * 8.0 + t * 1.3)) * 0.006 * $amount;
  let m: vec4f = src(uv + d);
  // Moving light pattern on top, as from ripples on the surface.
  let ca: f32 = pow(sat(fbm(p * 5.0 + vec2f(t * 0.4, t * 0.3)) * 1.6 - 0.35), 3.0);
  let rgb: vec3f = mix(unpremul(m), unpremul(m) * $tint * 1.6, 0.5 * $amount) + vec3f(ca * 0.35 * $amount);
  return premul(rgb, m.a);
}`),

  effect('glass-blocks', 'distort', 'Glass blocks', 'काँच के ब्लॉक', [f('count', 'Blocks', 'ब्लॉक', 12, 2, 60, 1), amount(0.5, 0, 1)], `
fn effect(uv: vec2f) -> vec4f {
  let g: vec2f = vec2f($count * $aspect, $count);
  let cellp: vec2f = fract(uv * g) - vec2f(0.5);
  let m: vec4f = src(uv + cellp * abs(cellp) * 4.0 / g * $amount * 2.0);
  let rim: f32 = sstep(0.42, 0.5, max(abs(cellp.x), abs(cellp.y)));
  return vec4f(m.rgb * (1.0 - rim * 0.35 * $amount), m.a);
}`),

  effect('stretch-edges', 'distort', 'Stretch edges', 'किनारे खींचें', [f('keep', 'Keep centre', 'बीच रखें', 0.6, 0.1, 1)], `
fn effect(uv: vec2f) -> vec4f {
  // The middle stays as it is; the sides are stretched to fill a wider frame.
  let x: f32 = uv.x * 2.0 - 1.0;
  let s: f32 = sign(x);
  let ax: f32 = abs(x);
  var q: f32 = ax;
  if (ax > $keep) { q = $keep + (ax - $keep) * (ax - $keep) / (1.0 - $keep + 0.0001) * 0.5 + (ax - $keep) * 0.5; }
  return src(vec2f(s * q * 0.5 + 0.5, uv.y));
}`),

  // ---------------------------------------------------------------- weather and particles
  effect('rain', 'weather', 'Rain', 'बारिश', [amount(0.5, 0, 1), speed(1, 0.2, 3), angle(10)], `
fn effect(uv: vec2f) -> vec4f {
  let m: vec4f = src(uv);
  var fall: f32 = 0.0;
  for (var i: i32 = 0; i < 3; i++) {
    let layer: f32 = f32(i);
    let p: vec2f = rot((uv - vec2f(0.5)) * vec2f($aspect, 1.0), radians($angle)) * vec2f(60.0 + layer * 40.0, 3.0 + layer);
    let col: f32 = floor(p.x);
    let y: f32 = fract(p.y - $time * $speed * (2.5 + layer) + hash21(vec2f(col, layer)));
    let on: f32 = step(1.0 - $amount * 0.6, hash21(vec2f(col, layer + 9.0)));
    fall = fall + sstep(0.0, 0.25, y) * sstep(0.4, 0.25, y) * sstep(0.5, 0.2, abs(fract(p.x) - 0.5)) * on * (0.5 - layer * 0.1);
  }
  return vec4f(min(m.rgb * (1.0 - 0.15 * $amount) + vec3f(0.75, 0.82, 0.9) * fall * m.a, vec3f(m.a)), m.a);
}`),

  effect('snow', 'weather', 'Snow', 'बर्फ़', [amount(0.5, 0, 1), speed(1, 0.1, 3), size(0.4, 0.1, 1)], `
fn effect(uv: vec2f) -> vec4f {
  let m: vec4f = src(uv);
  var s: f32 = 0.0;
  for (var i: i32 = 0; i < 4; i++) {
    let layer: f32 = f32(i);
    let n: f32 = 8.0 + layer * 7.0;
    let p: vec2f = uv * vec2f($aspect, 1.0) * n + vec2f(sin($time * 0.6 + layer) * 0.4, -$time * $speed * (0.6 + layer * 0.25) * 1.5);
    let id: vec2f = floor(p);
    let o: vec2f = hash22(id + vec2f(layer * 13.0)) * 0.7 + vec2f(0.15);
    let r: f32 = (0.05 + hash21(id + vec2f(5.0)) * 0.1) * mix(0.5, 1.6, $size);
    s = s + sstep(r, r * 0.3, length(fract(p) - o)) * step(1.0 - $amount, hash21(id + vec2f(2.0, layer))) * (1.0 - layer * 0.15);
  }
  return vec4f(min(m.rgb + vec3f(s) * m.a, vec3f(m.a)), m.a);
}`),

  effect('fog', 'weather', 'Fog', 'कोहरा', [amount(0.5, 0, 1), speed(0.5, 0, 3), c('tint', 'Colour', 'रंग', '#cfd6dc')], `
fn effect(uv: vec2f) -> vec4f {
  let m: vec4f = src(uv);
  let t: f32 = $time * $speed;
  let f1: f32 = fbm(uv * vec2f($aspect, 1.0) * 2.2 + vec2f(t * 0.12, t * 0.03));
  let f2: f32 = fbm(uv * vec2f($aspect, 1.0) * 4.1 - vec2f(t * 0.08, 0.0) + vec2f(3.3));
  // Thicker toward the bottom, as ground fog is.
  let k: f32 = sat((f1 * 0.7 + f2 * 0.3) * 1.6 - 0.3 + uv.y * 0.5) * $amount;
  return vec4f(mix(m.rgb, $tint * m.a, k), m.a);
}`),

  effect('floating-lights', 'weather', 'Floating lights', 'तैरती रोशनियाँ', [amount(0.6, 0, 1), speed(0.6, 0, 3), size(0.5, 0.1, 1), c('tint', 'Colour', 'रंग', '#ffd58a')], `
fn effect(uv: vec2f) -> vec4f {
  let m: vec4f = src(uv);
  var acc: f32 = 0.0;
  for (var i: i32 = 0; i < 3; i++) {
    let layer: f32 = f32(i);
    let n: f32 = 3.0 + layer * 2.5;
    let p: vec2f = uv * vec2f($aspect, 1.0) * n + vec2f($time * $speed * 0.08 * (layer + 1.0), -$time * $speed * 0.12 + layer * 3.0);
    let id: vec2f = floor(p);
    let o: vec2f = hash22(id + vec2f(layer * 7.0)) * 0.6 + vec2f(0.2);
    let r: f32 = (0.12 + hash21(id) * 0.2) * $size;
    let tw: f32 = 0.6 + 0.4 * sin($time * (1.0 + hash21(id + vec2f(4.0)) * 2.0) + hash21(id) * 30.0);
    acc = acc + sstep(r, r * 0.55, length(fract(p) - o)) * tw * step(0.45, hash21(id + vec2f(1.0, layer))) * 0.35;
  }
  let add: vec3f = clamp($tint * acc * $amount, vec3f(0.0), vec3f(1.0));
  return vec4f(vec3f(m.a) - (vec3f(m.a) - m.rgb) * (vec3f(1.0) - add), m.a);
}`),

  effect('dust', 'weather', 'Dust and specks', 'धूल', [amount(0.5, 0, 1), speed(1, 0, 4)], `
fn effect(uv: vec2f) -> vec4f {
  let m: vec4f = src(uv);
  let p: vec2f = uv * vec2f($aspect, 1.0) * 24.0 + vec2f($time * $speed * 0.3, $time * $speed * 0.12);
  let id: vec2f = floor(p);
  let o: vec2f = hash22(id) * 0.8 + vec2f(0.1);
  let d: f32 = sstep(0.06, 0.0, length(fract(p) - o)) * step(1.0 - $amount * 0.5, hash21(id + vec2f(6.0)));
  return vec4f(min(m.rgb + vec3f(d * 0.5) * m.a, vec3f(m.a)), m.a);
}`),

  // ---------------------------------------------------------------- colour
  effect('invert', 'colour', 'Invert', 'उलटा', [amount(1, 0, 1)], `
fn effect(uv: vec2f) -> vec4f {
  let m: vec4f = src(uv);
  let rgb: vec3f = unpremul(m);
  return premul(mix(rgb, vec3f(1.0) - rgb, $amount), m.a);
}`),

  effect('night-vision', 'colour', 'Night vision', 'नाइट विज़न', [f('gain', 'Gain', 'तेज़ी', 1.8, 0.5, 5), f('noise', 'Noise', 'शोर', 0.3, 0, 1)], `
fn effect(uv: vec2f) -> vec4f {
  let m: vec4f = src(uv);
  let l: f32 = sat(luma(unpremul(m)) * $gain);
  let n: f32 = (hash21(uv * $res + vec2f(floor($time * 30.0) * 13.0)) - 0.5) * $noise * 0.4;
  let d: f32 = length((uv - vec2f(0.5)) * vec2f($aspect, 1.0));
  let rgb: vec3f = vec3f(0.1, 1.0, 0.25) * (l + n) * sstep(0.75, 0.3, d);
  return premul(rgb * (0.9 + 0.1 * sin(uv.y * $res.y * 1.5)), m.a);
}`),

  effect('heat-map', 'colour', 'Heat map', 'ताप मानचित्र', [amount(1, 0, 1)], `
fn effect(uv: vec2f) -> vec4f {
  let m: vec4f = src(uv);
  let l: f32 = luma(unpremul(m));
  var rgb: vec3f = mix(vec3f(0.02, 0.0, 0.3), vec3f(0.6, 0.0, 0.7), sstep(0.0, 0.25, l));
  rgb = mix(rgb, vec3f(1.0, 0.2, 0.1), sstep(0.25, 0.5, l));
  rgb = mix(rgb, vec3f(1.0, 0.85, 0.1), sstep(0.5, 0.78, l));
  rgb = mix(rgb, vec3f(1.0), sstep(0.78, 1.0, l));
  return premul(mix(unpremul(m), rgb, $amount), m.a);
}`),

  effect('hue-cycle', 'colour', 'Hue shift', 'रंग बदलाव', [f('shift', 'Shift', 'बदलाव', 0, -180, 180, 1), speed(0, -4, 4)], `
fn effect(uv: vec2f) -> vec4f {
  let m: vec4f = src(uv);
  let hsv: vec3f = rgb2hsv(unpremul(m));
  return premul(hsv2rgb(vec3f(fract(hsv.x + $shift / 360.0 + $time * $speed * 0.1), hsv.y, hsv.z)), m.a);
}`),

  effect('keep-one-colour', 'colour', 'Keep one colour', 'एक रंग रखें', [c('keep', 'Colour to keep', 'रखने वाला रंग', '#e02020'), f('range', 'Range', 'दायरा', 0.08, 0.01, 0.5), soft(0.05, 0.005, 0.3)], `
fn effect(uv: vec2f) -> vec4f {
  let m: vec4f = src(uv);
  let rgb: vec3f = unpremul(m);
  let hsv: vec3f = rgb2hsv(rgb);
  let kh: f32 = rgb2hsv($keep).x;
  let dh: f32 = abs(fract(hsv.x - kh + 0.5) - 0.5);
  let k: f32 = sstep($range + $soft, $range, dh) * sstep(0.1, 0.3, hsv.y);
  return premul(mix(vec3f(luma(rgb)), rgb, k), m.a);
}`),

  effect('two-tone', 'colour', 'Two tone', 'दो रंग', [c('dark', 'Shadows', 'छाया', '#1d1145'), c('light', 'Highlights', 'उजाले', '#ffb38a'), amount(1, 0, 1)], `
fn effect(uv: vec2f) -> vec4f {
  let m: vec4f = src(uv);
  let rgb: vec3f = unpremul(m);
  return premul(mix(rgb, mix($dark, $light, sstep(0.05, 0.95, luma(rgb))), $amount), m.a);
}`),

  effect('colourise', 'colour', 'Tint', 'रंगत', [c('tint', 'Colour', 'रंग', '#ff9d4d'), amount(0.5, 0, 1)], `
fn effect(uv: vec2f) -> vec4f {
  let m: vec4f = src(uv);
  let rgb: vec3f = unpremul(m);
  // Multiply towards the tint but hold the original brightness.
  let t: vec3f = rgb * $tint;
  let fix: f32 = luma(rgb) / max(luma(t), 0.0001);
  return premul(mix(rgb, t * min(fix, 3.0), $amount), m.a);
}`),

  effect('threshold', 'colour', 'High contrast', 'तेज़ कंट्रास्ट', [f('cut', 'Threshold', 'सीमा', 0.5, 0, 1), soft(0.02, 0.001, 0.3)], `
fn effect(uv: vec2f) -> vec4f {
  let m: vec4f = src(uv);
  return premul(vec3f(sstep($cut - $soft, $cut + $soft, luma(unpremul(m)))), m.a);
}`),

  effect('rainbow-sweep', 'colour', 'Rainbow sweep', 'इंद्रधनुष', [amount(0.4, 0, 1), speed(1, -4, 4), angle(20), f('count', 'Bands', 'पट्टियाँ', 1.5, 0.2, 8)], `
fn effect(uv: vec2f) -> vec4f {
  let m: vec4f = src(uv);
  let p: vec2f = rot((uv - vec2f(0.5)) * vec2f($aspect, 1.0), radians($angle));
  let h: f32 = fract(p.x * $count + $time * $speed * 0.2);
  let tint: vec3f = hsv2rgb(vec3f(h, 0.85, 1.0));
  let rgb: vec3f = unpremul(m);
  // Soft-light style blend: colours the picture without flattening it.
  return premul(mix(rgb, rgb * (tint * 1.4 + vec3f(0.15)), $amount), m.a);
}`),

  // ---------------------------------------------------------------- frame
  effect('cinema-bars', 'frame', 'Cinema bars', 'सिनेमा पट्टियाँ', [f('ratio', 'Shape', 'आकार', 2.35, 1, 4, 0.01), c('bar', 'Bar colour', 'पट्टी का रंग', '#000000')], `
fn effect(uv: vec2f) -> vec4f {
  let m: vec4f = src(uv);
  let h: f32 = sat($aspect / $ratio);
  let k: f32 = step(h * 0.5, abs(uv.y - 0.5));
  return mix(m, vec4f($bar, 1.0), k);
}`),

  effect('rounded-frame', 'frame', 'Rounded frame', 'गोल किनारे', [f('corner', 'Corner', 'कोना', 0.08, 0, 0.5), f('edge', 'Border', 'बॉर्डर', 0.01, 0, 0.1, 0.001), c('line', 'Border colour', 'बॉर्डर का रंग', '#ffffff')], `
fn effect(uv: vec2f) -> vec4f {
  let p: vec2f = (uv - vec2f(0.5)) * vec2f($aspect, 1.0);
  let hs: vec2f = vec2f($aspect, 1.0) * 0.5;
  let r: f32 = min($corner, min(hs.x, hs.y));
  let q: vec2f = abs(p) - hs + vec2f(r);
  let d: f32 = length(max(q, vec2f(0.0))) + min(max(q.x, q.y), 0.0) - r;
  let aa: f32 = 1.5 / $res.y;
  let inner: f32 = sstep(aa, -aa, d);
  let border: f32 = sstep(-$edge - aa, -$edge + aa, d) * step(0.0001, $edge);
  let m: vec4f = src(uv);
  return mix(m, vec4f($line, 1.0), border) * inner;
}`),

  effect('crop', 'frame', 'Crop', 'काटें', [f('left', 'Left', 'बायाँ', 0, 0, 0.95), f('right', 'Right', 'दायाँ', 0, 0, 0.95), f('top', 'Top', 'ऊपर', 0, 0, 0.95), f('bottom', 'Bottom', 'नीचे', 0, 0, 0.95), soft(0, 0, 0.3)], `
fn effect(uv: vec2f) -> vec4f {
  let s: f32 = $soft + 0.0005;
  let k: f32 = sstep($left, $left + s, uv.x) * sstep($right, $right + s, 1.0 - uv.x) * sstep($top, $top + s, uv.y) * sstep($bottom, $bottom + s, 1.0 - uv.y);
  return src(uv) * k;
}`),

  effect('soft-edges', 'frame', 'Soft edges', 'कोमल किनारे', [size(0.12, 0.005, 0.5)], `
fn effect(uv: vec2f) -> vec4f {
  let e: vec2f = smoothstep(vec2f(0.0), vec2f($size / $aspect, $size), uv) * smoothstep(vec2f(0.0), vec2f($size / $aspect, $size), vec2f(1.0) - uv);
  return src(uv) * e.x * e.y;
}`),

  effect('drop-shadow', 'frame', 'Shadow behind', 'पीछे छाया', [f('shrink', 'Make room', 'जगह बनाएँ', 0.1, 0, 0.4), f('blur', 'Blur', 'धुंधलापन', 0.02, 0, 0.1, 0.001), f('offset', 'Offset', 'दूरी', 0.015, 0, 0.1, 0.001), c('shade', 'Colour', 'रंग', '#000000'), f('dark', 'Strength', 'असर', 0.6, 0, 1)], `
fn effect(uv: vec2f) -> vec4f {
  // The picture is drawn a little smaller so its shadow has somewhere to fall.
  let k: f32 = 1.0 / (1.0 - $shrink);
  let q: vec2f = (uv - vec2f(0.5)) * k + vec2f(0.5);
  let m: vec4f = srcT(q);
  var a: f32 = 0.0;
  for (var i: i32 = 0; i < 24; i++) {
    let j: f32 = f32(i) + 0.5;
    let an: f32 = j * 2.39996323;
    a = a + srcT(q - vec2f($offset / $aspect, $offset) * k + vec2f(cos(an) / $aspect, sin(an)) * sqrt(j / 24.0) * $blur * k).a;
  }
  let sh: f32 = a / 24.0 * $dark;
  return m + vec4f($shade * sh, sh) * (1.0 - m.a);
}`),

  // ---------------------------------------------------------------- keying
  effect('green-screen', 'key', 'Green screen', 'ग्रीन स्क्रीन', [c('key', 'Screen colour', 'स्क्रीन का रंग', '#00d000'), f('range', 'Tolerance', 'सहनशीलता', 0.25, 0.01, 1), soft(0.1, 0.005, 0.5), f('spill', 'Remove colour cast', 'रंग की झलक हटाएँ', 0.7, 0, 1)], `
fn chroma(rgb: vec3f) -> vec2f {
  return vec2f(dot(rgb, vec3f(-0.1146, -0.3854, 0.5)), dot(rgb, vec3f(0.5, -0.4542, -0.0458)));
}
fn effect(uv: vec2f) -> vec4f {
  let m: vec4f = src(uv);
  let rgb: vec3f = unpremul(m);
  // Distance from the key in colour-difference space, which ignores brightness and shadows on the screen.
  let d: f32 = distance(chroma(rgb), chroma($key));
  let a: f32 = sstep($range * 0.5, $range * 0.5 + $soft * 0.5, d);
  // Pull the key colour out of what remains, so edges and reflections are not tinted.
  let kn: vec3f = normalize($key + vec3f(0.0001));
  let excess: f32 = max(0.0, dot(rgb, kn) - dot(rgb, normalize(vec3f(1.0) - kn + vec3f(0.0001))) * 1.0);
  let clean: vec3f = rgb - kn * excess * $spill * (1.0 - a * 0.5);
  return premul(clean, m.a * a);
}`),

  effect('brightness-key', 'key', 'Remove dark or bright', 'गहरा या उजला हटाएँ', [f('cut', 'Threshold', 'सीमा', 0.15, 0, 1), soft(0.1, 0.005, 0.5), b('bright', 'Remove bright instead', 'उजला हटाएँ', false)], `
fn effect(uv: vec2f) -> vec4f {
  let m: vec4f = src(uv);
  let l: f32 = luma(unpremul(m));
  let k: f32 = sstep($cut, $cut + $soft, mix(l, 1.0 - l, $bright));
  return m * k;
}`),

  // ---------------------------------------------------------------- masks
  effect('mask-oval', 'mask', 'Oval mask', 'अंडाकार मास्क', [cx(), cy(), f('w', 'Width', 'चौड़ाई', 0.6, 0.01, 2), f('h', 'Height', 'ऊँचाई', 0.6, 0.01, 2), soft(0.05, 0, 1), angle(0), b('invert', 'Invert', 'उलटा', false)], `
fn effect(uv: vec2f) -> vec4f {
  let p: vec2f = rot((uv - vec2f($cx, $cy)) * vec2f($aspect, 1.0), radians(-$angle)) / (vec2f($w * $aspect, $h) * 0.5);
  let d: f32 = length(p);
  let k: f32 = sstep(1.0, 1.0 - $soft - 0.002, d);
  return src(uv) * mix(k, 1.0 - k, $invert);
}`),

  effect('mask-box', 'mask', 'Box mask', 'आयताकार मास्क', [cx(), cy(), f('w', 'Width', 'चौड़ाई', 0.6, 0.01, 2), f('h', 'Height', 'ऊँचाई', 0.6, 0.01, 2), f('corner', 'Corner', 'कोना', 0, 0, 0.5), soft(0.02, 0, 0.5), angle(0), b('invert', 'Invert', 'उलटा', false)], `
fn effect(uv: vec2f) -> vec4f {
  let p: vec2f = rot((uv - vec2f($cx, $cy)) * vec2f($aspect, 1.0), radians(-$angle));
  let hs: vec2f = vec2f($w * $aspect, $h) * 0.5;
  let r: f32 = min($corner, min(hs.x, hs.y));
  let q: vec2f = abs(p) - hs + vec2f(r);
  let d: f32 = length(max(q, vec2f(0.0))) + min(max(q.x, q.y), 0.0) - r;
  let k: f32 = sstep(0.0, -$soft - 0.002, d);
  return src(uv) * mix(k, 1.0 - k, $invert);
}`),

  effect('mask-line', 'mask', 'Line mask', 'रेखा मास्क', [f('pos', 'Position', 'जगह', 0.5, 0, 1), angle(0), soft(0.05, 0, 1), b('invert', 'Invert', 'उलटा', false)], `
fn effect(uv: vec2f) -> vec4f {
  let p: vec2f = rot((uv - vec2f(0.5)) * vec2f($aspect, 1.0), radians(-$angle));
  let k: f32 = sstep(-$soft * 0.5 - 0.001, $soft * 0.5 + 0.001, ($pos - 0.5) * $aspect - p.x);
  return src(uv) * mix(k, 1.0 - k, $invert);
}`),

  effect('mask-star', 'mask', 'Star mask', 'तारा मास्क', [cx(), cy(), size(0.4, 0.02, 1.5), f('points', 'Points', 'नोकें', 5, 3, 12, 1), f('depth', 'Depth', 'गहराई', 0.5, 0.05, 0.95), soft(0.02, 0, 0.5), b('invert', 'Invert', 'उलटा', false)], `
fn effect(uv: vec2f) -> vec4f {
  let p: vec2f = (uv - vec2f($cx, $cy)) * vec2f($aspect, 1.0);
  let n: f32 = max(3.0, floor($points));
  let a: f32 = atan2(p.x, -p.y);
  let seg: f32 = 6.28318 / n;
  let f2: f32 = abs(fmod(a, seg) / seg - 0.5) * 2.0;
  let edge: f32 = mix(1.0 - $depth, 1.0, f2) * $size;
  let k: f32 = sstep(edge, edge - $soft - 0.003, length(p));
  return src(uv) * mix(k, 1.0 - k, $invert);
}`),

  effect('mask-heart', 'mask', 'Heart mask', 'दिल मास्क', [cx(), cy(), size(0.5, 0.02, 1.5), soft(0.02, 0, 0.5), b('invert', 'Invert', 'उलटा', false)], `
fn effect(uv: vec2f) -> vec4f {
  var p: vec2f = (uv - vec2f($cx, $cy)) * vec2f($aspect, 1.0) / ($size * 0.9);
  p = vec2f(abs(p.x), -p.y + 0.25);
  // Signed distance to a heart shape.
  var d: f32 = 0.0;
  if (p.y + p.x > 1.0) {
    d = length(p - vec2f(0.25, 0.75)) - 0.35355;
  } else {
    let a: vec2f = p - vec2f(0.0, 1.0);
    let bq: vec2f = p - vec2f(0.5) * max(p.x + p.y, 0.0);
    d = sqrt(min(dot(a, a), dot(bq, bq))) * sign(p.x - p.y);
  }
  let k: f32 = sstep(0.0, -$soft - 0.004, d);
  return src(uv) * mix(k, 1.0 - k, $invert);
}`),
];
