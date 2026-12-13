# Prototype status

## Implemented in the current frontend prototype
- Import and preview one local video.
- Play, pause, and seek through the edited timeline.
- Split a clip into two timeline segments and select each segment.
- Non-destructive trim-start and trim-end controls for the selected segment.
- Delete a selected segment and ripple-reflow the remaining segments.
- Preview canvas ratios: 16:9, 9:16, 1:1, and 4:5.
- Fit and Fill/Crop preview modes.
- Project document and timeline domain helpers with unit tests.

## Important limitations
- Only one source video can currently be imported; multiple files and mixed media tracks are not implemented.
- Split, trim, and delete update the in-memory timeline only. Project save/open is not implemented.
- Fit/Fill and canvas ratios change the preview only. Crop position, zoom, and final output resizing are not yet rendered into an exported video.
- The current video preview is browser-based. FFmpeg rendering, MP4 export, progress, and cancellation are not implemented.
- Automatic captions, model catalogue/download, local transcription, and subtitle editing are not implemented.
- Drag-and-drop reordering, undo/redo, audio tracks, transitions, and effects are future work.

The current app is an interaction prototype, not yet a finished non-linear video editor. A feature is considered complete only when it works end-to-end and survives project save/reopen and export.
