---
name: icon-forge
description: >-
  Generates pixel-crisp, alpha-transparent tactile frosted-glass UI icons and
  squircle feature tiles for ImageLab using Nano Banana 3
  (google/gemini-nano-banana-3) via OpenRouter, anchored to the Atelier Darkroom
  & Papier Écru frosted-acrylic reference style.
---

# ImageLab Icon Forge (`google/gemini-nano-banana-3` via OpenRouter)

Use this skill whenever generating small raster UI icons (`24px–128px`), Fusion-style parametric history tiles, toolbar glyphs, or squircle app/feature badges in ImageLab's signature **Atelier Frosted Glass & Burnished Copper** aesthetic.

---

## 1. Visual Language Specification

Grounded on the 5 reference assets in `references/`:

- **Material Physics:** Translucent satin-frosted acrylic glass with subtle internal light refraction where copper and ivory planes overlap, plus a crisp `~1.5px` specular edge bevel.
- **Color Palette (Zero Purple Invariant):**
  - **Burnished Copper:** `#c4681e` / `#d87a30` (primary active accent glass)
  - **Warm Frosted Ivory / Alabaster:** `#f5efe6` / `#e8dfd4` (secondary glass plane)
  - **Smoked Espresso:** `#3d2e26` / `#241c18` (smoked glass contrast & squircle backing)
  - Strictly **NO purple**, **NO violet**, **NO cold neon blue**.
- **Geometry & Readability:** Orthographic front-facing flat/micro-depth silhouettes engineered to stay sharp at `20px–32px` UI display size. Avoid noisy textures, text labels, or thin hairlines. _Beauty is clarity and respect for attention_—every icon must lower cognitive load at a glance, never add ornamental clutter.
- **Theme Variants (`--theme`):**
  - `universal` _(default)_ — Burnished Copper + Warm Frosted Alabaster with a subtle smoked espresso inner rim so the same PNG icon reads clearly on both Light (`#f9f6f1` Papier Écru) and Dark (`#130f0c` Darkroom Espresso) panels.
  - `dark` — Bright Frosted Ivory + Burnished Copper for dark surfaces.
  - `light` — Smoked Espresso + Burnished Copper + Frosted Clear glass for light surfaces.
- **Container Variants (`--variant`):**
  - `glyph` _(default)_ — Isolated object on a pure transparent PNG alpha channel (no card, no box).
  - `tile` — Centered glass glyph inside a dark smoked-espresso rounded squircle tile with inner-lit edge bevel (`tiles-squircle-2x2.jpg`), transparent outside the rounded tile.

---

## 2. Visual References (`references/`)

| File                                                                                                                                          | Role                                                                                                   |
| --------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| [monogram-glass-closeup.png](file:///c:/Users/eliea/2026_experiments/imagelab/.agent/skills/icon-forge/references/monogram-glass-closeup.png) | Core material reference: frosted copper + ivory overlap refraction & bevel highlight                   |
| [sheet-dark-3x3.jpg](file:///c:/Users/eliea/2026_experiments/imagelab/.agent/skills/icon-forge/references/sheet-dark-3x3.jpg)                 | Dark-mode 3×3 studio icon sheet (layers, burst, brush, crop, scissors, pen, eyedropper, sliders, zoom) |
| [sheet-light-3x3.jpg](file:///c:/Users/eliea/2026_experiments/imagelab/.agent/skills/icon-forge/references/sheet-light-3x3.jpg)               | Light-mode 3×3 studio icon sheet (smoked espresso + copper + clear frosted acrylic)                    |
| [tiles-squircle-2x2.jpg](file:///c:/Users/eliea/2026_experiments/imagelab/.agent/skills/icon-forge/references/tiles-squircle-2x2.jpg)         | 2×2 smoked squircle app/feature tiles with inner bevel                                                 |
| [brand-lockup-dark.jpg](file:///c:/Users/eliea/2026_experiments/imagelab/.agent/skills/icon-forge/references/brand-lockup-dark.jpg)           | Full ImageLab brand lockup & Atelier typography context                                                |

`scripts/generate-icons.mjs` automatically attaches `monogram-glass-closeup.png` plus the matching theme/variant reference as base64 `image_url` inputs so Nano Banana 3 locks the material and proportion.

---

## 3. OpenRouter Contract & Cost Reference

- **Endpoint:** `POST https://openrouter.ai/api/v1/chat/completions`
- **Model:** `google/gemini-nano-banana-3`
- **Payload:**
  - `modalities: ['image', 'text']`
  - `image_config: { aspect_ratio: '1:1', image_size: '0.5K' | '1K' | '2K', background: 'transparent' }`
  - `reasoning: { effort: 'minimal' }` (override with `--effort none|minimal|high`)

| Mode                                | Recommended `--size` | Approx. Cost | Cost / Icon |
| ----------------------------------- | -------------------- | ------------ | ----------- |
| Single Icon (`--name`, `--subject`) | `0.5K`               | `~$0.0168`   | `~$0.0168`  |
| 2×2 Tile Sheet (`--grid 2x2`)       | `1K`                 | `~$0.0336`   | `~$0.0084`  |
| 3×3 Icon Sheet (`--grid 3x3`)       | `2K`                 | `~$0.0672`   | `~$0.0075`  |

---

## 4. CLI Usage (`scripts/generate-icons.mjs`)

### Dry Run (Zero Cost — Inspect Prompt, Refs & Paths)

```sh
node .agent/skills/icon-forge/scripts/generate-icons.mjs \
  --dry-run \
  --name layers \
  --subject "three stacked floating translucent glass planes" \
  --theme universal
```

### Generate a Single Icon (`0.5K` → `64px` + `32px` Transparent PNGs)

```sh
node .agent/skills/icon-forge/scripts/generate-icons.mjs \
  --name relight-sun \
  --subject "frosted glass orb with four beveled copper light rays" \
  --theme universal \
  --export-sizes 64,32 \
  --out public/icons/generated
```

### Batch Generate a 3×3 Studio Tool Pack (`2K` Sheet → 9 Cropped & Downscaled Icons)

```sh
node .agent/skills/icon-forge/scripts/generate-icons.mjs \
  --grid 3x3 \
  --theme universal \
  --export-sizes 64,32 \
  --out public/icons/generated \
  --items "layers:three stacked translucent planes|relight:frosted orb with four rays|brush:angled artist paintbrush|crop:intersecting crop corners|cutout:open studio scissors|pen:vector fountain pen nib over bezier curve|eyedropper:glass pipette with single copper drop|adjust:three horizontal studio sliders|zoom:magnifying glass lens"
```

### Batch Generate 2×2 Smoked Squircle Feature Tiles

```sh
node .agent/skills/icon-forge/scripts/generate-icons.mjs \
  --grid 2x2 \
  --variant tile \
  --theme dark \
  --export-sizes 128,64 \
  --out public/icons/tiles \
  --items "explode:layered photo frames|relight:glowing frosted bulb|vector:bezier pen nib|crop:crop frame"
```

---

## 5. Post-Processing Pipeline & UI Integration

`scripts/png-utils.mjs` runs automatically on every generated PNG (zero native dependencies, pure `node:zlib`):

1. **Decode PNG** (`decodePng`) into normalized 8-bit RGBA.
2. **Alpha Guard** (`stripSolidBackgroundIfOpaque`) — preserves native PNG alpha intact; only flood-fills corner background if all 4 corners are opaque and uniform.
3. **Grid Slicing** (`sliceGridRgba`) — in batch mode, slices `CxR` cells cleanly before per-icon trimming.
4. **Trim & Optical Square** (`trimAndSquareRgba`) — finds tight non-transparent bounds and centers inside a square canvas with `10%` optical safe padding so every icon has uniform visual weight.
5. **Premultiplied Area Downscale** (`resizeRgbaArea`) — downscales from `0.5K`/`1K`/`2K` to crisp `64×64` (`@2x` Retina) and `32×32` (`@1x`) without dark or white edge halos, writing `<out>/icons-manifest.json`.

**React Usage:** Render `64×64` assets at `20×20` or `24×24` CSS pixels for crisp HiDPI rendering:

```tsx
<img
	src="/icons/generated/layers.png"
	width={20}
	height={20}
	alt=""
	className="pointer-events-none select-none"
/>
```

---

## 6. BYOK Security & Cost Guardrails

- **Key Resolution:** `generate-icons.mjs` reads `OPENROUTER_API_KEY` or `PUBLIC_OPENROUTER_API_KEY` from environment variables or gitignored `.env.local` only.
- **Never** hardcode, commit, or log API keys (`sk-or-v1-...`).
- **Never** run live paid generations in automated CI or tests — always use `--dry-run` for verification unless generating requested assets with user authorization.
