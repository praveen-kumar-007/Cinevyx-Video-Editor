import type { Rational } from './time';

/** Bump when the saved shape changes, and add a migration in project-io.ts. */
export const FORMAT_VERSION = 1;

export type Id = string;
export type TrackKind = 'video' | 'audio';

export interface Asset {
  id: Id;
  name: string;
  kind: 'video' | 'audio' | 'image';
  /** Images have no natural duration; they get a default when placed. */
  duration: Rational;
  sizeBytes: number;
  video: { width: number; height: number; frameRate: Rational; rotation: 0 | 90 | 180 | 270; codec: string } | null;
  audio: { sampleRate: number; channels: number; codec: string } | null;
}

export interface Clip {
  id: Id;
  assetId: Id;
  /** Position on the timeline. */
  start: Rational;
  /** Length on the timeline. */
  duration: Rational;
  /** Where in the source the clip begins. */
  sourceIn: Rational;
  /** Clips that came from the same source placement (picture and its sound) share a link id. */
  linkId: Id | null;
  /** 0 to 1 for video opacity, 0 to 2 for audio gain. */
  level: number;
}

export interface Track {
  id: Id;
  kind: TrackKind;
  name: string;
  /** Sorted by start; clips on one track never overlap. */
  clips: Clip[];
  muted: boolean;
  locked: boolean;
  hidden: boolean;
}

export interface Marker {
  id: Id;
  time: Rational;
  label: string;
  color: string;
}

export interface Project {
  formatVersion: number;
  id: Id;
  name: string;
  canvas: { width: number; height: number };
  frameRate: Rational;
  assets: Record<Id, Asset>;
  /** Video tracks are drawn in order: later tracks appear on top. */
  tracks: Track[];
  markers: Marker[];
}

let counter = 0;
/** Short unique id. Random part plus a counter so ids made in the same millisecond differ. */
export function newId(prefix = ''): Id {
  counter = (counter + 1) % 0xffff;
  const rand = Math.floor(Math.random() * 0xffffffff).toString(36).padStart(7, '0');
  return `${prefix}${Date.now().toString(36)}${rand}${counter.toString(36)}`;
}
