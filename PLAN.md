# Cinevyx Video Editor: Plan

Last updated: 2026-12-30

## 1. Goal

One codebase that produces a Chrome web app (installable PWA), a Windows installer and an Android
.apk/.aab. Every listed feature must work on real video files. Status per platform is tracked
honestly in FEATURES.md; nothing is marked done without a test on that platform.

## 2. This computer (inspected 2026-12-30)

| Item | Found | Verdict |
|---|---|---|
| OS | Windows 11 Home 64-bit, build 26300 | OK |
| CPU | Intel Core i5-13420H, 8 cores / 12 threads | OK |
| RAM | 15.6 GB | OK; keep Gradle and Vite from running at the same time as big exports |
| GPU | NVIDIA RTX 3050 6 GB Laptop + Intel UHD | WebGPU capable; NVENC and QSV both testable. AMF (AMD) cannot be tested here |
| Disk | 124 GB free on C: | OK |
| Node | 26.9.0, npm 11.19.1 | OK (Vite 8 and Electron 45 need 22.12 or newer) |
| Git | 2.55 | OK |
| Chrome, Edge | Installed | OK for Playwright and manual tests |
| pnpm | Missing | Installed by me (npm global) |
| JDK | Missing | JDK 21 (Temurin) installed to `C:\Users\impra\cinevyx-tools\jdk21` |
| Android SDK | Missing | Command-line tools installed to `C:\Users\impra\cinevyx-tools\android-sdk` |
| FFmpeg / ffprobe | Missing | LGPL build installed to `C:\Users\impra\cinevyx-tools\ffmpeg` |
| Python | Missing (Store stub only) | Not needed |

You approved installing the missing tools into your user folder (no admin rights).

Things only you can provide:
- An Android phone with USB debugging for real-device tests (an emulator on this PC can check the
  UI but not MediaCodec speed or thermal behaviour).
- A Play Store upload keystore password when we reach signing (I generate the keystore, you keep it).
- Optional: a Windows code-signing certificate. Without one the installer works but shows a
  SmartScreen warning.
- Gemini and ElevenLabs API keys for testing cloud AI in Milestone 5.

## 3. Decisions already made

| Decision | Choice | Why |
|---|---|---|
| Database | SQLite (official WASM build) on OPFS, in a worker | Your choice. Version history, search and 500+ clip projects need real queries. IndexedDB is kept only as a fallback where OPFS sync access is missing |
| App ID | `com.cinevyx.editor` | Your choice. Fixed forever once published |
| Native FFmpeg | LGPL build, run as a separate process | Your choice. Hardware encoders plus system encoders; app is not bound by GPL |
| Tool installs | All, in `C:\Users\impra\cinevyx-tools` | Your choice |

## 4. Stack, with versions checked on npm on 2026-12-30

| Area | Choice | Version | Licence |
|---|---|---|---|
| Language | TypeScript, strict | 7.1 | Apache-2.0 |
| Monorepo | pnpm workspaces | latest | MIT |
| UI | React, Vite, Tailwind CSS, Zustand | 19.3, 8.4, 4.3, 5.1 | MIT |
| Media I/O | Mediabunny | 1.66 | MPL-2.0 (usable commercially; changes to its own files must be shared) |
| Decode/encode | WebCodecs in workers | browser | n/a |
| Rendering | WebGPU with WebGL2 fallback | browser | n/a |
| Audio | Web Audio + AudioWorklet | browser | n/a |
| Database | @sqlite.org/sqlite-wasm on OPFS | 3.55 | Apache-2.0 wrapper, SQLite public domain |
| Local AI | onnxruntime-web, @huggingface/transformers | 1.31, 4.4 | MIT, Apache-2.0 |
| Text shaping | The browser engine's own shaper (HarfBuzz inside Chromium), via canvas text in the worker | n/a | n/a |
| PWA | vite-plugin-pwa (Workbox) | 2.0 | MIT |
| Windows | Electron, electron-builder | 45, 26 | MIT |
| Android | Capacitor + Kotlin plugins (Media3) | 9.2 | MIT, Apache-2.0 |
| Tests | Vitest, Playwright | 5.1, 1.66 | MIT, Apache-2.0 |

### Changes from the brief, and why

0. **Text shaping uses the browser's shaper, not a bundled HarfBuzz.** All three platforms are
   Chromium, whose canvas text already runs HarfBuzz. Drawing titles with canvas text inside the
   engine worker gives correct Devanagari with far less code, and preview and export share it.
   Tests check conjuncts and matras by measuring rendered glyphs.

1. **ffmpeg.wasm is not bundled by default.** The published `@ffmpeg/core` is GPL-2.0-or-later,
   which conflicts with the "commercial-use licences only" rule and with the LGPL choice.
   Replacement: Mediabunny handles MP4, MOV, WebM, MKV, MP3, WAV, OGG, FLAC natively. For formats
   WebCodecs cannot decode I will use an LGPL-configured WASM libav build (libav.js LGPL variant or
   our own build), loaded on demand. On Windows the native LGPL FFmpeg handles everything.
2. **SQLite instead of IndexedDB for projects** (your request). OPFS still holds media and proxies.
3. **Shaders are written once in WGSL** and translated to GLSL for the WebGL2 fallback at build
   time, so rule 2 (one shader set) holds on both back ends. The translator choice is tested in
   Milestone 0; if it proves unreliable, the fallback is hand-paired WGSL/GLSL with a test that
   renders both and compares pixels.
4. **`ffmpeg-static` (GPL build) is not used.** Tests use the LGPL FFmpeg in the tools folder.

## 5. Architecture

```
apps/web  apps/desktop (Electron)  apps/android (Capacitor)
     \           |                     /
              packages/ui        React interface, desktop and touch layouts
                  |
   packages/engine   packages/ai      render graph, audio graph, decode, export / models, providers
                  |
             packages/core            timeline model, commands, project format, time maths (no DOM)
                  |
           packages/platform          one interface: files, export, key storage, share, hardware
             web | windows | android implementations
```

- **Time**: rational numbers (`{num, den}` with integer maths) for all positions and durations.
  Frame rates such as 30000/1001 stay exact. No floating-point seconds in core.
- **Commands**: every edit is a command object with `apply` and `invert`. Commands can be grouped
  into one transaction, which is how the chat editor gives a single undo.
- **Project format**: versioned JSON with migrations. A `.cinevyx` file is a ZIP holding
  `project.json`, thumbnails and optionally the media, so it moves between phone and PC.
- **Storage**: SQLite on OPFS stores projects, snapshots (version history), the media index,
  templates and brand kits. Media files and proxies are plain OPFS files, or handles to the
  user's own files through the File System Access API. Source media is never modified.
- **Render graph**: one graph evaluated per frame. Preview draws it to a canvas; export draws the
  same graph to an offscreen target and feeds frames to the encoder. Frame-match tests compare
  the two.
- **Workers**: decode workers per source, an export worker, a waveform worker, an AI worker and
  the database worker. The UI thread only draws the interface.
- **Plug-ins**: effects, transitions, filters and AI providers register through a manifest
  (id, parameters, shader or handler). Built-ins use the same registry.
- **Capability detection** at start: WebGPU, WebCodecs codecs, OPFS, cross-origin isolation,
  memory, hardware encoders. Features that cannot run show the reason and an alternative.
- **Headers**: COOP `same-origin` and COEP `require-corp` in dev, in production hosting config
  and in Electron and Capacitor, so multi-threaded WASM works.
- **Native speed**: Windows export can hand the encoded stream to native FFmpeg (NVENC, QSV, AMF).
  Android heavy exports go to a Kotlin plugin using Media3 Transformer / MediaCodec inside a
  foreground service. Frames still come from the same render graph, so the look is identical.

## 6. Risks

| Risk | Impact | Response |
|---|---|---|
| Scope: the feature list is several product-years of work | Not everything will be "done" on all three platforms quickly | Milestones each ship a runnable app; FEATURES.md shows real status; depth before breadth |
| WebCodecs HEVC/AV1 encode varies by device | Missing codecs on some machines | Detect at start, offer H.264 or native export |
| Android WebView WebGPU and WebCodecs support varies by device and WebView version | Preview may fall back to WebGL2; some phones fail | Milestone 0 proves it on your phone; native Media3 export path as backup |
| Devanagari shaping on GPU text | Broken conjuncts would be unacceptable | Shape with HarfBuzz, rasterise from font outlines, test against reference renders |
| Local AI model size and speed on phones | Slow or out-of-memory | Small/large model tiers, on-demand download, clear progress and cancel |
| Model licences (many are non-commercial) | Legal | Only Apache/MIT/BSD-style models; each recorded in THIRD_PARTY.md before use |
| H.264/HEVC patents | Legal | Use platform and hardware encoders (WebCodecs, MediaCodec, NVENC/QSV/AMF/Media Foundation) rather than shipping software encoders |
| 8K export and 30-minute projects on 16 GB RAM | Memory | Streaming everywhere, proxies, bounded frame caches, soak tests |
| Cloud provider APIs change | Broken adapters | Read official docs before writing each adapter; adapters are plug-ins |
| Unreliable network on this PC (npm resets seen) | Slow installs | Retries, pnpm store cache, pinned lockfile |
| Things I cannot test here: AMD AMF, real phone, iOS (out of scope) | Unknown behaviour | Marked "partial" with the reason until tested |

## 7. Milestones

Each milestone ends with a runnable app on all three platforms, tests, screenshots at desktop and
phone sizes, ffprobe checks of exports, a FEATURES.md update and a git commit.

0. **Proof**: decode, preview and export one short clip in Chrome, in an .exe and in an .apk.
   Proves WebGPU/WebGL2, WebCodecs, Mediabunny, SQLite on OPFS, isolation headers, Electron and
   Capacitor packaging, native FFmpeg call.
1. **Core editor**: import, media library, timeline, preview, split, trim, undo/redo, save,
   autosave, MP4 export.
2. **Motion and sound**: keyframes and graph editor, speed, masks, text (with Hindi), audio tools,
   phone layout.
3. **Look**: effects, transitions, filters, colour tools, scopes, chroma key, tracking.
4. **Captions and local AI**: speech to text, word highlighting, subtitle formats, background
   removal, scene and silence detection, reframe.
5. **Cloud AI and smart editing**: Gemini and ElevenLabs adapters, chat editor, transcript
   editing, long-to-Shorts, story builder.
6. **Finish**: templates, brand kits, plug-in loading, native export speed, batch queue, signed
   installers, user guide.

## 7a. Milestone 0 result (2026-12-30)

| Platform | Result |
|---|---|
| Web (Chrome) | Proven. Open, preview, play, frame-step, export MP4 (H.264 + AAC) and WebM (VP9 + Opus). ffprobe confirms codec, size, frame rate, exact frame count and A/V start within one frame. Exported frame matches the preview frame. WebGL2 fallback matches WebGPU within 2/255. SQLite on OPFS persists. Cross-origin isolated |
| Windows (.exe) | Proven on the packaged app. Same checks, WebGPU on the NVIDIA GPU, bundled FFprobe verifies exports, working encoders found: h264_nvenc, hevc_nvenc, h264_qsv, hevc_qsv, h264_mf. Installer: 177 MB, unsigned |
| Android (.apk, .aab) | Builds (debug .apk 7 MB, release .aab 3.6 MB unsigned). Not run: no phone connected, and the emulator needs "Windows Hypervisor Platform", which is off on this PC |

Stack problems found and settled:

- **Shader translation**: decided on hand-paired WGSL and GLSL with a pixel-parity test, not a
  build-time translator. Simpler, no extra dependency, and the test catches drift.
- **ffmpeg.wasm** is GPL: not used (section 4).
- **Electron pinned to 45.8.2**: pnpm's release-age guard rejected 45.8.3 (published that day).
- **Save dialog on Windows**: the app uses the browser save picker inside Electron. It cannot be
  clicked by automated tests, so "export straight to a chosen file" is verified by hand only.
  Milestone 6 replaces it with a native stream to disk, which is also what native FFmpeg
  export needs.
- **Android WebView isolation**: headers are sent, but whether the WebView reports
  `crossOriginIsolated` is unknown until a phone test. If not, multi-threaded WASM is
  unavailable there and local AI will use WebGPU or native code on Android.
- **WebGPU adapter choice**: Chrome on Windows ignores the high-performance hint and picked the
  Intel GPU; the Windows app forces the NVIDIA GPU.

## 7b. Milestone 1 result (2026-12-30)

Working editor on Web and Windows: projects (create, list, reopen, delete), import of video,
audio and images, multi-track timeline (drag to move, drag edges to trim, snapping, ripple, roll,
split, delete, markers, lock, mute, hide), undo and redo, inspector, autosave to SQLite, media
kept in OPFS, export of the whole timeline with mixed audio, export presets, portable .cinevyx
file, installable offline PWA, English and Hindi.

Tests: 28 unit tests, 22 browser tests (desktop and phone sizes), 1 offline PWA test, 3 tests on
the packaged .exe. Measured: 500 clips, 13 to 27 ms per live drag update.

Not finished in Milestone 1 and carried forward:

- Proxies (to Milestone 2).
- Slip and slide have tested logic but no interface gesture yet.
- Audio resampling uses linear interpolation; fine for preview, to be replaced by a windowed
  resampler before the audio milestone is called done.
- Stored media is copied into app storage on import (doubles disk use for the session's files).
  On Windows this should become a reference to the original file (Milestone 6, native file access).
- Media deleted from a project stays in app storage until the project is deleted.
- Android: everything is in the .apk but nothing has been run on a device.

## 7c. Milestones 2 and 3 so far (2026-12-30)

Done on Web (and present in the Windows and Android builds):

- **Model**: project format 3 with migrations from 1 and 2. Clips carry a transform, an effect
  stack and an incoming transition; every number can be keyframed with linear, hold or Bezier
  easing, and keyframes follow the pictures through split and trim.
- **Text**: titles on text tracks, nine bundled OFL families covering Devanagari and Latin,
  outline, shadow, background box, alignment.
- **Effects engine**: effects are written once in a strict WGSL subset ("CXSL") and compiled
  automatically for WebGPU and WebGL2. The render graph runs each layer's effect chain at
  working resolution, composites with transforms, and blends transitions between full-canvas
  targets. 85 effects, 43 filters, 62 transitions, all original.
- **Self-test**: one automated test compiles and renders all 190 on both back ends, compares
  them, and checks that every transition starts on the outgoing clip and ends on the incoming.

Still open in Milestone 2: speed and reverse, freeze frame, proxies, graph editor, on-canvas
transform handles, text templates and animations, gradient and glow text, curved text, audio
tools (EQ, compressor, limiter, loudness, ducking, beat detection, voice effects, recording),
touch gestures on phones, grouping and compound clips.

Still open in Milestone 3: curves, LUT import, scopes, colour match, colour wheels, per-hue
HSL, stabilisation, temporal denoise, motion tracking, blend modes, adjustment and sticker
tracks, multicam.

## 8. Testing

- Vitest for core (time maths, commands, ripple/roll/slip/slide, migrations) and engine units.
- Generated test videos (FFmpeg `testsrc`, frame counters, sync beeps) so results are exact.
- Playwright drives the real app in Chrome at desktop and phone sizes and takes screenshots.
- Frame-match tests: preview frame vs exported frame at the same time, with a pixel tolerance.
- ffprobe checks on every export: codec, size, frame rate, duration, audio sync.
- Performance checks: 500-clip timeline, 3-layer 1080p30 preview, long-project soak.
