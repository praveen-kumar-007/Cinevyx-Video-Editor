import { registerFx } from '../registry';
import { EFFECTS_A } from './effects-a';
import { EFFECTS_B } from './effects-b';
import { EFFECTS_C } from './effects-c';
import { FILTERS } from './filters';
import { TRANSITIONS } from './transitions';

let done = false;

/** Registers every built-in effect, filter and transition. Safe to call more than once. */
export function registerBuiltinFx(): void {
  if (done) return;
  done = true;
  for (const def of [...EFFECTS_A, ...EFFECTS_B, ...EFFECTS_C, ...FILTERS, ...TRANSITIONS]) registerFx(def);
}

export const BUILTIN_COUNTS = { effects: EFFECTS_A.length + EFFECTS_B.length + EFFECTS_C.length, filters: FILTERS.length, transitions: TRANSITIONS.length };
