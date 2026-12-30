export interface SttModel {
  id: 'tiny' | 'base' | 'small' | 'turbo';
  /** Hugging Face repository (ONNX build of OpenAI Whisper with word timing). */
  repo: string;
  /** Rough download size in MB on a device with WebGPU. */
  sizeMb: number;
}

/** Small models for phones, larger ones for capable PCs. All are OpenAI Whisper (MIT licence). */
export const STT_MODELS: readonly SttModel[] = [
  { id: 'tiny', repo: 'onnx-community/whisper-tiny_timestamped', sizeMb: 120 },
  { id: 'base', repo: 'onnx-community/whisper-base_timestamped', sizeMb: 210 },
  { id: 'small', repo: 'onnx-community/whisper-small_timestamped', sizeMb: 580 },
  { id: 'turbo', repo: 'onnx-community/whisper-large-v3-turbo_timestamped', sizeMb: 1100 },
];

export type SttRequest =
  | { type: 'load'; model: SttModel['id'] }
  /** `audio` is mono at 16 kHz, at most 30 seconds. `language` is a Whisper code such as "hi", or null to detect. */
  | { type: 'transcribe'; id: number; audio: Float32Array; language: string | null };

export interface SttWord {
  text: string;
  /** Seconds from the start of the audio that was sent. */
  start: number;
  end: number;
}

export type SttResponse =
  | { type: 'progress'; loaded: number; total: number }
  | { type: 'ready'; device: 'webgpu' | 'wasm' }
  | { type: 'result'; id: number; words: SttWord[] }
  | { type: 'error'; id?: number; message: string };
