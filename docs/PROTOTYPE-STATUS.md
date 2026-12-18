# Prototype status

## Implemented in the current development branch
- Import multiple local video, image, and audio files without replacing media already imported.
- Keep imported assets in a media library.
- Add video clips to a video track, images to an overlay track, and audio files to an audio track.
- Add additional video, overlay, and audio layers.
- Drag timeline clips horizontally and between tracks; dropping onto an occupied segment inserts the clip and shifts later segments instead of stacking them.
- Split, trim, select, and delete individual clips.
- Adjustable horizontal timeline zoom with a horizontally scrollable canvas and empty space after the final clip.
- A single aligned playhead handle and vertical line above the tracks; clicking or dragging it seeks to the same timeline position.
- Preview overlapping video and image layers, plus timeline audio clips.
- Per-clip Fit/Fill, resize from the Inspector or preview resize handle, and horizontal/vertical positioning by Inspector controls or directly dragging the preview.
- Resize image overlays from 10% to 300%, including placement beyond the canvas edges.
- Extract a video's embedded audio to an aligned, independently editable audio-track clip while muting the original clip's embedded audio.
- Click an existing Media Library item to place another instance on the timeline.
- Multi-source `.evc` project save/open support, including media types, tracks, clips, trim points, and export settings.
- Original, 480p, 720p, 1080p, 1440p (2K), 2160p (4K), and 4320p (8K) output resolution choices.
- Original FPS by default, with 24, 30, 50, 60, and custom FPS choices.
- MP4/H.264, WebM/VP9, MKV/FFV1, and MOV/ProRes 422 video output options.
- Audio-only MP3, WAV, and AAC export.
- FFmpeg export graph composes video/image layers and mixes available audio streams from video and audio clips.

## Important requirements and limits
- Project files store absolute paths to imported media. Every source file must remain at its saved path to reopen the project; media relinking is not implemented.
- FFmpeg and FFprobe must be installed and available on PATH.
- The installed FFmpeg build must include the selected encoder. Encoder availability varies by FFmpeg distribution.
- Original resolution uses the first source video's dimensions when available. Sources below the supported Original range default to 1080p when first imported.
- The browser importer is for frontend development; native project save/reopen and export require the desktop app and native file paths.
- Export progress/cancellation and automatic FFmpeg/FFprobe packaging are not implemented.
- The multi-layer preview/export pipeline still requires manual Windows validation with real mixed media and each output encoder. CI verifies TypeScript/Rust checks and unit tests but does not replace real-world media testing.

## Not implemented yet
- Automatic captions, model catalogue/download, local transcription, subtitle editing, and caption styles.
- Media relinking and portable project folders.
- Audio volume automation, mute/fade tools, and waveforms.
- Transitions, visual effects, and keyframing.

The app remains an early editor prototype. New capabilities should be tested end-to-end before being described as production-ready.
