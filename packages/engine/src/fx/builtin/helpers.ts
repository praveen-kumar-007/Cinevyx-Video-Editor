import type { FxDef, ParamDef } from '../lang';

/** Number setting. */
export const f = (id: string, en: string, hi: string, def: number, min = 0, max = 1, step = 0.01): ParamDef => ({ id, type: 'float', label: { en, hi }, default: def, min, max, step });
/** Colour setting. */
export const c = (id: string, en: string, hi: string, def: string): ParamDef => ({ id, type: 'color', label: { en, hi }, default: def });
/** On/off setting (read in the shader as 0.0 or 1.0). */
export const b = (id: string, en: string, hi: string, def: boolean): ParamDef => ({ id, type: 'bool', label: { en, hi }, default: def ? 1 : 0, min: 0, max: 1, step: 1 });

// Settings that many effects share, so labels stay consistent.
export const amount = (def = 0.5, min = 0, max = 1) => f('amount', 'Amount', 'मात्रा', def, min, max);
export const size = (def = 0.5, min = 0, max = 1) => f('size', 'Size', 'आकार', def, min, max);
export const speed = (def = 1, min = 0, max = 5) => f('speed', 'Speed', 'गति', def, min, max);
export const angle = (def = 0) => f('angle', 'Angle', 'कोण', def, -180, 180, 1);
export const soft = (def = 0.2, min = 0, max = 1) => f('soft', 'Softness', 'कोमलता', def, min, max);
export const cx = (def = 0.5) => f('cx', 'Centre left / right', 'केंद्र बाएँ / दाएँ', def, 0, 1);
export const cy = (def = 0.5) => f('cy', 'Centre up / down', 'केंद्र ऊपर / नीचे', def, 0, 1);
export const mixp = (def = 1) => f('mix', 'Strength', 'असर', def, 0, 1);

export type Category =
  | 'blur' | 'detail' | 'stylise' | 'retro' | 'glitch' | 'distort' | 'light' | 'weather' | 'colour' | 'frame' | 'key' | 'mask'
  | 'filter-natural' | 'filter-film' | 'filter-mood' | 'filter-mono' | 'filter-bold'
  | 'tr-basic' | 'tr-wipe' | 'tr-move' | 'tr-zoom' | 'tr-shape' | 'tr-pattern' | 'tr-warp' | 'tr-light' | 'tr-glitch';

export const effect = (id: string, category: Category, en: string, hi: string, params: ParamDef[], code: string): FxDef => ({ id, kind: 'effect', category, name: { en, hi }, params, code });
export const transition = (id: string, category: Category, en: string, hi: string, params: ParamDef[], code: string): FxDef => ({ id, kind: 'transition', category, name: { en, hi }, params, code });
