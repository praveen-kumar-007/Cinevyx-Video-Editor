# Cinevyx Video Editor

A video editor that runs in Chrome, as a Windows app and as an Android app from one codebase.
No login, no watermark. Your media stays on your device.

Status: Milestone 1 of 6. See [FEATURES.md](FEATURES.md) for what works on each platform,
[PLAN.md](PLAN.md) for the plan and [THIRD_PARTY.md](THIRD_PARTY.md) for licences.

## Run it

```
pnpm install
pnpm dev            # open http://localhost:5173 in Chrome or Edge
```

## Build it

| Output | Command | Result |
|---|---|---|
| Web (PWA) | `pnpm build` | `apps/web/dist` (host with the COOP/COEP headers in `apps/web/vite.config.ts`) |
| Windows installer | `pnpm build:exe` | `apps/desktop/release/Cinevyx-Setup-0.0.1.exe` |
| Android test app | `pnpm build:apk` | `apps/android/android/app/build/outputs/apk/debug/app-debug.apk` |
| Android Play bundle | `pnpm build:aab` | `apps/android/android/app/build/outputs/bundle/release/app-release.aab` (unsigned) |

The toolchain (JDK 21, Android SDK, FFmpeg) lives in `C:\Users\impra\cinevyx-tools`; see [CLAUDE.md](CLAUDE.md).

## Test it

```
pnpm test           # unit tests
pnpm media:gen      # test videos (once)
pnpm test:e2e       # browser tests at desktop and phone sizes
pnpm test:pwa       # offline and install test on the production build
pnpm test:exe       # the Windows app
```

## Let an AI assistant edit for you (MCP)

Cinevyx has an MCP server, so Claude, Gemini and other assistants can import, edit and export
video with the full editor. Setup and the list of tools: [apps/mcp/README.md](apps/mcp/README.md).

```
pnpm build
pnpm test:mcp       # an MCP client edits and exports a video through the server
```

## Testing on your Android phone

Nothing has been run on a real phone yet. To test:

1. On the phone: Settings, About phone, tap "Build number" seven times. Then Settings,
   Developer options, turn on "USB debugging".
2. Connect the phone by USB and accept the "Allow USB debugging" prompt.
3. On the PC: `pnpm build:apk`, then `pnpm android:install`.
4. Automatic check: `pnpm test:android`. It creates a project, imports a clip, splits it, plays
   it, exports an MP4 and compares it with the preview. It prints the phone's renderer, codecs
   and whether the WebView is cross-origin isolated. Please send me that output.
5. By hand, please check: importing a video from the gallery, that playback is smooth and sound
   is in sync, that Export then "Save and share" puts the video in Movies/Cinevyx and opens the
   share sheet, and that Hindi text looks right.

## Using the editor

1. **New project**: type a name, pick a shape (16:9 for YouTube, 9:16 for Reels and Shorts), Create.
2. **Import**: press Import or drop files on the Media panel. Press **+** on a clip to add it to the timeline.
3. **Edit**: drag clips to move them, drag a clip's edge to trim. **S** splits at the playhead,
   **Del** deletes, **Shift+Del** deletes and closes the gap. **Ctrl+Z** undoes.
4. **Export**: press Export, pick who it is for, press Export.

Your project saves itself. "Save as a project file" in the top bar writes one .cinevyx file with
the project and its media, which you can open on another device with "Open project file".
