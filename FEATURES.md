# Cinevyx features and status

Status words: **done** (built and tested on that platform), **partial** (works with stated gaps,
or built but not yet tested there), **none** (not started). M = planned milestone.
Last updated: 2026-12-30 (Milestone 0 complete on Web and Windows; Android built but not device-tested).

| Feature | M | Web | Windows | Android | Notes |
|---|---|---|---|---|---|
| **Foundation** | | | | | |
| Decode, preview, export one clip (proof) | 0 | done | done | partial | Web: 13 Playwright tests incl. ffprobe and preview-vs-export frame match. Windows: same checks in the packaged .exe. Android: .apk and .aab build; not yet run on a device (none connected, emulator acceleration off) |
| Capability detection with explanations | 0 | done | done | partial | Android untested on a device |
| SQLite on OPFS project database | 0 | done | done | partial | Persists across restarts (verified on Windows). Android untested on a device |
| PWA install and offline use | 1 | none | n/a | n/a | |
| English and Hindi interface | 1 | partial | partial | partial | Proof screen only; both languages tested |
| **A. Editing** | | | | | |
| Media import and library | 1 | none | none | none | |
| Multiple video and audio tracks | 1 | none | none | none | |
| Text, sticker, effect, adjustment tracks | 2-3 | none | none | none | |
| Split, trim | 1 | partial | partial | partial | Editing logic done and unit-tested in `packages/core`; no interface yet |
| Ripple, roll, slip, slide | 1 | partial | partial | partial | Editing logic done and unit-tested in `packages/core`; no interface yet |
| Magnetic snapping | 1 | partial | partial | partial | Editing logic done and unit-tested in `packages/core`; no interface yet |
| Markers | 1 | partial | partial | partial | Editing logic done and unit-tested in `packages/core`; no interface yet |
| Grouping | 2 | none | none | none | |
| Compound clips | 2 | none | none | none | |
| Multicam | 3 | none | none | none | |
| Undo and redo for every edit | 1 | partial | partial | partial | Editing logic done and unit-tested in `packages/core`; no interface yet. A batch undoes as one step |
| Keyframes on every property | 2 | none | none | none | |
| Bezier graph editor | 2 | none | none | none | |
| Speed 0.1x to 100x | 2 | none | none | none | |
| Speed curves | 2 | none | none | none | |
| Reverse | 2 | none | none | none | |
| Freeze frame | 2 | none | none | none | |
| Smooth slow motion (frame interpolation) | 4 | none | none | none | |
| Crop and transform | 2 | none | none | none | |
| Masks | 2 | none | none | none | |
| Blend modes | 2 | none | none | none | |
| Picture-in-picture | 2 | none | none | none | |
| Chroma key | 3 | none | none | none | |
| Canvas 9:16, 16:9, 1:1, 4:5, custom | 1 | none | none | none | |
| Proxies | 1 | none | none | none | |
| Autosave and crash recovery | 1 | none | none | none | |
| **B. Look** | | | | | |
| 40+ transitions | 3 | none | none | none | Count tracked here as they land |
| 60+ effects | 3 | none | none | none | |
| 40+ filters | 3 | none | none | none | |
| Colour wheels | 3 | none | none | none | |
| Curves | 3 | none | none | none | |
| HSL | 3 | none | none | none | |
| LUT import (.cube) | 3 | none | none | none | |
| Scopes (waveform, vectorscope, histogram) | 3 | none | none | none | |
| Colour match | 3 | none | none | none | |
| Stabilisation | 3 | none | none | none | |
| Denoise (video) | 3 | none | none | none | |
| Sharpening | 3 | none | none | none | |
| Motion blur | 3 | none | none | none | |
| Motion tracking for text and stickers | 3 | none | none | none | |
| **C. Text and captions** | | | | | |
| Text with stroke, shadow, glow, gradient | 2 | none | none | none | |
| Curved text | 2 | none | none | none | |
| Animated titles and text templates | 2 | none | none | none | |
| Devanagari shaping, mixed Hindi-English | 2 | none | none | none | |
| Bundled open-licence Hindi fonts | 2 | none | none | none | |
| Automatic captions | 4 | none | none | none | |
| Word-by-word highlighting | 4 | none | none | none | |
| Caption translation | 4 | none | none | none | |
| Bilingual captions | 4 | none | none | none | |
| SRT, VTT, ASS import and export | 4 | none | none | none | |
| **D. Audio** | | | | | |
| Waveforms | 1 | none | none | none | |
| Fades and volume keyframes | 2 | none | none | none | |
| Equaliser | 2 | none | none | none | |
| Compressor and limiter | 2 | none | none | none | |
| Loudness normalisation | 2 | none | none | none | |
| Noise reduction | 4 | none | none | none | |
| Vocal isolation | 4 | none | none | none | |
| Beat detection | 2 | none | none | none | |
| Auto-ducking | 2 | none | none | none | |
| Voice effects | 2 | none | none | none | |
| Voice recording | 2 | none | none | none | |
| **E. Local AI** | | | | | |
| Speech to text | 4 | none | none | none | |
| Background removal | 4 | none | none | none | |
| Object removal | 4 | none | none | none | |
| Smart cutout | 4 | none | none | none | |
| Auto reframe following the subject | 4 | none | none | none | |
| Scene detection | 4 | none | none | none | |
| Silence and filler-word removal | 4 | none | none | none | |
| Upscaling | 4 | none | none | none | |
| Frame interpolation | 4 | none | none | none | |
| Face retouching | 4 | none | none | none | |
| Small and large model tiers | 4 | none | none | none | |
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
| MP4 H.264 | 1 | partial | partial | partial | Single clip only so far. Verified with ffprobe on Web and Windows |
| WebM (VP9, AV1) | 1 | partial | partial | partial | VP9 + Opus single clip verified on Web; AV1 not yet offered |
| HEVC, AV1 in MP4 | 6 | none | none | none | Where the device supports it |
| MOV, ProRes | 6 | none | none | none | ProRes: Windows only (native FFmpeg) |
| GIF | 6 | none | none | none | |
| Audio only | 2 | none | none | none | |
| Image sequence | 6 | none | none | none | |
| Up to 4K60 | 6 | none | none | none | |
| 8K | 6 | n/a | none | n/a | Capable Windows PCs only |
| Presets (YouTube, Reels, Shorts, Facebook) | 1 | none | none | none | |
| Hardware encoders NVENC, QSV, AMF | 6 | n/a | partial | n/a | Bundled FFmpeg finds working NVENC and QSV encoders on this PC; not yet used for export. AMF cannot be tested here |
| Batch queue | 6 | n/a | none | n/a | |
| Background export (foreground service) | 6 | n/a | n/a | none | |
| System share sheet | 6 | none | none | partial | Android: Kotlin save-to-Movies and share plugin written and compiled; untested on a device |
| **Beyond** | | | | | |
| Chat editor with plan and single undo | 5 | none | none | none | |
| Edit by transcript | 5 | none | none | none | |
| Long video to Shorts with reasons | 5 | none | none | none | |
| Story builder | 5 | none | none | none | |
| Version history and side-by-side compare | 6 | none | none | none | |
| Templates with replaceable media | 6 | none | none | none | |
| Brand kits | 6 | none | none | none | |
| Portable .cinevyx file across platforms | 1 | partial | partial | partial | Versioned JSON format with round-trip test; no packaging with media yet |
| Plug-in loading | 6 | none | none | none | |
| **Design** | | | | | |
| Desktop layout with resizable panels | 1 | none | none | n/a | |
| Keyboard shortcuts | 1 | none | none | n/a | |
| Touch layout for phones | 2 | none | n/a | none | |
| Empty, loading and error states | 1+ | none | none | none | |
