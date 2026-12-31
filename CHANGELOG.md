# Changelog

All notable changes to **ImageLab** are documented in this file.
Versioning follows [SemVer](https://semver.org/) and releases are automated via [GitHub Releases](https://github.com/forkthe-world/ImageLab/releases).

## [Unreleased]

## [0.1.0] - 2026-12-31

### Added

- **Local-First WebGL2 Compositor & Desktop Shell:** 35 GLSL ES 3.00 blend modes (26 Photoshop/PSD parity + OKLab, Kubelka-Munk Spectral Pigment, Optical Glow, 3D Depth Intersect), 45 live GPU filters, 16 non-destructive GPU Layer Styles, Dual History (`HistoryPanel` + Fusion-style `ProceduralTimelineBar`), and native Tauri v2 desktop builds (Windows, macOS Universal, Linux).
- **Real-Time 3D PBR Relighting:** Interactive Cook-Torrance GGX lighting with up to 6 draggable 3D lights, clearcoat, subsurface scattering, raymarched depth shadows, SSAO, depth-of-field bokeh, depth fog, and 2.5D parallax.
- **Pro Photo Retouching & Shoot Darkroom:** Screened-Poisson Multigrid Healing Brush (`Diffusion 1–7`), dedicated Clone Stamp (`S`) with affine source transform and live ghosted brush preview, `$0` Guided Multi-Scale PatchMatch Web Worker (`Spot Heal`, `Remove`, `Patch`, `Content-Aware Fill`, Crop `Fill Edges`), 1-click Edge-Preserving Frequency Separation, 120 FPS WebGL2 `Visualize Spots`, Parametric Retouch Pins (`.ilb` v1.12), linear `RGBA16F` Develop for 24 Camera RAW formats, and `Shoot` culling & tethering.
- **GPU Brush Engine & `.abr` Parity:** 27 curated brushes, Wacom pressure/tilt auto-calibration, 2-tier Watercolor fluid physics + Water Brush, 16-strand Kubelka-Munk parametric oil & impasto, and Photoshop `.abr` v6.2 import/export.
- **Illustrator-Class Vector Engine & Editorial Publishing:** Dynamic Vector Groups, Shape Builder (`Shift+M`), Variable Width (`Shift+W`), Gradient Mesh, Live Paint, Live Blend, Live Repeaters, Perspective Grid (`Shift+P`), Symbols & Sprayer, Live Vector Graphs, Touch Type, Multi-Page Spreads & Master Pages, interactive _Chemin de Fer_ (Flatplan), CMYK Soft-Proof & Preflight, Data Merge, pure-TS Print PDF 1.7, and `.ai`/`.idml`/`.pdf`/`.psd` import.
- **9-Language Localization:** 100% AST-verified UI coverage across English, Simplified Chinese, Japanese, French, Italian, Spanish, German, Korean, and Brazilian Portuguese with OS auto-detection and lazy code-splitting.
- **Automated CI/CD & Tauri v2 Auto-Updater:** 1-click `Cut Release` workflow, cross-platform desktop release pipeline with `SHA256SUMS.txt` and `latest.json`, and privacy-first manual/opt-in desktop updates.
