// Vector Shape Tool Options
// -------------------------
// Description: Shape kind, Layer/Pixels output mode, Solid/Gradient/Pattern fill, stroke,
// and direct launchers for Procedural Studio & Pattern Studio.

import { Grid, Shapes } from 'lucide-react'
import { useEffect, useMemo, useRef } from 'react'
import { useT, useTr } from '../../../lib/i18n'
import { normalizeSelectedIds } from '../../../lib/layerSelection'
import { buildStarterProceduralSwatches } from '../../../lib/patternLibrary'
import type { ShapePatternFill, VectorShapeKind } from '../../../lib/types'
import { isVectorCapableLayer, resolveActiveEditableVectorTarget } from '../../../lib/vector'
import { getActiveDocument, useStudioStore } from '../../../store/studioStore'
import { ToolSubIcon } from '../StudioIcons'
import { StudioSlider } from '../StudioSlider'
import { SHAPE_KINDS, VECTOR_BOOLEAN_OPS } from '../toolVariants'
import { OptionsMorePopover } from './OptionsMorePopover'

const safeHexColor = (val: string | undefined, fallback: string): string =>
	val && /^#[0-9a-f]{6}$/i.test(val.trim()) ? val.trim() : fallback

export function ShapeOptions() {
	const tr = useTr()
	const t = useT()
	const activeDoc = useStudioStore((s) => getActiveDocument(s))
	const shapeKind = useStudioStore((s) => s.shapeKind)
	const shapeDrawMode = useStudioStore((s) => s.shapeDrawMode)
	const shapeFill = useStudioStore((s) => s.shapeFill)
	const shapeFill2 = useStudioStore((s) => s.shapeFill2)
	const shapeUseGradient = useStudioStore((s) => s.shapeUseGradient)
	const shapePatternFill = useStudioStore((s) => s.shapePatternFill)
	const shapeStroke = useStudioStore((s) => s.shapeStroke)
	const shapeStrokeWidth = useStudioStore((s) => s.shapeStrokeWidth)
	const customPatterns = useStudioStore((s) => s.customPatterns)

	const setShapeOptions = useStudioStore((s) => s.setShapeOptions)
	const rawSelectedIds = useStudioStore((s) => s.selectedLayerIds)
	const selectedVectorTargets = useStudioStore((s) => s.selectedVectorTargets)
	const vectorIsolation = useStudioStore((s) => s.vectorIsolation)
	const updateVectorShapeSpec = useStudioStore((s) => s.updateVectorShapeSpec)
	const updateLayerVectorAppearance = useStudioStore((s) => s.updateLayerVectorAppearance)
	const convertLayerShapeToPath = useStudioStore((s) => s.convertLayerShapeToPath)
	const applyVectorBoolean = useStudioStore((s) => s.applyVectorBoolean)
	const setActiveTool = useStudioStore((s) => s.setActiveTool)
	const commitHistory = useStudioStore((s) => s.commitHistory)
	const setPatternDialogOpen = useStudioStore((s) => s.setPatternDialogOpen)
	const setProceduralDialogOpen = useStudioStore((s) => s.setProceduralDialogOpen)

	const selectedIds = normalizeSelectedIds(
		activeDoc.layers.map((l) => l.id),
		rawSelectedIds,
		activeDoc.selectedLayerId
	)
	const selectedLayer = activeDoc.layers.find((l) => l.id === activeDoc.selectedLayerId)
	const vectorSelectedCount = Math.max(
		selectedVectorTargets.length,
		selectedIds.filter((id) => {
			const l = activeDoc.layers.find((item) => item.id === id)
			return Boolean(l && isVectorCapableLayer(l, activeDoc.brandKit))
		}).length
	)
	const starterSwatches = useMemo(() => buildStarterProceduralSwatches(), [])
	const shapePatternSwatches = useMemo(
		() => [...customPatterns, ...starterSwatches],
		[customPatterns, starterSwatches]
	)

	const colorRafRef = useRef<number | null>(null)
	const pendingColorFnRef = useRef<(() => void) | null>(null)
	const scheduleColorUpdate = (fn: () => void) => {
		pendingColorFnRef.current = fn
		if (colorRafRef.current !== null) return
		colorRafRef.current = window.requestAnimationFrame(() => {
			colorRafRef.current = null
			const run = pendingColorFnRef.current
			pendingColorFnRef.current = null
			run?.()
		})
	}
	useEffect(() => {
		return () => {
			if (colorRafRef.current !== null) window.cancelAnimationFrame(colorRafRef.current)
		}
	}, [])

	const spec = selectedLayer?.shapeSpec
	const activeSceneTarget = !spec
		? resolveActiveEditableVectorTarget(activeDoc, selectedVectorTargets, vectorIsolation)
		: null
	const sceneFillPaint = activeSceneTarget?.appearance.fills[0]?.paint
	const sceneStroke0 = activeSceneTarget?.appearance.strokes[0]
	const curKind = spec?.kind ?? shapeKind
	const curFill =
		spec?.fillColor ??
		(sceneFillPaint?.kind === 'solid'
			? sceneFillPaint.color
			: sceneFillPaint?.kind === 'linear-gradient' || sceneFillPaint?.kind === 'radial-gradient'
				? (sceneFillPaint.stops[0]?.color ?? shapeFill)
				: shapeFill)
	const curFill2 =
		spec?.fillColor2 ??
		(sceneFillPaint?.kind === 'linear-gradient' || sceneFillPaint?.kind === 'radial-gradient'
			? (sceneFillPaint.stops[sceneFillPaint.stops.length - 1]?.color ?? shapeFill2)
			: shapeFill2)
	const curPatternFill = spec ? spec.patternFill : shapePatternFill
	const curGrad = Boolean(
		spec
			? spec.useGradient
			: sceneFillPaint
				? sceneFillPaint.kind === 'linear-gradient' || sceneFillPaint.kind === 'radial-gradient'
				: shapeUseGradient
	)
	const fillMode: 'solid' | 'gradient' | 'pattern' = curPatternFill
		? 'pattern'
		: curGrad
			? 'gradient'
			: 'solid'
	const curStroke =
		spec?.strokeColor ??
		(sceneStroke0?.paint.kind === 'solid' ? sceneStroke0.paint.color : shapeStroke)
	const curStrokeW = spec?.strokeWidth ?? sceneStroke0?.width ?? shapeStrokeWidth

	const patchShape = (
		patch: Partial<{
			kind: VectorShapeKind
			fillColor: string
			fillColor2: string
			useGradient: boolean
			patternFill: ShapePatternFill | undefined
			strokeColor: string
			strokeWidth: number
			cornerRadius: number
			sides: number
		}>,
		commit = true
	) => {
		setShapeOptions({
			...(patch.kind ? { kind: patch.kind } : {}),
			...(patch.fillColor ? { fill: patch.fillColor } : {}),
			...(patch.fillColor2 ? { fill2: patch.fillColor2 } : {}),
			...(patch.useGradient !== undefined ? { useGradient: patch.useGradient } : {}),
			...('patternFill' in patch ? { patternFill: patch.patternFill ?? null } : {}),
			...(patch.strokeColor ? { stroke: patch.strokeColor } : {}),
			...(patch.strokeWidth !== undefined ? { strokeWidth: patch.strokeWidth } : {})
		})
		if (selectedLayer?.shapeSpec) {
			const cleanPatch =
				selectedLayer.shapeSpec.kind === 'path' && 'kind' in patch
					? (({ kind: _ignored, ...rest }) => rest)(patch)
					: patch
			if (Object.keys(cleanPatch).length > 0) {
				updateVectorShapeSpec(selectedLayer.id, cleanPatch, commit)
			}
			return
		}
		if (activeSceneTarget && !activeSceneTarget.layer.locked) {
			const nextApp = structuredClone(activeSceneTarget.appearance)
			let changed = false
			if (
				patch.fillColor !== undefined ||
				patch.fillColor2 !== undefined ||
				patch.useGradient !== undefined ||
				'patternFill' in patch
			) {
				const c1 = patch.fillColor ?? curFill
				const c2 = patch.fillColor2 ?? curFill2
				const useGrad = patch.useGradient ?? curGrad
				const pat = 'patternFill' in patch ? patch.patternFill : curPatternFill
				const nextPaint = pat
					? {
							kind: 'pattern' as const,
							tileDataUrl: pat.tileDataUrl,
							patternId: pat.patternId,
							scale: pat.scale,
							rotationDeg: pat.rotationDeg
						}
					: useGrad
						? {
								kind: 'linear-gradient' as const,
								x1: 0,
								y1: 0,
								x2: 1,
								y2: 1,
								units: 'objectBoundingBox' as const,
								stops: [
									{ offset: 0, color: c1, opacity: 1 },
									{ offset: 1, color: c2, opacity: 1 }
								]
							}
						: { kind: 'solid' as const, color: c1 }
				if (nextApp.fills.length === 0) {
					nextApp.fills.push({
						id: 'sfill',
						visible: true,
						opacity: 1,
						blendMode: 'normal',
						paint: nextPaint
					})
				} else {
					nextApp.fills[0] = { ...nextApp.fills[0]!, visible: true, paint: nextPaint }
				}
				changed = true
			}
			if (patch.strokeColor !== undefined || patch.strokeWidth !== undefined) {
				const sc = patch.strokeColor ?? curStroke
				const sw = patch.strokeWidth ?? curStrokeW
				if (nextApp.strokes.length === 0) {
					nextApp.strokes.push({
						id: 'sstrk',
						visible: sw > 0,
						opacity: 1,
						blendMode: 'normal',
						paint: { kind: 'solid', color: sc },
						width: sw,
						align: 'center',
						cap: 'round',
						join: 'round',
						miterLimit: 4
					})
				} else {
					nextApp.strokes[0] = {
						...nextApp.strokes[0]!,
						visible: sw > 0,
						width: sw,
						paint: { kind: 'solid', color: sc }
					}
				}
				changed = true
			}
			if (changed) {
				updateLayerVectorAppearance(
					activeSceneTarget.layer.id,
					nextApp,
					commit,
					'Edit Shape',
					activeSceneTarget.nodeId
				)
			}
		}
	}

	const setFillMode = (nextMode: 'solid' | 'gradient' | 'pattern') => {
		if (nextMode === 'solid') {
			patchShape({ useGradient: false, patternFill: undefined }, true)
		} else if (nextMode === 'gradient') {
			patchShape({ useGradient: true, patternFill: undefined }, true)
		} else {
			const first = shapePatternSwatches[0]
			const nextPat: ShapePatternFill | undefined =
				curPatternFill ??
				(first
					? {
							patternId: first.id,
							tileDataUrl: first.tileDataUrl,
							scale: 0.25,
							rotationDeg: 0
						}
					: undefined)
			patchShape({ useGradient: false, patternFill: nextPat }, true)
		}
	}

	return (
		<div className="flex items-center gap-2">
			<div className="ds-segmented" role="group" aria-label={tr('Shape output mode')}>
				<button
					type="button"
					aria-pressed={shapeDrawMode === 'layer'}
					title={tr(
						'Create standalone vector shape layer (or append if a Vector Group is selected)'
					)}
					onClick={() => setShapeOptions({ drawMode: 'layer' })}
					className="ds-segmented-btn h-6 px-2 text-[11px]"
				>
					{tr('Layer')}
				</button>
				<button
					type="button"
					aria-pressed={shapeDrawMode === 'group'}
					title={tr('Draw into active Vector Group (auto-creates a Vector Group)')}
					onClick={() => setShapeOptions({ drawMode: 'group' })}
					className="ds-segmented-btn h-6 px-2 text-[11px]"
				>
					{tr('Group')}
				</button>
				<button
					type="button"
					aria-pressed={shapeDrawMode === 'pixels'}
					title={tr('Stamp shape directly into selected layer pixels')}
					onClick={() => setShapeOptions({ drawMode: 'pixels' })}
					className="ds-segmented-btn h-6 px-2 text-[11px]"
				>
					{tr('Pixels')}
				</button>
			</div>
			<select
				id="options-shape-kind"
				name="shapeKind"
				value={curKind === 'path' ? shapeKind : curKind}
				aria-label={t('shapeKind')}
				onChange={(e) => patchShape({ kind: e.target.value as VectorShapeKind }, true)}
				className="bg-well border-border-subtle h-6 rounded border px-1.5 text-[11px]"
			>
				{SHAPE_KINDS.map((s) => (
					<option key={s.id} value={s.id}>
						{s.label}
					</option>
				))}
			</select>
			<div className="ds-segmented" role="group" aria-label={tr('Shape fill mode')}>
				{(['solid', 'gradient', 'pattern'] as const).map((fm) => (
					<button
						key={fm}
						type="button"
						aria-pressed={fillMode === fm}
						onClick={() => setFillMode(fm)}
						className="ds-segmented-btn h-6 px-1.5 text-[10.5px] capitalize"
					>
						{fm === 'gradient' ? tr('Grad') : fm === 'pattern' ? tr('Pat') : tr('Solid')}
					</button>
				))}
			</div>
			{fillMode !== 'pattern' ? (
				<>
					<label className="flex items-center gap-1">
						<span className="text-ink-muted">{t('shapeFill')}</span>
						<input
							type="color"
							value={safeHexColor(curFill, '#c4681e')}
							onChange={(e) => {
								const val = e.target.value
								scheduleColorUpdate(() => patchShape({ fillColor: val }, false))
							}}
							onBlur={() => {
								if (selectedLayer?.shapeSpec) commitHistory('Edit Shape', 'layer')
							}}
							className="h-5 w-6 cursor-pointer border-0 bg-transparent"
						/>
					</label>
					{fillMode === 'gradient' && (
						<input
							type="color"
							aria-label={tr('Secondary gradient color')}
							value={safeHexColor(curFill2, '#e58e45')}
							onChange={(e) => {
								const val = e.target.value
								scheduleColorUpdate(() => patchShape({ fillColor2: val }, false))
							}}
							onBlur={() => {
								if (selectedLayer?.shapeSpec) commitHistory('Edit Shape', 'layer')
							}}
							className="h-5 w-6 cursor-pointer border-0 bg-transparent"
						/>
					)}
				</>
			) : (
				<div className="flex items-center gap-1">
					{shapePatternSwatches.slice(0, 6).map((sw) => {
						const active =
							curPatternFill?.patternId === sw.id || curPatternFill?.tileDataUrl === sw.tileDataUrl
						return (
							<button
								key={sw.id}
								type="button"
								title={`Fill with "${sw.name}"`}
								onClick={() =>
									patchShape(
										{
											useGradient: false,
											patternFill: {
												patternId: sw.id,
												tileDataUrl: sw.tileDataUrl,
												scale: curPatternFill?.scale ?? 0.25,
												rotationDeg: curPatternFill?.rotationDeg ?? 0
											}
										},
										true
									)
								}
								className={`checker-bg h-5 w-5 overflow-hidden rounded border ${
									active ? 'border-border-strong ring-border-strong ring-1' : 'border-border-subtle'
								}`}
							>
								<img src={sw.tileDataUrl} alt={sw.name} className="h-full w-full object-cover" />
							</button>
						)
					})}
				</div>
			)}
			<label htmlFor="options-shape-stroke-color" className="flex items-center gap-1">
				<span className="text-ink-muted">{t('shapeStroke')}</span>
				<input
					id="options-shape-stroke-color"
					name="shapeStrokeColor"
					type="color"
					value={safeHexColor(curStroke, '#201815')}
					onChange={(e) => {
						const val = e.target.value
						scheduleColorUpdate(() => patchShape({ strokeColor: val }, false))
					}}
					onBlur={() => {
						if (selectedLayer?.shapeSpec) commitHistory('Edit Shape', 'layer')
					}}
					className="h-5 w-6 cursor-pointer border-0 bg-transparent"
				/>
				<input
					id="options-shape-stroke-width"
					name="shapeStrokeWidth"
					aria-label={tr('Stroke width')}
					type="number"
					min={0}
					max={24}
					value={curStrokeW}
					onChange={(e) => patchShape({ strokeWidth: Number(e.target.value) }, false)}
					onBlur={() => {
						if (selectedLayer?.shapeSpec) commitHistory('Edit Shape', 'layer')
					}}
					className="bg-well border-border-subtle font-mono-num h-6 w-11 rounded border px-1 text-[11px]"
				/>
			</label>
			{vectorSelectedCount >= 2 && (
				<div className="ds-segmented" role="group" aria-label={tr('Pathfinder boolean operations')}>
					{VECTOR_BOOLEAN_OPS.map((op) => (
						<button
							key={op.id}
							type="button"
							title={`Pathfinder: ${op.label}`}
							onClick={(e) => applyVectorBoolean(op.id, undefined, { compound: e.altKey })}
							className="ds-segmented-btn gap-1 px-1.5 text-[10.5px]"
						>
							<ToolSubIcon icon={op.icon} className="h-3.5 w-3.5" />
							<span className="hidden 2xl:inline">{op.short}</span>
						</button>
					))}
				</div>
			)}

			{/* Progressive Disclosure: Corner Radius / Sides, Convert to Path, Procedural & Pattern Studios */}
			<OptionsMorePopover
				label={t('optMore')}
				title={tr('Shape geometry, Convert to Path, Procedural & Pattern Studios')}
				widthClassName="w-[244px]"
			>
				{spec && curKind === 'rounded-rect' && (
					<StudioSlider
						label="Radius"
						value={spec.cornerRadius ?? 24}
						defaultValue={24}
						min={0}
						max={120}
						step={1}
						decimals={0}
						unit="px"
						onChange={(v) => patchShape({ cornerRadius: v }, false)}
						onCommit={() => commitHistory('Edit Shape', 'layer')}
						labelClassName="text-ink-muted w-14 shrink-0"
						readoutClassName="font-mono-num w-9 shrink-0 text-right"
					/>
				)}
				{spec && (curKind === 'polygon' || curKind === 'star') && (
					<StudioSlider
						label="Sides"
						value={spec.sides ?? (curKind === 'star' ? 5 : 6)}
						defaultValue={curKind === 'star' ? 5 : 6}
						min={3}
						max={12}
						step={1}
						decimals={0}
						onChange={(v) => patchShape({ sides: v }, false)}
						onCommit={() => commitHistory('Edit Shape', 'layer')}
						labelClassName="text-ink-muted w-14 shrink-0"
						readoutClassName="font-mono-num w-6 shrink-0 text-right"
					/>
				)}
				<div className="flex flex-col gap-1.5">
					{spec && spec.kind !== 'path' && (
						<button
							type="button"
							onClick={() => {
								if (selectedLayer && convertLayerShapeToPath(selectedLayer.id)) {
									setActiveTool('direct-select')
								}
							}}
							title={tr('Convert geometric shape to editable Bezier path (opens Direct Select)')}
							className="border-border-subtle bg-panel hover:bg-hover flex h-7 items-center justify-center gap-1.5 rounded border px-2 text-[11px]"
						>
							<span>{tr('Convert to Bezier Path')}</span>
						</button>
					)}
					<button
						type="button"
						onClick={() => setProceduralDialogOpen(true)}
						title={t('proceduralStudioTitle')}
						className="border-border-subtle bg-panel hover:bg-hover flex h-7 items-center justify-center gap-1.5 rounded border px-2 text-[11px]"
					>
						<Shapes className="text-accent h-3.5 w-3.5" aria-hidden="true" />
						<span>{t('proceduralStudioTitle')}</span>
					</button>
					<button
						type="button"
						onClick={() => setPatternDialogOpen(true)}
						title={t('patternMakerTitle')}
						className="border-border-subtle bg-panel hover:bg-hover flex h-7 items-center justify-center gap-1.5 rounded border px-2 text-[11px]"
					>
						<Grid className="h-3.5 w-3.5" aria-hidden="true" />
						<span>{t('patternMakerTitle')}</span>
					</button>
				</div>
			</OptionsMorePopover>
		</div>
	)
}
