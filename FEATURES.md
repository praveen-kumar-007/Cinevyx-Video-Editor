# Cinevyx features and status

Status words: **done** (built and tested on that platform), **partial** (works with stated gaps,
or built but not yet tested there), **none** (not started). M = planned milestone.
Last updated: 2026-12-30 (Milestone 1 done on Web and Windows; Milestones 2 to 4 in progress; Android builds but is not device-tested).

Windows runs the same web build inside Electron. A Windows cell says "done" only when the packaged
.exe passed its own test of that feature; otherwise it says "partial" even though the code is shared.

| Feature | M | Web | Windows | Android | Notes |
|---|---|---|---|---|---|
| **Foundation** | | | | | |
| Decode, preview, export one clip (proof) | 0 | done | done | partial | Superseded by the editor rows below. Android: in the .apk, not yet run on a device |
| Capability detection with explanations | 0 | done | done | partial | Android untested on a device |
| SQLite on OPFS project database | 0 | done | done | partial | Persists across restarts (verified on Windows). Android untested on a device |
| PWA install and offline use | 1 | done | n/a | n/a | Install manifest and service worker; full editing verified with the network cut |
| English and Hindi interface | 1 | done | partial | partial | Every string exists in both languages. Windows tested in English only. Android: in the .apk, not yet run on a device |
| **A. Editing** | | | | | |
| Media import and library | 1 | done | done | partial | Video, audio and images; file picker and drag-and-drop; filmstrip and poster. Media is copied into app storage. Android: in the .apk, not yet run on a device |
| Multiple video and audio tracks | 1 | done | partial | partial | Add tracks, layer video with opacity, hide, mute and lock. Windows: same build, layering not separately tested |
| Text, sticker, effect, adjustment tracks | 2-3 | partial | partial | partial | Text tracks and adjustment tracks done (an adjustment clip applies its effects to everything beneath, with a strength). Sticker tracks not started |
| Split, trim | 1 | done | partial | partial | Windows: split, undo, redo tested in the packaged .exe; drag trim tested on web only. Android: in the .apk, not yet run on a device |
| Ripple, roll, slip, slide | 1 | partial | partial | partial | Ripple trim and ripple delete done and tested on web. Roll works with Alt-drag but has no automated interface test. Slip and slide: logic only, no interface yet |
| Magnetic snapping | 1 | done | partial | partial | Clip edges, playhead and markers; tested by drag on web |
| Markers | 1 | partial | partial | partial | Add and remove at the playhead; no labels or colours yet |
| Grouping | 2 | none | none | none | |
| Compound clips | 2 | none | none | none | |
| Multicam | 3 | none | none | none | |
| Undo and redo for every edit | 1 | done | done | partial | Drags and batches undo as one step. Android: in the .apk, not yet run on a device |
| Keyframes on every property | 2 | partial | partial | partial | Position, size, rotation, opacity, volume and every effect setting. Diamonds on the clip can be dragged to retime, clicked to jump to, double-clicked to remove; previous and next buttons and shortcuts; auto-keyframe mode. Text style and crop are not keyframable yet. Windows and Android: same build, not separately tested there |
| Bezier graph editor | 2 | partial | partial | partial | Seven easing presets (including overshoot and pull-back) and a curve editor with two draggable handles per keyframe. It edits the easing between two keyframes; there is no multi-keyframe value graph yet. Windows and Android: same build, not separately tested there |
| Speed 0.1x to 100x | 2 | done | partial | partial | Slider and presets; later clips move; trim, split and keyframes follow. Sound changes pitch with speed (no pitch correction yet). Windows and Android: same build, not separately tested there |
| Speed curves | 2 | none | none | none | Constant speed only |
| Reverse | 2 | partial | partial | partial | Picture plays backwards in preview and export. A reversed clip is silent: reverse audio is not built |
| Freeze frame | 2 | done | partial | partial | Holds the frame under the playhead for two seconds; trim to any length. Windows and Android: same build, not separately tested there |
| Smooth slow motion (frame interpolation) | 4 | none | none | none | |
| Crop and transform | 2 | partial | partial | partial | Position, size, rotation done (sliders, no on-canvas handles yet). Crop done as an effect with soft edges |
| Masks | 2 | partial | partial | partial | Oval, box, line, star and heart masks with feather, rotation and invert, as effects. No on-canvas handles or free-drawn masks yet |
| Blend modes | 2 | done | partial | partial | Multiply, screen, overlay, soft light, add, darken, lighten, difference. Windows and Android: same build, not separately tested there |
| Picture-in-picture | 2 | done | partial | partial | Layer a clip on a second track, then size and position it. Windows and Android: same build, not separately tested |
| Chroma key | 3 | partial | partial | partial | Green-screen effect with tolerance, softness and colour-cast removal, tested by layering. No colour picker on the preview yet |
| Canvas 9:16, 16:9, 1:1, 4:5, custom | 1 | done | partial | partial | Presets and custom size; media is fitted inside the canvas |
| Proxies | 1 | none | none | none | Moved to Milestone 2 |
| Autosave and crash recovery | 1 | done | done | partial | Every edit is in SQLite within a second; reopening restores project and media. A restore point is kept each time a project is opened. Android: in the .apk, not yet run on a device |
| **B. Look** | | | | | |
| 40+ transitions | 3 | done | partial | partial | 72 original transitions in 9 groups. Each is tested to start on the outgoing clip, end on the incoming one, and match between WebGPU and WebGL2. Windows and Android: same build, not separately tested there |
| 60+ effects | 3 | done | partial | partial | 109 original effects in 12 groups (blur, detail, stylise, retro, glitch, distort, light, weather, colour, frame, keying, masks), stackable, every setting adjustable and keyframable. Windows and Android: same build, not separately tested there |
| 40+ filters | 3 | done | partial | partial | 53 original looks in 5 groups; every value of a look stays adjustable. Windows and Android: same build, not separately tested there |
| Colour wheels | 3 | partial | partial | partial | Shadow and highlight tint colours inside every filter; no wheel control or separate midtones yet |
| Curves | 3 | none | none | none | |
| HSL | 3 | partial | partial | partial | Hue shift, Keep one colour, saturation and vibrance. No per-hue HSL panel yet |
| LUT import (.cube) | 3 | none | none | none | |
| Scopes (waveform, vectorscope, histogram) | 3 | none | none | none | |
| Colour match | 3 | none | none | none | |
| Stabilisation | 3 | none | none | none | |
| Denoise (video) | 3 | partial | partial | partial | Edge-preserving Smooth effect (single frame). No temporal denoise yet |
| Sharpening | 3 | done | partial | partial | Sharpen and Clarity effects. Windows and Android: same build, not separately tested there |
| Motion blur | 3 | partial | partial | partial | Directional, zoom and spin blur effects. Automatic motion blur from movement is not started |
| Motion tracking for text and stickers | 3 | none | none | none | |
| **C. Text and captions** | | | | | |
| Text with stroke, shadow, glow, gradient | 2 | partial | partial | partial | Fill, outline, shadow, background box, alignment, 9 font families. Glow and gradient fill not started |
| Curved text | 2 | none | none | none | |
| Animated titles and text templates | 2 | none | none | none | |
| Devanagari shaping, mixed Hindi-English | 2 | done | partial | partial | Tested by measuring conjuncts and matras in rendered frames, in preview and export. Windows and Android: same build, not separately tested |
| Bundled open-licence Hindi fonts | 2 | done | partial | partial | Nine OFL families covering Devanagari and Latin; available offline |
| Automatic captions | 4 | partial | partial | partial | Works on device with real speech: English verified by test (every word of a spoken sentence, in the dev and production builds). Hindi and 13 more languages are offered but Hindi recognition has not been checked with real speech, because this PC has no Hindi voice or recording to test with. Windows and Android: same build, not run there |
| Word-by-word highlighting | 4 | done | partial | partial | The spoken word is drawn in a highlight colour, in preview and export; colour adjustable. Windows and Android: same build, not run there |
| Caption translation | 4 | none | none | none |  |
| Bilingual captions | 4 | none | none | none |  |
| SRT, VTT, ASS import and export | 4 | done | partial | partial | All three formats written and read back (unit tests); import and export through the interface and the MCP server. Windows and Android: same build, not run there |
| **D. Audio** | | | | | |
| Waveforms | 1 | done | partial | partial | Computed in the worker, drawn on audio clips |
| Fades and volume keyframes | 2 | done | partial | partial | Fade in and out per clip (drawn on the clip) and volume keyframes, both verified in exported audio. Windows and Android: same build, not separately tested there |
| Equaliser | 2 | done | partial | partial | Three bands with presets (clear voice, warm, bright, phone); verified by measuring exported tone levels. Windows and Android: same build, not separately tested there |
| Compressor and limiter | 2 | done | partial | partial | Per-clip compressor and noise gate; a limiter on the final mix keeps exports under full scale (verified). Windows and Android: same build, not separately tested there |
| Loudness normalisation | 2 | done | partial | partial | Measures to ITU-R BS.1770 and sets the clip to -14 LUFS; FFmpeg's own meter confirms the result. Per clip, not yet for the whole mix. Windows and Android: same build, not separately tested there |
| Noise reduction | 4 | partial | partial | partial | A noise gate mutes hiss between words. True noise reduction (removing noise under speech) is not built |
| Vocal isolation | 4 | none | none | none | |
| Beat detection | 2 | none | none | none | |
| Auto-ducking | 2 | none | none | none | |
| Voice effects | 2 | partial | partial | partial | Tone presets only (for example "Phone"). No pitch or robot-style voice changers yet |
| Voice recording | 2 | none | none | none | |
| **E. Local AI** | | | | | |
| Speech to text | 4 | partial | partial | partial | Whisper on the device through WebGPU, with a CPU fallback; model downloaded once and cached. See "Automatic captions" for what was verified |
| Background removal | 4 | none | none | none | |
| Object removal | 4 | none | none | none | |
| Smart cutout | 4 | none | none | none | |
| Auto reframe following the subject | 4 | none | none | none | |
| Scene detection | 4 | none | none | none | |
| Silence and filler-word removal | 4 | partial | partial | partial | Silence removal done and tested: quiet stretches are cut from every track with adjustable level and length. Filler removal cuts "um", "uh" and Hindi equivalents using caption word timing, but speech models often leave such sounds out of the transcript, so it catches only those that were written down. Windows and Android: same build, not run there |
| Upscaling | 4 | none | none | none | |
| Frame interpolation | 4 | none | none | none | |
| Face retouching | 4 | none | none | none | |
| Small and large model tiers | 4 | partial | partial | partial | Four speech model sizes (120 MB to 1.1 GB); phones default to a small one. Only the smallest was run in tests |
| **F. Cloud AI (own keys)** | | | | | |
| Secure key storage | 5 | none | none | none | Web: session only by default |
| Cost estimate and confirmation | 5 | none | none | none | |
| Text to speech (Gemini, ElevenLabs) | 5 | none | none | none | |
| Image generation | 5 | none | none | none | |
| Video generation | 5 | none | none | none | |
| Music generation | 5 | none | none | none | |
| Script to video | 5 | none | none | none | |
| Dubbing | 5 | none | none | none | |
| Voice cloning with consent check | 5 | none | none | none | |
| Optional proxy for blocked browser calls | 5 | none | n/a | n/a | |
| **G. Export** | | | | | |
| MP4 H.264 | 1 | done | done | partial | Whole timeline with mixed audio. ffprobe: codec, size, exact frame count, A/V start within one frame; pictures match the preview. Android: in the .apk, not yet run on a device |
| WebM (VP9, AV1) | 1 | partial | partial | partial | VP9 + Opus done and verified on web; AV1 not offered yet |
| HEVC, AV1 in MP4 | 6 | partial | partial | partial | AV1 in MP4 and WebM offered where the device can encode it. HEVC is not available through this PC's browser encoders |
| MOV, ProRes | 6 | none | none | none | ProRes: Windows only (native FFmpeg) |
| GIF | 6 | none | none | none | |
| Audio only | 2 | done | partial | partial | M4A (AAC) and WAV, verified with ffprobe. Windows and Android: same build, not separately tested there |
| Image sequence | 6 | none | none | none | |
| Up to 4K60 | 6 | partial | partial | partial | 4K is offered where the device encoder accepts it (H.264, VP9 and AV1 on this PC). The app detects each encoder's real limit at start. 60 fps follows the project frame rate; no 4K60 export was timed yet |
| 8K | 6 | partial | partial | n/a | Real 7680x4320 export verified on this PC in Chrome with VP9 (ffprobe and a frame check), 3 frames only; long 8K exports are untested for time and memory. Beyond the brief: 16K (15360x8640) with AV1 also exported and verified here, 2 frames only. It is very slow for real videos and few players can show it. Not run in the Windows app or on Android |
| Presets (YouTube, Reels, Shorts, Facebook) | 1 | done | partial | partial | With a hint when the canvas shape does not suit the preset |
| Hardware encoders NVENC, QSV, AMF | 6 | n/a | partial | n/a | Bundled FFmpeg finds working NVENC and QSV encoders on this PC; not yet used for export. AMF cannot be tested here |
| Batch queue | 6 | n/a | none | n/a | |
| Background export (foreground service) | 6 | n/a | n/a | none | |
| System share sheet | 6 | none | none | partial | Android: Kotlin save-to-Movies and share plugin written and compiled; untested on a device |
| **Beyond** | | | | | |
| Chat editor with plan and single undo | 5 | none | none | none | |
| Edit by transcript | 5 | done | partial | partial | Select words in the transcript and remove them: picture, sound and caption text go together, as one undo step. Needs captions with word timing first. Windows and Android: same build, not run there |
| Long video to Shorts with reasons | 5 | none | none | none | |
| Story builder | 5 | none | none | none | |
| Version history and side-by-side compare | 6 | none | none | none | |
| Templates with replaceable media | 6 | none | none | none | |
| Brand kits | 6 | none | none | none | |
| Portable .cinevyx file across platforms | 1 | partial | partial | partial | Save and open with media works on web (verified by an independent ZIP tool and a second browser profile). Not yet opened on Windows or Android |
| Plug-in loading | 6 | partial | partial | partial | Effects, filters and transitions all register through one plug-in call (`registerFx`), built-ins included. Loading plug-in files from disk is not started |
| Control by AI assistants over MCP | 5 | done | n/a | n/a | `apps/mcp`: 22 tools (projects, import, every edit command, text, effects, captions and subtitles, silence removal, transcript, frame preview, export). Runs on a PC with Chrome and drives the real engine. Tested with an MCP client over stdio and HTTP; not yet tried inside Claude Desktop, Gemini CLI or ChatGPT |
| **Design** | | | | | |
| Desktop layout with resizable panels | 1 | done | done | n/a | Panel sizes are remembered |
| Keyboard shortcuts | 1 | done | partial | n/a | Space, arrows, S, Del, Shift+Del, Ctrl+Z, Ctrl+Shift+Z, M, N, Home, End, Ctrl+E, Ctrl+I |
| Touch layout for phones | 2 | partial | n/a | partial | Preview on top, timeline below, bottom bar with sheets. Touch gestures (pinch zoom, long-press move) are Milestone 2 |
| Empty, loading and error states | 1+ | partial | partial | partial | Done for every Milestone 1 screen; later screens as they are built |
