---
name: studio-ui-shell
description: >-
  Guides ImageLab's Astro + React 19 desktop studio chrome, Browser + Tauri v2
  runtime abstraction, native dialog/popover/toolbar accessibility, Fusion 360
  timeline & duotone icons, light-dark() theming, typed i18n, and .imagelab ZIP
  Web Worker persistence.
---

# Studio UI Shell Skill

## 1. Chrome, Viewport & Error Recovery

- Mount `<StudioRoot client:only="react" />` full-window (`devToolbar: { enabled: false }`), wrapping `<StudioShell />` in `StudioErrorBoundary.tsx` (reload + safe workspace reset).
- Pointer drags on canvas (pan, zoom, layer move/marquee/multi-drag, 3D light gizmo in `light` tool OR `relight` mode OR `Relight 3D` inspector tab, mask brush/eraser, split wipe) update `draftRef` and call `compositor.requestRender()` — zero per-frame React state writes.
- Support `\` hold-to-compare unlit view (`compareUnlit`), `Ctrl+V` clipboard image paste, `Ctrl+Shift+C` composited PNG clipboard copy, and drag-and-drop `.imagelab` / image import.

## 2. Browser + Tauri v2 Dual-Target Architecture (`src/lib/platform.ts`)

- Isolate all desktop IPC (`invokeTauri`, `saveBinaryFile`, `openBinaryFilesNative`, `takeTauriStartupFiles`) and clipboard/storage helpers in `src/lib/platform.ts` (never reference `window` at top-level for SSR safety).
- `src-tauri/` (`Cargo.toml`, `tauri.conf.json`, `src/lib.rs`) packages the exact static `dist/` bundle with native OS Save/Open dialogs and `.imagelab` file associations.
- Keep `Caddyfile` and `src-tauri/tauri.conf.json` CSP headers in sync (`default-src 'self'`, `worker-src 'self' blob:`, `connect-src 'self' https://openrouter.ai https://generativelanguage.googleapis.com`).

## 3. Modern Web Platform Primitives & Accessibility

- **Modals:** Native `<dialog closedby="any">` via `showModal()` (`useNativeDialog.ts`). Never add `role="dialog"` or `aria-modal`, never set `display` on bare `dialog`. For full-height split dialogs (like `ExportDialog`), use `dialog[open].ds-dialog-shell` (`display: flex; flex-direction: column; height: min(84dvh, 620px); max-height: 88dvh;`) with `min-h-0 flex-1` body columns so footers never clip on short viewports.
- **Zero Gratuitous Explainer Copy:** Keep dialogs, tabs, and inspectors free of unsolicited prose paragraphs or explanatory cards — use terse technical labels and put optional hints in `title` tooltips only.
- **Toolbars & Layer Menus:** `role="toolbar"`, `role="group"`, `role="separator"`, `aria-pressed` on mode/toggle controls, `focusgroup` + `useToolbarRoving` fallback. Layer rows support `tabIndex={0}`, `Shift+F10` / `ContextMenu`, and an explicit `⋯` (`MoreHorizontal`) menu button.
- **Fusion 360 Parametric Timeline & Icons (`StudioIcons.tsx`, `BottomBar.tsx`):** Compact `26×24` feature tiles + rollback pin + floating `.ds-tooltip` + micro-transport controls + active feature badge.

## 4. Persistence, BYOK & i18n

- `.imagelab` ZIP archives (`fflate` + SHA-256) run off the main thread via `containerWorker.ts` / `containerClient.ts` (falling back seamlessly in Node tests).
- Workspace autosave uses IndexedDB v2 (`workspacePersistence.ts` + `localFiles.ts`) with asset deduplication; `Settings` supports `keyStorageMode: 'local' | 'session'` and `wipeApiKeys()`.
- `src/lib/i18n/fr.ts` is strictly typed as `Record<keyof typeof en, string>`.

## 5. Learned UI Density, Overflow & Modularity Gates (Pass-1 Mandatory)

- **Progressive Disclosure by Default:** Never dump a flat wall of > 6–8 sliders into an inspector tab, filter card, or RAW panel on Pass 1. Surface primary controls upfront and tuck secondary controls under collapsible `More options` / accordion sections with a subtle Burnished Copper modified dot (`bg-accent`).
- **256px / 288px Zero-Overflow Rule:** Every inspector card and `FloatingOpCard` must set `min-w-0 overflow-x-hidden`. Only render horizontal `.ds-segmented` pills when `options.length <= 2 && totalChars <= 16`; for 3+ options or longer labels, render `.ds-select` (`min-w-0 flex-1`).
- **Portals vs. Top-Layer Dialogs:** Render custom dropdown popovers inside `overflow-hidden` docks via `createPortal(..., document.body)` with viewport clamping and live hover preview (`BlendModePicker.tsx`). Inside top-layer `<dialog>` modals (`FilterGalleryDialog`), use native `<select>` with `<optgroup>` so menus never render behind the modal top layer.
- **Monolith Guard:** Do not keep growing `Viewport.tsx`, `compositor.ts`, or `studioStore.ts` inline; extract new pure logic into `src/lib/` (unit-tested in Node) and new UI/pointer modules into focused sibling files.

## 6. Low Cognitive Load & Progressive Teaching (`forkthe.world`)

- _Simple enough to learn naturally, yet deep enough to teach:_ Keep hands flowing between keyboard and mouse with zero condescending chrome. Let progressive discovery—adaptive cursors, hover readouts, live tooltips with hotkeys, and parametric history tiles—quietly sharpen the maker's craft on every session.
- **Zero-Barrier Creation:** Every local studio tool works immediately at launch with zero accounts, zero paywalls, and instant non-destructive undo/rollback.
- **Blender-Style Workspace-Mode Pattern:** Share one unified scene graph and history timeline across modes (`compose`, `generate`, `relight`, `inspect`), scoping `ActionBar` and `InspectorPanel` controls to the active mode while honoring industry-standard shortcuts and muscle memory so deep capabilities stay uncluttered.
