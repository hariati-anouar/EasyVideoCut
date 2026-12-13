# Prototype status

## Implemented in the current desktop prototype
- Import and preview one local video through the native file picker.
- Browser-based file import remains available for frontend development.
- Play, pause, and seek through the edited timeline.
- Split a clip into multiple timeline segments and select each segment.
- Non-destructive trim-start and trim-end controls for the selected segment.
- Delete a selected segment and ripple-reflow the remaining segments.
- Reorder timeline segments by dragging them on the video track.
- Undo/redo the last 50 timeline and crop changes, with Ctrl+Z and Ctrl+Y shortcuts.
- Save/open project shortcuts: Ctrl+S and Ctrl+O.
- Preview canvas ratios: 16:9, 9:16, 1:1, and 4:5.
- Fit and Fill/Crop modes, plus per-segment zoom and horizontal/vertical crop positioning.
- Crop settings are part of each timeline clip and project document.
- Save and reopen single-source `.evc` project files through native dialogs.
- Persist user-selected local media asset permissions across app restarts.
- Project data preserves the project name, canvas ratio, export resolution, timeline segments, trim points, and per-segment crop settings.
- Native MP4 export renders all timeline segments in order from the current single source video.
- Segment source in/out points and per-segment crop settings are applied during export.
- Audio is trimmed and concatenated when the source contains an audio stream; video-only sources export without audio.

## Native project and export requirements and limits
- Project files currently save the absolute path to the source video. The video must remain at that path to reopen the project; media relinking is not implemented yet.
- Multiple source files and mixed media tracks are not implemented.
- FFmpeg and FFprobe must be installed and available on the system PATH.
- Export supports selectable 720p and 1080p output sizes for the selected aspect ratio. Original/custom sizes and quality controls are not implemented.
- Export progress, cancellation, quality presets, and automatic FFmpeg/FFprobe packaging are not implemented.

## Other important limitations
- Projects are currently limited to one imported source video, although that source can be split into multiple timeline segments.
- Automatic captions, model catalogue/download, local transcription, subtitle editing, and caption styles are not implemented.
- Drag-and-drop reordering, audio tracks, transitions, and effects are future work.

The current app remains an early editor prototype. Features are considered complete only when wired end-to-end and covered by suitable tests.
