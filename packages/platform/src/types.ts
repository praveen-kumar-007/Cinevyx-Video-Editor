export type PlatformKind = 'web' | 'windows' | 'android';

export interface Capabilities {
  platform: PlatformKind;
  webgpu: boolean;
  webgl2: boolean;
  gpuName: string | null;
  webcodecs: boolean;
  /** Codecs the device can encode at 1080p, checked with WebCodecs. */
  encode: { avc: boolean; hevc: boolean; vp9: boolean; av1: boolean; aac: boolean; opus: boolean };
  /**
   * Largest export each video encoder accepts on this device, as the short side in pixels
   * (2160 is 4K, 4320 is 8K, 8640 is 16K). 0 when the codec is not available.
   */
  maxEncode: { avc: number; hevc: number; vp9: number; av1: number };
  /** Longest side of a picture the graphics hardware can hold. */
  maxTexture: number;
  opfs: boolean;
  fileSystemAccess: boolean;
  crossOriginIsolated: boolean;
  offscreenCanvas: boolean;
  cores: number;
  /** Approximate device memory in GB when the browser reports it. */
  memoryGb: number | null;
  touch: boolean;
  /** Native helpers (FFmpeg on Windows, MediaCodec on Android) when wrapped. */
  nativeExport: boolean;
}

/** A reason a required feature is missing, with what the user can do instead. */
export interface CapabilityProblem {
  id: 'no-webcodecs' | 'no-gpu' | 'no-opfs' | 'no-h264-encode' | 'not-isolated' | 'no-offscreen';
  blocking: boolean;
}

export interface ExportTarget {
  handle: FileSystemFileHandle;
  name: string;
  /** `user-file`: written straight to a file the user picked. `app-storage`: private storage, needs delivery. */
  location: 'user-file' | 'app-storage';
}

export interface ProbeStream {
  type: 'video' | 'audio';
  codec: string;
  width?: number;
  height?: number;
  frameRate?: string;
  frames?: number;
  sampleRate?: number;
  channels?: number;
  durationSec?: number;
}

export interface ProbeResult {
  tool: string;
  format: string;
  durationSec: number;
  sizeBytes: number;
  streams: ProbeStream[];
}

export interface DbClient {
  /** True when the database is stored on disk (OPFS). False means it lives in memory only. */
  readonly persistent: boolean;
  readonly sqliteVersion: string;
  exec(sql: string, params?: readonly (string | number | null | Uint8Array)[]): Promise<Record<string, unknown>[]>;
}

/** `gallery`: the phone's photo and video picker. `files`: the file browser (also the only way to pick sound files). */
export type PickSource = 'gallery' | 'files';

export interface Platform {
  readonly kind: PlatformKind;
  detectCapabilities(): Promise<Capabilities>;
  /** Slow part of detection: what the encoders support and at what sizes. Runs beside start-up. */
  detectEncoders(): Promise<Pick<Capabilities, 'encode' | 'maxEncode'>>;
  /** Where media can be picked from on this device. More than one means the interface asks the user. */
  mediaSources(): Promise<PickSource[]>;
  /** Opens the system picker (the gallery or the file browser). Returns an empty list if the user cancels. */
  pickMediaFiles(source?: PickSource): Promise<File[]>;
  /** Where an export will be written. Returns null if the user cancels. */
  createExportTarget(suggestedName: string, mime: string, description?: string): Promise<ExportTarget | null>;
  /** Lets the user choose a `.cinevyx` project file. Null if they cancel. */
  pickProjectFile(): Promise<File | null>;
  /** Hands a finished export to the user (download, reveal or share, depending on platform). */
  deliverExport(target: ExportTarget): Promise<'saved' | 'downloaded' | 'shared'>;
  /** Checks a finished file with native FFprobe where it exists. Null when not available. */
  probeExport(target: ExportTarget): Promise<ProbeResult | null>;
  openDb(): Promise<DbClient>;
}
