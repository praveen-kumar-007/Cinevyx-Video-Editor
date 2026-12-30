import type { Id, Project, Rational } from '@cinevyx/core';
import type { RendererBackend } from './render/renderer';

/** What the engine learns about a file when it is imported. */
export interface MediaInfo {
  name: string;
  sizeBytes: number;
  kind: 'video' | 'audio' | 'image';
  container: string;
  duration: Rational;
  video: {
    codec: string;
    /** Display size after rotation. */
    width: number;
    height: number;
    rotation: 0 | 90 | 180 | 270;
    frameRate: Rational;
  } | null;
  audio: { codec: string; sampleRate: number; channels: number } | null;
}

export type VideoCodecChoice = 'avc' | 'hevc' | 'vp9' | 'av1';

export interface ExportSettings {
  /** `m4a` and `wav` are sound only. */
  container: 'mp4' | 'webm' | 'm4a' | 'wav';
  videoCodec: VideoCodecChoice;
  width: number;
  height: number;
  /** Video bitrate in bits per second. */
  videoBitrate: number;
  audioBitrate: number;
}

export interface ExportResult {
  frames: number;
  bytes: number;
  elapsedMs: number;
  videoCodec: string;
  audioCodec: string | null;
  backend: RendererBackend;
}

export interface Snapshot {
  width: number;
  height: number;
  /** RGBA, top row first. */
  pixels: ArrayBuffer;
}

export interface Waveform {
  /** Peak level (0 to 1) per bucket. */
  peaks: Float32Array;
  bucketsPerSecond: number;
}

/** Requests that get exactly one reply. */
export type EngineCall =
  /** `previewMax`: longest side of the preview picture in pixels (smaller on phones, where the screen is small and the GPU weaker). */
  | { type: 'init'; canvas: OffscreenCanvas; prefer?: RendererBackend; previewMax?: number }
  | { type: 'addAsset'; assetId: Id; file: File }
  | { type: 'removeAsset'; assetId: Id }
  | { type: 'snapshot'; t: Rational; maxWidth: number }
  | { type: 'thumbnails'; assetId: Id; times: number[]; height: number }
  | { type: 'waveform'; assetId: Id; bucketsPerSecond: number }
  | { type: 'export'; settings: ExportSettings; handle: FileSystemFileHandle }
  /** The timeline's mixed sound between two times, as mono samples at `rate` (for speech recognition). */
  | { type: 'mixAudio'; fromSec: number; toSec: number; rate: 16000 }
  /** Integrated loudness of one clip's sound, in LUFS (-Infinity for silence). */
  | { type: 'clipLoudness'; clipId: Id }
  | { type: 'fxSelfTest' }
  | { type: 'fxThumbnails'; t: Rational };

export interface EngineReplies {
  init: { backend: RendererBackend };
  addAsset: MediaInfo;
  removeAsset: null;
  snapshot: Snapshot;
  thumbnails: ImageBitmap[];
  waveform: Waveform;
  export: ExportResult;
  mixAudio: Float32Array;
  clipLoudness: number;
  fxSelfTest: FxTestResult[];
  fxThumbnails: FxThumbnails;
}

/** Small previews of every effect applied to the current frame, packed into one picture. */
export interface FxThumbnails {
  sprite: Blob;
  /** Effect ids in tile order, left to right then top to bottom. */
  ids: string[];
  tileW: number;
  tileH: number;
  cols: number;
}

/** Result of compiling and rendering one effect on the active back end (used by the automated tests). */
export interface FxTestResult {
  id: string;
  kind: 'effect' | 'filter' | 'transition';
  /** Compiler message, or null when the shader compiled. */
  error: string | null;
  /** Mean colour of each cell of an 8 x 6 grid over the rendered frame (R, G, B per cell). */
  cells: number[];
  /** Mean per-pixel difference from the untouched picture (largest over a few moments in time). */
  change: number;
  /** Largest single-pixel difference from the untouched picture, for effects that touch only a few pixels. */
  peak: number;
  /** Transitions: mean per-pixel difference from the incoming picture at 40%. */
  changeB?: number;
  /** For transitions: the same grid at progress 0 and 1, which must equal the outgoing and incoming pictures. */
  start?: number[];
  end?: number[];
}

/** One-way commands. */
export type EngineCommand =
  | { type: 'setProject'; project: Project }
  | { type: 'seek'; t: Rational; seq: number }
  | { type: 'play'; playId: number; from: Rational; anchorEpochMs: number }
  | { type: 'anchor'; playId: number; anchorEpochMs: number }
  | { type: 'pause' }
  | { type: 'cancelExport' };

export type ToWorker = ({ id: number } & EngineCall) | ({ id?: undefined } & EngineCommand);

export type FromWorker =
  | { type: 'reply'; id: number; ok: true; value: unknown }
  | { type: 'reply'; id: number; ok: false; error: string; code?: string }
  /** Position report. Carries the seek it answers or the playback it belongs to, so stale ones can be dropped. */
  | { type: 'time'; timeUs: number; seq?: number; playId?: number }
  | { type: 'audio'; playId: number; timestamp: number; sampleRate: number; channels: Float32Array[] }
  | { type: 'ended'; playId: number }
  | { type: 'exportProgress'; frame: number; totalFrames: number }
  | { type: 'error'; message: string };

/** Error with a stable code the interface can translate. */
export class EngineError extends Error {
  constructor(readonly code: 'unsupported-format' | 'no-video' | 'cannot-decode' | 'cannot-encode' | 'cancelled' | 'no-media' | 'empty-timeline' | 'internal', message: string) {
    super(message);
    this.name = 'EngineError';
  }
}

/** All audio is mixed at this rate and channel count, for preview and export alike. */
export const MIX_RATE = 48000;
export const MIX_CHANNELS = 2;
