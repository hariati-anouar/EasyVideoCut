# Roadmap

## Milestone 0 — Foundation
- [x] Establish product direction and cross-platform architecture.
- [x] Create the initial React/TypeScript and Tauri/Rust project structure.
- [x] Add a non-destructive timeline model and core tests.
- [ ] Verify a complete frontend build.
- [ ] Verify a native Windows Tauri build.

## Milestone 1 — Usable Windows editor
- [ ] Import multiple media files.
- [ ] Save and reopen project files.
- [ ] Implement undo/redo and keyboard shortcuts.
- [ ] Complete trim, split, delete, reorder, and preview behavior.
- [ ] Implement crop and aspect-ratio rendering.
- [ ] Render/export MP4 through FFmpeg with progress and cancellation.

## Milestone 2 — Local captions
- [ ] Add a model catalogue with model size, language, and hardware notes.
- [ ] Download, verify, select, and remove local speech models.
- [ ] Run transcription locally and show progress/cancellation.
- [ ] Edit caption text and timing; apply basic caption styles.

## Milestone 3 — Desktop release
- [ ] Test and package Windows.
- [ ] Test and package Linux.
- [ ] Test and package macOS (Apple Silicon and Intel where feasible).

## Milestone 4 — Mobile
- [ ] Validate shared core and media pipeline on Android.
- [ ] Build a touch-first mobile editing interface.
- [ ] Validate iOS constraints and build an iPhone/iPad interface.

Do not start full mobile UI development until the desktop editing model and media pipeline are stable. Keep CI compatibility checks running earlier where practical.
