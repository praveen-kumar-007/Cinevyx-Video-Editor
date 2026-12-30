import { type History, type Id, type Project, type Rational, ZERO } from '@cinevyx/core';
import type { ExportResult, RendererBackend } from '@cinevyx/engine';
import type { Capabilities, CapabilityProblem, ExportTarget, PickSource, ProbeResult } from '@cinevyx/platform';
import { create } from 'zustand';
import type { Lang, MessageKey } from './i18n';

export interface Notice {
  kind: 'error' | 'info';
  key: MessageKey;
  vars?: Record<string, string | number>;
}

export type ExportState =
  | { phase: 'idle' }
  | { phase: 'running'; frame: number; total: number }
  | { phase: 'done'; result: ExportResult; target: ExportTarget; probe: ProbeResult | null; delivered: 'saved' | 'downloaded' | 'shared' | null }
  | { phase: 'cancelled' };

/** Per-asset data the interface needs that is not part of the saved project. */
export interface AssetUi {
  /** Filmstrip: `count` thumbnails side by side, one every `stepSec` seconds of source. */
  sprite: ImageBitmap | null;
  spriteCount: number;
  spriteStepSec: number;
  spriteTileW: number;
  spriteTileH: number;
  /** Small picture for the library, as an object URL. */
  posterUrl: string | null;
  peaks: Float32Array | null;
  peaksPerSecond: number;
  /** `copying`: still being saved into app storage. `offline`: the file could not be found. */
  status: 'ready' | 'copying' | 'offline';
}

export type LeftTab = 'media' | 'effects' | 'filters' | 'transitions' | 'captions';

/** Progress of making captions from speech. */
export type CaptionJob =
  | { phase: 'idle' }
  | { phase: 'model'; loaded: number; total: number }
  | { phase: 'listening'; doneSec: number; totalSec: number }
  | { phase: 'done'; count: number };

export interface ProjectSummary {
  id: Id;
  name: string;
  updatedAt: number;
  width: number;
  height: number;
  durationSec: number;
}

export interface AppState {
  lang: Lang;
  booting: boolean;
  caps: Capabilities | null;
  problems: CapabilityProblem[];
  backend: RendererBackend | null;
  dbPersistent: boolean | null;
  /** Where media can be picked from. With more than one, Import asks (gallery or files). */
  pickSources: PickSource[];
  view: 'home' | 'editor';
  projects: ProjectSummary[];
  history: History | null;
  /** Uncommitted project shown while dragging; null otherwise. */
  draft: Project | null;
  draftInvalid: boolean;
  assetUi: Record<Id, AssetUi>;
  importing: { id: Id; name: string }[];
  selection: Id[];
  time: Rational;
  playing: boolean;
  /** Timeline zoom in pixels per second. */
  zoom: number;
  snapping: boolean;
  ripple: boolean;
  /** When on, changing a setting at the playhead records a keyframe there. */
  autoKey: boolean;
  saveState: 'saved' | 'saving' | 'unsaved';
  exportOpen: boolean;
  exportState: ExportState;
  notice: Notice | null;
  /** Which panel the phone layout shows under the timeline. */
  phoneTab: LeftTab | 'inspector' | null;
  /** Tab shown in the left panel on desktop. */
  leftTab: LeftTab;
  /** Previews for the effects browser; null until first made. */
  captionJob: CaptionJob;
  /** A short task in progress, named by its message; null when idle. */
  busy: MessageKey | null;
  fxThumbs: { url: string; index: Record<string, number>; tileW: number; tileH: number; cols: number } | null;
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
  dbPersistent: null,
  pickSources: ['files'],
  view: 'home',
  projects: [],
  history: null,
  draft: null,
  draftInvalid: false,
  assetUi: {},
  importing: [],
  selection: [],
  time: ZERO,
  playing: false,
  zoom: 60,
  snapping: true,
  ripple: false,
  autoKey: false,
  saveState: 'saved',
  exportOpen: false,
  exportState: { phase: 'idle' },
  notice: null,
  phoneTab: null,
  leftTab: 'media',
  captionJob: { phase: 'idle' },
  busy: null,
  fxThumbs: null,
}));

/** The project to show: the live drag preview if there is one, otherwise the committed state. */
export const selectProject = (s: AppState): Project | null => s.draft ?? s.history?.present ?? null;
export const useProject = (): Project | null => useStore(selectProject);

/**
 * The playhead, for a part of the interface that needs it only some of the time. While `live` is
 * false the part is not drawn again as the playhead moves, which is what keeps playback smooth.
 * Handlers must read the time fresh (`controller.propTime`, `useStore.getState().time`).
 */
export function useTime(live = true): Rational {
  return useStore((s) => (live ? s.time : ZERO));
}
