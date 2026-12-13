# EasyVideoCut

**Video editing, made easy.**

EasyVideoCut is an early-stage, local-first video editor. The goal is to make the most common editing tasks approachable without the complexity of a professional editing workstation.

> **Project status:** early development. The current UI can import and preview one local video, split and trim it into timeline segments, adjust per-segment crop/resize settings, and export the edited segments in sequence to MP4 through FFmpeg (including audio when present). FFmpeg and FFprobe must be installed and available on PATH. Multiple source files, project save/open, export progress/cancellation, and local speech recognition are not complete yet.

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
3. Generate and edit captions using selectable downloadable local models.
4. Crop and resize to 16:9, 9:16, 1:1, and 4:5.
5. Add basic text and subtitle styling.
6. Export MP4 with common resolution and quality presets.

## Technology direction

- **Desktop/mobile shell:** Tauri 2.
- **Shared application backend:** Rust.
- **Interface:** React, TypeScript, and Vite.
- **Video processing:** FFmpeg, integrated behind a Rust media-service boundary.
- **Local transcription:** a provider-neutral speech-engine adapter, initially targeting whisper.cpp-compatible models.
- **Project data:** versioned JSON project document referencing original media; no cloud account required for the core workflow.

The Tauri application startup is shared through `src-tauri/src/lib.rs`, so future Android and iOS targets do not require a second application entry point. Platform-specific filesystem access, dialogs, packaging, and permissions must stay behind adapters.

## Run the frontend prototype

Requirements: Node.js 22.13 or newer and npm.

```bash
npm install
npm run dev
```

Open the local address printed by Vite. You can import one local video, preview it, seek, split the timeline clip, set its start/end at the playhead, and remove timeline segments. These edits currently affect the preview timeline only; they do not create a rendered output file yet.

Run the platform-independent core tests:

```bash
npm run test:core
```

## Run as a desktop app

Install the Tauri 2 prerequisites for your operating system, including Rust and native build tools, then run:

```bash
npm run tauri dev
```

For packaging, run the Tauri bundler on the target operating system. Windows, macOS, and Linux packages must be built and verified on their respective CI runners.

## Repository layout

```text
src/core/              Platform-independent project and timeline rules
src/services/          Typed platform/backend service contracts
src/components/        Reusable UI components
src/                   React application
src-tauri/src/lib.rs   Shared Tauri entry point and commands
src-tauri/src/main.rs  Desktop binary entry point
src-tauri/             Native Tauri configuration
 tests/                Core logic tests
 docs/                  Product, architecture, roadmap, and status notes
```

See [docs/PRODUCT.md](docs/PRODUCT.md), [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), [docs/ROADMAP.md](docs/ROADMAP.md), [docs/PROTOTYPE-STATUS.md](docs/PROTOTYPE-STATUS.md), and [CONTRIBUTING.md](CONTRIBUTING.md).
