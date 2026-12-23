# FFmpeg and FFprobe distribution

## Windows packaging

The Windows NSIS installer stages FFmpeg automatically through scripts/prepare-ffmpeg.ps1. The script:

1. Downloads the FFmpeg 9.1 Essentials ZIP from Gyan's Windows builds.
2. Verifies the pinned SHA-256 digest before extracting any executable.
3. Confirms that both ffmpeg.exe and ffprobe.exe run.
4. Checks the encoders used by the current export presets: libx264, libvpx-vp9, ffv1, prores_ks, libmp3lame, and libopus.
5. Copies the two executables and upstream text notices into src-tauri/resources/media-tools, which Tauri bundles into the installer as media-tools/.

The exact pinned archive is:

- Archive: https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip
- Version: 9.1 (64-bit static Essentials build)
- SHA-256: b9bbbb3acece000cbeec994f856649354e52c773807841e78908374b24d658fd
- Upstream FFmpeg source revision: https://github.com/FFmpeg/FFmpeg/commit/74e4393595

The hash is intentionally pinned rather than fetched as a trust-on-first-use value. When updating FFmpeg, review the new archive, verify its published checksum and codec list, then update the script and this file together.

## Runtime behavior

At Windows startup, EasyVideoCut resolves the two bundled executables through Tauri's resource directory and prepends their folder to the child-process search path. This does not modify the Windows system PATH or require administrator rights. All existing FFmpeg and FFprobe calls then use the bundled pair.

When running from source with npm run tauri:dev, or packaging/running a non-Windows target, EasyVideoCut continues to use FFmpeg and FFprobe found on the developer's PATH. The current packaged installer target is Windows NSIS.

## Licensing and source

Gyan states that its Windows static builds are GPLv3. The Essentials build includes GPL-licensed external libraries such as libx264, as well as other external components; consult the upstream build notes copied into media-tools/vendor-notices and their individual license terms. FFmpeg's general license information is at https://ffmpeg.org/legal.html.

The packaging script also includes the upstream FFmpeg license texts for source revision 74e4393595. The corresponding FFmpeg source is available at https://github.com/FFmpeg/FFmpeg/tree/74e4393595. Gyan's build page is the source for the specific prebuilt Windows package: https://www.gyan.dev/ffmpeg/builds/.

**Release checklist:** the FFmpeg project explains that redistributors must meet the license obligations applicable to the exact FFmpeg build and its enabled external libraries. Before publishing a public installer, retain and make available the complete corresponding source/build materials for the bundled build and all covered external libraries, alongside the notices. The source links in this document are provenance references; they are not, by themselves, a substitute for checking that complete-source requirement. This document is not legal advice.
