# Prototype status

## Implemented in the current frontend prototype
- Import and preview one local video through the browser prototype or native file picker.
- Play, pause, and seek through the edited timeline.
- Split a clip into two timeline segments and select each segment.
- Non-destructive trim-start and trim-end controls for the selected segment.
- Delete a selected segment and ripple-reflow the remaining segments.
- Preview canvas ratios: 16:9, 9:16, 1:1, and 4:5.
- Fit and Fill/Crop preview modes.
- Preview crop zoom and horizontal/vertical position sliders.
- Project document and timeline domain helpers with unit tests.

## Native export foundation
- Rust exposes FFmpeg version detection and an MP4 crop/resize export command.
- The export command validates paths, output dimensions, crop position, and zoom.
- FFmpeg must currently be installed and available on the system PATH.
- The command is not yet connected to a native file picker or the frontend Export button.

## Important limitations
- Only one source video can currently be imported; multiple files and mixed media tracks are not implemented.
- Split, trim, and delete update the in-memory timeline only. Project save/open is not implemented.
- Crop, zoom, and canvas ratio affect the preview. The native FFmpeg command can render a crop/resize request, but the UI does not call it yet.
- Export progress, cancellation, resolution presets, and automatic FFmpeg packaging are not implemented.
- Automatic captions, model catalogue/download, local transcription, and subtitle editing are not implemented.
- Drag-and-drop reordering, undo/redo, audio tracks, transitions, and effects are future work.

The current app remains an early editor prototype. Features are only considered complete when wired end-to-end and covered by suitable tests.
