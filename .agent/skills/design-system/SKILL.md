---
name: design-system
description: >-
  Production design system for ImageLab ("Atelier Darkroom & Papier Écru"),
  built from Design System Studio (.agent/skills/design-system/design-system-studio.html)
  and W3C tokens (tokens.json). Defines warm ecru Light Mode (default), warm
  espresso Dark Mode, unified Burnished Copper accent (#c4681e), zero-purple
  invariant, studio chrome sizing rules, universal .ds-* primitives, and Fusion 360
  duotone icons. Use whenever editing src/styles/global.css, StudioIcons.tsx,
  UI chrome, or theme tokens.
---

# ImageLab Design System Skill (`Atelier Darkroom & Papier Écru`)

Authoritative specification for ImageLab's visual language, W3C tokens, studio-density layout geometry, and reusable UI primitives.

- **Token Source (W3C DTCG):** `.agent/skills/design-system/tokens.json`
- **CSS Implementation:** `src/styles/global.css` (`:root` `light-dark()` + Tailwind v4 `@theme inline`)
- **Live Playground / Studio Reference:** `.agent/skills/design-system/design-system-studio.html`

---

## 1. Brand Identity & Core Invariants

1. **Dual-Atelier Surface Philosophy (Warm Neutrals Only):**
   - **Light Mode (Default — `Atelier Papier Écru`):** Soft, glare-free warm archival paper surfaces (`#e0d9ce` canvas well -> `#e9e2d7` app bar -> `#eee8de` toolbars -> `#f2ece3` panels -> `#f8f4ed` cards/inputs/pills, never stark `#ffffff`) with deep espresso ink (`#251e18`).
   - **Dark Mode (`Atelier Darkroom Espresso`):** Warm roasted umber/espresso surfaces (`#130f0c` canvas well -> `#17120f` app bar -> `#1b1511` toolbars -> `#201815` panels -> `#261d18` cards) with warm ivory ink (`#f0e7de`).
2. **Single Unified Brand Accent (`#c4681e` — Burnished Copper):**
   - `--ds-accent` is **identical in both Light and Dark modes** (`#c4681e`).
   - `--ds-accent-ink` (`light-dark(#9a4c11, #e58e45)`) provides high-contrast copper ink for small `10px–11px` text labels and locked-state indicators.
   - `--ds-ai-amber` and `--ds-emerald` alias to `--ds-accent` / `--ds-accent-soft` so studio chrome never fragments into competing multi-color badges.
   - `--ds-danger` (`light-dark(#b42318, #e05a47)`) is reserved **strictly** for destructive actions (delete, wipe keys) and errors.
3. **Zero Purple & Zero Cold-Blue Chrome Invariants:**
   - Never introduce purple, violet, indigo, or fuchsia anywhere in chrome, icons, or overlays.
   - Never use cold slate/blue (`#2563eb`, `#2e6be6`, `#4c8dff`, `#0d0f12`) for studio UI chrome or selection gizmos (`Viewport.tsx` transform handles use `#c4681e` and `#e58e45`).
4. **Light Mode Default:**
   - `:root { color-scheme: light; }`, `<meta name="color-scheme" content="light" />`, and `DEFAULT_SETTINGS.colorScheme = 'light'`. Dark (`'dark'`) and OS-follow (`'system'` -> `'light dark'`) remain one click away.
5. **Craft & Beauty Principle (_Open Labs_):**
   - _Treat beauty as a necessity, not a luxury:_ Polish is clarity, visual rhythm, and respect for the maker's attention—breaking the historical "tax on beauty" in open-source software without decorative clutter.
   - _Make accessibility and creation one and the same:_ High-contrast typography, unmistakable focus rings, and ergonomic hit targets remove friction for newcomers and masters alike.
6. **Zero Gratuitous Explainer Copy:**
   - Never add unsolicited explanatory paragraphs, info cards, or marketing/compatibility blurbs inside studio panels, tabs, or dialogs (e.g., explaining what a PSD export is or describing how a checkbox works in multi-line prose). Keep UI copy strictly to terse technical labels; reserve secondary technical hints for hover `title` tooltips.

---

## 2. Token Architecture (`tokens.json` <-> `src/styles/global.css`)

| Semantic Token        | Light (`Atelier Papier Écru`) | Dark (`Atelier Darkroom`) | Usage                                               |
| :-------------------- | :---------------------------- | :------------------------ | :-------------------------------------------------- |
| `--ds-canvas-well`    | `#e0d9ce`                     | `#130f0c`                 | Artboard backdrop & recessed segmented trays        |
| `--ds-app-bar`        | `#e9e2d7`                     | `#17120f`                 | Top `36px` `AppBar`                                 |
| `--ds-toolbar`        | `#eee8de`                     | `#1b1511`                 | `ToolOptionsBar`, `ToolRail`, `BottomBar`           |
| `--ds-panel`          | `#f2ece3`                     | `#201815`                 | `LayersPanel` & `InspectorPanel` floating shells    |
| `--ds-surface`        | `#f8f4ed`                     | `#261d18`                 | Cards, inputs, active segmented pill, `<dialog>`    |
| `--ds-elevated`       | `#e7e0d4`                     | `#2f241d`                 | Secondary surfaces & subtle badges                  |
| `--ds-hover`          | `#ded6c8`                     | `#382b22`                 | Hover state for chrome buttons & rows               |
| `--ds-border-subtle`  | `#d4cabd`                     | `#342820`                 | Hairline dividers & card borders                    |
| `--ds-border-strong`  | `#b2a493`                     | `#524034`                 | Interactive borders, scrollbar thumbs, dialogs      |
| `--ds-text-primary`   | `#251e18`                     | `#f0e7de`                 | Primary labels & active headings                    |
| `--ds-text-secondary` | `#594d43`                     | `#a8988a`                 | Secondary labels & inactive tab text                |
| `--ds-text-muted`     | `#75685c`                     | `#7c6d61`                 | Micro hints, `px` coordinates, timestamps           |
| `--ds-accent`         | `#c4681e`                     | `#c4681e`                 | Primary CTA, active tool, sliders, selection gizmos |
| `--ds-accent-ink`     | `#9a4c11`                     | `#e58e45`                 | High-contrast small copper text & locked indicators |
| `--ds-danger`         | `#b42318`                     | `#e05a47`                 | Destructive actions & error banners only            |

- **Typography:**
  - Headings (`--ds-font-heading`): `'DM Serif Display', Georgia, serif`
  - Editorial (`--ds-font-editorial`): `'Libre Baskerville', Georgia, serif`
  - UI Body (`--ds-font-body`): `'Raleway', 'Segoe UI', system-ui, sans-serif` (`12px` base, `11px` compact chrome, `10px` micro badges)
  - Monospace / Numeric (`--ds-font-mono`, `.font-mono-num`): `'Source Code Pro'` with `font-variant-numeric: tabular-nums` for coordinates, dimensions, sliders, and USD pricing.
- **Scale & Motion:**
  - Radii: `--ds-radius-xs` (`2px`), `--ds-radius-sm` (`4px`), `--ds-radius-md` (`6px`), `--ds-radius-lg` (`8px`).
  - Motion: `--ds-duration-fast` (`140ms`), `--ds-duration-normal` (`220ms`), `--ds-ease-standard` (`cubic-bezier(0.2, 0, 0, 1)`), wrapped in `@media (prefers-reduced-motion: no-preference)`.
  - Shadows: warm espresso-tinted `--ds-shadow-xs|sm|md` and `--ds-panel-shadow`.

---

## 3. Studio Chrome Sizing & Specificity Rules

- **Fixed Bar Heights:**
  - `AppBar` & `ActionBar`: `h-9` (`36px`). Every control inside `AppBar` uses uniform `h-6` (`24px`) height so nothing clips the bottom border.
  - `.ds-segmented` trays inside `ActionBar`: `2px` padding + `22px` `.ds-segmented-btn` + `1px` border = `28px` total height (`4px` breathing room top & bottom inside `36px`).
  - `BottomBar`: two `h-8` (`32px`) rows (parametric history timeline + `/` command strip).
- **Mandatory Toolbar Specificity Guard:**
  - Generic toolbar sizing MUST stay scoped to `[role='toolbar'] button:not(.ds-segmented-btn):not(.ds-chrome-toggle)` (`26×26px`, `40×40px` on `pointer: coarse`).
  - Never apply unguarded `[role='toolbar'] button` rules—they inflate `.ds-segmented-btn` inside `ActionBar` and override segmented active pills with loud borders.
- **Dense 5-Column Inspector Pickers:**
  - Inside the `288px` (`w-72`) `InspectorPanel`, 5-item controls (e.g. lighting presets `Studio / Golden / Cyber / Noir / Flat`) use `ds-segmented grid w-full grid-cols-5` with vertical swatch buttons (`h-auto flex-col gap-0.5 py-1 px-0.5 text-[9.5px]`) so labels never truncate to `Stu...` or wrap onto two rows.

---

## 4. Universal Component Primitives (`src/styles/global.css`)

- **Buttons:** `.ds-btn` + `.ds-btn-primary` | `.ds-btn-secondary` | `.ds-btn-ghost` | `.ds-btn-danger` (hover/active derived via `color-mix(in srgb, ...)`).
- **Icon Button & Chrome Toggle:** `.ds-icon-button` (`26×26px` bordered icon action) and `.ds-chrome-toggle` (`26×26px` subtle panel/chrome toggle whose `aria-pressed="true"` elevates to `--ds-surface` instead of loud accent fill).
- **Segmented Controls:** `.ds-segmented` (`--ds-canvas-well` sunken tray) + `.ds-segmented-btn` (`aria-pressed="true"` / `aria-selected="true"` / `.is-active` -> `--ds-glass-sheen`, `--ds-glass-border`, `--ds-glass-specular-strong`, `--ds-shadow-xs`).
- **Tactile Atelier Glass Primitives (Restrained Specular Bevel, No Blur Spam):** `.ds-glass-cap` (key pills/controls), `.ds-glass-tab` & `.ds-glass-tab-muted` (grounded `rounded-t-[6px]` folder tabs with **no orange bar on top**), and `.ds-glass-active-row` (soft translucent copper wash for the active layer row). Keep secondary strips and outer rails matte so glass caps stand out naturally; reserve `backdrop-filter: blur()` strictly for floating overlays and `dialog::backdrop`.
- **Range Sliders & Checkboxes:** Global studio-density `input[type='range']` (`4px` rounded track, `12px` circular `--ds-accent` thumb with `--ds-surface` rim) and `accent-color: var(--ds-accent)` checkboxes. Always pair sliders with `min-w-0 flex-1` and `.font-mono-num` readouts.
- **Selects (`select`, `.ds-select`):** Progressive `@supports (appearance: base-select)` enhancement for `::picker(select)` dropdowns with clean native fallback.
- **Badges, Tooltips & Parametric Timeline:**
  - `.ds-badge` (compact pill), `.ds-tooltip` (high-contrast floating `pointer-events: none` label).
  - `.ds-timeline-tile` (`26×24px`), `2px` bottom bar (`HISTORY_OP_ACCENT`: `'accent' | 'neutral'`), top-right `--ds-accent` cost dot (`costUsd > 0`), and `.ds-rollback-pin` marker after `historyIndex`.
- **Native Top-Layer Overlays:** `<dialog open>` + `dialog::backdrop` (`rgba(14, 10, 7, 0.62)`) and `[popover]` with `position-area` + fallback positioning.

---

## 5. Fusion 360 Duotone Iconography (`StudioIcons.tsx`)

- **Chrome Icons (`ToolIcon`, `ModeIcon`, `ChannelIcon`, `HistoryOpIcon`):** Crisp, pixel-aligned inline SVGs using **only** `currentColor` (structural lines) + `var(--ds-accent)` (highlights/active fills). Do not reintroduce multi-color amber/emerald/blue fills on chrome icons.
- **Functional Physical-Preview Exceptions (Keep True Colors):**
  1. `PresetSphereIcon`: the 5 lighting-mood spheres (`studio`, `golden`, `cyber`, `noir`, `flat`) preview actual RGB light colors.
  2. Quick-Mask Rubylith Overlay (`Viewport.tsx` / `maskCanvas.ts`): physical red-film rubylith overlay on canvas when painting edit masks.

---

## 6. Accessibility & Contrast Gates

- **No Orange Active/Focus Chrome Borders:** Use tonal fills (`bg-accent-soft` + `border-transparent` + `text-accent-ink`) for active buttons, pills, tabs, chips, and toggles, and neutral `--ds-border-strong` for selected cards, thumbnails, inputs, and split panes. Keep keyboard `:focus-visible` as a subtle warm-neutral hairline (`1px solid color-mix(in srgb, var(--ds-text-secondary) 52%, transparent)`), and ring only the slider thumb (never a rectangle around `input[type='range']`). Reserve `--ds-accent` borders strictly for canvas geometry gizmos, crop/AF reticles, and transient drag-drop targets.
- `@media (forced-colors: active)` and `@media (pointer: coarse)` (`40×40px` touch targets) preserved in `src/styles/global.css`.
- Verify WCAG AA contrast (`>= 4.5:1` for text, `>= 3:1` for UI controls/borders) in both `Atelier Papier Écru` (Light) and `Atelier Darkroom Espresso` (Dark) whenever adjusting tokens.

---

## 7. Evolving This Design System

1. Open `.agent/skills/design-system/design-system-studio.html` in a browser when prototyping new tokens or component specs.
2. Update `.agent/skills/design-system/tokens.json` first, then mirror 1:1 into `src/styles/global.css` (`:root` + `@theme inline`).
3. Keep `BaseLayout.astro`, `manifest.webmanifest`, `favicon.svg`, and `Viewport.tsx` (`getWorkspaceBgHex()` + canvas gizmo hex) in sync with `--ds-canvas-well` / `--ds-toolbar` / `--ds-accent`.
4. Before finishing, run `npm run check`, `npm run test:unit`, `npm run build`, and verify zero purple tokens or leaked secrets.
