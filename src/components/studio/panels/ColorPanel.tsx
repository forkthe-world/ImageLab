// Native Atelier HSB Color & Swatches Panel
// -----------------------------------------
// Description: Zero-dependency interactive HSB color square + vertical Hue strip, overlapping
// foreground/background swatches (X swap / D reset, grayscale Hide/Reveal when editing a mask),
// editable HEX + HSB/RGB readout, recent colors, and document brand swatches.

import { ArrowLeftRight, Globe, Palette, Plus, RotateCcw, X } from 'lucide-react'
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import {
	computeColorHarmony,
	getRelativeLuminance,
	hexToHsb,
	hexToRgb,
	hsbToHex,
	parseFlexibleHex,
	type ColorHarmonyMode,
	type HsbColor
} from '../../../lib/colorMath'
import { useT, useTr } from '../../../lib/i18n'
import {
	findVectorNodeById,
	getPrimaryVectorNodeColor,
	resolveLayerVectorScene
} from '../../../lib/vector'
import { getActiveDocument, useStudioStore } from '../../../store/studioStore'

type ColorTargetKind = 'brush' | 'mask' | 'shape' | 'text' | 'light'

const MASK_GRAY_CHIPS = ['#000000', '#404040', '#808080', '#bfbfbf', '#ffffff'] as const

const HARMONY_MODES: ReadonlyArray<{ id: ColorHarmonyMode; label: string; title: string }> = [
	{ id: 'complementary', label: 'Comp', title: 'Complementary' },
	{ id: 'analogous', label: 'Anal', title: 'Analogous' },
	{ id: 'triadic', label: 'Tri', title: 'Triadic' },
	{ id: 'split-complementary', label: 'Split', title: 'Split-Complementary' }
]

export function ColorPanel() {
	const tr = useTr()
	const t = useT()
	const activeDoc = useStudioStore((s) => getActiveDocument(s))
	const activeTool = useStudioStore((s) => s.activeTool)
	const layerEditTarget = useStudioStore((s) => s.layerEditTarget)
	const eraserMode = useStudioStore((s) => s.eraserMode)
	const brushColor = useStudioStore((s) => s.brushColor)
	const brushSecondaryColor = useStudioStore((s) => s.brushSecondaryColor)
	const maskBrushColor = useStudioStore((s) => s.maskBrushColor)
	const maskBrushSecondaryColor = useStudioStore((s) => s.maskBrushSecondaryColor)
	const shapeFill = useStudioStore((s) => s.shapeFill)
	const shapeStroke = useStudioStore((s) => s.shapeStroke)
	const selectedLightId = useStudioStore((s) => s.selectedLightId)
	const selectedVectorTargets = useStudioStore((s) => s.selectedVectorTargets)
	const recentColors = useStudioStore((s) => s.recentColors)

	const setBrush = useStudioStore((s) => s.setBrush)
	const swapBrushColors = useStudioStore((s) => s.swapBrushColors)
	const resetBrushColors = useStudioStore((s) => s.resetBrushColors)
	const resetMaskBrushColors = useStudioStore((s) => s.resetMaskBrushColors)
	const setShapeOptions = useStudioStore((s) => s.setShapeOptions)
	const recolorSelectedVectorTargets = useStudioStore((s) => s.recolorSelectedVectorTargets)
	const updateTextStyle = useStudioStore((s) => s.updateTextStyle)
	const updateLight = useStudioStore((s) => s.updateLight)
	const addSwatch = useStudioStore((s) => s.addSwatch)
	const updateSwatch = useStudioStore((s) => s.updateSwatch)
	const removeSwatch = useStudioStore((s) => s.removeSwatch)
	const applyGlobalSwatchToSelectedVector = useStudioStore(
		(s) => s.applyGlobalSwatchToSelectedVector
	)
	const setRecolorDialogOpen = useStudioStore((s) => s.setRecolorDialogOpen)
	const recordRecentColor = useStudioStore((s) => s.recordRecentColor)

	const selectedLayer = activeDoc.layers.find((l) => l.id === activeDoc.selectedLayerId) ?? null
	const activeLight =
		activeDoc.relight.lights.find((l) => l.id === selectedLightId) ??
		activeDoc.relight.lights[0] ??
		null
	const docLayerIdSet = new Set(activeDoc.layers.map((l) => l.id))
	const validVectorTargets = selectedVectorTargets.filter((ref) => docLayerIdSet.has(ref.layerId))
	const hasSelectedVector = Boolean(
		validVectorTargets.length > 0 ||
		(selectedLayer &&
			!selectedLayer.locked &&
			(selectedLayer.shapeSpec || selectedLayer.vectorScene))
	)
	const isVectorAwareTool =
		activeTool === 'shape' ||
		activeTool === 'pen' ||
		activeTool === 'direct-select' ||
		(hasSelectedVector &&
			(activeTool === 'select' ||
				activeTool === 'eyedropper' ||
				activeTool === 'shape-builder' ||
				activeTool === 'width' ||
				activeTool === 'blend' ||
				activeTool === 'live-paint' ||
				activeTool === 'intertwine' ||
				activeTool === 'symbol-sprayer'))

	// Resolve which studio color channel the picker controls right now
	const isMaskContext =
		(activeTool === 'eraser' && eraserMode === 'mask') ||
		(layerEditTarget === 'mask' && Boolean(selectedLayer?.maskDataUrl))

	const targetKind: ColorTargetKind = isMaskContext
		? 'mask'
		: isVectorAwareTool
			? 'shape'
			: activeTool === 'text' && selectedLayer?.kind === 'text' && Boolean(selectedLayer.textStyle)
				? 'text'
				: activeTool === 'light' && Boolean(activeLight)
					? 'light'
					: 'brush'

	const [activeSlot, setActiveSlot] = useState<'fg' | 'bg'>('fg')
	const [readoutMode, setReadoutMode] = useState<'hsb' | 'rgb'>('hsb')
	const [harmonyMode, setHarmonyMode] = useState<ColorHarmonyMode>('complementary')

	const selectedVectorFillHex = (() => {
		const firstNode = validVectorTargets.find((ref) => ref.kind === 'node')
		if (firstNode && firstNode.kind === 'node') {
			const l = activeDoc.layers.find((it) => it.id === firstNode.layerId)
			const sc = l ? resolveLayerVectorScene(l, activeDoc.brandKit) : null
			const found = sc ? findVectorNodeById(sc.root, firstNode.nodeId) : null
			const raw = found ? getPrimaryVectorNodeColor(found.node) : null
			if (raw && parseFlexibleHex(raw)) return raw
		}
		if (
			selectedLayer?.shapeSpec?.fillColor &&
			parseFlexibleHex(selectedLayer.shapeSpec.fillColor)
		) {
			return selectedLayer.shapeSpec.fillColor
		}
		if (selectedLayer?.vectorScene) {
			const raw = getPrimaryVectorNodeColor(selectedLayer.vectorScene.root)
			if (raw && parseFlexibleHex(raw)) return raw
		}
		return null
	})()
	const selectedVectorStrokeHex =
		selectedLayer?.shapeSpec?.strokeColor && parseFlexibleHex(selectedLayer.shapeSpec.strokeColor)
			? selectedLayer.shapeSpec.strokeColor
			: null

	const fgHex =
		targetKind === 'mask'
			? maskBrushColor
			: targetKind === 'shape'
				? (selectedVectorFillHex ?? shapeFill)
				: targetKind === 'text'
					? (selectedLayer?.textStyle?.color ?? brushColor)
					: targetKind === 'light'
						? (activeLight?.color ?? brushColor)
						: brushColor

	const bgHex =
		targetKind === 'mask'
			? maskBrushSecondaryColor
			: targetKind === 'shape'
				? (selectedVectorStrokeHex ?? shapeStroke)
				: brushSecondaryColor

	const activeHex =
		activeSlot === 'bg' &&
		(targetKind === 'brush' || targetKind === 'mask' || targetKind === 'shape')
			? bgHex
			: fgHex

	// Keep local HSB state so Hue doesn't collapse to 0° while dragging through black/white/gray
	const [hsb, setHsb] = useState<HsbColor>(() => hexToHsb(activeHex))
	const [hexDraft, setHexDraft] = useState(activeHex.toUpperCase())
	const svRef = useRef<HTMLDivElement>(null)
	const hueRef = useRef<HTMLDivElement>(null)
	const latestHexRef = useRef(activeHex)

	useEffect(() => {
		const norm = parseFlexibleHex(activeHex) ?? '#c4681e'
		setHexDraft(norm.toUpperCase())
		latestHexRef.current = norm
		setHsb((prev) => {
			if (hsbToHex(prev) === norm) return prev
			const next = hexToHsb(norm)
			// Preserve previous hue when incoming color is achromatic (gray/white/black)
			if (next.s < 0.5 || next.b < 0.5) {
				return { h: prev.h, s: next.s, b: next.b }
			}
			return next
		})
	}, [activeHex])

	const applyHex = (hex: string, commit: boolean) => {
		const norm = parseFlexibleHex(hex)
		if (!norm) return
		latestHexRef.current = norm
		setHexDraft(norm.toUpperCase())

		if (targetKind === 'mask') {
			if (activeSlot === 'bg') setBrush({ maskSecondaryColor: norm })
			else setBrush({ maskColor: norm })
			return
		}

		if (activeSlot === 'bg') {
			if (targetKind === 'shape') {
				setShapeOptions({ stroke: norm })
				if (hasSelectedVector) recolorSelectedVectorTargets(norm, 'stroke', commit)
			} else {
				setBrush({ secondaryColor: norm })
			}
		} else {
			if (targetKind === 'shape') {
				setShapeOptions({ fill: norm })
				if (hasSelectedVector) recolorSelectedVectorTargets(norm, 'fill', commit)
			} else if (targetKind === 'text' && selectedLayer) {
				updateTextStyle(selectedLayer.id, { color: norm }, commit)
			} else if (targetKind === 'light' && activeLight) {
				updateLight(activeLight.id, { color: norm }, commit)
			} else {
				setBrush({ color: norm })
			}
		}

		if (commit) recordRecentColor(norm)
	}

	const updateSvFromPointer = (clientX: number, clientY: number, commit: boolean) => {
		const el = svRef.current
		if (!el) return
		const rect = el.getBoundingClientRect()
		const s = Math.max(0, Math.min(100, ((clientX - rect.left) / Math.max(1, rect.width)) * 100))
		const b = Math.max(
			0,
			Math.min(100, (1 - (clientY - rect.top) / Math.max(1, rect.height)) * 100)
		)
		const next: HsbColor = {
			h: hsb.h,
			s: isMaskContext ? 0 : Math.round(s * 10) / 10,
			b: Math.round(b * 10) / 10
		}
		setHsb(next)
		applyHex(hsbToHex(next), commit)
	}

	const updateHueFromPointer = (clientY: number, commit: boolean) => {
		const el = hueRef.current
		if (!el) return
		const rect = el.getBoundingClientRect()
		const frac = Math.max(0, Math.min(1, (clientY - rect.top) / Math.max(1, rect.height)))
		const next: HsbColor = {
			h: Math.round(frac * 359.9 * 10) / 10,
			s: hsb.s,
			b: hsb.b
		}
		setHsb(next)
		applyHex(hsbToHex(next), commit)
	}

	const onSvPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
		e.preventDefault()
		e.currentTarget.setPointerCapture(e.pointerId)
		updateSvFromPointer(e.clientX, e.clientY, false)
	}

	const onSvPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
		if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
		updateSvFromPointer(e.clientX, e.clientY, false)
	}

	const onSvPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
		if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
		e.currentTarget.releasePointerCapture(e.pointerId)
		updateSvFromPointer(e.clientX, e.clientY, true)
	}

	const onHuePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
		e.preventDefault()
		e.currentTarget.setPointerCapture(e.pointerId)
		updateHueFromPointer(e.clientY, false)
	}

	const onHuePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
		if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
		updateHueFromPointer(e.clientY, false)
	}

	const onHuePointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
		if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
		e.currentTarget.releasePointerCapture(e.pointerId)
		updateHueFromPointer(e.clientY, true)
	}

	const handleSwap = () => {
		if (targetKind === 'shape') {
			const nextFill = bgHex
			const nextStroke = fgHex
			setShapeOptions({ fill: nextFill, stroke: nextStroke })
			if (hasSelectedVector) {
				recolorSelectedVectorTargets(nextFill, 'fill', false)
				recolorSelectedVectorTargets(nextStroke, 'stroke', true)
			}
			return
		}
		swapBrushColors()
	}

	const handleReset = () => {
		if (targetKind === 'mask') {
			resetMaskBrushColors()
			return
		}
		if (targetKind === 'shape') {
			setShapeOptions({ fill: '#c4681e', stroke: '#201815' })
			if (hasSelectedVector) {
				recolorSelectedVectorTargets('#c4681e', 'fill', false)
				recolorSelectedVectorTargets('#201815', 'stroke', true)
			}
			return
		}
		resetBrushColors()
	}

	const commitHexDraft = () => {
		const parsed = parseFlexibleHex(hexDraft)
		if (parsed) {
			const next = hexToHsb(parsed)
			setHsb((prev) => ({
				h: next.s < 0.5 || next.b < 0.5 ? prev.h : next.h,
				s: isMaskContext ? 0 : next.s,
				b: next.b
			}))
			applyHex(parsed, true)
		} else {
			setHexDraft((parseFlexibleHex(activeHex) ?? '#c4681e').toUpperCase())
		}
	}

	const rgb = hexToRgb(activeHex)
	const targetLabel: Record<ColorTargetKind, string> = {
		brush: t('colorTargetBrush'),
		mask: t('colorTargetMask'),
		shape: activeSlot === 'bg' ? t('colorTargetStroke') : t('colorTargetFill'),
		text: t('toolBadgeText'),
		light: t('toolBadgeLight')
	}

	const pureHueCss = `hsl(${Math.round(hsb.h)} 100% 50%)`
	const reticleLight = getRelativeLuminance(activeHex) < 0.45

	return (
		<div className="flex flex-col gap-1.5 text-[11px] select-none">
			{/* Compact Single Top Row: Fg/Bg Swatches + Swap/Reset + HEX + HSB/RGB Readout */}
			<div className="flex items-center gap-1.5">
				<div className="relative h-6 w-8 shrink-0">
					{/* Background Swatch */}
					<button
						type="button"
						title={
							targetKind === 'mask'
								? tr('Secondary Mask Ink')
								: targetKind === 'shape'
									? tr('Shape Stroke')
									: tr('Background Color')
						}
						aria-label={tr('Background color swatch')}
						aria-pressed={activeSlot === 'bg'}
						onClick={() => setActiveSlot('bg')}
						style={{ backgroundColor: bgHex }}
						className={`absolute right-0 bottom-0 h-[18px] w-[18px] rounded-[3px] border transition-shadow ${
							activeSlot === 'bg'
								? 'border-border-strong ring-border-strong z-20 ring-1'
								: 'border-border-strong z-10'
						}`}
					/>
					{/* Foreground Swatch */}
					<button
						type="button"
						title={
							targetKind === 'mask'
								? tr('Active Mask Ink')
								: targetKind === 'shape'
									? tr('Shape Fill')
									: tr('Foreground Color')
						}
						aria-label={tr('Foreground color swatch')}
						aria-pressed={activeSlot === 'fg'}
						onClick={() => setActiveSlot('fg')}
						style={{ backgroundColor: fgHex }}
						className={`absolute top-0 left-0 h-[18px] w-[18px] rounded-[3px] border transition-shadow ${
							activeSlot === 'fg'
								? 'border-border-strong ring-border-strong z-20 ring-1'
								: 'border-border-strong z-10'
						}`}
					/>
				</div>

				<div className="flex shrink-0 items-center">
					<button
						type="button"
						onClick={handleSwap}
						title={tr('Swap foreground / background (X)')}
						aria-label={tr('Swap colors')}
						className="hover:bg-hover text-ink-muted hover:text-ink rounded p-0.5"
					>
						<ArrowLeftRight className="h-3 w-3" aria-hidden="true" />
					</button>
					<button
						type="button"
						onClick={handleReset}
						title={targetKind === 'mask' ? tr('Reset mask ink (D)') : tr('Reset default colors')}
						aria-label={tr('Reset colors')}
						className="hover:bg-hover text-ink-muted hover:text-ink rounded p-0.5"
					>
						<RotateCcw className="h-3 w-3" aria-hidden="true" />
					</button>
				</div>

				<input
					id="color-panel-hex"
					name="colorPanelHex"
					type="text"
					aria-label={tr('Hex color')}
					title={`${targetLabel[targetKind]} HEX`}
					value={hexDraft}
					onChange={(e) => setHexDraft(e.target.value)}
					onBlur={commitHexDraft}
					onKeyDown={(e) => {
						if (e.key === 'Enter') {
							e.currentTarget.blur()
						}
					}}
					spellCheck={false}
					className="bg-surface border-border-subtle focus:border-border-strong font-mono-num h-6 w-[66px] shrink-0 rounded border px-1.5 text-[10px] uppercase focus:outline-none"
				/>

				<button
					type="button"
					onClick={() => setReadoutMode((m) => (m === 'hsb' ? 'rgb' : 'hsb'))}
					title={`${targetLabel[targetKind]} — click to toggle HSB / RGB`}
					className="bg-well border-border-subtle hover:bg-hover font-mono-num text-ink-muted flex h-6 min-w-0 flex-1 items-center justify-between rounded border px-1.5 text-[9.5px]"
				>
					{readoutMode === 'hsb' ? (
						<>
							<span>{Math.round(hsb.h)}°</span>
							<span>{Math.round(hsb.s)}%</span>
							<span>{Math.round(hsb.b)}%</span>
						</>
					) : (
						<>
							<span>{rgb.r}</span>
							<span>{rgb.g}</span>
							<span>{rgb.b}</span>
						</>
					)}
				</button>
			</div>

			{/* Main Picker Area: Grayscale Strip for Mask, HSB Square + Hue Bar for Color */}
			{isMaskContext ? (
				<div className="space-y-2">
					<div
						ref={svRef}
						role="slider"
						aria-label={tr('Mask ink brightness')}
						aria-valuemin={0}
						aria-valuemax={100}
						aria-valuenow={Math.round(hsb.b)}
						tabIndex={0}
						onPointerDown={onSvPointerDown}
						onPointerMove={onSvPointerMove}
						onPointerUp={onSvPointerUp}
						onKeyDown={(e) => {
							if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
								e.preventDefault()
								const next = { h: 0, s: 0, b: Math.min(100, hsb.b + 5) }
								setHsb(next)
								applyHex(hsbToHex(next), true)
							} else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
								e.preventDefault()
								const next = { h: 0, s: 0, b: Math.max(0, hsb.b - 5) }
								setHsb(next)
								applyHex(hsbToHex(next), true)
							}
						}}
						style={{
							background: 'linear-gradient(to top, #000000 0%, #ffffff 100%)'
						}}
						className="border-border-strong relative h-[108px] w-full cursor-crosshair touch-none overflow-hidden rounded border"
					>
						<div
							style={{ top: `${100 - hsb.b}%` }}
							className="border-ink/80 pointer-events-none absolute right-0 left-0 h-1.5 -translate-y-1/2 border-y bg-white/80 shadow"
						/>
					</div>
					<div className="grid grid-cols-5 gap-1">
						{MASK_GRAY_CHIPS.map((hex) => (
							<button
								key={hex}
								type="button"
								title={
									hex === '#000000'
										? tr('Hide (0%)')
										: hex === '#ffffff'
											? tr('Reveal (100%)')
											: hex
								}
								onClick={() => applyHex(hex, true)}
								style={{ backgroundColor: hex }}
								className={`h-5 rounded border ${
									activeHex.toLowerCase() === hex
										? 'border-border-strong ring-border-strong ring-2'
										: 'border-border-strong'
								}`}
							/>
						))}
					</div>
				</div>
			) : (
				<div className="flex items-stretch gap-2">
					{/* 2D Saturation / Brightness Field */}
					<div
						ref={svRef}
						role="application"
						aria-label={tr('Saturation and brightness picker')}
						tabIndex={0}
						onPointerDown={onSvPointerDown}
						onPointerMove={onSvPointerMove}
						onPointerUp={onSvPointerUp}
						onKeyDown={(e) => {
							const step = e.shiftKey ? 10 : 4
							if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
								e.preventDefault()
								const delta = e.key === 'ArrowRight' ? step : -step
								const next = { ...hsb, s: Math.max(0, Math.min(100, hsb.s + delta)) }
								setHsb(next)
								applyHex(hsbToHex(next), true)
							} else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
								e.preventDefault()
								const delta = e.key === 'ArrowUp' ? step : -step
								const next = { ...hsb, b: Math.max(0, Math.min(100, hsb.b + delta)) }
								setHsb(next)
								applyHex(hsbToHex(next), true)
							}
						}}
						style={{
							backgroundColor: pureHueCss,
							backgroundImage:
								'linear-gradient(to top, #000000, transparent), linear-gradient(to right, #ffffff, transparent)'
						}}
						className="border-border-strong relative h-[clamp(92px,14dvh,132px)] min-w-0 flex-1 cursor-crosshair touch-none overflow-hidden rounded border"
					>
						<span
							style={{
								left: `${hsb.s}%`,
								top: `${100 - hsb.b}%`
							}}
							className={`pointer-events-none absolute h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 shadow ${
								reticleLight
									? 'border-white ring-1 ring-black/60'
									: 'border-[#221b16] ring-1 ring-white/80'
							}`}
						/>
					</div>

					{/* Vertical Hue Strip */}
					<div
						ref={hueRef}
						role="slider"
						aria-label={tr('Hue')}
						aria-orientation="vertical"
						aria-valuemin={0}
						aria-valuemax={360}
						aria-valuenow={Math.round(hsb.h)}
						tabIndex={0}
						onPointerDown={onHuePointerDown}
						onPointerMove={onHuePointerMove}
						onPointerUp={onHuePointerUp}
						onKeyDown={(e) => {
							if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
								e.preventDefault()
								const next = { ...hsb, h: (hsb.h + 5) % 360 }
								setHsb(next)
								applyHex(hsbToHex(next), true)
							} else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
								e.preventDefault()
								const next = { ...hsb, h: (hsb.h + 355) % 360 }
								setHsb(next)
								applyHex(hsbToHex(next), true)
							}
						}}
						style={{
							background:
								'linear-gradient(to bottom, #ff0000 0%, #ffff00 17%, #00ff00 33%, #00ffff 50%, #0000ff 67%, #ff00ff 83%, #ff0000 100%)'
						}}
						className="border-border-strong relative h-[clamp(92px,14dvh,132px)] w-[18px] shrink-0 cursor-ns-resize touch-none rounded border"
					>
						<span
							style={{ top: `${(hsb.h / 360) * 100}%` }}
							className="pointer-events-none absolute -right-0.5 -left-0.5 h-2 -translate-y-1/2 rounded-sm border border-white bg-black/50 shadow"
						/>
					</div>
				</div>
			)}

			{/* Recent & Brand Swatches (Compact Zero-Scroll Strip) */}
			{!isMaskContext && (
				<div className="space-y-1.5 pt-0.5">
					{recentColors.length > 0 && (
						<div className="flex items-center gap-1.5">
							<span className="text-ink-faint w-[56px] shrink-0 text-[9px] font-semibold tracking-wide uppercase">
								{t('colorRecent')}
							</span>
							<div className="flex min-w-0 flex-1 flex-wrap gap-1">
								{recentColors.slice(0, 9).map((hex) => {
									const selected = activeHex.toLowerCase() === hex.toLowerCase()
									return (
										<button
											key={hex}
											type="button"
											title={hex.toUpperCase()}
											aria-label={`Recent color ${hex}`}
											onClick={() => applyHex(hex, true)}
											style={{ backgroundColor: hex }}
											className={`h-[16px] w-[16px] rounded-[3px] border transition-transform hover:scale-110 ${
												selected
													? 'border-border-strong ring-border-strong ring-1'
													: 'border-border-strong'
											}`}
										/>
									)
								})}
							</div>
						</div>
					)}

					<div className="flex items-start gap-1.5">
						<span className="text-ink-faint mt-0.5 w-[56px] shrink-0 text-[9px] font-semibold tracking-wide uppercase">
							{t('colorSwatches')}
						</span>
						<div className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
							{activeDoc.brandKit.swatches.map((sw) => {
								const selected = activeHex.toLowerCase() === sw.hex.toLowerCase()
								const isGlobal = Boolean(sw.isGlobal)
								return (
									<div key={sw.id} className="group relative">
										<button
											type="button"
											title={
												isGlobal
													? `${sw.name} (${sw.hex.toUpperCase()}) · Global Swatch (links vector shapes)`
													: `${sw.name} (${sw.hex.toUpperCase()})`
											}
											aria-label={`Swatch ${sw.name}`}
											onClick={() => {
												applyHex(sw.hex, true)
												if (isGlobal && selectedLayer?.shapeSpec) {
													applyGlobalSwatchToSelectedVector(
														sw.id,
														sw.hex,
														activeSlot === 'bg' ? 'stroke' : 'fill'
													)
												}
											}}
											style={{ backgroundColor: sw.hex }}
											className={`relative block h-[16px] w-[16px] overflow-hidden rounded-[3px] border transition-transform hover:scale-110 ${
												selected
													? 'border-border-strong ring-border-strong ring-1'
													: 'border-border-strong'
											}`}
										>
											{isGlobal && (
												<span className="pointer-events-none absolute right-0 bottom-0 h-0 w-0 border-b-[6px] border-l-[6px] border-b-white border-l-transparent" />
											)}
										</button>
										{isGlobal && (
											<input
												type="color"
												aria-label={`Edit global swatch ${sw.name}`}
												title={tr('Edit Global Swatch (live-updates all linked shapes)')}
												value={/^#[0-9a-f]{6}$/i.test(sw.hex) ? sw.hex : '#c4681e'}
												onChange={(e) => updateSwatch(sw.id, { hex: e.target.value }, false)}
												onBlur={(e) => updateSwatch(sw.id, { hex: e.target.value }, true)}
												className="bg-panel absolute -bottom-1 -left-1 hidden h-3 w-3 cursor-pointer rounded-full border-0 p-0 shadow group-hover:block"
											/>
										)}
										<button
											type="button"
											aria-label={`Remove swatch ${sw.name}`}
											title={tr('Remove swatch')}
											onClick={() => removeSwatch(sw.id)}
											className="bg-panel text-ink-faint hover:text-danger absolute -top-1 -right-1 hidden h-3 w-3 items-center justify-center rounded-full shadow group-hover:flex"
										>
											<X className="h-2 w-2" aria-hidden="true" />
										</button>
									</div>
								)
							})}
							<button
								type="button"
								onClick={() => addSwatch(activeHex.toUpperCase(), activeHex, false)}
								title={tr('Pin active color to Swatches')}
								aria-label={tr('Save color swatch')}
								className="border-border-strong text-ink-muted hover:bg-hover hover:text-ink flex h-[16px] w-[16px] items-center justify-center rounded-[3px] border border-dashed"
							>
								<Plus className="h-2.5 w-2.5" aria-hidden="true" />
							</button>
							<button
								type="button"
								onClick={() => addSwatch(`Global ${activeHex.toUpperCase()}`, activeHex, true)}
								title={tr('Add Global Swatch (editing it updates all linked vector shapes)')}
								aria-label={tr('Add global color swatch')}
								className="border-border-strong text-ink-muted hover:bg-hover hover:text-accent flex h-[16px] items-center gap-0.5 rounded-[3px] border border-dashed px-1 text-[8.5px] font-semibold"
							>
								<Globe className="h-2.5 w-2.5" aria-hidden="true" />
							</button>
						</div>
					</div>

					{/* 4-Mode Color Harmony Strip + Recolor Artwork */}
					<div className="space-y-1 pt-0.5">
						<div className="flex items-center gap-1.5">
							<span className="text-ink-faint w-[56px] shrink-0 text-[9px] font-semibold tracking-wide uppercase">
								{tr('Harmonies')}
							</span>
							<div
								role="group"
								aria-label={tr('Color harmony mode')}
								className="ds-segmented min-w-0 flex-1"
							>
								{HARMONY_MODES.map((hm) => (
									<button
										key={hm.id}
										type="button"
										aria-pressed={harmonyMode === hm.id}
										title={tr(hm.title)}
										onClick={() => setHarmonyMode(hm.id)}
										className="ds-segmented-btn h-[18px] flex-1 px-1 text-[9px]"
									>
										{tr(hm.label)}
									</button>
								))}
							</div>
							<button
								type="button"
								title={tr('Recolor Artwork (rotate vector palette harmoniously)')}
								onClick={() => setRecolorDialogOpen(true)}
								className="border-border-subtle bg-panel hover:bg-hover text-ink-muted hover:text-ink flex h-[20px] shrink-0 items-center gap-0.5 rounded border px-1.5 text-[9px] font-medium"
							>
								<Palette className="text-accent h-2.5 w-2.5" aria-hidden="true" />
								<span>{tr('Recolor')}</span>
							</button>
						</div>
						<div className="flex items-center gap-1.5">
							<span className="w-[56px] shrink-0" />
							<div className="flex flex-1 items-center gap-1">
								{computeColorHarmony(activeHex, harmonyMode).map((hex, i) => (
									<button
										key={`${harmonyMode}-${i}-${hex}`}
										type="button"
										title={`${hex.toUpperCase()} — click to apply`}
										aria-label={`Apply harmony color ${hex.toUpperCase()}`}
										onClick={() => applyHex(hex, true)}
										style={{ backgroundColor: hex }}
										className="border-border-strong h-4 flex-1 rounded-[3px] border transition-transform hover:scale-y-110"
									/>
								))}
							</div>
						</div>
					</div>
				</div>
			)}
		</div>
	)
}
