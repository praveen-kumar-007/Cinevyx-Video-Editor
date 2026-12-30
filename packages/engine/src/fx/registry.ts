import { type Anim, type EffectInstance, type Rational, evalAnim } from '@cinevyx/core';
import { type FxDef, PARAM_FLOATS, paramSlots } from './lang';

const defs = new Map<string, FxDef>();

/**
 * Adds an effect, filter or transition. Built-ins and third-party plug-ins use the same call.
 * The definition is validated here; the shader itself is compiled when first drawn.
 */
export function registerFx(def: FxDef): void {
  if (!/^[a-z0-9-]+$/.test(def.id)) throw new Error(`Invalid effect id "${def.id}"`);
  if (defs.has(def.id)) throw new Error(`Effect "${def.id}" is already registered`);
  if (!/\bfn\s+effect\s*\(\s*uv\s*:\s*vec2f\s*\)\s*->\s*vec4f/.test(def.code)) throw new Error(`Effect "${def.id}" must define fn effect(uv: vec2f) -> vec4f`);
  paramSlots(def.params);
  defs.set(def.id, def);
}

export const getFx = (id: string): FxDef | undefined => defs.get(id);
export const listFx = (kind?: FxDef['kind']): FxDef[] => [...defs.values()].filter((d) => !kind || d.kind === kind);

function hexToRgb(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  const n = m ? parseInt(m[1]!, 16) : 0xffffff;
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

/** Packs an effect's settings at clip-relative time `rel` into the float array the shader reads. */
export function packParams(def: FxDef, values: Record<string, Anim> = {}, colors: Record<string, string> = {}, rel: Rational | null = null): Float32Array {
  const out = new Float32Array(PARAM_FLOATS);
  const slots = paramSlots(def.params);
  for (const p of def.params) {
    const slot = slots.get(p.id)!;
    if (p.type === 'color') {
      out.set(hexToRgb(colors[p.id] ?? String(p.default)), slot);
    } else {
      const a = values[p.id];
      const v = a ? (rel ? evalAnim(a, rel) : a.v) : Number(p.default);
      out[slot] = p.min !== undefined && p.max !== undefined ? Math.min(p.max, Math.max(p.min, v)) : v;
    }
  }
  return out;
}

/** A new instance of an effect with default settings (nothing stored until the user changes it). */
export function instantiateFx(def: FxDef, id: string): EffectInstance {
  return { id, type: def.id, enabled: true, values: {}, colors: {} };
}

/** Mode numbers the blend shader understands, in the order of BLEND_MODES in the core model. */
export const BLEND_INDEX: Record<string, number> = { normal: 0, multiply: 1, screen: 2, overlay: 3, 'soft-light': 4, add: 5, darken: 6, lighten: 7, difference: 8 };

/** Lays picture B over picture A with a blend mode (settings: mode number, opacity of B). */
export const INTERNAL_BLEND: FxDef = {
  id: 'cx-blend',
  kind: 'transition',
  category: 'internal',
  name: { en: 'Blend', hi: 'ब्लेंड' },
  params: [
    { id: 'mode', type: 'float', label: { en: 'Mode', hi: 'मोड' }, default: 0 },
    { id: 'amount', type: 'float', label: { en: 'Amount', hi: 'मात्रा' }, default: 1 },
  ],
  code: `
fn blendc(d: vec3f, s: vec3f, m: f32) -> vec3f {
  if (m < 0.5) { return s; }
  if (m < 1.5) { return d * s; }
  if (m < 2.5) { return vec3f(1.0) - (vec3f(1.0) - d) * (vec3f(1.0) - s); }
  if (m < 3.5) { return mix(2.0 * d * s, vec3f(1.0) - 2.0 * (vec3f(1.0) - d) * (vec3f(1.0) - s), step(vec3f(0.5), d)); }
  if (m < 4.5) { return (vec3f(1.0) - 2.0 * s) * d * d + 2.0 * s * d; }
  if (m < 5.5) { return min(d + s, vec3f(1.0)); }
  if (m < 6.5) { return min(d, s); }
  if (m < 7.5) { return max(d, s); }
  return abs(d - s);
}
fn effect(uv: vec2f) -> vec4f {
  let d: vec4f = srcA(uv);
  let s: vec4f = srcB(uv) * $amount;
  if (s.a < 0.0001) { return d; }
  let sc: vec3f = unpremul(s);
  // Where there is nothing beneath, the layer shows as it is.
  let rgb: vec3f = mix(sc, blendc(unpremul(d), sc, $mode), d.a);
  return vec4f(rgb * s.a, s.a) + d * (1.0 - s.a);
}`,
};

/** Cross-fades from picture A to picture B (used for the strength of an adjustment clip). */
export const INTERNAL_MIX: FxDef = {
  id: 'cx-mix',
  kind: 'transition',
  category: 'internal',
  name: { en: 'Mix', hi: 'मिश्रण' },
  params: [{ id: 'amount', type: 'float', label: { en: 'Amount', hi: 'मात्रा' }, default: 1 }],
  code: 'fn effect(uv: vec2f) -> vec4f { return mix(srcA(uv), srcB(uv), $amount); }',
};

/** Internal programs the renderer always needs. Not listed in the effects browser. */
export const INTERNAL_LAYER: FxDef = {
  id: 'cx-layer',
  kind: 'effect',
  category: 'internal',
  name: { en: 'Layer', hi: 'लेयर' },
  params: [],
  // t.z carries the layer's opacity.
  code: 'fn effect(uv: vec2f) -> vec4f { return src(uv) * $opacity; }',
};
