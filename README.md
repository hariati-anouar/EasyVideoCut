# EasyVideoCut

**Video editing, made easy.**

EasyVideoCut is an early-stage, local-first video editor. The goal is to make the most common editing tasks approachable without the complexity of a professional editing workstation.

> **Current prototype:** import multiple local videos, images, and audio files; arrange video, image, audio, and subtitle items on type-locked timeline tracks; move selected groups together while preserving their relative track layout; start with one generic track that adopts the type of its first item; create additional tracks by dragging items vertically; mix enabled video and audio tracks during playback; delete tracks and their clips; trim or extend both clip edges; crop and resize clips; and save/reopen multi-source `.evc` projects. Export supports Original, 480p, 720p, 1080p, 2K, 4K, and 8K dimensions, Original/24/30/50/60/custom FPS, MP4, WebM, MKV, MOV, and audio-only MP3/WAV/AAC. The Windows installer includes FFmpeg and FFprobe; local development and non-Windows builds use tools available on PATH.

> **Project portability:** project files store absolute paths to imported media. Keep every source file in the same location to reopen the project. Media relinking and portable project folders are future work.

> **Codec note:** the Windows installer bundles the FFmpeg 9.1 Essentials build with the encoders used by the current export presets (H.264/libx264, VP9, FFV1, ProRes, MP3, and Opus). See [the FFmpeg distribution notes](docs/FFMPEG-DISTRIBUTION.md) for the exact source, checksum, and license details. Development builds and other platforms continue to use FFmpeg/FFprobe from PATH.

> **Name note:** EasyVideoCut is the current working name, not a cleared trademark. Similar names have been identified in the video-editing space. Recheck brand and domain availability before a public release.

## Product principles

- **Beginner-first:** show only the controls needed for the selected task.
- **Local-first:** keep media and transcription on the user's device wherever practical.
- **Non-destructive:** preserve source media and store edits as project instructions until export.
- **Cross-platform architecture, desktop-first delivery:** keep the core shareable while making Windows the first complete target.
- **Small first release:** deliver a reliable core before adding transitions, effects, and advanced audio tools.

## Current editing workflow

1. Import multiple video, image, and audio files into the media library.
2. Click an item already in the Media Library to add another instance. New projects start with one empty generic track. Its type is set by the first item placed on it; additional tracks are created by dragging an item vertically into empty space above or below a row.
3. Zoom the timeline with the slider/buttons or hold Ctrl while scrolling the mouse wheel over the timeline; the point under the pointer stays in place. Scroll horizontally to reach later parts of long videos. Drag video, image, audio, or subtitle items horizontally to move them in time, or drop them onto a compatible track of the same type (or an unused generic track). Tracks keep the type of the first item placed on them. Dropping onto another clip inserts it and shifts following clips forward. Drag an item far enough into empty space above or below a row to create a new track.
4. Drag the divider above the full-width timeline to resize the lower editing area: drag it up to give the timeline more room and shrink the upper preview workspace, or down to enlarge the preview. The Media Library shows image previews and video-frame thumbnails (with an audio waveform icon for audio files). Use the top workspace tabs for Media, Captions, Transitions, and Effects (the future tools are marked Soon). Drag the vertical dividers beside the Media Library or Inspector to resize either side panel. Remove an imported source from the Media Library with its trash button; this also removes all timeline clips using that source but never deletes the original file from disk. Split, trim, select, and delete individual clips. Timeline snapping is enabled by default: clips align to other clip edges and the playhead while moving or trimming, and the playhead snaps to clip edges while seeking. Use the magnet button immediately before Delete to toggle snapping. Drag a clip vertically into empty space to create a matching track above or below its current row. Empty duplicate tracks are cleaned up automatically after edits, while one base track for each media type in use remains available; populated tracks can also be deleted from their headers. Drag either edge of video, image, or audio clips to trim or extend them. Drag the playhead handle above the tracks to seek. Press Delete or Backspace to remove the selected clip; deleting a clip preserves the timing and gaps of all remaining clips. Use the Inspector or preview handles to resize and reposition visual clips. In the preview, the magnet also snaps video and image centers to the canvas horizontally, vertically, or both, with visible guide lines; image overlays can move beyond the canvas edges.
5. Switch to **Captions** in the top bar to add individual subtitles at the playhead, edit their wording and timing in the Inspector, place subtitle blocks on dedicated caption tracks, choose a visual preset, and preview them over the video. Import or export standard `.srt` files; caption styles and the default style are saved in the `.evc` project.
6. Use **Captions → Auto** to download a local Whisper model, mark the one you want as active, choose a spoken language, and generate subtitles from the selected video or audio clip. The initial catalog includes Tiny, Base, and Small English/multilingual models. Downloads are verified with SHA-256 and can be cancelled; the model weights are stored separately in the app data folder and are not bundled with the installer. Transcription runs locally using FFmpeg and Whisper.cpp.
7. Save and reopen projects as `.evc` files. The original source files remain unchanged.
6. Enable or mute sound independently for each video or audio track; enabled tracks play together during timeline preview. Export video using MP4/H.264, WebM/VP9, MKV/FFV1, or MOV/ProRes 422, or export the timeline audio as MP3, WAV, or AAC.

## Export behavior

- **Resolution:** Original, 480p, 720p, 1080p, 1440p (2K), 2160p (4K), or 4320p (8K).
- **Original:** uses the first source video's dimensions when available and does not upscale low-resolution sources automatically. If the first source is below the supported Original range, the initial preset falls back to 1080p.
- **FPS:** Original is the default; FFprobe reads the source frame rate. Optional output rates are 24, 30, 50, 60, or a custom value from 1 to 240 FPS.
- **Aspect ratio:** resolution changes preserve the selected canvas aspect ratio; media is fitted or cropped rather than stretched.
- **Audio-only:** mixes audio from timeline audio clips and audio streams in video clips into MP3, WAV, or AAC.

## Technology

- **Desktop/mobile shell:** Tauri 2.
- **Shared application backend:** Rust.
- **Interface:** React, TypeScript, and Vite.
- **Media processing:** FFmpeg and FFprobe, called by the Rust media service.
- **Project data:** versioned JSON `.evc` documents that reference original local media files.
- **Speech recognition:** Whisper.cpp models are downloaded on demand, verified, and stored locally; no audio is sent to a hosted transcription service.

The Tauri application startup is shared through `src-tauri/src/lib.rs`, so future Android and iOS targets do not require a second application entry point. Platform-specific filesystem access, dialogs, packaging, and permissions stay behind adapters.

## Run the frontend prototype

Requirements: Node.js 22.13+ and npm.

```bash
npm install
npm run dev
```

The browser-based importer is useful for UI development. Native project saving and FFmpeg export require the Tauri desktop application and media files selected through its native file picker.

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

The Windows packaging command downloads and verifies the pinned FFmpeg 9.1 Essentials archive, stages ffmpeg.exe and ffprobe.exe, and bundles them with the installer. For npm run tauri:dev, install FFmpeg and FFprobe locally and make both commands available on PATH.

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
3. Select **Run workflow** on the branch you want to package.
4. When the run succeeds, open the run page and download the `EasyVideoCut-Windows-Setup` artifact.

This is a development installer, not a signed public release. The Windows setup bundles FFmpeg 9.1 Essentials and FFprobe automatically; users do not need a separate FFmpeg installation or PATH change. The bundled static FFmpeg build is GPLv3; retain the included notices and review [the distribution notes](docs/FFMPEG-DISTRIBUTION.md) before publishing releases.

## License

No open-source license has been selected yet. Public repository visibility does not by itself grant permission to reuse or redistribute the code. See [LICENSE-DECISION.md](LICENSE-DECISION.md).
