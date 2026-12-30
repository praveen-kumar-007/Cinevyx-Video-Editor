import { type Rational, ZERO } from '@cinevyx/core';
import type { ExportResult, MediaInfo, RendererBackend } from '@cinevyx/engine';
import type { Capabilities, CapabilityProblem, ExportTarget, ProbeResult } from '@cinevyx/platform';
import { create } from 'zustand';
import type { Lang, MessageKey } from './i18n';

export interface AppError {
  key: MessageKey;
  vars?: Record<string, string | number>;
}

export type ExportState =
  | { phase: 'idle' }
  | { phase: 'running'; frame: number; total: number }
  | { phase: 'done'; result: ExportResult; target: ExportTarget; probe: ProbeResult | null; delivered: 'saved' | 'downloaded' | 'shared' | null }
  | { phase: 'cancelled' };

export interface AppState {
  lang: Lang;
  booting: boolean;
  caps: Capabilities | null;
  problems: CapabilityProblem[];
  backend: RendererBackend | null;
  db: { persistent: boolean; version: string; exportCount: number } | null;
  media: MediaInfo | null;
  loadingMedia: boolean;
  time: Rational;
  playing: boolean;
  exportState: ExportState;
  error: AppError | null;
}

function initialLang(): Lang {
  try {
    const saved = localStorage.getItem('cinevyx.lang');
    if (saved === 'en' || saved === 'hi') return saved;
    return navigator.language.toLowerCase().startsWith('hi') ? 'hi' : 'en';
  } catch {
    return 'en';
  }
}

export const useStore = create<AppState>(() => ({
  lang: initialLang(),
  booting: true,
  caps: null,
  problems: [],
  backend: null,
  db: null,
  media: null,
  loadingMedia: false,
  time: ZERO,
  playing: false,
  exportState: { phase: 'idle' },
  error: null,
}));
