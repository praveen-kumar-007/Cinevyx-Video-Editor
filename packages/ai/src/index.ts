import { type SttModel, type SttRequest, type SttResponse, type SttWord } from './stt-protocol';

export { STT_MODELS, type SttModel, type SttWord } from './stt-protocol';

/** Languages offered for captions: Whisper code and the name in that language. */
export const STT_LANGUAGES: readonly { code: string; name: string }[] = [
  { code: 'hi', name: 'हिन्दी' }, { code: 'en', name: 'English' }, { code: 'bn', name: 'বাংলা' }, { code: 'mr', name: 'मराठी' }, { code: 'ta', name: 'தமிழ்' },
  { code: 'te', name: 'తెలుగు' }, { code: 'gu', name: 'ગુજરાતી' }, { code: 'kn', name: 'ಕನ್ನಡ' }, { code: 'ml', name: 'മലയാളം' }, { code: 'pa', name: 'ਪੰਜਾਬੀ' },
  { code: 'ur', name: 'اردو' }, { code: 'ne', name: 'नेपाली' }, { code: 'es', name: 'Español' }, { code: 'fr', name: 'Français' }, { code: 'ar', name: 'العربية' },
];

/**
 * Speech to text that runs on this device. The model is downloaded once from Hugging Face and
 * kept in the browser's cache; the audio itself never leaves the device.
 */
export class SpeechToText {
  private readonly worker: Worker;
  private nextId = 1;
  private readonly pending = new Map<number, { resolve: (w: SttWord[]) => void; reject: (e: Error) => void }>();
  private loading: { resolve: (d: 'webgpu' | 'wasm') => void; reject: (e: Error) => void } | null = null;
  private onProgress: ((loaded: number, total: number) => void) | null = null;

  constructor() {
    this.worker = new Worker(new URL('./stt.worker.ts', import.meta.url), { type: 'module', name: 'cinevyx-stt' });
    this.worker.onmessage = (ev: MessageEvent<SttResponse>) => {
      const msg = ev.data;
      if (msg.type === 'progress') this.onProgress?.(msg.loaded, msg.total);
      else if (msg.type === 'ready') this.loading?.resolve(msg.device);
      else if (msg.type === 'result') {
        this.pending.get(msg.id)?.resolve(msg.words);
        this.pending.delete(msg.id);
      } else if (msg.id !== undefined) {
        this.pending.get(msg.id)?.reject(new Error(msg.message));
        this.pending.delete(msg.id);
      } else this.loading?.reject(new Error(msg.message));
    };
    this.worker.onerror = (ev) => {
      const err = new Error(ev.message || 'Speech recognition stopped unexpectedly');
      this.loading?.reject(err);
      for (const p of this.pending.values()) p.reject(err);
      this.pending.clear();
    };
  }

  private send(msg: SttRequest, transfer: Transferable[] = []): void {
    this.worker.postMessage(msg, transfer);
  }

  /** Downloads (first time) and starts the model. Resolves with where it runs. */
  load(model: SttModel['id'], onProgress: (loaded: number, total: number) => void): Promise<'webgpu' | 'wasm'> {
    this.onProgress = onProgress;
    return new Promise((resolve, reject) => {
      this.loading = { resolve, reject };
      this.send({ type: 'load', model });
    });
  }

  /** Words in up to 30 seconds of mono 16 kHz audio. */
  transcribe(audio: Float32Array, language: string | null): Promise<SttWord[]> {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.send({ type: 'transcribe', id, audio, language }, [audio.buffer]);
    });
  }

  /** Stops at once, also in the middle of a download or a recognition. */
  dispose(): void {
    this.worker.terminate();
    const err = new Error('cancelled');
    this.loading?.reject(err);
    for (const p of this.pending.values()) p.reject(err);
    this.pending.clear();
  }
}
