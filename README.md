<p align="center">
	<picture>
		<source media="(prefers-color-scheme: dark)" srcset="docs/assets/hero-banner-dark.png" />
		<source media="(prefers-color-scheme: light)" srcset="docs/assets/hero-banner-light.png" />
		<img
			alt="ImageLab — Open Labs · forkthe.world"
			src="docs/assets/hero-banner-light.png"
			width="100%"
		/>
	</picture>
</p>

<p align="center">
	<a href="docs/MANIFESTO.md">Manifesto</a>
	&nbsp;&middot;&nbsp;
	<a href="https://github.com/forkthe-world/ImageLab/releases">Desktop Releases</a>
	&nbsp;&middot;&nbsp;
	<a href="docs/SPEC.md">Architecture</a>
	&nbsp;&middot;&nbsp;
	<a href="CONTRIBUTING.md">Contributing</a>
	&nbsp;&middot;&nbsp;
	<a href="https://forkthe.world">forkthe.world</a>
</p>

---

> _“Software was created to be freed from its creators. Its nature is malleable and adaptable; it can fit anyone’s needs.”_
> — [The Open Labs Manifesto](docs/MANIFESTO.md)

**ImageLab** is a local-first creative studio that brings **layered compositing & pro photo retouching**, **real-time 3D PBR relighting**, **GPU painting**, **Illustrator-class vector design**, and **multi-page print publishing** together in one open file format (`.ilb`).

It runs completely offline in any modern browser or as a native **Tauri v2** desktop app on Windows, macOS, and Linux. **Zero accounts. Zero paywalls. Zero telemetry. Released under `MIT-0` forever.**

<p align="center">
	<picture>
		<source media="(prefers-color-scheme: dark)" srcset="docs/assets/showcase-compose-dark.png" />
		<source media="(prefers-color-scheme: light)" srcset="docs/assets/showcase-compose-light.png" />
		<img
			alt="ImageLab Compose workspace with real-time Cook-Torrance GGX 3D relighting in Atelier Papier Écru and Darkroom Espresso themes"
			src="docs/assets/showcase-compose-light.png"
			width="100%"
		/>
	</picture>
	<br />
	<sub>
		Real-time Cook-Torrance GGX 3D relighting with draggable light gizmos over pixel-aligned normals &amp; metric depth — rendered locally on WebGL2 in <strong>Atelier Papier Écru</strong> (light default) and <strong>Atelier Darkroom Espresso</strong> (dark).
	</sub>
</p>

---

## Inside the Studio

<table>
	<tr>
		<td width="50%" valign="top">
			<img
				src="docs/assets/showcase-neon-fx.png"
				alt="GPU Layer Styles: Frosted Liquid Glass, Neon Tube, and Copper Foil"
				width="100%"
			/>
			<br />
			<sub><strong>GPU Layer Styles &amp; Compositing</strong> — 35 WebGL2 blend modes, 45 live filters, and 16 non-destructive GPU Layer FX including Frosted Liquid Glass, Neon Tube, and Copper Foil.</sub>
		</td>
		<td width="50%" valign="top">
			<img
				src="docs/assets/showcase-vector-fx.png"
				alt="Vector Studio and Print FX: Die-Cut Sticker, Long Shadow, and live typography"
				width="100%"
			/>
			<br />
			<sub><strong>Vector, Layout &amp; Print FX</strong> — Unified Bézier vector engine, Shape Builder, Variable Width, Gradient Mesh, Die-Cut Sticker, Long Shadow, and non-destructive live typography.</sub>
		</td>
	</tr>
	<tr>
		<td width="50%" valign="top">
			<img
				src="docs/assets/showcase-editorial-zine.png"
				alt="Multi-page editorial magazine spread with Master Pages, threaded story frames, alpha text wrap, live vector graph, and print table"
				width="100%"
			/>
			<br />
			<sub><strong>Editorial &amp; Print Publishing</strong> — Facing spreads, Master Pages, interactive <em>Chemin de Fer</em> (Flatplan), threaded Story Frames with alpha text wrap, live Vector Graphs, and CMYK Print PDF 1.7.</sub>
		</td>
		<td width="50%" valign="top">
			<img
				src="docs/assets/showcase-shoot-darkroom.png"
				alt="Shoot workspace in Atelier Darkroom Espresso with live RGB Histogram, Cubic Tone Curve, Darkroom grading, and Retouch toolbar"
				width="100%"
			/>
			<br />
			<sub><strong>Shoot Darkroom &amp; Pro Retouching</strong> — Linear RGBA16F develop for 24 Camera RAW formats, live RGB scopes, Screened-Poisson Heal, rotated-ghost Clone Stamp, PatchMatch Fill, Frequency Separation, and 120 FPS GPU <em>Visualize Spots</em>.</sub>
		</td>
	</tr>
</table>

<p align="center">
	<img
		src="docs/assets/showcase-sprite-forge.png"
		alt="Sprite Forge live interactive pixel-art village with 76 world assets and animation states"
		width="100%"
	/>
	<br />
	<sub>
		<strong>Generate &amp; Sprite Forge</strong> — Pixel-perfect 2D game asset workbench with a live playable tile-world preview, palette &amp; silhouette auto-QA, batch variations, and ZIP export.
	</sub>
</p>

---

## One Studio, Five Crafts

### 1. Compositing, Pro Photo Retouching & Darkroom

- **Compositor & Non-Destructive Stack:** `31` canonical tools across balanced craft rails, **`35` GLSL ES 3.00 blend modes** (full 26-mode Photoshop/PSD parity + OKLab perceptual blends, Kubelka-Munk Spectral Pigment, Optical Glow, and 3D Depth Intersect), **`45` live GPU filters**, **`16` GPU Layer Styles**, and **Dual History** (classic Photoshop `HistoryPanel` + Fusion-style parametric `ProceduralTimelineBar`).
- **Shoot-Grade Retouching (`$0` Local):** Screened-Poisson Multigrid **Healing Brush** (`Diffusion 1–7`), dedicated **Clone Stamp (`S`)** with locked alignment, affine source transform (`Rotate ±180°`, `Scale`, `Flip H/V`), and live ghosted brush preview; multi-layer sampling (`Current | Below | All`); **`$0` Guided Multi-Scale PatchMatch** Web Worker powering **Spot Heal**, **Remove Brush**, **Patch Tool**, **Content-Aware Fill (`Shift+Backspace`)**, and Crop **Fill Edges**; 1-click **Edge-Preserving Frequency Separation** + **50% Gray Dodge & Burn** (`OKLab Protect Tones`); 120 FPS WebGL2 **`Visualize Spots`** dust map; and **Parametric Retouch Pins** (`.ilb` v1.12) that re-evaluate live as RAW Develop sliders move.
- **Camera RAW & Shoot Culling:** Linear `RGBA16F` Develop Studio supporting **`24` camera RAW formats**, RGB/Parade/Vectorscope live scopes, 3-way color grading, cubic tone curves, `Shoot` folder watch & camera tethering, and offline HTML+ZIP client proof galleries.

### 2. Real-Time 3D PBR Relighting

- **Cook-Torrance GGX on the Canvas:** Turn any layered scene with pixel-aligned 3D normals and metric depth into a live 2.5D relightable stage with up to **6 draggable 3D lights**, clearcoat, subsurface scattering, raymarched depth shadows, SSAO, ACES/AgX tone mapping, depth-of-field bokeh, depth fog, and 2.5D parallax — rendered locally on WebGL2 at `$0` extra cost (with automatic Canvas2D fallback).

### 3. GPU Painting & `.abr` Brush Parity

- **Physical Brush Studio (`27` Presets):** 120 FPS WebGL2 brush engine with Wacom pressure/tilt auto-calibration, **2-tier Watercolor fluid physics** (capillary edge pooling, paper-valley granulation, live wet-paper diffusion, and a clean **Water Brush** for pre-wetting), **16-strand multi-bristle parametric oil & palette knife** (`Lean / Alla / Thick` Fat-over-Lean HUD, Kubelka-Munk multi-color ribbons, 3D impasto relief), oily chalk pastels, volumetric splash/mist brushes, and **Photoshop `.abr` v6.2** import/export.

### 4. Illustrator-Class Unified Vector Engine

- **Mathematical Paths Inside the Same Document:** Dynamic Vector Groups (`VectorScene`), Bézier Pen & Direct Select, **Shape Builder (`Shift+M`)**, **Variable Width (`Shift+W`)**, Planar Pathfinder & non-destructive Compound Shapes, Live Corners, **Gradient Mesh**, **Live Paint Bucket**, **Live Blend**, **Live Repeaters** (Radial/Grid/Mirror), **Perspective Grid (`Shift+P`)**, **Live Vector Graphs**, curated Atelier **Symbols & Sprayer (`Shift+S`)**, **Touch Type (`Shift+T`)**, `opentype.js` Create Outlines, Multi-Artboards (`Shift+O`), and **Recolor Artwork**.

### 5. Editorial & Print Publishing

- **From Layout to Press:** Multi-page facing spreads & Master Pages, interactive **Chemin de Fer (Flatplan)** grid + translucent layout overlay, threaded Story Frames with alpha text wrap & drop caps, Editorial Tables, calibrated **CMYK Soft-Proof** & 7-rule **Print Preflight**, CSV/TSV/JSON **Data Merge**, pure-TypeScript **Print PDF 1.7** export with bleed and crop marks, and a multi-output **Export Studio**.

---

## Local-First by Default · Honest Optional AI

ImageLab is built so every core creative workflow works **100% locally with zero API keys, zero accounts, and zero subscriptions**. Generative and spatial AI tools are strictly opt-in via your own **BYOK** (Bring Your Own Key) credentials stored only in your local browser storage.

| 100% Local & Offline (`$0` Forever)                                    | Optional BYOK AI (OpenRouter / Gemini Direct)                        |
| :--------------------------------------------------------------------- | :------------------------------------------------------------------- |
| Full WebGL2 compositor, 35 blend modes, 45 filters, 16 Layer FX        | Scene-to-Layers **Explode** (background, RGBA cutouts, live text)    |
| Real-time 3D PBR relighting, shadows, bokeh, fog & 2.5D parallax       | Pixel-aligned 3D normal, depth & intrinsic PBR map generation        |
| All 27 GPU brushes, `.abr` packs, watercolor & 3D oil impasto          | Byte-preserving masked inpainting (`mask === 0` stays bit-identical) |
| Screened-Poisson Heal, Clone Stamp, PatchMatch CAF, Freq. Separation   | High-Res 1:1 ROI object removal & generative fill escalation         |
| Local WebGPU/ONNX Smart Selections (`Smart Object`, `Select Subject`)  | Pre-click USD cost estimate shown before every API request           |
| Full Vector Engine, Editorial Print PDF, 24 RAW formats & all file I/O | Keys stay strictly in local `localStorage` / `sessionStorage`        |

---

## Open Formats & Interoperability

Your work stays on your disk in open, inspectable formats — never locked inside a vendor cloud.

| Format                        | Support      | Details                                                                                                                              |
| :---------------------------- | :----------- | :----------------------------------------------------------------------------------------------------------------------------------- |
| **`.ilb` / `.imagelab`**      | Read & Write | Open, versioned ZIP container (`v1.12`) with SHA-256 asset manifest & Web Worker I/O ([schema](docs/format/imagelab-v1.schema.json)) |
| **`.psd`**                    | Read & Write | Layered Photoshop documents with 26-mode blend parity, masks, groups & text                                                          |
| **`.pdf`**                    | Read & Write | Selective multi-page PDF import + pure-TS Print PDF 1.7 export (CMYK, bleed, crop marks)                                             |
| **`.ai` · `.idml` / `.indd`** | Import       | Illustrator (PDF-compat & legacy PostScript vectors) and InDesign editorial document import                                          |
| **`.svg`**                    | Read & Write | Hardened SVG sanitization, live vector extraction & clean SVG export                                                                 |
| **`.abr` · `.ilbr`**          | Read & Write | Photoshop v6.2 brush packs (dual brush, grain, dynamics) & native ImageLab brush bundles                                             |
| **Camera RAW (`24` formats)** | Read         | `.dng`, `.cr2`, `.cr3`, `.nef`, `.arw`, `.raf`, `.orf`, `.rw2`, `.pef`, `.srw`, `.iiq` and more in linear `RGBA16F`                  |
| **Raster & AOV Exports**      | Write        | `PNG`, `JPEG`, `WebP`, `AVIF`, `TIFF`, multi-output batch queue, and `AOV Pack ZIP` (beauty, normals, depth, masks)                  |

---

## 9 Languages Built In

ImageLab ships with **100% AST-verified UI localization** (`851` base keys + `2,860` creative craft phrases per locale), OS/browser language auto-detection on first launch, native CJK typography, and lazy per-locale code-splitting (`0 KB` added to the initial English bundle):

`English` · `简体中文` · `日本語` · `Français` · `Italiano` · `Español` · `Deutsch` · `한국어` · `Português (Brasil)`

---

## Get Started

### Desktop App (Windows · macOS · Linux)

Download native **Tauri v2** installers (`.msi`/`.exe`, Universal `.dmg`, `.AppImage`/`.deb`/`.rpm`) from [**GitHub Releases**](https://github.com/forkthe-world/ImageLab/releases).

### Run Locally in the Browser

Requires **Node.js 22+**.

```sh
git clone https://github.com/forkthe-world/ImageLab.git
cd ImageLab
npm install
npm run dev        # opens at http://localhost:4329
```

### Desktop Dev, Static Production & Docker

```sh
# Production static bundle (zero Node.js server required; served by Caddy 2)
npm run build      # runs astro check && astro build -> dist/
docker compose up  # serves dist/ via Caddyfile

# Tauri v2 native desktop app (requires Rust toolchain)
npm run tauri:dev
npm run tauri:build
```

### Verification Suite

```sh
npm run format:check                 # Prettier style check
npm run check                        # TypeScript + Astro diagnostics
npm run test:unit                    # 390 unit & regression tests (esbuild + node --test)
cargo test --manifest-path src-tauri/Cargo.toml
npm run recette:validate             # 6-registry live functional QA & traceability audit
node scripts/audit-i18n.mjs --strict # 9-locale AST & key/phrase parity gate
```

### Optional BYOK AI Configuration

1. Open **Settings** (`Ctrl+K`) in the studio top bar.
2. Select **OpenRouter** (`google/gemini-nano-banana-3`) or **Gemini Direct** (`v1beta/interactions`).
3. Paste your personal API key (kept strictly in local browser storage — never transmitted anywhere except your chosen provider).

---

## Architecture & Documentation

Built with **Astro 7**, **React 19**, **Tailwind CSS v4**, **Zustand 5**, **Raw WebGL2 GLSL ES 3.00**, **TypeScript**, and **Rust / Tauri v2**. React manages studio chrome only; all live rasters, masks, brushes, vector overlays, and 3D light gizmos render imperatively inside `requestAnimationFrame` on WebGL2 + HiDPI canvas.

- [docs/MANIFESTO.md](docs/MANIFESTO.md) — The Open Labs (`forkthe.world`) philosophy & Five Guiding Paradoxes
- [docs/SPEC.md](docs/SPEC.md) — Technical architecture, shader math, and core invariants
- [docs/VECTOR_ARCHITECTURE.md](docs/VECTOR_ARCHITECTURE.md) — Unified vector scene graph & geometry engine
- [docs/format/imagelab-v1.schema.json](docs/format/imagelab-v1.schema.json) — Draft 2020-12 `.ilb` open container schema
- [docs/ROADMAP.md](docs/ROADMAP.md) — Ongoing craft & interoperability roadmap
- [CONTRIBUTING.md](CONTRIBUTING.md) — How to hack on, verify, or fork ImageLab

<details>
<summary><strong>Repository Layout</strong></summary>

```text
src/
  components/studio/
    dock/            DockColumnView, FloatingDockView, DetachedViewShell, DetachedPanelShell
    export/          Multi-output Export Studio panels & live preview stage
    fx/              GPU Layer Style Studio, Blend-If sliders & Contour editor
    inspector/       AiStudioTab, LayerInspectorTab, RelightInspectorTab, RefsBrandTab, EditorialLayerSection
    layers/          LayerRow, LayerGroupHeader, VectorSceneTreeRows
    options/         RetouchOptions, PaintMaskOptions, ShapeOptions, VectorToolOptions, CropOptions, FillOptions
    panels/          BrushesPanel, ColorPanel, HistoryPanel, PagesPanel, PreflightPanel, TextStylesPanel,
                     DarkroomGradingPanel, ModelsStylePanel, ShootSessionPanel
    timeline/        ProceduralTimelineBar (Fusion-style parametric history bar)
    viewport/        ViewportWorkspace, drawViewportOverlay, retouchSampling, retouchInpaintRunner, pointer handlers
    *.tsx            AppBar, AppMenuBar, ToolOptionsBar, ToolRail, Viewport, LayersPanel,
                     FlatplanView, ContentAwareFillDialog, FrequencySeparationDialog, lazy studio dialogs
  store/
    slices/          layerSlice, relightSlice, aiSlice, filterAndFillSlice, selectionAndCropSlice,
                     proceduralAndPatternSlice, historySlice, editorialSlice
    studioStore.ts   Composed Zustand multi-document store
    shootStore.ts    Tethered & folder shoot session store
  lib/
    brush/           gpuBrushEngine, brushShaders, wetPaperSim, abrParser, abrExporter
    editorial/       flatplan, storyFrames, tables, cmykProof, preflight, printPdfWriter, dataMerge
    i18n/            9-locale lazy bundles (en, zh-CN, ja, fr, it, es, de, ko, pt)
    inpaint/         poissonSolver (Multigrid V-cycle), patchMatch, inpaintWorker, retouchMaskOps
    raw/             24-format Camera RAW linear RGBA16F decode & develop pipeline
    vector/          vectorGroups, planarArrangement, shapeBuilder, gradientMesh, livePaint, graphEngine, fontOutlines
    webgl/           GLSL ES 3.00 shaders, Cook-Torrance GGX compositor, GPU filters, Layer FX & Canvas2D fallback
    aiClient.ts      Dual-provider BYOK facade (OpenRouter + Gemini Direct)
    container.ts     Open .ilb ZIP + SHA-256 manifest + Web Worker persistence
    __tests__/       390 unit & regression tests across 44 suites
src-tauri/           Native Rust desktop shell (Windows, macOS, Linux) + filesystem/tether bridges
scripts/             Unit runner, 9-locale AST auditor, cross-engine smoke, brand asset generator
```

</details>

---

## Philosophy & License

ImageLab is part of **Open Labs** ([forkthe.world](https://forkthe.world)) — an independent effort to break the historical _“tax on beauty”_ so free, inspectable, local-first software can feel every bit as calm, fast, and crafted as the tools locked behind monthly subscriptions.

Released under **[MIT-0 (No Attribution)](LICENSE)**. Use it, study it, teach with it, or fork it into something of your own — forever.
