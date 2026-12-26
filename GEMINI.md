# GEMINI.md

@AGENTS.md

The engineering rules in `AGENTS.md` are authoritative. The full technical specification lives in [docs/SPEC.md](docs/SPEC.md), the vector engine foundations in [docs/VECTOR_ARCHITECTURE.md](docs/VECTOR_ARCHITECTURE.md), the founding manifesto in [docs/MANIFESTO.md](docs/MANIFESTO.md), and the container schema in [docs/format/imagelab-v1.schema.json](docs/format/imagelab-v1.schema.json).

## Skills Routing Table

| Area / Files                                                                      | Skill File                                 |
| --------------------------------------------------------------------------------- | ------------------------------------------ |
| Feature design, architecture critique, UX craft, `docs/MANIFESTO.md`, roadmaps    | `.agent/skills/open-labs-craft/SKILL.md`   |
| `.astro`, `.ts`, `.tsx`, `.css`, Prettier formatting                              | `.agent/skills/code-style/SKILL.md`        |
| `src/styles/global.css`, `StudioIcons.tsx`, `.ds-*` UI                            | `.agent/skills/design-system/SKILL.md`     |
| `src/lib/aiClient.ts`, `pricing.ts`, `prompts.ts`, `perceptionAlign.ts`           | `.agent/skills/nanobanana-api/SKILL.md`    |
| `src/lib/webgl/*`, `Viewport.tsx`, `maskComposite.ts`                             | `.agent/skills/webgl2-compositor/SKILL.md` |
| `src/components/studio/*`, `store/studioStore.ts`, `platform.ts`, `container*.ts` | `.agent/skills/studio-ui-shell/SKILL.md`   |
| `.agent/skills/icon-forge/*`, `public/icons/**` (small Atelier glass UI icons)    | `.agent/skills/icon-forge/SKILL.md`        |
| `.agent/skills/recette-qa/*`, functional QA, user needs (`BES-*`), test plans     | `.agent/skills/recette-qa/SKILL.md`        |

## Repository Layout

```text
astro.config.mjs           Astro 7 + React 19 + Tailwind v4 (devToolbar disabled)
docs/
  MANIFESTO.md             Open Labs (forkthe.world) philosophy & agent-maker pact
  SPEC.md                  Architecture, NB3 parity, shader math, roadmap, invariants
  format/                  imagelab-v1.schema.json (Draft 2020-12 container schema)
public/
  demo/                    Real Nano Banana 3 assets (mug RGBA/normals/depth, SOL 3-layer)
  favicon.svg              Vector aperture icon
src/
  layouts/BaseLayout.astro Theme FOUC guard + local Fontsource fonts
  pages/index.astro        Mounts <StudioRoot client:only="react" />
  styles/global.css        light-dark() --ds-* tokens, native dialog/popover/toolbar CSS
  store/studioStore.ts     Zustand multi-doc store, undo/redo, AI orchestration, settings
  lib/
    types.ts               Canonical TypeScript types
    id.ts, pricing.ts, prompts.ts, maskComposite.ts, svgParser.ts
    container.ts           .imagelab ZIP (fflate + SHA-256)
    localFiles.ts          IndexedDB autosave + File System Access API
    aiClient.ts            Dual-provider NB3 facade (OpenRouter + Gemini Direct)
    commandPalette.ts      Fuzzy command matcher for '/' bar
    demoProjects.ts        Mug 3D Relight & SOL 3-Layer demo loaders
    i18n/                  en.ts + typed fr.ts
    webgl/                 shaders.ts, compositor.ts, maskCanvas.ts
    __tests__/core.test.ts Unit tests (esbuild + node --test)
  components/studio/       AppBar, ActionBar, ToolRail, Viewport, LayersPanel,
                           InspectorPanel, BottomBar, SettingsDialog, ExportDialog, NewDocDialog
```

## Commands

```sh
npm run dev         # Astro dev server (http://localhost:4329)
npm run check       # astro check (TypeScript + Astro diagnostics)
npm run test:unit   # esbuild + node --test for src/lib/__tests__/core.test.ts
npm run build       # astro check && astro build -> dist/
npm run format      # prettier --write .
```

## Current State vs. Spec

- **OpenRouter vs. Gemini Direct:** OpenRouter `chat/completions` supports `0.5K | 1K | 2K | 4K | 8K`, 14 aspect ratios, up to 14 references, native RGBA PNG alpha, single-call multi-layer decomposition, dense perception maps, `reasoning.effort`, encrypted `reasoning_details`, and Google Search grounding (`+$0.014`). Native `svg_layering`, custom W×H pixels, and server-side binary `reference_type: "mask"` are only active when **Gemini Direct** (`v1beta/interactions`) is selected; on OpenRouter, unmasked pixels are strictly byte-preserved client-side via `maskComposite.ts` and SVG text layers are edited natively on canvas.
- **2D/3D Relighting:** Real-time Blinn-Phong + rim Fresnel relighting, DoF bokeh, depth fog, and 2.5D parallax run on the client GPU in WebGL2 GLSL ES 3.00 (`compositor.ts`), with an automatic Canvas2D fallback if WebGL2 is unavailable.
- **No Paid Calls in CI:** Automated checks and browser QA use the real pre-generated Nano Banana 3 assets in `public/demo/` without spending API credits.
