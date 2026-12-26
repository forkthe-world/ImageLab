# ImageLab — Technical & Product Specification

> **Status:** v1.0 Architecture & Feature Specification  
> **Target Product:** Local-first, web-native AI-native & geometry-aware layered image studio powered by **Nano Banana 3** (`gemini-nano-banana-3`) and an imperative **WebGL2 GLSL ES 3.00** compositor.

---

## 1. Product Vision & Stack Rationale

Classic image editors treat AI as a flat "generate & paste" modal. ImageLab treats **Nano Banana 3**'s native spatial primitives—4-channel RGBA transparency, single-call layer decomposition, and dense visual perception (3D surface normals, metric depth, segmentation)—as first-class citizens inside a **60 FPS GPU-accelerated layered studio**:

1. **Instant Scene-to-Layers ("Explode"):** Generate or split flat scenes into 3–6 aligned, full-canvas layers (inpainted background + transparent RGBA cutouts + typography) in a single API call.
2. **Zero-Cost Real-Time 3D Relighting & Depth FX:** Fetch pixel-aligned 3D surface normals, metric depth, instance segmentation (with 1-click opacity/AI mask or cutout extraction), and optional intrinsic PBR maps (de-lit albedo, roughness, metallic, AO, emissive) per layer, then drag virtual 3D point/directional/rim lights, adjust roughness, focus-plane bokeh DoF, atmospheric fog, and 2.5D parallax interactively on the GPU with zero extra API calls — or run a final AI Render Polish pass for multi-bounce GI.
3. **Byte-Preserving Masking & Doodle Guidance:** Paint soft or binary masks and annotation ink directly on the canvas; unmasked pixels are strictly byte-preserved client-side.
4. **Tiered Cost-Aware Workflow (`0.5K` -> `8K`):** Draft cheaply at `0.5K`/`1K` with live `$` estimates, session spend ledger, and collapsible visual thinking traces, then selectively upscale to `4K`/`8K`.
5. **Local-First Ownership:** Pure static Astro + React 19 + WebGL2 app (zero Node.js runtime server), storing projects in open `.imagelab` ZIP containers with SHA-256 integrity checks and IndexedDB autosave.

### Stack Decision: Pure WebGL2 + TypeScript (No Rust/WASM)

ImageLab uses **Astro 7 + React 19 + Tailwind CSS v4 + Zustand 5 + Raw WebGL2 GLSL ES 3.00 + TypeScript**:

- GPU fragment shaders execute per-pixel Porter-Duff compositing, 12 blend modes, Cook-Torrance GGX PBR 3D relighting (clearcoat lobe, subsurface wrap/backlit scattering, albedo micro-bump, depth-heightfield raymarched self-shadows, per-light layer linking, layer-Z backlighting, and 2.5D projected soft cast shadows), `RGBA16F` half-float internal FBOs with IEC 61966-2-1 sRGB transfer, selectable tone mappers (`ACES`, `AgX`, `Khronos PBR Neutral`, `Reinhard`, `Linear`), unified composited world-depth 8-tap SSAO & 16-tap Vogel-disk DoF bokeh, and triangular output dithering natively on the GPU without CPU-to-WASM memory copies.
- Pure `fflate` ZIP + Web Crypto SHA-256 run off the main thread in a dedicated Web Worker (`containerWorker.ts` with automatic fallback in Node unit tests), and typed-array mask compositing runs cleanly across browser, Tauri desktop WebView, and Node 24 tests.
- Dual-target deployment: static client-first web app served by Caddy 2 (`dist/`) plus an optional native desktop wrapper via **Tauri v2** (`src-tauri/`) sharing the exact same `dist/` bundle through a single `src/lib/platform.ts` runtime adapter.

---

## 2. Nano Banana 3 Capability & Provider Matrix

| Capability                               | OpenRouter (`google/gemini-nano-banana-3`)       | Gemini Direct (`v1beta/interactions`)              |
| :--------------------------------------- | :----------------------------------------------- | :------------------------------------------------- |
| Native 4-ch RGBA Alpha PNG               | Yes (`image_config.background: 'transparent'`)   | Yes (`response_format.background: 'transparent'`)  |
| Single-call 3–6 Layer Decomposition      | Yes (returns multiple `message.images[]`)        | Yes (returns multiple `model_output` blocks)       |
| Dense Perception (Normals / Depth / Seg) | Yes (prompt-driven lossless PNG)                 | Yes (prompt-driven lossless PNG)                   |
| Resolution Tiers                         | `0.5K \| 1K \| 2K \| 4K \| 8K`                   | `0.5K..8K` + custom W×H (`512..5632` step 32)      |
| 14 Aspect Ratios + 14 Reference Images   | Yes                                              | Yes                                                |
| Thinking Effort & Thought Signatures     | Yes (`reasoning.effort` + `reasoning_details`)   | Yes (`thinking_level` + `previous_interaction_id`) |
| Google Search Grounding                  | Yes (`plugins: [{ id: 'web' }]`, `+$0.014`)      | Yes (native Google Search tool)                    |
| Native `svg_layering` (`image/svg+xml`)  | Ignored (client editable text fallback)          | Yes (`response_format.task: 'svg_layering'`)       |
| Server-side Binary Hard Mask             | No (enforced client-side via `maskComposite.ts`) | Yes (`image_metadata.reference_type: 'mask'`)      |

---

## 3. Canonical Data Model & `.imagelab` v1 Container

- **Top-level `StudioDocument` (`.imagelab` v1.7):** `id`, `name`, `formatVersion: 1`, `schemaRevision: '1.7'`, `width`, `height`, `dpi`, `aspectRatio`, `backgroundColor`, `layers[]`, `groups[]`, `guides[]`, `selectedLayerId`, `relight`, `depthFx`, `postFx`, `domainProfile`, `styleBible`, `pixelArtMode`, `references[]` (max 14), `brandKit` (HEX swatches + named fonts), `conversation[]`, `history[]` (sparse-delta 80-step history), `historyIndex`, `snapshots[]` (named checkpoints), `timeline` (Fusion 360 procedural feature tree), `modifiedAt`.
- **ZIP Layout (`.imagelab`):**
  - `mimetype` (stored uncompressed `level: 0`: `application/vnd.imagelab+zip`)
  - `manifest.json` (`formatVersion`, `writer`, `createdAt`, `parts`: map of archive path to lowercase hex SHA-256)
  - `project.json` (conforms to [imagelab-v1.schema.json](format/imagelab-v1.schema.json); binary data URLs externalized to `assets/` and `masks/`)
  - `assets/<id>.<ext>`, `masks/<id>.png`, optional `thumbnails/preview.png`
  - Unknown entries preserved in `containerExtras` on round-trip.

---

## 4. Phased Delivery Roadmap

- **Phase 1 (Complete):** Core TS engines (`pricing`, `prompts`, `maskComposite`, `svgParser`, `container`, `aiClient`, `commandPalette`, `perceptionAlign`, `pbrMath`, `workspacePersistence`), Cook-Torrance GGX PBR WebGL2 compositor + 2.5D cast shadows + Canvas2D fallback, Fusion-style desktop studio shell, real NB3 Mug 3D Relight & SOL 3-Layer demos, bilingual EN/FR i18n, Web Worker container I/O, Tauri v2 desktop wrapper, and unit + browser QA.
- **Phase 2:** Intrinsic PBR maps (de-lit albedo, spatial roughness/metallic, AO, emissive), HDRI IBL, unified world-depth bokeh & raymarched shadows, and non-rigid optical-flow explode registration.
- **Phase 3:** Layer groups, clipping & adjustment layers, smart filters, full brush/selection/vector toolset, PSD/AOV/EXR export, OPFS + tiled 4K–16K rendering, and 2.5D motion export. See [docs/ROADMAP.md](ROADMAP.md) for the exhaustive launch checklist.

---

## 5. Mandatory Verification Invariants

1. **Byte-Preserving Mask:** For any pixel where `maskAlpha === 0` (after inversion/feather), `compositeMaskedRgba` output `(R, G, B, A)` is bit-identical to `original`.
2. **Container Round-Trip & Tamper Detection:** Saving and loading a `.imagelab` ZIP preserves all layers, metadata, assets, and unknown extras; modifying any byte of a tracked part fails SHA-256 verification; `formatVersion > 1` is rejected cleanly.
3. **SVG Sanitization:** `sanitizeSvgMarkup` strips `<script>`, `<iframe>`, `<object>`, `<embed>`, `<foreignObject>`, `<style>`, `<animate*>`/`<set>`, `on*` event attributes, CSS `url(...)`/`expression(...)`, and unsafe/external `href`/`xlink:href`/`src` URIs using hardened regex + browser `DOMParser`.
4. **Zero Hardcoded Secrets:** Repo scan for `sk-or-v1-` and `AIza` returns 0 matches.
5. **Compile-Time i18n Parity:** `fr.ts` satisfies `Record<keyof typeof en, string>` under `astro check`.

---

## 6. Modular Repository Architecture

- **State & Slices (`src/store/`):** `studioStore.ts` composes `slices/layerSlice.ts`, `slices/relightSlice.ts`, and `slices/aiSlice.ts` using shared `studioTypes.ts` and `studioHelpers.ts`, alongside `shootStore.ts` for live tethered/folder photography shoots.
- **Studio UI (`src/components/studio/`):** `StudioRoot.tsx` mounts the shell (`AppBar` with StudioLink Persona Switcher, `AppMenuBar`, `ToolOptionsBar`, `ToolRail`, dockable columns & multi-window `ViewportWorkspace`, `BottomBar` with `ProceduralTimelineBar`, and lazy-loaded dialogs including `ExportDialog`, `SettingsDialog`, `AboutDialog`, `ShortcutsDialog`, `PatternDialog`, and `ProceduralStudioDialog`).
- **Rendering & AI Engines (`src/lib/`):** Imperative WebGL2 GLSL ES 3.00 compositor (`webgl/`), unified resolution-independent Vector Engine & Dynamic Vector Groups ([docs/VECTOR_ARCHITECTURE.md](VECTOR_ARCHITECTURE.md), `src/lib/vector/`), dual-provider Nano Banana 3 facade (`aiClient.ts`), `.imagelab` ZIP Worker (`container.ts` / `containerWorker.ts`), byte-preserving masks (`maskComposite.ts`), and Browser/Tauri runtime adapter (`platform.ts`).
