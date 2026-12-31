// Text, 3D Light, Hand/Zoom & Eyedropper Options
// ----------------------------------------------
// Description: Compact tool-bar options for Type (T), 3D Light (K, including Lighting Mood spheres
// and DoF Focus picker), Hand/Zoom (H/Z), and Eyedropper (I).

import {
	AlignCenter,
	AlignLeft,
	AlignRight,
	Copy,
	Crosshair,
	Italic,
	Minus,
	Plus,
	RotateCcw,
	Shapes,
	Upload
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useT, useTr } from '../../../lib/i18n'
import type { Light3D } from '../../../lib/types'
import {
	DEFAULT_GLYPH_TRANSFORM,
	listCustomFontFamilies,
	registerCustomFontFromBytes
} from '../../../lib/vector'
import { getActiveDocument, useStudioStore } from '../../../store/studioStore'
import { PresetSphereIcon } from '../StudioIcons'
import { StudioSlider } from '../StudioSlider'
import { stepActiveViewportZoom } from '../Viewport'

const FONT_FAMILIES = [
	'DM Serif Display',
	'Libre Baskerville',
	'Raleway',
	'Source Code Pro',
	'sans-serif'
] as const

export function TextLightOptions() {
	const tr = useTr()
	const t = useT()
	const activeTool = useStudioStore((s) => s.activeTool)
	const activeDoc = useStudioStore((s) => getActiveDocument(s))
	const selectedLightId = useStudioStore((s) => s.selectedLightId)
	const pickingFocus = useStudioStore((s) => s.pickingFocus)
	const eyedropperHex = useStudioStore((s) => s.eyedropperHex)
	const zoom = useStudioStore((s) => s.zoom)
	const selectedGlyphIndex = useStudioStore((s) => s.selectedGlyphIndex)
	const customFontRevision = useStudioStore((s) => s.customFontRevision)

	const updateTextStyle = useStudioStore((s) => s.updateTextStyle)
	const addTextLayer = useStudioStore((s) => s.addTextLayer)
	const setActiveTool = useStudioStore((s) => s.setActiveTool)
	const setTextLayoutMode = useStudioStore((s) => s.setTextLayoutMode)
	const updateTextPathOptions = useStudioStore((s) => s.updateTextPathOptions)
	const updateTextAreaOptions = useStudioStore((s) => s.updateTextAreaOptions)
	const attachSelectedShapeAsTextPath = useStudioStore((s) => s.attachSelectedShapeAsTextPath)
	const createTextLayerOutlines = useStudioStore((s) => s.createTextLayerOutlines)
	const resetTextGlyphTransform = useStudioStore((s) => s.resetTextGlyphTransform)
	const bumpCustomFontRevision = useStudioStore((s) => s.bumpCustomFontRevision)
	const commitHistory = useStudioStore((s) => s.commitHistory)
	const requestFitView = useStudioStore((s) => s.requestFitView)
	const updateRelight = useStudioStore((s) => s.updateRelight)
	const updateLight = useStudioStore((s) => s.updateLight)
	const addLight = useStudioStore((s) => s.addLight)
	const applyLightingPreset = useStudioStore((s) => s.applyLightingPreset)
	const setPickingFocus = useStudioStore((s) => s.setPickingFocus)
	const setBrush = useStudioStore((s) => s.setBrush)
	const setShapeOptions = useStudioStore((s) => s.setShapeOptions)
	const recolorSelectedVectorTargets = useStudioStore((s) => s.recolorSelectedVectorTargets)
	const showToast = useStudioStore((s) => s.showToast)

	const selectedLayer = activeDoc.layers.find((l) => l.id === activeDoc.selectedLayerId)
	const selectedLight =
		activeDoc.relight.lights.find((l) => l.id === selectedLightId) ?? activeDoc.relight.lights[0]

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

	if (activeTool === 'hand' || activeTool === 'zoom') {
		return (
			<div className="flex items-center gap-1.5">
				<button
					type="button"
					aria-label={tr('Zoom out')}
					onClick={() => stepActiveViewportZoom(0.8)}
					className="hover:bg-hover border-border-subtle rounded border px-1.5"
				>
					<Minus className="h-3 w-3" aria-hidden="true" />
				</button>
				<span className="font-mono-num w-11 text-center text-[11px]">
					{Math.round(zoom * 100)}%
				</span>
				<button
					type="button"
					aria-label={tr('Zoom in')}
					onClick={() => stepActiveViewportZoom(1.25)}
					className="hover:bg-hover border-border-subtle rounded border px-1.5"
				>
					<Plus className="h-3 w-3" aria-hidden="true" />
				</button>
				<button
					type="button"
					onClick={() => stepActiveViewportZoom(1, true)}
					className="hover:bg-hover border-border-subtle rounded border px-2 text-[11px]"
				>
					100%
				</button>
				<button
					type="button"
					onClick={requestFitView}
					className="hover:bg-hover border-border-subtle rounded border px-2 text-[11px] whitespace-nowrap"
				>
					{t('fitToScreen')}
				</button>
			</div>
		)
	}

	const fontInputRef = useRef<HTMLInputElement>(null)
	const [sizeDraft, setSizeDraft] = useState<string>(
		String(selectedLayer?.textStyle?.fontSize ?? 72)
	)
	useEffect(() => {
		if (selectedLayer?.textStyle?.fontSize !== undefined) {
			setSizeDraft(String(selectedLayer.textStyle.fontSize))
		}
	}, [selectedLayer?.id, selectedLayer?.textStyle?.fontSize])
	const customFamilies = customFontRevision >= 0 ? listCustomFontFamilies() : []
	const allFonts = Array.from(
		new Set([
			...FONT_FAMILIES,
			...customFamilies,
			...(selectedLayer?.textStyle?.fontFamily ? [selectedLayer.textStyle.fontFamily] : [])
		])
	)

	const handleFontUpload = async (file: File | undefined) => {
		if (!file) return
		try {
			const buf = await file.arrayBuffer()
			const reg = await registerCustomFontFromBytes(buf, file.name)
			bumpCustomFontRevision()
			if (selectedLayer?.kind === 'text' && selectedLayer.textStyle) {
				updateTextStyle(selectedLayer.id, { fontFamily: reg.family }, true)
			}
			showToast(`Loaded font "${reg.family}"`, 'success')
		} catch (err) {
			showToast(
				`Failed to load font: ${err instanceof Error ? err.message : 'Unsupported file'}`,
				'error'
			)
		}
	}

	if (activeTool === 'touch-type') {
		const isText = Boolean(selectedLayer?.kind === 'text' && selectedLayer.textStyle)
		const ts = isText ? selectedLayer!.textStyle! : null
		const activeGlyphChar =
			ts && selectedGlyphIndex !== null ? (ts.text[selectedGlyphIndex] ?? '') : ''
		const activeGlyphTr =
			ts && selectedGlyphIndex !== null
				? (ts.glyphTransforms?.[selectedGlyphIndex] ?? DEFAULT_GLYPH_TRANSFORM)
				: null
		const hasAnyGlyphEdits = Boolean(
			ts?.glyphTransforms && Object.keys(ts.glyphTransforms).length > 0
		)
		return (
			<div className="flex items-center gap-2 text-[11px]">
				{isText && selectedLayer && ts ? (
					<>
						{selectedGlyphIndex !== null && activeGlyphTr ? (
							<>
								<span className="bg-accent-soft text-accent-ink rounded px-1.5 py-0.5 font-mono text-[10.5px] font-semibold">
									{activeGlyphChar === ' ' ? '␣' : activeGlyphChar} #{selectedGlyphIndex + 1}
								</span>
								<span className="font-mono-num text-ink-muted text-[10px]">
									{Math.round(activeGlyphTr.dx)},{Math.round(activeGlyphTr.dy)}
									{tr('px ·')} {Math.round(activeGlyphTr.scaleX * 100)}% ·{' '}
									{Math.round(activeGlyphTr.rotationDeg)}°
								</span>
								<button
									type="button"
									title={tr('Reset selected glyph transform')}
									onClick={() => resetTextGlyphTransform(selectedLayer.id, selectedGlyphIndex)}
									className="border-border-subtle hover:bg-hover flex h-5 items-center gap-1 rounded border px-1.5 text-[10px]"
								>
									<RotateCcw className="h-3 w-3" aria-hidden="true" />
									<span>{tr('Reset Glyph')}</span>
								</button>
							</>
						) : (
							<span className="text-ink-muted whitespace-nowrap">
								{tr('Click any letter to move, scale corners, or rotate')}
							</span>
						)}
						{hasAnyGlyphEdits && (
							<button
								type="button"
								onClick={() => resetTextGlyphTransform(selectedLayer.id)}
								className="border-border-subtle hover:bg-hover text-ink-muted h-5 rounded border px-1.5 text-[10px]"
							>
								{tr('Reset All')}
							</button>
						)}
						<button
							type="button"
							title={tr(
								'Convert live text (with Touch Type transforms) to exact vector curves (Ctrl+Shift+O)'
							)}
							onClick={() => void createTextLayerOutlines(selectedLayer.id)}
							className="bg-accent-soft text-accent-ink flex h-5 items-center gap-1 rounded px-2 text-[10.5px] font-medium"
						>
							<Shapes className="h-3 w-3" aria-hidden="true" />
							<span>{tr('Outlines')}</span>
						</button>
					</>
				) : (
					<span className="text-ink-muted whitespace-nowrap">
						{tr('Select a live Text layer to edit individual letters')}
					</span>
				)}
				<button
					type="button"
					onClick={() => setActiveTool('text')}
					className="border-border-subtle hover:bg-hover h-5 rounded border px-2 text-[10.5px]"
				>
					{tr('Type (T)')}
				</button>
			</div>
		)
	}

	if (activeTool === 'text') {
		const isText = Boolean(selectedLayer?.kind === 'text' && selectedLayer.textStyle)
		const ts = isText ? selectedLayer!.textStyle! : null
		const mode = ts?.textMode ?? 'point'
		return (
			<div className="flex items-center gap-1.5">
				<input
					ref={fontInputRef}
					type="file"
					accept=".ttf,.otf,.woff"
					className="hidden"
					onChange={(e) => {
						void handleFontUpload(e.target.files?.[0])
						e.target.value = ''
					}}
				/>
				{isText && selectedLayer && ts ? (
					<>
						<select
							id="options-text-font"
							name="textFontFamily"
							aria-label={tr('Font family')}
							value={ts.fontFamily}
							onChange={(e) =>
								updateTextStyle(selectedLayer.id, { fontFamily: e.target.value }, true)
							}
							className="bg-well border-border-subtle h-[22px] max-w-[136px] rounded border px-1.5 text-[11px]"
						>
							{allFonts.map((f) => (
								<option key={f} value={f}>
									{f}
								</option>
							))}
						</select>
						<button
							type="button"
							title={tr('Import local .ttf / .otf / .woff font')}
							onClick={() => fontInputRef.current?.click()}
							className="border-border-subtle hover:bg-hover flex h-[22px] items-center gap-1 rounded border px-1.5 text-[10px]"
						>
							<Upload className="h-3 w-3" aria-hidden="true" />
							<span>{tr('Font')}</span>
						</button>
						<input
							id="options-text-size"
							name="textFontSize"
							type="number"
							aria-label={tr('Font size')}
							min={8}
							max={400}
							value={sizeDraft}
							onChange={(e) => {
								const raw = e.target.value
								setSizeDraft(raw)
								const num = Number(raw)
								if (Number.isFinite(num) && num >= 8 && num <= 400) {
									updateTextStyle(selectedLayer.id, { fontSize: Math.round(num) }, false)
								}
							}}
							onBlur={() => {
								const num = Number(sizeDraft)
								const clamped = Math.max(
									8,
									Math.min(400, Math.round(Number.isFinite(num) ? num : ts.fontSize))
								)
								setSizeDraft(String(clamped))
								if (clamped !== ts.fontSize) {
									updateTextStyle(selectedLayer.id, { fontSize: clamped }, true)
								} else {
									commitHistory('Edit Text', 'text')
								}
							}}
							onKeyDown={(e) => {
								if (e.key === 'Enter') {
									e.currentTarget.blur()
								}
							}}
							className="bg-well border-border-subtle font-mono-num h-[22px] w-13 rounded border px-1.5 text-[11px]"
						/>
						<input
							id="options-text-color"
							name="textColor"
							type="color"
							aria-label={tr('Text color')}
							value={ts.color}
							onChange={(e) => {
								const val = e.target.value
								scheduleColorUpdate(() => updateTextStyle(selectedLayer.id, { color: val }, false))
							}}
							onBlur={() => commitHistory('Edit Text', 'text')}
							className="h-5 w-6 cursor-pointer border-0 bg-transparent"
						/>
						<button
							type="button"
							aria-pressed={ts.italic}
							aria-label={tr('Italic')}
							onClick={() => updateTextStyle(selectedLayer.id, { italic: !ts.italic }, true)}
							className={`border-border-subtle rounded border px-1.5 ${
								ts.italic ? 'bg-accent-soft text-accent border-transparent' : 'hover:bg-hover'
							}`}
						>
							<Italic className="h-3 w-3" aria-hidden="true" />
						</button>
						<div className="ds-segmented">
							{(
								[
									{ id: 'left', Icon: AlignLeft },
									{ id: 'center', Icon: AlignCenter },
									{ id: 'right', Icon: AlignRight }
								] as const
							).map(({ id, Icon }) => (
								<button
									key={id}
									type="button"
									aria-label={`Align ${id}`}
									aria-pressed={ts.align === id}
									onClick={() => updateTextStyle(selectedLayer.id, { align: id }, true)}
									className="ds-chrome-toggle"
								>
									<Icon className="h-3 w-3" aria-hidden="true" />
								</button>
							))}
						</div>
						<div className="ds-segmented" role="group" aria-label={tr('Text layout mode')}>
							{(['point', 'area', 'path'] as const).map((m) => (
								<button
									key={m}
									type="button"
									aria-pressed={mode === m}
									onClick={() => setTextLayoutMode(selectedLayer.id, m)}
									className="ds-segmented-btn h-5 px-1.5 text-[10px] capitalize"
								>
									{m}
								</button>
							))}
						</div>
						{mode === 'area' && (
							<label className="flex items-center gap-1 text-[10.5px]">
								<span className="text-ink-muted">{tr('Cols')}</span>
								<select
									aria-label={tr('Area text columns')}
									value={ts.areaOptions?.columns ?? 2}
									onChange={(e) =>
										updateTextAreaOptions(
											selectedLayer.id,
											{ columns: Number(e.target.value) },
											true
										)
									}
									className="bg-well border-border-subtle h-5 rounded border px-1 font-mono text-[10px]"
								>
									{[1, 2, 3, 4].map((c) => (
										<option key={c} value={c}>
											{c}
										</option>
									))}
								</select>
							</label>
						)}
						{mode === 'path' && (
							<>
								<label className="flex items-center gap-1 text-[10.5px]">
									<span className="text-ink-muted">{tr('Start')}</span>
									<input
										type="number"
										aria-label={tr('Path start percent')}
										min={0}
										max={95}
										value={Math.round(ts.pathOptions?.startOffsetPct ?? 0)}
										onChange={(e) =>
											updateTextPathOptions(
												selectedLayer.id,
												{ startOffsetPct: Math.max(0, Math.min(95, Number(e.target.value) || 0)) },
												true
											)
										}
										className="bg-well border-border-subtle font-mono-num h-5 w-11 rounded border px-1 text-[10px]"
									/>
								</label>
								<button
									type="button"
									aria-pressed={Boolean(ts.pathOptions?.flipSide)}
									title={tr('Flip text inside / outside the path')}
									onClick={() =>
										updateTextPathOptions(
											selectedLayer.id,
											{ flipSide: !ts.pathOptions?.flipSide },
											true
										)
									}
									className={`h-5 rounded border px-1.5 text-[10px] ${
										ts.pathOptions?.flipSide
											? 'bg-accent-soft text-accent-ink border-transparent'
											: 'border-border-subtle hover:bg-hover'
									}`}
								>
									{tr('Flip')}
								</button>
							</>
						)}
						<button
							type="button"
							title={tr('Touch Type: move, scale & rotate individual letters (Shift+T)')}
							onClick={() => setActiveTool('touch-type')}
							className="border-border-subtle hover:bg-hover h-5 rounded border px-1.5 text-[10.5px] whitespace-nowrap"
						>
							{tr('Touch (Shift+T)')}
						</button>
						<button
							type="button"
							title={tr('Convert live text into exact OpenType Bézier outlines (Ctrl+Shift+O)')}
							onClick={() => void createTextLayerOutlines(selectedLayer.id)}
							className="bg-accent-soft text-accent-ink flex h-5 items-center gap-1 rounded px-2 text-[10.5px] font-medium whitespace-nowrap"
						>
							<Shapes className="h-3 w-3" aria-hidden="true" />
							<span>{tr('Outlines')}</span>
						</button>
					</>
				) : (
					<>
						<span className="text-ink-muted text-[11px] whitespace-nowrap">
							{t('optClickCanvasText')}
						</span>
						{selectedLayer?.shapeSpec && (
							<button
								type="button"
								title={tr('Create live Type on a Path following the selected shape')}
								onClick={() => attachSelectedShapeAsTextPath()}
								className="bg-accent-soft text-accent-ink h-5 rounded px-2 text-[10.5px] font-medium whitespace-nowrap"
							>
								{tr('Type on Path')}
							</button>
						)}
					</>
				)}
				<button
					type="button"
					onClick={() => addTextLayer('IMAGELAB')}
					className="border-border-subtle hover:bg-hover rounded border px-2 text-[11px] whitespace-nowrap"
				>
					{t('optAddText')}
				</button>
			</div>
		)
	}

	if (activeTool === 'light') {
		return (
			<div className="flex items-center gap-2">
				<label
					htmlFor="options-relight-enabled"
					className="flex items-center gap-1 text-[11px] whitespace-nowrap"
				>
					<input
						id="options-relight-enabled"
						name="relightEnabled"
						type="checkbox"
						checked={activeDoc.relight.enabled}
						onChange={(e) => updateRelight({ enabled: e.target.checked }, true)}
					/>
					<span>{t('optRelightToggle')}</span>
				</label>

				{/* Lighting Mood Preset Spheres (folded seamlessly into Compose) */}
				<div className="ds-segmented" role="group" aria-label={tr('Lighting mood presets')}>
					{(['studio', 'golden', 'cyber', 'noir', 'flat'] as const).map((preset) => (
						<button
							key={preset}
							type="button"
							title={`Lighting preset: ${preset}`}
							onClick={() => applyLightingPreset(preset)}
							className="ds-segmented-btn gap-1 px-1.5 text-[10.5px] capitalize"
						>
							<PresetSphereIcon preset={preset} className="h-3.5 w-3.5" />
							<span className="hidden xl:inline">{preset}</span>
						</button>
					))}
				</div>

				{selectedLight && (
					<>
						<select
							id="options-light-kind"
							name="lightKind"
							aria-label={tr('Light kind')}
							value={selectedLight.kind}
							onChange={(e) =>
								updateLight(selectedLight.id, { kind: e.target.value as Light3D['kind'] }, true)
							}
							className="bg-well border-border-subtle h-[22px] rounded border px-1.5 text-[11px]"
						>
							<option value="point">{t('optLightPoint')}</option>
							<option value="directional">{t('optLightDir')}</option>
							<option value="rim">{t('optLightRim')}</option>
						</select>
						<input
							id="options-light-color"
							name="lightColor"
							type="color"
							aria-label={tr('Light color')}
							value={selectedLight.color}
							onChange={(e) => {
								const val = e.target.value
								scheduleColorUpdate(() => updateLight(selectedLight.id, { color: val }, false))
							}}
							onBlur={() => commitHistory('Move 3D Light', 'relight')}
							className="h-5 w-6 cursor-pointer border-0 bg-transparent"
						/>
						<StudioSlider
							label="Int"
							value={selectedLight.intensity}
							defaultValue={1.5}
							min={0}
							max={4}
							step={0.05}
							decimals={2}
							onChange={(intensity) => updateLight(selectedLight.id, { intensity })}
							className="flex items-center gap-1.5 text-[11px]"
							labelClassName="text-ink-muted"
							trackClassName="w-14"
							readoutClassName="font-mono-num w-9 shrink-0 text-right"
						/>
						<span className="bg-border-subtle h-3.5 w-px shrink-0" aria-hidden="true" />
						<StudioSlider
							label="Z"
							value={selectedLight.z}
							defaultValue={0.5}
							min={0}
							max={1.6}
							step={0.01}
							decimals={2}
							onChange={(z) => updateLight(selectedLight.id, { z })}
							className="flex items-center gap-1.5 text-[11px]"
							labelClassName="text-ink-muted"
							trackClassName="w-12"
							readoutClassName="font-mono-num w-9 shrink-0 text-right"
						/>
					</>
				)}
				<button
					type="button"
					onClick={addLight}
					className="border-border-subtle hover:bg-hover rounded border px-2 text-[11px] whitespace-nowrap"
				>
					{t('optAddLight')}
				</button>
				<button
					type="button"
					aria-pressed={pickingFocus}
					onClick={() => setPickingFocus(!pickingFocus)}
					title={t('pickFocusHint')}
					className={`flex items-center gap-1 rounded border px-1.5 text-[11px] whitespace-nowrap ${
						pickingFocus
							? 'bg-accent-soft text-accent border-transparent font-medium'
							: 'border-border-subtle hover:bg-hover'
					}`}
				>
					<Crosshair className="h-3 w-3" aria-hidden="true" />
					<span>{t('pickFocus')}</span>
				</button>
			</div>
		)
	}

	if (activeTool === 'eyedropper') {
		return (
			<div className="flex items-center gap-2">
				{eyedropperHex ? (
					<>
						<span
							className="border-border-strong h-4 w-4 rounded border"
							style={{ backgroundColor: eyedropperHex }}
						/>
						<span className="font-mono-num text-[11px] font-medium">{eyedropperHex}</span>
						<button
							type="button"
							onClick={() => {
								if (typeof navigator !== 'undefined' && navigator.clipboard) {
									void navigator.clipboard.writeText(eyedropperHex)
									showToast(`Copied ${eyedropperHex}`, 'success')
								}
							}}
							className="border-border-subtle hover:bg-hover flex items-center gap-1 rounded border px-2 text-[11px]"
						>
							<Copy className="h-3 w-3" aria-hidden="true" />
							<span>{t('optCopy')}</span>
						</button>
						<button
							type="button"
							onClick={() => {
								setBrush({ color: eyedropperHex })
								showToast(`Brush color set to ${eyedropperHex}`, 'info')
							}}
							className="border-border-subtle hover:bg-hover rounded border px-2 text-[11px]"
						>
							{`→ ${t('colorTargetBrush')}`}
						</button>
						<button
							type="button"
							onClick={() => {
								setShapeOptions({ fill: eyedropperHex })
								const applied = recolorSelectedVectorTargets(eyedropperHex, 'fill', true)
								showToast(
									applied
										? `Applied ${eyedropperHex} → Vector Fill`
										: `Shape fill set to ${eyedropperHex}`,
									'info'
								)
							}}
							className="border-border-subtle hover:bg-hover rounded border px-2 text-[11px]"
						>
							{`→ ${t('colorTargetFill')}`}
						</button>
					</>
				) : (
					<span className="text-ink-muted text-[11px]">{t('optClickSampleHex')}</span>
				)}
			</div>
		)
	}

	return null
}
