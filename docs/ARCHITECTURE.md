# Architecture

- `src/core`: deterministic project and timeline rules with no UI or platform dependencies.
- `src/services`: typed boundaries for native dialogs, project storage, media processing, and speech recognition.
- `src/components` and `src/App.tsx`: presentation and interaction.
- `src-tauri`: native shell and Rust commands.

## Non-destructive editing
A project references original media and stores source in/out points plus timeline positions. Editing operations update project metadata; they must not rewrite source video files. Rendering happens as a separate export operation.

## Platform strategy
Use Tauri's shared Rust library entry point. Keep filesystem access, file pickers, permissions, process execution, and packaging behind platform adapters. Windows is the first complete target, while Linux and macOS stay in the desktop CI matrix. Android and iOS are later milestones with touch-first interfaces.

## Media pipeline
FFmpeg integration will be added behind a media service. Do not assume spawning an external FFmpeg executable is equally available on desktop and mobile; mobile packaging and licensing need a dedicated design decision. The UI must receive progress, cancellation, and structured errors rather than blocking the main thread.

## Local transcription
Speech recognition is an adapter, not a UI dependency. Model catalogue, downloads, checksum verification, model selection, inference, and caption editing should be separate concerns. Models are not bundled by default.
