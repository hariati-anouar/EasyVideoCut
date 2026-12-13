# Architecture

- `src/core`: deterministic project and timeline rules with no UI or platform dependencies.
- `src/services`: typed boundaries for native dialogs, project storage, media processing, and speech recognition.
- `src/components` and `src/App.tsx`: presentation and interaction.
- `src-tauri`: native shell and Rust commands.

## Non-destructive editing

A project references original media and stores source in/out points plus timeline positions. Editing operations update project metadata; they must not rewrite source video files. Rendering happens as a separate export operation.

## Platform strategy

Use Tauri's shared Rust library entry point. Keep filesystem access, file pickers, permissions, process execution, and packaging behind platform adapters. Windows is the first complete target, while Linux and macOS stay in the desktop CI matrix. Android and iOS are later milestones with touch-first interfaces.

The native file dialog adds user-selected media paths to the filesystem and asset-protocol scopes. The filesystem plugin must be registered before the persisted-scope plugin; the latter restores these scopes on the next app launch. The asset protocol uses an empty static allow-list and relies on paths selected by the user, rather than granting access to the entire disk.

## Media pipeline

FFmpeg and FFprobe are called from a Rust media service in `src-tauri/src/media.rs`. The current export command trims and concatenates timeline segments from one source file, applies each segment's crop settings, and keeps audio when the source has an audio stream. FFmpeg/FFprobe must currently be available on PATH. Progress, cancellation, automatic provisioning, multiple independent source files, and mobile packaging remain future work.

## Project files

The `.evc` project is versioned JSON. It stores the project name, canvas ratio, timeline segments, crop transforms, and the absolute path of the original media source. The absolute path means projects are not yet portable across machines or after moving the source file; media relinking is a planned feature. Project files are size-limited and validated before loading.

## Local transcription

Speech recognition is an adapter, not a UI dependency. Model catalogue, downloads, checksum verification, model selection, inference, and caption editing should be separate concerns. Models are not bundled by default.
