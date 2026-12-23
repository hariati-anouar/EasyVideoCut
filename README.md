# EasyVideoCut

**A simple desktop video editor for everyday editing.**

[![CI](https://github.com/hariati-anouar/EasyVideoCut/actions/workflows/ci.yml/badge.svg?branch=feature/multitrack-export)](https://github.com/hariati-anouar/EasyVideoCut/actions/workflows/ci.yml)
[![Windows Setup](https://github.com/hariati-anouar/EasyVideoCut/actions/workflows/windows-package.yml/badge.svg?branch=feature/multitrack-export)](https://github.com/hariati-anouar/EasyVideoCut/actions/workflows/windows-package.yml)
[![Android APK](https://github.com/hariati-anouar/EasyVideoCut/actions/workflows/android-package.yml/badge.svg?branch=feature/multitrack-export)](https://github.com/hariati-anouar/EasyVideoCut/actions/workflows/android-package.yml)

EasyVideoCut is an early-stage, local-first video editor built around a straightforward workflow: import media, arrange it on a multitrack timeline, make visual and audio adjustments, add captions and transitions, then export the result. Media processing and speech recognition run locally on the device.

> **Development status:** this repository is actively evolving. The feature list below describes the current prototype, not a promise that every feature is production-ready.

## Screenshots

The screenshot areas are intentionally left open so project screenshots can be added later.

### Main editor

<!-- ADD SCREENSHOT HERE: docs/images/main-editor.png -->

_Screenshot placeholder — add the main editor image here._

### Media Library and timeline

<!-- ADD SCREENSHOT HERE: docs/images/media-library-timeline.png -->

_Screenshot placeholder — add the Media Library and timeline image here._

### Captions, transitions, and effects

<!-- ADD SCREENSHOT HERE: docs/images/captions-transitions-effects.png -->

_Screenshot placeholder — add the captions, transitions, and effects image here._

## Current features

- **Media Library:** import multiple local videos, images, and audio files; preview thumbnails; add another instance of an imported item to the timeline.
- **Multitrack timeline:** arrange video, image, audio, and subtitle items on separate compatible tracks; create tracks by dragging vertically; move, split, trim, and delete clips; multi-select and move groups; use snapping and undo/redo.
- **Compound clips:** group selected timeline clips into a compound group and ungroup them while preserving the original clip timing and track layout.
- **Visual controls:** resize, position, rotate, and mirror video or image layers; crop video; adjust opacity; use on-canvas handles and center guides.
- **Keyframes:** animate supported visual properties and clip volume over time, with interpolation handled by the preview and FFmpeg export pipeline.
- **Transitions:** add transitions between adjacent clips, including Light Leak and other built-in transition styles.
- **Effects:** apply and adjust the currently available clip effects.
- **Captions:** create and edit subtitles, style them, and import or export standard SRT files.
- **Automatic captions:** download a local Whisper model, choose a language, and transcribe video or audio without sending media to a hosted transcription service.
- **Audio controls:** manage clip and track audio, adjust volume, mute clips, and use fade in/out controls.
- **Export:** render video or audio with FFmpeg using the available output formats, resolutions, and frame-rate settings.
- **Preview proxies:** optionally create cached half-resolution or quarter-resolution copies of imported desktop videos to make timeline preview lighter. Proxies are used only for preview; **export always uses the original source files**.

## Preview proxies

Large or high-resolution videos can be demanding to decode during editing, especially on computers without a dedicated graphics card. For videos opened through the desktop file picker, choose **Half (50%)** or **Quarter (25%)** in the Media Library to create a cached preview copy.

- **Original:** use the source video for preview.
- **Half:** create a preview copy at half width and half height.
- **Quarter:** create a preview copy at one quarter width and one quarter height.
- The generated proxy is kept in the application's cache and can be reused.
- Switching proxy preview off does not change the project edit or source file.
- Export reads the original media path and does not use the reduced-resolution proxy.

The proxy option is currently available for video files imported with the native desktop file picker. Browser-only file imports do not have a native file path for proxy generation.

## Typical workflow

1. Import videos, images, and audio into the Media Library.
2. Click a library item to add it to the timeline. New projects begin with an empty general track that adopts the type of the first item placed on it.
3. Arrange clips across compatible tracks. Drag clips horizontally to change timing or vertically to create/move tracks. Use Ctrl/Command-click to select multiple items.
4. Use the timeline tools to split, trim, snap, move, copy, paste, compound, or delete items. Deleting a clip preserves the timing and gaps of the remaining clips.
5. Select a video or image to adjust its scale, position, rotation, mirror, crop, opacity, and keyframes in the Inspector or preview. Select subtitles to edit their text, timing, and style.
6. Open Captions to create subtitles manually, import an SRT file, or run local Whisper transcription.
7. Add transitions between cuts and apply the available clip effects. Preview proxies can be enabled for large videos to reduce the decoding load during editing.
8. Save the project as an `.evc` file and export the final video or audio. Export uses the original source files.

## Export

Current export choices include:

- **Video resolutions:** Original, 480p, 720p, 1080p, 2K, 4K, and 8K, subject to source and canvas settings.
- **Frame rates:** Original, 24, 30, 50, 60, or a custom rate from 1 to 240 FPS.
- **Video containers/codecs:** MP4/H.264, WebM/VP9, MKV/FFV1, and MOV/ProRes 422.
- **Audio-only formats:** MP3, WAV, and AAC.
- **Captions:** project captions can be included in video export; SRT import/export is available separately.

The Original resolution option uses the first source video's dimensions when available and avoids automatically upscaling low-resolution footage.

## Technology

- **Desktop shell:** Tauri 2.
- **Application logic:** React, TypeScript, and Rust.
- **Frontend build:** Vite.
- **Media processing:** FFmpeg and FFprobe.
- **Speech recognition:** Whisper.cpp with locally downloaded models.
- **Project format:** versioned JSON documents stored as `.evc` files.

## Run the frontend prototype

Requirements: Node.js 22.13+ and npm.

```bash
npm install
npm run dev
```

The browser-based importer is useful for interface development. Native project saving, proxy generation, and FFmpeg export require the Tauri desktop application.

## Run the desktop application

Install the Tauri 2 prerequisites for your operating system, including Rust and native build tools, then run:

```bash
npm install
npm run tauri:dev
```

For local development, install FFmpeg and FFprobe and make both commands available on `PATH`. The Windows installer bundles the supported FFmpeg and FFprobe executables.

## Checks and tests

```bash
npm run check
npm run test:core
npm run build
cargo check --manifest-path src-tauri/Cargo.toml
cargo test --manifest-path src-tauri/Cargo.toml --lib
```

Browser interaction tests use Playwright:

```bash
npm run test:e2e
```

## Build a Windows installer (.exe)

The **Windows Setup** GitHub Actions workflow builds a 64-bit Windows NSIS setup executable:

1. Open the repository's **Actions** tab.
2. Choose **Windows Setup**.
3. Select **Run workflow** on the branch to package.
4. When the run succeeds, open its page and download the `EasyVideoCut-Windows-Setup` artifact.

[Open Windows Setup workflow](https://github.com/hariati-anouar/EasyVideoCut/actions/workflows/windows-package.yml)

This is a development installer, not a signed public release. The Windows package includes FFmpeg 9.1 Essentials and FFprobe. The bundled FFmpeg build is GPLv3; retain the included notices and review [the distribution notes](docs/FFMPEG-DISTRIBUTION.md) before publishing.

The repository also contains CI and Android APK workflows:

- [CI and automated tests](https://github.com/hariati-anouar/EasyVideoCut/actions/workflows/ci.yml)
- [Android APK workflow](https://github.com/hariati-anouar/EasyVideoCut/actions/workflows/android-package.yml)

## Project documentation

- [Product overview](docs/PRODUCT.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Roadmap](docs/ROADMAP.md)
- [Prototype status](docs/PROTOTYPE-STATUS.md)
- [FFmpeg distribution notes](docs/FFMPEG-DISTRIBUTION.md)
- [Contributing](CONTRIBUTING.md)

## Project notes

Project documents currently store references to local source files. Keep the original media files in the same location to reopen a project; portable project folders and automatic media relinking remain future improvements.

The current preview proxy cache covers reduced-resolution video copies. Caching rendered effects and compound-clip previews is a separate optimization and is not described as implemented here.

EasyVideoCut is the current working name; trademark and domain availability have not been cleared.

## License

No open-source license has been selected yet. Public repository visibility does not by itself grant permission to reuse or redistribute the code. See [LICENSE-DECISION.md](LICENSE-DECISION.md).
