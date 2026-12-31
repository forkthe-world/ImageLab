# ImageLab

> **Local-first, AI-native, geometry-aware layered image, vector, painting & print studio** — `MIT-0` · `forkthe.world` · Zero accounts · Zero paywalls · Open forever.

ImageLab combines **Astro 7 + React 19 + Tailwind CSS v4 + Zustand 5 + Raw WebGL2 GLSL ES 3.00 + TypeScript** with **Nano Banana 3** (`gemini-nano-banana-3`) and an optional **Tauri v2** native desktop app (Windows, macOS, Linux).

## Key Capabilities

- **Scene-to-Layers ("Explode") & Byte-Preserving AI Edits:** Split flat scenes into pixel-aligned background, transparent RGBA cutouts, and live text layers in one pass. Client-side byte-preserving mask compositing (`maskComposite.ts`), local `$0` WebGPU/ONNX Smart Selections (`Smart Object`, `Select Subject`, CIELAB Wand, Quick Brush), and non-destructive AI De-Light / Edit / Upscale / Polish layers.
- **Real-Time Cook-Torrance GGX PBR 3D Relighting:** Generate pixel-aligned 3D normals, metric depth, instance segmentation, and intrinsic PBR maps (`albedo`, `roughness`, `metallic`, `ao`, `emissive`), then drag 3D lights, raymarched depth shadows, SSAO, Clearcoat, SSS, DoF bokeh, depth fog, and 2.5D parallax interactively on the GPU at `$0` extra cost.
- **GPU Brush Engine (27 Built-In Presets + `.abr` / `.ilbr` Parity):** 120 FPS WebGL2 brush studio with Wacom pressure/tilt auto-calibration, 2-tier **Watercolor Fluid Physics** (asymmetric capillary pooling, paper-valley granulation, live wet-paper diffusion, clean **Water Brush** pre-wetting), **16-Strand Multi-Bristle Parametric Oil & Palette Knife** (Fat-over-Lean `Lean / Alla / Thick` HUD, Kubelka-Munk multi-color ribbons, natural dry-tail depletion, 3D impasto relief), oily chalk pastel, volumetric splash/mist brushes, and Photoshop `.abr` v6.2 import/export.
- **Illustrator-Class Unified Vector Engine:** Dynamic Vector Groups (`VectorScene`), Bézier Pen & Direct Select, Shape Builder (`Shift+M`), Width Tool (`Shift+W`), Planar Pathfinder + non-destructive Compound Shapes, Live Corners, Gradient Mesh, Live Paint Bucket, Live Blend, Live Repeaters, Perspective Grid (`Shift+P`), Live Vector Graphs, Symbols Library & Sprayer (`Shift+S`), Touch Type (`Shift+T`), `opentype.js` Create Outlines, Multi-Artboards (`Shift+O`), and Recolor Artwork.
- **Editorial & Print Publishing:** Multi-page spreads & Master Pages, interactive **Chemin de Fer (Flatplan)** grid + blueprint overlay, threaded Story Frames with text wrap & drop caps, Editorial Tables, calibrated CMYK Soft-Proof & 7-rule Print Preflight, CSV/TSV/JSON Data Merge, and pure-TS **Print PDF 1.7** export with bleed, crop marks & CMYK press output.
- **Photo Darkroom, Shoot Culling & Compositing:** 35 GPU blend modes (26 Photoshop/PSD parity + OKLab, Kubelka-Munk Spectral Pigment, Optical Glow, 3D Depth Intersect), 45 live WebGL2 filters, 15 GPU Layer Styles (including Atelier Dark/Écru Liquid Glass), 24 Camera RAW formats (linear `RGBA16F` Develop Studio), `Shoot` tethered culling + offline HTML+ZIP client proof galleries, `Generate` batch shootouts + `sprite_creator` Pixel Art studio, layered `.psd` import/export, and Dual History (Photoshop `HistoryPanel` + Fusion 360 `ProceduralTimelineBar`).
- **Local-First Ownership & Offline PWA:** Open `.imagelab` (`.ilb`) ZIP containers (`fflate` + SHA-256 manifest in Web Worker), OPFS/IndexedDB autosave, Project Library (`Ctrl+Shift+L`), offline Service Worker app shell (`public/sw.js`), and static Caddy 2 or Tauri v2 multi-window desktop builds.

## Quickstart

```sh
npm install
npm run dev        # http://localhost:4329
```

### Verification & Builds

```sh
npm run format:check # Prettier formatting check
npm run check        # TypeScript + Astro diagnostics
npm run test:unit    # Unit tests (esbuild + node --test)
npm run build        # Static production bundle -> dist/

# Tauri v2 Desktop App (Windows / macOS / Linux)
npm run tauri:dev                        # Live desktop studio window with HMR
npm run tauri:build                      # Native release binary + OS installers
npm run tauri:build -- --no-bundle       # Standalone release executable only
cargo test --manifest-path src-tauri/Cargo.toml
```

## BYOK AI Setup (Optional)

All canvas editing, WebGL2 relighting, painting, vector/editorial tools, masking, and `.imagelab`/`.psd`/`.pdf` I/O run 100% locally with zero API keys or accounts.

To enable Nano Banana 3 generation, perception maps, and AI edits:

1. Open **Settings** (`Ctrl+K`) in the studio top bar.
2. Choose **OpenRouter** (`google/gemini-nano-banana-3`) or **Gemini Direct** (`v1beta/interactions`).
3. Paste your personal API key (stored strictly in browser `localStorage` or `sessionStorage`, never committed or sent anywhere else).

## Modular Repository Layout

```text
src/
  components/studio/
    dock/            DockColumnView, FloatingDockView, DetachedViewShell, DetachedPanelShell
    inspector/       AiStudioTab, LayerInspectorTab, RelightInspectorTab, RefsBrandTab, EditorialLayerSection
    layers/          LayerRow, LayerGroupHeader, VectorSceneTreeRows
    options/         PaintMaskOptions, ShapeOptions, VectorToolOptions, FillOptions, SelectionActionsStrip
    panels/          BrushesPanel, ColorPanel, HistoryPanel, PagesPanel, PreflightPanel, TextStylesPanel,
                     DarkroomGradingPanel, ModelsStylePanel, ShootSessionPanel
    timeline/        ProceduralTimelineBar (Fusion 360 parametric feature bar)
    viewport/        ViewportWorkspace, drawViewportOverlay, viewportPointer*, editorialOverlay
    *.tsx            AppBar, AppMenuBar, ToolOptionsBar, ToolRail, Viewport, LayersPanel,
                     FlatplanView, BottomBar, lazy-loaded studio dialogs
  store/
    slices/          layerSlice, relightSlice, aiSlice, filterAndFillSlice, selectionAndCropSlice,
                     proceduralAndPatternSlice, historySlice, editorialSlice
    studioStore.ts   Composed Zustand multi-document store
    shootStore.ts    Tethered / folder shoot session store
  lib/
    brush/           gpuBrushEngine, brushShaders, brushTextures, wetPaperSim, abrParser, abrExporter
    editorial/       flatplan, storyFrames, tables, cmykProof, preflight, printPdfWriter, dataMerge
    vector/          vectorGroups, planarArrangement, shapeBuilder, mesh, livePaint, graphEngine, fontOutlines
    webgl/           GLSL ES 3.00 shaders, Cook-Torrance GGX compositor, mask canvas
    aiClient.ts      Dual-provider Nano Banana 3 facade (OpenRouter + Gemini Direct)
    container.ts     .imagelab ZIP + SHA-256 manifest + Web Worker bridge
    __tests__/       340+ unit & regression tests
docs/
  MANIFESTO.md       Open Labs (forkthe.world) philosophy
  SPEC.md            Technical & product specification
  VECTOR_ARCHITECTURE.md Unified vector engine architecture
  ROADMAP.md         Production feature roadmap
```

## License

Released under **MIT-0** (No Attribution). Free, open, and forkable forever.
