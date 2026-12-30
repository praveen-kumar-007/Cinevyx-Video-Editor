import { type Id, type Project, frameTime, projectDuration, toSeconds } from '@cinevyx/core';
import {
  AudioSample, AudioSampleSource, CanvasSource, Mp4OutputFormat, Output, Quality, StreamTarget, WavOutputFormat, WebMOutputFormat,
  canEncodeVideo, getFirstEncodableAudioCodec, type AudioCodec, type StreamTargetChunk,
} from 'mediabunny';
import { EngineError, type ExportResult, type ExportSettings, MIX_CHANNELS, MIX_RATE } from '../protocol';
import type { Renderer } from '../render/renderer';
import { Compositor } from '../worker/composition';
import { Mixer } from '../worker/mixer';
import type { MediaReader } from './reader';

export interface ExportJob {
  cancelled: boolean;
}

/**
 * Renders the project frame by frame through the same compositor, renderer and mixer the
 * preview uses, and encodes the result. Output is streamed to the file handle.
 */
export async function runExport(
  project: Project,
  assets: ReadonlyMap<Id, MediaReader>,
  renderer: Renderer,
  settings: ExportSettings,
  handle: FileSystemFileHandle,
  job: ExportJob,
  onProgress: (frame: number, total: number) => void,
): Promise<ExportResult> {
  const started = performance.now();
  const fps = project.frameRate;
  const fpsNum = fps.n / fps.d;
  const durationSec = toSeconds(projectDuration(project));
  const totalFrames = Math.ceil(durationSec * fpsNum - 1e-6);
  if (totalFrames <= 0) throw new EngineError('empty-timeline', 'There is nothing on the timeline to export');
  const audioOnly = settings.container === 'm4a' || settings.container === 'wav';
  if (!audioOnly && !(await canEncodeVideo(settings.videoCodec, { width: settings.width, height: settings.height, bitrate: settings.videoBitrate }))) {
    throw new EngineError('cannot-encode', `This device cannot encode ${settings.videoCodec} at ${settings.width}x${settings.height}`);
  }

  const format = settings.container === 'webm' ? new WebMOutputFormat() : settings.container === 'wav' ? new WavOutputFormat() : new Mp4OutputFormat();
  const writable = await handle.createWritable();
  const output = new Output({ format, target: new StreamTarget(writable as WritableStream<StreamTargetChunk>, { chunked: true }) });

  let videoSource: CanvasSource | null = null;
  if (!audioOnly) {
    renderer.resize(settings.width, settings.height);
    videoSource = new CanvasSource(renderer.canvas, {
      codec: settings.videoCodec,
      quality: new Quality({ bitrate: settings.videoBitrate }),
      keyFrameInterval: 2,
      latencyMode: 'quality',
    });
    output.addVideoTrack(videoSource, { frameRate: fpsNum });
  }

  const hasAudio = project.tracks.some((t) => t.kind === 'audio' && !t.muted && t.clips.length > 0);
  let audioSource: AudioSampleSource | null = null;
  let audioCodec: AudioCodec | null = null;
  if (audioOnly && !hasAudio) throw new EngineError('empty-timeline', 'There is no sound on the timeline to export');
  if (hasAudio) {
    audioCodec = settings.container === 'wav' ? 'pcm-s16' : await getFirstEncodableAudioCodec(format.getSupportedAudioCodecs(), {
      numberOfChannels: MIX_CHANNELS,
      sampleRate: MIX_RATE,
      bitrate: settings.audioBitrate,
    });
    if (audioCodec) {
      audioSource = new AudioSampleSource({ codec: audioCodec, quality: new Quality({ bitrate: settings.audioBitrate }) });
      output.addAudioTrack(audioSource);
    }
  }

  const compositor = new Compositor(assets);
  compositor.setProject(project);
  const mixer = new Mixer(assets);
  mixer.setProject(project);

  await output.start();
  const frameDur = 1 / fpsNum;
  let frames = 0;

  const videoTask = (async () => {
    if (!videoSource) return;
    for (let i = 0; i < totalFrames; i++) {
      if (job.cancelled) return;
      const t = frameTime(i, fps);
      const frame = await compositor.frameAt(t, true, settings.height);
      try {
        renderer.render(frame.items, toSeconds(t));
      } finally {
        frame.release();
      }
      await videoSource.add(toSeconds(t), frameDur);
      frames = i + 1;
      if (frames % 5 === 0 || frames === totalFrames) onProgress(frames, totalFrames);
    }
    videoSource.close();
  })();

  const audioTask = (async () => {
    if (!audioSource) return;
    const total = Math.round(totalFrames * frameDur * MIX_RATE);
    const CHUNK = 4800;
    for (let pos = 0; pos < total; pos += CHUNK) {
      if (job.cancelled) return;
      if (audioOnly) onProgress(Math.round((pos / total) * totalFrames), totalFrames);
      const n = Math.min(CHUNK, total - pos);
      const [l, r] = await mixer.mix(pos, n);
      const planar = new Float32Array(n * 2);
      planar.set(l, 0);
      planar.set(r, n);
      const sample = new AudioSample({ data: planar, format: 'f32-planar', numberOfChannels: MIX_CHANNELS, sampleRate: MIX_RATE, timestamp: pos / MIX_RATE });
      try {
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
  } finally {
    compositor.dispose();
    mixer.reset();
  }

  const file = await handle.getFile();
  return { frames, bytes: file.size, elapsedMs: Math.round(performance.now() - started), videoCodec: settings.videoCodec, audioCodec, backend: renderer.backend };
}
