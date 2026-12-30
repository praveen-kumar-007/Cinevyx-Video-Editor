import type { Capabilities } from './types';

/** What the device's encoders can do. Slow to find out, so it is measured in a worker and remembered. */
export type EncoderSupport = Pick<Capabilities, 'encode' | 'maxEncode'>;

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

export async function probeEncoders(): Promise<EncoderSupport> {
  const [avc, hevc, vp9, av1, aac, opus] = await Promise.all([
    canEncodeVideo('avc1.640028'),
    canEncodeVideo('hvc1.1.6.L120.90'),
    canEncodeVideo('vp09.00.40.08'),
    canEncodeVideo('av01.0.08M.08'),
    canEncodeAudio('mp4a.40.2'),
    canEncodeAudio('opus'),
  ]);
  const [maxAvc, maxHevc, maxVp9, maxAv1] = await Promise.all([
    avc ? largestEncode(['avc1.64003E', 'avc1.640034', 'avc1.640028']) : 0,
    hevc ? largestEncode(['hvc1.1.6.H186.B0', 'hvc1.1.6.L183.B0', 'hvc1.1.6.L120.90']) : 0,
    vp9 ? largestEncode(['vp09.00.62.08', 'vp09.00.40.08']) : 0,
    av1 ? largestEncode(['av01.0.20M.08', 'av01.0.16M.08', 'av01.0.08M.08']) : 0,
  ]);
  return { encode: { avc, hevc, vp9, av1, aac, opus }, maxEncode: { avc: maxAvc, hevc: maxHevc, vp9: maxVp9, av1: maxAv1 } };
}
