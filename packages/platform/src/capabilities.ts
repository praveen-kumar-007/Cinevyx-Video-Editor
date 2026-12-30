import { type EncoderSupport, probeEncoders } from './encode-probe';
import type { Capabilities, CapabilityProblem, PlatformKind } from './types';

const SUPPORT_KEY = 'cinevyx.encoders.v1';

/** Encoder support measured on an earlier start of the same browser version, or null. */
function rememberedEncoders(): EncoderSupport | null {
  try {
    const saved = JSON.parse(globalThis.localStorage?.getItem(SUPPORT_KEY) ?? 'null') as { ua: string; support: EncoderSupport } | null;
    return saved && saved.ua === navigator.userAgent ? saved.support : null;
  } catch {
    return null;
  }
}

/**
 * What the encoders support and the largest frame each can take. Measured in a worker, because the
 * browser blocks the asking thread while it answers, and remembered for the next start.
 */
export async function detectEncoders(): Promise<EncoderSupport> {
  const remembered = rememberedEncoders();
  if (remembered) return remembered;
  let support: EncoderSupport;
  try {
    support = await new Promise<EncoderSupport>((resolve, reject) => {
      const worker = new Worker(new URL('./encode-probe.worker.ts', import.meta.url), { type: 'module', name: 'cinevyx-probe' });
      worker.onmessage = (e: MessageEvent<EncoderSupport>) => resolve(e.data);
      worker.onerror = () => { worker.terminate(); reject(new Error('probe worker failed')); };
    });
  } catch {
    support = await probeEncoders();
  }
  try {
    globalThis.localStorage?.setItem(SUPPORT_KEY, JSON.stringify({ ua: navigator.userAgent, support }));
  } catch {
    /* private mode: measure again next time */
  }
  return support;
}

async function detectGpu(): Promise<{ webgpu: boolean; webgl2: boolean; gpuName: string | null; maxTexture: number }> {
  let webgpu = false;
  let gpuName: string | null = null;
  let maxTexture = 0;
  try {
    const adapter = await navigator.gpu?.requestAdapter();
    if (adapter) {
      webgpu = true;
      maxTexture = adapter.limits.maxTextureDimension2D;
      const info = adapter.info;
      gpuName = [info?.vendor, info?.architecture, info?.device, info?.description].filter(Boolean).join(' ') || null;
    }
  } catch {
    webgpu = false;
  }
  let webgl2 = false;
  try {
    const gl = new OffscreenCanvas(1, 1).getContext('webgl2');
    if (gl) {
      webgl2 = true;
      if (!webgpu) maxTexture = Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)) || 0;
      if (!gpuName) {
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        if (ext) gpuName = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL));
      }
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
  } catch {
    webgl2 = false;
  }
  return { webgpu, webgl2, gpuName, maxTexture };
}

export async function detectCapabilities(platform: PlatformKind, nativeExport: boolean): Promise<Capabilities> {
  const gpu = await detectGpu();
  // Until `detectEncoders` has answered (at once when remembered): assume the common case, H.264 and
  // AAC at 1080p, so the first screen does not wait. The controller corrects it seconds later.
  const encoders: EncoderSupport = rememberedEncoders() ?? {
    encode: { avc: true, hevc: false, vp9: true, av1: false, aac: true, opus: true },
    maxEncode: { avc: 1080, hevc: 0, vp9: 1080, av1: 0 },
  };
  let opfs = false;
  try {
    await navigator.storage.getDirectory();
    opfs = true;
  } catch {
    opfs = false;
  }
  const nav = navigator as Navigator & { deviceMemory?: number };
  return {
    platform,
    ...gpu,
    webcodecs: typeof VideoDecoder !== 'undefined' && typeof VideoEncoder !== 'undefined',
    ...encoders,
    opfs,
    fileSystemAccess: 'showSaveFilePicker' in globalThis,
    crossOriginIsolated: globalThis.crossOriginIsolated === true,
    offscreenCanvas: typeof OffscreenCanvas !== 'undefined' && 'transferControlToOffscreen' in HTMLCanvasElement.prototype,
    cores: navigator.hardwareConcurrency || 1,
    memoryGb: nav.deviceMemory ?? null,
    touch: navigator.maxTouchPoints > 0,
    nativeExport,
  };
}

/** Problems the interface must explain. `blocking` means editing cannot work at all. */
export function findProblems(c: Capabilities): CapabilityProblem[] {
  const out: CapabilityProblem[] = [];
  if (!c.webcodecs) out.push({ id: 'no-webcodecs', blocking: true });
  if (!c.webgpu && !c.webgl2) out.push({ id: 'no-gpu', blocking: true });
  if (!c.offscreenCanvas) out.push({ id: 'no-offscreen', blocking: true });
  if (!c.opfs) out.push({ id: 'no-opfs', blocking: false });
  if (c.webcodecs && !c.encode.avc) out.push({ id: 'no-h264-encode', blocking: false });
  if (!c.crossOriginIsolated) out.push({ id: 'not-isolated', blocking: false });
  return out;
}
