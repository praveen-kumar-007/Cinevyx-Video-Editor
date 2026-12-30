# Cinevyx Video Editor: working rules

One codebase, three outputs: web (PWA), Windows (Electron), Android (Capacitor).
See PLAN.md for architecture and FEATURES.md for per-platform status.

## Toolchain (not on PATH by default)

Tools live in `C:\Users\impra\cinevyx-tools`:
- `jdk21` (set `JAVA_HOME` to it for Android builds)
- `android-sdk` (set `ANDROID_HOME` to it)
- `ffmpeg\bin\ffmpeg.exe`, `ffprobe.exe` (LGPL build; used by tests and bundled in the Windows app)

`scripts/env.ps1` and `scripts/env.sh` set these variables. Root scripts call them automatically.

## Commands (run from the repo root)

| Command | What it does |
|---|---|
| `pnpm install` | Install everything |
| `pnpm dev` | Web app dev server with isolation headers |
| `pnpm build` | Type-check and build all packages and the web app |
| `pnpm test` | Vitest unit tests |
| `pnpm test:e2e` | Playwright tests in Chrome (desktop and phone sizes) |
| `pnpm typecheck` | TypeScript strict check across the workspace |
| `pnpm media:gen` | Generate test videos into `test-media/` |
| `pnpm build:exe` | Windows installer |
| `pnpm build:apk` | Android debug .apk |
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
