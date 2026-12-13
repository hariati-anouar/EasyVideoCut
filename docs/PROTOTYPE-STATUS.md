# Prototype status

## Available in the current frontend shell
- Import and preview one local video using a browser object URL.
- Play, pause, seek, and choose a preview canvas ratio.
- Preview-only trim-start, trim-end, and delete controls.
- Split logic exists in the platform-independent core and is covered by tests, but the UI is not yet connected to a multi-clip timeline.
- Project/timeline domain helpers and unit tests.

## Not implemented yet
- Multiple clips on a timeline and clip selection.
- Project save/open UI and media relinking.
- Undo/redo.
- Actual crop rendering.
- FFmpeg processing, MP4 export, progress, and cancellation.
- Automatic captions, model catalogue, model downloads, and transcription.
- Subtitle styling, transitions, effects, and audio mixing.

The current preview controls demonstrate the interaction direction; they are not a substitute for the native editing/export pipeline.
