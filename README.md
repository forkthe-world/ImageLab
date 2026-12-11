# ImageLab

> **AI-native, geometry-aware layered image studio** — `MIT-0` · `forkthe.world` · Zero accounts · Zero paywalls · Local-first forever.

ImageLab combines **Astro 7 + React 19 + Tailwind CSS v4 + Zustand 5 + Raw WebGL2 GLSL ES 3.00 + TypeScript** with **Nano Banana 3** (`gemini-nano-banana-3`) and an optional **Tauri v2** desktop wrapper.

## Key Capabilities

- **Scene-to-Layers ("Explode"):** Split flat scenes into aligned background, transparent RGBA cutouts, and typography layers in a single call.
- **Real-Time Cook-Torrance GGX PBR 3D Relighting:** Generate pixel-aligned 3D surface normals, metric depth, instance segmentation, and intrinsic PBR maps (`albedo`, `roughness`, `metallic`, `ao`, `emissive`), then drag 3D lights, cast shadows, SSAO, DoF bokeh, and 2.5D parallax interactively on the GPU at `$0` extra cost.
- **Unified Craft Workspaces:** Raster compositing, darkroom tone/color wheels, vector shapes & brushes, live shoot culling (`shootStore`), print/halftone FX, and parametric Fusion-style history timeline inside one `.imagelab` ZIP container.
- **Byte-Preserving Masks & Non-Destructive AI Layers:** Client-side RGBA mask preservation (`maskComposite.ts`) plus non-destructive AI De-Light / Edit / Upscale / Polish layers stacked above originals.
- **Local-First Ownership:** Open `.imagelab` ZIP containers (`fflate` + SHA-256 manifest in Web Worker), IndexedDB autosave, and static Caddy 2 or Tauri v2 builds.

## Quickstart

```sh
npm install
npm run dev        # http://localhost:4321
```

### Verification & Builds

```sh
npm run check      # TypeScript + Astro diagnostics
npm run test:unit  # Core unit tests (esbuild + node --test)
npm run build      # Static production bundle -> dist/
npm run format     # Prettier formatting
```

## BYOK AI Setup (Optional)

All canvas editing, WebGL2 relighting, masking, and `.imagelab` container I/O run 100% locally with zero API keys or accounts.

To enable Nano Banana 3 generation, perception maps, and AI edits:

1. Open **Settings** in the studio top bar.
2. Choose **OpenRouter** (`google/gemini-nano-banana-3`) or **Gemini Direct** (`v1beta/interactions`).
3. Paste your personal API key (stored strictly in browser `localStorage` or `sessionStorage`, never committed or sent anywhere else).

## Modular Repository Layout

```text
src/
  components/studio/
    inspector/       AiStudioTab, LayerInspectorTab, RelightInspectorTab, RefsBrandTab
    *.tsx            AppBar, ActionBar, ToolRail, Viewport, LayersPanel, InspectorPanel, BottomBar, dialogs
  store/
    slices/          layerSlice.ts, relightSlice.ts, aiSlice.ts
    studioTypes.ts   Shared StudioState & slice creator types
    studioHelpers.ts Settings persistence, snapshots, history push, selectors
    studioStore.ts   Composed Zustand multi-document store
    shootStore.ts    Tethered / folder shoot session store
  lib/
    webgl/           GLSL ES 3.00 shaders, Cook-Torrance GGX compositor, mask canvas
    aiClient.ts      Dual-provider Nano Banana 3 facade (OpenRouter + Gemini Direct)
    container.ts     .imagelab ZIP + SHA-256 manifest + Web Worker bridge
    __tests__/       Unit tests (core.test.ts)
docs/
  MANIFESTO.md       Open Labs (forkthe.world) philosophy
  SPEC.md            Technical & product specification
  ROADMAP.md         Production feature roadmap
```

## License

Released under **MIT-0** (No Attribution). Free, open, and forkable forever.
