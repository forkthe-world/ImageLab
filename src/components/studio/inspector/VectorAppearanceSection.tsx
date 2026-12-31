// Vector Appearance Stack, Stroke Options, Live Vector Effects & Graphic Styles
// -----------------------------------------------------------------------------
// Description: Compact Illustrator-class Appearance inspector mounted inside Props
// for any vector shape or Vector Group: unlimited stacked Fills & Strokes with drag/arrow
// reordering (stroke-below-fill), Inside/Outside stroke align, corner-aligned dashes,
// arrowheads, Variable-Width Profiles (Shift+W), Calligraphic/Art/Pattern/Scatter brushes,
// 6 Live Vector Effects, Offset/Outline/Expand actions, and 1-click Graphic Styles.

import {
	ArrowDown,
	ArrowUp,
	BookmarkPlus,
	ChevronDown,
	ChevronRight,
	Eye,
	EyeOff,
	GripVertical,
	Plus,
	Sparkles,
	Trash2,
	Wand2
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { makeId } from '../../../lib/id'
import type { BlendMode, Layer } from '../../../lib/types'
import {
	buildIdentityWarpCage,
	buildWidthProfileFromPreset,
	createDefaultVectorEffect,
	createDefaultVectorEnvelope,
	createDefaultVectorRepeat,
	ensureShapeSpecAppearance,
	STARTER_GRAPHIC_STYLES,
	VECTOR_BRUSH_PRESETS,
	VECTOR_WARP_PRESETS,
	WIDTH_PROFILE_PRESETS,
	type VectorAppearance,
	type VectorBlendSpacing,
	type VectorEffectEntry,
	type VectorEffectKind,
	type VectorEnvelopeSpec,
	type VectorFillEntry,
	type VectorMarkerKind,
	type VectorNode,
	type VectorRepeatKind,
	type VectorStrokeAlign,
	type VectorStrokeEntry,
	type VectorStrokeJoin,
	type VectorWarpPreset
} from '../../../lib/vector'
import { getActiveDocument, useStudioStore } from '../../../store/studioStore'
import { StudioSlider } from '../StudioSlider'
import { useTr } from '../../../lib/i18n'

const safeHex = (val: string | undefined, fallback: string): string =>
	val && /^#[0-9a-f]{6}$/i.test(val.trim()) ? val.trim() : fallback

const APPEARANCE_BLENDS: readonly BlendMode[] = [
	'normal',
	'multiply',
	'screen',
	'overlay',
	'darken',
	'lighten',
	'color-dodge',
	'color-burn',
	'hard-light',
	'soft-light',
	'difference',
	'exclusion'
]

const MARKER_OPTIONS: ReadonlyArray<{ id: VectorMarkerKind; label: string }> = [
	{ id: 'none', label: 'None' },
	{ id: 'arrow', label: 'Arrow' },
	{ id: 'stealth', label: 'Stealth' },
	{ id: 'circle', label: 'Dot' },
	{ id: 'square', label: 'Square' },
	{ id: 'diamond', label: 'Diamond' }
]

const EFFECT_LABELS: Record<VectorEffectKind, string> = {
	'offset-path': 'Offset Path',
	'zig-zag': 'Zig Zag',
	'pucker-bloat': 'Pucker & Bloat',
	roughen: 'Roughen',
	twist: 'Twist',
	'transform-copy': 'Transform Copy'
}

type OrderedEntry =
	| { kind: 'fill'; id: string; entry: VectorFillEntry }
	| { kind: 'stroke'; id: string; entry: VectorStrokeEntry }

function resolveLayerAppearance(layer: Layer): VectorAppearance | null {
	if (layer.shapeSpec) {
		return ensureShapeSpecAppearance(layer.shapeSpec)
	}
	if (layer.vectorScene) {
		const walk = (n: VectorNode): VectorAppearance | null => {
			if (n.type !== 'group') return structuredClone(n.appearance)
			for (const ch of n.children) {
				const found = walk(ch)
				if (found) return found
			}
			return null
		}
		return walk(layer.vectorScene.root)
	}
	return null
}

function getBottomToTopEntries(app: VectorAppearance): OrderedEntry[] {
	const fm = new Map(app.fills.map((f) => [f.id, f]))
	const sm = new Map(app.strokes.map((s) => [s.id, s]))
	const seen = new Set<string>()
	const out: OrderedEntry[] = []

	if (app.order && app.order.length > 0) {
		for (const id of app.order) {
			if (fm.has(id)) {
				out.push({ kind: 'fill', id, entry: fm.get(id)! })
				seen.add(id)
			} else if (sm.has(id)) {
				out.push({ kind: 'stroke', id, entry: sm.get(id)! })
				seen.add(id)
			}
		}
	}
	for (const f of app.fills) {
		if (!seen.has(f.id)) out.push({ kind: 'fill', id: f.id, entry: f })
	}
	for (const s of app.strokes) {
		if (!seen.has(s.id)) out.push({ kind: 'stroke', id: s.id, entry: s })
	}
	return out
}

function detectWidthProfilePresetId(
	profile: VectorStrokeEntry['widthProfile'],
	strokeWidth: number
): string {
	if (!profile || profile.length === 0) return 'uniform'
	const half = Math.max(0.5, strokeWidth * 0.5)
	for (const preset of WIDTH_PROFILE_PRESETS) {
		if (preset.stops.length !== profile.length) continue
		let matched = true
		for (let i = 0; i < preset.stops.length; i++) {
			const ps = preset.stops[i]!
			const cur = profile[i]!
			if (
				Math.abs(ps.t - cur.t) > 0.03 ||
				Math.abs(ps.left * half - cur.left) > Math.max(0.25, half * 0.08) ||
				Math.abs(ps.right * half - cur.right) > Math.max(0.25, half * 0.08)
			) {
				matched = false
				break
			}
		}
		if (matched) return preset.id
	}
	return 'custom'
}

function StrokeWidthInput({
	value,
	onChange,
	onCommit
}: {
	value: number
	onChange: (next: number) => void
	onCommit: (next: number) => void
}) {
	const tr = useTr()
	const [draft, setDraft] = useState(String(value))
	useEffect(() => {
		setDraft(String(value))
	}, [value])

	const parseVal = (raw: string): number | null => {
		const trimmed = raw.trim().replace(',', '.')
		if (trimmed === '' || trimmed === '.') return null
		const n = Number(trimmed)
		return Number.isFinite(n) ? Math.max(0, Math.min(80, n)) : null
	}

	return (
		<div className="flex shrink-0 items-center gap-0.5">
			<input
				type="text"
				inputMode="decimal"
				aria-label={tr('Stroke width px')}
				value={draft}
				onChange={(e) => {
					const raw = e.target.value
					if (!/^[0-9.,]*$/.test(raw)) return
					setDraft(raw)
					const parsed = parseVal(raw)
					if (parsed !== null && !raw.endsWith('.') && !raw.endsWith(',')) {
						onChange(parsed)
					}
				}}
				onKeyDown={(e) => {
					if (e.key === 'Enter') e.currentTarget.blur()
				}}
				onBlur={() => {
					const parsed = parseVal(draft)
					const finalVal = parsed ?? value
					setDraft(String(finalVal))
					onCommit(finalVal)
				}}
				className="bg-well border-border-subtle font-mono-num h-5 w-10 rounded border px-1 text-right text-[10px]"
			/>
			<span className="text-ink-faint text-[9px]">px</span>
		</div>
	)
}

function entryPrimaryHex(paint: VectorFillEntry['paint']): string {
	if (paint.kind === 'solid') return safeHex(paint.color, '#c4681e')
	if (
		paint.kind === 'linear-gradient' ||
		paint.kind === 'radial-gradient' ||
		paint.kind === 'conic-gradient'
	) {
		return safeHex(paint.stops[0]?.color, '#c4681e')
	}
	return '#c4681e'
}

export function VectorAppearanceSection({ layer }: { layer: Layer }) {
	const tr = useTr()
	const activeDoc = useStudioStore((s) => getActiveDocument(s))
	const widthToolActive = useStudioStore((s) => s.widthToolActive)
	const updateLayerVectorAppearance = useStudioStore((s) => s.updateLayerVectorAppearance)
	const toggleWidthTool = useStudioStore((s) => s.toggleWidthTool)
	const setOffsetPathDialogOpen = useStudioStore((s) => s.setOffsetPathDialogOpen)
	const setRecolorDialogOpen = useStudioStore((s) => s.setRecolorDialogOpen)
	const outlineLayerStroke = useStudioStore((s) => s.outlineLayerStroke)
	const expandLayerAppearance = useStudioStore((s) => s.expandLayerAppearance)
	const saveGraphicStyleFromLayer = useStudioStore((s) => s.saveGraphicStyleFromLayer)
	const applyGraphicStyleToLayer = useStudioStore((s) => s.applyGraphicStyleToLayer)
	const deleteGraphicStyle = useStudioStore((s) => s.deleteGraphicStyle)
	const updateVectorBlendSpec = useStudioStore((s) => s.updateVectorBlendSpec)
	const reverseVectorBlendSpine = useStudioStore((s) => s.reverseVectorBlendSpine)
	const reverseVectorBlendOrder = useStudioStore((s) => s.reverseVectorBlendOrder)
	const expandVectorBlend = useStudioStore((s) => s.expandVectorBlend)
	const setLayerVectorRepeat = useStudioStore((s) => s.setLayerVectorRepeat)
	const expandLayerVectorRepeat = useStudioStore((s) => s.expandLayerVectorRepeat)
	const setLayerVectorEnvelope = useStudioStore((s) => s.setLayerVectorEnvelope)
	const expandLayerVectorEnvelope = useStudioStore((s) => s.expandLayerVectorEnvelope)

	const [open, setOpen] = useState(true)
	const [stylesOpen, setStylesOpen] = useState(true)
	const [phase4Open, setPhase4Open] = useState(true)
	const [expandedId, setExpandedId] = useState<string | null>(null)
	const [draggedId, setDraggedId] = useState<string | null>(null)
	const [fxMenuOpen, setFxMenuOpen] = useState(false)

	const appearance = resolveLayerAppearance(layer)
	if (!appearance) return null

	const activeBlend = layer.vectorScene?.root.blendSpec
	const activeRepeat = layer.shapeSpec?.appearance?.repeat ?? layer.vectorScene?.root.repeat
	const activeEnvelope = layer.shapeSpec?.appearance?.envelope ?? layer.vectorScene?.root.envelope

	const bottomToTop = getBottomToTopEntries(appearance)
	// UI displays top-most rendered layer first (just like Illustrator Appearance & Layers panel!)
	const displayRows = [...bottomToTop].reverse()
	const effects = appearance.effects ?? []
	const globalSwatches = activeDoc.brandKit.swatches.filter((sw) => sw.isGlobal)
	const allGraphicStyles = [...STARTER_GRAPHIC_STYLES, ...(activeDoc.graphicStyles ?? [])]

	const commitApp = (next: VectorAppearance, commit = true, label = 'Edit Appearance') => {
		updateLayerVectorAppearance(layer.id, next, commit, label)
	}

	const addFill = () => {
		const id = makeId('vfill')
		const order = [...bottomToTop.map((e) => e.id), id]
		const nextFill: VectorFillEntry = {
			id,
			visible: true,
			opacity: 0.85,
			blendMode: 'normal',
			paint: { kind: 'solid', color: '#3b6e5c' }
		}
		commitApp({ ...appearance, fills: [...appearance.fills, nextFill], order }, true, 'Add Fill')
		setExpandedId(id)
	}

	const addStroke = () => {
		const id = makeId('vstrk')
		const order = [...bottomToTop.map((e) => e.id), id]
		const nextStroke: VectorStrokeEntry = {
			id,
			visible: true,
			opacity: 1,
			blendMode: 'normal',
			paint: { kind: 'solid', color: '#201815' },
			width: appearance.strokes.length === 0 ? 4 : 10,
			align: 'center',
			cap: 'round',
			join: 'round',
			miterLimit: 4
		}
		commitApp(
			{ ...appearance, strokes: [...appearance.strokes, nextStroke], order },
			true,
			'Add Stroke'
		)
		setExpandedId(id)
	}

	const addEffect = (kind: VectorEffectKind) => {
		const fx = createDefaultVectorEffect(kind)
		commitApp({ ...appearance, effects: [...effects, fx] }, true, `Add ${EFFECT_LABELS[kind]}`)
		setFxMenuOpen(false)
	}

	const patchFill = (id: string, patch: Partial<VectorFillEntry>, commit = true) => {
		commitApp(
			{
				...appearance,
				fills: appearance.fills.map((f) => (f.id === id ? { ...f, ...patch } : f))
			},
			commit,
			'Edit Fill'
		)
	}

	const patchStroke = (id: string, patch: Partial<VectorStrokeEntry>, commit = true) => {
		commitApp(
			{
				...appearance,
				strokes: appearance.strokes.map((s) => (s.id === id ? { ...s, ...patch } : s))
			},
			commit,
			'Edit Stroke'
		)
	}

	const removeEntry = (kind: 'fill' | 'stroke', id: string) => {
		const order = bottomToTop.map((e) => e.id).filter((x) => x !== id)
		if (kind === 'fill') {
			commitApp(
				{ ...appearance, fills: appearance.fills.filter((f) => f.id !== id), order },
				true,
				'Remove Fill'
			)
		} else {
			commitApp(
				{ ...appearance, strokes: appearance.strokes.filter((s) => s.id !== id), order },
				true,
				'Remove Stroke'
			)
		}
		if (expandedId === id) setExpandedId(null)
	}

	const moveDisplayRow = (fromDisplayIdx: number, toDisplayIdx: number) => {
		if (
			fromDisplayIdx === toDisplayIdx ||
			fromDisplayIdx < 0 ||
			toDisplayIdx < 0 ||
			fromDisplayIdx >= displayRows.length ||
			toDisplayIdx >= displayRows.length
		) {
			return
		}
		const reorderedDisplay = [...displayRows]
		const [moved] = reorderedDisplay.splice(fromDisplayIdx, 1)
		reorderedDisplay.splice(toDisplayIdx, 0, moved!)
		const nextOrder = reorderedDisplay.reverse().map((r) => r.id)
		commitApp({ ...appearance, order: nextOrder }, true, 'Reorder Appearance')
	}

	const patchEffect = (id: string, patch: Partial<VectorEffectEntry>, commit = true) => {
		commitApp(
			{
				...appearance,
				effects: effects.map((fx) => (fx.id === id ? { ...fx, ...patch } : fx))
			},
			commit,
			'Edit Vector Effect'
		)
	}

	const removeEffect = (id: string) => {
		commitApp(
			{ ...appearance, effects: effects.filter((fx) => fx.id !== id) },
			true,
			'Remove Vector Effect'
		)
	}

	return (
		<>
			{/* Appearance Stack Module */}
			<div className="border-border-subtle border-t pt-2">
				<div className="flex items-center justify-between">
					<button
						type="button"
						onClick={() => setOpen((o) => !o)}
						className="text-ink-faint hover:text-ink flex items-center gap-1 text-[10px] font-semibold tracking-wider uppercase"
					>
						{open ? (
							<ChevronDown className="h-3 w-3" aria-hidden="true" />
						) : (
							<ChevronRight className="h-3 w-3" aria-hidden="true" />
						)}
						<span>{tr('Appearance')}</span>
						<span className="font-mono-num text-[9.5px] opacity-70">
							{appearance.fills.length}F · {appearance.strokes.length}S
							{effects.length > 0 ? ` · ${effects.length}FX` : ''}
						</span>
					</button>
					<div className="flex items-center gap-1">
						<button
							type="button"
							title={tr('Recolor Artwork')}
							onClick={() => setRecolorDialogOpen(true)}
							className="border-border-subtle hover:bg-hover text-ink-muted hover:text-ink rounded border px-1.5 py-0.5 text-[9.5px]"
						>
							{tr('Recolor')}
						</button>
					</div>
				</div>

				{open && (
					<div className="mt-1.5 space-y-1.5 text-[10.5px]">
						{/* Ordered Fills & Strokes Stack (Top = rendered last / in front) */}
						<div className="space-y-1">
							{displayRows.map((row, idx) => {
								const isExp = expandedId === row.id
								const isStroke = row.kind === 'stroke'
								const entry = row.entry
								const primaryColor = entryPrimaryHex(entry.paint)
								return (
									<div
										key={row.id}
										draggable
										onDragStart={() => setDraggedId(row.id)}
										onDragOver={(e) => e.preventDefault()}
										onDrop={() => {
											if (!draggedId || draggedId === row.id) return
											const fromIdx = displayRows.findIndex((r) => r.id === draggedId)
											if (fromIdx >= 0) moveDisplayRow(fromIdx, idx)
											setDraggedId(null)
										}}
										onDragEnd={() => setDraggedId(null)}
										className={`bg-surface border-border-subtle rounded border transition-colors ${
											draggedId === row.id ? 'opacity-50' : ''
										}`}
									>
										{/* Compact Row Header */}
										<div className="flex items-center gap-1 px-1.5 py-1">
											<GripVertical
												className="text-ink-faint h-3 w-3 shrink-0 cursor-grab"
												aria-hidden="true"
											/>
											<button
												type="button"
												aria-label={entry.visible ? tr('Hide entry') : tr('Show entry')}
												onClick={() =>
													isStroke
														? patchStroke(row.id, { visible: !entry.visible })
														: patchFill(row.id, { visible: !entry.visible })
												}
												className="text-ink-muted hover:text-ink shrink-0"
											>
												{entry.visible ? (
													<Eye className="h-3 w-3" aria-hidden="true" />
												) : (
													<EyeOff className="h-3 w-3 opacity-40" aria-hidden="true" />
												)}
											</button>
											<input
												type="color"
												aria-label={isStroke ? tr('Stroke color') : tr('Fill color')}
												value={primaryColor}
												onChange={(e) => {
													const hex = e.target.value
													if (isStroke) {
														patchStroke(row.id, { paint: { kind: 'solid', color: hex } }, false)
													} else if (entry.paint.kind === 'linear-gradient') {
														const stops = entry.paint.stops.map((st, si) =>
															si === 0 ? { ...st, color: hex } : st
														)
														patchFill(row.id, { paint: { ...entry.paint, stops } }, false)
													} else {
														patchFill(row.id, { paint: { kind: 'solid', color: hex } }, false)
													}
												}}
												onBlur={() => commitApp(appearance, true, 'Appearance Color')}
												className="h-4 w-5 shrink-0 cursor-pointer rounded border-0 bg-transparent"
											/>
											<button
												type="button"
												onClick={() => setExpandedId(isExp ? null : row.id)}
												className="text-ink flex min-w-0 flex-1 items-center gap-1 text-left font-medium"
											>
												<span className="truncate">{isStroke ? tr('Stroke') : tr('Fill')}</span>
												{!isStroke &&
													entry.paint.kind === 'solid' &&
													entry.paint.globalSwatchId && (
														<span
															title={tr('Linked to Global Swatch')}
															className="bg-accent-soft text-accent rounded px-1 text-[8.5px]"
														>
															{tr('GLB')}
														</span>
													)}
											</button>
											{isStroke && (
												<StrokeWidthInput
													value={(row.entry as VectorStrokeEntry).width}
													onChange={(w) => patchStroke(row.id, { width: w }, false)}
													onCommit={(w) => patchStroke(row.id, { width: w }, true)}
												/>
											)}
											<button
												type="button"
												title={tr('Move up in stack')}
												aria-label={tr('Move entry up')}
												disabled={idx === 0}
												onClick={() => moveDisplayRow(idx, idx - 1)}
												className="text-ink-faint hover:text-ink disabled:opacity-25"
											>
												<ArrowUp className="h-3 w-3" aria-hidden="true" />
											</button>
											<button
												type="button"
												title={tr('Move down in stack')}
												aria-label={tr('Move entry down')}
												disabled={idx === displayRows.length - 1}
												onClick={() => moveDisplayRow(idx, idx + 1)}
												className="text-ink-faint hover:text-ink disabled:opacity-25"
											>
												<ArrowDown className="h-3 w-3" aria-hidden="true" />
											</button>
											<button
												type="button"
												title={tr('Delete entry')}
												aria-label={tr('Delete entry')}
												onClick={() => removeEntry(row.kind, row.id)}
												className="text-ink-faint hover:text-danger"
											>
												<Trash2 className="h-3 w-3" aria-hidden="true" />
											</button>
										</div>

										{/* Expanded Entry Details */}
										{isExp && !isStroke && (
											<div className="border-border-subtle space-y-1.5 border-t px-2 py-1.5">
												<div className="flex items-center justify-between gap-1.5">
													<div className="ds-segmented">
														<button
															type="button"
															aria-pressed={entry.paint.kind === 'solid'}
															onClick={() =>
																patchFill(row.id, { paint: { kind: 'solid', color: primaryColor } })
															}
															className="ds-segmented-btn h-5 px-1.5 text-[9.5px]"
														>
															{tr('Solid')}
														</button>
														<button
															type="button"
															aria-pressed={entry.paint.kind === 'linear-gradient'}
															onClick={() =>
																patchFill(row.id, {
																	paint: {
																		kind: 'linear-gradient',
																		x1: 0,
																		y1: 0,
																		x2: 1,
																		y2: 1,
																		units: 'objectBoundingBox',
																		stops: [
																			{ offset: 0, color: primaryColor },
																			{ offset: 1, color: '#201815' }
																		]
																	}
																})
															}
															className="ds-segmented-btn h-5 px-1.5 text-[9.5px]"
														>
															{tr('Grad')}
														</button>
													</div>
													{entry.paint.kind === 'linear-gradient' && (
														<label className="flex items-center gap-1">
															<span className="text-ink-muted text-[9.5px]">{tr('End')}</span>
															<input
																type="color"
																aria-label={tr('Gradient end color')}
																value={safeHex(
																	entry.paint.stops[entry.paint.stops.length - 1]?.color,
																	'#201815'
																)}
																onChange={(e) => {
																	if (entry.paint.kind !== 'linear-gradient') return
																	const stops = entry.paint.stops.map((st, si, arr) =>
																		si === arr.length - 1 ? { ...st, color: e.target.value } : st
																	)
																	patchFill(row.id, { paint: { ...entry.paint, stops } }, false)
																}}
																onBlur={() => commitApp(appearance, true, 'Fill Gradient')}
																className="h-4 w-5 cursor-pointer border-0 bg-transparent"
															/>
														</label>
													)}
													<select
														aria-label={tr('Fill blend mode')}
														value={entry.blendMode}
														onChange={(e) =>
															patchFill(row.id, { blendMode: e.target.value as BlendMode })
														}
														className="bg-well border-border-subtle h-5 rounded border px-1 text-[9.5px]"
													>
														{APPEARANCE_BLENDS.map((bm) => (
															<option key={bm} value={bm}>
																{bm}
															</option>
														))}
													</select>
												</div>
												<StudioSlider
													label="Opacity"
													value={entry.opacity}
													defaultValue={1}
													min={0}
													max={1}
													step={0.05}
													displayScale={100}
													decimals={0}
													unit="%"
													labelClassName="text-ink-muted w-12 shrink-0"
													readoutClassName="font-mono-num w-8 shrink-0 text-right"
													onChange={(v) => patchFill(row.id, { opacity: v }, false)}
													onCommit={(v) => patchFill(row.id, { opacity: v }, true)}
												/>
												{globalSwatches.length > 0 && (
													<div className="flex items-center gap-1">
														<span className="text-ink-muted text-[9.5px]">{tr('Global:')}</span>
														{globalSwatches.map((sw) => (
															<button
																key={sw.id}
																type="button"
																title={`Link to Global Swatch ${sw.name}`}
																onClick={() =>
																	patchFill(row.id, {
																		paint: { kind: 'solid', color: sw.hex, globalSwatchId: sw.id }
																	})
																}
																style={{ backgroundColor: sw.hex }}
																className="border-border-strong relative h-4 w-4 rounded-[2px] border"
															>
																<span className="pointer-events-none absolute right-0 bottom-0 h-0 w-0 border-b-[5px] border-l-[5px] border-b-white border-l-transparent" />
															</button>
														))}
													</div>
												)}
											</div>
										)}

										{isExp &&
											isStroke &&
											(() => {
												const st = row.entry as VectorStrokeEntry
												const dashKind = !st.dashArray?.length
													? 'solid'
													: st.dashArray[0]! <= 3
														? 'dotted'
														: 'dashed'
												const curBrushId = st.brush?.presetId ?? 'uniform'
												return (
													<div className="border-border-subtle space-y-1.5 border-t px-2 py-1.5">
														{/* Align + Blend */}
														<div className="flex items-center justify-between gap-1">
															<div
																className="ds-segmented"
																role="group"
																aria-label={tr('Stroke alignment')}
															>
																{(
																	[
																		['center', 'Center'],
																		['inside', 'Inside'],
																		['outside', 'Outside']
																	] as const
																).map(([al, lbl]) => (
																	<button
																		key={al}
																		type="button"
																		aria-pressed={st.align === al}
																		onClick={() =>
																			patchStroke(row.id, { align: al as VectorStrokeAlign })
																		}
																		className="ds-segmented-btn h-5 px-1.5 text-[9.5px]"
																	>
																		{lbl}
																	</button>
																))}
															</div>
															<select
																aria-label={tr('Stroke blend mode')}
																value={st.blendMode}
																onChange={(e) =>
																	patchStroke(row.id, { blendMode: e.target.value as BlendMode })
																}
																className="bg-well border-border-subtle h-5 rounded border px-1 text-[9.5px]"
															>
																{APPEARANCE_BLENDS.map((bm) => (
																	<option key={bm} value={bm}>
																		{bm}
																	</option>
																))}
															</select>
														</div>

														{/* Cap & Join */}
														<div className="grid grid-cols-2 gap-1">
															<div className="ds-segmented">
																{(['butt', 'round', 'square'] as const).map((cap) => (
																	<button
																		key={cap}
																		type="button"
																		aria-pressed={st.cap === cap}
																		onClick={() => patchStroke(row.id, { cap })}
																		className="ds-segmented-btn h-5 flex-1 px-1 text-[9px] capitalize"
																	>
																		{cap === 'square' ? tr('Sq') : cap}
																	</button>
																))}
															</div>
															<div className="ds-segmented">
																{(['miter', 'round', 'bevel'] as const).map((join) => (
																	<button
																		key={join}
																		type="button"
																		aria-pressed={st.join === join}
																		onClick={() => patchStroke(row.id, { join })}
																		className="ds-segmented-btn h-5 flex-1 px-1 text-[9px] capitalize"
																	>
																		{join}
																	</button>
																))}
															</div>
														</div>

														{/* Dash + Corner Align */}
														<div className="flex items-center justify-between gap-1">
															<div className="ds-segmented">
																{(
																	[
																		['solid', 'Solid', undefined],
																		[
																			'dashed',
																			'Dash',
																			[
																				Math.max(12, Math.round(st.width * 1.4)),
																				Math.max(8, Math.round(st.width * 1.15))
																			]
																		],
																		['dotted', 'Dot', [2, Math.max(6, Math.round(st.width * 1.2))]]
																	] as const
																).map(([k, lbl, arr]) => (
																	<button
																		key={k}
																		type="button"
																		aria-pressed={dashKind === k}
																		onClick={() =>
																			patchStroke(row.id, {
																				dashArray: arr ? [...arr] : undefined
																			})
																		}
																		className="ds-segmented-btn h-5 px-1.5 text-[9.5px]"
																	>
																		{lbl}
																	</button>
																))}
															</div>
															{dashKind !== 'solid' && (
																<button
																	type="button"
																	aria-pressed={Boolean(st.dashAlignToCorners)}
																	title={tr('Align dashes symmetrically to corners')}
																	onClick={() =>
																		patchStroke(row.id, {
																			dashAlignToCorners: !st.dashAlignToCorners
																		})
																	}
																	className={`h-5 rounded border px-1.5 text-[9.5px] ${
																		st.dashAlignToCorners
																			? 'bg-accent-soft text-accent border-transparent font-medium'
																			: 'border-border-subtle hover:bg-hover text-ink-muted'
																	}`}
																>
																	{tr('Corners')}
																</button>
															)}
														</div>

														{/* Start & End Markers (Arrowheads) */}
														<div className="grid grid-cols-2 gap-1">
															<label className="flex items-center gap-1">
																<span className="text-ink-muted text-[9.5px]">{tr('Start')}</span>
																<select
																	aria-label={tr('Start marker')}
																	value={st.startMarker ?? 'none'}
																	onChange={(e) =>
																		patchStroke(row.id, {
																			startMarker: e.target.value as VectorMarkerKind
																		})
																	}
																	className="bg-well border-border-subtle h-5 min-w-0 flex-1 rounded border px-1 text-[9.5px]"
																>
																	{MARKER_OPTIONS.map((m) => (
																		<option key={m.id} value={m.id}>
																			{m.label}
																		</option>
																	))}
																</select>
															</label>
															<label className="flex items-center gap-1">
																<span className="text-ink-muted text-[9.5px]">{tr('End')}</span>
																<select
																	aria-label={tr('End marker')}
																	value={st.endMarker ?? 'none'}
																	onChange={(e) =>
																		patchStroke(row.id, {
																			endMarker: e.target.value as VectorMarkerKind
																		})
																	}
																	className="bg-well border-border-subtle h-5 min-w-0 flex-1 rounded border px-1 text-[9.5px]"
																>
																	{MARKER_OPTIONS.map((m) => (
																		<option key={m.id} value={m.id}>
																			{m.label}
																		</option>
																	))}
																</select>
															</label>
														</div>

														{/* Width Profile & Vector Brush */}
														<div className="grid grid-cols-2 gap-1">
															<label className="flex flex-col gap-0.5">
																<span className="text-ink-faint text-[9px] uppercase">
																	{tr('Profile')}
																</span>
																<select
																	aria-label={tr('Width profile')}
																	value={detectWidthProfilePresetId(st.widthProfile, st.width)}
																	onChange={(e) => {
																		const val = e.target.value
																		if (val === 'custom') return
																		patchStroke(row.id, {
																			widthProfile: buildWidthProfileFromPreset(val, st.width)
																		})
																	}}
																	className="bg-well border-border-subtle h-5 rounded border px-1 text-[9.5px]"
																>
																	{WIDTH_PROFILE_PRESETS.map((p) => (
																		<option key={p.id} value={p.id}>
																			{p.name}
																		</option>
																	))}
																	{detectWidthProfilePresetId(st.widthProfile, st.width) ===
																		'custom' && (
																		<option value="custom">
																			{tr('Custom (')}
																			{st.widthProfile!.length})
																		</option>
																	)}
																</select>
															</label>
															<label className="flex flex-col gap-0.5">
																<span className="text-ink-faint text-[9px] uppercase">
																	{tr('Brush')}
																</span>
																<select
																	aria-label={tr('Vector brush')}
																	value={curBrushId}
																	onChange={(e) => {
																		const found = VECTOR_BRUSH_PRESETS.find(
																			(b) => b.id === e.target.value
																		)
																		patchStroke(row.id, {
																			brush:
																				found && found.spec.kind !== 'uniform'
																					? { ...found.spec }
																					: undefined
																		})
																	}}
																	className="bg-well border-border-subtle h-5 rounded border px-1 text-[9.5px]"
																>
																	{VECTOR_BRUSH_PRESETS.map((b) => (
																		<option key={b.id} value={b.id}>
																			{b.name}
																		</option>
																	))}
																</select>
															</label>
														</div>

														<StudioSlider
															label="Opacity"
															value={st.opacity}
															defaultValue={1}
															min={0}
															max={1}
															step={0.05}
															displayScale={100}
															decimals={0}
															unit="%"
															labelClassName="text-ink-muted w-12 shrink-0"
															readoutClassName="font-mono-num w-8 shrink-0 text-right"
															onChange={(v) => patchStroke(row.id, { opacity: v }, false)}
															onCommit={(v) => patchStroke(row.id, { opacity: v }, true)}
														/>
													</div>
												)
											})()}
									</div>
								)
							})}
						</div>

						{/* Live Non-Destructive Vector Effects */}
						{effects.length > 0 && (
							<div className="space-y-1">
								{effects.map((fx) => (
									<div
										key={fx.id}
										className="bg-surface border-border-subtle space-y-1 rounded border px-2 py-1.5"
									>
										<div className="flex items-center justify-between gap-1">
											<div className="flex items-center gap-1.5">
												<button
													type="button"
													aria-label={fx.enabled ? tr('Disable effect') : tr('Enable effect')}
													onClick={() => patchEffect(fx.id, { enabled: !fx.enabled })}
													className="text-ink-muted hover:text-ink"
												>
													{fx.enabled ? (
														<Eye className="h-3 w-3" aria-hidden="true" />
													) : (
														<EyeOff className="h-3 w-3 opacity-40" aria-hidden="true" />
													)}
												</button>
												<Sparkles className="text-accent h-3 w-3" aria-hidden="true" />
												<span className="font-medium">{EFFECT_LABELS[fx.kind]}</span>
											</div>
											<button
												type="button"
												aria-label={tr('Remove effect')}
												onClick={() => removeEffect(fx.id)}
												className="text-ink-faint hover:text-danger"
											>
												<Trash2 className="h-3 w-3" aria-hidden="true" />
											</button>
										</div>

										{fx.kind === 'offset-path' && (
											<div className="space-y-1">
												<StudioSlider
													label="Offset"
													value={fx.offsetPx ?? 12}
													defaultValue={12}
													min={-60}
													max={60}
													step={1}
													decimals={0}
													unit="px"
													labelClassName="text-ink-muted w-12 shrink-0"
													readoutClassName="font-mono-num w-9 shrink-0 text-right"
													onChange={(v) => patchEffect(fx.id, { offsetPx: v }, false)}
													onCommit={(v) => patchEffect(fx.id, { offsetPx: v }, true)}
												/>
												<div className="ds-segmented w-full">
													{(['miter', 'round', 'bevel'] as const).map((j) => (
														<button
															key={j}
															type="button"
															aria-pressed={(fx.join ?? 'round') === j}
															onClick={() => patchEffect(fx.id, { join: j as VectorStrokeJoin })}
															className="ds-segmented-btn h-5 flex-1 text-[9.5px] capitalize"
														>
															{j}
														</button>
													))}
												</div>
											</div>
										)}

										{(fx.kind === 'zig-zag' || fx.kind === 'roughen') && (
											<div className="space-y-1">
												<StudioSlider
													label="Size"
													value={fx.sizePx ?? 10}
													defaultValue={10}
													min={1}
													max={48}
													step={1}
													decimals={0}
													unit="px"
													labelClassName="text-ink-muted w-12 shrink-0"
													readoutClassName="font-mono-num w-8 shrink-0 text-right"
													onChange={(v) => patchEffect(fx.id, { sizePx: v }, false)}
													onCommit={(v) => patchEffect(fx.id, { sizePx: v }, true)}
												/>
												<StudioSlider
													label="Detail"
													value={fx.detail ?? 4}
													defaultValue={4}
													min={1}
													max={16}
													step={1}
													decimals={0}
													labelClassName="text-ink-muted w-12 shrink-0"
													readoutClassName="font-mono-num w-8 shrink-0 text-right"
													onChange={(v) => patchEffect(fx.id, { detail: v }, false)}
													onCommit={(v) => patchEffect(fx.id, { detail: v }, true)}
												/>
												<div className="ds-segmented w-full">
													<button
														type="button"
														aria-pressed={!fx.smooth}
														onClick={() => patchEffect(fx.id, { smooth: false })}
														className="ds-segmented-btn h-5 flex-1 text-[9.5px]"
													>
														{tr('Corner')}
													</button>
													<button
														type="button"
														aria-pressed={Boolean(fx.smooth)}
														onClick={() => patchEffect(fx.id, { smooth: true })}
														className="ds-segmented-btn h-5 flex-1 text-[9.5px]"
													>
														{tr('Smooth')}
													</button>
												</div>
											</div>
										)}

										{fx.kind === 'pucker-bloat' && (
											<StudioSlider
												label="Amount"
												value={fx.amountPct ?? 45}
												defaultValue={45}
												min={-100}
												max={100}
												step={1}
												decimals={0}
												unit="%"
												labelClassName="text-ink-muted w-12 shrink-0"
												readoutClassName="font-mono-num w-9 shrink-0 text-right"
												onChange={(v) => patchEffect(fx.id, { amountPct: v }, false)}
												onCommit={(v) => patchEffect(fx.id, { amountPct: v }, true)}
											/>
										)}

										{fx.kind === 'twist' && (
											<StudioSlider
												label="Angle"
												value={fx.angleDeg ?? 60}
												defaultValue={60}
												min={-240}
												max={240}
												step={5}
												decimals={0}
												unit="°"
												labelClassName="text-ink-muted w-12 shrink-0"
												readoutClassName="font-mono-num w-9 shrink-0 text-right"
												onChange={(v) => patchEffect(fx.id, { angleDeg: v }, false)}
												onCommit={(v) => patchEffect(fx.id, { angleDeg: v }, true)}
											/>
										)}

										{fx.kind === 'transform-copy' && (
											<div className="space-y-1">
												<StudioSlider
													label="Copies"
													value={fx.copies ?? 3}
													defaultValue={3}
													min={1}
													max={12}
													step={1}
													decimals={0}
													labelClassName="text-ink-muted w-12 shrink-0"
													readoutClassName="font-mono-num w-8 shrink-0 text-right"
													onChange={(v) => patchEffect(fx.id, { copies: v }, false)}
													onCommit={(v) => patchEffect(fx.id, { copies: v }, true)}
												/>
												<StudioSlider
													label="Move X"
													value={fx.moveX ?? 18}
													defaultValue={18}
													min={-80}
													max={80}
													step={2}
													decimals={0}
													unit="px"
													labelClassName="text-ink-muted w-12 shrink-0"
													readoutClassName="font-mono-num w-8 shrink-0 text-right"
													onChange={(v) => patchEffect(fx.id, { moveX: v }, false)}
													onCommit={(v) => patchEffect(fx.id, { moveX: v }, true)}
												/>
												<StudioSlider
													label="Rotate"
													value={fx.rotateDeg ?? 8}
													defaultValue={8}
													min={-45}
													max={45}
													step={1}
													decimals={0}
													unit="°"
													labelClassName="text-ink-muted w-12 shrink-0"
													readoutClassName="font-mono-num w-8 shrink-0 text-right"
													onChange={(v) => patchEffect(fx.id, { rotateDeg: v }, false)}
													onCommit={(v) => patchEffect(fx.id, { rotateDeg: v }, true)}
												/>
											</div>
										)}
									</div>
								))}
							</div>
						)}

						{/* Add Fill / Stroke / Live Vector Effect Bar */}
						<div className="relative flex items-center gap-1">
							<button
								type="button"
								onClick={addFill}
								className="border-border-subtle bg-panel hover:bg-hover flex h-6 flex-1 items-center justify-center gap-1 rounded border text-[10px]"
							>
								<Plus className="h-3 w-3" aria-hidden="true" />
								<span>{tr('Fill')}</span>
							</button>
							<button
								type="button"
								onClick={addStroke}
								className="border-border-subtle bg-panel hover:bg-hover flex h-6 flex-1 items-center justify-center gap-1 rounded border text-[10px]"
							>
								<Plus className="h-3 w-3" aria-hidden="true" />
								<span>{tr('Stroke')}</span>
							</button>
							<button
								type="button"
								aria-expanded={fxMenuOpen}
								onClick={() => setFxMenuOpen((v) => !v)}
								className="border-border-subtle bg-panel hover:bg-hover flex h-6 flex-1 items-center justify-center gap-1 rounded border text-[10px]"
							>
								<Sparkles className="text-accent h-3 w-3" aria-hidden="true" />
								<span>FX</span>
							</button>

							{fxMenuOpen && (
								<div className="floating-panel border-border-strong absolute right-0 bottom-7 z-40 w-44 space-y-0.5 rounded-md border p-1 shadow-lg">
									{(Object.keys(EFFECT_LABELS) as VectorEffectKind[]).map((kind) => (
										<button
											key={kind}
											type="button"
											onClick={() => addEffect(kind)}
											className="hover:bg-hover text-ink flex w-full items-center gap-1.5 rounded px-2 py-1 text-left text-[10.5px]"
										>
											<Sparkles className="text-accent h-3 w-3 shrink-0" aria-hidden="true" />
											<span>{EFFECT_LABELS[kind]}</span>
										</button>
									))}
								</div>
							)}
						</div>

						{/* Variable Width (Shift+W), Offset Path, Outline Stroke & Expand Appearance */}
						{layer.shapeSpec && (
							<div className="grid grid-cols-4 gap-1">
								<button
									type="button"
									aria-pressed={widthToolActive}
									title={tr('Variable-Width Stroke Tool (Shift+W)')}
									onClick={toggleWidthTool}
									className={`h-6 rounded border px-1 text-[9.5px] font-medium ${
										widthToolActive
											? 'bg-accent-soft text-accent border-transparent'
											: 'border-border-subtle bg-panel hover:bg-hover text-ink'
									}`}
								>
									{tr('Width')}
								</button>
								<button
									type="button"
									title={tr('Offset Path (+ / -)')}
									onClick={() => setOffsetPathDialogOpen(true)}
									className="border-border-subtle bg-panel hover:bg-hover h-6 rounded border px-1 text-[9.5px]"
								>
									{tr('Offset…')}
								</button>
								<button
									type="button"
									title={tr('Convert stroke into editable filled vector outline')}
									onClick={() => outlineLayerStroke(layer.id)}
									className="border-border-subtle bg-panel hover:bg-hover h-6 rounded border px-1 text-[9.5px]"
								>
									{tr('Outline')}
								</button>
								<button
									type="button"
									title={tr('Expand live Appearance effects, fills & strokes into editable paths')}
									onClick={() => expandLayerAppearance(layer.id)}
									className="border-border-subtle bg-panel hover:bg-hover h-6 rounded border px-1 text-[9.5px]"
								>
									{tr('Expand')}
								</button>
							</div>
						)}
					</div>
				)}
			</div>

			{/* Graphic Styles Strip */}
			<div className="border-border-subtle border-t pt-2">
				<div className="flex items-center justify-between">
					<button
						type="button"
						onClick={() => setStylesOpen((o) => !o)}
						className="text-ink-faint hover:text-ink flex items-center gap-1 text-[10px] font-semibold tracking-wider uppercase"
					>
						{stylesOpen ? (
							<ChevronDown className="h-3 w-3" aria-hidden="true" />
						) : (
							<ChevronRight className="h-3 w-3" aria-hidden="true" />
						)}
						<span>{tr('Graphic Styles')}</span>
					</button>
					<button
						type="button"
						title={tr('Save current Appearance as reusable Graphic Style')}
						onClick={() => saveGraphicStyleFromLayer(layer.id)}
						className="border-border-subtle hover:bg-hover text-ink-muted hover:text-ink flex items-center gap-1 rounded border px-1.5 py-0.5 text-[9.5px]"
					>
						<BookmarkPlus className="h-3 w-3" aria-hidden="true" />
						<span>{tr('Save')}</span>
					</button>
				</div>

				{stylesOpen && (
					<div className="mt-1.5 grid grid-cols-5 gap-1">
						{allGraphicStyles.map((gs) => {
							const f0 = gs.appearance.fills.find((f) => f.visible)
							const f1 = gs.appearance.fills.filter((f) => f.visible)[1]
							const s0 = gs.appearance.strokes.find((s) => s.visible && s.width > 0)
							const bgStyle =
								f0?.paint.kind === 'linear-gradient'
									? `linear-gradient(135deg, ${f0.paint.stops[0]?.color ?? '#e58e45'}, ${f0.paint.stops[f0.paint.stops.length - 1]?.color ?? '#c4681e'})`
									: f0?.paint.kind === 'solid'
										? f0.paint.color
										: 'transparent'
							const strokeCol =
								s0?.paint.kind === 'solid'
									? s0.paint.color
									: s0?.paint.kind === 'linear-gradient'
										? (s0.paint.stops[0]?.color ?? '#c4681e')
										: 'var(--ds-border-strong)'
							const isGlass = gs.id.includes('glass')
							return (
								<div key={gs.id} className="group relative">
									<button
										type="button"
										title={`${gs.name} — click to apply`}
										onClick={() => applyGraphicStyleToLayer(layer.id, gs.id)}
										className="bg-well border-border-subtle hover:border-border-strong flex h-8 w-full flex-col items-center justify-center rounded border p-1 transition-colors"
									>
										<span
											style={{
												background: bgStyle,
												opacity: f0 ? Math.max(0.55, f0.opacity) : 1,
												borderColor: strokeCol,
												borderWidth: s0
													? Math.min(2.5, Math.max(1, Math.round(s0.width / 2.5)))
													: 1,
												borderStyle: s0?.dashArray?.length ? 'dashed' : 'solid',
												boxShadow: isGlass
													? 'inset 0 1px 0 rgba(255,253,249,0.55), 0 1px 2px rgba(20,14,10,0.2)'
													: undefined
											}}
											className="relative flex h-4 w-7 items-center justify-center overflow-hidden rounded-[4px]"
										>
											{isGlass && f1 && (
												<span
													aria-hidden="true"
													className="pointer-events-none absolute inset-x-0 top-0 h-1/2 bg-gradient-to-b from-white/35 to-transparent"
												/>
											)}
											{gs.appearance.effects?.some((e) => e.enabled) && (
												<Wand2 className="h-2.5 w-2.5 text-white drop-shadow" aria-hidden="true" />
											)}
										</span>
									</button>
									{!gs.builtIn && (
										<button
											type="button"
											aria-label={`Delete style ${gs.name}`}
											onClick={() => deleteGraphicStyle(gs.id)}
											className="bg-panel text-ink-faint hover:text-danger absolute -top-1 -right-1 hidden h-3.5 w-3.5 items-center justify-center rounded-full shadow group-hover:flex"
										>
											<Trash2 className="h-2 w-2" aria-hidden="true" />
										</button>
									)}
								</div>
							)
						})}
					</div>
				)}
			</div>

			{/* Phase 4: Live Blend, Repeaters (Radial / Grid / Mirror) & Envelope Warp */}
			<div className="border-border-subtle border-t pt-2">
				<button
					type="button"
					onClick={() => setPhase4Open((o) => !o)}
					className="text-ink-faint hover:text-ink flex w-full items-center gap-1 text-[10px] font-semibold tracking-wider uppercase"
				>
					{phase4Open ? (
						<ChevronDown className="h-3 w-3" aria-hidden="true" />
					) : (
						<ChevronRight className="h-3 w-3" aria-hidden="true" />
					)}
					<span>
						{tr('Repeat & Warp')}
						{activeBlend ? tr(' · Blend') : ''}
					</span>
				</button>

				{phase4Open && (
					<div className="mt-1.5 space-y-2 text-[10.5px]">
						{/* Active Live Blend Controls */}
						{activeBlend && (
							<div className="bg-surface border-border-subtle space-y-1.5 rounded border p-2">
								<div className="flex items-center justify-between">
									<span className="text-accent font-semibold">{tr('Live Blend')}</span>
									<button
										type="button"
										onClick={() => expandVectorBlend(layer.id)}
										className="border-border-subtle hover:bg-hover rounded border px-1.5 py-0.5 text-[9.5px]"
									>
										{tr('Expand')}
									</button>
								</div>
								<div className="ds-segmented w-full">
									{(
										[
											['smooth-color', 'Smooth'],
											['steps', 'Steps'],
											['distance', 'Dist']
										] as ReadonlyArray<[VectorBlendSpacing, string]>
									).map(([id, lbl]) => (
										<button
											key={id}
											type="button"
											aria-pressed={activeBlend.spacing === id}
											onClick={() => updateVectorBlendSpec(layer.id, { spacing: id }, true)}
											className="ds-segmented-btn h-5 flex-1 text-[9.5px]"
										>
											{lbl}
										</button>
									))}
								</div>
								{activeBlend.spacing === 'steps' && (
									<StudioSlider
										label="Steps"
										value={activeBlend.steps}
										defaultValue={8}
										min={1}
										max={64}
										step={1}
										decimals={0}
										labelClassName="text-ink-muted w-12 shrink-0"
										readoutClassName="font-mono-num w-8 shrink-0 text-right"
										onChange={(v) => updateVectorBlendSpec(layer.id, { steps: v }, false)}
										onCommit={(v) => updateVectorBlendSpec(layer.id, { steps: v }, true)}
									/>
								)}
								{activeBlend.spacing === 'distance' && (
									<StudioSlider
										label="Dist"
										value={activeBlend.distancePx}
										defaultValue={16}
										min={4}
										max={120}
										step={1}
										decimals={0}
										unit="px"
										labelClassName="text-ink-muted w-12 shrink-0"
										readoutClassName="font-mono-num w-9 shrink-0 text-right"
										onChange={(v) => updateVectorBlendSpec(layer.id, { distancePx: v }, false)}
										onCommit={(v) => updateVectorBlendSpec(layer.id, { distancePx: v }, true)}
									/>
								)}
								<div className="flex items-center justify-between gap-1">
									<label className="flex cursor-pointer items-center gap-1 text-[10px]">
										<input
											type="checkbox"
											checked={activeBlend.orientToPath}
											onChange={(e) =>
												updateVectorBlendSpec(layer.id, { orientToPath: e.target.checked }, true)
											}
										/>
										<span>{tr('Orient')}</span>
									</label>
									<div className="flex gap-1">
										<button
											type="button"
											title={tr('Reverse Blend Spine direction')}
											onClick={() => reverseVectorBlendSpine(layer.id)}
											className="border-border-subtle hover:bg-hover rounded border px-1.5 py-0.5 text-[9.5px]"
										>
											{tr('Rev Spine')}
										</button>
										<button
											type="button"
											title={tr('Reverse Front-to-Back order')}
											onClick={() => reverseVectorBlendOrder(layer.id)}
											className="border-border-subtle hover:bg-hover rounded border px-1.5 py-0.5 text-[9.5px]"
										>
											{tr('Rev Order')}
										</button>
									</div>
								</div>
							</div>
						)}

						{/* Live Repeaters: Radial | Grid | Mirror */}
						<div className="space-y-1">
							<div className="flex items-center justify-between">
								<span className="text-ink-muted text-[10px]">{tr('Repeat')}</span>
								{activeRepeat && (
									<div className="flex gap-1">
										<button
											type="button"
											onClick={() => expandLayerVectorRepeat(layer.id)}
											className="border-border-subtle hover:bg-hover rounded border px-1.5 py-0.5 text-[9px]"
										>
											{tr('Expand')}
										</button>
										<button
											type="button"
											onClick={() => setLayerVectorRepeat(layer.id, undefined, true)}
											className="text-ink-faint hover:text-danger px-1 text-[9px]"
										>
											{tr('Off')}
										</button>
									</div>
								)}
							</div>
							<div className="ds-segmented w-full">
								{(['radial', 'grid', 'mirror'] as readonly VectorRepeatKind[]).map((rk) => (
									<button
										key={rk}
										type="button"
										aria-pressed={activeRepeat?.kind === rk}
										onClick={() =>
											setLayerVectorRepeat(
												layer.id,
												activeRepeat?.kind === rk ? undefined : createDefaultVectorRepeat(rk),
												true
											)
										}
										className="ds-segmented-btn h-5 flex-1 text-[9.5px] capitalize"
									>
										{rk}
									</button>
								))}
							</div>

							{activeRepeat?.kind === 'radial' && (
								<div className="bg-surface border-border-subtle space-y-1 rounded border p-1.5">
									<StudioSlider
										label="Count"
										value={activeRepeat.count ?? 8}
										defaultValue={8}
										min={2}
										max={36}
										step={1}
										decimals={0}
										labelClassName="text-ink-muted w-12 shrink-0"
										readoutClassName="font-mono-num w-8 shrink-0 text-right"
										onChange={(v) =>
											setLayerVectorRepeat(layer.id, { ...activeRepeat, count: v }, false)
										}
										onCommit={(v) =>
											setLayerVectorRepeat(layer.id, { ...activeRepeat, count: v }, true)
										}
									/>
									<StudioSlider
										label="Radius"
										value={activeRepeat.radiusPx ?? 90}
										defaultValue={90}
										min={0}
										max={320}
										step={2}
										decimals={0}
										unit="px"
										labelClassName="text-ink-muted w-12 shrink-0"
										readoutClassName="font-mono-num w-9 shrink-0 text-right"
										onChange={(v) =>
											setLayerVectorRepeat(layer.id, { ...activeRepeat, radiusPx: v }, false)
										}
										onCommit={(v) =>
											setLayerVectorRepeat(layer.id, { ...activeRepeat, radiusPx: v }, true)
										}
									/>
								</div>
							)}

							{activeRepeat?.kind === 'grid' && (
								<div className="bg-surface border-border-subtle space-y-1 rounded border p-1.5">
									<StudioSlider
										label="Cols"
										value={activeRepeat.cols ?? 3}
										defaultValue={3}
										min={1}
										max={8}
										step={1}
										decimals={0}
										labelClassName="text-ink-muted w-12 shrink-0"
										readoutClassName="font-mono-num w-8 shrink-0 text-right"
										onChange={(v) =>
											setLayerVectorRepeat(layer.id, { ...activeRepeat, cols: v }, false)
										}
										onCommit={(v) =>
											setLayerVectorRepeat(layer.id, { ...activeRepeat, cols: v }, true)
										}
									/>
									<StudioSlider
										label="Rows"
										value={activeRepeat.rows ?? 3}
										defaultValue={3}
										min={1}
										max={8}
										step={1}
										decimals={0}
										labelClassName="text-ink-muted w-12 shrink-0"
										readoutClassName="font-mono-num w-8 shrink-0 text-right"
										onChange={(v) =>
											setLayerVectorRepeat(layer.id, { ...activeRepeat, rows: v }, false)
										}
										onCommit={(v) =>
											setLayerVectorRepeat(layer.id, { ...activeRepeat, rows: v }, true)
										}
									/>
									<StudioSlider
										label="Gap"
										value={activeRepeat.gapX ?? 24}
										defaultValue={24}
										min={-40}
										max={160}
										step={2}
										decimals={0}
										unit="px"
										labelClassName="text-ink-muted w-12 shrink-0"
										readoutClassName="font-mono-num w-9 shrink-0 text-right"
										onChange={(v) =>
											setLayerVectorRepeat(layer.id, { ...activeRepeat, gapX: v, gapY: v }, false)
										}
										onCommit={(v) =>
											setLayerVectorRepeat(layer.id, { ...activeRepeat, gapX: v, gapY: v }, true)
										}
									/>
								</div>
							)}

							{activeRepeat?.kind === 'mirror' && (
								<div className="bg-surface border-border-subtle space-y-1 rounded border p-1.5">
									<StudioSlider
										label="Offset"
										value={activeRepeat.axisOffsetPx ?? 24}
										defaultValue={24}
										min={-120}
										max={200}
										step={2}
										decimals={0}
										unit="px"
										labelClassName="text-ink-muted w-12 shrink-0"
										readoutClassName="font-mono-num w-9 shrink-0 text-right"
										onChange={(v) =>
											setLayerVectorRepeat(layer.id, { ...activeRepeat, axisOffsetPx: v }, false)
										}
										onCommit={(v) =>
											setLayerVectorRepeat(layer.id, { ...activeRepeat, axisOffsetPx: v }, true)
										}
									/>
									<StudioSlider
										label="Angle"
										value={activeRepeat.axisAngleDeg ?? 0}
										defaultValue={0}
										min={-90}
										max={90}
										step={1}
										decimals={0}
										unit="°"
										labelClassName="text-ink-muted w-12 shrink-0"
										readoutClassName="font-mono-num w-9 shrink-0 text-right"
										onChange={(v) =>
											setLayerVectorRepeat(layer.id, { ...activeRepeat, axisAngleDeg: v }, false)
										}
										onCommit={(v) =>
											setLayerVectorRepeat(layer.id, { ...activeRepeat, axisAngleDeg: v }, true)
										}
									/>
								</div>
							)}
						</div>

						{/* Non-Destructive Envelope Distort / Warp */}
						<div className="space-y-1">
							<div className="flex items-center justify-between gap-1">
								<span className="text-ink-muted text-[10px]">{tr('Envelope Warp')}</span>
								{activeEnvelope && (
									<div className="flex gap-1">
										<button
											type="button"
											onClick={() => expandLayerVectorEnvelope(layer.id)}
											className="border-border-subtle hover:bg-hover rounded border px-1.5 py-0.5 text-[9px]"
										>
											{tr('Expand')}
										</button>
										<button
											type="button"
											onClick={() => setLayerVectorEnvelope(layer.id, undefined, true)}
											className="text-ink-faint hover:text-danger px-1 text-[9px]"
										>
											{tr('Off')}
										</button>
									</div>
								)}
							</div>
							<select
								aria-label={tr('Envelope Warp Preset')}
								value={activeEnvelope?.enabled ? activeEnvelope.preset : ''}
								onChange={(e) => {
									const val = e.target.value as VectorWarpPreset | ''
									if (!val) {
										setLayerVectorEnvelope(layer.id, undefined, true)
									} else {
										const base: VectorEnvelopeSpec =
											activeEnvelope ?? createDefaultVectorEnvelope(val)
										const meshPatch =
											val === 'mesh' && !base.cagePoints
												? {
														cageRows: 3,
														cageCols: 3,
														cagePoints: buildIdentityWarpCage(3, 3)
													}
												: {}
										setLayerVectorEnvelope(
											layer.id,
											{ ...base, ...meshPatch, preset: val, enabled: true },
											true
										)
									}
								}}
								className="ds-select h-6 w-full text-[10px]"
							>
								<option value="">{tr('None (Flat)')}</option>
								{VECTOR_WARP_PRESETS.map((wp) => (
									<option key={wp.id} value={wp.id}>
										{wp.label}
									</option>
								))}
							</select>

							{activeEnvelope?.enabled && (
								<div className="bg-surface border-border-subtle space-y-1 rounded border p-1.5">
									<StudioSlider
										label="Bend"
										value={activeEnvelope.bendPct}
										defaultValue={35}
										min={-100}
										max={100}
										step={1}
										decimals={0}
										unit="%"
										labelClassName="text-ink-muted w-12 shrink-0"
										readoutClassName="font-mono-num w-9 shrink-0 text-right"
										onChange={(v) =>
											setLayerVectorEnvelope(layer.id, { ...activeEnvelope, bendPct: v }, false)
										}
										onCommit={(v) =>
											setLayerVectorEnvelope(layer.id, { ...activeEnvelope, bendPct: v }, true)
										}
									/>
									<StudioSlider
										label="H Dist"
										value={activeEnvelope.horizDistortPct}
										defaultValue={0}
										min={-100}
										max={100}
										step={1}
										decimals={0}
										unit="%"
										labelClassName="text-ink-muted w-12 shrink-0"
										readoutClassName="font-mono-num w-9 shrink-0 text-right"
										onChange={(v) =>
											setLayerVectorEnvelope(
												layer.id,
												{ ...activeEnvelope, horizDistortPct: v },
												false
											)
										}
										onCommit={(v) =>
											setLayerVectorEnvelope(
												layer.id,
												{ ...activeEnvelope, horizDistortPct: v },
												true
											)
										}
									/>
									<StudioSlider
										label="V Dist"
										value={activeEnvelope.vertDistortPct}
										defaultValue={0}
										min={-100}
										max={100}
										step={1}
										decimals={0}
										unit="%"
										labelClassName="text-ink-muted w-12 shrink-0"
										readoutClassName="font-mono-num w-9 shrink-0 text-right"
										onChange={(v) =>
											setLayerVectorEnvelope(
												layer.id,
												{ ...activeEnvelope, vertDistortPct: v },
												false
											)
										}
										onCommit={(v) =>
											setLayerVectorEnvelope(
												layer.id,
												{ ...activeEnvelope, vertDistortPct: v },
												true
											)
										}
									/>
									<div className="ds-segmented w-full">
										{(['horizontal', 'vertical'] as const).map((ax) => (
											<button
												key={ax}
												type="button"
												aria-pressed={activeEnvelope.axis === ax}
												onClick={() =>
													setLayerVectorEnvelope(layer.id, { ...activeEnvelope, axis: ax }, true)
												}
												className="ds-segmented-btn h-5 flex-1 text-[9.5px] capitalize"
											>
												{ax}
											</button>
										))}
									</div>
								</div>
							)}
						</div>
					</div>
				)}
			</div>
		</>
	)
}
