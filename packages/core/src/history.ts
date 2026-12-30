import { type Command, applyCommand } from './commands';
import type { Project } from './model';

export interface HistoryEntry {
  /** Short description shown in the undo menu, e.g. "Split clip". */
  label: string;
  project: Project;
}

/** Undo and redo. Projects are immutable, so entries share everything that did not change. */
export interface History {
  past: HistoryEntry[];
  present: Project;
  future: HistoryEntry[];
  /** Label of the edit that produced `present`. */
  label: string;
}

const LIMIT = 300;

export function createHistory(project: Project): History {
  return { past: [], present: project, future: [], label: '' };
}

/** Applies a command (or a batch, which then undoes as one step). Throws EditError if it is invalid. */
export function execute(h: History, cmd: Command, label: string): History {
  const next = applyCommand(h.present, cmd);
  if (next === h.present) return h;
  const past = [...h.past, { label: h.label, project: h.present }];
  if (past.length > LIMIT) past.shift();
  return { past, present: next, future: [], label };
}

export const canUndo = (h: History): boolean => h.past.length > 0;
export const canRedo = (h: History): boolean => h.future.length > 0;

export function undo(h: History): History {
  const prev = h.past[h.past.length - 1];
  if (!prev) return h;
  return { past: h.past.slice(0, -1), present: prev.project, future: [{ label: h.label, project: h.present }, ...h.future], label: prev.label };
}

export function redo(h: History): History {
  const next = h.future[0];
  if (!next) return h;
  return { past: [...h.past, { label: h.label, project: h.present }], present: next.project, future: h.future.slice(1), label: next.label };
}
