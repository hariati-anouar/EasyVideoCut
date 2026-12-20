# End-to-end browser tests

EasyVideoCut uses Playwright to drive the actual React editor in Chromium. The suite runs pointer gestures against the rendered timeline and checks visible results, saved project contents, and the export-progress UI.

## Run locally

1. Install dependencies: `npm install`
2. Install the browser once: `npx playwright install chromium`
3. Run browser tests: `npm run test:e2e`
4. Run all existing unit tests and browser tests: `npm run test:all`

The tests start a separate Vite server on `127.0.0.1:1421`, leaving the normal desktop development port untouched.

## Covered workflows

- Start a new project and import two video items into the media library.
- Split a clip at the playhead, trim a clip edge, and drag a clip horizontally without rippling other clips.
- Drag a clip vertically to create a separate track.
- Drag a Light Leak preset onto a cut, preview it, and remove it.
- Save a project, reopen it from Recent Projects, and verify that its clips and transition are restored.
- Start an export, observe an intermediate progress value, and verify the completed state and export request.

## Test boundary

These are browser-level end-to-end tests of the real editor UI and timeline event handlers. They replace only operating-system and media-tool boundaries: native file dialogs, filesystem/project commands, media metadata/decoding, waveform extraction, and FFmpeg export. The mocked export emits deterministic progress events so the progress UI can be tested without encoding real media.

They do not replace a final Windows desktop smoke test with the bundled FFmpeg/FFprobe binaries and real sample video/audio files. That remains a separate validation step for installer/runtime integration and output media correctness.
