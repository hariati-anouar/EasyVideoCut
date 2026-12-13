# Roadmap

This roadmap separates the essential first editor from later creative features. The UI must not advertise a feature as available until the end-to-end workflow works, including export.

## Milestone 0 — Foundation
- [x] Establish a beginner-first, local-first, cross-platform product direction.
- [x] Set up the Tauri 2 / Rust and React / TypeScript structure.
- [x] Add the project document model and non-destructive timeline helpers.
- [x] Add initial core tests and Windows/Linux/macOS CI jobs.
- [ ] Verify the frontend build and all tests on the latest commit.
- [ ] Verify native Tauri builds on Windows, Linux, and macOS.

## Milestone 1 — Essential editing (Windows first)
- [x] Import and preview one local video.
- [x] Add non-destructive trim-start and trim-end logic.
- [x] Add non-destructive split logic and connect it to a multi-segment timeline UI.
- [x] Add segment selection and deletion with ripple reflow.
- [ ] Import and manage multiple source files (video, audio, and images).
- [ ] Reorder clips by drag and drop.
- [ ] Add gaps, ripple delete, and basic undo/redo.
- [ ] Save and reopen project files, including safe media relinking.
- [ ] Add keyboard shortcuts and frame-accurate timecode controls.

## Milestone 2 — Crop, resize, and transform
- [x] Add preview canvas ratios: 16:9, 9:16, 1:1, and 4:5.
- [x] Add Fit and Fill/Crop preview modes.
- [ ] Implement a crop viewport with draggable position and zoom.
- [ ] Persist crop settings per clip and project.
- [ ] Implement actual rendered crop/resize output (not only preview CSS).
- [ ] Add export dimensions: original, 1080p, 720p, and custom dimensions.
- [ ] Add rotate 90°/180°/270° and horizontal/vertical flip.

## Milestone 3 — Captions and text
- [ ] Add a local speech-model catalogue with model size, language, and hardware notes.
- [ ] Download, checksum-verify, select, and remove speech models.
- [ ] Run transcription locally with progress, cancellation, and clear errors.
- [ ] Edit caption text, timing, and word/line grouping.
- [ ] Add basic subtitle styles, fonts, size, colors, outlines, and positioning.
- [ ] Add simple text overlays.

## Milestone 4 — Export and finishing
- [ ] Integrate FFmpeg behind a platform-independent media service.
- [ ] Export MP4 with resolution, frame rate, quality, and audio settings.
- [ ] Show export progress, allow cancellation, and report failures clearly.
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
