import type { Capabilities, CapabilityProblem, PlatformKind } from './types';

async function canEncodeVideo(codec: string): Promise<boolean> {
  if (typeof VideoEncoder === 'undefined') return false;
  try {
    const r = await VideoEncoder.isConfigSupported({ codec, width: 1920, height: 1080, bitrate: 8_000_000, framerate: 30 });
    return r.supported === true;
  } catch {
    return false;
  }
}

/** Sizes tried, largest first: 16K, 8K, 4K, 1080p. */
const SIZES: readonly [number, number][] = [[15360, 8640], [7680, 4320], [3840, 2160], [1920, 1080]];

/** The largest of those sizes any of the given codec strings can be encoded at (short side), or 0. */
async function largestEncode(codecs: readonly string[]): Promise<number> {
  if (typeof VideoEncoder === 'undefined') return 0;
  for (const [width, height] of SIZES) {
    for (const codec of codecs) {
      try {
        // Bitrate scaled to the size; some encoders refuse a config whose bitrate is far too low or high.
        const r = await VideoEncoder.isConfigSupported({ codec, width, height, bitrate: Math.round(width * height * 2.4), framerate: 30 });
        if (r.supported === true) return height;
      } catch {
        /* try the next one */
      }
    }
  }
  return 0;
}

async function canEncodeAudio(codec: string): Promise<boolean> {
  if (typeof AudioEncoder === 'undefined') return false;
  try {
    const r = await AudioEncoder.isConfigSupported({ codec, sampleRate: 48000, numberOfChannels: 2, bitrate: 128_000 });
    return r.supported === true;
  } catch {
    return false;
  }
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
  const [maxAvc, maxHevc, maxVp9, maxAv1] = await Promise.all([
    largestEncode(['avc1.64003E', 'avc1.640034', 'avc1.640028']),
    largestEncode(['hvc1.1.6.H186.B0', 'hvc1.1.6.L183.B0', 'hvc1.1.6.L120.90']),
    largestEncode(['vp09.00.62.08', 'vp09.00.40.08']),
    largestEncode(['av01.0.20M.08', 'av01.0.16M.08', 'av01.0.08M.08']),
  ]);
  const [gpu, avc, hevc, vp9, av1, aac, opus] = await Promise.all([
    detectGpu(),
    canEncodeVideo('avc1.640028'),
    canEncodeVideo('hvc1.1.6.L120.90'),
    canEncodeVideo('vp09.00.40.08'),
    canEncodeVideo('av01.0.08M.08'),
    canEncodeAudio('mp4a.40.2'),
    canEncodeAudio('opus'),
  ]);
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
    encode: { avc, hevc, vp9, av1, aac, opus },
    maxEncode: { avc: maxAvc, hevc: maxHevc, vp9: maxVp9, av1: maxAv1 },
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
