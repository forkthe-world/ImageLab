// Floating Layer Style Studio (Photoshop Parity + Multi-Instance FX)
// -----------------------------------------------------------------
// Description: Non-modal, draggable floating window with zero backdrop dimming so the live
// GPU canvas stays unobstructed, pannable, and zoomable while editing styles, Contour curves,
// Blend If sliders, Global Light, and presets (with single-commit OK/Cancel and live A/B Preview).

import {
	ArrowDown,
	ArrowUp,
	ClipboardCopy,
	ClipboardPaste,
	Copy,
	Download,
	Eye,
	EyeOff,
	GripHorizontal,
	Plus,
	RotateCcw,
	Save,
	Trash2,
	Upload,
	X
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
	ATELIER_STYLE_PRESETS,
	clonePresetEffects,
	loadUserFxPresets,
	parseStylePresetIlfx,
	saveUserFxPresets,
	serializeStylePresetIlfx,
	type LayerStylePreset
} from '../../lib/layerFx/fxPresets'
import {
	createDefaultFxItem,
	DEFAULT_GLOBAL_LIGHT,
	FX_CATALOG,
	getFxCatalogEntry,
	getLayerFxItems,
	isLayerFxMasterEnabled,
	type BevelFxItem,
	type BevelStyle,
	type BevelTechnique,
	type ColorOverlayFxItem,
	type CurlCorner,
	type DepthGroundShadowFxItem,
	type DropShadowFxItem,
	type FoilPalette,
	type FoilShimmerFxItem,
	type FxCatalogEntry,
	type FxKind,
	type FxPatternSpec,
	type GradientOverlayFxItem,
	type InnerGlowFxItem,
	type InnerShadowFxItem,
	type LayerBlendOptions,
	type LayerFxItem,
	type LiquidGlassFxItem,
	type LongShadowFxItem,
	type LongShadowMode,
	type NeonTubeFxItem,
	type OuterGlowFxItem,
	type PatternOverlayFxItem,
	type SatinFxItem,
	type StickerDiecutFxItem,
	type StrokeFxItem
} from '../../lib/layerFx/fxSchema'
import type { Layer, LayerEffects } from '../../lib/types'
import { getActiveDocument, useStudioStore } from '../../store/studioStore'
import { GroupedBlendSelect } from './BlendModePicker'
import { BlendIfSliders } from './fx/BlendIfSliders'
import { ContourEditor } from './fx/ContourEditor'
import { StudioSlider } from './StudioSlider'
import { useTr } from '../../lib/i18n'
import { saveBinaryFile } from '../../lib/platform'

const PANEL_WIDTH = 560
let lastPanelPos: { x: number; y: number } | null = null

function clampPanelPos(x: number, y: number, w = PANEL_WIDTH): { x: number; y: number } {
	if (typeof window === 'undefined') return { x: 24, y: 72 }
	const effW = Math.min(w, window.innerWidth - 16)
	return {
		x: Math.max(8, Math.min(x, window.innerWidth - effW - 8)),
		y: Math.max(8, Math.min(y, window.innerHeight - 64))
	}
}

function defaultPanelPos(): { x: number; y: number } {
	if (lastPanelPos) return clampPanelPos(lastPanelPos.x, lastPanelPos.y)
	if (typeof window === 'undefined') return { x: 24, y: 72 }
	return clampPanelPos(window.innerWidth - PANEL_WIDTH - 16, 72)
}

interface StyleSnapshot {
	layerId: string
	effects: LayerEffects | undefined
	enabledModules: Layer['enabledModules']
	fillOpacity: number | undefined
	blendOptions: LayerBlendOptions | undefined
	opacity: number
	blendMode: Layer['blendMode']
	globalLight: { angle: number; altitude: number }
}

function AngleAltitudeDial({
	angle,
	altitude,
	showAltitude = false,
	onChangeAngle,
	onChangeAltitude,
	onCommit
}: {
	angle: number
	altitude: number
	showAltitude?: boolean
	onChangeAngle: (a: number) => void
	onChangeAltitude?: (alt: number) => void
	onCommit: () => void
}) {
	const svgRef = useRef<SVGSVGElement>(null)
	const updateFromPointer = (clientX: number, clientY: number) => {
		const el = svgRef.current
		if (!el) return
		const rect = el.getBoundingClientRect()
		const cx = rect.left + rect.width * 0.5
		const cy = rect.top + rect.height * 0.5
		const dx = clientX - cx
		const dy = cy - clientY // +Y up matches Photoshop 120° upper-left
		const ang = Math.round(((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360)
		onChangeAngle(ang)
		if (showAltitude && onChangeAltitude) {
			const distNorm = Math.min(1, Math.hypot(dx, dy) / (rect.width * 0.42))
			onChangeAltitude(Math.round((1 - distNorm) * 90))
		}
	}
	const rad = (angle * Math.PI) / 180
	const radius = showAltitude ? 20 * (1 - altitude / 90) : 17
	const px = 26 + Math.cos(rad) * radius
	const py = 26 - Math.sin(rad) * radius

	return (
		<div className="flex items-center gap-2">
			<svg
				ref={svgRef}
				viewBox="0 0 52 52"
				className="bg-well border-border-subtle h-[52px] w-[52px] shrink-0 cursor-crosshair rounded-full border select-none"
				onPointerDown={(e) => {
					e.currentTarget.setPointerCapture(e.pointerId)
					updateFromPointer(e.clientX, e.clientY)
				}}
				onPointerMove={(e) => {
					if (e.buttons !== 1) return
					updateFromPointer(e.clientX, e.clientY)
				}}
				onPointerUp={() => onCommit()}
			>
				<circle
					cx="26"
					cy="26"
					r="20"
					fill="none"
					stroke="currentColor"
					strokeOpacity="0.2"
					strokeWidth="1"
				/>
				<line x1="26" y1="26" x2={px} y2={py} stroke="var(--ds-accent)" strokeWidth="1.5" />
				<circle cx={px} cy={py} r="3" fill="var(--ds-accent)" />
				<circle cx="26" cy="26" r="1.5" fill="currentColor" opacity="0.5" />
			</svg>
			<div className="min-w-0 flex-1 space-y-1">
				<StudioSlider
					label="Angle"
					value={angle}
					defaultValue={120}
					min={0}
					max={360}
					step={1}
					decimals={0}
					unit="°"
					onChange={onChangeAngle}
					onCommit={onCommit}
				/>
				{showAltitude && onChangeAltitude && (
					<StudioSlider
						label="Altitude"
						value={altitude}
						defaultValue={30}
						min={0}
						max={90}
						step={1}
						decimals={0}
						unit="°"
						onChange={onChangeAltitude}
						onCommit={onCommit}
					/>
				)}
			</div>
		</div>
	)
}

function ColorSwatchField({
	label,
	value,
	onChange,
	onCommit
}: {
	label: string
	value: string
	onChange: (hex: string) => void
	onCommit: () => void
}) {
	const tr = useTr()
	return (
		<div className="flex items-center justify-between gap-2">
			<span className="text-ink-muted text-[10.5px]">{tr(label)}</span>
			<label className="border-border-subtle bg-surface flex h-6 cursor-pointer items-center gap-1.5 rounded border px-1.5 text-[10px]">
				<input
					type="color"
					value={value}
					onChange={(e) => onChange(e.target.value)}
					onBlur={onCommit}
					className="h-3.5 w-3.5 cursor-pointer border-0 bg-transparent p-0"
				/>
				<span className="font-mono-num uppercase">{value}</span>
			</label>
		</div>
	)
}

export function LayerStyleDialog() {
	const tr = useTr()
	const dialogState = useStudioStore((s) => s.layerStyleDialogState)
	const closeLayerStyleDialog = useStudioStore((s) => s.closeLayerStyleDialog)
	const activeDoc = useStudioStore((s) => getActiveDocument(s))
	const updateLayer = useStudioStore((s) => s.updateLayer)
	const updateLayerEffects = useStudioStore((s) => s.updateLayerEffects)
	const addLayerFxItem = useStudioStore((s) => s.addLayerFxItem)
	const updateLayerFxItem = useStudioStore((s) => s.updateLayerFxItem)
	const removeLayerFxItem = useStudioStore((s) => s.removeLayerFxItem)
	const duplicateLayerFxItem = useStudioStore((s) => s.duplicateLayerFxItem)
	const reorderLayerFxItem = useStudioStore((s) => s.reorderLayerFxItem)
	const setLayerFxEnabled = useStudioStore((s) => s.setLayerFxEnabled)
	const setLayerFillOpacity = useStudioStore((s) => s.setLayerFillOpacity)
	const updateLayerBlendOptions = useStudioStore((s) => s.updateLayerBlendOptions)
	const setGlobalLight = useStudioStore((s) => s.setGlobalLight)
	const copiedLayerStyle = useStudioStore((s) => s.copiedLayerStyle)
	const copyLayerStyle = useStudioStore((s) => s.copyLayerStyle)
	const pasteLayerStyle = useStudioStore((s) => s.pasteLayerStyle)
	const clearLayerStyle = useStudioStore((s) => s.clearLayerStyle)
	const commitHistory = useStudioStore((s) => s.commitHistory)

	const open = Boolean(dialogState)
	const layer = dialogState
		? (activeDoc.layers.find((l) => l.id === dialogState.layerId) ?? null)
		: null

	const panelRef = useRef<HTMLDivElement>(null)
	const importInputRef = useRef<HTMLInputElement>(null)
	const snapshotRef = useRef<StyleSnapshot | null>(null)
	const [previewBackup, setPreviewBackup] = useState<StyleSnapshot | null>(null)
	const dragOffsetRef = useRef<{ dx: number; dy: number } | null>(null)
	const committedRef = useRef(false)
	const [selectedKey, setSelectedKey] = useState<string>('blending')
	const [previewEnabled, setPreviewEnabled] = useState(true)
	const [panelPos, setPanelPos] = useState<{ x: number; y: number }>(() => defaultPanelPos())
	const [userPresets, setUserPresets] = useState<LayerStylePreset[]>(() => loadUserFxPresets())
	const [presetName, setPresetName] = useState('')
	const [presetNotice, setPresetNotice] = useState<string | null>(null)

	const captureSnapshot = (target: Layer): StyleSnapshot => ({
		layerId: target.id,
		effects: target.effects ? structuredClone(target.effects) : undefined,
		enabledModules: target.enabledModules ? [...target.enabledModules] : undefined,
		fillOpacity: target.fillOpacity,
		blendOptions: target.blendOptions ? structuredClone(target.blendOptions) : undefined,
		opacity: target.opacity,
		blendMode: target.blendMode,
		globalLight: { ...(activeDoc.globalLight ?? DEFAULT_GLOBAL_LIGHT) }
	})

	const applySnapshot = (snap: StyleSnapshot | null) => {
		if (!snap) return
		updateLayer(
			snap.layerId,
			{
				effects: snap.effects ? structuredClone(snap.effects) : undefined,
				enabledModules: snap.enabledModules ? [...snap.enabledModules] : undefined,
				fillOpacity: snap.fillOpacity,
				blendOptions: snap.blendOptions ? structuredClone(snap.blendOptions) : undefined,
				opacity: snap.opacity,
				blendMode: snap.blendMode
			},
			false
		)
		setGlobalLight(snap.globalLight, false)
	}

	const restoreSnapshot = () => applySnapshot(snapshotRef.current)

	useEffect(() => {
		if (!open || !layer) return
		committedRef.current = false
		setPreviewBackup(null)
		setPreviewEnabled(true)
		setPresetNotice(null)
		setUserPresets(loadUserFxPresets())
		setPanelPos(defaultPanelPos())
		snapshotRef.current = captureSnapshot(layer)
		if (dialogState?.focusItemId) {
			setSelectedKey(dialogState.focusItemId)
		} else {
			const firstActive = getLayerFxItems(layer.effects).find((i) => i.enabled)
			setSelectedKey(firstActive?.id ?? 'blending')
		}
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [open, dialogState?.layerId])

	useEffect(() => {
		if (!open || !dialogState?.focusItemId) return
		setSelectedKey(dialogState.focusItemId)
	}, [open, dialogState?.focusItemId])

	useEffect(() => {
		if (!open) return
		const handleResize = () => {
			setPanelPos((prev) => {
				const next = clampPanelPos(prev.x, prev.y, panelRef.current?.offsetWidth || PANEL_WIDTH)
				lastPanelPos = next
				return next
			})
		}
		window.addEventListener('resize', handleResize)
		return () => window.removeEventListener('resize', handleResize)
	}, [open])

	const handleCancel = () => {
		if (!committedRef.current) restoreSnapshot()
		setPreviewBackup(null)
		snapshotRef.current = null
		closeLayerStyleDialog()
	}

	const handleOk = () => {
		if (!previewEnabled && previewBackup) {
			applySnapshot(previewBackup)
		}
		committedRef.current = true
		commitHistory('Layer Styles', 'layer')
		setPreviewBackup(null)
		snapshotRef.current = null
		closeLayerStyleDialog()
	}

	useEffect(() => {
		if (!open || !layer) return
		const onKeyDown = (e: KeyboardEvent) => {
			if (e.key === 'Escape') {
				e.stopPropagation()
				handleCancel()
			}
		}
		window.addEventListener('keydown', onKeyDown)
		return () => window.removeEventListener('keydown', onKeyDown)
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [open, layer?.id])

	if (!open || !layer) return null

	// While Preview is unchecked, keep sidebar checkboxes & active selection showing the edited draft
	// while the live canvas renders the pre-dialog snapshot cleanly.
	const uiEffects = !previewEnabled && previewBackup ? previewBackup.effects : layer.effects
	const uiFillOpacity =
		!previewEnabled && previewBackup ? (previewBackup.fillOpacity ?? 1) : (layer.fillOpacity ?? 1)
	const uiBlendOptions =
		!previewEnabled && previewBackup ? previewBackup.blendOptions : layer.blendOptions
	const uiOpacity = !previewEnabled && previewBackup ? previewBackup.opacity : layer.opacity
	const uiBlendMode = !previewEnabled && previewBackup ? previewBackup.blendMode : layer.blendMode
	const masterOn = isLayerFxMasterEnabled(uiEffects)
	const items = getLayerFxItems(uiEffects)
	const globalLight =
		!previewEnabled && previewBackup
			? previewBackup.globalLight
			: (activeDoc.globalLight ?? DEFAULT_GLOBAL_LIGHT)
	const fillOpacity = uiFillOpacity
	const selectedItem = items.find((i) => i.id === selectedKey) ?? null

	const ensurePreviewActiveForEdit = () => {
		if (!previewEnabled && previewBackup) {
			applySnapshot(previewBackup)
			setPreviewBackup(null)
			setPreviewEnabled(true)
		}
	}

	const handleToggleKind = (kind: FxKind) => {
		ensurePreviewActiveForEdit()
		const entry = getFxCatalogEntry(kind)
		const existing = items.filter((i) => i.kind === kind)
		if (existing.length > 0 && !entry.multiInstance) {
			const first = existing[0]!
			updateLayerFxItem(layer.id, first.id, { enabled: !first.enabled }, false)
			setSelectedKey(first.id)
			return
		}
		if (existing.length > 0) {
			const allOn = existing.every((i) => i.enabled)
			const first = existing[0]!
			updateLayerFxItem(layer.id, first.id, { enabled: !allOn }, false)
			setSelectedKey(first.id)
			return
		}
		const newId = addLayerFxItem(layer.id, kind, false)
		if (newId) setSelectedKey(newId)
	}

	const patchItem = <T extends LayerFxItem>(item: T, patch: Partial<T>) => {
		ensurePreviewActiveForEdit()
		updateLayerFxItem(layer.id, item.id, patch as Partial<LayerFxItem>, false)
	}

	const renderItemEditor = (item: LayerFxItem) => {
		const commonBlendRow = (
			<div className="space-y-1.5">
				<div className="flex items-center gap-2">
					<span className="text-ink-muted w-14 shrink-0 text-[10.5px]">{tr('Blend')}</span>
					<GroupedBlendSelect
						ariaLabel="Style blend mode"
						value={item.blendMode}
						filterOnly
						onChange={(blendMode) => patchItem(item, { blendMode })}
						className="ds-select h-6 min-w-0 flex-1 text-[10.5px]"
					/>
				</div>
				<StudioSlider
					label="Opacity"
					value={item.opacity}
					defaultValue={1}
					min={0}
					max={1}
					step={0.01}
					displayScale={100}
					decimals={0}
					unit="%"
					onChange={(opacity) => patchItem(item, { opacity })}
					onCommit={() => {}}
				/>
			</div>
		)

		switch (item.kind) {
			case 'drop-shadow': {
				const ds = item as DropShadowFxItem
				const ang = ds.useGlobalLight ? globalLight.angle : ds.angle
				return (
					<div className="space-y-2.5">
						{commonBlendRow}
						<ColorSwatchField
							label="Color"
							value={ds.color}
							onChange={(color) => patchItem(ds, { color })}
							onCommit={() => {}}
						/>
						<label className="flex cursor-pointer items-center gap-1.5 text-[10.5px]">
							<input
								type="checkbox"
								checked={ds.useGlobalLight}
								onChange={(e) => patchItem(ds, { useGlobalLight: e.target.checked })}
							/>
							<span>{tr('Use Global Light')}</span>
						</label>
						<AngleAltitudeDial
							angle={ang}
							altitude={globalLight.altitude}
							onChangeAngle={(a) =>
								ds.useGlobalLight
									? setGlobalLight({ angle: a }, false)
									: patchItem(ds, { angle: a })
							}
							onCommit={() => {}}
						/>
						<StudioSlider
							label="Distance"
							value={ds.distance}
							defaultValue={14}
							min={0}
							max={160}
							step={1}
							decimals={0}
							unit="px"
							onChange={(distance) => patchItem(ds, { distance })}
							onCommit={() => {}}
						/>
						<StudioSlider
							label="Spread"
							value={ds.spread}
							defaultValue={0}
							min={0}
							max={0.95}
							step={0.01}
							displayScale={100}
							decimals={0}
							unit="%"
							onChange={(spread) => patchItem(ds, { spread })}
							onCommit={() => {}}
						/>
						<StudioSlider
							label="Size"
							value={ds.size}
							defaultValue={18}
							min={0}
							max={128}
							step={1}
							decimals={0}
							unit="px"
							onChange={(size) => patchItem(ds, { size })}
							onCommit={() => {}}
						/>
						<StudioSlider
							label="Noise"
							value={ds.noise}
							defaultValue={0}
							min={0}
							max={1}
							step={0.01}
							displayScale={100}
							decimals={0}
							unit="%"
							onChange={(noise) => patchItem(ds, { noise })}
							onCommit={() => {}}
						/>
						<ContourEditor
							label="Contour"
							value={ds.contour}
							onChange={(contour) => patchItem(ds, { contour })}
						/>
						<label className="flex cursor-pointer items-center gap-1.5 text-[10.5px]">
							<input
								type="checkbox"
								checked={ds.layerKnocksOut !== false}
								onChange={(e) => patchItem(ds, { layerKnocksOut: e.target.checked })}
							/>
							<span>{tr('Layer knocks out shadow')}</span>
						</label>
					</div>
				)
			}
			case 'inner-shadow': {
				const is = item as InnerShadowFxItem
				const ang = is.useGlobalLight ? globalLight.angle : is.angle
				return (
					<div className="space-y-2.5">
						{commonBlendRow}
						<ColorSwatchField
							label="Color"
							value={is.color}
							onChange={(color) => patchItem(is, { color })}
							onCommit={() => {}}
						/>
						<label className="flex cursor-pointer items-center gap-1.5 text-[10.5px]">
							<input
								type="checkbox"
								checked={is.useGlobalLight}
								onChange={(e) => patchItem(is, { useGlobalLight: e.target.checked })}
							/>
							<span>{tr('Use Global Light')}</span>
						</label>
						<AngleAltitudeDial
							angle={ang}
							altitude={globalLight.altitude}
							onChangeAngle={(a) =>
								is.useGlobalLight
									? setGlobalLight({ angle: a }, false)
									: patchItem(is, { angle: a })
							}
							onCommit={() => {}}
						/>
						<StudioSlider
							label="Distance"
							value={is.distance}
							defaultValue={6}
							min={0}
							max={120}
							step={1}
							decimals={0}
							unit="px"
							onChange={(distance) => patchItem(is, { distance })}
							onCommit={() => {}}
						/>
						<StudioSlider
							label="Choke"
							value={is.choke}
							defaultValue={0}
							min={0}
							max={0.95}
							step={0.01}
							displayScale={100}
							decimals={0}
							unit="%"
							onChange={(choke) => patchItem(is, { choke })}
							onCommit={() => {}}
						/>
						<StudioSlider
							label="Size"
							value={is.size}
							defaultValue={10}
							min={0}
							max={120}
							step={1}
							decimals={0}
							unit="px"
							onChange={(size) => patchItem(is, { size })}
							onCommit={() => {}}
						/>
						<StudioSlider
							label="Noise"
							value={is.noise}
							defaultValue={0}
							min={0}
							max={1}
							step={0.01}
							displayScale={100}
							decimals={0}
							unit="%"
							onChange={(noise) => patchItem(is, { noise })}
							onCommit={() => {}}
						/>
						<ContourEditor
							label="Contour"
							value={is.contour}
							onChange={(contour) => patchItem(is, { contour })}
						/>
					</div>
				)
			}
			case 'outer-glow': {
				const og = item as OuterGlowFxItem
				return (
					<div className="space-y-2.5">
						{commonBlendRow}
						<div className="ds-segmented w-full">
							{(['softer', 'precise'] as const).map((tech) => (
								<button
									key={tech}
									type="button"
									aria-pressed={og.technique === tech}
									onClick={() => patchItem(og, { technique: tech })}
									className="ds-segmented-btn h-5 flex-1 text-[10px] capitalize"
								>
									{tech}
								</button>
							))}
						</div>
						<div className="ds-segmented w-full">
							{(['color', 'gradient'] as const).map((ft) => (
								<button
									key={ft}
									type="button"
									aria-pressed={og.fillType === ft}
									onClick={() => patchItem(og, { fillType: ft })}
									className="ds-segmented-btn h-5 flex-1 text-[10px] capitalize"
								>
									{ft}
								</button>
							))}
						</div>
						{og.fillType === 'color' && (
							<ColorSwatchField
								label="Color"
								value={og.color}
								onChange={(color) => patchItem(og, { color })}
								onCommit={() => {}}
							/>
						)}
						<StudioSlider
							label="Spread"
							value={og.spread}
							defaultValue={0.1}
							min={0}
							max={0.95}
							step={0.01}
							displayScale={100}
							decimals={0}
							unit="%"
							onChange={(spread) => patchItem(og, { spread })}
							onCommit={() => {}}
						/>
						<StudioSlider
							label="Size"
							value={og.size}
							defaultValue={20}
							min={1}
							max={128}
							step={1}
							decimals={0}
							unit="px"
							onChange={(size) => patchItem(og, { size })}
							onCommit={() => {}}
						/>
						<StudioSlider
							label="Range"
							value={og.range}
							defaultValue={0.5}
							min={0.1}
							max={1}
							step={0.01}
							displayScale={100}
							decimals={0}
							unit="%"
							onChange={(range) => patchItem(og, { range })}
							onCommit={() => {}}
						/>
						<StudioSlider
							label="Noise"
							value={og.noise}
							defaultValue={0}
							min={0}
							max={1}
							step={0.01}
							displayScale={100}
							decimals={0}
							unit="%"
							onChange={(noise) => patchItem(og, { noise })}
							onCommit={() => {}}
						/>
						<ContourEditor
							label="Contour"
							value={og.contour}
							onChange={(contour) => patchItem(og, { contour })}
						/>
					</div>
				)
			}
			case 'inner-glow': {
				const ig = item as InnerGlowFxItem
				return (
					<div className="space-y-2.5">
						{commonBlendRow}
						<div className="grid grid-cols-2 gap-1.5">
							<div className="ds-segmented">
								{(['softer', 'precise'] as const).map((tech) => (
									<button
										key={tech}
										type="button"
										aria-pressed={ig.technique === tech}
										onClick={() => patchItem(ig, { technique: tech })}
										className="ds-segmented-btn h-5 flex-1 text-[10px] capitalize"
									>
										{tech}
									</button>
								))}
							</div>
							<div className="ds-segmented">
								{(['edge', 'center'] as const).map((src) => (
									<button
										key={src}
										type="button"
										aria-pressed={ig.source === src}
										onClick={() => patchItem(ig, { source: src })}
										className="ds-segmented-btn h-5 flex-1 text-[10px] capitalize"
									>
										{src}
									</button>
								))}
							</div>
						</div>
						<ColorSwatchField
							label="Color"
							value={ig.color}
							onChange={(color) => patchItem(ig, { color })}
							onCommit={() => {}}
						/>
						<StudioSlider
							label="Choke"
							value={ig.choke}
							defaultValue={0}
							min={0}
							max={0.95}
							step={0.01}
							displayScale={100}
							decimals={0}
							unit="%"
							onChange={(choke) => patchItem(ig, { choke })}
							onCommit={() => {}}
						/>
						<StudioSlider
							label="Size"
							value={ig.size}
							defaultValue={14}
							min={1}
							max={128}
							step={1}
							decimals={0}
							unit="px"
							onChange={(size) => patchItem(ig, { size })}
							onCommit={() => {}}
						/>
						<StudioSlider
							label="Range"
							value={ig.range}
							defaultValue={0.5}
							min={0.1}
							max={1}
							step={0.01}
							displayScale={100}
							decimals={0}
							unit="%"
							onChange={(range) => patchItem(ig, { range })}
							onCommit={() => {}}
						/>
						<StudioSlider
							label="Noise"
							value={ig.noise}
							defaultValue={0}
							min={0}
							max={1}
							step={0.01}
							displayScale={100}
							decimals={0}
							unit="%"
							onChange={(noise) => patchItem(ig, { noise })}
							onCommit={() => {}}
						/>
						<ContourEditor
							label="Contour"
							value={ig.contour}
							onChange={(contour) => patchItem(ig, { contour })}
						/>
					</div>
				)
			}
			case 'bevel': {
				const bv = item as BevelFxItem
				const ang = bv.useGlobalLight ? globalLight.angle : bv.angle
				const alt = bv.useGlobalLight ? globalLight.altitude : bv.altitude
				return (
					<div className="space-y-2">
						<div className="grid grid-cols-2 gap-1.5">
							<label className="space-y-0.5">
								<span className="text-ink-muted block text-[10px]">{tr('Style')}</span>
								<select
									value={bv.style}
									onChange={(e) => patchItem(bv, { style: e.target.value as BevelStyle })}
									className="ds-select h-6 w-full text-[10.5px]"
								>
									<option value="inner-bevel">{tr('Inner Bevel')}</option>
									<option value="outer-bevel">{tr('Outer Bevel')}</option>
									<option value="emboss">{tr('Emboss')}</option>
									<option value="pillow-emboss">{tr('Pillow Emboss')}</option>
									<option value="stroke-emboss">{tr('Stroke Emboss')}</option>
								</select>
							</label>
							<label className="space-y-0.5">
								<span className="text-ink-muted block text-[10px]">{tr('Technique')}</span>
								<select
									value={bv.technique}
									onChange={(e) => patchItem(bv, { technique: e.target.value as BevelTechnique })}
									className="ds-select h-6 w-full text-[10.5px]"
								>
									<option value="smooth">{tr('Smooth')}</option>
									<option value="chisel-hard">{tr('Chisel Hard')}</option>
									<option value="chisel-soft">{tr('Chisel Soft')}</option>
								</select>
							</label>
						</div>
						<div className="ds-segmented w-full">
							{(['up', 'down'] as const).map((dir) => (
								<button
									key={dir}
									type="button"
									aria-pressed={bv.direction === dir}
									onClick={() => patchItem(bv, { direction: dir })}
									className="ds-segmented-btn h-5 flex-1 text-[10px] capitalize"
								>
									{dir}
								</button>
							))}
						</div>
						<StudioSlider
							label="Depth"
							value={bv.depth}
							defaultValue={1}
							min={0.1}
							max={4}
							step={0.05}
							displayScale={100}
							decimals={0}
							unit="%"
							onChange={(depth) => patchItem(bv, { depth })}
							onCommit={() => {}}
						/>
						<StudioSlider
							label="Size"
							value={bv.size}
							defaultValue={8}
							min={1}
							max={80}
							step={1}
							decimals={0}
							unit="px"
							onChange={(size) => patchItem(bv, { size })}
							onCommit={() => {}}
						/>
						<StudioSlider
							label="Soften"
							value={bv.soften}
							defaultValue={0}
							min={0}
							max={24}
							step={1}
							decimals={0}
							unit="px"
							onChange={(soften) => patchItem(bv, { soften })}
							onCommit={() => {}}
						/>
						<label className="flex cursor-pointer items-center gap-1.5 text-[10.5px]">
							<input
								type="checkbox"
								checked={bv.useGlobalLight}
								onChange={(e) => patchItem(bv, { useGlobalLight: e.target.checked })}
							/>
							<span>{tr('Use Global Light')}</span>
						</label>
						<AngleAltitudeDial
							angle={ang}
							altitude={alt}
							showAltitude
							onChangeAngle={(a) =>
								bv.useGlobalLight
									? setGlobalLight({ angle: a }, false)
									: patchItem(bv, { angle: a })
							}
							onChangeAltitude={(al) =>
								bv.useGlobalLight
									? setGlobalLight({ altitude: al }, false)
									: patchItem(bv, { altitude: al })
							}
							onCommit={() => {}}
						/>
						<ContourEditor
							label="Gloss"
							value={bv.glossContour}
							onChange={(glossContour) => patchItem(bv, { glossContour })}
						/>
						<div className="border-border-subtle space-y-1.5 border-t pt-1.5">
							<div className="flex items-center gap-1.5">
								<GroupedBlendSelect
									ariaLabel="Highlight blend mode"
									value={bv.highlightMode}
									filterOnly
									onChange={(highlightMode) => patchItem(bv, { highlightMode })}
									className="ds-select h-6 min-w-0 flex-1 text-[10px]"
								/>
								<input
									type="color"
									aria-label={tr('Highlight color')}
									value={bv.highlightColor}
									onChange={(e) => patchItem(bv, { highlightColor: e.target.value })}
									className="h-5 w-6 cursor-pointer border-0 bg-transparent"
								/>
							</div>
							<StudioSlider
								label="Highlight"
								value={bv.highlightOpacity}
								defaultValue={0.72}
								min={0}
								max={1}
								step={0.01}
								displayScale={100}
								decimals={0}
								unit="%"
								onChange={(highlightOpacity) => patchItem(bv, { highlightOpacity })}
								onCommit={() => {}}
							/>
							<div className="flex items-center gap-1.5">
								<GroupedBlendSelect
									ariaLabel="Shadow blend mode"
									value={bv.shadowMode}
									filterOnly
									onChange={(shadowMode) => patchItem(bv, { shadowMode })}
									className="ds-select h-6 min-w-0 flex-1 text-[10px]"
								/>
								<input
									type="color"
									aria-label={tr('Shadow color')}
									value={bv.shadowColor}
									onChange={(e) => patchItem(bv, { shadowColor: e.target.value })}
									className="h-5 w-6 cursor-pointer border-0 bg-transparent"
								/>
							</div>
							<StudioSlider
								label="Shadow"
								value={bv.shadowOpacity}
								defaultValue={0.55}
								min={0}
								max={1}
								step={0.01}
								displayScale={100}
								decimals={0}
								unit="%"
								onChange={(shadowOpacity) => patchItem(bv, { shadowOpacity })}
								onCommit={() => {}}
							/>
						</div>
						{layer.perception.normalDataUrl && (
							<StudioSlider
								label="3D Normal"
								value={bv.normalMapMix ?? 0}
								defaultValue={0}
								min={0}
								max={1}
								step={0.01}
								displayScale={100}
								decimals={0}
								unit="%"
								onChange={(normalMapMix) => patchItem(bv, { normalMapMix })}
								onCommit={() => {}}
							/>
						)}
					</div>
				)
			}
			case 'satin': {
				const sa = item as SatinFxItem
				return (
					<div className="space-y-2.5">
						{commonBlendRow}
						<ColorSwatchField
							label="Color"
							value={sa.color}
							onChange={(color) => patchItem(sa, { color })}
							onCommit={() => {}}
						/>
						<AngleAltitudeDial
							angle={sa.angle}
							altitude={30}
							onChangeAngle={(angle) => patchItem(sa, { angle })}
							onCommit={() => {}}
						/>
						<StudioSlider
							label="Distance"
							value={sa.distance}
							defaultValue={11}
							min={0}
							max={120}
							step={1}
							decimals={0}
							unit="px"
							onChange={(distance) => patchItem(sa, { distance })}
							onCommit={() => {}}
						/>
						<StudioSlider
							label="Size"
							value={sa.size}
							defaultValue={14}
							min={1}
							max={120}
							step={1}
							decimals={0}
							unit="px"
							onChange={(size) => patchItem(sa, { size })}
							onCommit={() => {}}
						/>
						<ContourEditor
							label="Contour"
							value={sa.contour}
							onChange={(contour) => patchItem(sa, { contour })}
						/>
						<label className="flex cursor-pointer items-center gap-1.5 text-[10.5px]">
							<input
								type="checkbox"
								checked={sa.invert}
								onChange={(e) => patchItem(sa, { invert: e.target.checked })}
							/>
							<span>{tr('Invert')}</span>
						</label>
					</div>
				)
			}
			case 'color-overlay': {
				const co = item as ColorOverlayFxItem
				return (
					<div className="space-y-2.5">
						{commonBlendRow}
						<ColorSwatchField
							label="Color"
							value={co.color}
							onChange={(color) => patchItem(co, { color })}
							onCommit={() => {}}
						/>
					</div>
				)
			}
			case 'gradient-overlay': {
				const go = item as GradientOverlayFxItem
				return (
					<div className="space-y-2.5">
						{commonBlendRow}
						<div className="grid grid-cols-2 gap-1.5">
							<label className="space-y-0.5">
								<span className="text-ink-muted block text-[10px]">{tr('Style')}</span>
								<select
									value={go.gradient.kind}
									onChange={(e) =>
										patchItem(go, {
											gradient: {
												...go.gradient,
												kind: e.target.value as 'linear' | 'radial' | 'conic' | 'diamond'
											}
										})
									}
									className="ds-select h-6 w-full text-[10.5px]"
								>
									<option value="linear">{tr('Linear')}</option>
									<option value="radial">{tr('Radial')}</option>
									<option value="conic">{tr('Angle')}</option>
									<option value="diamond">{tr('Diamond')}</option>
								</select>
							</label>
							<label className="flex cursor-pointer items-end gap-1.5 pb-1 text-[10.5px]">
								<input
									type="checkbox"
									checked={go.reverse}
									onChange={(e) => patchItem(go, { reverse: e.target.checked })}
								/>
								<span>{tr('Reverse')}</span>
							</label>
						</div>
						<AngleAltitudeDial
							angle={go.gradient.angleDeg}
							altitude={30}
							onChangeAngle={(angleDeg) =>
								patchItem(go, { gradient: { ...go.gradient, angleDeg } })
							}
							onCommit={() => {}}
						/>
						<StudioSlider
							label="Scale"
							value={go.scale}
							defaultValue={1}
							min={0.1}
							max={3}
							step={0.05}
							displayScale={100}
							decimals={0}
							unit="%"
							onChange={(scale) => patchItem(go, { scale })}
							onCommit={() => {}}
						/>
						<div
							className={`grid gap-2 ${go.gradient.stops.length >= 3 ? 'grid-cols-3' : 'grid-cols-2'}`}
						>
							{go.gradient.stops.map((stop, idx) => (
								<ColorSwatchField
									key={stop.id}
									label={
										idx === 0
											? 'Start'
											: idx === go.gradient.stops.length - 1
												? 'End'
												: `Mid ${idx}`
									}
									value={stop.color}
									onChange={(color) => {
										const nextStops = go.gradient.stops.map((s, si) =>
											si === idx ? { ...s, color } : s
										)
										patchItem(go, { gradient: { ...go.gradient, stops: nextStops } })
									}}
									onCommit={() => {}}
								/>
							))}
						</div>
						<div className="flex items-center gap-3 text-[10.5px]">
							<label className="flex cursor-pointer items-center gap-1.5">
								<input
									type="checkbox"
									checked={go.alignWithLayer}
									onChange={(e) => patchItem(go, { alignWithLayer: e.target.checked })}
								/>
								<span>{tr('Align with layer')}</span>
							</label>
							<label className="flex cursor-pointer items-center gap-1.5">
								<input
									type="checkbox"
									checked={go.dither}
									onChange={(e) => patchItem(go, { dither: e.target.checked })}
								/>
								<span>{tr('Dither')}</span>
							</label>
						</div>
					</div>
				)
			}
			case 'pattern-overlay': {
				const po = item as PatternOverlayFxItem
				return (
					<div className="space-y-2.5">
						{commonBlendRow}
						<label className="flex items-center justify-between gap-2">
							<span className="text-ink-muted shrink-0 text-[10.5px]">{tr('Pattern')}</span>
							<select
								value={po.pattern.patternId}
								onChange={(e) =>
									patchItem(po, {
										pattern: {
											...po.pattern,
											patternId: e.target.value as FxPatternSpec['patternId']
										}
									})
								}
								className="ds-select h-6 min-w-0 flex-1 text-[10.5px]"
							>
								<option value="dots">{tr('Dots')}</option>
								<option value="grid">{tr('Grid')}</option>
								<option value="stripes">{tr('Stripes')}</option>
								<option value="linen">{tr('Linen')}</option>
							</select>
						</label>
						<StudioSlider
							label="Scale"
							value={po.pattern.scale}
							defaultValue={1}
							min={0.2}
							max={4}
							step={0.05}
							displayScale={100}
							decimals={0}
							unit="%"
							onChange={(scale) => patchItem(po, { pattern: { ...po.pattern, scale } })}
							onCommit={() => {}}
						/>
						<StudioSlider
							label="Angle"
							value={po.pattern.rotationDeg}
							defaultValue={0}
							min={0}
							max={360}
							step={1}
							decimals={0}
							unit="°"
							onChange={(rotationDeg) => patchItem(po, { pattern: { ...po.pattern, rotationDeg } })}
							onCommit={() => {}}
						/>
						<ColorSwatchField
							label="Ink"
							value={po.pattern.fgColor}
							onChange={(fgColor) => patchItem(po, { pattern: { ...po.pattern, fgColor } })}
							onCommit={() => {}}
						/>
					</div>
				)
			}
			case 'stroke': {
				const st = item as StrokeFxItem
				return (
					<div className="space-y-2.5">
						{commonBlendRow}
						<div className="ds-segmented w-full">
							{(['outside', 'center', 'inside'] as const).map((pos) => (
								<button
									key={pos}
									type="button"
									aria-pressed={st.position === pos}
									onClick={() => patchItem(st, { position: pos })}
									className="ds-segmented-btn h-5 flex-1 text-[10px] capitalize"
								>
									{pos}
								</button>
							))}
						</div>
						<StudioSlider
							label="Size"
							value={st.size}
							defaultValue={4}
							min={0.5}
							max={128}
							step={0.5}
							decimals={1}
							unit="px"
							onChange={(size) => patchItem(st, { size })}
							onCommit={() => {}}
						/>
						<div className="ds-segmented w-full">
							{(['color', 'gradient', 'pattern'] as const).map((ft) => (
								<button
									key={ft}
									type="button"
									aria-pressed={st.fillType === ft}
									onClick={() => patchItem(st, { fillType: ft })}
									className="ds-segmented-btn h-5 flex-1 text-[10px] capitalize"
								>
									{ft}
								</button>
							))}
						</div>
						{st.fillType === 'color' && (
							<ColorSwatchField
								label="Color"
								value={st.color}
								onChange={(color) => patchItem(st, { color })}
								onCommit={() => {}}
							/>
						)}
						{st.fillType === 'gradient' && st.gradient && (
							<AngleAltitudeDial
								angle={st.gradient.angleDeg}
								altitude={30}
								onChangeAngle={(angleDeg) =>
									patchItem(st, {
										gradient: {
											...(st.gradient ??
												(createDefaultFxItem('gradient-overlay') as GradientOverlayFxItem)
													.gradient),
											angleDeg
										}
									})
								}
								onCommit={() => {}}
							/>
						)}
					</div>
				)
			}
			case 'liquid-glass': {
				const lg = item as LiquidGlassFxItem
				const ang = lg.useGlobalLight ? globalLight.angle : lg.angle
				return (
					<div className="space-y-2.5">
						{commonBlendRow}
						<StudioSlider
							label="Frost Blur"
							value={lg.frostBlur}
							defaultValue={10}
							min={0}
							max={40}
							step={0.5}
							decimals={1}
							unit="px"
							onChange={(frostBlur) => patchItem(lg, { frostBlur })}
							onCommit={() => {}}
						/>
						<StudioSlider
							label="Refraction"
							value={lg.refraction}
							defaultValue={18}
							min={0}
							max={48}
							step={0.5}
							decimals={1}
							unit="px"
							onChange={(refraction) => patchItem(lg, { refraction })}
							onCommit={() => {}}
						/>
						<StudioSlider
							label="Meniscus"
							value={lg.bevelWidth}
							defaultValue={28}
							min={4}
							max={96}
							step={1}
							decimals={0}
							unit="px"
							onChange={(bevelWidth) => patchItem(lg, { bevelWidth })}
							onCommit={() => {}}
						/>
						<StudioSlider
							label="Dispersion"
							value={lg.dispersion}
							defaultValue={0.35}
							min={0}
							max={1}
							step={0.01}
							displayScale={100}
							decimals={0}
							unit="%"
							onChange={(dispersion) => patchItem(lg, { dispersion })}
							onCommit={() => {}}
						/>
						<ColorSwatchField
							label="Tint"
							value={lg.tintColor}
							onChange={(tintColor) => patchItem(lg, { tintColor })}
							onCommit={() => {}}
						/>
						<StudioSlider
							label="Tint Amt"
							value={lg.tintOpacity}
							defaultValue={0.16}
							min={0}
							max={1}
							step={0.01}
							displayScale={100}
							decimals={0}
							unit="%"
							onChange={(tintOpacity) => patchItem(lg, { tintOpacity })}
							onCommit={() => {}}
						/>
						<StudioSlider
							label="Specular"
							value={lg.specular}
							defaultValue={0.72}
							min={0}
							max={1}
							step={0.01}
							displayScale={100}
							decimals={0}
							unit="%"
							onChange={(specular) => patchItem(lg, { specular })}
							onCommit={() => {}}
						/>
						<label className="flex cursor-pointer items-center gap-1.5 text-[10.5px]">
							<input
								type="checkbox"
								checked={lg.useGlobalLight}
								onChange={(e) => patchItem(lg, { useGlobalLight: e.target.checked })}
							/>
							<span>{tr('Use Global Light')}</span>
						</label>
						<AngleAltitudeDial
							angle={ang}
							altitude={globalLight.altitude}
							onChangeAngle={(a) =>
								lg.useGlobalLight
									? setGlobalLight({ angle: a }, false)
									: patchItem(lg, { angle: a })
							}
							onCommit={() => {}}
						/>
					</div>
				)
			}
			case 'long-shadow': {
				const ls = item as LongShadowFxItem
				const ang = ls.useGlobalLight ? globalLight.angle : ls.angle
				return (
					<div className="space-y-2.5">
						{commonBlendRow}
						<div className="ds-segmented w-full">
							{(['solid', 'fade', 'extrude'] as LongShadowMode[]).map((m) => (
								<button
									key={m}
									type="button"
									aria-pressed={ls.mode === m}
									onClick={() => patchItem(ls, { mode: m })}
									className="ds-segmented-btn h-5 flex-1 text-[10px] capitalize"
								>
									{m}
								</button>
							))}
						</div>
						<ColorSwatchField
							label="Color"
							value={ls.color}
							onChange={(color) => patchItem(ls, { color })}
							onCommit={() => {}}
						/>
						{ls.mode === 'extrude' && (
							<ColorSwatchField
								label="Lit Side"
								value={ls.highlightColor}
								onChange={(highlightColor) => patchItem(ls, { highlightColor })}
								onCommit={() => {}}
							/>
						)}
						<StudioSlider
							label="Length"
							value={ls.length}
							defaultValue={72}
							min={4}
							max={240}
							step={1}
							decimals={0}
							unit="px"
							onChange={(length) => patchItem(ls, { length })}
							onCommit={() => {}}
						/>
						<label className="flex cursor-pointer items-center gap-1.5 text-[10.5px]">
							<input
								type="checkbox"
								checked={ls.useGlobalLight}
								onChange={(e) => patchItem(ls, { useGlobalLight: e.target.checked })}
							/>
							<span>{tr('Use Global Light')}</span>
						</label>
						<AngleAltitudeDial
							angle={ang}
							altitude={globalLight.altitude}
							onChangeAngle={(a) =>
								ls.useGlobalLight
									? setGlobalLight({ angle: a }, false)
									: patchItem(ls, { angle: a })
							}
							onCommit={() => {}}
						/>
					</div>
				)
			}
			case 'neon-tube': {
				const nt = item as NeonTubeFxItem
				return (
					<div className="space-y-2.5">
						{commonBlendRow}
						<ColorSwatchField
							label="Core"
							value={nt.coreColor}
							onChange={(coreColor) => patchItem(nt, { coreColor })}
							onCommit={() => {}}
						/>
						<ColorSwatchField
							label="Halo"
							value={nt.outerColor}
							onChange={(outerColor) => patchItem(nt, { outerColor })}
							onCommit={() => {}}
						/>
						<StudioSlider
							label="Core Width"
							value={nt.coreWidth}
							defaultValue={3.5}
							min={1}
							max={24}
							step={0.5}
							decimals={1}
							unit="px"
							onChange={(coreWidth) => patchItem(nt, { coreWidth })}
							onCommit={() => {}}
						/>
						<StudioSlider
							label="Halo Size"
							value={nt.haloSize}
							defaultValue={42}
							min={8}
							max={120}
							step={1}
							decimals={0}
							unit="px"
							onChange={(haloSize) => patchItem(nt, { haloSize })}
							onCommit={() => {}}
						/>
						<StudioSlider
							label="Intensity"
							value={nt.intensity}
							defaultValue={1.35}
							min={0.2}
							max={2.5}
							step={0.05}
							decimals={2}
							onChange={(intensity) => patchItem(nt, { intensity })}
							onCommit={() => {}}
						/>
						<StudioSlider
							label="Tube Rim"
							value={nt.tubeRim}
							defaultValue={0.65}
							min={0}
							max={1}
							step={0.01}
							displayScale={100}
							decimals={0}
							unit="%"
							onChange={(tubeRim) => patchItem(nt, { tubeRim })}
							onCommit={() => {}}
						/>
					</div>
				)
			}
			case 'foil-shimmer': {
				const fl = item as FoilShimmerFxItem
				const ang = fl.useGlobalLight ? globalLight.angle : fl.angle
				return (
					<div className="space-y-2.5">
						{commonBlendRow}
						<label className="flex items-center justify-between gap-2">
							<span className="text-ink-muted shrink-0 text-[10.5px]">{tr('Palette')}</span>
							<select
								value={fl.palette}
								onChange={(e) => patchItem(fl, { palette: e.target.value as FoilPalette })}
								className="ds-select h-6 min-w-0 flex-1 text-[10.5px]"
							>
								<option value="copper">{tr('Burnished Copper')}</option>
								<option value="gold">{tr('Brushed Gold')}</option>
								<option value="silver">{tr('Brushed Silver')}</option>
								<option value="verdigris">{tr('Verdigris Brass')}</option>
							</select>
						</label>
						<StudioSlider
							label="Anisotropy"
							value={fl.anisotropy}
							defaultValue={0.65}
							min={0}
							max={1}
							step={0.01}
							displayScale={100}
							decimals={0}
							unit="%"
							onChange={(anisotropy) => patchItem(fl, { anisotropy })}
							onCommit={() => {}}
						/>
						<StudioSlider
							label="Iridescence"
							value={fl.iridescence}
							defaultValue={0.45}
							min={0}
							max={1}
							step={0.01}
							displayScale={100}
							decimals={0}
							unit="%"
							onChange={(iridescence) => patchItem(fl, { iridescence })}
							onCommit={() => {}}
						/>
						<StudioSlider
							label="Scale"
							value={fl.scale}
							defaultValue={1}
							min={0.3}
							max={3}
							step={0.05}
							displayScale={100}
							decimals={0}
							unit="%"
							onChange={(scale) => patchItem(fl, { scale })}
							onCommit={() => {}}
						/>
						<label className="flex cursor-pointer items-center gap-1.5 text-[10.5px]">
							<input
								type="checkbox"
								checked={fl.useGlobalLight}
								onChange={(e) => patchItem(fl, { useGlobalLight: e.target.checked })}
							/>
							<span>{tr('Use Global Light')}</span>
						</label>
						<AngleAltitudeDial
							angle={ang}
							altitude={globalLight.altitude}
							onChangeAngle={(a) =>
								fl.useGlobalLight
									? setGlobalLight({ angle: a }, false)
									: patchItem(fl, { angle: a })
							}
							onCommit={() => {}}
						/>
					</div>
				)
			}
			case 'sticker-diecut': {
				const sk = item as StickerDiecutFxItem
				return (
					<div className="space-y-2.5">
						{commonBlendRow}
						<ColorSwatchField
							label="Paper"
							value={sk.borderColor}
							onChange={(borderColor) => patchItem(sk, { borderColor })}
							onCommit={() => {}}
						/>
						<StudioSlider
							label="Border"
							value={sk.borderWidth}
							defaultValue={16}
							min={2}
							max={48}
							step={1}
							decimals={0}
							unit="px"
							onChange={(borderWidth) => patchItem(sk, { borderWidth })}
							onCommit={() => {}}
						/>
						<StudioSlider
							label="Sheen"
							value={sk.sheen}
							defaultValue={0.35}
							min={0}
							max={1}
							step={0.01}
							displayScale={100}
							decimals={0}
							unit="%"
							onChange={(sheen) => patchItem(sk, { sheen })}
							onCommit={() => {}}
						/>
						<StudioSlider
							label="Curl"
							value={sk.curlAmount}
							defaultValue={0.55}
							min={0}
							max={1}
							step={0.01}
							displayScale={100}
							decimals={0}
							unit="%"
							onChange={(curlAmount) => patchItem(sk, { curlAmount })}
							onCommit={() => {}}
						/>
						<div className="ds-segmented w-full">
							{(['tl', 'tr', 'bl', 'br'] as CurlCorner[]).map((c) => (
								<button
									key={c}
									type="button"
									aria-pressed={sk.curlCorner === c}
									onClick={() => patchItem(sk, { curlCorner: c })}
									className="ds-segmented-btn h-5 flex-1 text-[10px] uppercase"
								>
									{c}
								</button>
							))}
						</div>
					</div>
				)
			}
			case 'depth-ground-shadow': {
				const gs = item as DepthGroundShadowFxItem
				return (
					<div className="space-y-2.5">
						{commonBlendRow}
						<ColorSwatchField
							label="Color"
							value={gs.color}
							onChange={(color) => patchItem(gs, { color })}
							onCommit={() => {}}
						/>
						<label className="flex cursor-pointer items-center gap-1.5 text-[10.5px]">
							<input
								type="checkbox"
								checked={gs.followRelight}
								onChange={(e) => patchItem(gs, { followRelight: e.target.checked })}
							/>
							<span>{tr('Follow 3D Relight')}</span>
						</label>
						<label className="flex cursor-pointer items-center gap-1.5 text-[10.5px]">
							<input
								type="checkbox"
								checked={gs.useGlobalLight}
								onChange={(e) => patchItem(gs, { useGlobalLight: e.target.checked })}
							/>
							<span>{tr('Use Global Light')}</span>
						</label>
						<StudioSlider
							label="Stretch"
							value={gs.stretch}
							defaultValue={0.32}
							min={0.1}
							max={1.2}
							step={0.02}
							displayScale={100}
							decimals={0}
							unit="%"
							onChange={(stretch) => patchItem(gs, { stretch })}
							onCommit={() => {}}
						/>
						<StudioSlider
							label="Skew"
							value={gs.skew}
							defaultValue={0.45}
							min={-1.2}
							max={1.2}
							step={0.02}
							decimals={2}
							onChange={(skew) => patchItem(gs, { skew })}
							onCommit={() => {}}
						/>
						<StudioSlider
							label="Softness"
							value={gs.softness}
							defaultValue={18}
							min={0}
							max={64}
							step={1}
							decimals={0}
							unit="px"
							onChange={(softness) => patchItem(gs, { softness })}
							onCommit={() => {}}
						/>
						<StudioSlider
							label="Offset Y"
							value={gs.groundOffset}
							defaultValue={0}
							min={-64}
							max={96}
							step={1}
							decimals={0}
							unit="px"
							onChange={(groundOffset) => patchItem(gs, { groundOffset })}
							onCommit={() => {}}
						/>
					</div>
				)
			}
		}
	}

	const renderNavEntry = (entry: FxCatalogEntry) => {
		const instances = items.filter((i) => i.kind === entry.kind)
		const anyOn = instances.some((i) => i.enabled)
		return (
			<div key={entry.kind} className="space-y-0.5">
				<div
					className={`group flex items-center gap-1 rounded px-1.5 py-1 ${
						instances.length === 1 && selectedKey === instances[0]!.id
							? 'ds-glass-active-row'
							: 'hover:bg-hover'
					}`}
				>
					<input
						type="checkbox"
						aria-label={`Enable ${entry.label}`}
						checked={anyOn}
						onChange={() => handleToggleKind(entry.kind)}
						className="shrink-0"
					/>
					<button
						type="button"
						onClick={() => {
							if (instances.length > 0) {
								setSelectedKey(instances[0]!.id)
							} else {
								ensurePreviewActiveForEdit()
								const id = addLayerFxItem(layer.id, entry.kind, false)
								if (id) setSelectedKey(id)
							}
						}}
						className="min-w-0 flex-1 truncate text-left"
					>
						{tr(entry.label)}
					</button>
					{entry.multiInstance && (
						<button
							type="button"
							title={`${tr('Add another')} ${tr(entry.label)}`}
							aria-label={`${tr('Add another')} ${tr(entry.label)}`}
							onClick={() => {
								ensurePreviewActiveForEdit()
								const id = addLayerFxItem(layer.id, entry.kind, false)
								if (id) setSelectedKey(id)
							}}
							className="text-ink-muted hover:text-ink hover:bg-hover rounded p-0.5 opacity-0 group-hover:opacity-100 focus:opacity-100"
						>
							<Plus className="h-3 w-3" aria-hidden="true" />
						</button>
					)}
				</div>

				{instances.length > 1 && (
					<div className="space-y-0.5 pl-4">
						{instances.map((inst, idx) => {
							const globalIdx = items.findIndex((x) => x.id === inst.id)
							return (
								<div
									key={inst.id}
									className={`flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] ${
										selectedKey === inst.id ? 'ds-glass-active-row' : 'hover:bg-hover'
									}`}
								>
									<button
										type="button"
										onClick={() =>
											updateLayerFxItem(layer.id, inst.id, { enabled: !inst.enabled }, false)
										}
										className={inst.enabled ? 'text-accent' : 'text-ink-faint'}
									>
										{inst.enabled ? (
											<Eye className="h-2.5 w-2.5" aria-hidden="true" />
										) : (
											<EyeOff className="h-2.5 w-2.5" aria-hidden="true" />
										)}
									</button>
									<button
										type="button"
										onClick={() => setSelectedKey(inst.id)}
										className="min-w-0 flex-1 truncate text-left"
									>
										{tr(entry.shortLabel)} #{idx + 1}
									</button>
									<button
										type="button"
										disabled={globalIdx <= 0}
										onClick={() => {
											ensurePreviewActiveForEdit()
											reorderLayerFxItem(layer.id, globalIdx, globalIdx - 1, false)
										}}
										className="text-ink-muted hover:text-ink disabled:opacity-25"
									>
										<ArrowUp className="h-2.5 w-2.5" aria-hidden="true" />
									</button>
									<button
										type="button"
										disabled={globalIdx >= items.length - 1}
										onClick={() => {
											ensurePreviewActiveForEdit()
											reorderLayerFxItem(layer.id, globalIdx, globalIdx + 1, false)
										}}
										className="text-ink-muted hover:text-ink disabled:opacity-25"
									>
										<ArrowDown className="h-2.5 w-2.5" aria-hidden="true" />
									</button>
									<button
										type="button"
										onClick={() => {
											ensurePreviewActiveForEdit()
											removeLayerFxItem(layer.id, inst.id, false)
											if (selectedKey === inst.id) setSelectedKey('blending')
										}}
										className="text-ink-muted hover:text-danger"
									>
										<Trash2 className="h-2.5 w-2.5" aria-hidden="true" />
									</button>
								</div>
							)
						})}
					</div>
				)}
			</div>
		)
	}

	const panelNode = (
		<div
			ref={panelRef}
			role="dialog"
			aria-modal="false"
			aria-labelledby="layer-style-title"
			style={{ left: panelPos.x, top: panelPos.y, width: PANEL_WIDTH }}
			className="floating-panel fixed z-[75] flex max-w-[calc(100vw-16px)] flex-col shadow-2xl"
		>
			{/* Draggable Header */}
			<div
				onPointerDown={(e) => {
					if (e.button !== 0) return
					const target = e.target as HTMLElement
					if (target.closest('button, input, label, select')) return
					e.currentTarget.setPointerCapture(e.pointerId)
					dragOffsetRef.current = { dx: e.clientX - panelPos.x, dy: e.clientY - panelPos.y }
				}}
				onPointerMove={(e) => {
					if (!dragOffsetRef.current || e.buttons !== 1) return
					const next = clampPanelPos(
						e.clientX - dragOffsetRef.current.dx,
						e.clientY - dragOffsetRef.current.dy,
						panelRef.current?.offsetWidth || PANEL_WIDTH
					)
					lastPanelPos = next
					setPanelPos(next)
				}}
				onPointerUp={(e) => {
					if (dragOffsetRef.current) {
						dragOffsetRef.current = null
						try {
							e.currentTarget.releasePointerCapture(e.pointerId)
						} catch {
							// Already released
						}
					}
				}}
				className="ds-glass-header border-border-subtle flex cursor-grab items-center justify-between gap-2 rounded-t-[6px] border-b px-3 py-2 select-none active:cursor-grabbing"
			>
				<div className="flex min-w-0 items-center gap-1.5">
					<GripHorizontal className="text-ink-faint h-3.5 w-3.5 shrink-0" aria-hidden="true" />
					<h1
						id="layer-style-title"
						className="truncate text-[12.5px] font-semibold tracking-tight"
					>
						{tr('Layer Style —')} {layer.name}
					</h1>
				</div>
				<div className="flex shrink-0 items-center gap-2">
					<label className="flex cursor-pointer items-center gap-1.5 text-[11px]">
						<input
							type="checkbox"
							checked={previewEnabled}
							onChange={(e) => {
								const next = e.target.checked
								setPreviewEnabled(next)
								if (!next) {
									setPreviewBackup(captureSnapshot(layer))
									restoreSnapshot()
								} else if (previewBackup) {
									applySnapshot(previewBackup)
									setPreviewBackup(null)
								}
							}}
						/>
						<span>{tr('Preview')}</span>
					</label>
					<button
						type="button"
						aria-label={tr('Close')}
						onClick={handleCancel}
						className="text-ink-muted hover:bg-hover hover:text-ink rounded p-1"
					>
						<X className="h-3.5 w-3.5" aria-hidden="true" />
					</button>
				</div>
			</div>

			{/* Split Workspace: Left Style Stack + Right Parameter Inspector */}
			<div className="flex h-[420px] max-h-[calc(100dvh-132px)] min-h-0">
				<nav
					aria-label={tr('Layer styles')}
					className="border-border-subtle bg-well/40 w-[196px] shrink-0 overflow-y-auto border-r p-1.5 text-[11px]"
				>
					<button
						type="button"
						onClick={() => setSelectedKey('styles')}
						className={`mb-0.5 flex w-full items-center justify-between rounded px-2 py-1.5 text-left font-medium ${
							selectedKey === 'styles' ? 'ds-glass-active-row' : 'hover:bg-hover'
						}`}
					>
						<span>{tr('Styles')}</span>
						<span className="font-mono-num text-ink-faint text-[10px]">
							{ATELIER_STYLE_PRESETS.length + userPresets.length}
						</span>
					</button>
					<button
						type="button"
						onClick={() => setSelectedKey('blending')}
						className={`mb-1 flex w-full items-center justify-between rounded px-2 py-1.5 text-left font-medium ${
							selectedKey === 'blending' ? 'ds-glass-active-row' : 'hover:bg-hover'
						}`}
					>
						<span>{tr('Blending Options')}</span>
						<span className="font-mono-num text-ink-faint text-[10px]">
							{Math.round(fillOpacity * 100)}%
						</span>
					</button>

					<div className="border-border-subtle my-1 border-t" />

					<div className="space-y-0.5">
						{FX_CATALOG.filter((e) => !e.modern).map(renderNavEntry)}
					</div>

					<div className="border-border-subtle my-1.5 border-t pt-1">
						<div className="text-ink-faint px-1.5 pb-0.5 text-[9.5px] font-semibold uppercase">
							{tr('Modern & 3D')}
						</div>
						<div className="space-y-0.5">
							{FX_CATALOG.filter((e) => e.modern).map(renderNavEntry)}
						</div>
					</div>
				</nav>

				{/* Right Controls Pane */}
				<div className="min-w-0 flex-1 overflow-y-auto p-4 text-[11px]">
					{selectedKey === 'styles' ? (
						<div className="space-y-3">
							<div className="flex items-center justify-between gap-2">
								<h2 className="text-[12px] font-semibold">{tr('Styles')}</h2>
								<div className="flex items-center gap-1">
									<input
										ref={importInputRef}
										type="file"
										accept=".ilfx,.json"
										className="hidden"
										onChange={async (e) => {
											const file = e.target.files?.[0]
											e.target.value = ''
											if (!file) return
											const text = await file.text()
											const imported = parseStylePresetIlfx(text)
											if (!imported) {
												setPresetNotice('Invalid .ilfx')
												return
											}
											const next = [imported, ...userPresets]
											setUserPresets(next)
											saveUserFxPresets(next)
											updateLayer(
												layer.id,
												{
													effects: clonePresetEffects(imported),
													fillOpacity: imported.fillOpacity,
													blendOptions: imported.blendOptions
														? structuredClone(imported.blendOptions)
														: undefined
												},
												false
											)
											setPresetNotice('Imported')
										}}
									/>
									<button
										type="button"
										onClick={() => importInputRef.current?.click()}
										className="ds-btn ds-btn-secondary h-6 gap-1 px-2 text-[10px]"
									>
										<Upload className="h-3 w-3" aria-hidden="true" />
										<span>{tr('Import .ilfx')}</span>
									</button>
									<button
										type="button"
										onClick={() => {
											const preset: LayerStylePreset = {
												id: 'export',
												name: presetName.trim() || layer.name || 'Custom Style',
												category: 'user',
												swatch: '#c4681e',
												fillOpacity,
												effects: { enabled: masterOn, items: structuredClone(items) },
												...(layer.blendOptions
													? { blendOptions: structuredClone(layer.blendOptions) }
													: {})
											}
											const bytes = new TextEncoder().encode(serializeStylePresetIlfx(preset))
											const filename = `${preset.name.toLowerCase().replace(/[^a-z0-9_-]+/g, '-')}.ilfx`
											void saveBinaryFile({
												filename,
												bytes,
												description: 'ImageLab Layer Style',
												mime: 'application/json',
												extensions: ['.ilfx']
											})
												.then((saved) => {
													if (saved) setPresetNotice('Exported')
												})
												.catch(() => setPresetNotice('Export failed'))
										}}
										className="ds-btn ds-btn-secondary h-6 gap-1 px-2 text-[10px]"
									>
										<Download className="h-3 w-3" aria-hidden="true" />
										<span>{tr('Export .ilfx')}</span>
									</button>
								</div>
							</div>

							<div className="flex items-center gap-1.5">
								<input
									type="text"
									value={presetName}
									onChange={(e) => setPresetName(e.target.value)}
									placeholder={tr('Style name')}
									aria-label={tr('New style name')}
									className="ds-select h-6 min-w-0 flex-1 px-2 text-[10.5px]"
								/>
								<button
									type="button"
									onClick={() => {
										const name = presetName.trim()
										if (!name) return
										const newPreset: LayerStylePreset = {
											id: `user-${Date.now()}`,
											name: name.slice(0, 48),
											category: 'user',
											swatch: '#c4681e',
											fillOpacity,
											effects: { enabled: masterOn, items: structuredClone(items) },
											...(layer.blendOptions
												? { blendOptions: structuredClone(layer.blendOptions) }
												: {})
										}
										const next = [newPreset, ...userPresets]
										setUserPresets(next)
										saveUserFxPresets(next)
										setPresetName('')
										setPresetNotice('Saved')
									}}
									className="ds-btn ds-btn-secondary h-6 gap-1 px-2 text-[10px]"
								>
									<Save className="h-3 w-3" aria-hidden="true" />
									<span>{tr('Save')}</span>
								</button>
								{presetNotice && (
									<span className="text-ink-muted shrink-0 text-[10px]">{presetNotice}</span>
								)}
							</div>

							<div className="grid grid-cols-2 gap-1.5">
								{ATELIER_STYLE_PRESETS.map((preset) => (
									<button
										key={preset.id}
										type="button"
										onClick={() => {
											updateLayer(
												layer.id,
												{
													effects: clonePresetEffects(preset),
													fillOpacity: preset.fillOpacity,
													blendOptions: preset.blendOptions
														? structuredClone(preset.blendOptions)
														: undefined
												},
												false
											)
											setPresetNotice(preset.name)
										}}
										className="border-border-subtle hover:bg-hover flex items-center gap-2 rounded border px-2 py-1.5 text-left"
									>
										<span
											aria-hidden="true"
											className="border-border-strong h-5 w-5 shrink-0 rounded border shadow-inner"
											style={
												preset.id.includes('-glass-')
													? {
															background: `linear-gradient(135deg, rgba(255,253,249,0.36) 0%, rgba(255,253,249,0.06) 52%, transparent 100%), ${preset.swatch}`,
															boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.28)'
														}
													: {
															backgroundColor: preset.swatch,
															boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.12)'
														}
											}
										/>
										<span className="min-w-0 flex-1 truncate text-[10.5px] font-medium">
											{tr(preset.name)}
										</span>
									</button>
								))}
							</div>

							{userPresets.length > 0 && (
								<div className="border-border-subtle space-y-1.5 border-t pt-2.5">
									<h3 className="text-ink-muted text-[10px] font-semibold uppercase">
										{tr('Saved Styles')}
									</h3>
									<div className="grid grid-cols-2 gap-1.5">
										{userPresets.map((preset) => (
											<div
												key={preset.id}
												className="border-border-subtle hover:bg-hover flex items-center gap-1.5 rounded border px-2 py-1"
											>
												<button
													type="button"
													onClick={() => {
														updateLayer(
															layer.id,
															{
																effects: clonePresetEffects(preset),
																fillOpacity: preset.fillOpacity,
																blendOptions: preset.blendOptions
																	? structuredClone(preset.blendOptions)
																	: undefined
															},
															false
														)
														setPresetNotice(preset.name)
													}}
													className="flex min-w-0 flex-1 items-center gap-2 text-left"
												>
													<span
														aria-hidden="true"
														className="border-border-subtle h-4 w-4 shrink-0 rounded border"
														style={{ backgroundColor: preset.swatch }}
													/>
													<span className="truncate text-[10.5px]">{preset.name}</span>
												</button>
												<button
													type="button"
													aria-label={`Delete ${preset.name}`}
													onClick={() => {
														const next = userPresets.filter((p) => p.id !== preset.id)
														setUserPresets(next)
														saveUserFxPresets(next)
													}}
													className="text-ink-muted hover:text-danger rounded p-0.5"
												>
													<Trash2 className="h-2.5 w-2.5" aria-hidden="true" />
												</button>
											</div>
										))}
									</div>
								</div>
							)}
						</div>
					) : selectedKey === 'blending' || !selectedItem ? (
						<div className="space-y-3">
							<div className="flex items-center justify-between">
								<h2 className="text-[12px] font-semibold">{tr('Blending Options')}</h2>
								<label className="flex cursor-pointer items-center gap-1.5 text-[10.5px]">
									<input
										type="checkbox"
										checked={masterOn}
										onChange={(e) => {
											ensurePreviewActiveForEdit()
											setLayerFxEnabled(layer.id, e.target.checked, false)
										}}
									/>
									<span>{tr('FX Active')}</span>
								</label>
							</div>
							<div className="flex items-center gap-2">
								<span className="text-ink-muted w-14 shrink-0 text-[10.5px]">{tr('Blend')}</span>
								<GroupedBlendSelect
									ariaLabel="Layer blend mode"
									value={uiBlendMode}
									onChange={(blendMode) => {
										ensurePreviewActiveForEdit()
										updateLayer(layer.id, { blendMode }, false)
									}}
									className="ds-select h-6 min-w-0 flex-1 text-[10.5px]"
								/>
							</div>
							<StudioSlider
								label="Opacity"
								value={uiOpacity}
								defaultValue={1}
								min={0}
								max={1}
								step={0.01}
								displayScale={100}
								decimals={0}
								unit="%"
								onChange={(opacity) => {
									ensurePreviewActiveForEdit()
									updateLayer(layer.id, { opacity }, false)
								}}
								onCommit={() => {}}
							/>
							<StudioSlider
								label="Fill"
								value={fillOpacity}
								defaultValue={1}
								min={0}
								max={1}
								step={0.01}
								displayScale={100}
								decimals={0}
								unit="%"
								onChange={(v) => {
									ensurePreviewActiveForEdit()
									setLayerFillOpacity(layer.id, v, false)
								}}
								onCommit={() => {}}
							/>
							<div className="border-border-subtle space-y-1.5 border-t pt-2.5">
								<label className="flex cursor-pointer items-center gap-1.5 text-[10.5px]">
									<input
										type="checkbox"
										checked={uiBlendOptions?.transparencyShapesLayer !== false}
										onChange={(e) => {
											ensurePreviewActiveForEdit()
											updateLayerBlendOptions(
												layer.id,
												{ transparencyShapesLayer: e.target.checked },
												false
											)
										}}
									/>
									<span>{tr('Transparency shapes layer')}</span>
								</label>
								<label className="flex cursor-pointer items-center gap-1.5 text-[10.5px]">
									<input
										type="checkbox"
										checked={Boolean(uiBlendOptions?.layerMaskHidesEffects)}
										onChange={(e) => {
											ensurePreviewActiveForEdit()
											updateLayerBlendOptions(
												layer.id,
												{ layerMaskHidesEffects: e.target.checked },
												false
											)
										}}
									/>
									<span>{tr('Layer mask hides effects')}</span>
								</label>
							</div>
							<div className="border-border-subtle border-t pt-2">
								<BlendIfSliders
									blendOptions={uiBlendOptions}
									onChange={(patch) => {
										ensurePreviewActiveForEdit()
										updateLayerBlendOptions(layer.id, patch, false)
									}}
								/>
							</div>
							<div className="border-border-subtle space-y-2 border-t pt-2.5">
								<h3 className="text-ink-muted text-[10px] font-semibold uppercase">
									{tr('Global Light')}
								</h3>
								<AngleAltitudeDial
									angle={globalLight.angle}
									altitude={globalLight.altitude}
									showAltitude
									onChangeAngle={(angle) => {
										ensurePreviewActiveForEdit()
										setGlobalLight({ angle }, false)
									}}
									onChangeAltitude={(altitude) => {
										ensurePreviewActiveForEdit()
										setGlobalLight({ altitude }, false)
									}}
									onCommit={() => {}}
								/>
							</div>
							<div className="border-border-subtle flex flex-wrap gap-1.5 border-t pt-2.5">
								<button
									type="button"
									onClick={() => copyLayerStyle(layer.id)}
									className="ds-btn ds-btn-secondary h-6 gap-1 px-2 text-[10.5px]"
								>
									<ClipboardCopy className="h-3 w-3" aria-hidden="true" />
									<span>{tr('Copy Style')}</span>
								</button>
								<button
									type="button"
									disabled={!copiedLayerStyle}
									onClick={() => {
										ensurePreviewActiveForEdit()
										pasteLayerStyle([layer.id], false, false)
									}}
									className="ds-btn ds-btn-secondary h-6 gap-1 px-2 text-[10.5px] disabled:opacity-40"
								>
									<ClipboardPaste className="h-3 w-3" aria-hidden="true" />
									<span>{tr('Paste Style')}</span>
								</button>
								<button
									type="button"
									onClick={() => {
										ensurePreviewActiveForEdit()
										clearLayerStyle(layer.id, false)
									}}
									className="ds-btn ds-btn-secondary h-6 gap-1 px-2 text-[10.5px]"
								>
									<Trash2 className="h-3 w-3" aria-hidden="true" />
									<span>{tr('Clear')}</span>
								</button>
							</div>
						</div>
					) : (
						<div className="space-y-3">
							<div className="flex items-center justify-between gap-2">
								<h2 className="text-[12px] font-semibold">
									{getFxCatalogEntry(selectedItem.kind).label}
								</h2>
								<div className="flex items-center gap-1">
									{getFxCatalogEntry(selectedItem.kind).multiInstance && (
										<button
											type="button"
											title={tr('Duplicate style instance')}
											onClick={() => {
												ensurePreviewActiveForEdit()
												const copyId = duplicateLayerFxItem(layer.id, selectedItem.id, false)
												if (copyId) setSelectedKey(copyId)
											}}
											className="hover:bg-hover text-ink-muted hover:text-ink flex h-6 w-6 items-center justify-center rounded"
										>
											<Copy className="h-3 w-3" aria-hidden="true" />
										</button>
									)}
									<button
										type="button"
										title={tr('Reset style defaults')}
										onClick={() => {
											const def = createDefaultFxItem(selectedItem.kind, selectedItem.id)
											patchItem(selectedItem, def)
										}}
										className="hover:bg-hover text-ink-muted hover:text-ink flex h-6 w-6 items-center justify-center rounded"
									>
										<RotateCcw className="h-3 w-3" aria-hidden="true" />
									</button>
									<button
										type="button"
										title={tr('Remove style')}
										onClick={() => {
											ensurePreviewActiveForEdit()
											removeLayerFxItem(layer.id, selectedItem.id, false)
											setSelectedKey('blending')
										}}
										className="hover:bg-hover text-ink-muted hover:text-danger flex h-6 w-6 items-center justify-center rounded"
									>
										<Trash2 className="h-3 w-3" aria-hidden="true" />
									</button>
								</div>
							</div>
							{renderItemEditor(selectedItem)}
						</div>
					)}
				</div>
			</div>

			{/* Footer */}
			<div className="border-border-subtle flex items-center justify-between gap-2 border-t px-4 py-2.5">
				<button
					type="button"
					onClick={() => {
						updateLayerEffects(layer.id, undefined, false)
						setLayerFillOpacity(layer.id, 1, false)
						setSelectedKey('blending')
					}}
					className="ds-btn ds-btn-secondary h-7 px-2.5 text-[11px]"
				>
					{tr('Reset All')}
				</button>
				<div className="flex items-center gap-2">
					<button
						type="button"
						onClick={handleCancel}
						className="ds-btn ds-btn-secondary h-7 px-3 text-[11.5px]"
					>
						{tr('Cancel')}
					</button>
					<button
						type="button"
						onClick={handleOk}
						className="ds-btn ds-btn-primary h-7 px-4 text-[11.5px]"
					>
						{tr('OK')}
					</button>
				</div>
			</div>
		</div>
	)

	return typeof document !== 'undefined' ? createPortal(panelNode, document.body) : panelNode
}
