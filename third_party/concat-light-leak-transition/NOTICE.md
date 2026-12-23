# Concat Light Leak transition source

The `effect.toml`, `effect.wgsl`, and `fixtures.toml` files in this directory are copied verbatim from the Concat project:

- https://github.com/jub0t/Concat/tree/main/src/crates/concat-effects/packages/concat.light-leak-transition

Copyright © 2026 Jareer Abdullah.

The copied source is licensed under **GNU Affero General Public License v3.0 or later (AGPL-3.0-or-later)**. The accompanying `LICENSE` file contains the license text. The original SPDX copyright and license headers are retained in `effect.wgsl`.

## How EasyVideoCut uses it

Concat runs this WGSL as a two-input transition in its WGPU compositor. EasyVideoCut currently builds its export through FFmpeg rather than Concat's compositor, so `src-tauri/src/media.rs` contains an FFmpeg expression that follows the same shader equations and Concat's linear-light SDR transfer curve. The original WGSL source above remains unchanged.

This third-party notice applies to the copied Concat material. It does **not** choose or declare an overall license for EasyVideoCut.
