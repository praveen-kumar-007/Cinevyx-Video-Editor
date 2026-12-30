import { type Rational, fromSeconds, rat } from '@cinevyx/core';
import { ALL_FORMATS, AudioSampleSink, BlobSource, Input, type InputAudioTrack, type InputVideoTrack, VideoSampleSink } from 'mediabunny';
import { EngineError, type MediaInfo } from '../protocol';

const COMMON_RATES: readonly Rational[] = [
  rat(24000, 1001), rat(24), rat(25), rat(30000, 1001), rat(30), rat(48), rat(50), rat(60000, 1001), rat(60),
  rat(120), rat(15), rat(12), rat(10),
];

/** Turns a measured frame rate into an exact fraction, preferring standard rates. */
export function frameRateToRational(fps: number): Rational {
  for (const r of COMMON_RATES) if (Math.abs(r.n / r.d - fps) < 0.01) return r;
  return rat(Math.max(1, Math.round(fps * 1000)), 1000);
}

const IMAGE_TYPES = /^image\/(png|jpeg|webp|gif|avif|bmp)$/;
const IMAGE_EXT = /\.(png|jpe?g|webp|gif|avif|bmp)$/i;

/** One imported file. Video and audio are streamed from the Blob; nothing is loaded whole. */
export class MediaReader {
  private constructor(
    private readonly input: Input | null,
    readonly info: MediaInfo,
    readonly videoTrack: InputVideoTrack | null,
    readonly audioTrack: InputAudioTrack | null,
    /** Decoded picture for image assets. */
    readonly image: ImageBitmap | null,
  ) {}

  static async open(file: File): Promise<MediaReader> {
    if (IMAGE_TYPES.test(file.type) || (!file.type && IMAGE_EXT.test(file.name))) return MediaReader.openImage(file);
    const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
    try {
      if (!(await input.canRead())) throw new EngineError('unsupported-format', `Unrecognised file format: ${file.name}`);
      const format = await input.getFormat();
      const videoTrack = await input.getPrimaryVideoTrack();
      let audioTrack = await input.getPrimaryAudioTrack();
      if (videoTrack && !(await videoTrack.canDecode())) {
        throw new EngineError('cannot-decode', `This device cannot decode ${(await videoTrack.getCodec()) ?? 'this video codec'}`);
      }
      if (audioTrack && !(await audioTrack.canDecode())) {
        if (!videoTrack) throw new EngineError('cannot-decode', `This device cannot decode ${(await audioTrack.getCodec()) ?? 'this audio codec'}`);
        audioTrack = null;
      }
      if (!videoTrack && !audioTrack) throw new EngineError('no-video', 'No playable video or audio track');
      const duration = await input.computeDuration();
      let video: MediaInfo['video'] = null;
      if (videoTrack) {
        const metrics = await videoTrack.computeFrameRateMetrics();
        video = {
          codec: (await videoTrack.getCodec()) ?? 'unknown',
          width: await videoTrack.getDisplayWidth(),
          height: await videoTrack.getDisplayHeight(),
          rotation: await videoTrack.getRotation(),
          frameRate: frameRateToRational(metrics.bestGuessFrameRate),
        };
      }
      const info: MediaInfo = {
        name: file.name,
        sizeBytes: file.size,
        kind: videoTrack ? 'video' : 'audio',
        container: format.name,
        duration: fromSeconds(duration),
        video,
        audio: audioTrack
          ? { codec: (await audioTrack.getCodec()) ?? 'unknown', sampleRate: await audioTrack.getSampleRate(), channels: await audioTrack.getNumberOfChannels() }
          : null,
      };
      return new MediaReader(input, info, videoTrack, audioTrack, null);
    } catch (err) {
      input.dispose();
      throw err;
    }
  }

  private static async openImage(file: File): Promise<MediaReader> {
    let image: ImageBitmap;
    try {
      image = await createImageBitmap(file, { imageOrientation: 'from-image' });
    } catch {
      throw new EngineError('unsupported-format', `Cannot read image: ${file.name}`);
    }
    const info: MediaInfo = {
      name: file.name,
      sizeBytes: file.size,
      kind: 'image',
      container: file.type || 'image',
      duration: rat(5),
      video: { codec: 'image', width: image.width, height: image.height, rotation: 0, frameRate: rat(30) },
      audio: null,
    };
    return new MediaReader(null, info, null, null, image);
  }

  videoSink(): VideoSampleSink {
    if (!this.videoTrack) throw new EngineError('no-video', 'No video track');
    return new VideoSampleSink(this.videoTrack);
  }

  audioSink(): AudioSampleSink | null {
    return this.audioTrack ? new AudioSampleSink(this.audioTrack) : null;
  }

  dispose(): void {
    this.input?.dispose();
    this.image?.close();
  }
}
