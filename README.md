# EasyVideoCut

**Video editing, made easy.**

EasyVideoCut is an early-stage, local-first video editor. The goal is to make the most common editing tasks approachable without the complexity of a professional editing workstation.

> **Project status:** the desktop prototype can import one local video, split, trim, reorder, and delete timeline segments, undo/redo edits, adjust per-segment crop/resize settings, choose 720p or 1080p output, save and reopen a single-source `.evc` project, and export the edited segments in sequence to MP4 through FFmpeg (including audio when present). FFmpeg and FFprobe must be installed and available on PATH. Multiple source files, media relinking, export progress/cancellation, and local speech recognition are not complete yet.

> **Project portability:** current project files store the absolute path to the original video. Keep the source video in the same location to reopen the project. Moving projects between computers or relocating the source media requires a future media-relinking feature.

> **Name note:** EasyVideoCut is the current working name, not a cleared trademark. Similar names have been identified in the video-editing space. Recheck brand and domain availability before a public release.

## Product principles

- **Beginner-first:** show only the controls needed for the selected task.
- **Local-first:** keep media and transcription on the user's device wherever practical.
- **Non-destructive:** preserve source media and store edits as project instructions until export.
- **Cross-platform architecture, desktop-first delivery:** keep the core shareable while making Windows the first complete target.
- **Small first release:** deliver a reliable core before adding transitions, effects, and advanced audio tools.

## First release scope

1. Import and preview a video.
2. Trim, split, remove, and arrange clips on a simple timeline.
3. Generate captions locally with selectable downloadable speech models.
4. Crop and resize for common aspect ratios.
5. Add basic text and subtitle styling.
6. Export MP4 with common resolution and quality presets.

## Technology direction

- **Desktop/mobile shell:** Tauri 2.
- **Shared application backend:** Rust.
- **Interface:** React, TypeScript, and Vite.
- **Video processing:** FFmpeg, integrated behind a Rust media-service boundary.
- **Local transcription:** a provider-neutral speech-engine adapter, initially targeting whisper.cpp-compatible models.
- **Project data:** versioned JSON `.evc` project document referencing original media. Cloud accounts are not required for the core workflow.

The Tauri application startup is shared through `src-tauri/src/lib.rs`, so future Android and iOS targets do not require a second application entry point. Platform-specific filesystem access, dialogs, packaging, and permissions stay behind adapters.

## Run the frontend prototype

Requirements: Node.js 22.13+ and npm.

```bash
npm install
npm run dev
```

Open the local address printed by Vite. You can import one local video, preview it, split/trim/delete timeline segments, adjust per-segment crop preview settings, and save/open projects in the native desktop application.

Run the platform-independent core tests:

```bash
npm run test:core
```

## Run as a desktop app

Install the Tauri 2 prerequisites for your operating system, including Rust and native build tools, then run:

```bash
npm install
npm run tauri:dev
```

For current MP4 export, install FFmpeg and FFprobe and make both commands available on PATH. Automatic provisioning/bundling is planned.

Run checks:

```bash
npm run check
npm run test:core
npm run build
cargo check --manifest-path src-tauri/Cargo.toml
cargo test --manifest-path src-tauri/Cargo.toml --lib
```

See [docs/PRODUCT.md](docs/PRODUCT.md), [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), [docs/ROADMAP.md](docs/ROADMAP.md), [docs/PROTOTYPE-STATUS.md](docs/PROTOTYPE-STATUS.md), and [CONTRIBUTING.md](CONTRIBUTING.md).

## Build a Windows installer (.exe)

The repository includes a manual GitHub Actions workflow that builds a 64-bit Windows NSIS setup executable only (no MSI):

1. Open the repository's **Actions** tab.
2. Select **Windows Setup**.
3. Select **Run workflow** on the `main` branch.
4. When the run succeeds, open the run page and download the `EasyVideoCut-Windows-Setup` artifact.

This is a development installer, not a signed public release. The current setup does not bundle FFmpeg/FFprobe; MP4 export requires those tools to be installed and available on PATH.

## License

No open-source license has been selected yet. Public repository visibility does not by itself grant permission to reuse or redistribute the code. See [LICENSE-DECISION.md](LICENSE-DECISION.md).
