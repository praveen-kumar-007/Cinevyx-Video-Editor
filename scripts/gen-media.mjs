// Generates the deterministic test videos used by the automated tests.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FFMPEG } from './tools.mjs';

const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'test-media');
mkdirSync(out, { recursive: true });

function run(args) {
  execFileSync(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', ...args], { stdio: 'inherit' });
}

/** The LGPL FFmpeg build has no x264, so try the H.264 encoders it does have. */
function h264(inputArgs, file) {
  const attempts = [
    ['-c:v', 'libopenh264', '-b:v', '6M'],
    ['-c:v', 'h264_mf', '-b:v', '6M'],
    ['-c:v', 'h264_nvenc', '-b:v', '6M'],
    ['-c:v', 'h264_qsv', '-b:v', '6M'],
  ];
  for (const enc of attempts) {
    try {
      run([...inputArgs, ...enc, '-g', '30', '-bf', '0', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '128k', '-ar', '48000', '-ac', '2', '-shortest', file]);
      console.log(`  ${file}  (${enc[1]})`);
      return;
    } catch {
      /* try the next encoder */
    }
  }
  throw new Error(`No H.264 encoder worked for ${file}`);
}

const src = (size, rate, dur) => ['-f', 'lavfi', '-i', `testsrc2=size=${size}:rate=${rate}:duration=${dur}`, '-f', 'lavfi', '-i', `sine=frequency=440:beep_factor=4:sample_rate=48000:duration=${dur}`];
const force = process.argv.includes('--force');
const want = (name) => force || !existsSync(join(out, name));

console.log('Generating test media in', out);
if (want('landscape-720p30.mp4')) h264(src('1280x720', '30', 5), join(out, 'landscape-720p30.mp4'));
if (want('portrait-1080p30.mp4')) h264(src('1080x1920', '30', 3), join(out, 'portrait-1080p30.mp4'));
if (want('ntsc-360p.mp4')) h264(src('640x360', '30000/1001', 3), join(out, 'ntsc-360p.mp4'));
if (want('vp9-360p.webm')) {
  run([...src('640x360', '25', 3), '-c:v', 'libvpx-vp9', '-b:v', '1M', '-c:a', 'libopus', '-shortest', join(out, 'vp9-360p.webm')]);
  console.log('  vp9-360p.webm');
}
if (want('silent-360p.mp4')) h264(['-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=30:duration=2', '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo'], join(out, 'silent-360p.mp4'));
if (want('rotated-90.mp4')) {
  // Same pictures as the landscape clip, flagged to be shown rotated by 90 degrees (like a phone recording).
  run(['-display_rotation', '90', '-i', join(out, 'landscape-720p30.mp4'), '-c', 'copy', join(out, 'rotated-90.mp4')]);
  console.log('  rotated-90.mp4');
}
if (want('tone.wav')) {
  run(['-f', 'lavfi', '-i', 'sine=frequency=880:sample_rate=44100:duration=4', '-ac', '1', join(out, 'tone.wav')]);
  console.log('  tone.wav');
}
if (want('photo.png')) {
  run(['-f', 'lavfi', '-i', 'testsrc2=size=800x600:rate=1:duration=1', '-frames:v', '1', join(out, 'photo.png')]);
  console.log('  photo.png');
}
if (want('speech-en.wav') && process.platform === 'win32') {
  // Real speech for the captions test, from the voice built into Windows.
  const wav = join(out, 'speech-en.wav').replaceAll("'", "''");
  const say = 'Hello everyone. Today we are going to edit a video together. The quick brown fox jumps over the lazy dog.';
  execFileSync('powershell', ['-NoProfile', '-Command', `Add-Type -AssemblyName System.Speech; $s = New-Object System.Speech.Synthesis.SpeechSynthesizer; $s.Rate = -1; $s.SetOutputToWaveFile('${wav}'); $s.Speak('${say}'); $s.Dispose()`], { stdio: 'inherit' });
  console.log('  speech-en.wav');
}
console.log('Done.');
