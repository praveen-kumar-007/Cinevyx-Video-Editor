/**
 * CXSL: the shader language effects are written in. It is a strict subset of WGSL, so WebGPU
 * takes it as is, and it is regular enough to be rewritten mechanically into GLSL ES 3.00 for
 * the WebGL2 fallback. One source per effect; no hand-kept twins.
 *
 * Rules an effect author must follow (the automated parity test compiles and renders every
 * registered effect on both back ends, so a slip is caught at once):
 *  - Declare every local with its type:      let x: f32 = 1.0;   var c: vec3f = vec3f(0.0);
 *  - Write float literals with a decimal point (1.0, not 1).
 *  - No swizzle assignment (c.rgb = ...); build a new vector instead.
 *  - No ternaries, no `select`, no `%` on floats (use fmod), no arrays, no structs.
 *  - Use sstep(a, b, x) for scalars; it is safe when a > b. Built-in smoothstep only for vectors with a < b.
 *  - Sample only through src(uv), srcT(uv) and, in transitions, srcA(uv) / srcB(uv).
 *  - Settings are read as $name; also available: $time (seconds), $progress (0..1 in
 *    transitions), $res (target size in pixels, vec2f), $aspect (width / height).
 *  - Colours are premultiplied. Use unpremul() before colour maths and premul() after.
 *  - uv (0,0) is the top-left corner; y grows downward.
 */

export interface ParamDef {
  id: string;
  type: 'float' | 'color' | 'bool';
  label: { en: string; hi: string };
  /** Number for float and bool (0 or 1), #rrggbb for colour. */
  default: number | string;
  min?: number;
  max?: number;
  step?: number;
}

export interface FxDef {
  id: string;
  kind: 'effect' | 'filter' | 'transition';
  category: string;
  name: { en: string; hi: string };
  params: ParamDef[];
  /** CXSL defining `fn effect(uv: vec2f) -> vec4f`. */
  code: string;
}

/** Floats available for settings: six vec4. */
export const PARAM_FLOATS = 24;
/** Layout of the uniform block, in floats: m, t, uvm, res, then the settings. */
export const UNIFORM_FLOATS = 16 + PARAM_FLOATS;

const COMPONENT = ['x', 'y', 'z', 'w'] as const;

/** Slot of each setting in the packed float array. Colours take three consecutive floats. */
export function paramSlots(params: readonly ParamDef[]): Map<string, number> {
  const slots = new Map<string, number>();
  let next = 0;
  for (const p of params) {
    slots.set(p.id, next);
    next += p.type === 'color' ? 3 : 1;
  }
  if (next > PARAM_FLOATS) throw new Error(`Too many settings (${next} floats, limit ${PARAM_FLOATS})`);
  return slots;
}

/** Replaces $name references with uniform accesses. `p(i)` yields the accessor of float i. */
function substitute(def: FxDef, std: Record<string, string>, p: (i: number) => string, vec3: string): string {
  const slots = paramSlots(def.params);
  return def.code.replace(/\$(\w+)/g, (_m, name: string) => {
    if (name in std) return std[name]!;
    const slot = slots.get(name);
    const param = def.params.find((q) => q.id === name);
    if (slot === undefined || !param) throw new Error(`Effect "${def.id}" uses unknown setting $${name}`);
    return param.type === 'color' ? `${vec3}(${p(slot)}, ${p(slot + 1)}, ${p(slot + 2)})` : p(slot);
  });
}

const TYPES: Record<string, string> = { f32: 'float', i32: 'int', bool: 'bool', vec2f: 'vec2', vec3f: 'vec3', vec4f: 'vec4', mat2x2f: 'mat2' };
const glType = (t: string): string => {
  const g = TYPES[t];
  if (!g) throw new Error(`CXSL: unsupported type "${t}"`);
  return g;
};

/** Rewrites CXSL (after $ substitution) into GLSL ES 3.00. */
export function cxslToGlsl(code: string): string {
  return code
    .replace(/\bfn\s+(\w+)\s*\(([^)]*)\)\s*->\s*(\w+)/g, (_m, name: string, args: string, ret: string) => {
      const list = args.trim() ? args.split(',').map((a) => { const [n, t] = a.split(':').map((s) => s.trim()); return `${glType(t!)} ${n}`; }) : [];
      return `${glType(ret)} ${name}(${list.join(', ')})`;
    })
    .replace(/\bconst\s+(\w+)\s*:\s*(\w+)\s*=/g, (_m, name: string, t: string) => `const ${glType(t)} ${name} =`)
    .replace(/\b(?:let|var)\s+(\w+)\s*:\s*(\w+)\s*(=|;)/g, (_m, name: string, t: string, tail: string) => `${glType(t)} ${name} ${tail}`)
    .replace(/\bvec([234])f\b/g, 'vec$1')
    .replace(/\bmat2x2f\b/g, 'mat2')
    .replace(/\bf32\(/g, 'float(')
    .replace(/\bi32\(/g, 'int(')
    .replace(/\batan2\(/g, 'atan(');
}

/** Helper functions every effect can call. CXSL. */
export const CXSL_LIB = /* wgsl */ `
fn sat(x: f32) -> f32 { return clamp(x, 0.0, 1.0); }
// Smooth step that is defined for either order of its edges. The built-in smoothstep is
// undefined when the first edge is not below the second, and some mobile GPUs differ there.
fn sstep(a: f32, b: f32, x: f32) -> f32 {
  var d: f32 = b - a;
  if (abs(d) < 0.000001) { d = 0.000001; }
  let t: f32 = sat((x - a) / d);
  return t * t * (3.0 - 2.0 * t);
}
fn fmod(a: f32, b: f32) -> f32 { return a - b * floor(a / b); }
fn luma(c: vec3f) -> f32 { return dot(c, vec3f(0.2126, 0.7152, 0.0722)); }
fn unpremul(c: vec4f) -> vec3f { return c.rgb / max(c.a, 0.0001); }
fn premul(rgb: vec3f, a: f32) -> vec4f { return vec4f(clamp(rgb, vec3f(0.0), vec3f(1.0)) * a, a); }
fn rot(v: vec2f, a: f32) -> vec2f { return vec2f(v.x * cos(a) - v.y * sin(a), v.x * sin(a) + v.y * cos(a)); }
fn inside(uv: vec2f) -> f32 { return step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0); }
fn srcT(uv: vec2f) -> vec4f { return src(uv) * inside(uv); }
fn hash21(p: vec2f) -> f32 {
  var q: vec3f = fract(vec3f(p.x, p.y, p.x) * 0.1031);
  q = q + vec3f(dot(q, vec3f(q.y, q.z, q.x) + vec3f(33.33)));
  return fract((q.x + q.y) * q.z);
}
fn hash22(p: vec2f) -> vec2f { return vec2f(hash21(p), hash21(p + vec2f(17.13, 41.71))); }
fn noise(p: vec2f) -> f32 {
  let i: vec2f = floor(p);
  let f: vec2f = fract(p);
  let w: vec2f = f * f * (vec2f(3.0) - 2.0 * f);
  let a: f32 = hash21(i);
  let b: f32 = hash21(i + vec2f(1.0, 0.0));
  let c: f32 = hash21(i + vec2f(0.0, 1.0));
  let d: f32 = hash21(i + vec2f(1.0, 1.0));
  return mix(mix(a, b, w.x), mix(c, d, w.x), w.y);
}
fn fbm(p: vec2f) -> f32 {
  var v: f32 = 0.0;
  var amp: f32 = 0.5;
  var q: vec2f = p;
  for (var i: i32 = 0; i < 5; i++) {
    v = v + amp * noise(q);
    q = q * 2.03 + vec2f(11.7, 5.3);
    amp = amp * 0.5;
  }
  return v;
}
fn rgb2hsv(c: vec3f) -> vec3f {
  let mx: f32 = max(c.r, max(c.g, c.b));
  let mn: f32 = min(c.r, min(c.g, c.b));
  let d: f32 = mx - mn;
  var h: f32 = 0.0;
  if (d > 0.00001) {
    if (mx == c.r) { h = fmod((c.g - c.b) / d, 6.0); }
    else if (mx == c.g) { h = (c.b - c.r) / d + 2.0; }
    else { h = (c.r - c.g) / d + 4.0; }
  }
  var s: f32 = 0.0;
  if (mx > 0.00001) { s = d / mx; }
  return vec3f(h / 6.0, s, mx);
}
fn hsv2rgb(c: vec3f) -> vec3f {
  let k: vec3f = vec3f(5.0, 3.0, 1.0);
  let p: vec3f = abs(vec3f(fmod(k.x + c.x * 6.0, 6.0), fmod(k.y + c.x * 6.0, 6.0), fmod(k.z + c.x * 6.0, 6.0)) - vec3f(3.0)) - vec3f(1.0);
  return c.z * mix(vec3f(1.0), clamp(p, vec3f(0.0), vec3f(1.0)), c.y);
}
`;

/** Complete WGSL module (vertex + fragment) for an effect. */
export function buildWgsl(def: FxDef): string {
  const body = substitute(def, { time: 'u.res.z', progress: 'u.res.w', res: 'u.res.xy', aspect: '(u.res.x / u.res.y)', opacity: 'u.t.z' }, (i) => `u.p[${i >> 2}].${COMPONENT[i & 3]}`, 'vec3f');
  return /* wgsl */ `
struct Uniforms { m: vec4f, t: vec4f, uvm: vec4f, res: vec4f, p: array<vec4f, 6> };
@group(0) @binding(0) var<uniform> u: Uniforms;
@group(0) @binding(1) var samp: sampler;
@group(0) @binding(2) var texA: texture_2d<f32>;
@group(0) @binding(3) var texB: texture_2d<f32>;
struct VOut { @builtin(position) pos: vec4f, @location(0) uv: vec2f };
@vertex
fn vs(@builtin(vertex_index) i: u32) -> VOut {
  var corners = array<vec2f, 4>(vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(-1.0, 1.0), vec2f(1.0, 1.0));
  let q = corners[i];
  var o: VOut;
  o.pos = vec4f(u.m.x * q.x + u.m.z * q.y + u.t.x, (u.m.y * q.x + u.m.w * q.y + u.t.y) * u.t.w, 0.0, 1.0);
  let c = vec2f(q.x, -q.y);
  o.uv = vec2f(dot(u.uvm.xy, c), dot(u.uvm.zw, c)) * 0.5 + 0.5;
  return o;
}
fn src(uv: vec2f) -> vec4f { return textureSampleLevel(texA, samp, uv, 0.0); }
fn srcA(uv: vec2f) -> vec4f { return textureSampleLevel(texA, samp, uv, 0.0); }
fn srcB(uv: vec2f) -> vec4f { return textureSampleLevel(texB, samp, uv, 0.0); }
${CXSL_LIB}
${body}
@fragment
fn fs(v: VOut) -> @location(0) vec4f { return effect(v.uv); }
`;
}

export const GLSL_VERTEX = /* glsl */ `#version 300 es
precision highp float;
uniform vec4 u_m;
uniform vec4 u_t;
uniform vec4 u_uvm;
out vec2 v_uv;
void main() {
  vec2 corners[4] = vec2[4](vec2(-1.0, -1.0), vec2(1.0, -1.0), vec2(-1.0, 1.0), vec2(1.0, 1.0));
  vec2 q = corners[gl_VertexID];
  gl_Position = vec4(u_m.x * q.x + u_m.z * q.y + u_t.x, (u_m.y * q.x + u_m.w * q.y + u_t.y) * u_t.w, 0.0, 1.0);
  vec2 c = vec2(q.x, -q.y);
  v_uv = vec2(dot(u_uvm.xy, c), dot(u_uvm.zw, c)) * 0.5 + 0.5;
}
`;

/** Complete GLSL ES 3.00 fragment shader for an effect. */
export function buildGlslFragment(def: FxDef): string {
  const body = substitute(def, { time: 'u_res.z', progress: 'u_res.w', res: 'u_res.xy', aspect: '(u_res.x / u_res.y)', opacity: 'u_t.z' }, (i) => `u_p[${i >> 2}].${COMPONENT[i & 3]}`, 'vec3f');
  return `#version 300 es
precision highp float;
uniform vec4 u_t;
uniform vec4 u_res;
uniform vec4 u_p[6];
uniform sampler2D u_texA;
uniform sampler2D u_texB;
in vec2 v_uv;
out vec4 outColor;
vec4 src(vec2 uv) { return textureLod(u_texA, uv, 0.0); }
vec4 srcA(vec2 uv) { return textureLod(u_texA, uv, 0.0); }
vec4 srcB(vec2 uv) { return textureLod(u_texB, uv, 0.0); }
${cxslToGlsl(CXSL_LIB)}
${cxslToGlsl(body)}
void main() { outColor = effect(v_uv); }
`;
}
