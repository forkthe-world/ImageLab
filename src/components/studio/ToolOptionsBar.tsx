// Top Tool Options Bar (Photoshop & Illustrator Style)
// ----------------------------------------------------
// Description: Dedicated 32px horizontal bar beneath AppBar dispatching live, tailored properties
// for whichever studio tool is currently active, plus active-selection actions and the non-modal
// ViewportLensStrip ([RGB ▾] channel pass + [◫ Wipe]).

import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useT, useTr } from '../../lib/i18n'
import { estimateModelImageCostUsd, getCachedOpenRouterModels } from '../../lib/openRouterModels'
import { formatUsd } from '../../lib/pricing'
import { useShootStore } from '../../store/shootStore'
import { getActiveDocument, useStudioStore } from '../../store/studioStore'
import { useTetherStore } from '../../store/tetherStore'
import { CropOptions } from './options/CropOptions'
import { FillOptions } from './options/FillOptions'
import { MarqueeOptions } from './options/MarqueeOptions'
import { PaintMaskOptions } from './options/PaintMaskOptions'
import { PixelPencilOptions } from './options/PixelPencilOptions'
import { RetouchOptions } from './options/RetouchOptions'
import { SelectionActionsStrip } from './options/SelectionActionsStrip'
import { SelectOptions } from './options/SelectOptions'
import { ShapeOptions } from './options/ShapeOptions'
import { TextLightOptions } from './options/TextLightOptions'
import { VectorPathOptions } from './options/VectorPathOptions'
import { VectorToolOptions } from './options/VectorToolOptions'
import { ViewportLensStrip } from './options/ViewportLensStrip'
import { MarqueeShapeIcon, ToolIcon, ToolSubIcon } from './StudioIcons'
import { useToolbarRoving } from './useToolbarRoving'
import {
	ERASER_MODES,
	FILL_MODES,
	HEAL_MODES,
	LASSO_KINDS,
	MARQUEE_KINDS,
	PEN_MODES,
	SHAPE_KINDS,
	SMART_SELECT_KINDS,
	TONE_BRUSH_MODES
} from './toolVariants'

export function ToolOptionsBar() {
	const tr = useTr()
	const t = useT()
	const toolbarRef = useRef<HTMLDivElement>(null)
	const scrollStripRef = useRef<HTMLDivElement>(null)
	const [canScrollLeft, setCanScrollLeft] = useState(false)
	const [canScrollRight, setCanScrollRight] = useState(false)
	useToolbarRoving(toolbarRef)
	const activeDoc = useStudioStore((s) => getActiveDocument(s))
	const workspaceMode = useStudioStore((s) => s.workspaceMode)
	const activeTool = useStudioStore((s) => s.activeTool)
	const marqueeKind = useStudioStore((s) => s.marqueeKind)
	const lassoKind = useStudioStore((s) => s.lassoKind)
	const smartSelectKind = useStudioStore((s) => s.smartSelectKind)
	const eraserMode = useStudioStore((s) => s.eraserMode)
	const penMode = useStudioStore((s) => s.penMode)
	const fillToolMode = useStudioStore((s) => s.fillToolMode)
	const pixelPencilSize = useStudioStore((s) => s.pixelPencilSize)
	const healMode = useStudioStore((s) => s.healMode)
	const toneBrushMode = useStudioStore((s) => s.toneBrushMode)
	const shapeKind = useStudioStore((s) => s.shapeKind)
	const generateStageMode = useStudioStore((s) => s.generateStageMode)
	const isSpriteForgeStage = workspaceMode === 'generate' && generateStageMode === 'pixel'
	const settings = useStudioStore((s) => s.settings)
	const updateSettings = useStudioStore((s) => s.updateSettings)
	const batchCandidatesCount = useStudioStore((s) => s.batchCandidates.length)
	const shootStageMode = useStudioStore((s) => s.shootStageMode)
	const showClippingZebras = useStudioStore((s) => s.showClippingZebras)

	const setGenerateStageMode = useStudioStore((s) => s.setGenerateStageMode)
	const setDocumentPixelArtMode = useStudioStore((s) => s.setDocumentPixelArtMode)
	const setShootStageMode = useStudioStore((s) => s.setShootStageMode)
	const setShowClippingZebras = useStudioStore((s) => s.setShowClippingZebras)

	const shootFilter = useShootStore((s) => s.filter)
	const setShootFilter = useShootStore((s) => s.setFilter)
	const tetherConnected = useTetherStore((s) => s.cameraState.connected)
	const tetherLiveViewActive = useTetherStore((s) => s.cameraState.liveViewActive)
	const setTetherLiveView = useTetherStore((s) => s.setLiveView)

	const toolBadgeLabel = (() => {
		switch (activeTool) {
			case 'select':
				return t('toolBadgeMove')
			case 'direct-select':
				return t('toolBadgeNodes')
			case 'marquee':
				return MARQUEE_KINDS.find((m) => m.id === marqueeKind)?.short ?? 'Marquee'
			case 'lasso':
				return LASSO_KINDS.find((m) => m.id === lassoKind)?.short ?? 'Lasso'
			case 'smart-select':
				return SMART_SELECT_KINDS.find((m) => m.id === smartSelectKind)?.short ?? 'Smart'
			case 'crop':
				return t('cropTab')
			case 'pixel-pencil':
				return `Pixel Pencil · ${pixelPencilSize}px`
			case 'heal':
				return HEAL_MODES.find((m) => m.id === healMode)?.short ?? 'Heal'
			case 'clone':
				return tr('Clone Stamp')
			case 'tone-brush':
				return TONE_BRUSH_MODES.find((m) => m.id === toneBrushMode)?.short ?? 'Dodge'
			case 'hand':
				return t('toolBadgeHand')
			case 'zoom':
				return t('toolBadgeZoom')
			case 'paint':
				return t('colorTargetBrush')
			case 'eraser':
				return ERASER_MODES.find((m) => m.id === eraserMode)?.short === 'Mask'
					? 'Mask Eraser'
					: 'Eraser'
			case 'fill':
				return FILL_MODES.find((m) => m.id === fillToolMode)?.short ?? 'Fill'
			case 'pen':
				return PEN_MODES.find((m) => m.id === penMode)?.short ?? 'Pen'
			case 'shape':
				return SHAPE_KINDS.find((s) => s.id === shapeKind)?.label ?? 'Shape'
			case 'shape-builder':
				return 'Shape Builder'
			case 'width':
				return 'Width'
			case 'blend':
				return 'Blend'
			case 'mesh':
				return 'Mesh'
			case 'live-paint':
				return 'Live Paint'
			case 'intertwine':
				return 'Intertwine'
			case 'text':
				return t('toolBadgeText')
			case 'touch-type':
				return 'Touch Type'
			case 'symbol-sprayer':
				return 'Symbol Sprayer'
			case 'artboard':
				return 'Artboards'
			case 'perspective-grid':
				return 'Perspective Grid'
			case 'graph':
				return 'Graph'
			case 'light':
				return t('toolBadgeLight')
			case 'eyedropper':
				return t('toolBadgeEyedropper')
		}
	})()

	const renderIdentityIcon = () => {
		if (activeTool === 'marquee') {
			return <MarqueeShapeIcon shape={marqueeKind} className="text-accent h-3.5 w-3.5" />
		}
		if (activeTool === 'lasso') {
			return <MarqueeShapeIcon shape={lassoKind} className="text-accent h-3.5 w-3.5" />
		}
		if (activeTool === 'smart-select') {
			return <MarqueeShapeIcon shape={smartSelectKind} className="text-accent h-3.5 w-3.5" />
		}
		if (activeTool === 'fill') {
			return (
				<ToolSubIcon
					icon={FILL_MODES.find((m) => m.id === fillToolMode)?.icon ?? 'fill-linear'}
					className="text-accent h-3.5 w-3.5"
				/>
			)
		}
		if (activeTool === 'heal') {
			return (
				<ToolSubIcon
					icon={HEAL_MODES.find((m) => m.id === healMode)?.icon ?? 'heal-spot'}
					className="text-accent h-3.5 w-3.5"
				/>
			)
		}
		if (activeTool === 'tone-brush') {
			return (
				<ToolSubIcon
					icon={TONE_BRUSH_MODES.find((m) => m.id === toneBrushMode)?.icon ?? 'tone-dodge'}
					className="text-accent h-3.5 w-3.5"
				/>
			)
		}
		return <ToolIcon tool={activeTool} className="h-3.5 w-3.5" />
	}

	useEffect(() => {
		const el = scrollStripRef.current
		if (!el) return
		const update = () => {
			setCanScrollLeft(el.scrollLeft > 4)
			setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4)
		}
		update()
		const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(update) : null
		ro?.observe(el)
		el.addEventListener('scroll', update, { passive: true })
		return () => {
			ro?.disconnect()
			el.removeEventListener('scroll', update)
		}
	}, [activeTool, workspaceMode])

	const nudgeScroll = (dx: number) => {
		scrollStripRef.current?.scrollBy({ left: dx, behavior: 'smooth' })
	}

	return (
		<div
			ref={toolbarRef}
			role="toolbar"
			aria-label={tr('Tool options')}
			className="ds-options-bar bg-toolbar border-border-subtle flex h-[32px] shrink-0 items-center justify-between gap-2 border-b px-2.5 text-xs select-none"
		>
			<div className="relative flex min-w-0 flex-1 items-center overflow-hidden">
				{canScrollLeft && (
					<button
						type="button"
						aria-label={tr('Scroll options left')}
						onClick={() => nudgeScroll(-180)}
						className="from-toolbar via-toolbar/90 text-ink-muted hover:text-ink absolute top-0 bottom-0 left-0 z-10 flex w-6 items-center justify-start bg-gradient-to-r to-transparent pl-0.5"
					>
						<ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
					</button>
				)}
				<div
					ref={scrollStripRef}
					onWheel={(e) => {
						const el = scrollStripRef.current
						if (!el || el.scrollWidth <= el.clientWidth) return
						if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
							el.scrollLeft += e.deltaY
						}
					}}
					className="ds-rail-scroller flex min-w-0 flex-1 items-center gap-2 overflow-x-auto overflow-y-hidden pr-2"
				>
					{/* Workflow-Specific Stage Switcher (Generate Lab & Shoot Darkroom) */}
					{workspaceMode === 'generate' && (
						<>
							<div
								role="group"
								aria-label={tr('Generate stage view')}
								className="ds-segmented shrink-0"
							>
								<button
									type="button"
									aria-pressed={generateStageMode === 'canvas'}
									onClick={() => setGenerateStageMode('canvas')}
									className="ds-segmented-btn h-5 px-2 text-[10.5px]"
								>
									{t('optStageCanvas')}
								</button>
								<button
									type="button"
									aria-pressed={generateStageMode === 'batch'}
									onClick={() => setGenerateStageMode('batch')}
									className="ds-segmented-btn h-5 px-2 text-[10.5px]"
								>
									{t('optStageBatch')}
									{batchCandidatesCount > 0 ? ` (${batchCandidatesCount})` : ''}
								</button>
								<button
									type="button"
									aria-pressed={generateStageMode === 'pixel'}
									onClick={() => {
										setGenerateStageMode('pixel')
										if (!activeDoc.pixelArtMode) setDocumentPixelArtMode(true)
									}}
									className="ds-segmented-btn h-5 px-2 text-[10.5px]"
								>
									{t('optStagePixel')}
								</button>
							</div>
							{!isSpriteForgeStage && (
								<span
									role="separator"
									aria-orientation="vertical"
									className="bg-border-subtle h-4 w-px shrink-0"
								/>
							)}
						</>
					)}

					{workspaceMode === 'shoot' && (
						<>
							<div
								role="group"
								aria-label={tr('Shoot stage view')}
								className="ds-segmented shrink-0"
							>
								<button
									type="button"
									aria-pressed={shootStageMode === 'loupe'}
									onClick={() => setShootStageMode('loupe')}
									className="ds-segmented-btn h-5 px-2 text-[10.5px]"
								>
									{t('optShootLoupe')}
								</button>
								<button
									type="button"
									aria-pressed={shootStageMode === 'grid'}
									onClick={() => setShootStageMode('grid')}
									className="ds-segmented-btn h-5 px-2 text-[10.5px]"
								>
									{t('optShootGrid')}
								</button>
								<button
									type="button"
									aria-pressed={shootStageMode === 'compare'}
									onClick={() => setShootStageMode('compare')}
									className="ds-segmented-btn h-5 px-2 text-[10.5px]"
								>
									{t('optShootCompare')}
								</button>
								<button
									type="button"
									aria-pressed={shootStageMode === 'liveview'}
									title={tr('Full-stage Camera Live View with click-to-focus')}
									onClick={() => {
										if (tetherConnected && !tetherLiveViewActive) {
											void setTetherLiveView(true, { takeoverStage: true })
										} else {
											setShootStageMode('liveview')
										}
									}}
									className="ds-segmented-btn flex h-5 items-center gap-1 px-2 text-[10.5px]"
								>
									{tetherLiveViewActive && (
										<span className="bg-accent inline-block h-1.5 w-1.5 rounded-full" />
									)}
									<span>{tr('Live View')}</span>
								</button>
							</div>
							<div
								role="group"
								aria-label={tr('Quick culling filter')}
								className="ds-segmented shrink-0"
							>
								<button
									type="button"
									aria-pressed={shootFilter.flag === 'all' && shootFilter.minRating === 0}
									onClick={() => setShootFilter({ flag: 'all', minRating: 0 })}
									className="ds-segmented-btn h-5 px-1.5 text-[10px]"
								>
									{t('timelineScopeAll')}
								</button>
								<button
									type="button"
									aria-pressed={shootFilter.flag === 'pick'}
									onClick={() =>
										setShootFilter({ flag: shootFilter.flag === 'pick' ? 'all' : 'pick' })
									}
									className="ds-segmented-btn h-5 px-1.5 text-[10px]"
								>
									{t('optShootPicks')}
								</button>
								<button
									type="button"
									aria-pressed={shootFilter.minRating >= 3}
									onClick={() => setShootFilter({ minRating: shootFilter.minRating >= 3 ? 0 : 3 })}
									className="ds-segmented-btn h-5 px-1.5 text-[10px]"
								>
									★3+
								</button>
							</div>
							<button
								type="button"
								aria-pressed={showClippingZebras}
								title={tr('Toggle Highlight & Shadow Clipping Warning Zebras')}
								onClick={() => setShowClippingZebras(!showClippingZebras)}
								className={`h-5 shrink-0 rounded border px-1.5 text-[10px] font-medium ${
									showClippingZebras
										? 'bg-accent-soft text-accent-ink border-transparent'
										: 'border-border-subtle bg-panel hover:bg-hover text-ink-muted'
								}`}
							>
								{t('optShootZebras')}
							</button>
							<span
								role="separator"
								aria-orientation="vertical"
								className="bg-border-subtle h-4 w-px shrink-0"
							/>
						</>
					)}

					{!isSpriteForgeStage && (
						<>
							{/* Active Tool Identity Chip */}
							<div className="text-ink flex shrink-0 items-center gap-1.5 text-[11px] font-medium capitalize">
								{renderIdentityIcon()}
								<span className="whitespace-nowrap">{toolBadgeLabel}</span>
							</div>

							<span
								role="separator"
								aria-orientation="vertical"
								className="bg-border-subtle h-4 w-px shrink-0"
							/>

							{activeTool === 'select' && <SelectOptions />}
							{(activeTool === 'marquee' ||
								activeTool === 'lasso' ||
								activeTool === 'smart-select') && <MarqueeOptions />}
							{activeTool === 'crop' && <CropOptions />}
							{activeTool === 'pixel-pencil' && <PixelPencilOptions />}
							{(activeTool === 'heal' || activeTool === 'clone' || activeTool === 'tone-brush') && (
								<RetouchOptions />
							)}
							{(activeTool === 'paint' || activeTool === 'eraser') && <PaintMaskOptions />}
							{activeTool === 'fill' && <FillOptions />}
							{(activeTool === 'pen' || activeTool === 'direct-select') && <VectorPathOptions />}
							{activeTool === 'shape' && <ShapeOptions />}
							{(activeTool === 'shape-builder' ||
								activeTool === 'width' ||
								activeTool === 'blend' ||
								activeTool === 'mesh' ||
								activeTool === 'live-paint' ||
								activeTool === 'intertwine' ||
								activeTool === 'symbol-sprayer' ||
								activeTool === 'artboard' ||
								activeTool === 'perspective-grid' ||
								activeTool === 'graph') && <VectorToolOptions />}
							{(activeTool === 'hand' ||
								activeTool === 'zoom' ||
								activeTool === 'text' ||
								activeTool === 'touch-type' ||
								activeTool === 'light' ||
								activeTool === 'eyedropper') && <TextLightOptions />}
						</>
					)}
				</div>
				{canScrollRight && (
					<button
						type="button"
						aria-label={tr('Scroll options right')}
						onClick={() => nudgeScroll(180)}
						className="from-toolbar via-toolbar/90 text-ink-muted hover:text-ink absolute top-0 right-0 bottom-0 z-10 flex w-6 items-center justify-end bg-gradient-to-l to-transparent pr-0.5"
					>
						<ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
					</button>
				)}
			</div>

			{isSpriteForgeStage ? (
				<div className="flex shrink-0 items-center gap-1.5">
					<select
						id="options-sprite-forge-model"
						name="spriteForgeModel"
						aria-label={tr('AI Image Model')}
						title={tr('Active image model for Sprite Forge')}
						value={settings.model}
						onChange={(e) => updateSettings({ model: e.target.value })}
						className="bg-panel border-border-subtle text-ink h-5 max-w-[220px] rounded border px-1.5 text-[10.5px] font-medium"
					>
						{getCachedOpenRouterModels().imageModels.map((m) => (
							<option key={m.id} value={m.id}>
								{m.name} · {formatUsd(estimateModelImageCostUsd(m.id, 1))}
							</option>
						))}
					</select>
				</div>
			) : (
				<div className="flex shrink-0 items-center gap-1.5">
					<SelectionActionsStrip />
					<ViewportLensStrip />
				</div>
			)}
		</div>
	)
}
