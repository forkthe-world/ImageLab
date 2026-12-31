# ImageLab — Production Launch Roadmap & Master Feature List

> **Scope:** Exhaustive backlog of fixes, AI-native differentiators, traditional studio features, engine upgrades, and launch infrastructure to take ImageLab from functional prototype to production release.  
> **License & Ethos:** 100% Free & Open Source Forever (`MIT-0`) — Zero user accounts, zero subscriptions, zero telemetry, pure local-first studio with optional BYOK AI & local open models.  
> **Priority Legend:** `P0` Launch blocker · `P1` Core differentiator / v1 highlight · `P2` Pro studio parity · `P3` Post-launch expansion

## Release Wave Overview

| Wave                                                  | Focus                                                                                                                                             | Target Outcome                                                                                       |
| :---------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------ | :--------------------------------------------------------------------------------------------------- |
| **Wave 1 — Hardening & Polish**                       | `P0` UI bugs, schema sync, shader/uniform performance, storage/export workers, security headers, E2E CI                                           | Reliable, crisp public beta with zero rough edges                                                    |
| **Wave 2 — AI-Native 3D Leap**                        | Intrinsic de-lighting (albedo/roughness/metallic/AO), IBL HDRIs, raymarched depth shadows, unified world-depth bokeh, non-rigid alignment         | Unmistakable "future of editing" flagship capability                                                 |
| **Wave 3 — Creative Studio, Vector & Photo Darkroom** | Layer groups, clipping & adjustment layers, Illustrator-class vector/brushes/patterns/filters, Capture One–class photo grading & tethered capture | Daily-driver replacement for real illustration, photo, graphic design, and tethered studio workflows |
| **Wave 4 — Print/Publishing, Motion & Scale**         | InDesign-class multi-page spreads, bleed/PDF-X4 preflight, tethered client review, 2.5D camera animation, tiled 8K–16K, CRDT sharing              | Open-source v1.0 ecosystem across print/editorial, tethered photography, and community plugins       |

---

## Multi-Workflow StudioLink Master Plan (`Compose` · `Generate` · `Shoot` · `Layout`)

- [x] **Phase 1 — 2-Bar `68px` StudioLink Header & Reworked `Compose` Suite (Photoshop + Illustrator + 3D Relight):** Declarative `toolRegistry.ts`, per-workflow dock layout memory (`dockLayoutsByWorkflow`), `AppBar` Persona Switcher (`ActionBar` retired for `+36px` canvas height), non-modal `[RGB ▾] + [◫ Wipe]` Viewport Lens, strict Photoshop/Illustrator hotkeys (`V, A, M, L, W, C, B, E, G, P, U, T, K, I, H, Z`), real `destination-out` Pixel Eraser, Cubic Bézier `Pen (P)` + `Direct Select (A)` + Pathfinder Booleans (`Unite | Subtract | Intersect | Exclude`), Sobel `Magnetic Lasso`, pinned FG/BG Swatches (`X`/`D`), and non-exporting `AI Guide` layers.
- [x] **Phase 2 — `Generate` Lab (Batch Contact Grid, `sprite_creator` Pixel Art Engine & Live Multi-Model Catalog):** 2×2 / 4-up variation contact grid (`Seed Sweep` & `Model Shootout`) with promote-to-layer, 100% client-side `sprite_creator` Pixel Studio (`GL_NEAREST` pixel grid, `Pixel Pencil (N)` with Aseprite L-corner filter & frame-aware Mirror-X, Domain Profiles, Style Bible & 5-tone hue-shifted OKLab ramps, auto-phase grid lock, eye-safe cluster clean, ordered Bayer dithering, `$0` 4-frame idle breathing synthesis), and live OpenRouter multi-model catalog.
- [x] **Phase 3 — `Shoot` Persona (Capture One Tether & Color Grading):** Dedicated `shoot-darkroom` StudioLink persona with Tauri/FSA live hot-folder watcher, zero-latency star/pick culling (`1–5★`, `P`, `X`), Session Looks rack & batch sync, WebGL2 `256×1` 1D-LUT Fritsch–Carlson Cubic Tone Curves (`RGB / R / G / B`), Highlight/Shadow Clipping Zebras, local `$0` `Spot Heal / Clone Stamp (J)` & `Dodge / Burn / Sponge (O)` brushes, and self-contained offline HTML+ZIP client proof gallery export.
- [x] **Phase 4 — `Layout` / Editorial & Print Publishing (InDesign-Class):** Multi-page spreads & master pages, interactive **Chemin de Fer (Flatplan)** grid + live blueprint overlay, bleed/slug/margin/column grids, threaded story frames with text wrap & drop caps, editorial tables, calibrated CMYK soft-proof & 7-rule print preflight, CSV/TSV/JSON data merge, and pure-TS vector Print PDF 1.7 export.

---

## Urgent Priority Track — Daily Drivers

> **Focus:** Essential muscle-memory tools required so ImageLab feels effortless for everyday photo, graphic, and illustration work.

- [x] `P0` **Selections & Clipboard** — Marquee (`Rect` / `Ellipse`), Freehand & Polygonal Lasso, Smart Wand (CIELAB), Quick Select Brush, Neural Smart Object (SAM/WebGPU + semantic AI), Select Subject, and Luminosity/Color/3D Depth/Normal Ranges (`M` / `Shift+M`) with animated marching ants, Guided Filter edge refinement, `Fill` / `Clear` / `To Layer` (`Ctrl+J`) / `To Mask` / `Deselect` (`Ctrl+D` / `Esc`).
- [x] `P0` **ToolRail Right-Click Sub-Tools & Top Tool Options Bar** — Photoshop-style right-click / long-press flyouts with working alternatives on all 15 tool slots plus dedicated `ToolOptionsBar` beneath `ActionBar`.
- [x] `P0` **Free Transform & Direct Crop** — Interactive corner/edge scale handles, rotation, `Shift` aspect-lock, `Alt` center-scaling, and direct on-canvas **Crop (`C`)** sidebar tool with rule-of-thirds overlay, outward expansion, ratio presets, trim, and `Enter` / `Esc` commit/cancel.
- [x] `P0` **Brush, Eraser & Eyedropper Ergonomics** — `[`/`]` brush size, `Shift+[/]` hardness, `Alt+Click` quick-eyedropper while painting/shaping, `X` foreground/background swap, and live brush cursor preview.
- [x] `P0` **Smart Guides & Snapping** — Live Burnished Copper snap lines against canvas edges/centers, user guides, sibling layer bounds/centers, and Figma-style equal-spacing distance pills during both Move & Resize (`Alt` bypass + `Snap` toggle).
- [x] `P0` **Full Keyboard, Space-Pan & Zoom Shortcuts** — Hold `Space` to pan from any tool, `Ctrl+0` fit, `Ctrl+1` 100%, `Ctrl+J` layer/selection duplicate, `Ctrl+D` deselect, `Delete` clear selection/layer, `1–9/0` layer opacity.

---

## 1. Known Quick Fixes & Repo Debt

- [x] `P0` **Double plus on Add Light button** — remove leading `+ ` from `addLight` in [en.ts](file:///c:/Users/eliea/2026_experiments/imagelab/src/lib/i18n/en.ts) / [fr.ts](file:///c:/Users/eliea/2026_experiments/imagelab/src/lib/i18n/fr.ts) since the Lucide `Plus` icon is already rendered.
- [x] `P0` **Slider step rounding mismatch** — switch `Light Z` and `Depth Z` range inputs from `step={0.02}` to `step={0.01}` so default values (`0.55`, `0.35`) match their displayed labels.
- [ ] `P0` **Verify floating toast visibility** — check why `role="status"` updated on copy-maps without showing a prominent visible toast inside the viewport frame.
- [ ] `P0` **Re-verify live 3D light dragging** — manually test dragging lights in `Compose` (with right `Relight 3D` tab open), `Relight 3D` mode, `Shift+drag` down to `Z = 0.00`, and `Alt+wheel`.
- [x] `P0` **Layers panel Opacity footer layout** — revamped into a resizable `LayersPanel` (`220–360 px`) with top Blend/Opacity bar, collapsible search/filter, eye-scrubbing, dedicated mask thumbnails, and compact bottom action dock.
- [x] `P0` **Inspector panel micro-layout** — shorten the 4th tab label (`Refs` instead of truncating to `Refs & Bran...`), add numeric readouts next to shadow `Strength` and `Softness`, and tighten wrapping on `Layer Z spread`.
- [x] `P0` **Bottom history strip overflow** — lock the history breadcrumb strip in [BottomBar.tsx](file:///c:/Users/eliea/2026_experiments/imagelab/src/components/studio/BottomBar.tsx) to horizontal scroll so it never wraps vertically above the `/` command bar.
- [x] `P0` **Complete i18n coverage** — replace remaining hardcoded English strings across `AppMenuBar`, `HistoryPanel`, `ProceduralTimelineBar`, `ShortcutsDialog`, `AboutDialog`, `StudioErrorBoundary`, and `DetachedViewShell` with typed keys in `en.ts` and `fr.ts`.
- [x] `P0` **Sync spec & container schema** — update [SPEC.md](file:///c:/Users/eliea/2026_experiments/imagelab/docs/SPEC.md) (still references Blinn-Phong) and [imagelab-v1.schema.json](file:///c:/Users/eliea/2026_experiments/imagelab/docs/format/imagelab-v1.schema.json) with `Layer.relight`, new `RelightSettings` PBR/shadow fields, `PerceptionUvTransform`, and `maskMode`.
- [x] `P1` **Cache WebGL uniform locations** — replace per-frame `gl.getUniformLocation(...)` calls in [compositor.ts](file:///c:/Users/eliea/2026_experiments/imagelab/src/lib/webgl/compositor.ts) with a map populated on shader link.
- [x] `P1` **Canvas2D fallback parity fixes** — verify negative `scaleX`/`scaleY` flips and rotation during Canvas2D export (`drawImage` currently passes raw signed width/height) and show a subtle banner explaining 3D relighting requires WebGL2.
- [x] `P1` **Disable/relabel `Reuse` map button** — clarify when target layers already share the donor's exact maps (e.g., `Re-sync maps (\$0)`).

---

## 2. AI Geometry, Perception & Intrinsic Maps

- [x] `P1` **De-lit Albedo extraction pass** — remove baked-in directional shadows and highlights from RGB layers so 3D relighting starts from neutral surface reflectance.
- [x] `P1` **Spatial Roughness map pass** — per-pixel matte-to-gloss control across mixed materials inside one layer (e.g., wet eyes vs. skin vs. fabric).
- [x] `P1` **Spatial Metallic map pass** — per-pixel dielectric vs. conductor response (e.g., gold armor trim on painted cloth).
- [x] `P1` **Baked Ambient Occlusion (AO) map pass** — soft crevice shadowing independent of moving lights.
- [x] `P1` **Emissive / self-illumination mask pass** — isolate windows, lava, neon, lamps, and magic glow so lights never flatten them and they keep glowing in dark moods.
- [ ] `P1` **Subsurface thickness map pass** — thin-edge map for realistic backlit translucency on leaves, ears, fabric, candles, and jade.
- [ ] `P1` **High-frequency Height / Displacement map** — micro-surface bump separated from coarse metric depth for crisp stone, bark, and weave texture.
- [x] `P1` **One-click "Full PBR Pack" action** — batch-generate Albedo + Normals + Depth + Roughness/Metallic with combined cost preview and parallel execution cap.
- [ ] `P1` **Cross-layer metric depth calibration** — remap each exploded layer's independent `0..1` depth map into one shared scene depth range (`near..far`) using the unexploded scene depth as reference.
- [ ] `P1` **Non-rigid local alignment for `Explode`** — optional optical-flow / coarse grid warp step after affine registration to fix subtle localized generative distortion between an exploded layer and the original image.
- [ ] `P1` **Specular & reflection removal pass** — strip glass glare or harsh flash hotspots on imported photos.
- [x] `P1` **Click-to-mask from Instance Segmentation** — hover over any color ID region to highlight an object and convert it into an opacity mask, AI edit mask, or extracted layer in one click.
- [ ] `P1` **Disocclusion / background-margin outpainting** — gently expand hidden border strips behind foreground cutouts so heavy 2.5D parallax tilts never expose empty gaps.
- [ ] `P2` **Direct perception map touch-up tools** — paint flat neutral normals, smooth noisy depth smudges, adjust depth levels/gamma curve, invert depth, or dilate/erode alpha edges directly on individual maps.
- [ ] `P2` **Selective explode from mask or segmentation** — split only the selected objects/regions into new layers while leaving the rest of the image untouched.
- [ ] `P2` **Multi-tier draft-to-final map upgrade** — generate cheap `0.5K`/`1K` maps while staging lights, then one-click upgrade every mapped layer to `2K`/`4K` before export.
- [ ] `P2` **Automatic seam / halo decontamination** — color-unmix foreground cutout edges against the background plate after `Explode` or `Cutout` to kill faint colored fringes.
- [ ] `P3` **Local WebGPU / ONNX free draft inference** — optional client-downloaded open models (depth, normals, matting) for instant \$0 offline previews before spending API credits on high-detail NB3 passes.
- [ ] `P3` **Pluggable AI provider architecture** — extend beyond OpenRouter and Gemini Direct via a provider registry supporting future spatial image models.

---

## 3. 3D PBR Relighting, Shadows & Look-Dev

- [ ] `P1` **Image-Based Lighting (IBL) with HDRI environments** — load built-in studio/outdoor `.hdr`/`.exr` presets (or drop custom ones) with intensity, rotation, tint, and mip-blurred diffuse/specular lookup.
- [x] `P1` **Depth-heightfield screen-space raymarched shadows** — march against depth maps for crisp self-shadowing across folds, noses, cliffs, and masonry instead of relying only on `N·L`.
- [x] `P1` **Interactive depth-slice / side-view gizmo** — compact horizontal strip showing each layer plane (`Layer 0`, `Layer 1`, …) and every light's `Z` pin so you can drag lights visually _between_ layers.
- [x] `P1` **Light linking (include / exclude per layer)** — restrict any light (e.g., a product rim or window glow) to affect only chosen layers or folders.
- [ ] `P1` **Additional light types** — rectangular area lights / softboxes (with width, height, angle), spotlights (cone angle, penumbra feather, target aim handle), and hemisphere sky/ground lights.
- [x] `P1` **AI "Render Polish" relight pass** — feed the GPU-relit composite + original image back to NB3 at low deviation so it synthesizes true multi-bounce GI, glossy inter-reflections, and soft contact shadows matching your exact light rig.
- [x] `P1` **Clearcoat material lobe** — dual-specular outer glaze layer (`clearcoat`, `clearcoatRoughness`) for ceramics, car paint, rain-slicked pavement, eyes, and lacquer.
- [x] `P1` **Subsurface scattering (SSS) shading** — wrap-translucency term tinted by a scatter color (warm red for skin, emerald-amber for foliage) especially strong when backlit.
- [x] `P1` **Screen-space Ambient Occlusion (SSAO)** — live dark contact creasing computed directly from the unified depth buffer with radius and strength controls.
- [x] `P1` **Bump-from-albedo micro-detail blending** — optional slider extracting fine surface luminance gradients and whiteout-blending them into the AI normal map for extra crispness.
- [x] `P1` **Kelvin color temperature & studio gel swatches** — quick presets (`2700K` tungsten, `5600K` daylight, CTO/CTB/teal/amber cinematic gels) alongside the raw color picker.
- [ ] `P1` **Save & export custom lighting rigs** — store user-made multi-light setups locally and share/import them as lightweight JSON files.
- [ ] `P2` **Emissive layer bounce lighting** — sample bright/emissive layers as low-resolution colored area bounce illuminating neighboring layers dynamically.
- [ ] `P2` **Volumetric light shafts (god rays)** — radial depth/alpha-occluded light scattering emanating from lights placed behind foreground cutouts.
- [ ] `P2` **Anisotropic specular reflectance** — brushed metal, silk, vinyl, and hair highlights with rotation control.
- [ ] `P2` **Projected light gobos / cookies** — feed a mask image (blinds, window mullion, tree canopy, stained glass) onto directional or spot lights.
- [ ] `P2` **Shadow color & tint override** — bias cast shadow fills independent of global ambient for stylized illustration and graphic design.
- [ ] `P2` **Planar floor reflections & contact shadow generator** — mirrored, distance-blurred reflection beneath isolated product cutouts.
- [ ] `P2` **Stylized toon / cel relighting mode** — stepped diffuse ramp, crisp rim bands, and optional halftone shadow fill for comics, anime, and pixel art.
- [ ] `P2` **Light solo / mute / lock / rename / duplicate** — full management directly in the light rack and on canvas gizmos.
- [ ] `P2` **Normal map rotation-lock option** — choose whether a layer's shading stays world-locked as you rotate it or rotates statically.

---

## 4. Unified Depth FX, Camera & 2.5D Motion

- [x] `P1` **Composited multi-layer world-depth buffer** — merge every visible layer's calibrated depth (falling back to flat `layerZ` where unmapped) so bokeh and fog work seamlessly across the entire stack instead of reading one active texture.
- [x] `P1` **Click-to-focus aperture picker** — click anywhere on the canvas to snap `focusDepth` straight to that pixel's depth value, with optional focus-peaking overlay while dragging.
- [ ] `P1` **Foreground-bleed-aware bokeh** — eliminate sharp halo bleed when an out-of-focus foreground subject overlaps a crisp background.
- [ ] `P2` **Physical lens characteristics** — polygonal aperture blades, anamorphic oval bokeh stretch, cat's-eye edge swirl, lens chromatic aberration, subtle bloom/halation on HDR highlights.
- [ ] `P2` **Height fog & layered volumetric mist** — vertical ground-fog falloff plus drifting procedural noise clouds tucked between specific layer `Z` depths.
- [ ] `P2` **Virtual 2.5D camera rig** — animate zoom/dolly, pan, subtle tilt parallax, focus rack, and moving lights along a compact keyframe timeline with easing curves.
- [ ] `P2` **Motion export formats** — render smooth looping 2.5D parallax, focus-pull, and light-sweep animations to MP4 (WebCodecs), WebM, APNG, or GIF directly client-side.
- [ ] `P3` **Interactive web embed export** — export a lightweight self-contained HTML/JS snippet (pointer- or gyroscope-driven parallax + live relighting) ready for portfolios and landing pages.

---

## 5. AI Generative Workflows & Art Direction

- [x] `P1` **Generative expand / outpaint** — drag crop handles outside the artboard boundary and seamlessly extend the image with NB3 and exact-0 byte-preserved interior compositing.
- [x] `P1` **Magic object removal** — select any object (Smart Wand, Quick Select, Neural Object, or Lasso) and click **Magic Remove** to delete it and cleanly inpaint the background behind it with byte-preserved surroundings.
- [x] `P1` **Multi-variation candidate strip** — generate 2–4 drafts side by side (`Seed Sweep` or `Model Shootout`), inspect raw vs. pixel-processed results in the 2×2 Batch Contact Grid, and promote winners to layers.
- [ ] `P1` **AI scene harmonization ("Match Lighting & Color")** — after dropping an external photo cutout onto a background, match its exposure, color cast, grain, and edge wrap automatically.
- [ ] `P1` **Full Gemini Direct parity** — wire native `svg_layering` into live editable vector nodes, expose exact custom pixel `W×H` size pickers when Gemini Direct is active, and expose the server-side binary mask mode toggle.
- [ ] `P1` **Tiled 4K / 8K selective upscale** — upscale massive scenes or zoomed hero regions using overlapping blended tiles so fine texture scales cleanly beyond single-pass limits.
- [ ] `P1` **Generation history gallery & non-destructive branching** — browse, compare, seed-lock, and roll back previous AI iterations in a tree instead of a linear chat log.
- [ ] `P1` **Prompt library & reusable recipes** — save favorite prompts, aspect ratios, effort levels, and multi-step chains (e.g., _Explode → Batch Normals → Golden Rim Preset_).
- [ ] `P2` **Structure-guided generation from existing maps** — reuse a layer's Depth, Normal, or Segmentation map as a visual guide to re-texture or re-style a scene while locking its 3D layout.
- [ ] `P2` **One-click style & lighting mood extraction** — drop any reference film still to auto-populate brand swatches, estimated ambient/key light colors, and a lighting prompt hint.
- [ ] `P2` **Region-targeted text editing** — detect or select baked-in image lettering and replace the copy while matching perspective, lighting, and font style.
- [ ] `P2` **Product / character variation batching** — swap colorway, material, background, or headline across a spreadsheet/JSON list of variants.
- [ ] `P2` **Smart reference role tuning** — drag-reorder the 14 reference slots with stronger visual weight hints (`style`, `subject`, `composition`, `lighting`, `palette`, `typography`).
- [ ] `P3` **AI macro / workflow node graph** — optional visual node view chaining generation, perception passes, masks, shaders, and exports for repeatable pipelines.

---

## 6. Layer Stack, Composition & Non-Destructive Editing

- [x] `P1` **Layer groups / folders** — collapsible nesting, `pass-through` vs. isolated blending, folder opacity, group lock/visibility, and folder-level masks/transforms.
- [x] `P1` **Clipping masks** — clip any layer or adjustment strictly to the alpha silhouette of the base layer directly below it (`Alt+Click` seam).
- [x] `P1` **Alignment & distribution toolbar** — left/center/right, top/middle/bottom align and horizontal/vertical even spacing across multi-selected layers or artboard bounds.
- [x] `P1` **Canvas crop, straighten & resize** — interactive crop box with aspect ratio guides (rule of thirds, golden ratio), non-destructive uncrop toggle, trim transparent bounds, and canvas/image resample dialog.
- [x] `P1` **Stamp Visible (`Ctrl+Alt+Shift+E`) & Merge Selected** — flatten only selected layers or capture a merged copy on top without destroying the underlying stack.
- [x] `P1` **Alpha lock (preserve transparency)** — restrict brush painting and fills to existing opaque pixels of a layer.
- [ ] `P1` **Multiple masks per layer** — combine raster opacity mask, vector mask, and AI edit mask with non-destructive live density and feather sliders plus quick mask disable (`Shift+Click`).
- [x] `P1` **Layer search, filters & color tags** — filter large stacks by name, raster/text/svg/adjustment kind, presence of `N`/`D`/`S` maps, visibility, or color label.
- [x] `P2` **Non-destructive adjustment layers** — Curves (RGB + individual channels + luma), Levels (Black/Gamma/White), Vibrance, Black & White optical filter mix, Gradient Map (3-stop + Atelier ramps), Photo Filter optical gels, Exposure/Contrast/Highlights/Shadows/Whites/Blacks/Clarity/Dehaze, 3-Way Color Balance Wheels, Invert, Threshold, and Posterize with mask, clip, blend, opacity, and 10 one-click presets. _(Remaining: Selective Color, Channel Mixer, `.cube` 3D LUT.)_
- [x] `P2` **Non-destructive live filter stack** — 45 GPU WebGL2 filters across 6 categories (Optics/Blur/Starburst/Orton/Spectral Smear/Polygon Bokeh, Sharpen/Detail, Distort/Glass/Prism Glass/CRT/Glitch, Stylize/Oil/Watercolor/Stained Glass/ASCII/Pixel Art Studio, Film/Infrared/Light Leak, and 3D Geometry-Aware Toon/Iridescence/Fresnel/Depth Bokeh), interactive split-compare Filter Gallery, per-filter blend/opacity, resolution-aware scale controls, 1-click Bake, and Split Filter to Live Layer.
- [ ] `P2` **Transform warps** — Flip/rotate arbitrary angle, Skew, Distort, Perspective / 4-corner pin, Bézier Mesh Warp, Liquify (push, bloat, pinch, twirl, reconstruct), and Puppet pin warp.
- [x] `P2` **Non-destructive layer styles** — Full 15-style GPU WebGL2 Layer Style Studio (Bevel & Emboss, Stroke, Inner Shadow, Inner Glow, Satin, Color/Gradient/Pattern Overlay, Outer Glow, Drop Shadow, plus Modern & 3D Liquid Glass, Long Shadow, Neon Tube, Foil & Iridescent Rim, Sticker Die-Cut, and Global Light + Gaussian Blur) with `.imagelab` persistence and right-click access.
- [x] `P2` **Blend-If luminance / channel sliders** — split-handle source and underlying luminance/channel blending ranges inside Layer Style Studio for effortless sky, smoke, and texture compositing.
- [x] `P2` **Expanded blend modes (35 modes)** — full 26-mode Photoshop/PSD parity (including Linear Burn/Dodge, Vivid/Linear/Pin Light, Hard Mix, Darker/Lighter Color, Subtract, Divide, Hue/Sat/Color/Luminosity) plus 9 modern workflow modes (`OKLab Color`, `OKLab Luminosity`, Kubelka-Munk `Spectral Pigment`, scene-linear `Optical Glow`, `Grain Extract/Merge`, `Erase`, `Behind`, and 3D `Depth Intersect`) with a 7-group live-hover preview picker.
- [x] `P2` **Linked Smart Objects & instanced layers** — Smart Containers (`smartSources`) and Symbols Library + 6-mode Symbol Sprayer (`Shift+S`) whose master edits propagate live across all linked instances with 1-click Break Link / Unlink.
- [x] `P2` **Multi-artboard / multi-page documents** — up to 16 simultaneous artboards rendered live in WebGL2 (`Shift+O`), 7 size presets, Row/Grid auto-arrange, union-bounds Fit, and multi-scale `Export for Screens (.zip)` (`PNG / WebP / SVG @1x/@2x/@3x`).

---

## 7. Painting, Selection, Masking & Vector Tools

- [x] `P1` **Dedicated raster paint layers & pixel eraser** — paint color strokes directly onto new/existing raster layers separately from opacity masks and AI doodle ink.
- [x] `P1` **Stylus pressure, tilt & velocity support** — drive brush size, opacity, flow, and hardness using native Pointer Events (`pressure`, `tiltX`, `tiltY`) for Wacom / iPad / Apple Pencil users.
- [x] `P1` **Selection tools with marching ants** — Rectangular/Elliptical marquee, Freehand/Polygonal Lasso, Magic Wand (contiguous/tolerance), Quick Selection brush, Select Subject, Select Color/Luminosity/Depth/Normal Range, and invert/expand/contract/feather/Guided Filter refine transforms.
- [x] `P1` **Gradient & Paint Bucket tools** — interactive on-canvas Linear, Radial, and Angular gradients (`G` / `Shift+G`) with warm Atelier presets, 45° Shift-snap, dithering, and live gradient layers, plus CIELAB flood-fill Paint Bucket supporting solid color or Custom Pattern swatches.
- [x] `P1` **Rich brush engine presets (27 built-in + `.abr` / `.ilbr`)** — soft/hard round, opacity vs. flow control, spacing, scatter, rotation jitter, 2-tier Watercolor Fluid Physics + Water Brush pre-wetting, 16-strand Multi-Bristle Oil & Palette Knife with Fat-over-Lean top HUD, oily chalk pastel, volumetric splash/mist brushes, Wacom auto-calibration, lazy-mouse smoothing, and Photoshop `.abr` v6.2 round-trip.
- [x] `P2` **Retouching brushes** — Clone Stamp (`Alt+Click` source), Spot Healing Brush (`J`, RGBA edge-safe), and perceptual OKLab Dodge, Burn, and Sponge (`O`) tools available in both Compose and Shoot.
- [ ] `P2` **Color Distortion / Modifier Brushes (backlog)** — live painterly modifier brushes that locally refract, smear, hue-shift, or prismatically disperse underlying layer pixels per stroke (chromatic smudge / glass-smear / distortion brush).
- [ ] `P2` **Refine Edge / Hair Matting modal** — edge-detection brush with preview modes (onion skin, marching ants, overlay, on black, on white) and edge shift/contrast/decontamination controls.
- [x] `P2` **Vector shapes & Pen tool** — parametric rectangle (per-corner radius), ellipse, polygon, star, line, arrow, freeform/Bézier Pen tool with node editing, dashed strokes, and Boolean operations (union, subtract, intersect, exclude).
- [x] `P2` **Editable SVG layer tree** — unified Dynamic Vector Groups (`VectorScene`), isolation editing, Appearance stack, clean inline SVG import/export, and Recolor Artwork.
- [x] `P2` **Advanced typography controls** — bundled local fonts + runtime `.ttf`/`.otf`/`.woff` upload, multi-column Area Type, Type on a Path + Flip, Universal Touch Type (`Shift+T`), and lossless `opentype.js` Create Outlines (`Ctrl+Shift+O`).
- [x] `P2` **Symmetry & perspective drawing guides** — vertical, horizontal, radial, mandala, and 1/2/3-point snapping brush guides.

---

## 8. Color Management & Imaging Precision

- [x] `P1` **16-bit half-float (`RGBA16F`) internal FBO pipeline** — prevent banding during aggressive exposure grading, dark fog, smooth bokeh, and linear HDR lighting before final dithering to 8-bit output.
- [x] `P1` **Blue-noise / triangular output dithering** — eliminate subtle 8-bit gradient stepping in smooth skies and studio backdrops.
- [x] `P1` **Exact piecewise sRGB ↔ linear transfer function** — upgrade from approximate `pow(x, 2.2)` to the IEC 61966-2-1 transfer curve for accurate dark midtones.
- [x] `P1` **Selectable view tone mapper** — choose between `ACES`, `AgX` (cleaner desaturated bright colored highlights without crimson-to-magenta shift), `Khronos PBR Neutral` (exact brand/product colors), `Reinhard`, and `Linear/None`.
- [ ] `P2` **Wide-gamut Display P3 support** — opt-in P3 working space, canvas color space (`display-p3`), and embedded ICC profile on export.
- [x] `P2` **Real-time scopes in Inspect mode** — RGB/Luma Histogram, Waveform monitor, Vectorscope, and highlight/shadow clipping zebra overlays.
- [ ] `P2` **Enhanced eyedropper** — configurable sample radius (`1×1`, `3×3`, `5×5`, `11×11`), sample current layer vs. composite, and OKLCH / RGB / HSL / HEX readout with one-click swatch save.
- [ ] `P2` **`.cube` 3D LUT import & export** — apply cinema color grades on GPU and export the current ImageLab grade as a reusable `.cube` file.
- [x] `P3` **Print soft-proofing & CMYK PDF export** — calibrated CMYK press profiles (`ISO Coated v2`, `SWOP v2`, `Japan Color 2001`), live out-of-gamut soft-proof preview, 7-rule preflight, and pure-TS CMYK Print PDF 1.7 output.

---

## 9. File Formats, Interoperability & Export Pipeline

- [x] `P0` **Web Worker for `.imagelab` ZIP & SHA-256** — offload `fflate` compression/decompression and hashing in [container.ts](file:///c:/Users/eliea/2026_experiments/imagelab/src/lib/container.ts) so saving/opening multi-layer HD projects never stalls the main thread.
- [x] `P0` **System clipboard & drag-and-drop polish** — paste images/SVGs/text/layers directly with `Ctrl+V`, copy/cut/paste layers across tabs & files (`Ctrl+C`/`Ctrl+X`/`Ctrl+V`), copy merged PNG (`Ctrl+Shift+C`), drop `.imagelab` files anywhere to open, and drop OS images onto canvas or tabs.
- [x] `P0` **Project gallery / home library** — local IndexedDB Project Library (`File > Project Library…`, `Ctrl+Shift+L`) with live preview thumbnails, last-modified timestamp, dimensions, search, rename, duplicate, delete, `.ilb` backup export, live storage-usage indicator, and curated zero-cost starter scenes.
- [x] `P0` **Formal schema validation & version migration** — validate `project.json` cleanly on open with actionable user error messages and build a forward `v1 → v2` migration registry.
- [x] `P1` **Live export preview with file-size readout** — zoomable, pannable preview with draggable Original-vs-Compressed split quality comparator, live byte readout, and `% vs PNG` delta across PNG, JPEG, WebP, and AVIF (`ExportDialog.tsx`, `exportUtils.ts`).
- [x] `P1` **AOV / 3D render-pass pack export** — export a single ZIP containing `beauty`, `unlit`, `albedo`, `diffuse`, `specular`, `shadow`, `normals`, `depth`, `segmentation`, `alpha`, and every individual layer PNG for Blender, After Effects, Nuke, or Figma.
- [x] `P1` **Layered PSD import & export** — full `.psd` interoperability (`psdInterop.ts` via `ag-psd`, MIT) preserving raster layers, folders/groups, opacity masks, clipping masks, alpha lock, all 26 Photoshop PSD blend modes, guides, DPI, flattened WebGL2 preview, and editable text layers for Photoshop, Procreate, Affinity, and Photopea.
- [ ] `P1` **Quick-export single layer or selection** — right-click any layer (or multi-selection) to export just its trimmed PNG/WebP/SVG.
- [ ] `P2` **Batch export size/aspect preset matrix** — export multiple resolutions (`@1x`, `@2x`, `@3x`) and platform crops (YouTube, OG card, Instagram, App Store) in one ZIP with naming tokens.
- [x] `P2` **Camera RAW Engine & 16-bit PNG/TIFF export** — 24 camera RAW formats (`.CR3`, `.ARW`, `.NEF`, `.RAF`, `.DNG`, etc.) via native Tauri Rust `rawler` + lazy Browser LibRaw WASM, true linear `RGBA16F` GPU Develop Studio v2 (8 camera/cinema profiles, Auto Tone, ISO Auto NR, 8-band HSL, Optics/CA, RGB Calibration), and full-res 16-bit PNG & 16-bit TIFF export. _(Remaining: OpenEXR `.exr` & HEIC/HEIF.)_
- [x] `P2` **Export resolution scaling & metadata controls** — `0.25×`–`3×` scale presets, custom aspect-locked `W × H` override, matte backdrop, Smooth/Pixel Art resampling, transparent-bounds trimming, and binary PNG `pHYs` / JPEG JFIF DPI metadata injection (`exportUtils.ts`).
- [ ] `P2` **SVG composite export** — preserve crisp vector/text layers alongside embedded raster assets.
- [ ] `P3` **2.5D glTF / Three.js scene export** — bundle depth-displaced layer planes and PBR maps into a `.glb` scene for immediate 3D tooling use.

---

## 10. Performance, Memory & Large-Canvas Architecture

- [x] `P0` **OPFS (Origin Private File System) persistence** — migrate binary image blob storage from IndexedDB base64 data URLs to raw binary `Blob`/OPFS streams (`assetStore.ts` + `workspacePersistence` v3) to slash RAM usage (~33% smaller than base64), speed up autosave, and support huge multi-document workspaces without hitting `QuotaExceededError`.
- [ ] `P0` **Store object URLs / `ImageBitmap` instead of giant data strings** — avoid retaining duplicated multi-megabyte base64 strings across React/Zustand snapshots and JSON serialization.
- [x] `P0` **Delta-based undo/redo history** — record only changed layer fields and shared layer references per command (`historyDelta.ts`) instead of full `structuredClone` snapshots, unlocking 80+ instant undo steps even at 4K.
- [x] `P1` **Mipmapped texture filtering** — generate WebGL2 trilinear mipmaps (`LINEAR_MIPMAP_LINEAR`) on both premultiplied layer textures and `fboPostOut` when zoomed out, paired with analytical sharp-texel magnification above `100%` zoom and HiDPI supersampled text/SVG rasterization (`shaders.ts`, `compositor.ts`).
- [ ] `P1` **VRAM lifecycle & LRU texture cache eviction** — release GPU textures promptly when layers/documents close or exceed a configurable memory ceiling.
- [ ] `P1` **On-demand lazy asset hydration** — keep inactive document tabs evicted from RAM/GPU until focused.
- [ ] `P1` **WebGL context-lost recovery polish** — cleanly clear stale framebuffer references, rebuild `liveMaskTex`, notify the user with a non-blocking indicator, and repaint seamlessly upon restore.
- [ ] `P1` **Background worker for `autoAlignImageToSource` & mask compositing** — move CPU Sobel registration, padding/unpadding, and byte-preserving `4K`/`8K` RGBA compositing off the UI thread.
- [ ] `P2` **Tiled virtual compositor (4K–16K support)** — lift the current `2048px` interactive FBO cap using dirty-rect tiled rendering so only visible/modified tiles re-shade on pan, brush stroke, or light drag.
- [ ] `P2` **Optional adaptive resolution scaling during drags** — smoothly step down shadow/bokeh resolution while actively dragging on integrated/mobile GPUs and snap to full sharpness immediately on release.
- [ ] `P3` **WebGPU renderer backend** — compute-shader histograms, faster Gaussian/bokeh separable passes, and tiled high-resolution compositing where WebGPU is available.

---

## 11. UX, Onboarding, Accessibility & Desktop Feel

- [ ] `P0` **First-run onboarding & showcase template picker** — brief interactive welcome state with curated zero-cost sample scenes (product relight, multi-layer exploded landscape, poster, pixel-art sprite) so visitors feel the magic before entering an API key.
- [x] `P0` **True full-screen Before / After hold shortcut** — hold `\` (or toggle button) to instantaneously flash the unlit or original unexploded artwork.
- [ ] `P0` **Clear, actionable empty & error states** — guided prompts when no API key is set, when a provider rejects a quota/key, when a selected layer is locked/hidden/text-only, or when an AI action requires a raster input.
- [x] `P0` **Persistent rulers, draggable guides & pixel grid** — drag horizontal/vertical guides off the rulers with snap toggle, lock/clear guides, center crosshairs, and faint pixel gridlines above `800%` zoom.
- [x] `P0` **PWA offline shell** — Web App Manifest (`192×192` + `512×512` PNG icons) and Service Worker (`public/sw.js`) precaching the static app, local fonts, and Atelier icons so the full local compositor, sample projects, and `.imagelab` editing work offline.
- [x] `P0` **Accessibility audit (WCAG 2.1 AA)** — isolated modal/input shortcuts, restored `Tab` navigation, roving toolbars, 2D `ToolRail` keyboard nav + flyout trigger, `AppMenuBar` submenu focus handoff, ARIA list/combobox roles, and `StudioSlider` unique form IDs.
- [x] `P1` **Visible `⋯` action button on hovered layer rows** — improves discoverability and unlocks layer context menus (rename, auto-align, copy 3D maps) for trackpad, keyboard, and touch users.
- [x] `P1` **Resizable, collapsible dock panels & workspace presets** — drag panel divider widths, remember panel states per workflow, detach views/panels into native multi-monitor OS windows, and switch compact presets (`Essentials`, `Generate Lab`, `Shoot Darkroom`, `Painting`, `Classic`, `Relight`, `Focus`).
- [x] `P1` **Upgraded `/` command palette** — fuzzy-search layers, lighting presets, tools, sample projects, history/timeline actions, and display matching hotkeys inline.
- [ ] `P1` **Customizable keyboard shortcuts & keymap presets** — remap bindings with conflict warnings plus optional Photoshop, Figma, and Affinity presets.
- [x] `P1` **Contextual floating action bar below selection** — subtle pill offering 1-click _Explode_, _Cutout_, _Normals_, _Auto-Align_, _Flip_, and _Mask_ right beneath the selected bounding box.
- [x] `P1` **Confirm unsaved file export on tab close** — warn only if a file-backed `.imagelab` handle has un-flushed disk changes or while an in-flight paid AI job is still running.
- [ ] `P2` **Split dual-view canvas mode** — inspect Normals/Depth/Original on the left pane while editing live lit composite on the right with synced pan & zoom.
- [ ] `P2` **Tablet & touch gesture support** — pinch-to-zoom, two-finger rotate canvas, two-finger tap undo, three-finger tap redo, responsive drawer layout on narrower viewports.
- [ ] `P2` **Canvas view rotation & mirror flip preview** — temporarily flip/rotate the view (without mutating pixels) for illustrators checking composition and anatomy.
- [ ] `P2` **Multi-language expansion & RTL readiness** — add additional locales beyond EN/FR and audit Tailwind spacing utilities to use logical properties (`ms-`, `me-`, `ps-`, `pe-`).
- [x] `P3` **Native desktop wrapper (Tauri v2) & file association** — double-click `.imagelab` files directly from Windows Explorer / macOS Finder (`src-tauri/`).

---

## 12. Security, Privacy, Open-Source Governance, QA & Deployment

- [x] `P0` **Production HTTP security headers in `Caddyfile`** — strict `Content-Security-Policy` (including `'wasm-unsafe-eval'` + HuggingFace/jsDelivr + AI API origins), `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Permissions-Policy`, and `Service-Worker-Allowed`.
- [x] `P0` **Safer BYOK key storage options** — toggle between _Session-only (`sessionStorage`)_ and _Remember on this device (`localStorage`)_, `autoComplete="off"`, and one-click "Wipe keys" action.
- [x] `P0` **Spend guardrails & retry resilience** — user-configurable confirmation prompt (`spendConfirmThresholdUsd`, default `$0.25`) before high-cost/batch AI calls and explicit partial-save messaging on batch runs.
- [ ] `P0` **Automated E2E & visual regression CI (Playwright)** — zero-cost CI suite against demo fixtures covering WebGL2 shader compile/link, layer drag/resize/rotate, multi-select, eraser byte-preservation, undo/redo, light dragging, `.imagelab` round-trip, IndexedDB reload survival, light/dark themes, and EN/FR switch.
- [x] `P0` **React & bundle hygiene gates** — Prettier format check (`prettier --check`), `astro check`, unit suite, `cargo test`, bundle-size & zero-`ort-wasm` guards, and Zero-Purple scan in `.github/workflows/ci.yml`.
- [x] `P0` **Pre-commit / CI secret scanning** — automated CI scan preventing accidental commits of `sk-or-v1-*` or `AIza*` credentials.
- [ ] `P0` **Cross-browser GPU compatibility matrix** — verify WebGL2 shaders, shadow blending, `backdrop-filter`, `<dialog closedby="any">`, and File System Access API fallbacks on Chrome, Edge, Firefox, Safari (macOS + iPadOS), Windows ANGLE/D3D11, and Apple Silicon Metal.
- [x] `P0` **Error boundary & crash recovery UI** — wrap `<StudioRoot />` in a localized React Error Boundary offering Try Resume, Download Backup JSON, Reload Studio, and Reset Saved Workspace.
- [x] `P0` **About & third-party open-source license attributions** — native `AboutDialog` (`Help -> About & Licenses`) covering MIT-0, local-first BYOK privacy, and all third-party/font/ONNX licenses.
- [x] `P1` **Post-Alpha Modular Refactor (`v0.1.1`)** — extracted per-tool pointer controllers & cursor/registry helpers from `Viewport.tsx`, split `studioStore.ts` into domain slices (`filterAndFillSlice`, `selectionAndCropSlice`, `proceduralAndPatternSlice`, `historySlice`), and extracted Canvas2D/inspect paths from `compositor.ts`.
- [ ] `P1` **Local-only crash & WebGL diagnostic export** — downloadable scrubbed JSON diagnostic report for GitHub Issues (zero remote telemetry; strips API keys, prompts, filenames, and image payloads).
- [x] `P1` **Containerized production deploy & caching** — immutable hashed asset caching in Caddy, zstd/gzip compression, offline SW headers, and pinned base images in `Dockerfile`.
- [ ] `P2` **C2PA Content Credentials support** — optionally preserve incoming provenance manifests and record AI edits on exported deliverables for commercial/editorial compliance.
- [ ] `P2` **Public plugin / custom shader extension API** — sandboxed JS/GLSL hook system letting the community add custom filters, tone mappers, lighting shaders, and export adapters.
- [ ] `P3` **Self-hosted / BYO-storage sync (LAN / WebDAV / S3) & peer-to-peer collaborative review** — optional end-to-end encrypted project sync to user-controlled storage, shareable read-only interactive inspection links, and zero-account P2P CRDT editing.

---

## 13. Live Tethered Shooting & Photo Darkroom (Capture One–Grade)

- [x] `P1` **Native Camera Tethering (Windows WPD USB-PTP + Canon EOS `0x91xx` + CCAPI + `gphoto2` + Demo Cam)** — Zero-Zadig, zero-SDK native Windows WPD MTP/PTP pass-through (`src-tauri/src/wpd_ptp.rs`) + Canon CCAPI + `gphoto2` + Virtual Demo Camera. Auto-detects camera mode & writable dials (`Shooting Mode`, `Tv`, `Av`, `ISO`, `EV`, `WB`, `Kelvin 2500K–10000K`, `Drive`, `Metering`, `Picture Style`), auto-creates & links dated `Pictures/ImageLab Shoots/` session folder on connect, and streams `.CR3`/`.JPG` shots directly into Shoot mode. _(Follow-up polish when hardware charged: 25–30 fps zero-stutter EVF streaming, live `chunk 0x08` AF-frame overlay + `0xD1B8` AF Method switcher, `0x9155` manual lens focus nudge, and Sony/Nikon native WPD/nusb opcodes.)_
- [x] `P1` **Full-Stage Live View Takeover & Composition Ghosting** — Dedicated `Live View` stage mode in Shoot (`TetherLiveViewStage.tsx`) with click-to-focus Touch-AF (`0x915B`), hardware `1× / 5× / 10×` focus check zoom, rule-of-thirds overlay, onion-skin ghost opacity slider, and floating Exposure & Capture Console. _(Remaining: live GPU focus peaking & clipping zebras directly over Live View.)_
- [ ] `P1` **Next Capture Auto-Pipeline (Grade + AI)** — automatically apply the active look/recipe, lens profile, crop, and optional NB3 actions (instant RGBA cutout, auto-normals/depth, background swap) to every incoming tethered frame hands-free.
- [x] `P1` **Pro Photo Darkroom & Linear 16-bit RAW Develop Studio** — Capture One–style **3-Way Color Balance Wheels**, **Tone Curves (`RGB/R/G/B`)**, **Linear 16-bit RAW Develop v2** (bidirectional Tone, Auto Tone, 8 camera/cinema profiles, Filmic/AgX highlight roll-off, 8-band HSL Color Mixer, Lens Distortion/CA Defringe/Vignette, ISO-aware Auto NR + Edge-Masked Sharpen, RGB Camera Calibration, and Hold-to-Compare As-Shot).
- [ ] `P1` **Skin Tone Uniformity Tool** — one-click Skin Tone Uniformity smoothing (hue, saturation, lightness convergence toward a picked reference skin sample).
- [x] `P2` **Session Filmstrip, Culling, RAW+JPEG Stacking & Batch Sync** — Shoot Mode contact-sheet filmstrip with live hot-folder watcher, `CR3+JPG` stacking, EXIF HUD, rapid keyboard culling (`1–5★`, `P`/`X`), multi-shot compare, Session Looks rack, and Copy/Sync Look (including full RAW develop recipes) across selected shots.
- [ ] `P2` **Interactive Keystone & Lens Cast Calibration (LCC)** — 2-point vertical/horizontal Keystone perspective straightening and flat-field LCC uniformity correction alongside the linear RAW lens distortion/CA/vignette engine.
- [ ] `P2` **Live Tethered Client Proofing** — local LAN / shareable live gallery stream showing incoming shots as you shoot so art directors and clients can rate, star, and leave pinned comments without touching the main workstation. _(Offline HTML+ZIP proof export already shipped.)_

---

## 14. Print, Publishing, Free-Flow Graphic Design, Brushes, Patterns & Filters (Illustrator & InDesign–Grade)

- [ ] `P1` **Free-Flow Infinite Workspace & Multi-Artboard / Facing-Page Spreads** — scatter moodboard references, sketches, color palettes, and multiple sized artboards or book/magazine facing-page spreads freely across one boundless zoomable desk.
- [x] `P1` **Pro Vector & Graphic Design Toolkit (Illustrator-class)** — Full 15-tool unified vector suite inside Compose (`docs/VECTOR_ARCHITECTURE.md`): Bézier Pen, Direct Select, Scrub Join, Shape Builder (`Shift+M`), Variable-Width Stroke (`Shift+W`), Blend + Curved Spine (`W`), Non-Destructive Intertwine, Gradient Mesh (`Shift+U`), Live Paint (`Shift+K`), Recolor Artwork, Live Repeat (Radial/Grid/Mirror), Centerline + Brand-Locked Image Trace, Touch Type + `opentype.js` Create Outlines, Symbols + 6-Mode Sprayer (`Shift+S`), 1/2/3-Pt Perspective Grid (`Shift+P`), and 6-Type Live Vector Graphs (`J`).
- [ ] `P1` **Custom Brush Creator & Live Brush Engine** — author, save, and share custom **Calligraphic, Art, Scatter, Pattern, Bristle, and Dual-Texture** brushes with pressure/tilt/velocity curves, color dynamics, wet-mix blending, custom brush packs (`.ilbrush`), and `.abr` import.
- [x] `P1` **Live Seamless Pattern & Tile Maker** — interactive pattern isolation canvas with live repeat preview (`Grid`, `Brick by Row/Col`, `Hex by Row/Col`, `Mirror`, `Radial Mandala`), spacing/overlap controls, instant pattern swatch fills, and seamless tile export (including AI-assisted seamless texture synthesis).
- [x] `P1` **Live Procedural Filter & Print-FX Studio** — stackable GPU-accelerated graphic filters: Halftone Dots/Lines/Crosshatch, Risograph & Screenprint ink separation (with misregistration jitter & overprint multiply), Paper/Canvas/Linen surface emboss, Stipple/Woodcut/Engraving, Glitch/Scanline, Chromatic Prism, and custom user GLSL filter presets.
- [ ] `P1` **Editorial Typography & Threaded Text Frames (InDesign-class)** — multi-column text boxes, threaded overflow frames across artboards/pages, baseline grid snapping, optical margin alignment, drop caps, **Text Wrap around alpha silhouettes / AI cutouts**, OpenType ligatures/alternates, and reusable Paragraph & Character Style Sheets.
- [ ] `P2` **Master Pages, Layout Grids & Dynamic Variables** — reusable parent/master spreads (headers, footers, folios, automatic page numbers, running titles), modular column/row margin guides, and data-merge variables (CSV/JSON) for catalogs, menus, badges, and cards.
- [ ] `P2` **Print Production, Bleed/Slug, Spot Inks & Preflight** — physical units (`mm`, `cm`, `in`, `pt`, `pica`), configurable **Bleed & Slug** guides, CMYK & Pantone/Spot Ink channels with **Overprint Preview**, Total Ink Coverage (TAC) heatmap warnings, live **Preflight Panel** (missing fonts, low-DPI `< 300 PPI` raster alerts, text overflow, RGB-in-CMYK flags), and press-ready **PDF/X-4** export with crop/registration marks and embedded ICC profiles.
- [ ] `P2` **Graphic Asset Libraries & Symbol Instances** — drag-and-drop reusable logos, vector ornaments, textures, paper stocks, and locked Brand Kit templates synced across projects.
