# Third-party software, models, fonts and media

Every item shipped in Cinevyx or used to build it. Add a row in the same commit that introduces
a dependency. Only licences that allow commercial use are accepted. No GPL code is shipped.

## Shipped in the app

| Item | Version | Licence | Used for | Notes |
|---|---|---|---|---|
| React, React DOM | 19.3 | MIT | Interface | |
| Zustand | 5.1 | MIT | Interface state | |
| Tailwind CSS | 4.3 | MIT | Styles (build-time; generated CSS ships) | |
| Mediabunny | 1.66 | MPL-2.0 | Reading and writing MP4, MOV, WebM, MKV and audio files | File-level copyleft: changes to Mediabunny's own files must be published. We use it unmodified |
| SQLite (WASM build, `@sqlite.org/sqlite-wasm`) | 3.55 | Public domain (SQLite), Apache-2.0 (wrapper) | Project database on OPFS | |
| Workbox runtime (inside the generated service worker) | 7.4 | MIT | Offline cache for the web app | |
| Transformers.js (`@huggingface/transformers`) | 4.4 | Apache-2.0 | Runs the speech model on the device | |
| ONNX Runtime Web | 1.31 | MIT | Neural network runtime (WebGPU and WASM); shipped inside the app, not loaded from a CDN | |
| Electron | 45.8 | MIT | Windows app shell | Bundles Chromium (BSD-style) and Node.js (MIT); their notices ship in the installer as `LICENSES.chromium.html` |
| FFmpeg, FFprobe (BtbN `win64-lgpl-shared` build) | 9.1 | LGPL-3.0-or-later (built with `--enable-version3`, without `--enable-gpl` or `--enable-nonfree`) | Windows only: file checks, hardware-encoder detection, later native export | Run as separate programs, dynamically linked DLLs shipped unmodified next to them so users can replace them. Licence text ships in `resources/ffmpeg`. Source: https://github.com/FFmpeg/FFmpeg at the tagged version; build scripts: https://github.com/BtbN/FFmpeg-Builds |
| Model Context Protocol SDK (`@modelcontextprotocol/sdk`), Zod, playwright-core | 1.32, 4.6, 1.66 | MIT, MIT, Apache-2.0 | MCP server (`apps/mcp`) only; not part of the web, Windows or Android apps | |
| Capacitor (core, android) | 9.2 | MIT | Android app shell | |
| AndroidX libraries (appcompat, core, webkit and others) | see `apps/android/android/variables.gradle` | Apache-2.0 | Android app shell | |
| Kotlin standard library | bundled with the Android Gradle Plugin | Apache-2.0 | Android plugins | |

## Codecs and patents

Cinevyx does not ship its own H.264, HEVC or AAC software encoders. Encoding and decoding go
through what the device already provides:

- Web and Android: the browser's or WebView's WebCodecs, which call the system and hardware codecs.
- Windows: Chromium's WebCodecs (Media Foundation and GPU encoders), and FFmpeg calling NVENC,
  Quick Sync, AMF or Media Foundation.

The bundled FFmpeg build includes `libopenh264` (BSD-2-Clause, Cisco). Cisco's patent cover
applies only to Cisco's own binary downloaded by the end user, so Cinevyx does not use that
encoder for exports; hardware and Media Foundation encoders are used instead. VP9, AV1 and Opus
are royalty-free.

## Build and test tools (not shipped)

| Item | Licence |
|---|---|
| TypeScript 7.1 | Apache-2.0 |
| Vite 8.4, @vitejs/plugin-react, @tailwindcss/vite | MIT |
| vite-plugin-pwa 2.0, workbox-build 7.4 | MIT |
| pnpm 12 | MIT |
| Vitest 5.1 | MIT |
| Playwright 1.66 | Apache-2.0 |
| electron-builder 26 (NSIS installer: zlib/libpng licence) | MIT |
| Capacitor CLI 9.2 | MIT |
| Gradle 9.8, Android Gradle Plugin 9.4 | Apache-2.0 |
| Android SDK (platform 37, build-tools 37, platform-tools) | Android SDK Licence Agreement (accepted on this PC on 2026-12-30) |
| Eclipse Temurin JDK 21 | GPL-2.0 with Classpath Exception (build tool only) |
| @webgpu/types | BSD-3-Clause |

## Considered and rejected

| Item | Licence | Why rejected |
|---|---|---|
| `@ffmpeg/core` (ffmpeg.wasm) | GPL-2.0-or-later | GPL; conflicts with the commercial-use rule. An LGPL WASM build will be used if a fallback decoder is needed |
| `ffmpeg-static` | GPL-3.0-or-later | GPL build of FFmpeg |

## Fonts (shipped)

All under the SIL Open Font License 1.1, which allows bundling in commercial software. Files are
unmodified copies from https://github.com/google/fonts; each licence text ships beside its font
in `packages/engine/assets/fonts/`.

| Family | Files | Copyright |
|---|---|---|
| Mukta | Regular, Bold | Ek Type |
| Noto Sans Devanagari | Variable | Google (Noto Project Authors) |
| Hind | Regular, Bold | Indian Type Foundry |
| Poppins | Regular, Bold | Indian Type Foundry |
| Baloo 2 | Variable | Ek Type |
| Tiro Devanagari Hindi | Regular | Tiro Typeworks |
| Yatra One | Regular | Catherine Leigh Schmidt |
| Rozha One | Regular | Indian Type Foundry |
| Kalam | Regular, Bold | Indian Type Foundry |

Text is shaped by the browser engine's own text stack (HarfBuzz inside Chromium, which is part
of the browser, Electron and the Android WebView), not by a separately bundled library.

## Models and media

No AI model is bundled. Models are downloaded on demand from Hugging Face, with the user's
knowledge (the captions panel says so and shows the size), and cached on the device.

| Model | Used for | Licence | Source |
|---|---|---|---|
| OpenAI Whisper (tiny, base, small, large-v3-turbo), ONNX builds with word timing | Captions from speech | MIT (OpenAI's weights and code). The ONNX conversions are published by the `onnx-community` organisation on Hugging Face without a separate licence statement; they are format conversions of the MIT weights | `onnx-community/whisper-{tiny,base,small,large-v3-turbo}_timestamped` |
 Test videos are generated by FFmpeg's own test sources
(`testsrc2`, `sine`) and are not shipped.

## Original work

The Cinevyx name, logo, interface design and all shaders are original to this project.

## Brand logo

`branding/logo.png` (the Cinevyx film-strip "C" with the name) was supplied by the project owner on 30 December 2026 as the brand logo. Every icon and splash image is generated from it by `scripts/gen-icons.mjs`. The owner is responsible for the rights to this image.
