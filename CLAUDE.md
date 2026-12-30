# Cinevyx Video Editor: working rules

One codebase, three outputs: web (PWA), Windows (Electron), Android (Capacitor).
See PLAN.md for architecture and FEATURES.md for per-platform status.

## Toolchain (not on PATH by default)

Tools live in `C:\Users\impra\cinevyx-tools`:
- `jdk21` (set `JAVA_HOME` to it for Android builds)
- `android-sdk` (set `ANDROID_HOME` to it)
- `ffmpeg\bin\ffmpeg.exe`, `ffprobe.exe` (LGPL static build; used by tests and to generate test media)
- `ffmpeg-shared\bin` (LGPL shared-library build; copied into the Windows app by `prepare-ffmpeg`)

`scripts/env.ps1` and `scripts/env.sh` set these variables for manual shell work. The build and
test scripts find the tools themselves (`scripts/tools.mjs`, `apps/android/scripts/gradle.mjs`).

## Commands (run from the repo root)

| Command | What it does |
|---|---|
| `pnpm install` | Install everything |
| `pnpm dev` | Web app dev server with isolation headers |
| `pnpm build` | Type-check and build all packages and the web app |
| `pnpm test` | Vitest unit tests |
| `pnpm test:e2e` | Playwright tests in system Chrome (desktop and phone sizes); starts the dev server itself |
| `pnpm test:exe` | Same checks inside the Electron app. Needs `pnpm build` first. Set `CINEVYX_EXE` to a packaged .exe to test that instead |
| `pnpm android:install` | Install and start the debug .apk on a USB-connected phone |
| `pnpm test:android` | Same checks inside the app on that phone (skips if none is connected) |
| `node scripts/gen-icons.mjs` | Regenerate PNG icons from `apps/web/public/icon.svg` |
| `pnpm mcp` | Start the MCP server on stdio (`apps/mcp`); needs `pnpm build` first |
| `pnpm test:mcp` | MCP end-to-end test: a client edits and exports through the server |
| `pnpm test:ai` | Captions test with real speech recognition (downloads a 120 MB model each run) |
| `node tests/mcp-captions.test.mjs` | The same through the MCP server on the production build |
| `pnpm typecheck` | TypeScript strict check across the workspace |
| `pnpm media:gen` | Generate test videos into `test-media/` |
| `pnpm build:exe` | Windows installer in `apps/desktop/release/` |
| `pnpm build:apk` | Android debug .apk in `apps/android/android/app/build/outputs/apk/debug/` |
| `pnpm build:aab` | Android release .aab |

## Architecture rules (do not break)

1. Platform-specific work goes through `packages/platform` only. No `if (isElectron)` in ui, core or engine.
2. One render graph and one shader set drive preview and export on every platform.
3. Time is rational (`packages/core/src/time`). Never store or compute floating-point seconds.
4. Every edit is an undoable command. No direct mutation of project state from the UI.
5. Never modify source media. Never load a whole video into memory; stream.
6. Decode, waveforms, AI, database and export run in workers, with progress and cancel.
7. Capabilities are detected at start; unsupported features explain why and offer an alternative.
8. Effects, transitions, filters and AI providers register as plug-ins, including built-ins.
9. COOP/COEP headers must stay set in dev, production, Electron and Capacitor.
10. `packages/core` has no DOM, React or browser-only imports. It must run in Node for tests.

## Legal rules

- Original design, names, icons, shaders and templates only. Nothing copied from CapCut.
- Only commercially usable licences. No GPL code or GPL FFmpeg builds. Add every dependency,
  model, font and media file to THIRD_PARTY.md in the same commit that introduces it.
- API keys never appear in code, logs, project files or the database.

## Honesty rules

- No mock-ups, fake buttons or placeholder screens. If a feature is not built, it is not shown,
  or it is shown disabled with the reason.
- In FEATURES.md mark "done" for a platform only after testing on that platform. Otherwise
  "partial" or "not started", with the reason.

## Conventions

- TypeScript strict, no `any` without a comment explaining why.
- Interface text goes through the i18n tables (English and Hindi); no hard-coded UI strings.
- Project format changes need a version bump and a migration with a test.
- Commit at the end of each milestone, and at stable points inside one.

## MCP server (`apps/mcp`)

Runs TypeScript directly with Node's type stripping: no enums, no constructor parameter
properties, imports with the `.ts` extension. `src/inpage.ts` is serialised into the page, so
its function must be self-contained. New editor features reach assistants through the `edit`
tool automatically; update the command list in `server.ts` when a command is added.

## Things that bit us (keep in mind)

- pnpm 12 rejects packages published in the last day (`minimumReleaseAge`). Pin the previous
  version instead of relaxing the policy. Install scripts must be allowed in
  `pnpm-workspace.yaml` (`allowBuilds`); Electron's binary is fetched by
  `node apps/desktop/node_modules/electron/install.js` if the script did not run.
- Mediabunny: pass bitrates as `new Quality({ bitrate })`. `new Quality(number)` is a quality
  factor, not a bitrate.
- Playwright's `_electron.launch` cannot attach to the packaged .exe; the test connects over
  `--remote-debugging-port` instead.
- Tests use system Chrome (`channel: 'chrome'`); bundled Chromium has no H.264 or AAC.
- The network on this PC drops connections. Retry downloads; do not assume a failure is real
  until it repeats.
- Effects are written in CXSL, a strict WGSL subset translated to GLSL automatically
  (`packages/engine/src/fx/lang.ts` lists the rules). After adding or changing an effect run
  `pnpm exec playwright test --project=desktop m3-effects`: it compiles and renders every effect
  on both back ends and compares them.
- In CXSL use `sstep(a, b, x)`, never the built-in `smoothstep` with scalar edges: reversed
  edges are undefined on some GPUs. Avoid names reserved in WGSL or GLSL (`flat`, `filter`,
  `sample`, `mod`, `target`, `input`, `output`, `half`).
- The speech runtime (`packages/ai/assets/ort`) is copied from `onnxruntime-web` by
  `scripts/prepare-ort.mjs`, which `pnpm dev` and `pnpm build` run. The package does not export
  those files, so they cannot be imported from it directly.
- A dependency the dev server has not pre-bundled makes it reload the page on first use, which
  looks like a test hanging. New heavy libraries go in `optimizeDeps.include` in
  `apps/web/vite.config.ts`.
- A worker script that fails to compile shows up in the browser as `ERR_BLOCKED_BY_RESPONSE`
  (the error page lacks the isolation headers). Fetch the worker URL with curl to see the real error.
- A late position report from an old seek once moved the playhead back; seeks and playback are
  tagged (`seq`, `playId`) and stale reports dropped. Keep that when touching the worker protocol.
- `VideoEncoder.isConfigSupported` blocks the thread that calls it (seconds on a slow device, worst at
  4K and above). Encoder detection runs in a worker (`packages/platform/src/encode-probe.worker.ts`)
  and is remembered; never call it from the interface thread.
- Nothing that changes on every playback frame may be read by a large component. The playhead and
  timecode are their own small components; the whole timeline once redrew 30 times a second.
- The Android WebView never reports `crossOriginIsolated`, whatever headers it is sent. The app
  draws under the status bar there, so `#root` is padded with `env(safe-area-inset-*)`.
