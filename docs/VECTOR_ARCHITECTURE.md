# ImageLab Vector Engine — Architecture & Design Foundations

> **Status:** Production Core (Phases 1–4 + M1 Auto-Adaptive Paired-Slot Rail, Intertwine, Scrub Join & Centerline Trace) · Roadmap M2 (Phase 5 Typography/Touch Type/Symbols/Artboards) & M3 (Perspective Grid/Graph Tools) + Phase 6  
> **License:** `MIT-0` (`forkthe.world` — Open Labs)  
> **Primary Modules:** `src/lib/vector/*`, `src/lib/webgl/compositor.ts`, `src/lib/webgl/shaders.ts`, `src/store/studioStore.ts`, `src/store/slices/layerSlice.ts`

This document is the authoritative architectural guide to ImageLab's unified vector engine. It is written for both **core contributors** extending ImageLab through Illustrator-class Phases 2–6 and **Open Labs makers & forkers** who want to understand, inspect, or remix how resolution-independent vector graphics coexist with WebGL2 3D PBR relighting, 35 blend modes, and raster compositing in a single local-first studio.

---

## 1. Design Philosophy: Solving the Illustrator-vs-Photoshop Split-Brain

Traditional creative suites force makers to choose between two incompatible mental models:

- **Photo Editors (Photoshop / Affinity Photo):** Every drawn shape becomes a top-level layer. Great for simple overlays, unusable once an illustration has 40+ shapes (the Layers panel explodes).
- **Vector Editors (Illustrator):** Everything lives inside a mandatory nested tree of Layers -> Groups -> Sub-paths. Powerful for complex logos, but heavy and modal when you just want to drop a quick badge on a photo or select two shapes in different groups.

ImageLab solves this tension through **Dynamic Vector Groups** — **"Calm by Default, Deep on Demand"**:

1. **One Canonical Scene Graph (`VectorScene`):** Standalone vector shapes, pen paths, imported SVGs, procedural generators (Bauhaus/Organic/Geometric), and multi-shape Vector Groups all compile into and render through the **exact same `VectorScene` IR**.
2. **Collapsed = 1 Row, 1 GPU Pass:** A Vector Group holding 500 paths occupies **one calm row** in the Layers panel and composites in **one batched WebGL2 draw pass** with full access to all 35 blend modes, Layer Styles, masks, and 3D relighting.
3. **Unified `Compose` Workflow + Adaptive Drawing (`Layer | Group | Pixels`):**
   - Photo, 3D relighting, and vector illustration live together inside **`Compose`** (`Compose · Generate · Shoot`) with zero artificial tab wall and one consistent shortcut map.
   - Drawing with Shape (`U`) or Pen (`P`) in **`Layer`** mode creates a clean standalone vector layer — unless an existing `Vector Group` is selected or isolated, in which case new shapes append straight inside it.
   - Switching the Shape bar pill to **`Group`** (or creating a **`Vector Group`** from the Layers `+` menu) automatically groups every consecutive drawn shape/path into one `Vector Group`.
4. **Zero-Friction Depth Without Modal Tunnels:**
   - **Click** selects and moves the Vector Group as a single unit.
   - **`Ctrl+Click` (Direct Pierce)** picks and drags the exact leaf shape at any nesting depth **without** entering a modal isolation cage.
   - **`Ctrl+Shift+Click`** multi-selects individual vector objects **across different Vector Groups and standalone layers** (enabling cross-group Pathfinder booleans, batch recolor, and synchronized nudging!).
   - **`▸` Inline Disclosure** in `LayersPanel` reveals the nested `VectorNode` hierarchy inline (visibility, lock, double-click rename, swatch indicator, Z-order, and 1-click `↗` Promote to standalone layer).
   - **`Double-Click`** enters **Modal Isolation Mode** with a clickable breadcrumb bar (`Layer › Subgroup`) when you want the rest of the canvas dimmed for focused illustration work.
   - **Seamless Absorb (`Ctrl+G`) & Promote (`Ctrl+Shift+G`):** Grouping 2+ vector layers absorbs them into one unified Vector Group; ungrouping promotes direct children back to directly editable standalone layers with zero visual shift.

---

## 2. Module Map (`src/lib/vector/`)

| Module                                | Responsibility                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| :------------------------------------ | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/lib/vector/vectorTypes.ts`       | Canonical IR types: `VectorScene`, `VectorNode` (`group \| path \| primitive \| text`), `VectorAppearance` (ordered multi-fill & multi-stroke stack), `VectorPaint` (`solid \| linear \| radial \| conic \| pattern`), `Matrix2D`, `VectorIsolationState`.                                                                                                                                                                                                                                                                                                                                     |
| `src/lib/vector/matrix2d.ts`          | Pure zero-dependency 2D affine algebra (`[a, b, c, d, tx, ty]`), composition, exact inversion, vector/tangent mapping, isotropic scale extraction, path baking, and SVG `transform="..."` parser/serializer.                                                                                                                                                                                                                                                                                                                                                                                   |
| `src/lib/vector/bezierMath.ts`        | Analytic cubic Bézier evaluation, derivative root-solving for exact tight bounding boxes (`cubicTightBounds`), de Casteljau splitting, Schneider iterative cubic curve fitting (`fitCubicSubPathToPolyline`), and scene statistics.                                                                                                                                                                                                                                                                                                                                                            |
| `src/lib/vector/svgCodec.ts`          | Sanitized XML/DOM SVG tree importer (`importSvgMarkupToVectorScene`) supporting `<defs>`, `<g transform>`, `<clipPath>`, `<linearGradient>`, `<radialGradient>`, `<use>`, and W3C SVG 1.1 F.6.5/F.6.6 elliptical arcs (via `src/lib/vectorTrace.ts`), plus true inline SVG exporter (`serializeVectorSceneFragment` / `serializeVectorSceneToSvg`) with **zero `<image data:image/svg+xml>` wrapping**.                                                                                                                                                                                        |
| `src/lib/vector/vectorRenderer.ts`    | Synchronous `Path2D` sub-rectangle renderer (`renderVectorSceneToCanvas`), 120 FPS hairline wireframe renderer (`drawVectorSceneOutline` for Outline View `Ctrl+Y` and pierced highlights), deep leaf hit-testing (`hitTestVectorSceneChildAt`), and immutable scene updates (`updateVectorNodeInScene`).                                                                                                                                                                                                                                                                                      |
| `src/lib/vector/legacyAdapter.ts`     | Zero-overhead cached upcaster (`resolveLayerVectorScene`) lifting `shapeSpec`, `proceduralSpec`, and raw `svgMarkup` layers into `VectorScene` instances on demand.                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `src/lib/vector/vectorSelection.ts`   | Unified selection reference (`VectorTargetRef`), exact Node/Scene/Layer/Artboard affine transforms, stroke-aware bounds, `Ctrl+Click` Direct Pierce (`pierceHitTestVectorTarget`), exact zero-drift reframing (`reframeVectorSceneLayer`), and nested artboard-delta translation (`translateVectorNodeByArtDelta`).                                                                                                                                                                                                                                                                            |
| `src/lib/vector/vectorGroups.ts`      | Dynamic Vector Group lifecycle: `Ctrl+G` Absorb (`mergeLayersIntoVectorGroup`), `Ctrl+Shift+G` Promote (`ungroupVectorGroupLayer`), Drag-In Absorb (`absorbLayerIntoVectorGroup`), Extract/Promote (`extractNodeFromVectorGroup`), Adaptive Drawing (`appendShapeToVectorGroup`, `createVectorGroupWithShape`), nested sub-groups, Z-reordering, Cross-Group Pathfinder (`computeVectorTargetsBoolean`), Live Compound Shapes (`createCompoundShapeGroupLayer` / `expandCompoundShapeLayer`), Compound Paths (`Ctrl+8`), Vector Clipping Groups (`Ctrl+7`), and preset Per-Layer Vector Masks. |
| `src/lib/vector/planarArrangement.ts` | Pure-TS 2D planar half-edge arrangement (DCEL) with `0.06px` vertex snapping, T-junction subdivision, degree-1 stub pruning, minimal face walking, hole assignment, and interior point finding powering all 6 advanced Pathfinder ops (`Divide`, `Trim`, `Merge`, `Crop`, `Outline`, `Minus Back`), Interactive **Shape Builder (`Shift+M`)**, and freehand **Knife** slicing.                                                                                                                                                                                                                 |
| `src/lib/vector/liveCorners.ts`       | Non-destructive on-canvas Live Corners kernel: inward bisector widgets, automatic pairwise shared-edge setback clamping (zero segment crossover), and exact `'round'`, concave `'inverted-round'`, and `'chamfer'` cubic fillets.                                                                                                                                                                                                                                                                                                                                                              |
| `src/lib/vector/pathTools.ts`         | Freehand **Vector Pencil** (Schneider cubic fitting + auto-close), localized **Smooth Tool**, **Path Eraser**, exact **Scissors** click-to-split, **Average (`Alt+Ctrl+J`)**, **Add Anchor Points**, **Split Into Grid**, **Clean Up**, and **Smart Vector Snapping** (`Anchor                                                                                                                                                                                                                                                                                                                 | Intersect | Midpoint | Align`). |
| `src/lib/vector/pathJoin.ts`          | **Scrub Join Tool (`penMode: 'join'`)**: adaptive de Casteljau cubic-cubic intersection solver (`intersectCubics`), automatic overhanging tail trimming, and tangent-ray corner extending / smooth C1 bridging across intra-layer or cross-layer open subpaths.                                                                                                                                                                                                                                                                                                                                |
| `src/lib/vector/intertwine.ts`        | **Non-Destructive Intertwine Engine**: expands both fills and strokes into silhouettes, clusters discrete multi-child crossings via `planarArrangement.ts`, computes 1-click **Auto-Alternating Basket-Weave**, supports click/lasso crossing flips, and emits identical `<clipPath>` weave patches for live Canvas and inline SVG export.                                                                                                                                                                                                                                                     |

---

## 3. Exact Coordinate Spaces & Zero-Drift Reframing

ImageLab uses a **top-left artboard pixel origin (`+X` right, `+Y` down)** across WebGL2, Canvas2D, and the Vector Engine. Every vector point flows through four well-defined spaces:

```text
Node Local Space (path/primitive coordinates)
   │  nodeWorldMatrix = root.transform * ... * node.transform
   ▼
VectorScene ViewBox Space [vb.x .. vb.x+vb.width, vb.y .. vb.y+vb.height]
   │  sceneToLayerPxMatrix = S(layer.width / vb.width, layer.height / vb.height) * T(-vb.x, -vb.y)
   ▼
Layer Pixel Space [0 .. layer.width, 0 .. layer.height]
   │  layerPxToArtboardMatrix = T(cx, cy) * R(rotation) * S(sx, sy) * T(-w/2, -h/2)
   ▼
Artboard Pixel Space [0 .. doc.width, 0 .. doc.height]
   │  screenMat = S(dpr, dpr) * T(panX, panY) * S(zoom, zoom)
   ▼
HiDPI Viewport Canvas Space
```

### Zero-Drift Reframing Invariant (`reframeVectorSceneLayer`)

When a child inside a Vector Group moves, is added, or is deleted, the parent `Layer`'s bounding box `(x, y, width, height)` must resize to stay tight around its children **without shifting untouched siblings even if the parent layer is rotated, anisotropically scaled, or flipped (`scaleX < 0`)**.

`reframeVectorSceneLayer` guarantees machine-precision invariance (`< 1e-6 px` drift):

1. Compute stroke-aware union bounds `[minX..maxX, minY..maxY]` across **all** nodes (including hidden nodes so toggling an eye icon never crops or jumps sibling geometry).
2. Compute new scene viewBox `vbNew` and new layer pixel dimensions `(newW, newH)` preserving the exact scene-to-pixel scale ratio.
3. Map `vbNew`'s center through the **old** `sceneToArtboardMatrix` to obtain `newCenterArt`.
4. Solve `newLayerX = newCenterArt.x - newW * |scaleX| * 0.5` and `newLayerY = newCenterArt.y - newH * |scaleY| * 0.5`.
5. Normalize `viewBox` back to `{ x: 0, y: 0, width: vbNew.width, height: vbNew.height }` by pre-multiplying `T(-vbNew.x, -vbNew.y)` onto direct children (or `root.transform`), keeping exported SVG `viewBox` coordinates clean.

---

## 4. Infinite-Zoom Frustum Compositing (`400%–6400%` Crispness)

In classic bitmap-backed WebGL compositors, zooming to `800%` magnifies a fixed `1024×1024` layer texture, turning smooth Bézier curves into blocky pixel squares. Conversely, re-rasterizing an entire `1024×1024` layer at `8×` scale would allocate a `64 MP` (`256 MB`) GPU texture per layer and crash the browser.

ImageLab solves this with **Viewport-Frustum Sub-Rectangle Compositing** (`src/lib/webgl/compositor.ts` & `shaders.ts`):

1. **Trigger:** Whenever `effectiveScale = cam.zoom * dpr > 1.05`, `!pixelPreview`, and the document contains at least one visible vector/procedural/text layer (`isLayerCrispVectorOrText`), the compositor activates frustum rendering.
2. **Viewport-Sized FBO (`uFboRect`):** Instead of allocating a gigantic full-document FBO, the compositor allocates `fboA` / `fboB` at exact physical viewport resolution (`[visX, visY, visW, visH]` in artboard coordinates mapped onto the physical canvas pixels).
3. **Layer Sub-UV Synchronous Rasterization (`uLayerSubUv`):** For each vector layer intersecting the visible frustum, `compositor.ts` projects the viewport frustum corners into the layer's local UV space `[u0..u0+uSpan, v0..v0+vSpan]` and calls `renderVectorSceneToCanvas(scene, physSubW, physSubH, subUv)` **synchronously via `Path2D`** (zero async `Image` decode lag, zero XML serialization per frame!).
4. **Full Shader Pipeline Parity:** The compositor uploads that crisp viewport-density sub-texture alongside `uLayerSubUv` (and `uClipBaseSubUv` for clipping masks) into the exact same GLSL ES 3.00 fragment shader (`BLEND_FRAG` & `layerFxRunner.ts`). Result: **razor-sharp edges at `400%`, `1600%`, and `6400%` zoom** with live Multiply/Screen/OKLab blends, Drop Shadow, Bevel & Emboss, Liquid Glass, and 3D PBR Relighting — using only screen-sized GPU memory!
5. **Intentional `Pixel Preview (1×)` (`Alt+Ctrl+Y`) & `Outline View` (`Ctrl+Y`):**
   - `Alt+Ctrl+Y` deliberately disables frustum supersampling so icon designers can inspect exact `1×` document pixel rasterization.
   - `Ctrl+Y` skips filled raster/vector shading in the compositor and draws crisp zoom-compensated `1px` skeletons directly on the 120 FPS overlay canvas via `drawVectorSceneOutline`.

---

## 5. Dynamic Vector Groups — Complete Interaction Model

| User Gesture                                                                       | Scope             | Behavior                                                                                                                                                              |
| :--------------------------------------------------------------------------------- | :---------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Draw Shape (`U`) / Pen (`P`) in `Group` mode (or with a Vector Group selected)** | Adaptive Group    | Appends into active Vector Group (or auto-creates `Vector Group 1`).                                                                                                  |
| **Draw Shape (`U`) / Pen (`P`) in `Layer` mode (no Vector Group selected)**        | Standalone        | Creates a clean standalone editable vector layer (`SHP` / `VEC`).                                                                                                     |
| **Click / Drag on Canvas (`V`)**                                                   | Group Unit        | Selects and transforms the entire Vector Group as 1 clean object.                                                                                                     |
| **`Ctrl+Click` / `Ctrl+Drag` on Canvas (`V`)**                                     | Direct Pierce     | Immediately picks and drags the exact leaf `VectorNode` at any nesting depth (zero modal dimming, 60–120 FPS draft preview, 1 history commit on release).             |
| **`Ctrl+Shift+Click` on Canvas (`V`)**                                             | Cross-Group Multi | Toggles leaf nodes **across different Vector Groups and standalone layers** into `selectedVectorTargets` for cross-group Pathfinder, Recolor, Delete, or Arrow Nudge. |
| **`Double-Click` Vector Group (`V`)**                                              | Modal Isolation   | Dims outside artwork, shows `VectorIsolationBar` breadcrumb (`Layer › Subgroup`), and drills deeper on nested sub-groups (`Esc` exits).                               |
| **`Ctrl+G`**                                                                       | Smart Absorb      | 2+ sibling nodes in 1 group -> nested sub-group. 2+ vector layers -> merges into 1 Vector Group. Raster/mixed layers -> classic `LayerGroup` folder.                  |
| **`Ctrl+Shift+G`**                                                                 | Smart Promote     | Selected subgroup -> dissolves into parent. Selected Vector Group -> promotes direct children back to standalone layers. Classic `LayerGroup` -> ungroups folder.     |
| **`▸` Chevron in `LayersPanel`**                                                   | Inline Tree       | Expands `<VectorSceneTreeRows />` inline: eye, lock, double-click rename, color dot, `↑`/`↓` Z-order, `↗` Promote to standalone layer.                                |
| **Drag Vector Layer onto middle of Vector Group row**                              | Drag-In Absorb    | Absorbs dragged layer(s) into the target Vector Group at exact artboard coordinates.                                                                                  |

---

## 6. Universal SVG & Container Serialization

- **Import (`importSvgMarkupToVectorScene`):** Runs `sanitizeSvgMarkup` first (stripping `<script>`, `<iframe>`, `<foreignObject>`, `<style>`, `<animate*>`, `on*` handlers, and unsafe `href`/`url()` URIs), parses the full XML tree, resolves `<defs>` gradients/clipPaths/`<use>` instances, converts elliptical arcs via exact W3C SVG 1.1 F.6.5/F.6.6 center parameterization (`vectorTrace.ts`), and unwraps trivial wrapper `<g>` elements so Isolation and Direct Pierce land immediately on real shapes.
- **Export (`serializeVectorSceneToSvg` & `exportUtils.ts`):** Emits clean inline `<g>`, `<path>`, `<text>`, and `<defs>` gradients/clipPaths directly into the document `<svg>` — never wrapping vector layers in rasterized `<image href="data:image/svg+xml,...">`.
- **Persistence (`.imagelab` v1.7 ZIP):** `Layer.vectorScene` and `Layer.vectorMask` serialize natively in `project.json` (validated against `docs/format/imagelab-v1.schema.json`) with full SHA-256 manifest verification and lossless round-trip across reloads.

---

## 7. Extension Guide (Phases 2–6 Roadmap)

Every upcoming Illustrator-class capability builds directly on `VectorScene`, `VectorTargetRef`, and `VectorAppearance` without introducing parallel data structures:

- **Phase 2 (Implemented — Pathfinder 10-Op, Shape Builder `Shift+M`, Live Corners, Pencil/Smooth/Eraser/Scissors/Knife, Compound Shapes/Paths, Clipping Groups & Frustum Vector Masks):**
  - `src/lib/vectorBoolean.ts` refits curved boolean spans via Schneider iterative cubic Bézier fitting (`fitCubicSubPathToPolyline`) between detected sharp cusps (`< 16` smooth nodes on 2 united circles; exact `8` sharp corners on 2 united rectangles).
  - `src/lib/vector/planarArrangement.ts` powers `Divide`, `Trim`, `Merge`, `Crop`, `Outline`, `Minus Back`, live **Shape Builder (`Shift+M`)**, and freehand **Knife** slicing.
  - `VectorGroupNode.compoundOp` renders non-destructive **Compound Shapes (`Alt+Click`)** via WeakMap-cached live boolean evaluation; `VectorGroupNode.isClippingGroup` renders **Vector Clipping Masks (`Ctrl+7`)** where the topmost child clips siblings below.
  - `Layer.vectorMask` (+ `vectorMaskInverted`, `vectorMaskFeather`, `vectorMaskDisabled`) triggers infinite-zoom frustum mask rasterization (`uMaskSubUv`) across WebGL2 & Canvas2D for razor-sharp `400%+` vector cutouts on any raster photo, Camera RAW, or 3D PBR layer, live-editable with Direct Select (`A`).
- **Phase 3 (Implemented — Appearance Stack, Variable-Width Strokes `Shift+W`, Offset/Outline/Expand, Live Vector Effects, Vector Brushes, Graphic Styles, Global Swatches & Recolor Artwork):**
  - `VectorAppearance.order` allows arbitrary interleaved fill/stroke z-ordering (e.g., dragging a thick outer stroke underneath a fill); `VectorAppearance.effects` evaluates 6 live non-destructive geometry modifiers (`offset-path`, `zig-zag`, `pucker-bloat`, `roughen`, `twist`, `transform-copy`) in `src/lib/vector/vectorEffects.ts` while preserving base curves in Outline View (`Ctrl+Y`).
  - `src/lib/vector/strokeExpander.ts` powers positive/negative `offsetVectorPath` (self-intersection cleaned), `expandStrokeToPath` (`Outline Stroke`), Inside/Outside stroke alignment, corner-aligned dashes (`dashAlignToCorners`), oriented start/end arrowheads (`arrow | stealth | circle | square | diamond`), smooth cubic-Hermite `widthProfile` variable-width ribbons (interactive **`Shift+W`** tool with symmetric & `Alt`-asymmetric drag), and Calligraphic / Art / Pattern / Scatter vector brushes.
  - `computeVectorSceneBleed` in `compositor.ts` and `svgCodec.ts` applies virtual bleed padding around vector scenes carrying live effects, outside strokes, variable-width swells, or arrowheads so outer geometry never clips while layer coordinates and transform handles remain 100% locked to the base shape.
  - `src/lib/vector/recolorArtwork.ts`, `ColorPanel.tsx`, `VectorAppearanceSection.tsx`, `OffsetPathPanel.tsx`, and `RecolorArtworkPanel.tsx` provide document-wide cascading **Global Swatches** (`BrandSwatch.isGlobal`), 1-click **Graphic Styles** (`doc.graphicStyles` persisted in `.ilb`), and interactive **Recolor Artwork** harmony-wheel rotation with single-step `Ctrl+Z` undo.
- **Phase 4 (Implemented — On-Canvas Gradient Annotator, Gradient Mesh, Freeform Gradients, Live Blend & Spine, Repeaters, Envelope Warp, Transform Each & Live Paint Bucket):**
  - `src/lib/vector/gradientMesh.ts` implements Adobe/SVG midpoint-biased stop expansion (`expandGradientStopsWithMidpoints`), bicubic Coons-patch **Gradient Mesh** creation, exact de Casteljau line insertion (`insertMeshIntersectionAt`), 4-arm tangent manipulation, and seam-free clipped barycentric rendering, plus **Freeform Gradient** points & color lines with smooth Shepard spread weighting and 4×4 Bayer dithering.
  - `src/lib/vector/blendEngine.ts` powers non-destructive **Live Blends** (`VectorGroupNode.blendSpec`: `Smooth Color | Specified Steps | Specified Distance`), uniform arc-length path resampling with minimum-twist cyclic phase alignment, OKLab color/stroke/opacity morphing along editable cubic Bézier spines (`Direct Select (A)`), `Replace Spine`, `Reverse Spine`, `Reverse Stack`, and `Expand Blend`.
  - `src/lib/vector/warpAndRepeat.ts` implements live **Radial / Grid / Mirror Repeaters** (`evaluateRepeatTransforms`, `expandRepeatNodeToGroup`), 15 Illustrator **Envelope Distort / Warp** presets (`Arc`, `Arch`, `Bulge`, `Flag`, `Wave`, `Fish`, `Rise`, `Twist`, `Shell`, `Inflate`, `Squeeze`, `Fisheye` + custom `Warp Mesh` cage) with exact cubic-Bézier refitting, and **Transform Each (`Alt+Shift+Ctrl+D`)** with 9-point anchor pivot and deterministic random jitter (`TransformEachPanel.tsx`).
  - `src/lib/vector/livePaint.ts` extends the planar arrangement engine to accept intersecting **open and closed** vector strokes with dangling-hair pruning and configurable gap tolerance (`0–24 px`), enabling 1-click **Live Paint Bucket** coloring of visually enclosed regions (`FillOptions.tsx` & `vectorAnnotators.ts`).
- **Milestone 1 / Phase 4B (Implemented — Auto-Adaptive Paired-Slot ToolRail, Selection-Adaptive Keys, First-Class Vector Tools, Tactile Gizmos, Scrub Join, Intertwine & Floating Image Trace):**
  - `src/lib/toolRegistry.ts` promotes `shape-builder`, `width`, `blend`, `mesh`, `live-paint`, and `intertwine` to first-class `ToolId`s with dedicated `ToolOptionsBar` strips (`VectorToolOptions.tsx`) and Fusion-style duotone icons (`StudioIcons.tsx`). Four fixed spatial paired slots (`M`: Marquee↔Shape Builder, `W`: Smart Select↔Blend, `O`: Dodge/Burn↔Width, `K`: 3D Light↔Live Paint) adapt cleanly to the selected layer's craft (`Auto | Photo | Vector` rail header toggle) with **zero vertical rail jumping** and **WYSIWYG single-key hotkeys** (`Settings > Keymap: Auto | Photoshop | Illustrator`), while `U` always stays Shape Tool and `Shift+M/W/U/K/B` trigger vector tools unconditionally everywhere.
  - Interactive **Click-A → Click-B Blend Tool** + direct spine drag, **on-canvas Live Repeat gizmos** (draggable radial radius/sweep, grid gaps, and rotatable mirror axis), **Scrub Join** (`pathJoin.ts`), non-destructive **Intertwine** (`intertwine.ts` with 1-click auto basket-weave, click/lasso flip, and inline SVG `<clipPath>` export), and non-blocking floating **`ImageTracePanel.tsx`** featuring Zhang-Suen **Centerline Stroke Tracing** (`traceCenterlinePaths`) and Brand Kit palette locking.
- **Milestone 2 / Phase 5 (Implemented — Pro Typography, Touch Type `Shift+T`, Symbols & 6-Mode Symbol Sprayer `Shift+S`, Multi-Artboards `Shift+O`):** Universal per-glyph `Touch Type` transforms on all text layers with zero-clipping bleed padding, MIT `opentype.js` exact `Create Outlines`, Type on Path, Area Type, `doc.vectorSymbols`, and batch multi-artboard GPU rendering & exports.
- **Milestone 3 / Phase 5B (Implemented — Interactive 1/2/3-Point Perspective Grid `Shift+P` & 6-Type Live Vector Graph Tools `J`):** Pure-TS 3×3 projective homography perspective planes with live vanishing-point gizmos & Draw-in-Perspective, plus 6-type spreadsheet/CSV live charts synced with Brand Kit.
- **Phase 6 (Planned — Select Same, Vector PDF 1.7 & 2D DXF / 3DLab Bridge):** Select by identical fill/stroke attributes, vector PDF content streams, and DXF interchange.

---

## 8. Non-Negotiable Invariants & Verification

1. **Zero Visual Drift:** `Absorb (Ctrl+G)`, `Promote (Ctrl+Shift+G)`, `Extract`, `Drag-In`, and `Reframe` must keep untouched sibling artboard coordinates invariant (`< 1e-6 px` for reframe/translate, `< 1.5 px` across rounded layer bounds).
2. **Globally Unique Node IDs:** Every node absorbed, pasted, or appended into a `VectorScene` passes through `ensureUniqueNodeIds` (no duplicate `'shape-path'` IDs).
3. **No Paid Calls / Zero External Runtime Server:** 100% of vector geometry, rendering, boolean ops, SVG/PDF/DXF codecs, and unit tests (`src/lib/__tests__/vector-core.test.ts`, `vector-groups.test.ts`, `toolrail-vector.test.ts`) run locally offline with zero network calls.
4. **Design System Discipline:** Zero purple/violet tokens in vector selection overlays or tree chrome; Burnished Copper (`#c4681e`) marks active pierced geometry and selection accents only.

---

## 9. Phase 5 (Milestone 2) — Pro Typography, Symbols & Multi-Artboard Desk

1. **Universal Touch Type (`Shift+T`), Type on a Path, Area Type & Exact `opentype.js` Outlines (`Ctrl+Shift+O`):**
   - `src/lib/vector/touchType.ts`: Computes deterministic per-character boxes, cumulative advance shifts, corner scale handles, and top lollipop rotation handles across **Point Text**, **Multi-Column Area Type**, and **Type on a Path** (arc-length sampled along cubic Béziers with `startOffsetPct`, `endOffsetPct`, `flipSide`, and `baselineShift`). Rendered identically across WebGL2/Canvas2D (`compositorCanvas2d.ts`) and inline SVG (`svgParser.ts`).
   - `src/lib/vector/fontOutlines.ts`: Loads ImageLab's bundled `@fontsource` `.woff` fonts lazily on demand plus local user-imported `.ttf/.otf/.woff` fonts (registered live via `FontFace`), converting any live text layer (including Touch Type matrices and curved path text) losslessly via quadratic-to-cubic degree elevation into editable per-glyph `VectorPathNode` contours preserving all counter-holes.
2. **Vector Symbols Library & 6-Mode Symbol Sprayer (`Shift+S`):**
   - `src/lib/vector/symbolEngine.ts` + `src/components/studio/SymbolsPanel.tsx`: Ships 6 Atelier starter symbols plus capture from any vector layer (`doc.vectorSymbols`, persisted in `.ilb`). All 6 continuous sprayer brush modes (`Spray`, `Shift`, `Size`, `Spin`, `Stain`, `Screen` + `Alt` reverse) sculpt linked `VectorSymbolSetSpec` instances, live master edits propagate automatically across every linked set, and `Break Link` detaches into ordinary editable vector geometry.
3. **Multi-Artboard Infinite Desk (`Shift+O`) & Export for Screens:**
   - `src/lib/artboards.ts` + `PRESENT_FRAG` multi-artboard GPU shader (`uArtboardCount`, `uArtboards[16]`) + `ExportDialog.tsx` (`artboards-zip`): Full backward-compatible multi-artboard frames on an infinite WebGL2 desk (`New`, `Duplicate`, `Move Artwork with Artboard`, `Alt+Drag` duplicate, 8-handle resize, `Row/Grid` auto-arrange) and batch multi-scale (`@1x/@2x/@3x`) PNG/WebP/SVG **Export for Screens (.zip)**.

---

## 10. Phase 5B (Milestone 3) — Interactive Perspective Grid & 6-Type Live Vector Graph Engine

1. **Interactive 1/2/3-Point Perspective Grid (`Shift+P`):**
   - `src/lib/vector/perspectiveGrid.ts` + `PerspectiveCubeWidget.tsx` + `vectorAnnotators.ts`: Solves exact 8-DOF 3×3 planar homographies (`H` & `H⁻¹`) for Left (`#c4681e` Copper), Right (`#3e6b58` Sage), and Floor (`#4f6b7d` Slate) planes across 1-point, 2-point, and 3-point vanishing-point setups (zero purple). Projects cubic Bézier curves via adaptive subdivision and exact 1/3–2/3 cubic refitting while retaining untouched `sourceScene` metadata for 1-click `Switch Plane`, `Release`, and `Expand`.
   - **Live Draw-in-Perspective:** Drawing with `Shape (U)` while a perspective plane is active snaps points to the foreshortened grid, renders a live projected trapezoid preview, and commits directly onto the selected plane. Vanishing points (`VP-L`, `VP-R`, `VP-V`), `Horizon`, `Ground`, and `Spine` height drag imperatively at 120 FPS; keys `1/2/3/4` switch active planes without touching undo history.
2. **6-Type Live Parametric Vector Graphs (`J` paired with Spot Heal):**
   - `src/lib/vector/graphEngine.ts` + `GraphDataPanel.tsx`: Completes the 5th adaptive paired slot (`J`: Spot Heal ↔ Vector Graph) and balances the Compose ToolRail to **20 even slots (10 symmetrical rows in 2-column mode)** across **30 canonical tools**.
   - Generates resolution-independent `VectorPathNode` + `VectorTextNode` scenes (with crisp inline SVG export and `.ilb` persistence) across **Column/Bar** (clustered/stacked, vertical/horizontal), **Line** (straight/Catmull-Rom smooth), **Area** (layered/stacked), **Pie/Donut** (exact multi-quadrant cubic arcs + exploded slice), **Radar** (spider-web), and **Scatter** (+ least-squares linear regression trendline). Includes non-blocking spreadsheet editing, Transpose, Excel/Sheets CSV/TSV paste, Brand Kit palette sync, and `Expand to Vectors`.
