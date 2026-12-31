// Gradient & Flood-Fill Bucket Tool Options (G)
// ---------------------------------------------
// Description: Photoshop-style top options bar for Linear, Radial, and Angular gradients
// (with warm Atelier presets, stop pickers, Reverse, Dither, Layer/Pixels output) plus
// CIELAB Paint Bucket (Color or Custom Pattern swatch fill, tolerance, contiguous, opacity).

import { ArrowLeftRight, Grid3X3, Sparkles, Trash2 } from 'lucide-react'
import { useMemo } from 'react'
import { ATELIER_GRADIENT_PRESETS } from '../../../lib/fillEngine'
import { useT, useTr } from '../../../lib/i18n'
import { buildStarterProceduralSwatches } from '../../../lib/patternLibrary'
import {
	createDefaultFreeformGradient,
	createGradientMeshForBounds,
	getEditableTargetLocalBounds,
	resolveActiveEditableVectorTarget,
	setMeshVertexColor,
	type VectorPaint
} from '../../../lib/vector'
import { getActiveDocument, useStudioStore } from '../../../store/studioStore'
import { StudioSlider } from '../StudioSlider'
import { ToolSubIcon } from '../StudioIcons'
import { FILL_MODES } from '../toolVariants'
import { OptionsMorePopover } from './OptionsMorePopover'

export function FillOptions() {
	const tr = useTr()
	const t = useT()
	const activeDoc = useStudioStore((s) => getActiveDocument(s))
	const fillToolMode = useStudioStore((s) => s.fillToolMode)
	const fillDrawMode = useStudioStore((s) => s.fillDrawMode)
	const fillBucketSource = useStudioStore((s) => s.fillBucketSource)
	const fillBucketPatternId = useStudioStore((s) => s.fillBucketPatternId)
	const fillBucketTolerance = useStudioStore((s) => s.fillBucketTolerance)
	const fillBucketContiguous = useStudioStore((s) => s.fillBucketContiguous)
	const fillBucketOpacity = useStudioStore((s) => s.fillBucketOpacity)
	const gradientStops = useStudioStore((s) => s.gradientStops)
	const gradientReverse = useStudioStore((s) => s.gradientReverse)
	const gradientDither = useStudioStore((s) => s.gradientDither)
	const brushColor = useStudioStore((s) => s.brushColor)
	const customPatterns = useStudioStore((s) => s.customPatterns)

	const setFillOptions = useStudioStore((s) => s.setFillOptions)
	const setBrush = useStudioStore((s) => s.setBrush)
	const updateLayerGradientSpec = useStudioStore((s) => s.updateLayerGradientSpec)
	const vectorMeshMode = useStudioStore((s) => s.vectorMeshMode)
	const setVectorMeshMode = useStudioStore((s) => s.setVectorMeshMode)
	const selectedMeshVertexId = useStudioStore((s) => s.selectedMeshVertexId)
	const selectedFreeformStopId = useStudioStore((s) => s.selectedFreeformStopId)
	const selectedGradientStopIndex = useStudioStore((s) => s.selectedGradientStopIndex)
	const setSelectedFreeformStopId = useStudioStore((s) => s.setSelectedFreeformStopId)
	const livePaintActive = useStudioStore((s) => s.livePaintActive)
	const setLivePaintActive = useStudioStore((s) => s.setLivePaintActive)
	const livePaintGapPx = useStudioStore((s) => s.livePaintGapPx)
	const setLivePaintGapPx = useStudioStore((s) => s.setLivePaintGapPx)
	const updateLayerVectorFillPaint = useStudioStore((s) => s.updateLayerVectorFillPaint)
	const updateLayerGradientMesh = useStudioStore((s) => s.updateLayerGradientMesh)

	const selectedVectorTargets = useStudioStore((s) => s.selectedVectorTargets)
	const vectorIsolation = useStudioStore((s) => s.vectorIsolation)
	const selectedLayer = activeDoc.layers.find((l) => l.id === activeDoc.selectedLayerId)
	const editVecTarget = resolveActiveEditableVectorTarget(
		activeDoc,
		selectedVectorTargets,
		vectorIsolation
	)
	const isVectorShape = Boolean(editVecTarget && !editVecTarget.layer.locked)
	const vecLayer = editVecTarget?.layer ?? selectedLayer
	const vecNodeId = editVecTarget?.nodeId
	const vecPrimaryPaint: VectorPaint | null = isVectorShape
		? (editVecTarget!.appearance.fills[0]?.paint ?? null)
		: null
	const isFreeformActive =
		isVectorShape && vecPrimaryPaint?.kind === 'freeform-gradient' && !vectorMeshMode
	const activeMesh = isVectorShape ? editVecTarget?.mesh : undefined
	const activeMeshVertex =
		activeMesh && selectedMeshVertexId
			? activeMesh.vertices.find((v) => v.id === selectedMeshVertexId)
			: activeMesh?.vertices[Math.floor((activeMesh.vertices.length ?? 1) / 2)]
	const activeFreeformStop =
		vecPrimaryPaint?.kind === 'freeform-gradient'
			? (vecPrimaryPaint.points.find((p) => p.id === selectedFreeformStopId) ??
				vecPrimaryPaint.points[0])
			: undefined
	const activeGradSpec = selectedLayer?.gradientSpec
	const activeVecStops =
		vecPrimaryPaint &&
		(vecPrimaryPaint.kind === 'linear-gradient' ||
			vecPrimaryPaint.kind === 'radial-gradient' ||
			vecPrimaryPaint.kind === 'conic-gradient')
			? vecPrimaryPaint.stops
			: null
	const stops = activeVecStops ?? activeGradSpec?.stops ?? gradientStops
	const firstStop = stops[0] ?? { offset: 0, color: '#c4681e', opacity: 1 }
	const lastStop = stops[stops.length - 1] ?? { offset: 1, color: '#201815', opacity: 1 }
	const selectedVecStop =
		activeVecStops &&
		selectedGradientStopIndex !== null &&
		activeVecStops[selectedGradientStopIndex]
			? activeVecStops[selectedGradientStopIndex]
			: null

	const starterSwatches = useMemo(() => buildStarterProceduralSwatches(), [])
	const allPatternSwatches = useMemo(
		() => [...customPatterns, ...starterSwatches],
		[customPatterns, starterSwatches]
	)

	const updateStops = (nextStops: typeof gradientStops, commit = true) => {
		setFillOptions({ stops: nextStops })
		if (selectedLayer?.gradientSpec) {
			updateLayerGradientSpec(selectedLayer.id, { stops: nextStops }, commit)
		} else if (
			isVectorShape &&
			vecLayer &&
			vecPrimaryPaint &&
			(vecPrimaryPaint.kind === 'linear-gradient' ||
				vecPrimaryPaint.kind === 'radial-gradient' ||
				vecPrimaryPaint.kind === 'conic-gradient')
		) {
			updateLayerVectorFillPaint(
				vecLayer.id,
				{ ...vecPrimaryPaint, stops: nextStops },
				commit,
				'Edit Gradient',
				vecNodeId
			)
		}
	}

	const switchVectorGradientKind = (kind: 'linear' | 'radial' | 'conic') => {
		setVectorMeshMode(false)
		setLivePaintActive(false)
		setFillOptions({ mode: kind })
		if (selectedLayer?.gradientSpec) {
			updateLayerGradientSpec(selectedLayer.id, { kind }, true)
			return
		}
		if (!isVectorShape || !vecLayer) return
		const nextStops = stops.map((s) => ({ ...s }))
		if (kind === 'radial') {
			updateLayerVectorFillPaint(
				vecLayer.id,
				{
					kind: 'radial-gradient',
					cx: 0.5,
					cy: 0.5,
					r: 0.5,
					fx: 0.5,
					fy: 0.5,
					aspectRatio: 1,
					angleDeg: 0,
					units: 'objectBoundingBox',
					stops: nextStops
				},
				true,
				'Edit Gradient',
				vecNodeId
			)
		} else if (kind === 'conic') {
			updateLayerVectorFillPaint(
				vecLayer.id,
				{
					kind: 'conic-gradient',
					cx: 0.5,
					cy: 0.5,
					angleDeg: 0,
					units: 'objectBoundingBox',
					stops: nextStops
				},
				true,
				'Edit Gradient',
				vecNodeId
			)
		} else {
			updateLayerVectorFillPaint(
				vecLayer.id,
				{
					kind: 'linear-gradient',
					x1: 0,
					y1: 0.5,
					x2: 1,
					y2: 0.5,
					units: 'objectBoundingBox',
					stops: nextStops
				},
				true,
				'Edit Gradient',
				vecNodeId
			)
		}
	}

	return (
		<div className="flex items-center gap-2">
			{/* Sub-mode switcher: Linear / Radial / Conic / Bucket */}
			<div className="ds-segmented" role="group" aria-label={tr('Fill tool mode')}>
				{FILL_MODES.map((m) => (
					<button
						key={m.id}
						type="button"
						title={`${m.label} (Shift+G)`}
						aria-label={m.label}
						aria-pressed={fillToolMode === m.id && !vectorMeshMode && !isFreeformActive}
						onClick={() => {
							if (m.id === 'bucket') {
								setVectorMeshMode(false)
								setFillOptions({ mode: 'bucket' })
							} else {
								switchVectorGradientKind(m.id)
							}
						}}
						className="ds-segmented-btn h-6 gap-1 px-1.5 text-[11px]"
					>
						<ToolSubIcon icon={m.icon} className="h-3.5 w-3.5" />
						<span>{m.short}</span>
					</button>
				))}
				{isVectorShape && vecLayer && editVecTarget && (
					<>
						<button
							type="button"
							title={tr('Freeform Gradient · Click inside shape to place organic color points')}
							aria-pressed={isFreeformActive}
							onClick={() => {
								setVectorMeshMode(false)
								setLivePaintActive(false)
								setFillOptions({ mode: 'linear' })
								if (vecPrimaryPaint?.kind !== 'freeform-gradient') {
									const initColor =
										vecPrimaryPaint?.kind === 'solid'
											? vecPrimaryPaint.color
											: vecLayer.shapeSpec?.fillColor && vecLayer.shapeSpec.fillColor !== 'none'
												? vecLayer.shapeSpec.fillColor
												: '#c4681e'
									const ff = createDefaultFreeformGradient(initColor, '#f4efe8')
									setSelectedFreeformStopId(ff.points[0]?.id ?? null)
									updateLayerVectorFillPaint(vecLayer.id, ff, true, 'Freeform Gradient', vecNodeId)
								}
							}}
							className="ds-segmented-btn h-6 gap-1 px-1.5 text-[11px]"
						>
							<Sparkles className="h-3 w-3" aria-hidden="true" />
							<span>{tr('Freeform')}</span>
						</button>
						<button
							type="button"
							title={tr(
								'Gradient Mesh · Click inside shape to add intersections, drag vertices & tangents'
							)}
							aria-pressed={vectorMeshMode}
							onClick={() => {
								if (!vectorMeshMode && !activeMesh) {
									const initColor =
										vecPrimaryPaint?.kind === 'solid'
											? vecPrimaryPaint.color
											: vecLayer.shapeSpec?.fillColor && vecLayer.shapeSpec.fillColor !== 'none'
												? vecLayer.shapeSpec.fillColor
												: '#c4681e'
									const mesh = createGradientMeshForBounds(
										getEditableTargetLocalBounds(editVecTarget),
										2,
										2,
										initColor
									)
									updateLayerGradientMesh(
										vecLayer.id,
										mesh,
										true,
										'Create Gradient Mesh',
										vecNodeId
									)
								}
								setVectorMeshMode(!vectorMeshMode)
							}}
							className="ds-segmented-btn h-6 gap-1 px-1.5 text-[11px]"
						>
							<Grid3X3 className="h-3 w-3" aria-hidden="true" />
							<span>{tr('Mesh')}</span>
						</button>
					</>
				)}
			</div>

			{vectorMeshMode && isVectorShape && vecLayer && editVecTarget && activeMesh ? (
				<div className="flex items-center gap-2 text-[11px]">
					<label className="flex items-center gap-1">
						<span className="text-ink-muted">{tr('Vertex')}</span>
						<input
							type="color"
							aria-label={tr('Mesh vertex color')}
							value={activeMeshVertex?.color ?? '#f4e39a'}
							onChange={(e) => {
								if (!activeMeshVertex) return
								updateLayerGradientMesh(
									vecLayer.id,
									setMeshVertexColor(activeMesh, activeMeshVertex.id, e.target.value),
									false,
									'Gradient Mesh',
									vecNodeId
								)
							}}
							onBlur={(e) => {
								if (!activeMeshVertex) return
								updateLayerGradientMesh(
									vecLayer.id,
									setMeshVertexColor(activeMesh, activeMeshVertex.id, e.target.value),
									true,
									'Gradient Mesh',
									vecNodeId
								)
							}}
							className="h-5 w-6 cursor-pointer rounded border-0 bg-transparent"
						/>
					</label>
					<span className="font-mono-num text-ink-faint text-[10px]">
						{activeMesh.rows - 1}×{activeMesh.cols - 1}
					</span>
					<button
						type="button"
						title={tr('Reset to 3×3 mesh grid')}
						onClick={() =>
							updateLayerGradientMesh(
								vecLayer.id,
								createGradientMeshForBounds(
									getEditableTargetLocalBounds(editVecTarget),
									3,
									3,
									vecPrimaryPaint?.kind === 'solid'
										? vecPrimaryPaint.color
										: vecLayer.shapeSpec?.fillColor || '#c4681e'
								),
								true,
								'Gradient Mesh',
								vecNodeId
							)
						}
						className="border-border-subtle hover:bg-hover h-6 rounded border px-1.5 text-[10.5px]"
					>
						3×3
					</button>
					<button
						type="button"
						title={tr('Remove Gradient Mesh and restore flat/gradient fill')}
						onClick={() => {
							updateLayerGradientMesh(
								vecLayer.id,
								undefined,
								true,
								'Release Gradient Mesh',
								vecNodeId
							)
							setVectorMeshMode(false)
						}}
						className="border-border-subtle hover:bg-hover text-ink-muted hover:text-danger h-6 rounded border px-1.5 text-[10.5px]"
					>
						{tr('Release')}
					</button>
				</div>
			) : isFreeformActive && vecLayer && vecPrimaryPaint?.kind === 'freeform-gradient' ? (
				<div className="flex items-center gap-2 text-[11px]">
					{activeFreeformStop && (
						<>
							<label className="flex items-center gap-1">
								<span className="text-ink-muted">{tr('Point')}</span>
								<input
									type="color"
									aria-label={tr('Freeform point color')}
									value={activeFreeformStop.color}
									onChange={(e) => {
										const nextPts = vecPrimaryPaint.points.map((p) =>
											p.id === activeFreeformStop.id ? { ...p, color: e.target.value } : p
										)
										updateLayerVectorFillPaint(
											vecLayer.id,
											{ ...vecPrimaryPaint, points: nextPts },
											false,
											'Edit Freeform Gradient',
											vecNodeId
										)
									}}
									onBlur={(e) => {
										const nextPts = vecPrimaryPaint.points.map((p) =>
											p.id === activeFreeformStop.id ? { ...p, color: e.target.value } : p
										)
										updateLayerVectorFillPaint(
											vecLayer.id,
											{ ...vecPrimaryPaint, points: nextPts },
											true,
											'Edit Freeform Gradient',
											vecNodeId
										)
									}}
									className="h-5 w-6 cursor-pointer rounded border-0 bg-transparent"
								/>
							</label>
							<StudioSlider
								label="Spread"
								value={activeFreeformStop.spread ?? 1}
								defaultValue={1}
								min={0.25}
								max={3}
								step={0.05}
								displayScale={100}
								decimals={0}
								unit="%"
								onChange={(v) => {
									const nextPts = vecPrimaryPaint.points.map((p) =>
										p.id === activeFreeformStop.id ? { ...p, spread: v } : p
									)
									updateLayerVectorFillPaint(
										vecLayer.id,
										{ ...vecPrimaryPaint, points: nextPts },
										false,
										'Edit Freeform Gradient',
										vecNodeId
									)
								}}
								onCommit={(v) => {
									const nextPts = vecPrimaryPaint.points.map((p) =>
										p.id === activeFreeformStop.id ? { ...p, spread: v } : p
									)
									updateLayerVectorFillPaint(
										vecLayer.id,
										{ ...vecPrimaryPaint, points: nextPts },
										true,
										'Edit Freeform Gradient',
										vecNodeId
									)
								}}
								className="flex items-center gap-1.5 text-[11px]"
								labelClassName="text-ink-muted shrink-0"
								trackClassName="w-14"
								readoutClassName="font-mono-num w-9 text-right"
							/>
							{vecPrimaryPaint.points.length > 2 && (
								<button
									type="button"
									aria-label={tr('Remove Freeform point')}
									title={tr('Remove selected point (or Alt+Click point on canvas)')}
									onClick={() => {
										const pruned = vecPrimaryPaint.points.filter(
											(p) => p.id !== activeFreeformStop.id
										)
										setSelectedFreeformStopId(pruned[0]?.id ?? null)
										updateLayerVectorFillPaint(
											vecLayer.id,
											{ ...vecPrimaryPaint, points: pruned },
											true,
											'Remove Freeform Point',
											vecNodeId
										)
									}}
									className="text-ink-muted hover:text-danger rounded p-1"
								>
									<Trash2 className="h-3 w-3" aria-hidden="true" />
								</button>
							)}
						</>
					)}
				</div>
			) : fillToolMode !== 'bucket' ? (
				<>
					{/* Output mode: Live Layer vs Pixels */}
					<div className="ds-segmented" role="group" aria-label={tr('Gradient output mode')}>
						<button
							type="button"
							aria-pressed={fillDrawMode === 'layer'}
							title={tr('Create or edit live non-destructive Gradient Layer')}
							onClick={() => setFillOptions({ drawMode: 'layer' })}
							className="ds-segmented-btn h-6 px-2 text-[11px]"
						>
							{tr('Layer')}
						</button>
						<button
							type="button"
							aria-pressed={fillDrawMode === 'pixels'}
							title={tr('Stamp gradient directly into selected raster layer pixels')}
							onClick={() => setFillOptions({ drawMode: 'pixels' })}
							className="ds-segmented-btn h-6 px-2 text-[11px]"
						>
							{tr('Pixels')}
						</button>
					</div>

					{/* Start / End Stop Color Pickers */}
					<div className="flex items-center gap-1">
						<input
							type="color"
							aria-label={tr('Gradient start color')}
							title={tr('Start stop color')}
							value={firstStop.color}
							onChange={(e) => {
								const next = stops.map((s, i) => (i === 0 ? { ...s, color: e.target.value } : s))
								updateStops(next, false)
							}}
							onBlur={() => {
								if (selectedLayer?.gradientSpec) {
									updateLayerGradientSpec(selectedLayer.id, {}, true)
								}
							}}
							className="h-5 w-6 cursor-pointer rounded border-0 bg-transparent"
						/>
						<button
							type="button"
							title={tr('Reverse gradient direction')}
							aria-label={tr('Reverse gradient')}
							aria-pressed={activeGradSpec?.reverse ?? gradientReverse}
							onClick={() => {
								const nextRev = !(activeGradSpec?.reverse ?? gradientReverse)
								setFillOptions({ reverse: nextRev })
								if (selectedLayer?.gradientSpec) {
									updateLayerGradientSpec(selectedLayer.id, { reverse: nextRev }, true)
								}
							}}
							className={`hover:bg-hover rounded p-0.5 ${
								(activeGradSpec?.reverse ?? gradientReverse) ? 'text-accent' : 'text-ink-muted'
							}`}
						>
							<ArrowLeftRight className="h-3 w-3" aria-hidden="true" />
						</button>
						<input
							type="color"
							aria-label={tr('Gradient end color')}
							title={tr('End stop color')}
							value={lastStop.color}
							onChange={(e) => {
								const lastIdx = stops.length - 1
								const next = stops.map((s, i) =>
									i === lastIdx ? { ...s, color: e.target.value } : s
								)
								updateStops(next, false)
							}}
							onBlur={() => {
								if (selectedLayer?.gradientSpec) {
									updateLayerGradientSpec(selectedLayer.id, {}, true)
								}
							}}
							className="h-5 w-6 cursor-pointer rounded border-0 bg-transparent"
						/>
						{selectedVecStop && selectedGradientStopIndex !== null && (
							<label className="border-border-subtle ml-1 flex items-center gap-1 border-l pl-1.5 text-[10.5px]">
								<span className="text-accent font-mono-num">#{selectedGradientStopIndex + 1}</span>
								<input
									type="color"
									aria-label={tr('Selected gradient stop color')}
									title={tr('Selected stop color')}
									value={selectedVecStop.color}
									onChange={(e) => {
										const next = stops.map((s, i) =>
											i === selectedGradientStopIndex ? { ...s, color: e.target.value } : s
										)
										updateStops(next, false)
									}}
									onBlur={(e) => {
										const next = stops.map((s, i) =>
											i === selectedGradientStopIndex ? { ...s, color: e.target.value } : s
										)
										updateStops(next, true)
									}}
									className="h-5 w-6 cursor-pointer rounded border-0 bg-transparent"
								/>
							</label>
						)}
						{isVectorShape && selectedLayer && vecPrimaryPaint?.kind === 'radial-gradient' && (
							<StudioSlider
								label="Aspect"
								value={vecPrimaryPaint.aspectRatio ?? 1}
								defaultValue={1}
								min={0.2}
								max={2.5}
								step={0.05}
								displayScale={100}
								decimals={0}
								unit="%"
								onChange={(v) =>
									updateLayerVectorFillPaint(
										selectedLayer.id,
										{ ...vecPrimaryPaint, aspectRatio: v },
										false
									)
								}
								onCommit={(v) =>
									updateLayerVectorFillPaint(
										selectedLayer.id,
										{ ...vecPrimaryPaint, aspectRatio: v },
										true,
										'Edit Gradient'
									)
								}
								className="ml-1 flex items-center gap-1 text-[10.5px]"
								labelClassName="text-ink-muted shrink-0"
								trackClassName="w-12"
								readoutClassName="font-mono-num w-8 text-right"
							/>
						)}
					</div>

					{/* Progressive Disclosure: Gradient Presets & Dither */}
					<OptionsMorePopover
						label={t('presets')}
						title={tr('Gradient presets & dithering')}
						widthClassName="w-[244px]"
					>
						<div
							className="grid grid-cols-2 gap-1.5"
							role="group"
							aria-label={tr('Gradient presets')}
						>
							{ATELIER_GRADIENT_PRESETS.map((preset) => {
								const cssStops = preset.stops
									.map((s) => {
										const alphaHex =
											s.opacity !== undefined && s.opacity < 1
												? Math.round(Math.max(0, Math.min(1, s.opacity)) * 255)
														.toString(16)
														.padStart(2, '0')
												: ''
										return `${s.color}${alphaHex} ${Math.round(s.offset * 100)}%`
									})
									.join(', ')
								return (
									<button
										key={preset.id}
										type="button"
										onClick={() =>
											updateStops(
												preset.stops.map((s) => ({ ...s })),
												true
											)
										}
										className="border-border-subtle bg-panel hover:border-border-strong flex items-center gap-1.5 rounded border p-1 text-left text-[10.5px]"
									>
										<span className="checker-bg border-border-subtle h-4 w-7 shrink-0 overflow-hidden rounded border">
											<span
												className="block h-full w-full"
												style={{ background: `linear-gradient(90deg, ${cssStops})` }}
											/>
										</span>
										<span className="truncate">{preset.name}</span>
									</button>
								)
							})}
						</div>
						<label
							htmlFor="options-gradient-dither"
							className="border-border-subtle flex cursor-pointer items-center justify-between border-t pt-2 text-[11px]"
						>
							<span className="text-ink-muted">{tr('Dither')}</span>
							<input
								id="options-gradient-dither"
								name="gradientDither"
								type="checkbox"
								checked={activeGradSpec?.dither ?? gradientDither}
								onChange={(e) => {
									setFillOptions({ dither: e.target.checked })
									if (selectedLayer?.gradientSpec) {
										updateLayerGradientSpec(selectedLayer.id, { dither: e.target.checked }, true)
									}
								}}
							/>
						</label>
					</OptionsMorePopover>
				</>
			) : (
				<>
					{/* Paint Bucket: Solid Color vs Custom Pattern vs Vector Live Paint */}
					<div className="ds-segmented" role="group" aria-label={tr('Bucket fill source')}>
						<button
							type="button"
							aria-pressed={!livePaintActive && fillBucketSource === 'color'}
							onClick={() => {
								setLivePaintActive(false)
								setFillOptions({ bucketSource: 'color' })
							}}
							className="ds-segmented-btn h-6 px-2 text-[11px]"
						>
							{tr('Color')}
						</button>
						<button
							type="button"
							aria-pressed={!livePaintActive && fillBucketSource === 'pattern'}
							onClick={() => {
								setLivePaintActive(false)
								setFillOptions({ bucketSource: 'pattern' })
							}}
							className="ds-segmented-btn h-6 px-2 text-[11px]"
						>
							{tr('Pattern')}
						</button>
						<button
							type="button"
							aria-pressed={livePaintActive}
							title={tr(
								'Live Paint Bucket · Fill enclosed regions between intersecting open/closed vector strokes'
							)}
							onClick={() => setLivePaintActive(!livePaintActive)}
							className="ds-segmented-btn h-6 px-2 text-[11px]"
						>
							{tr('Live Paint')}
						</button>
					</div>

					{livePaintActive ? (
						<>
							<input
								type="color"
								aria-label={tr('Live Paint fill color')}
								title={tr('Live Paint region fill color')}
								value={brushColor}
								onChange={(e) => setBrush({ color: e.target.value })}
								className="h-5 w-6 cursor-pointer rounded border-0 bg-transparent"
							/>
							<StudioSlider
								label="Gap"
								value={livePaintGapPx}
								defaultValue={6}
								min={0}
								max={24}
								step={1}
								decimals={0}
								unit="px"
								onChange={setLivePaintGapPx}
								className="flex items-center gap-1.5 text-[11px]"
								labelClassName="text-ink-muted shrink-0"
								trackClassName="w-14"
								readoutClassName="font-mono-num w-8 text-right"
							/>
						</>
					) : (
						<>
							{fillBucketSource === 'color' ? (
								<input
									type="color"
									aria-label={tr('Bucket fill color')}
									title={tr('Fill color (shared with foreground brush color)')}
									value={brushColor}
									onChange={(e) => setBrush({ color: e.target.value })}
									className="h-5 w-6 cursor-pointer rounded border-0 bg-transparent"
								/>
							) : (
								<div className="flex items-center gap-1">
									{allPatternSwatches.slice(0, 6).map((sw) => {
										const active =
											fillBucketPatternId === sw.id ||
											(!fillBucketPatternId && sw.id === allPatternSwatches[0]?.id)
										return (
											<button
												key={sw.id}
												type="button"
												title={`Flood-fill with "${sw.name}"`}
												onClick={() => setFillOptions({ bucketPatternId: sw.id })}
												className={`checker-bg h-5 w-5 overflow-hidden rounded border ${
													active
														? 'border-border-strong ring-border-strong ring-1'
														: 'border-border-subtle'
												}`}
											>
												<img
													src={sw.tileDataUrl}
													alt={sw.name}
													className="h-full w-full object-cover"
												/>
											</button>
										)
									})}
								</div>
							)}

							<StudioSlider
								label="ΔE"
								value={fillBucketTolerance}
								defaultValue={28}
								min={2}
								max={100}
								step={1}
								decimals={0}
								onChange={(v) => setFillOptions({ tolerance: v })}
								className="flex items-center gap-1.5 text-[11px]"
								labelClassName="text-ink-muted shrink-0"
								trackClassName="w-14"
								readoutClassName="font-mono-num w-6 text-right"
							/>
							<StudioSlider
								label="Opacity"
								value={fillBucketOpacity}
								defaultValue={1}
								min={0.05}
								max={1}
								step={0.05}
								displayScale={100}
								decimals={0}
								unit="%"
								onChange={(v) => setFillOptions({ opacity: v })}
								className="flex items-center gap-1.5 text-[11px]"
								labelClassName="text-ink-muted shrink-0"
								trackClassName="w-14"
								readoutClassName="font-mono-num w-8 text-right"
							/>
							<label className="flex cursor-pointer items-center gap-1 text-[11px] whitespace-nowrap">
								<input
									type="checkbox"
									checked={fillBucketContiguous}
									onChange={(e) => setFillOptions({ contiguous: e.target.checked })}
								/>
								<span className="text-ink-muted">{tr('Contiguous')}</span>
							</label>
						</>
					)}
				</>
			)}
		</div>
	)
}
