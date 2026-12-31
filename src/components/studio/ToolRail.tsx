// Vertical ToolRail (Multi-Workflow & StudioLink Persona Aware)
// -------------------------------------------------------------
// Description: Accessible vertical toolbar driven by toolRegistry.ts per active Workflow Persona,
// with roving focus, dynamic active-variant icon badges, Photoshop-style right-click / long-press
// sub-tool flyout menus, and pinned bottom Foreground/Background swatches (X / D) + Rubylith (Q).

import {
	ArrowLeftRight,
	ChevronDown,
	ChevronsLeft,
	ChevronsRight,
	ChevronUp,
	Eye,
	RotateCcw
} from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useT, useTr } from '../../lib/i18n'
import { normalizeSelectedIds } from '../../lib/layerSelection'
import {
	getToolGroupsForWorkflow,
	PAIRED_TOOL_SLOTS,
	resolveEffectiveCraft,
	resolveRailSlotTool,
	TOOL_DEFINITIONS
} from '../../lib/toolRegistry'
import type { RailCraftMode, ToolId } from '../../lib/types'
import { getActiveDocument, useStudioStore } from '../../store/studioStore'
import { MarqueeShapeIcon, ToolIcon, ToolSubIcon } from './StudioIcons'
import {
	buildToolFlyoutOptions,
	clampFlyoutTop,
	FILL_MODES,
	HEAL_MODES,
	LASSO_KINDS,
	MARQUEE_KINDS,
	SMART_SELECT_KINDS,
	TONE_BRUSH_MODES
} from './toolVariants'
import { useToolbarRoving } from './useToolbarRoving'
import { getActiveCompositor, stepActiveViewportZoom } from './Viewport'

const RAIL_COLS_STORAGE_KEY = 'imagelab.toolRailCols'

function readStoredRailCols(): 1 | 2 | null {
	if (typeof window === 'undefined') return null
	try {
		const raw = window.localStorage.getItem(RAIL_COLS_STORAGE_KEY)
		if (raw === '1') return 1
		if (raw === '2') return 2
	} catch {
		// Ignore storage access restrictions
	}
	return null
}

export function ToolRail() {
	const tr = useTr()
	const t = useT()
	const asideRef = useRef<HTMLElement>(null)
	const railRef = useRef<HTMLDivElement>(null)
	const flyoutRef = useRef<HTMLDivElement>(null)
	const holdTimerRef = useRef<number | null>(null)
	const holdStartRef = useRef<{ x: number; y: number } | null>(null)
	const suppressClickRef = useRef(false)
	const [userCols, setUserCols] = useState<1 | 2 | null>(() => readStoredRailCols())
	const [autoTwoCols, setAutoTwoCols] = useState(false)
	const [scrollState, setScrollState] = useState({ canUp: false, canDown: false })
	const twoCols = userCols !== null ? userCols === 2 : autoTwoCols
	useToolbarRoving(railRef, { allow2D: twoCols })

	const workspaceMode = useStudioStore((s) => s.workspaceMode)
	const activeTool = useStudioStore((s) => s.activeTool)
	const marqueeKind = useStudioStore((s) => s.marqueeKind)
	const lassoKind = useStudioStore((s) => s.lassoKind)
	const smartSelectKind = useStudioStore((s) => s.smartSelectKind)
	const cropAspect = useStudioStore((s) => s.cropAspect)
	const brushPreset = useStudioStore((s) => s.brushPreset)
	const brushTargetMode = useStudioStore((s) => s.brushTargetMode)
	const eraserMode = useStudioStore((s) => s.eraserMode)
	const penMode = useStudioStore((s) => s.penMode)
	const fillToolMode = useStudioStore((s) => s.fillToolMode)
	const pixelPencilSize = useStudioStore((s) => s.pixelPencilSize)
	const pixelMirrorX = useStudioStore((s) => s.pixelMirrorX)
	const healMode = useStudioStore((s) => s.healMode)
	const toneBrushMode = useStudioStore((s) => s.toneBrushMode)
	const shapeKind = useStudioStore((s) => s.shapeKind)
	const shapeFill = useStudioStore((s) => s.shapeFill)
	const shapeStroke = useStudioStore((s) => s.shapeStroke)
	const brushColor = useStudioStore((s) => s.brushColor)
	const brushSecondaryColor = useStudioStore((s) => s.brushSecondaryColor)
	const maskBrushColor = useStudioStore((s) => s.maskBrushColor)
	const maskBrushSecondaryColor = useStudioStore((s) => s.maskBrushSecondaryColor)
	const layerEditTarget = useStudioStore((s) => s.layerEditTarget)
	const maskRubylithOverlay = useStudioStore((s) => s.maskRubylithOverlay)
	const selectedLightId = useStudioStore((s) => s.selectedLightId)
	const eyedropperHex = useStudioStore((s) => s.eyedropperHex)
	const rawSelectedIds = useStudioStore((s) => s.selectedLayerIds)
	const railCraftOverride = useStudioStore((s) => s.railCraftOverride)
	const activeDoc = useStudioStore((s) => getActiveDocument(s))

	const setActiveTool = useStudioStore((s) => s.setActiveTool)
	const setRailCraftOverride = useStudioStore((s) => s.setRailCraftOverride)
	const setRecolorDialogOpen = useStudioStore((s) => s.setRecolorDialogOpen)
	const setImageTracePanelOpen = useStudioStore((s) => s.setImageTracePanelOpen)
	const setSymbolsPanelOpen = useStudioStore((s) => s.setSymbolsPanelOpen)
	const symbolSprayerMode = useStudioStore((s) => s.symbolSprayerMode)
	const setSymbolSprayerOptions = useStudioStore((s) => s.setSymbolSprayerOptions)
	const activeGraphKind = useStudioStore((s) => s.activeGraphKind)
	const setActiveGraphKind = useStudioStore((s) => s.setActiveGraphKind)
	const setGraphDataPanelOpen = useStudioStore((s) => s.setGraphDataPanelOpen)
	const togglePerspectiveGrid = useStudioStore((s) => s.togglePerspectiveGrid)
	const setPerspectiveGridMode = useStudioStore((s) => s.setPerspectiveGridMode)
	const createTextLayerOutlines = useStudioStore((s) => s.createTextLayerOutlines)
	const attachSelectedShapeAsTextPath = useStudioStore((s) => s.attachSelectedShapeAsTextPath)
	const makeVectorIntertwine = useStudioStore((s) => s.makeVectorIntertwine)
	const setInspectorTab = useStudioStore((s) => s.setInspectorTab)
	const activateDockPanel = useStudioStore((s) => s.activateDockPanel)
	const setMarqueeKind = useStudioStore((s) => s.setMarqueeKind)
	const setLassoKind = useStudioStore((s) => s.setLassoKind)
	const setSmartSelectKind = useStudioStore((s) => s.setSmartSelectKind)
	const selectSubjectLocal = useStudioStore((s) => s.selectSubjectLocal)
	const setCropAspect = useStudioStore((s) => s.setCropAspect)
	const trimCropToVisible = useStudioStore((s) => s.trimCropToVisible)
	const setBrush = useStudioStore((s) => s.setBrush)
	const setBrushTargetMode = useStudioStore((s) => s.setBrushTargetMode)
	const setEraserMode = useStudioStore((s) => s.setEraserMode)
	const setPenMode = useStudioStore((s) => s.setPenMode)
	const swapBrushColors = useStudioStore((s) => s.swapBrushColors)
	const resetBrushColors = useStudioStore((s) => s.resetBrushColors)
	const toggleMaskRubylithOverlay = useStudioStore((s) => s.toggleMaskRubylithOverlay)
	const addLayerMask = useStudioStore((s) => s.addLayerMask)
	const setFillOptions = useStudioStore((s) => s.setFillOptions)
	const setPixelPencilOptions = useStudioStore((s) => s.setPixelPencilOptions)
	const setRetouchOptions = useStudioStore((s) => s.setRetouchOptions)
	const setShapeOptions = useStudioStore((s) => s.setShapeOptions)
	const recolorSelectedVectorTargets = useStudioStore((s) => s.recolorSelectedVectorTargets)
	const convertLayerShapeToPath = useStudioStore((s) => s.convertLayerShapeToPath)
	const applyVectorBoolean = useStudioStore((s) => s.applyVectorBoolean)
	const setProceduralDialogOpen = useStudioStore((s) => s.setProceduralDialogOpen)
	const setPatternDialogOpen = useStudioStore((s) => s.setPatternDialogOpen)
	const invertLayerMask = useStudioStore((s) => s.invertLayerMask)
	const addAiGuideLayer = useStudioStore((s) => s.addAiGuideLayer)
	const centerLayer = useStudioStore((s) => s.centerLayer)
	const fitLayerToCanvas = useStudioStore((s) => s.fitLayerToCanvas)
	const setCropDialogOpen = useStudioStore((s) => s.setCropDialogOpen)
	const requestFitView = useStudioStore((s) => s.requestFitView)
	const addTextLayer = useStudioStore((s) => s.addTextLayer)
	const updateLight = useStudioStore((s) => s.updateLight)
	const addLight = useStudioStore((s) => s.addLight)
	const showToast = useStudioStore((s) => s.showToast)

	const [flyout, setFlyout] = useState<{ tool: ToolId; top: number; left: number } | null>(null)

	const syncRailScrollAndAutoCols = useCallback(() => {
		const rail = railRef.current
		const aside = asideRef.current
		if (!rail || !aside) return
		if (userCols === null) {
			const availH = aside.clientHeight - 92
			setAutoTwoCols(availH > 0 && availH < 580)
		}
		const canUp = rail.scrollTop > 2
		const canDown = rail.scrollTop + rail.clientHeight < rail.scrollHeight - 2
		setScrollState((prev) =>
			prev.canUp === canUp && prev.canDown === canDown ? prev : { canUp, canDown }
		)
	}, [userCols])

	useEffect(() => {
		syncRailScrollAndAutoCols()
		const aside = asideRef.current
		const rail = railRef.current
		if (!aside || !rail) return
		const ro =
			typeof ResizeObserver !== 'undefined' ? new ResizeObserver(syncRailScrollAndAutoCols) : null
		ro?.observe(aside)
		ro?.observe(rail)
		window.addEventListener('resize', syncRailScrollAndAutoCols)
		return () => {
			ro?.disconnect()
			window.removeEventListener('resize', syncRailScrollAndAutoCols)
		}
	}, [syncRailScrollAndAutoCols, twoCols, workspaceMode])

	const toggleRailCols = () => {
		const next: 1 | 2 = twoCols ? 1 : 2
		setUserCols(next)
		try {
			window.localStorage.setItem(RAIL_COLS_STORAGE_KEY, String(next))
		} catch {
			// Ignore storage errors
		}
		setFlyout(null)
	}

	const nudgeRailScroll = (deltaY: number) => {
		railRef.current?.scrollBy({ top: deltaY, behavior: 'smooth' })
	}

	const clearHoldTimer = () => {
		if (holdTimerRef.current !== null) {
			window.clearTimeout(holdTimerRef.current)
			holdTimerRef.current = null
		}
		holdStartRef.current = null
	}

	useEffect(() => clearHoldTimer, [])

	useEffect(() => {
		if (!flyout) return
		const onPointerDown = (e: PointerEvent) => {
			if (flyoutRef.current && !flyoutRef.current.contains(e.target as Node)) {
				setFlyout(null)
			}
		}
		const onKeyDown = (e: KeyboardEvent) => {
			if (e.key === 'Escape') {
				e.stopPropagation()
				setFlyout(null)
			}
		}
		window.addEventListener('pointerdown', onPointerDown, true)
		window.addEventListener('keydown', onKeyDown, true)
		return () => {
			window.removeEventListener('pointerdown', onPointerDown, true)
			window.removeEventListener('keydown', onKeyDown, true)
		}
	}, [flyout])

	const selectTool = (tool: ToolId) => {
		setActiveTool(tool)
		if (tool === 'text') setInspectorTab('layer')
		else if (tool === 'light') setInspectorTab('relight')
	}

	const selectedIds = normalizeSelectedIds(
		activeDoc.layers.map((l) => l.id),
		rawSelectedIds,
		activeDoc.selectedLayerId
	)
	const selectedLayer = activeDoc.layers.find((l) => l.id === activeDoc.selectedLayerId)
	const selectedLight =
		activeDoc.relight.lights.find((l) => l.id === selectedLightId) ?? activeDoc.relight.lights[0]
	const vectorSelectedCount = selectedIds.filter((id) => {
		const l = activeDoc.layers.find((item) => item.id === id)
		return Boolean(l?.kind === 'svg' && l.shapeSpec)
	}).length

	const isMaskContext = Boolean(layerEditTarget === 'mask' && selectedLayer?.maskDataUrl)
	const isVectorColorContext = activeTool === 'shape' || activeTool === 'pen'
	const fgSwatchHex = isMaskContext ? maskBrushColor : isVectorColorContext ? shapeFill : brushColor
	const bgSwatchHex = isMaskContext
		? maskBrushSecondaryColor
		: isVectorColorContext
			? shapeStroke
			: brushSecondaryColor

	const handleSwatchSwap = () => {
		if (!isMaskContext && isVectorColorContext) {
			setShapeOptions({ fill: shapeStroke, stroke: shapeFill })
			return
		}
		swapBrushColors()
	}

	const handleSwatchReset = () => {
		if (!isMaskContext && isVectorColorContext) {
			setShapeOptions({ fill: '#c4681e', stroke: '#201815' })
			return
		}
		resetBrushColors()
	}

	const openFlyoutFor = (tool: ToolId, el: HTMLElement) => {
		const rect = el.getBoundingClientRect()
		const railRect = asideRef.current?.getBoundingClientRect()
		setFlyout({
			tool,
			top: rect.top,
			left: Math.round((railRect?.right ?? rect.right) + 4)
		})
	}

	const workflowToolGroups = getToolGroupsForWorkflow(workspaceMode)
	const effectiveCraft = resolveEffectiveCraft(activeDoc.layers, selectedIds, railCraftOverride)

	const cycleRailCraftOverride = () => {
		const order: readonly RailCraftMode[] = ['auto', 'photo', 'vector']
		const next = order[(order.indexOf(railCraftOverride) + 1) % order.length]!
		setRailCraftOverride(next)
	}

	const resolveDynamicToolLabel = (toolId: ToolId, defaultLabel: string): string => {
		if (toolId === 'marquee') {
			return MARQUEE_KINDS.find((m) => m.id === marqueeKind)?.label ?? defaultLabel
		}
		if (toolId === 'lasso') {
			return LASSO_KINDS.find((m) => m.id === lassoKind)?.label ?? defaultLabel
		}
		if (toolId === 'smart-select') {
			return SMART_SELECT_KINDS.find((m) => m.id === smartSelectKind)?.label ?? defaultLabel
		}
		if (toolId === 'fill') {
			return FILL_MODES.find((m) => m.id === fillToolMode)?.label ?? defaultLabel
		}
		if (toolId === 'heal') {
			return HEAL_MODES.find((m) => m.id === healMode)?.label ?? defaultLabel
		}
		if (toolId === 'tone-brush') {
			return TONE_BRUSH_MODES.find((m) => m.id === toneBrushMode)?.label ?? defaultLabel
		}
		return defaultLabel.replace(/\s*\([^)]*\)\s*$/, '')
	}

	const renderRailToolIcon = (toolId: ToolId) => {
		if (toolId === 'marquee') {
			return <MarqueeShapeIcon shape={marqueeKind} className="h-[18px] w-[18px]" />
		}
		if (toolId === 'lasso') {
			return <MarqueeShapeIcon shape={lassoKind} className="h-[18px] w-[18px]" />
		}
		if (toolId === 'smart-select') {
			return <MarqueeShapeIcon shape={smartSelectKind} className="h-[18px] w-[18px]" />
		}
		if (toolId === 'fill' && fillToolMode !== 'linear') {
			const icon = FILL_MODES.find((m) => m.id === fillToolMode)?.icon ?? 'fill-linear'
			return <ToolSubIcon icon={icon} className="h-[18px] w-[18px]" />
		}
		if (toolId === 'heal' && healMode !== 'spot-heal') {
			const icon = HEAL_MODES.find((m) => m.id === healMode)?.icon ?? 'heal-spot'
			return <ToolSubIcon icon={icon} className="h-[18px] w-[18px]" />
		}
		if (toolId === 'tone-brush' && toneBrushMode !== 'dodge') {
			const icon = TONE_BRUSH_MODES.find((m) => m.id === toneBrushMode)?.icon ?? 'tone-dodge'
			return <ToolSubIcon icon={icon} className="h-[18px] w-[18px]" />
		}
		return <ToolIcon tool={toolId} className="h-[18px] w-[18px]" />
	}

	const flyoutOptions = flyout
		? buildToolFlyoutOptions(flyout.tool, {
				activeTool,
				marqueeKind,
				lassoKind,
				smartSelectKind,
				cropAspect,
				brushPreset,
				brushTargetMode,
				eraserMode,
				penMode,
				fillToolMode,
				pixelPencilSize,
				pixelMirrorX,
				healMode,
				toneBrushMode,
				shapeKind,
				hasMask: Boolean(selectedLayer?.maskDataUrl),
				hasSelectedLayer: Boolean(selectedLayer),
				canConvertShapeToPath: Boolean(
					selectedLayer?.shapeSpec && selectedLayer.shapeSpec.kind !== 'path'
				),
				canApplyBoolean: vectorSelectedCount >= 2,
				selectedLightKind: selectedLight?.kind,
				eyedropperHex,
				selectTool,
				setMarqueeKind,
				setLassoKind,
				setSmartSelectKind,
				runSelectSubject: () => void selectSubjectLocal(getActiveCompositor()),
				setCropAspect,
				trimCropToVisible,
				setBrushPreset: (preset) => setBrush({ preset }),
				setBrushTargetMode,
				setEraserMode,
				setPenMode,
				setFillToolMode: (mode) => setFillOptions({ mode }),
				setPixelPencilSize: (size) => setPixelPencilOptions({ size }),
				togglePixelMirrorX: () => setPixelPencilOptions({ mirrorX: !pixelMirrorX }),
				setHealMode: (mode) => setRetouchOptions({ healMode: mode }),
				setToneBrushMode: (mode) => setRetouchOptions({ toneBrushMode: mode }),
				setShapeKind: (kind) => setShapeOptions({ kind }),
				convertSelectedToPath: () => {
					if (selectedLayer) convertLayerShapeToPath(selectedLayer.id)
				},
				applyVectorBoolean: (op) => {
					applyVectorBoolean(op)
				},
				openProceduralDialog: () => setProceduralDialogOpen(true),
				openPatternDialog: () => setPatternDialogOpen(true),
				openRecolorDialog: () => setRecolorDialogOpen(true),
				openImageTracePanel: () => setImageTracePanelOpen(true),
				openSymbolsPanel: () => setSymbolsPanelOpen(true),
				symbolSprayerMode,
				setSymbolSprayerMode: (mode) => setSymbolSprayerOptions({ mode }),
				activeGraphKind,
				setActiveGraphKind,
				openGraphDataPanel: () => setGraphDataPanelOpen(true),
				perspectiveGridMode: activeDoc.perspectiveGrid?.mode,
				setPerspectiveGridMode,
				togglePerspectiveGrid: () => togglePerspectiveGrid(),
				createTextOutlines: () => void createTextLayerOutlines(),
				attachTypeOnPath: () => {
					attachSelectedShapeAsTextPath()
				},
				makeIntertwine: () => {
					const made = makeVectorIntertwine()
					if (!made) selectTool('intertwine')
				},
				invertSelectedMask: () => {
					if (selectedLayer) invertLayerMask(selectedLayer.id)
				},
				addAiGuideLayer: () => {
					addAiGuideLayer()
				},
				centerSelected: () => {
					if (selectedLayer) centerLayer(selectedLayer.id)
				},
				fitSelected: () => {
					if (selectedLayer) fitLayerToCanvas(selectedLayer.id)
				},
				openCropDialog: () => setCropDialogOpen(true),
				fitCanvas: requestFitView,
				zoomStep: (target, isAbsolute) => stepActiveViewportZoom(target, isAbsolute),
				addHeadingText: () => addTextLayer('IMAGELAB'),
				setSelectedLightKind: (kind) => {
					if (selectedLight) updateLight(selectedLight.id, { kind }, true)
					else addLight()
				},
				addLight,
				applyEyedropperTo: (target) => {
					if (!eyedropperHex) return
					if (target === 'brush') {
						setBrush({ color: eyedropperHex })
						showToast(`Brush color set to ${eyedropperHex}`, 'info')
					} else if (target === 'shape') {
						setShapeOptions({ fill: eyedropperHex })
						const applied = recolorSelectedVectorTargets(eyedropperHex, 'fill', true)
						showToast(
							applied
								? `Applied ${eyedropperHex} → Vector Fill`
								: `Shape fill set to ${eyedropperHex}`,
							'info'
						)
					} else if (typeof navigator !== 'undefined' && navigator.clipboard) {
						void navigator.clipboard.writeText(eyedropperHex)
						showToast(`Copied ${eyedropperHex}`, 'success')
					}
				}
			})
		: []

	const clampedTop =
		flyout && typeof window !== 'undefined'
			? clampFlyoutTop(flyout.top, flyoutOptions.length, window.innerHeight)
			: (flyout?.top ?? 80)

	return (
		<>
			<aside
				ref={asideRef}
				aria-label={tr('Tools rail')}
				className={`bg-toolbar border-border-subtle relative flex shrink-0 flex-col border-r select-none ${
					twoCols ? 'w-[76px]' : 'w-[42px]'
				}`}
			>
				{/* Rail header: 1-col / 2-col layout + Auto / Photo / Vector craft mode */}
				<div className="border-border-subtle/70 flex h-[22px] shrink-0 items-center justify-between gap-0.5 border-b px-1">
					<button
						type="button"
						onClick={toggleRailCols}
						aria-pressed={twoCols}
						aria-label={
							twoCols ? tr('Switch tools to single column') : tr('Switch tools to two columns')
						}
						title={twoCols ? tr('Single column') : tr('Two columns')}
						className="text-ink-muted hover:text-ink hover:bg-hover flex h-4 w-4 shrink-0 items-center justify-center rounded-sm transition-colors"
					>
						{twoCols ? (
							<ChevronsLeft className="h-3 w-3" aria-hidden="true" />
						) : (
							<ChevronsRight className="h-3 w-3" aria-hidden="true" />
						)}
					</button>
					{workspaceMode === 'compose' && (
						<button
							type="button"
							onClick={cycleRailCraftOverride}
							aria-label={`Tool rail craft mode: ${railCraftOverride} (${effectiveCraft})`}
							title={`Adaptive Rail: ${railCraftOverride === 'auto' ? `Auto (${effectiveCraft === 'vector' ? 'Vector' : 'Photo'})` : railCraftOverride === 'vector' ? 'Locked Vector' : 'Locked Photo'} · Click to cycle Auto / Photo / Vector`}
							className={`flex h-4 min-w-0 flex-1 items-center justify-center rounded-sm px-0.5 font-mono text-[8.5px] font-semibold tracking-tight uppercase transition-colors ${
								effectiveCraft === 'vector'
									? 'bg-accent-soft text-accent-ink'
									: 'text-ink-muted hover:text-ink hover:bg-hover'
							}`}
						>
							{twoCols
								? railCraftOverride === 'auto'
									? effectiveCraft === 'vector'
										? tr('A·VEC')
										: tr('A·IMG')
									: railCraftOverride === 'vector'
										? tr('VEC')
										: tr('IMG')
								: railCraftOverride === 'auto'
									? effectiveCraft === 'vector'
										? 'V'
										: 'P'
									: railCraftOverride === 'vector'
										? 'V*'
										: 'P*'}
						</button>
					)}
				</div>

				{/* Accessible scroll-up affordance when overflowing in 1-col mode */}
				{scrollState.canUp && (
					<button
						type="button"
						onClick={() => nudgeRailScroll(-110)}
						aria-label={tr('Scroll tools up')}
						title={tr('Scroll tools up')}
						className="bg-toolbar/95 border-border-subtle text-ink hover:bg-hover flex h-4 shrink-0 items-center justify-center border-b"
					>
						<ChevronUp className="h-3 w-3" aria-hidden="true" />
					</button>
				)}

				<div
					ref={railRef}
					role="toolbar"
					aria-orientation="vertical"
					aria-label={tr('Studio tools')}
					{...({ focusgroup: 'toolbar wrap block' } as Record<string, string>)}
					onScroll={syncRailScrollAndAutoCols}
					className={`ds-rail-scroller relative flex min-h-0 flex-1 flex-col items-center gap-1 overflow-x-hidden overflow-y-auto py-1.5 ${
						twoCols ? 'px-1.5' : 'px-1'
					}`}
				>
					{workflowToolGroups.map((grp, gIdx) => (
						<div key={gIdx} className="flex w-full flex-col items-center gap-1">
							<div
								role="group"
								aria-label={`Tool group ${gIdx + 1}`}
								className={
									twoCols
										? 'grid w-full grid-cols-2 place-items-center gap-1'
										: 'flex flex-col items-center gap-1'
								}
							>
								{grp.map((baseDef) => {
									const displayId = resolveRailSlotTool(
										baseDef.id,
										effectiveCraft,
										activeTool,
										workspaceMode
									)
									const def = TOOL_DEFINITIONS[displayId] ?? baseDef
									const label = resolveDynamicToolLabel(def.id, t(def.labelKey))
									const pair =
										workspaceMode === 'compose' ? PAIRED_TOOL_SLOTS[baseDef.id] : undefined
									const isVectorPairedFace = Boolean(pair && displayId === pair.vector)
									const shiftHotkeyMap: Partial<Record<ToolId, string>> = {
										width: 'Shift+W',
										'symbol-sprayer': 'Shift+S',
										artboard: 'Shift+O',
										mesh: 'Shift+U',
										'touch-type': 'Shift+T',
										'shape-builder': 'Shift+M',
										blend: 'Shift+B',
										'live-paint': 'Shift+K'
									}
									const displayHotkey = shiftHotkeyMap[def.id] ?? def.hotkey
									return (
										<button
											key={baseDef.id}
											type="button"
											aria-label={displayHotkey ? `${label} (${displayHotkey})` : label}
											aria-haspopup="menu"
											aria-expanded={flyout?.tool === def.id}
											title={`${label}${displayHotkey ? ` (${displayHotkey})` : ''}${def.supportsShiftCycle ? ` · Shift+${def.hotkey} cycle` : ''}${pair ? ' · Context-paired slot' : ''} · Right-click for options`}
											aria-pressed={activeTool === def.id}
											onContextMenu={(e) => {
												e.preventDefault()
												clearHoldTimer()
												openFlyoutFor(def.id, e.currentTarget)
											}}
											onKeyDown={(e) => {
												if (
													e.key === 'ContextMenu' ||
													(e.shiftKey && e.key === 'F10') ||
													(e.altKey && e.key === 'ArrowDown') ||
													(!twoCols && e.key === 'ArrowRight' && def.hasSubMenu)
												) {
													e.preventDefault()
													e.stopPropagation()
													openFlyoutFor(def.id, e.currentTarget)
												}
											}}
											onPointerDown={(e) => {
												if (e.button !== 0) return
												const targetEl = e.currentTarget
												holdStartRef.current = { x: e.clientX, y: e.clientY }
												suppressClickRef.current = false
												holdTimerRef.current = window.setTimeout(() => {
													suppressClickRef.current = true
													openFlyoutFor(def.id, targetEl)
												}, 320)
											}}
											onPointerMove={(e) => {
												if (!holdStartRef.current) return
												if (
													Math.hypot(
														e.clientX - holdStartRef.current.x,
														e.clientY - holdStartRef.current.y
													) > 6
												) {
													clearHoldTimer()
												}
											}}
											onPointerUp={clearHoldTimer}
											onPointerCancel={clearHoldTimer}
											onPointerLeave={clearHoldTimer}
											onClick={() => {
												if (suppressClickRef.current) {
													suppressClickRef.current = false
													return
												}
												setFlyout(null)
												selectTool(def.id)
											}}
											className="relative flex h-[29px] w-[29px] items-center justify-center p-1"
										>
											{renderRailToolIcon(def.id)}
											{isVectorPairedFace && (
												<span
													aria-hidden="true"
													className="bg-accent/75 pointer-events-none absolute top-0.5 left-0.5 h-1 w-1 rounded-full"
												/>
											)}
											{def.hasSubMenu && (
												<svg
													width="4"
													height="4"
													viewBox="0 0 4 4"
													aria-hidden="true"
													className="pointer-events-none absolute right-0.5 bottom-0.5 opacity-55"
												>
													<polygon points="4,0 4,4 0,4" fill="currentColor" />
												</svg>
											)}
										</button>
									)
								})}
							</div>
							{gIdx < workflowToolGroups.length - 1 && (
								<span
									role="separator"
									aria-orientation="horizontal"
									className={`bg-border-subtle my-0.5 h-px ${twoCols ? 'w-12' : 'w-5'}`}
								/>
							)}
						</div>
					))}
				</div>

				{/* Accessible scroll-down affordance when overflowing in 1-col mode */}
				{scrollState.canDown && (
					<button
						type="button"
						onClick={() => nudgeRailScroll(110)}
						aria-label={tr('Scroll tools down')}
						title={tr('Scroll tools down')}
						className="bg-toolbar/95 border-border-subtle text-ink hover:bg-hover flex h-4 shrink-0 items-center justify-center border-t"
					>
						<ChevronDown className="h-3 w-3" aria-hidden="true" />
					</button>
				)}

				{/* Pinned Bottom Anchor: Overlapping FG/BG Color Swatches (X / D) + Mask Rubylith (Q) */}
				<div className="border-border-subtle/80 flex shrink-0 flex-col items-center gap-1.5 border-t py-1.5">
					<div className="flex flex-col items-center gap-1">
						<div className="relative h-[28px] w-[28px]">
							{/* Background Swatch */}
							<button
								type="button"
								aria-label={tr('Background color (click to open Color panel)')}
								title={`Background ${bgSwatchHex.toUpperCase()} · Click for Color panel · X swap · D reset`}
								onClick={() =>
									activateDockPanel('color', { expandIfIcons: true, unhideColumn: true })
								}
								style={{ backgroundColor: bgSwatchHex }}
								className="border-border-strong hover:border-border-strong absolute right-0 bottom-0 h-[17px] w-[17px] rounded-[3px] border shadow-xs transition-transform hover:scale-105"
							/>
							{/* Foreground Swatch */}
							<button
								type="button"
								aria-label={tr('Foreground color (click to open Color panel)')}
								title={`Foreground ${fgSwatchHex.toUpperCase()} · Click for Color panel · X swap · D reset`}
								onClick={() =>
									activateDockPanel('color', { expandIfIcons: true, unhideColumn: true })
								}
								style={{ backgroundColor: fgSwatchHex }}
								className="border-border-strong hover:border-border-strong absolute top-0 left-0 z-10 h-[17px] w-[17px] rounded-[3px] border shadow-xs transition-transform hover:scale-105"
							/>
						</div>
						<div className="flex items-center gap-1">
							<button
								type="button"
								aria-label={tr('Reset default colors (D)')}
								title={tr('Reset default colors (D)')}
								onClick={handleSwatchReset}
								className="text-ink-muted hover:text-ink hover:bg-hover flex h-4 w-4 items-center justify-center rounded-xs"
							>
								<RotateCcw className="h-2.5 w-2.5" aria-hidden="true" />
							</button>
							<button
								type="button"
								aria-label={tr('Swap foreground and background colors (X)')}
								title={tr('Swap foreground / background (X)')}
								onClick={handleSwatchSwap}
								className="text-ink-muted hover:text-ink hover:bg-hover flex h-4 w-4 items-center justify-center rounded-xs"
							>
								<ArrowLeftRight className="h-2.5 w-2.5" aria-hidden="true" />
							</button>
						</div>
					</div>

					{/* Quick Mask Rubylith Toggle (Q) */}
					<button
						type="button"
						aria-pressed={maskRubylithOverlay && Boolean(selectedLayer?.maskDataUrl)}
						aria-label={`${t('rubylithOverlay')} (Q)`}
						title={
							selectedLayer?.maskDataUrl
								? `${t('rubylithOverlay')} (Q)`
								: tr('Add Layer Mask & toggle Rubylith (Q)')
						}
						onClick={() => {
							if (!selectedLayer) return
							if (!selectedLayer.maskDataUrl) {
								addLayerMask(selectedLayer.id, 'reveal')
								if (!maskRubylithOverlay) toggleMaskRubylithOverlay()
							} else {
								toggleMaskRubylithOverlay()
							}
						}}
						className={`flex h-6 w-6 items-center justify-center rounded border transition-colors ${
							maskRubylithOverlay && Boolean(selectedLayer?.maskDataUrl)
								? 'bg-accent-soft text-accent-ink border-transparent'
								: 'border-border-subtle text-ink-muted hover:text-ink hover:bg-hover'
						}`}
					>
						<Eye className="h-3 w-3" aria-hidden="true" />
					</button>
				</div>
			</aside>

			{flyout && flyoutOptions.length > 0 && (
				<div
					ref={flyoutRef}
					role="menu"
					aria-label={`${flyout.tool} alternatives`}
					style={{ top: clampedTop, left: flyout.left }}
					className="floating-panel fixed z-50 w-max max-w-72 min-w-56 p-1 text-xs shadow-lg"
				>
					{flyoutOptions.map((opt) => (
						<div key={opt.id}>
							{opt.dividerBefore && <div className="border-border-subtle my-1 border-t" />}
							<button
								type="button"
								role="menuitem"
								onClick={() => {
									opt.onSelect()
									setFlyout(null)
								}}
								className={`hover:bg-hover flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 text-left transition-colors ${
									opt.active ? 'bg-accent-soft text-accent font-medium' : 'text-ink'
								}`}
							>
								<span className="flex min-w-0 items-center gap-2">
									<span
										className="flex w-1.5 shrink-0 items-center justify-center"
										aria-hidden="true"
									>
										{opt.active && <span className="bg-accent h-1.5 w-1.5 rounded-full" />}
									</span>
									<ToolSubIcon
										icon={opt.icon}
										swatchColor={opt.swatchColor}
										className="h-[18px] w-[18px] shrink-0"
									/>
									<span className="truncate">{tr(opt.label)}</span>
								</span>
								{opt.hint && (
									<span className="text-ink-faint shrink-0 font-mono text-[10px]">{opt.hint}</span>
								)}
							</button>
						</div>
					))}
				</div>
			)}
		</>
	)
}
