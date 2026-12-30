import { frameTime, toSeconds } from '@cinevyx/core';
import {
  AudioSampleSource, CanvasSource, Mp4OutputFormat, Output, Quality, StreamTarget, WebMOutputFormat,
  canEncodeVideo, getFirstEncodableAudioCodec, type AudioCodec, type StreamTargetChunk,
} from 'mediabunny';
import { EngineError, type ExportResult, type ExportSettings } from '../protocol';
import type { Renderer } from '../render/renderer';
import type { MediaReader } from './reader';

export interface ExportJob {
  cancelled: boolean;
}

/**
 * Renders the media through the given renderer (the same one the preview uses) and encodes it.
 * Output is streamed to the file handle; frames are never accumulated in memory.
 */
export async function runExport(
  reader: MediaReader,
  renderer: Renderer,
  settings: ExportSettings,
  handle: FileSystemFileHandle,
  job: ExportJob,
  onProgress: (frame: number, total: number) => void,
): Promise<ExportResult> {
  const started = performance.now();
  const { info } = reader;
  if (!info.video) throw new EngineError('no-video', 'Nothing to export: no video track');
  if (!(await canEncodeVideo(settings.videoCodec, { width: settings.width, height: settings.height, bitrate: settings.videoBitrate }))) {
    throw new EngineError('cannot-encode', `This device cannot encode ${settings.videoCodec} at ${settings.width}x${settings.height}`);
  }

  const format = settings.container === 'mp4' ? new Mp4OutputFormat() : new WebMOutputFormat();
  const writable = await handle.createWritable();
  const output = new Output({ format, target: new StreamTarget(writable as WritableStream<StreamTargetChunk>, { chunked: true }) });

  renderer.resize(settings.width, settings.height);
  const fpsNum = settings.frameRate.n / settings.frameRate.d;
  const videoSource = new CanvasSource(renderer.canvas, {
    codec: settings.videoCodec,
    quality: new Quality({ bitrate: settings.videoBitrate }),
    keyFrameInterval: 2,
    latencyMode: 'quality',
  });
  output.addVideoTrack(videoSource, { frameRate: fpsNum });

  const audioSink = reader.audioSink();
  let audioSource: AudioSampleSource | null = null;
  let audioCodec: AudioCodec | null = null;
  if (audioSink && info.audio) {
    audioCodec = await getFirstEncodableAudioCodec(format.getSupportedAudioCodecs(), {
      numberOfChannels: info.audio.channels,
      sampleRate: info.audio.sampleRate,
      bitrate: settings.audioBitrate,
    });
    if (audioCodec) {
      audioSource = new AudioSampleSource({ codec: audioCodec, quality: new Quality({ bitrate: settings.audioBitrate }) });
      output.addAudioTrack(audioSource);
    }
  }

  await output.start();
  const durationSec = toSeconds(info.duration);
  const totalFrames = Math.max(1, Math.floor(durationSec * fpsNum + 1e-6));
  const frameDur = 1 / fpsNum;
  let frames = 0;

  const videoTask = (async () => {
    const sink = reader.videoSink();
    function* times(): Generator<number> {
      for (let i = 0; i < totalFrames; i++) yield toSeconds(frameTime(i, settings.frameRate));
    }
    let i = 0;
    for await (const sample of sink.samplesAtTimestamps(times())) {
      try {
        if (job.cancelled) return;
        if (sample) {
          const frame = sample.toVideoFrame();
          try {
            renderer.render([{ source: frame, width: frame.displayWidth, height: frame.displayHeight, rotation: sample.rotation, opacity: 1 }]);
          } finally {
            frame.close();
          }
        } else {
          renderer.render([]);
        }
        await videoSource.add(toSeconds(frameTime(i, settings.frameRate)), frameDur);
        frames = ++i;
        if (i % 5 === 0 || i === totalFrames) onProgress(i, totalFrames);
      } finally {
        sample?.close();
      }
    }
    videoSource.close();
  })();

  const audioTask = (async () => {
    if (!audioSink || !audioSource) return;
    for await (const sample of audioSink.samples(0, totalFrames * frameDur)) {
      try {
        if (job.cancelled) return;
        await audioSource.add(sample);
      } finally {
        sample.close();
      }
    }
    audioSource.close();
  })();

  try {
    await Promise.all([videoTask, audioTask]);
    if (job.cancelled) throw new EngineError('cancelled', 'Export cancelled');
    await output.finalize();
  } catch (err) {
    await output.cancel().catch(() => undefined);
    await writable.abort().catch(() => undefined);
    throw err;
  }

  const file = await handle.getFile();
  return {
    frames,
    bytes: file.size,
    elapsedMs: Math.round(performance.now() - started),
    videoCodec: settings.videoCodec,
    audioCodec,
    backend: renderer.backend,
  };
}
