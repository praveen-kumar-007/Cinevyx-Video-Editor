import type { Rational } from './time';

/** Bump when the saved shape changes, and add a migration in project-io.ts. */
export const FORMAT_VERSION = 6;

export type Id = string;
/** `fx` tracks hold adjustment clips, whose effects apply to everything drawn beneath them. */
export type TrackKind = 'video' | 'audio' | 'text' | 'fx';

/** How a layer's colours combine with what is beneath it. */
export type BlendMode = 'normal' | 'multiply' | 'screen' | 'overlay' | 'soft-light' | 'add' | 'darken' | 'lighten' | 'difference';
export const BLEND_MODES: readonly BlendMode[] = ['normal', 'multiply', 'screen', 'overlay', 'soft-light', 'add', 'darken', 'lighten', 'difference'];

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

/** How a keyframe eases into the next one: straight, a jump, or a cubic Bezier (x1, y1, x2, y2). */
export type Ease = 'linear' | 'hold' | readonly [number, number, number, number];

export interface Keyframe {
  /** Time measured from the start of the clip. May lie outside the clip after a trim. */
  t: Rational;
  v: number;
  ease: Ease;
}

/** A number that can change over time. Without keys it is simply `v`. */
export interface Anim {
  v: number;
  /** Sorted by time. When present, the value comes from the keys. */
  keys?: Keyframe[];
}

export interface Transform {
  /** Centre offset from the canvas centre, as a fraction of canvas width (x) and height (y). */
  x: Anim;
  y: Anim;
  /** 1 = media fitted inside the canvas; text at its set size. */
  scale: Anim;
  /** Degrees, clockwise. */
  rotation: Anim;
  /** 0 to 1. */
  opacity: Anim;
}

export type AnimProp = keyof Transform | 'volume';

/** One effect or filter applied to a clip. `type` names a plug-in in the engine's registry. */
export interface EffectInstance {
  id: Id;
  type: string;
  enabled: boolean;
  /** Number settings, each animatable. Missing ones use the plug-in's default. */
  values: Record<string, Anim>;
  /** Colour settings as #rrggbb. */
  colors: Record<string, string>;
}

/** How a clip arrives from the clip before it on the same track. Centred on the cut. */
export interface TransitionIn {
  type: string;
  duration: Rational;
}

export interface TextProps {
  content: string;
  font: string;
  weight: 400 | 700;
  /** Text height as a fraction of the canvas height, so it looks the same at any export size. */
  size: number;
  color: string;
  align: 'left' | 'center' | 'right';
  lineHeight: number;
  /** Outline width as a fraction of the text size; 0 for none. */
  strokeWidth: number;
  strokeColor: string;
  /** Shadow blur and offset as fractions of the text size; blur 0 and offset 0 for none. */
  shadowBlur: number;
  shadowOffset: number;
  shadowColor: string;
  /** Box behind the text; empty string for none. */
  background: string;
  /** Colour of the word being spoken, for captions with word timing; empty string for none. */
  highlight: string;
}

/** A caption word with its time measured from the start of its clip. */
export interface TimedWord {
  text: string;
  t0: Rational;
  t1: Rational;
}

interface ClipBase {
  id: Id;
  /** Position on the timeline. */
  start: Rational;
  /** Length on the timeline. */
  duration: Rational;
  /** Clips that came from the same source placement (picture and its sound) share a link id. */
  linkId: Id | null;
  transform: Transform;
  /** Applied in order, first to last. */
  effects: EffectInstance[];
  transitionIn: TransitionIn | null;
  blend: BlendMode;
}

/** Sound processing of one clip. The defaults change nothing. Levels are in decibels. */
export interface AudioSettings {
  /** Lengths of the fade at each end of the clip. */
  fadeIn: Rational;
  fadeOut: Rational;
  /** Three-band equaliser: bass (200 Hz shelf), presence (1 kHz bell), treble (4 kHz shelf). -12 to +12. */
  eqLow: number;
  eqMid: number;
  eqHigh: number;
  /** Evens out loud and quiet parts: above the threshold, level rises only 1 dB for every `ratio` dB. */
  compressor: boolean;
  compThreshold: number;
  compRatio: number;
  /** Mutes what is quieter than the threshold (room hiss between words). */
  gate: boolean;
  gateThreshold: number;
}

export const defaultAudio = (): AudioSettings => ({
  fadeIn: { n: 0, d: 1 }, fadeOut: { n: 0, d: 1 }, eqLow: 0, eqMid: 0, eqHigh: 0, compressor: false, compThreshold: -20, compRatio: 4, gate: false, gateThreshold: -50,
});

export interface MediaClip extends ClipBase {
  kind: 'media';
  assetId: Id;
  /** Where in the source the clip begins. */
  sourceIn: Rational;
  /** Gain: 1 is unchanged, 2 is double. Used on audio tracks. */
  volume: Anim;
  audio: AudioSettings;
  /** Playback rate: 2 plays twice as fast. The clip covers `duration * speed` of its source. */
  speed: Rational;
  /** Plays the covered part of the source backwards. */
  reverse: boolean;
  /** Holds the single source frame at `sourceIn` for the whole clip. */
  freeze: boolean;
}

/** Has no picture of its own: its effects are applied to the picture built up beneath it. */
export interface AdjustClip extends ClipBase {
  kind: 'adjust';
}

export interface TextClip extends ClipBase {
  kind: 'text';
  text: TextProps;
  /** True for captions (made from speech or a subtitle file); these are what subtitle export writes. */
  caption: boolean;
  /** Word timing, when the caption came from speech recognition. Lines up with the words of `text.content`. */
  words: TimedWord[] | null;
}

export type Clip = MediaClip | TextClip | AdjustClip;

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
  /** Drawn in order: later tracks appear on top. */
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

export const defaultTransform = (): Transform => ({ x: { v: 0 }, y: { v: 0 }, scale: { v: 1 }, rotation: { v: 0 }, opacity: { v: 1 } });

export const defaultText = (content: string): TextProps => ({
  content,
  font: 'Mukta',
  weight: 700,
  size: 0.08,
  color: '#ffffff',
  align: 'center',
  lineHeight: 1.25,
  strokeWidth: 0.08,
  strokeColor: '#000000',
  shadowBlur: 0,
  shadowOffset: 0,
  shadowColor: '#000000',
  background: '',
  highlight: '',
});

export function makeMediaClip(init: { id: Id; assetId: Id; start: Rational; duration: Rational; sourceIn: Rational; linkId?: Id | null }): MediaClip {
  return { kind: 'media', id: init.id, assetId: init.assetId, start: init.start, duration: init.duration, sourceIn: init.sourceIn, linkId: init.linkId ?? null, transform: defaultTransform(), effects: [], transitionIn: null, blend: 'normal', volume: { v: 1 }, audio: defaultAudio(), speed: { n: 1, d: 1 }, reverse: false, freeze: false };
}

export function makeTextClip(init: { id: Id; start: Rational; duration: Rational; content: string }): TextClip {
  return { kind: 'text', id: init.id, start: init.start, duration: init.duration, linkId: null, transform: defaultTransform(), effects: [], transitionIn: null, blend: 'normal', text: defaultText(init.content), caption: false, words: null };
}

export function makeAdjustClip(init: { id: Id; start: Rational; duration: Rational }): AdjustClip {
  return { kind: 'adjust', id: init.id, start: init.start, duration: init.duration, linkId: null, transform: defaultTransform(), effects: [], transitionIn: null, blend: 'normal' };
}
