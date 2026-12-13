# Roadmap

This roadmap separates the essential first editor from later creative features. A feature is not considered complete until it works end-to-end, including save/reopen and export where applicable.

## Milestone 0 — Foundation
- [x] Establish a beginner-first, local-first, cross-platform product direction.
- [x] Set up the Tauri 2 / Rust and React / TypeScript structure.
- [x] Add the project document model and non-destructive timeline helpers.
- [x] Add initial core tests and Windows/Linux/macOS CI jobs.
- [x] Verify frontend checks and production build.
- [x] Verify native Tauri Rust checks on Windows, Linux, and macOS.

## Milestone 1 — Essential editing (Windows first)
- [x] Import and preview one local video through the native file picker.
- [x] Add non-destructive trim-start and trim-end logic.
- [x] Add non-destructive split logic and connect it to a multi-segment timeline UI.
- [x] Add segment selection and deletion with ripple reflow.
- [ ] Import and manage multiple source files (video, audio, and images).
- [x] Reorder timeline segments by drag and drop (single source).
- [x] Add ripple deletion and basic undo/redo for timeline edits.
- [ ] Add explicit gaps between clips.
- [x] Save and reopen single-source project files (.evc).
- [ ] Add media relinking when source files are moved or renamed.
- [x] Add project and undo/redo keyboard shortcuts (Ctrl+S, Ctrl+O, Ctrl+Z, Ctrl+Y).
- [ ] Add frame-accurate timecode controls.

## Milestone 2 — Crop, resize, and transform
- [x] Add preview canvas ratios: 16:9, 9:16, 1:1, and 4:5.
- [x] Add Fit and Fill/Crop preview modes.
- [x] Add per-segment crop controls for zoom and horizontal/vertical positioning.
- [ ] Add a draggable crop viewport.
- [x] Save and restore crop settings with project files.
- [x] Add native FFmpeg crop/resize export for every segment in a single-source timeline.
- [x] Add 720p and 1080p export dimension presets for the selected aspect ratio.
- [ ] Add original and custom export dimensions, plus quality controls.
- [ ] Add rotate 90°/180°/270° and horizontal/vertical flip.

## Milestone 3 — Captions and text
- [ ] Add a local speech-model catalogue with model size, language, and hardware notes.
- [ ] Download, checksum-verify, select, and remove speech models.
- [ ] Run transcription locally with progress, cancellation, and clear errors.
- [ ] Edit caption text, timing, and word/line grouping.
- [ ] Add basic subtitle styles, fonts, size, colors, outlines, and positioning.
- [ ] Add simple text overlays.

## Milestone 4 — Export and finishing
- [x] Connect timeline MP4 export to native file pickers and the Export button.
- [ ] Bundle or provision FFmpeg/FFprobe automatically for supported desktop targets.
- [ ] Show export progress, allow cancellation, and report failures clearly.
- [ ] Add frame-rate, quality, and audio export settings.
- [ ] Add basic audio volume, mute, fade-in/fade-out, and music tracks.
- [ ] Add a small set of simple transitions and fade effects.

## Milestone 5 — Desktop and mobile delivery
- [ ] Complete and package Windows first.
- [ ] Verify and package Linux.
- [ ] Verify and package macOS on Apple Silicon and Intel where feasible.
- [ ] Validate the shared core and media pipeline on Android.
- [ ] Build a touch-first Android interface.
- [ ] Validate iOS constraints and build an iPhone/iPad interface.

## Scope rule

Do not delay the desktop editor by building full mobile interfaces in parallel. Keep cross-platform CI and architecture checks early, then implement each mobile experience after the editing model and media pipeline are stable.
