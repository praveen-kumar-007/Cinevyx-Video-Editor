import { FORMAT_VERSION, type Id, type Project, type Track, defaultAudio, defaultTransform, newId } from './model';
import { FPS, type Rational } from './time';

export function createProject(name: string, canvas = { width: 1920, height: 1080 }, frameRate: Rational = FPS.f30): Project {
  return {
    formatVersion: FORMAT_VERSION,
    id: newId('p'),
    name,
    canvas,
    frameRate,
    assets: {},
    tracks: [createTrack('video', 'V1'), createTrack('audio', 'A1')],
    markers: [],
  };
}

export function createTrack(kind: Track['kind'], name: string): Track {
  return { id: newId('t'), kind, name, clips: [], muted: false, locked: false, hidden: false };
}

export class ProjectFormatError extends Error {
  constructor(readonly code: 'not-a-project' | 'too-new', message: string) {
    super(message);
    this.name = 'ProjectFormatError';
  }
}

/** Upgrades from version N to N+1. Index 0 upgrades version 1 files, and so on. */
const MIGRATIONS: ((doc: Record<string, unknown>) => Record<string, unknown>)[] = [
  // 1 -> 2: clips gain a kind, a transform and an animatable volume; the single "level" is split
  // into opacity (video tracks) and volume (audio tracks).
  (doc) => ({
    ...doc,
    tracks: (doc['tracks'] as { kind: string; clips: Record<string, unknown>[] }[]).map((t) => ({
      ...t,
      clips: t.clips.map(({ level, ...c }) => {
        const lvl = typeof level === 'number' ? level : 1;
        return {
          ...c,
          kind: 'media',
          transform: { ...defaultTransform(), opacity: { v: t.kind === 'video' ? lvl : 1 } },
          volume: { v: t.kind === 'audio' ? lvl : 1 },
        };
      }),
    })),
  }),
  // 2 -> 3: clips gain an effect stack and an incoming transition.
  (doc) => ({
    ...doc,
    tracks: (doc['tracks'] as { clips: Record<string, unknown>[] }[]).map((t) => ({
      ...t,
      clips: t.clips.map((c) => ({ ...c, effects: [], transitionIn: null })),
    })),
  }),
  // 3 -> 4: blend mode on every clip; speed, reverse and freeze on media clips.
  (doc) => ({
    ...doc,
    tracks: (doc['tracks'] as { clips: Record<string, unknown>[] }[]).map((t) => ({
      ...t,
      clips: t.clips.map((c) => (c['kind'] === 'media' ? { ...c, blend: 'normal', speed: { n: 1, d: 1 }, reverse: false, freeze: false } : { ...c, blend: 'normal' })),
    })),
  }),
  // 4 -> 5: text clips can be captions with word timing and a highlight colour.
  (doc) => ({
    ...doc,
    tracks: (doc['tracks'] as { clips: Record<string, unknown>[] }[]).map((t) => ({
      ...t,
      clips: t.clips.map((c) => (c['kind'] === 'text' ? { ...c, caption: false, words: null, text: { ...(c['text'] as object), highlight: '' } } : c)),
    })),
  }),
  // 5 -> 6: media clips gain sound processing settings.
  (doc) => ({
    ...doc,
    tracks: (doc['tracks'] as { clips: Record<string, unknown>[] }[]).map((t) => ({
      ...t,
      clips: t.clips.map((c) => (c['kind'] === 'media' ? { ...c, audio: defaultAudio() } : c)),
    })),
  }),
];

export function serializeProject(p: Project): string {
  return JSON.stringify(p);
}

/** Parses a saved project, upgrading older versions. Rejects files from a newer Cinevyx. */
export function parseProject(json: string): Project {
  let doc: Record<string, unknown>;
  try {
    doc = JSON.parse(json) as Record<string, unknown>;
  } catch {
    throw new ProjectFormatError('not-a-project', 'This is not a Cinevyx project file');
  }
  const version = doc?.['formatVersion'];
  if (typeof version !== 'number' || !Array.isArray(doc['tracks']) || typeof doc['assets'] !== 'object') {
    throw new ProjectFormatError('not-a-project', 'This is not a Cinevyx project file');
  }
  if (version > FORMAT_VERSION) throw new ProjectFormatError('too-new', 'This project was made with a newer version of Cinevyx');
  for (let v = version; v < FORMAT_VERSION; v++) doc = MIGRATIONS[v - 1]!(doc);
  doc['formatVersion'] = FORMAT_VERSION;
  return doc as unknown as Project;
}

/**
 * Gives a project and its assets fresh ids. Used when opening a project file, so an imported
 * copy never shares stored media with the project it was saved from.
 */
export function withFreshIds(p: Project): { project: Project; assetIds: Map<Id, Id> } {
  const assetIds = new Map<Id, Id>();
  for (const id of Object.keys(p.assets)) assetIds.set(id, newId('a'));
  const project: Project = {
    ...p,
    id: newId('p'),
    assets: Object.fromEntries(Object.values(p.assets).map((a) => [assetIds.get(a.id)!, { ...a, id: assetIds.get(a.id)! }])),
    tracks: p.tracks.map((t) => ({ ...t, clips: t.clips.map((c) => (c.kind === 'media' ? { ...c, assetId: assetIds.get(c.assetId) ?? c.assetId } : c)) })),
  };
  return { project, assetIds };
}
