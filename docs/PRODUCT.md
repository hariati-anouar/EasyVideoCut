# Product direction

EasyVideoCut aims to be a beginner-first, local-first video editor. Its first complete release targets desktop, starting with Windows. The architecture should keep shared editing rules and media services reusable across Windows, macOS, Linux, Android, and iOS, while each form factor gets an appropriate interface.

## Core workflow

1. Import a video.
2. Trim, split, remove, and arrange clips on a simple timeline.
3. Generate captions locally with a user-selectable downloadable speech model.
4. Crop and resize for common aspect ratios.
5. Add basic text and subtitle styles.
6. Export a video.

## Product principles

- Make the common workflow obvious to beginners.
- Keep media processing local by default.
- Preserve original media through non-destructive edits.
- Prefer reliable, small releases over a large feature set.
- Keep platform-specific APIs behind adapters.

Transitions, effects, advanced audio tools, and cloud features are out of scope for the first milestone.
