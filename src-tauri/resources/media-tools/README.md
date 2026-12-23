These resources are populated by the preparation script before a Windows package build.

The script downloads the pinned FFmpeg 9.1 Essentials archive, verifies its SHA-256 checksum, checks the required export encoders, and stages the FFmpeg and FFprobe executables plus upstream license notices here. The executable files are generated during packaging and are intentionally not committed to the Git repository.

For source, checksum, and redistribution information, see [the FFmpeg distribution notes](../../../docs/FFMPEG-DISTRIBUTION.md).
