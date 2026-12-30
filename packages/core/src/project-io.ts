import { FORMAT_VERSION, type Project, type Track, newId } from './model';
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
const MIGRATIONS: ((doc: Record<string, unknown>) => Record<string, unknown>)[] = [];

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
