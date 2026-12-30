/// <reference lib="webworker" />
import { env, pipeline } from '@huggingface/transformers';
// The runtime is shipped with the app (not fetched from a CDN), so recognition works offline
// once a model has been downloaded, and inside the Windows and Android apps.
// The files are copied from the onnxruntime-web package by scripts/prepare-ort.mjs.
import ortModule from '../assets/ort/ort-wasm-simd-threaded.asyncify.mjs?url';
import ortWasm from '../assets/ort/ort-wasm-simd-threaded.asyncify.wasm?url';
import { STT_MODELS, type SttRequest, type SttResponse, type SttWord } from './stt-protocol';

const post = (msg: SttResponse) => (self as unknown as Worker).postMessage(msg);

env.allowLocalModels = false;
const onnx = env.backends.onnx as { wasm?: { wasmPaths?: unknown; numThreads?: number } };
if (onnx.wasm) onnx.wasm.wasmPaths = { mjs: new URL(ortModule, self.location.href).href, wasm: new URL(ortWasm, self.location.href).href };

type Transcriber = (audio: Float32Array, options: Record<string, unknown>) => Promise<{ text: string; chunks?: { text: string; timestamp: [number, number | null] }[] }>;
let transcriber: Transcriber | null = null;

async function load(modelId: string): Promise<void> {
  const model = STT_MODELS.find((m) => m.id === modelId);
  if (!model) throw new Error(`Unknown model ${modelId}`);
  const gpu = !!(await (navigator as Navigator & { gpu?: GPU }).gpu?.requestAdapter().catch(() => null));
  // Download progress summed over the model's files.
  const files = new Map<string, { loaded: number; total: number }>();
  const progress_callback = (p: { status: string; file?: string; loaded?: number; total?: number }) => {
    if (p.status !== 'progress' || !p.file) return;
    files.set(p.file, { loaded: p.loaded ?? 0, total: p.total ?? 0 });
    let loaded = 0;
    let total = 0;
    for (const f of files.values()) {
      loaded += f.loaded;
      total += f.total;
    }
    post({ type: 'progress', loaded, total });
  };
  const make = (device: 'webgpu' | 'wasm') =>
    pipeline('automatic-speech-recognition', model.repo, {
      device,
      // On the GPU the encoder runs in full precision (quantised encoders lose accuracy there);
      // on the CPU everything is 8-bit so it fits and runs on phones.
      dtype: device === 'webgpu' ? { encoder_model: 'fp32', decoder_model_merged: 'q4' } : 'q8',
      progress_callback,
    } as never) as unknown as Promise<Transcriber>;
  let device: 'webgpu' | 'wasm' = gpu ? 'webgpu' : 'wasm';
  try {
    transcriber = await make(device);
  } catch (err) {
    if (device === 'wasm') throw err;
    console.warn('[stt] WebGPU model failed to start, using the CPU:', err);
    device = 'wasm';
    transcriber = await make(device);
  }
  post({ type: 'ready', device });
}

async function transcribe(audio: Float32Array, language: string | null): Promise<SttWord[]> {
  if (!transcriber) throw new Error('Model not loaded');
  const seconds = audio.length / 16000;
  const out = await transcriber(audio, { return_timestamps: 'word', task: 'transcribe', ...(language ? { language } : {}) });
  const words: SttWord[] = [];
  for (const c of out.chunks ?? []) {
    const text = c.text.trim();
    if (!text) continue;
    const start = Math.min(Math.max(0, c.timestamp[0] ?? 0), seconds);
    const end = Math.min(Math.max(start, c.timestamp[1] ?? start + 0.2), seconds);
    words.push({ text, start, end });
  }
  return words;
}

self.onmessage = async (ev: MessageEvent<SttRequest>) => {
  const msg = ev.data;
  try {
    if (msg.type === 'load') await load(msg.model);
    else post({ type: 'result', id: msg.id, words: await transcribe(msg.audio, msg.language) });
  } catch (err) {
    post({ type: 'error', id: msg.type === 'transcribe' ? msg.id : undefined, message: err instanceof Error ? err.message : String(err) });
  }
};
