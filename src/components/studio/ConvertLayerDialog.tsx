// Convert Layer Type Studio Dialog
// --------------------------------
// Description: Native <dialog> for 2-tier Simple ($0) and Advanced/AI layer type conversions
// (Raster, Vector Silhouette/Multi-Color/AI, Pixel-Art Quantize, Live Pattern Tile) with live preview.

import { Loader2, Sparkles, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { getEffectiveKey } from '../../lib/aiClient'
import { getLayerTypeInfo } from '../../lib/layerClassification'
import { computeLayerConversion, type LayerConversionResult } from '../../lib/layerConvert'
import { PIXEL_QUANTIZE_PALETTES } from '../../lib/pixelQuantize'
import type {
	LayerConvertOptions,
	LayerConvertTarget,
	PixelQuantizePaletteId,
	QuantizeDitherMode,
	VectorizeMethod
} from '../../lib/types'
import { getActiveDocument, useStudioStore } from '../../store/studioStore'
import { StudioSlider } from './StudioSlider'

const TARGET_LABEL: Record<LayerConvertTarget, string> = {
	vector: 'Vector',
	raster: 'Raster',
	'pixel-art': 'Pixel Art',
	pattern: 'Pattern'
}

export function ConvertLayerDialog() {
	const dialogRef = useRef<HTMLDialogElement>(null)
	const convertDialogState = useStudioStore((s) => s.convertDialogState)
	const closeConvertLayerDialog = useStudioStore((s) => s.closeConvertLayerDialog)
	const applyLayerConversionResult = useStudioStore((s) => s.applyLayerConversionResult)
	const settings = useStudioStore((s) => s.settings)
	const activeDoc = useStudioStore((s) => getActiveDocument(s))

	const layer = useMemo(
		() =>
			convertDialogState
				? (activeDoc.layers.find((l) => l.id === convertDialogState.layerId) ?? null)
				: null,
		[activeDoc.layers, convertDialogState]
	)

	const typeInfo = useMemo(() => (layer ? getLayerTypeInfo(layer) : null), [layer])
	const validTargets = useMemo<LayerConvertTarget[]>(
		() => typeInfo?.targets ?? ['vector', 'raster', 'pixel-art', 'pattern'],
		[typeInfo]
	)

	const [target, setTarget] = useState<LayerConvertTarget>('vector')
	const [outputMode, setOutputMode] = useState<'replace' | 'duplicate'>('replace')

	// Rasterize params
	const [rasterScale, setRasterScale] = useState<1 | 2 | 4>(1)
	const [bakeAdjustments, setBakeAdjustments] = useState(false)

	// Vectorize params
	const [vectorMethod, setVectorMethod] = useState<VectorizeMethod>('silhouette')
	const [threshold, setThreshold] = useState(128)
	const [invertThreshold, setInvertThreshold] = useState(false)
	const [colorCount, setColorCount] = useState(6)
	const [smoothness, setSmoothness] = useState(0.45)
	const [cornerAngleDeg, setCornerAngleDeg] = useState(115)
	const [minAreaPx, setMinAreaPx] = useState(16)
	const [strokeOnly, setStrokeOnly] = useState(false)

	// Pixel-Art params
	const [pixelSize, setPixelSize] = useState(8)
	const [paletteId, setPaletteId] = useState<PixelQuantizePaletteId>('adaptive')
	const [paletteColors, setPaletteColors] = useState(16)
	const [ditherMode, setDitherMode] = useState<QuantizeDitherMode>('bayer4')

	// Pattern params
	const [patternScale, setPatternScale] = useState(0.35)

	// Preview state
	const [busy, setBusy] = useState(false)
	const [error, setError] = useState<string | null>(null)
	const [preview, setPreview] = useState<LayerConversionResult | null>(null)
	const runSeqRef = useRef(0)

	// Sync target & native dialog open state
	useEffect(() => {
		const dlg = dialogRef.current
		if (!dlg) return
		if (convertDialogState && layer) {
			const nextTarget =
				convertDialogState.initialTarget && validTargets.includes(convertDialogState.initialTarget)
					? convertDialogState.initialTarget
					: (validTargets[0] ?? 'raster')
			setTarget(nextTarget)
			setOutputMode('replace')
			setPreview(null)
			setError(null)
			if (!dlg.open) {
				dlg.showModal()
				dlg.focus()
			}
		} else if (dlg.open) {
			dlg.close()
		}
	}, [convertDialogState, layer, validTargets])

	const buildOptions = (): LayerConvertOptions => ({
		target,
		outputMode,
		rasterScale,
		bakeAdjustments,
		vectorMethod,
		threshold,
		invertThreshold,
		colorCount,
		smoothness,
		cornerAngleDeg,
		minAreaPx,
		strokeOnly,
		pixelSize,
		paletteId,
		paletteColors,
		ditherMode,
		patternScale
	})

	const isDirectVectorSource = Boolean(
		target === 'vector' &&
		typeInfo &&
		(typeInfo.subtype === 'shape' ||
			typeInfo.subtype === 'procedural' ||
			typeInfo.subtype === 'svg' ||
			typeInfo.subtype === 'text')
	)
	const isAiVectorize = target === 'vector' && !isDirectVectorSource && vectorMethod === 'ai-clean'
	const hasApiKey = Boolean(getEffectiveKey(settings.provider, settings))

	const runPreview = async () => {
		if (!layer) return
		const seq = ++runSeqRef.current
		setBusy(true)
		setError(null)
		try {
			const res = await computeLayerConversion(
				layer,
				buildOptions(),
				{ width: activeDoc.width, height: activeDoc.height },
				settings
			)
			if (runSeqRef.current !== seq) return
			setPreview(res)
		} catch (err) {
			if (runSeqRef.current !== seq) return
			setPreview(null)
			setError(err instanceof Error ? err.message : 'Conversion failed')
		} finally {
			if (runSeqRef.current === seq) setBusy(false)
		}
	}

	// Auto-run debounced local ($0) preview whenever parameters change (never auto-runs paid AI!)
	useEffect(() => {
		if (!convertDialogState || !layer || isAiVectorize) {
			if (isAiVectorize) {
				setPreview(null)
				setError(null)
			}
			return
		}
		const timer = window.setTimeout(() => {
			void runPreview()
		}, 120)
		return () => window.clearTimeout(timer)
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [
		convertDialogState,
		layer?.id,
		target,
		rasterScale,
		bakeAdjustments,
		vectorMethod,
		threshold,
		invertThreshold,
		colorCount,
		smoothness,
		cornerAngleDeg,
		minAreaPx,
		strokeOnly,
		pixelSize,
		paletteId,
		paletteColors,
		ditherMode,
		patternScale,
		isAiVectorize
	])

	const handleApply = async () => {
		if (!layer) return
		if (preview) {
			applyLayerConversionResult(layer.id, preview, outputMode)
			closeConvertLayerDialog()
			return
		}
		const seq = ++runSeqRef.current
		setBusy(true)
		setError(null)
		try {
			const res = await computeLayerConversion(
				layer,
				buildOptions(),
				{ width: activeDoc.width, height: activeDoc.height },
				settings
			)
			if (runSeqRef.current !== seq) return
			applyLayerConversionResult(layer.id, res, outputMode)
			closeConvertLayerDialog()
		} catch (err) {
			if (runSeqRef.current !== seq) return
			setError(err instanceof Error ? err.message : 'Conversion failed')
		} finally {
			if (runSeqRef.current === seq) setBusy(false)
		}
	}

	return (
		<dialog
			ref={dialogRef}
			tabIndex={-1}
			closedby="any"
			onClose={closeConvertLayerDialog}
			aria-labelledby="convert-layer-title"
			className="bg-panel text-ink border-border-subtle fixed inset-0 m-auto max-h-[86dvh] w-[min(94vw,680px)] flex-col overflow-hidden rounded-lg border p-0 shadow-2xl outline-none backdrop:bg-black/55 open:flex"
		>
			{layer && typeInfo && (
				<>
					{/* Header */}
					<div className="border-border-subtle flex items-center justify-between border-b px-3.5 py-2.5">
						<div className="flex items-center gap-2">
							<h2 id="convert-layer-title" className="text-[12.5px] font-semibold">
								Convert Layer
							</h2>
							<span className="bg-well border-border-subtle text-ink-muted rounded border px-1.5 py-0.5 font-mono text-[9.5px] uppercase">
								{typeInfo.shortBadge}
							</span>
							<span className="text-ink-muted max-w-[220px] truncate text-[11px]">
								{layer.name}
							</span>
						</div>
						<button
							type="button"
							aria-label="Close"
							onClick={closeConvertLayerDialog}
							className="text-ink-muted hover:text-ink hover:bg-hover rounded p-1"
						>
							<X className="h-3.5 w-3.5" aria-hidden="true" />
						</button>
					</div>

					{/* Body: Live Preview (left) + Target & Method Controls (right) */}
					<div className="grid min-h-0 flex-1 grid-cols-1 gap-3 overflow-y-auto p-3.5 sm:grid-cols-[1.05fr_1fr]">
						{/* Live Preview Stage */}
						<div className="flex flex-col gap-1.5">
							<div className="checker-bg border-border-subtle relative flex aspect-square max-h-[320px] w-full items-center justify-center overflow-hidden rounded border p-2">
								{preview?.previewDataUrl ? (
									<img
										src={preview.previewDataUrl}
										alt="Conversion preview"
										style={target === 'pixel-art' ? { imageRendering: 'pixelated' } : undefined}
										className="max-h-full max-w-full object-contain"
									/>
								) : (
									<div className="text-ink-faint flex flex-col items-center gap-1.5 text-[11px]">
										{busy ? (
											<>
												<Loader2 className="text-accent h-5 w-5 animate-spin" aria-hidden="true" />
												<span>Computing…</span>
											</>
										) : isAiVectorize ? (
											<span>Click Run AI Preview</span>
										) : (
											<span>No preview</span>
										)}
									</div>
								)}
								{busy && preview && (
									<div className="bg-panel/85 border-border-subtle absolute right-2 bottom-2 flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px]">
										<Loader2 className="text-accent h-3 w-3 animate-spin" aria-hidden="true" />
										<span>Updating</span>
									</div>
								)}
							</div>
							<div className="flex items-center justify-between text-[10.5px]">
								<span className="text-ink-muted truncate">
									{error ? (
										<span className="text-danger">{error}</span>
									) : (
										(preview?.summary ?? `${layer.width}×${layer.height} px`)
									)}
								</span>
								<span className="text-ink-faint font-mono-num shrink-0 text-[10px]">
									{isAiVectorize ? 'NB3 API' : '$0 Local'}
								</span>
							</div>
						</div>

						{/* Right Column: Target + Method + Params */}
						<div className="flex flex-col gap-2.5 text-[11px]">
							{/* Target Type Tabs */}
							<div className="ds-segmented w-full" role="tablist" aria-label="Target layer type">
								{validTargets.map((tgt) => (
									<button
										key={tgt}
										type="button"
										role="tab"
										aria-selected={target === tgt}
										aria-pressed={target === tgt}
										onClick={() => setTarget(tgt)}
										className="ds-segmented-btn h-7 flex-1 px-1.5 text-[10.5px]"
									>
										{TARGET_LABEL[tgt]}
									</button>
								))}
							</div>

							{/* VECTOR CONTROLS */}
							{target === 'vector' && (
								<div className="space-y-2">
									{!isDirectVectorSource && (
										<div className="ds-segmented w-full" role="group" aria-label="Vectorize method">
											{(
												[
													['silhouette', 'Silhouette'],
													['multicolor', 'Color Trace'],
													['ai-clean', 'AI Clean']
												] as const
											).map(([id, lbl]) => (
												<button
													key={id}
													type="button"
													aria-pressed={vectorMethod === id}
													onClick={() => setVectorMethod(id)}
													className="ds-segmented-btn h-6 flex-1 gap-1 px-1 text-[10px]"
												>
													{id === 'ai-clean' && (
														<Sparkles className="h-3 w-3 shrink-0" aria-hidden="true" />
													)}
													<span>{lbl}</span>
												</button>
											))}
										</div>
									)}

									{!isDirectVectorSource && vectorMethod === 'silhouette' && (
										<>
											<StudioSlider
												label="Threshold"
												value={threshold}
												defaultValue={128}
												min={8}
												max={248}
												step={1}
												decimals={0}
												onChange={setThreshold}
												labelClassName="text-ink-muted w-20 shrink-0"
												readoutClassName="font-mono-num w-10 shrink-0 text-right"
											/>
											<label
												htmlFor="convert-vec-invert"
												className="flex cursor-pointer items-center justify-between"
											>
												<span className="text-ink-muted">Invert Polarity</span>
												<input
													id="convert-vec-invert"
													name="convertVecInvert"
													type="checkbox"
													checked={invertThreshold}
													onChange={(e) => setInvertThreshold(e.target.checked)}
													className="accent-accent"
												/>
											</label>
										</>
									)}

									{!isDirectVectorSource &&
										(vectorMethod === 'multicolor' || vectorMethod === 'ai-clean') && (
											<StudioSlider
												label="Colors"
												value={colorCount}
												defaultValue={6}
												min={2}
												max={16}
												step={1}
												decimals={0}
												onChange={setColorCount}
												labelClassName="text-ink-muted w-20 shrink-0"
												readoutClassName="font-mono-num w-10 shrink-0 text-right"
											/>
										)}

									{typeInfo.subtype !== 'shape' &&
										typeInfo.subtype !== 'procedural' &&
										typeInfo.subtype !== 'svg' && (
											<>
												<StudioSlider
													label="Smoothness"
													value={smoothness}
													defaultValue={0.45}
													min={0}
													max={1}
													step={0.05}
													displayScale={100}
													decimals={0}
													unit="%"
													onChange={setSmoothness}
													labelClassName="text-ink-muted w-20 shrink-0"
													readoutClassName="font-mono-num w-10 shrink-0 text-right"
												/>
												<StudioSlider
													label="Corners"
													value={cornerAngleDeg}
													defaultValue={115}
													min={60}
													max={160}
													step={1}
													decimals={0}
													unit="°"
													onChange={setCornerAngleDeg}
													labelClassName="text-ink-muted w-20 shrink-0"
													readoutClassName="font-mono-num w-10 shrink-0 text-right"
												/>
												<StudioSlider
													label="Min Area"
													value={minAreaPx}
													defaultValue={16}
													min={4}
													max={200}
													step={2}
													decimals={0}
													unit="px"
													onChange={setMinAreaPx}
													labelClassName="text-ink-muted w-20 shrink-0"
													readoutClassName="font-mono-num w-10 shrink-0 text-right"
												/>
											</>
										)}

									{typeInfo.subtype !== 'shape' && (
										<label
											htmlFor="convert-vec-stroke-only"
											className="flex cursor-pointer items-center justify-between"
										>
											<span className="text-ink-muted">Outline Only (No Fill)</span>
											<input
												id="convert-vec-stroke-only"
												name="convertVecStrokeOnly"
												type="checkbox"
												checked={strokeOnly}
												onChange={(e) => setStrokeOnly(e.target.checked)}
												className="accent-accent"
											/>
										</label>
									)}

									{isAiVectorize && (
										<button
											type="button"
											disabled={busy || !hasApiKey}
											onClick={() => void runPreview()}
											className="ds-btn ds-btn-secondary w-full justify-center gap-1.5 py-1.5 text-[11px] disabled:opacity-45"
										>
											<Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
											<span>
												{hasApiKey ? 'Run AI Vectorize Preview' : 'Set API Key in Settings'}
											</span>
										</button>
									)}
								</div>
							)}

							{/* RASTERIZE CONTROLS */}
							{target === 'raster' && (
								<div className="space-y-2.5">
									<div className="flex items-center justify-between gap-2">
										<span className="text-ink-muted">Resolution Scale</span>
										<div className="ds-segmented">
											{([1, 2, 4] as const).map((sc) => (
												<button
													key={sc}
													type="button"
													aria-pressed={rasterScale === sc}
													onClick={() => setRasterScale(sc)}
													className="ds-segmented-btn px-2.5 text-[10.5px]"
												>
													{sc}×
												</button>
											))}
										</div>
									</div>
									<label
										htmlFor="convert-raster-bake-adj"
										className="flex cursor-pointer items-center justify-between"
									>
										<span className="text-ink-muted">Bake Exposure / Contrast / Sat</span>
										<input
											id="convert-raster-bake-adj"
											name="convertRasterBakeAdj"
											type="checkbox"
											checked={bakeAdjustments}
											onChange={(e) => setBakeAdjustments(e.target.checked)}
											className="accent-accent"
										/>
									</label>
								</div>
							)}

							{/* PIXEL-ART QUANTIZE CONTROLS */}
							{target === 'pixel-art' && (
								<div className="space-y-2">
									<StudioSlider
										label="Pixel Size"
										value={pixelSize}
										defaultValue={8}
										min={2}
										max={32}
										step={1}
										decimals={0}
										unit="px"
										onChange={setPixelSize}
										labelClassName="text-ink-muted w-20 shrink-0"
										readoutClassName="font-mono-num w-10 shrink-0 text-right"
									/>
									<div className="flex items-center justify-between gap-2">
										<label htmlFor="convert-pixel-palette" className="text-ink-muted">
											Palette
										</label>
										<select
											id="convert-pixel-palette"
											name="convertPixelPalette"
											value={paletteId}
											onChange={(e) => setPaletteId(e.target.value as PixelQuantizePaletteId)}
											className="bg-well border-border-subtle h-6 rounded border px-1.5 text-[10.5px]"
										>
											<option value="adaptive">Adaptive (K-Means)</option>
											{Object.entries(PIXEL_QUANTIZE_PALETTES).map(([id, p]) => (
												<option key={id} value={id}>
													{p.label}
												</option>
											))}
										</select>
									</div>
									{paletteId === 'adaptive' && (
										<StudioSlider
											label="Colors"
											value={paletteColors}
											defaultValue={16}
											min={2}
											max={32}
											step={1}
											decimals={0}
											onChange={setPaletteColors}
											labelClassName="text-ink-muted w-20 shrink-0"
											readoutClassName="font-mono-num w-10 shrink-0 text-right"
										/>
									)}
									<div className="flex items-center justify-between gap-2">
										<span className="text-ink-muted">Dither</span>
										<div className="ds-segmented">
											{(
												[
													['none', 'None'],
													['bayer4', 'Bayer'],
													['floyd-steinberg', 'Floyd']
												] as const
											).map(([id, lbl]) => (
												<button
													key={id}
													type="button"
													aria-pressed={ditherMode === id}
													onClick={() => setDitherMode(id)}
													className="ds-segmented-btn px-2 text-[10px]"
												>
													{lbl}
												</button>
											))}
										</div>
									</div>
								</div>
							)}

							{/* PATTERN TILE CONTROLS */}
							{target === 'pattern' && (
								<div className="space-y-2">
									<StudioSlider
										label="Tile Scale"
										value={patternScale}
										defaultValue={0.35}
										min={0.1}
										max={1.5}
										step={0.05}
										displayScale={100}
										decimals={0}
										unit="%"
										onChange={setPatternScale}
										labelClassName="text-ink-muted w-20 shrink-0"
										readoutClassName="font-mono-num w-10 shrink-0 text-right"
									/>
								</div>
							)}

							{/* Output Mode: Replace vs Duplicate */}
							<div className="border-border-subtle mt-auto flex items-center justify-between gap-2 border-t pt-2.5">
								<span className="text-ink-muted">Output</span>
								<div className="ds-segmented" role="group" aria-label="Conversion output mode">
									<button
										type="button"
										aria-pressed={outputMode === 'replace'}
										onClick={() => setOutputMode('replace')}
										className="ds-segmented-btn px-2 text-[10.5px]"
									>
										Replace
									</button>
									<button
										type="button"
										aria-pressed={outputMode === 'duplicate'}
										onClick={() => setOutputMode('duplicate')}
										className="ds-segmented-btn px-2 text-[10.5px]"
									>
										Keep Original
									</button>
								</div>
							</div>
						</div>
					</div>

					{/* Footer */}
					<div className="border-border-subtle flex items-center justify-end gap-2 border-t px-3.5 py-2.5">
						<button
							type="button"
							onClick={closeConvertLayerDialog}
							className="border-border-subtle hover:bg-hover h-7 rounded border px-3 text-[11px]"
						>
							Cancel
						</button>
						<button
							type="button"
							disabled={busy || (isAiVectorize && !hasApiKey && !preview)}
							onClick={() => void handleApply()}
							className="ds-btn-primary h-7 rounded px-3.5 text-[11px] font-medium disabled:opacity-45"
						>
							{busy ? 'Converting…' : 'Apply Conversion'}
						</button>
					</div>
				</>
			)}
		</dialog>
	)
}
