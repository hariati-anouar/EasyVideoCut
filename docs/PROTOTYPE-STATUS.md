# Prototype status

## Implemented in the current desktop prototype
- Import and preview one local video through the native file picker.
- Browser-based file import remains available for frontend development.
- Play, pause, and seek through the edited timeline.
- Split a clip into two timeline segments and select each segment.
- Non-destructive trim-start and trim-end controls for the selected segment.
- Delete a selected segment and ripple-reflow the remaining segments.
- Preview canvas ratios: 16:9, 9:16, 1:1, and 4:5.
- Fit and Fill/Crop modes, plus per-segment zoom and horizontal/vertical crop positioning.
- Crop settings are part of each timeline clip and the project document model.
- Single-segment MP4 export through the Tauri/Rust FFmpeg command, including the selected segment's source trim range and crop/resize settings.

## Native export requirements and limits
- FFmpeg must be installed and available on the system PATH.
- The export dialog and UI are connected, but export is currently limited to exactly one timeline segment.
- Output dimensions are currently fixed to a 1080-pixel baseline for the selected aspect ratio.
- Multi-segment rendering, export progress, cancellation, and automatic FFmpeg packaging are not implemented.
- The FFmpeg version command is available from the native backend, but a persistent readiness indicator is not yet shown in the UI.

## Other important limitations
- Only one source video can currently be imported; multiple source files and mixed media tracks are not implemented.
- Split, trim, delete, and crop settings remain in memory until project save/open is implemented.
- Automatic captions, model catalogue/download, local transcription, subtitle editing, and caption styles are not implemented.
- Drag-and-drop reordering, undo/redo, audio tracks, transitions, and effects are future work.

The current app is an early editing prototype, not a finished non-linear video editor. A feature is considered complete only when it works end-to-end and is covered by suitable tests.
