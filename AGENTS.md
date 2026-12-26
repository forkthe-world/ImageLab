# ImageLab Engineering Rules

ImageLab is a local-first, web-native AI-native & geometry-aware layered image studio built on **Astro + React 19 + Tailwind CSS v4 + Zustand 5 + Raw WebGL2 GLSL ES 3.00 + TypeScript**, powered by Google's **Nano Banana 3** (`gemini-nano-banana-3`). The authoritative technical specification lives in [docs/SPEC.md](docs/SPEC.md), the unified vector engine architecture in [docs/VECTOR_ARCHITECTURE.md](docs/VECTOR_ARCHITECTURE.md), and the founding philosophy in [docs/MANIFESTO.md](docs/MANIFESTO.md).

## 0. Open Labs Philosophy & Agency Stance (`forkthe.world`)

- **Break the Tax on Beauty (`MIT-0`, `forkthe.world`):** Software is meant to be freed from its creators—malleable, forkable, and open forever with zero paywalls, zero accounts, and zero gatekeepers. Pair human creative intent with machine velocity to obsess over the final 10% of craft and low cognitive load.
- **Sparring Partner Stance (Never a Yes-Man):** Challenge half-baked assumptions, surface sharper counterpoints (_"what if we flip this?"_), and carry the mechanical drag (scaffolding, tests, edge cases, polish) while the human stays in flow. Argue freely with zero ego when overruled; the human holds existential intent, authorship, and the final call.
- **The Five Guiding Paradoxes:**
  1. _Create only out of necessity and passion_ — cut speculative bloat; never settle for "good enough."
  2. _Simple enough to learn naturally, yet deep enough to teach_ — zero-friction entry and progressive discovery that sharpens the user's eye without talking down.
  3. _Treat beauty as a necessity, not a luxury_ — polish is clarity, rhythm, and respect for attention.
  4. _Make accessibility and creation one and the same_ — every removed barrier (keyboard flow, contrast, touch ergonomics, zero-login instant open, non-destructive undo) frees both beginners and masters.
  5. _Share the craft, keep the authorship_ — agents and AI tools amplify human intent and preserve untouched human work rather than replacing the maker.

## 1. Architectural Boundaries

- **Astro + React Separation:** Astro renders static outer pages and mounts the studio as a single isolated `<StudioRoot client:only="react" />` island (`devToolbar: { enabled: false }`). React manages UI chrome only (app bar, toolbars, layers panel, inspector, bottom bar, native `<dialog>` modals).
- **Imperative Viewport Rule:** Never render live raster layers, masks, perception maps, brush previews, or 3D light gizmos as React DOM or SVG nodes during interactive dragging. Render imperatively via `ImageLabCompositor` (WebGL2 GLSL ES 3.00 with Canvas2D fallback) and an overlay HiDPI `<canvas>` inside `requestAnimationFrame`.
- **Single API Facade:** All Nano Banana 3 / Nano Banana 2.1 calls route exclusively through `src/lib/aiClient.ts` (`axios` with `async/await` + `try/catch`). Never duplicate provider payloads or pricing math in UI components.
- **No Production Node.js Server:** ImageLab is a static client-first web app served by Caddy 2 (`Dockerfile` / `Caddyfile`).
- **Local-First Persistence:** Projects serialize to an open, versioned `.imagelab` ZIP container (`src/lib/container.ts`) with SHA-256 part digests and IndexedDB autosave (`src/lib/localFiles.ts`).
- **Blender-Style Unified Workspaces:** Unify raster compositing, photo darkroom, painting/vector, 3D relighting, and print layout inside one shared scene graph, undo timeline, and `.imagelab` container—while scoping each workspace mode's chrome to the active craft and honoring industry-standard shortcuts and muscle memory.
- **Free & Open Source Forever (`MIT-0`, Zero Accounts):** ImageLab is licensed under `MIT-0` and must never introduce user accounts, login walls, subscriptions, hosted billing, or remote telemetry. All studio editing runs locally; AI features use optional client-side BYOK keys or local open models.

## 2. Coordinate, Visual & Security Invariants

- **2D Coordinate System:** Top-left artboard pixel origin (`+X` right, `+Y` down). WebGL2 FBO textures and uploaded `HTMLImageElement` / `Canvas2D` sources must align pixel-for-pixel without unintended Y-inversion.
- **Zero Purple Invariant & Unified Accent (Light Default):** Never use purple/violet in the studio chrome, light/dark themes, icons, or accents. Light mode (`Atelier Papier Écru`, `#f9f6f1` / `#f4efe8`) is the default color scheme; dark mode (`Atelier Darkroom Espresso`) uses warm roasted umber greys (`#130f0c` / `#201815`). Both modes share a single unified Burnished Copper accent (`#c4681e`), reserving `--ds-danger` strictly for destructive/error states.
- **Zero Gratuitous Explainer Copy in Studio UI:** Never insert unsolicited prose paragraphs, explanatory cards, or compatibility blurbs inside panels, dialogs, or tabs. Keep studio controls terse and self-evident; use `title` tooltips only when a short technical hint is genuinely helpful.
- **BYOK Security & Sanitization:**
  - Never hardcode, commit, or log API keys (`sk-or-v1-...`, `AIza...`). Keys live strictly in browser `localStorage` (entered via Settings) or user-local `.env.local` (gitignored).
  - Always sanitize external or AI-returned SVG markup (`src/lib/svgParser.ts`) before rendering or extracting layers.
- **Byte-Preserving Mask Invariant:** When applying a mask composite (`src/lib/maskComposite.ts`), every pixel where effective mask weight is `0` must remain bit-identical to the original layer's `(R, G, B, A)` bytes.

## 3. Browser Support, Code Style & Verification

- **Browser Support Policy:** Target modern Baseline browsers with progressive enhancement fallbacks (no heavy polyfills) for `<dialog closedby="any">`, `focusgroup`, `popover`, and `position-area` anchor positioning.
- **Formatting:** Tabs (`\t`), single quotes, no semicolons, no trailing commas, `printWidth: 100` (`.prettierrc`).
- **License Hygiene:** Prefer `MIT` / `Apache-2.0` dependencies (`fflate`, `axios`, `zustand`, `lucide-react`).
- **Mandatory Verification:** Before marking work done, run `npm run check` (`astro check`), `npm run test:unit` (`esbuild` + `node --test`), and `npm run build` (`dist/`), and verify 0 committed API keys.

## 4. Workspace Skills Index (`.agent/skills/`)

- `open-labs-craft` — Open Labs (`forkthe.world`) manifesto, Sparring Partner agency stance, and the Five Guiding Paradoxes review gates.
- `code-style` — Prettier formatting, Astro/React/TS/Tauri conventions, Zustand selector stability, and verification gates.
- `design-system` — Design System Studio (`--ds-*`) tokens, `light-dark()` + `color-mix()` primitives, Zero Purple Invariant, and Fusion 360 duotone icons.
- `nanobanana-api` — OpenRouter vs. Gemini Direct (`v1beta/interactions`) contracts, geometry-locked padding/alignment, batching, pricing, and BYOK security.
- `webgl2-compositor` — GLSL ES 3.00 ping-pong FBO pipeline, 12 blend modes, Cook-Torrance GGX PBR, layer-Z backlighting, 2.5D cast shadows, DoF bokeh, fog, and Canvas2D fallback.
- `studio-ui-shell` — Fusion-style desktop chrome, Browser + Tauri v2 adapter, `.imagelab` Web Worker ZIP persistence, imperative canvas bridge, and native `<dialog>`/`popover`/`toolbar` a11y.
- `icon-forge` — Frosted-acrylic Atelier icon & squircle tile generator via Nano Banana 3 (`google/gemini-nano-banana-3`) on OpenRouter, with pure-Node alpha trimming and premultiplied downscaling.
- `recette-qa` — 4-level functional QA & user requirements system (`Grande Page -> Sous-module -> Outil -> Feature`), JSON Schema + live codebase coverage validator (`19 tools, 35 blends, 45 filters, 16 brushes, 24 RAW, 12 dialogs`), and standalone offline interactive HTML QA Studio (`recette-studio.html`).
