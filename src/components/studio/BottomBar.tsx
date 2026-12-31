// Bottom Timeline & '/' Command Bar
// -----------------------------------
// Description: Two-row bottom bar with non-destructive op history strip and fuzzy '/' command bar + status readout.

import { ChevronDown, ChevronUp, Terminal } from 'lucide-react'
import { useMemo, useRef, useState, type RefObject } from 'react'
import {
	PALETTE_COMMANDS,
	buildDynamicLayerCommands,
	matchCommands,
	type PaletteCommand
} from '../../lib/commandPalette'
import { runEditorialPreflight } from '../../lib/editorial'
import { useT, useTr } from '../../lib/i18n'
import { formatUsd } from '../../lib/pricing'
import { formatShortcut } from '../../lib/shortcuts'
import { isDirectoryPickerSupported } from '../../lib/shootLibrary'
import { useShootStore } from '../../store/shootStore'
import { getActiveDocument, useStudioStore } from '../../store/studioStore'
import type { LayerFilterId } from '../../lib/filterCatalog'
import type { SelectionShape, ToolId } from '../../lib/types'
import { ProceduralTimelineBar } from './timeline/ProceduralTimelineBar'
import { getActiveCompositor } from './Viewport'

const MARQUEE_HINTS: Record<SelectionShape, string> = {
	rect: 'Drag Rect · Right-click rail for Ellipse · Shift Add / Alt Sub · Ctrl+Shift+I Invert · Ctrl+J Layer',
	ellipse:
		'Drag Ellipse · Right-click rail for Rect · Shift Add / Alt Sub · Ctrl+Shift+I Invert · Ctrl+J Layer',
	lasso: 'Freehand Lasso · Shift Add / Alt Sub · Ctrl+Shift+I Invert · Del Clear',
	'poly-lasso':
		'Click vertices or drag freehand · Shift 45° · Backspace undo · Enter/Dbl-Click close',
	'magnetic-lasso':
		'Trace near object contour (Sobel edge snap) · Click pins · Backspace undo · Enter/Dbl-Click close',
	'smart-object':
		'Click object (+) · Alt+Click exclude (−) · Drag box · Hover previews after first encode (Local $0)',
	'smart-brush':
		'Paint to grow edge-snapping selection · Alt subtract · [ / ] brush size · Refine Edges for hair',
	'smart-wand':
		'Click to select CIELAB ΔE region · Shift Add · Alt Sub · Adjust ΔE Tolerance above',
	'smart-range':
		'Click canvas to sample Color/Normal or set Luminosity/Depth slice above · Shift Add · Alt Sub',
	mask: '8-bit Alpha Selection · Refine Edges · Tint preview · Ctrl+Shift+I Invert · Ctrl+J Layer'
}

const TOOL_HINTS: Record<ToolId, string> = {
	select: 'Drag move · Corners resize (Shift aspect) · Top handle rotate · Double-click text',
	'direct-select':
		'Click anchor node (Shift multi-select) · Drag node or Bezier handles (Alt breaks corner) · Del remove node',
	marquee: MARQUEE_HINTS.rect,
	lasso: MARQUEE_HINTS.lasso,
	'smart-select': MARQUEE_HINTS['smart-object'],
	crop: 'Drag corners/edges to crop or expand · Drag inside to pan frame · Enter apply · Esc cancel',
	'pixel-pencil':
		'Pixel Pencil (N): Crisp integer 1px/2px strokes · Alt sample color · Right-drag or E erase · Mirror-X in bar',
	heal: 'Retouch (J): Spot Heal · Healing Brush (Alt+Click) · Remove · Patch · Shift+J cycle · [ / ] size',
	clone:
		'Clone Stamp (S): Alt+Click source · Alt+Shift+,/. rotate · Shift+S Symbol Sprayer · [ / ] size',
	'tone-brush':
		'Dodge / Burn / Sponge (O): Right-click rail to switch mode · Target Shadows / Midtones / Highlights · [ / ] size',
	hand: 'Drag to pan canvas · Scroll to zoom',
	zoom: 'Click zoom in · Alt+Click zoom out',
	paint:
		'Brush (B): Paint pixels (or Layer Mask when mask thumb focused) · X swap · D reset · [ / ] size',
	eraser:
		'Eraser (E): Erase raster alpha pixels (Shift+E toggles Non-Destructive Mask Eraser) · [ / ] size',
	fill: 'Drag gradient (Shift 45°) · Click Paint Bucket (Color or Pattern) · Shift+G cycle',
	pen: 'Pen (P): Click corner anchor · Drag Bezier handles (Alt cusp) · Click start to close · Enter finish open path',
	shape:
		'Drag to draw crisp vector shape (Shift locks square) · 2+ shapes unlock Pathfinder Booleans',
	'shape-builder':
		'Shape Builder (Shift+M): Drag across overlapping regions to merge · Alt+Click/Drag to erase',
	width:
		'Width Tool (Shift+W): Drag perpendicular to stroke to sculpt width · Alt = asymmetric side · Double-click removes stop',
	blend:
		'Blend Tool (W / Shift+B): Click 1st shape then 2nd shape to morph · Drag Blend Spine directly on canvas',
	mesh: 'Gradient Mesh (Shift+U): Click inside vector shape to split grid lines · Drag vertices & cubic tangents',
	'live-paint':
		'Live Paint (K / Shift+K): Hover & click any enclosed region between visible vector strokes to fill',
	intertwine:
		'Intertwine: Auto-weaves crossings over/under · Click or drag a lasso around any crossing to flip (Alt reverses)',
	text: 'Click anywhere on canvas to place live text · Ctrl+Shift+O Create Outlines',
	'touch-type':
		'Touch Type (Shift+T): Click any letter to move, scale corners, or drag top handle to rotate — text stays live',
	'symbol-sprayer':
		'Symbol Sprayer (Shift+S): Drag to Spray / Shift / Size / Spin / Stain / Screen linked symbols · Alt reverses',
	artboard:
		'Artboard Tool (Shift+O): Drag artboard to move (Alt+Drag duplicates) · Drag handles to resize · Drag desk for new',
	'perspective-grid':
		'Perspective Grid (Shift+P): Drag VP-L/R/V, Horizon, Ground or Spine · Keys 1/2/3/4 switch plane · Draw with Shape (U) straight in perspective',
	graph:
		'Vector Graph (J): Drag frame on canvas to insert live chart · Click existing chart to edit data, paste CSV/TSV, or Sync Brand Kit',
	light: '3D Light (K): Drag XY · Shift+drag or Alt+wheel Z height · Double-click add light',
	eyedropper: 'Click canvas to sample pixel HEX'
}

type Props = {
	commandInputRef: RefObject<HTMLInputElement | null>
}

export function BottomBar({ commandInputRef }: Props) {
	const tr = useTr()
	const t = useT()
	const activeDoc = useStudioStore((s) => getActiveDocument(s))
	const activeTool = useStudioStore((s) => s.activeTool)
	const penMode = useStudioStore((s) => s.penMode)
	const marqueeShape = useStudioStore((s) => s.marqueeShape)
	const layerEditTarget = useStudioStore((s) => s.layerEditTarget)
	const cursorPos = useStudioStore((s) => s.cursorPos)
	const zoom = useStudioStore((s) => s.zoom)
	const backend = useStudioStore((s) => s.compositorBackend)
	const settings = useStudioStore((s) => s.settings)
	const sessionSpendUsd = useStudioStore((s) => s.sessionSpendUsd)
	const eyedropperHex = useStudioStore((s) => s.eyedropperHex)
	const autosaveState = useStudioStore((s) => s.autosaveState)
	const timelineVisible = useStudioStore((s) => s.dockLayout.timelineVisible)
	const setTimelineVisible = useStudioStore((s) => s.setTimelineVisible)
	const toggleDockPanel = useStudioStore((s) => s.toggleDockPanel)
	const activateDockPanel = useStudioStore((s) => s.activateDockPanel)
	const captureSnapshot = useStudioStore((s) => s.captureSnapshot)
	const setTimelinePlaying = useStudioStore((s) => s.setTimelinePlaying)
	const setWipeEnabled = useStudioStore((s) => s.setWipeEnabled)
	const addTextLayer = useStudioStore((s) => s.addTextLayer)
	const requestFitView = useStudioStore((s) => s.requestFitView)
	const updateSettings = useStudioStore((s) => s.updateSettings)
	const initDemo = useStudioStore((s) => s.initDemo)
	const setExportOpen = useStudioStore((s) => s.setExportOpen)
	const setSettingsOpen = useStudioStore((s) => s.setSettingsOpen)
	const setNewDocOpen = useStudioStore((s) => s.setNewDocOpen)
	const setCropDialogOpen = useStudioStore((s) => s.setCropDialogOpen)
	const setPatternDialogOpen = useStudioStore((s) => s.setPatternDialogOpen)
	const setProceduralDialogOpen = useStudioStore((s) => s.setProceduralDialogOpen)
	const setCanvasWrapMode = useStudioStore((s) => s.setCanvasWrapMode)
	const savePatternFromActiveLayer = useStudioStore((s) => s.savePatternFromActiveLayer)
	const offsetActiveLayer50 = useStudioStore((s) => s.offsetActiveLayer50)
	const setScopesOpen = useStudioStore((s) => s.setScopesOpen)
	const setShortcutsOpen = useStudioStore((s) => s.setShortcutsOpen)
	const setActiveTool = useStudioStore((s) => s.setActiveTool)
	const selectLayer = useStudioStore((s) => s.selectLayer)
	const applyLightingPreset = useStudioStore((s) => s.applyLightingPreset)
	const generatePbrMap = useStudioStore((s) => s.generatePbrMap)
	const executeAiAction = useStudioStore((s) => s.executeAiAction)
	const openFolderWithPicker = useShootStore((s) => s.openFolderWithPicker)

	const [query, setQuery] = useState('')
	const [openList, setOpenList] = useState(false)
	const [activeIdx, setActiveIdx] = useState(0)
	const footerRef = useRef<HTMLElement>(null)

	const dynamicLayerCommands = buildDynamicLayerCommands(activeDoc.layers)
	const matches = openList
		? matchCommands(query, PALETTE_COMMANDS, dynamicLayerCommands, settings.locale)
		: []
	const preflight = useMemo(() => runEditorialPreflight(activeDoc), [activeDoc])

	const runCommand = (cmd: PaletteCommand) => {
		setQuery('')
		setOpenList(false)
		setActiveIdx(0)
		if (cmd.id.startsWith('select-layer:') && cmd.payload) {
			selectLayer(cmd.payload)
			return
		}
		if (cmd.id.startsWith('tool:') && cmd.payload) {
			setActiveTool(cmd.payload as ToolId)
			return
		}
		if (cmd.id.startsWith('preset:') && cmd.payload) {
			applyLightingPreset(cmd.payload as 'studio' | 'golden' | 'cyber' | 'noir' | 'flat')
			return
		}
		if (cmd.id === 'filter-gallery') {
			useStudioStore.getState().setFilterGalleryOpen(true)
			return
		}
		if (cmd.id.startsWith('filter:') && cmd.payload) {
			const st = useStudioStore.getState()
			const targetId =
				activeDoc.selectedLayerId ?? activeDoc.layers[activeDoc.layers.length - 1]?.id
			if (targetId) {
				st.addLayerFilter(targetId, cmd.payload as LayerFilterId)
				st.activateDockPanel('layer')
				st.setActiveOpCard('filters')
			}
			return
		}
		switch (cmd.id) {
			case 'ai-delight':
				if (activeDoc.selectedLayerId) {
					void generatePbrMap(activeDoc.selectedLayerId, 'albedo', '1K')
				}
				break
			case 'new-project':
				setNewDocOpen(true)
				break
			case 'project-library':
				useStudioStore.getState().setProjectLibraryOpen(true)
				break
			case 'open-shoot':
				if (isDirectoryPickerSupported()) {
					void openFolderWithPicker()
				} else {
					const fallbackInput = document.getElementById(
						'appbar-open-folder'
					) as HTMLInputElement | null
					fallbackInput?.click()
				}
				break
			case 'crop-resize':
				setCropDialogOpen(true)
				break
			case 'pattern-maker':
				setPatternDialogOpen(true)
				break
			case 'open-procedural':
				setProceduralDialogOpen(true)
				break
			case 'define-pattern-layer':
				void savePatternFromActiveLayer()
				break
			case 'toggle-wrap-grid': {
				const curWrap = useStudioStore.getState().canvasWrapMode
				setCanvasWrapMode(curWrap === 'off' ? 'grid' : 'off')
				break
			}
			case 'offset-50':
				void offsetActiveLayer50()
				break
			case 'toggle-outline-view':
				useStudioStore.getState().toggleOutlineView()
				break
			case 'toggle-pixel-preview':
				useStudioStore.getState().togglePixelPreview()
				break
			case 'toggle-scopes':
				setScopesOpen(!useStudioStore.getState().scopesOpen)
				break
			case 'toggle-history-panel':
				toggleDockPanel('history')
				break
			case 'capture-snapshot':
				captureSnapshot()
				break
			case 'toggle-procedural-timeline':
				setTimelineVisible(!timelineVisible)
				break
			case 'play-build-replay':
				if (!timelineVisible) setTimelineVisible(true)
				setTimelinePlaying(!useStudioStore.getState().timelinePlaying)
				break
			case 'shortcuts':
				setShortcutsOpen(true)
				break
			case 'explode':
			case 'normals':
			case 'depth':
			case 'cutout':
				void executeAiAction({
					action: cmd.id,
					prompt: cmd.id === 'explode' ? 'Decompose into background and foreground layers' : '',
					resolution: settings.defaultResolution,
					aspectRatio: activeDoc.aspectRatio,
					transparent: true,
					effort: settings.defaultEffort,
					webSearch: false,
					continueConversation: false,
					bytePreserveMask: true,
					layerCount: 3
				})
				break
			case 'upscale-4k':
				void executeAiAction({
					action: 'upscale',
					prompt: '',
					resolution: '4K',
					aspectRatio: activeDoc.aspectRatio,
					transparent: false,
					effort: 'minimal',
					webSearch: false,
					continueConversation: false,
					bytePreserveMask: false
				})
				break
			case 'select-subject': {
				const st = useStudioStore.getState()
				st.setActiveTool('smart-select')
				void st.selectSubjectLocal(getActiveCompositor())
				break
			}
			case 'smart-object':
			case 'smart-wand':
			case 'smart-brush': {
				const st = useStudioStore.getState()
				st.setSmartSelectKind(cmd.id)
				st.setActiveTool('smart-select')
				break
			}
			case 'add-ai-guide': {
				const st = useStudioStore.getState()
				st.addAiGuideLayer()
				st.setActiveTool('paint')
				break
			}
			case 'refine-selection':
				void useStudioStore.getState().refineActiveSelectionEdges(getActiveCompositor())
				break
			case 'magic-remove':
				void useStudioStore.getState().runMagicObjectRemoval(getActiveCompositor())
				break
			case 'content-aware-fill':
				useStudioStore.getState().setContentAwareFillDialogOpen(true)
				break
			case 'frequency-separation':
				useStudioStore.getState().setFrequencySeparationDialogOpen(true)
				break
			case 'toggle-visualize-spots': {
				const st = useStudioStore.getState()
				st.setRetouchOptions({ visualizeSpots: { enabled: !st.visualizeSpots.enabled } })
				break
			}
			case 'invert-selection':
				void useStudioStore.getState().invertActiveSelection()
				break
			case 'relight': {
				const st = useStudioStore.getState()
				st.setActiveTool('light')
				st.setInspectorTab('relight')
				st.setRightPanelOpen(true)
				break
			}
			case 'wipe':
				setWipeEnabled(!useStudioStore.getState().wipeEnabled)
				break
			case 'add-text':
				addTextLayer('IMAGELAB')
				break
			case 'tool-gradient': {
				const st = useStudioStore.getState()
				if (st.fillToolMode === 'bucket') st.setFillOptions({ mode: 'linear' })
				st.setActiveTool('fill')
				break
			}
			case 'tool-bucket': {
				const st = useStudioStore.getState()
				st.setFillOptions({ mode: 'bucket' })
				st.setActiveTool('fill')
				break
			}
			case 'fit-view':
				requestFitView()
				break
			case 'toggle-theme':
				updateSettings({ colorScheme: settings.colorScheme === 'dark' ? 'light' : 'dark' })
				break
			case 'demo-mug':
				void initDemo('mug')
				break
			case 'demo-sol':
				void initDemo('sol')
				break
			case 'demo-neon':
				void initDemo('neon')
				break
			case 'demo-sticker':
				void initDemo('sticker')
				break
			case 'export':
				setExportOpen(true)
				break
			case 'settings':
				setSettingsOpen(true)
				break
		}
	}

	return (
		<footer
			ref={footerRef}
			className="bg-toolbar border-border-subtle relative flex shrink-0 flex-col border-t text-[11px] select-none"
		>
			{/* Row 1: Fusion 360 Procedural Feature Timeline (collapsible for extra canvas height) */}
			{timelineVisible && <ProceduralTimelineBar />}

			{/* Row 2: '/' Fuzzy Command Bar + Status Strip */}
			<div className="relative flex h-8 items-center justify-between gap-3 px-2">
				<div className="relative flex min-w-0 flex-1 items-center gap-1.5">
					<button
						type="button"
						onClick={() => setTimelineVisible(!timelineVisible)}
						aria-pressed={timelineVisible}
						title={timelineVisible ? t('timelineHideBar') : t('timelineShowBar')}
						aria-label={timelineVisible ? t('timelineHideBar') : t('timelineShowBar')}
						className="hover:bg-hover text-ink-muted hover:text-ink flex h-5 w-5 shrink-0 items-center justify-center rounded"
					>
						{timelineVisible ? (
							<ChevronDown className="h-3 w-3" aria-hidden="true" />
						) : (
							<ChevronUp className="h-3 w-3" aria-hidden="true" />
						)}
					</button>
					<Terminal className="text-ink-muted h-3.5 w-3.5 shrink-0" aria-hidden="true" />
					<input
						ref={commandInputRef}
						id="imagelab-command-input"
						type="text"
						role="combobox"
						aria-label={t('commandPlaceholder')}
						aria-autocomplete="list"
						aria-expanded={openList && matches.length > 0}
						aria-controls="imagelab-command-listbox"
						aria-activedescendant={
							openList && matches[activeIdx] ? `cmd-opt-${matches[activeIdx]!.id}` : undefined
						}
						name="imagelab-command-bar"
						autoComplete="off"
						spellCheck={false}
						value={query}
						placeholder={t('commandPlaceholder')}
						onFocus={() => {
							setOpenList(true)
							setActiveIdx(0)
						}}
						onBlur={() => setTimeout(() => setOpenList(false), 150)}
						onChange={(e) => {
							setQuery(e.target.value)
							setOpenList(true)
							setActiveIdx(0)
						}}
						onKeyDown={(e) => {
							if (e.key === 'ArrowDown' && matches.length > 0) {
								e.preventDefault()
								setActiveIdx((idx) => (idx + 1) % matches.length)
							} else if (e.key === 'ArrowUp' && matches.length > 0) {
								e.preventDefault()
								setActiveIdx((idx) => (idx - 1 + matches.length) % matches.length)
							} else if (e.key === 'Enter' && matches.length > 0) {
								e.preventDefault()
								const chosen = matches[Math.min(activeIdx, matches.length - 1)]
								if (chosen) runCommand(chosen)
							} else if (e.key === 'Escape') {
								setOpenList(false)
								e.currentTarget.blur()
							}
						}}
						className="bg-surface border-border-subtle w-full max-w-md rounded border px-2 py-0.5 text-xs"
					/>

					{openList && matches.length > 0 && (
						<div
							id="imagelab-command-listbox"
							role="listbox"
							aria-label={t('commandPlaceholder')}
							className="floating-panel absolute bottom-8 left-5 z-40 max-h-60 w-96 overflow-y-auto p-1"
						>
							{matches.map((cmd, idx) => (
								<button
									key={cmd.id}
									id={`cmd-opt-${cmd.id}`}
									type="button"
									role="option"
									aria-selected={idx === activeIdx}
									onMouseDown={(e) => {
										e.preventDefault()
										runCommand(cmd)
									}}
									className={`flex w-full items-center justify-between gap-2 rounded px-2 py-1 text-left text-xs ${
										idx === activeIdx ? 'bg-accent-soft text-accent font-medium' : 'hover:bg-hover'
									}`}
								>
									<span className="truncate">{tr(cmd.label)}</span>
									<span className="flex shrink-0 items-center gap-1.5">
										<span className="text-ink-faint text-[9.5px] uppercase">
											{tr(cmd.category)}
										</span>
										{cmd.shortcut && (
											<kbd className="text-ink-faint font-mono text-[10px]">
												{formatShortcut(cmd.shortcut)}
											</kbd>
										)}
									</span>
								</button>
							))}
						</div>
					)}
				</div>

				{/* Contextual Tool Hint */}
				<span className="text-ink-faint hidden truncate text-[11px] xl:inline">
					{formatShortcut(
						(() => {
							if (
								layerEditTarget === 'mask' &&
								activeDoc.layers.some((l) => l.id === activeDoc.selectedLayerId && l.maskDataUrl)
							) {
								return t('hintMaskEdit')
							}
							if (activeTool === 'light') return t('hintLightTool')
							if (activeTool === 'select') return t('hintSelectTool')
							if (activeTool === 'paint') return t('hintPaintTool')
							if (activeTool === 'pen' && penMode === 'join') return t('hintJoinTool')
							if (activeTool === 'pen' && penMode === 'scissors') {
								return 'Scissors: Click any anchor or path segment to split open'
							}
							if (activeTool === 'pen' && penMode === 'knife') {
								return 'Knife: Drag freehand across closed shapes to slice cleanly'
							}
							if (activeTool === 'pen' && penMode === 'path-eraser') {
								return 'Path Eraser: Scrub along any segment to erase it cleanly'
							}
							if (
								activeTool === 'marquee' ||
								activeTool === 'lasso' ||
								activeTool === 'smart-select'
							) {
								return MARQUEE_HINTS[marqueeShape]
							}
							return TOOL_HINTS[activeTool]
						})()
					)}
				</span>

				{/* Status Strip */}
				<div className="font-mono-num text-ink-muted flex shrink-0 items-center gap-3">
					<button
						type="button"
						onClick={() => activateDockPanel('preflight')}
						title={tr('Print Preflight · {err} errors, {warn} warnings', {
							err: preflight.errorCount,
							warn: preflight.warningCount
						})}
						aria-label={tr('Print Preflight: {err} errors, {warn} warnings', {
							err: preflight.errorCount,
							warn: preflight.warningCount
						})}
						className={`hover:bg-hover flex items-center gap-1.5 rounded px-1.5 py-0.5 text-[10.5px] transition-colors ${
							preflight.errorCount > 0
								? 'bg-danger/12 text-danger font-semibold'
								: preflight.warningCount > 0
									? 'bg-accent-soft text-accent-ink font-medium'
									: 'text-ink-muted'
						}`}
					>
						<span
							className={`inline-block h-1.5 w-1.5 rounded-full ${
								preflight.errorCount > 0
									? 'bg-danger'
									: preflight.warningCount > 0
										? 'bg-accent'
										: 'bg-[#2f7d4d]'
							}`}
						/>
						<span>
							{preflight.errorCount > 0
								? `${preflight.errorCount} ${tr('err')}${preflight.warningCount > 0 ? ` · ${preflight.warningCount}w` : ''}`
								: preflight.warningCount > 0
									? `${preflight.warningCount} ${tr('warn')}`
									: tr('0 err')}
						</span>
					</button>
					{eyedropperHex && (
						<span className="flex items-center gap-1">
							<span
								className="border-border-strong inline-block h-2.5 w-2.5 rounded-sm border"
								style={{ backgroundColor: eyedropperHex }}
							/>
							{eyedropperHex}
						</span>
					)}
					<span>
						{cursorPos.x}, {cursorPos.y} px
					</span>
					<span>
						{activeDoc.width}×{activeDoc.height}
					</span>
					<span>{Math.round(zoom * 100)}%</span>
					{autosaveState.status === 'saving' && (
						<span className="text-ink-faint">{t('autosaveSaving')}</span>
					)}
					{autosaveState.status === 'saved' && autosaveState.savedAt && (
						<span
							className="text-ink-muted flex items-center gap-1"
							title={new Date(autosaveState.savedAt).toLocaleString()}
						>
							<span className="bg-accent inline-block h-1.5 w-1.5 rounded-full" />
							<span>
								{t('autosaveSaved')}{' '}
								{new Date(autosaveState.savedAt).toLocaleTimeString([], {
									hour: '2-digit',
									minute: '2-digit'
								})}
							</span>
						</span>
					)}
					{autosaveState.status === 'error' && (
						<span className="text-danger" title={autosaveState.error}>
							{t('autosaveError')}
						</span>
					)}
					<span className="text-ink-muted uppercase">{backend}</span>
					<span className="uppercase">{settings.provider}</span>
					<span>{formatUsd(sessionSpendUsd)}</span>
				</div>
			</div>
		</footer>
	)
}
