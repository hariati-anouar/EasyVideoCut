# Contributing

Thanks for your interest in EasyVideoCut.

The project is in its foundation stage. Please keep contributions focused on the beginner-first desktop workflow and avoid adding large feature sets before the core editing pipeline is stable.

## Development setup

1. Install Node.js 22.13+ and npm.
2. Install Rust stable.
3. Install the platform prerequisites listed in the Tauri 2 documentation.
4. Run `npm install`.
5. Run `npm run dev` for the frontend or `npm run tauri:dev` for the desktop shell.

## Checks before a pull request

Run `npm run check`, `npm run test:core`, `npm run build`, and `cargo check --manifest-path src-tauri/Cargo.toml`.

Keep timeline/project rules platform-independent in `src/core`. Platform-specific file access and native integrations belong behind service adapters. Never commit private media, credentials, or API keys.
