# Third-party notices: FFmpeg and FFprobe

The Windows installer includes the FFmpeg 9.1 Essentials static build and its companion FFprobe executable, obtained from Gyan Doshi's Windows builds at https://www.gyan.dev/ffmpeg/builds/.

- Upstream archive: https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip
- Pinned SHA-256: b9bbbb3acece000cbeec994f856649354e52c773807841e78908374b24d658fd
- FFmpeg source revision: https://github.com/FFmpeg/FFmpeg/commit/74e4393595
- FFmpeg license and legal information: https://ffmpeg.org/legal.html

Gyan identifies its Windows static builds as GPLv3. The Essentials variant includes libraries used by EasyVideoCut's current export formats, including libx264, libvpx, libmp3lame, and libopus. Upstream build notes and license texts are copied into the installed media-tools/vendor-notices directory by the packaging script.

These command-line tools are separate executables invoked by EasyVideoCut. They are not linked into the EasyVideoCut Rust application. This notice does not replace the corresponding-source and other obligations that apply when redistributing a GPLv3 build; see the distribution notes before making a public release.
