# Changelog

Each version links to its release notes, downloads and checksums. For work still on `next`, see the [roadmap](ROADMAP.md).

## Unreleased

[Changes since 1.0.0](https://github.com/imagine-art/OpenKrea/compare/v1.0.0...main)

### Fixes

- Black and white, blur, brightness, contrast, saturation, hue and invert now apply to saved pictures and video in Safari, where the canvas has no `filter`. Image effects in the layered editor work there too.

### New pictures

The 16 gallery pictures replace the stock photos, and the README has new artwork. We made them with ImagineArt from our own prompts, which are in [the record](docs/photos.json). The pictures are AVIF files, checked to look the same as the originals, and the README header is a smooth animation at a fraction of its earlier size.

## [1.0.0](https://github.com/imagine-art/OpenKrea/releases/tag/v1.0.0) · 29 December 2026

The first stable release. OpenKrea is free and open source under Apache 2.0.

### Create

- **Rates** shows live provider prices, with ImagineArt first and the rest from the lowest price up. A paid request always asks for the current price first.
- Open and edit 3D scans, plan timed camera paths and place objects by region.
- Vector paths, settings and undo history are saved in projects you can reopen.
- Workspaces can have members, roles, shared boards and spending limits when you host the server.

### New: Sketch

[`apps/sketch`](apps/sketch/README.md) is a small drawing app. Draw, watch a preview follow your lines, compare styles, enlarge the result and turn it into a short clip. ([#1](https://github.com/imagine-art/OpenKrea/pull/1) to [#9](https://github.com/imagine-art/OpenKrea/pull/9))

### Fixes

- Files and moodboards saved in another tab are kept. ([#11](https://github.com/imagine-art/OpenKrea/pull/11))
- Unfinished workflows can be saved as drafts. ([#13](https://github.com/imagine-art/OpenKrea/pull/13))
- Sequences, motion projects and photo edits each keep every saved project. ([#15](https://github.com/imagine-art/OpenKrea/pull/15))
- Surround sound is mixed to stereo instead of being refused. ([#17](https://github.com/imagine-art/OpenKrea/pull/17))
- Models install on exFAT and other drives without hard links. ([#18](https://github.com/imagine-art/OpenKrea/pull/18))
- Rebuilt the banner, canvas showcase and social preview with OpenKrea drawings and saved results. Added a [source record](docs/media-sources.md) and checksums for the gallery photos.

[Everything since the last release](https://github.com/imagine-art/OpenKrea/compare/studio-2026.12.29.2...v1.0.0)

## [studio-2026.12.29.2](https://github.com/imagine-art/OpenKrea/releases/tag/studio-2026.12.29.2) · 29 December 2026

### Local models and editing

- Made Z-Image Turbo the automatic recommendation on compatible hardware. Added full-size renders, painted selections and retries with the original reference crop.
- Added setup for short Wan video jobs through ComfyUI, with a compact pack for compatible GGUF installations. The [release notes](https://github.com/imagine-art/OpenKrea/releases/tag/studio-2026.12.29.2) flag local video rendering as unverified for this build.
- Added on-device English speech, writing, pixel art and subject selection. Each tool loads its model on demand.
- Added **Start with provider** for fal, Replicate and ImagineArt. The launcher accepts a key for one session and the studio asks for approval before sending a paid image request.

### Projects and workflows

- Added named image sessions, batch downloads and a way to restore items from Trash in Files.
- Added groups and notes to the Node Editor, plus reusable app forms with ordered inputs and saved versions. Workflows can now combine image, text, audio and video steps.
- Added two-track audio mixing, video draft recovery and a slider to compare a 3D relief with its source image.

[Compare the two releases](https://github.com/imagine-art/OpenKrea/compare/studio-2026.12.29...studio-2026.12.29.2)

## [studio-2026.12.29](https://github.com/imagine-art/OpenKrea/releases/tag/studio-2026.12.29) · 29 December 2026

- Published the browser studio and portable downloads for macOS, Windows and Linux. The desktop launcher pairs the browser with a local runner and checks available hardware.
- Introduced the Realtime canvas, image and video tools, Files, moodboards and node workflows. Hosted image nodes ask for approval on each paid request.
- Added Motion Studio with editable keyframes, synchronized audio, JSON projects and video export.
