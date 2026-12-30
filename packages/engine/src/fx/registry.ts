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
