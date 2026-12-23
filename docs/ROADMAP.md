# Roadmap

A feature is not considered complete until it works end-to-end, including save/reopen and export where applicable.

## Milestone 0 — Foundation
- [x] Establish a beginner-first, local-first, cross-platform product direction.
- [x] Set up the Tauri 2 / Rust and React / TypeScript structure.
- [x] Add the project document model and non-destructive timeline helpers.
- [x] Add initial core tests and Windows/Linux/macOS CI jobs.
- [x] Verify frontend checks and production build.
- [x] Verify native Tauri Rust checks on Windows, Linux, and macOS.

## Milestone 1 — Essential editing
- [x] Import multiple local video, image, and audio files.
- [x] Keep all imported media in the library rather than replacing the previous source.
- [x] Create independent video, overlay, and audio timeline layers.
- [x] Split, trim, select, and delete individual clips.
- [x] Drag clips along the timeline and between layers.
- [x] Save and reopen multi-source `.evc` projects while preserving media references.
- [ ] Relink media when source files are moved or renamed.
- [ ] Add frame-accurate timecode controls.
- [ ] Add undo/redo for track creation and media-library changes (clip edits already support history).

## Milestone 2 — Crop, resize, and transform
- [x] Add preview canvas ratios: 16:9, 9:16, 1:1, and 4:5.
- [x] Add Fit and Fill/Crop preview modes.
- [x] Add per-clip zoom and horizontal/vertical crop positioning.
- [x] Save and restore crop settings with project files.
- [x] Preserve aspect ratio when exporting to different resolutions.
- [ ] Add a draggable crop viewport.
- [ ] Add rotate 90°/180°/270° and horizontal/vertical flip.

## Milestone 3 — Captions and text
- [ ] Add a local speech-model catalogue with model size, language, and hardware notes.
- [ ] Download, checksum-verify, select, and remove speech models.
- [ ] Run transcription locally with progress, cancellation, and clear errors.
- [ ] Edit caption text, timing, and word/line grouping.
- [ ] Add basic subtitle styles, fonts, size, colors, outlines, and positioning.
- [ ] Add simple text overlays.

## Milestone 4 — Export and finishing
- [x] Export video to MP4/H.264, WebM/VP9, MKV/FFV1, and MOV/ProRes 422.
- [x] Add Original, 480p, 720p, 1080p, 2K, 4K, and 8K resolution settings.
- [x] Preserve the source FPS by default and allow common/custom frame rates.
- [x] Add audio-only MP3, WAV, and AAC export.
- [x] Mix audio from timeline audio clips and source-video audio during export.
- [ ] Bundle or provision FFmpeg/FFprobe automatically for supported desktop targets.
- [ ] Show export progress, allow cancellation, and report failures clearly.
- [ ] Add audio volume, mute, fade-in/fade-out, and waveform display.
- [x] Add Fade Through Black transitions between adjacent clips, including project save/reopen, preview, and export.
- [ ] Add more transition types and standalone fade effects.

## Milestone 5 — Desktop and mobile delivery
- [ ] Complete manual Windows testing of all media types, layers, project save/reopen, and export codecs.
- [ ] Verify and package Linux.
- [ ] Verify and package macOS on Apple Silicon and Intel where feasible.
- [ ] Validate the shared core and media pipeline on Android.
- [ ] Build a touch-first Android interface.
- [ ] Validate iOS constraints and build an iPhone/iPad interface.

## Scope rule

Do not delay the desktop editor by building full mobile interfaces in parallel. Keep cross-platform CI and architecture checks early, then implement each mobile experience after the editing model and media pipeline are stable.
