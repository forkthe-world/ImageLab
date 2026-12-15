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
	Plus
} from 'lucide-react'
import { useEffect, useRef } from 'react'
import { useT } from '../../../lib/i18n'
import type { Light3D } from '../../../lib/types'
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
	const t = useT()
	const activeTool = useStudioStore((s) => s.activeTool)
	const activeDoc = useStudioStore((s) => getActiveDocument(s))
	const selectedLightId = useStudioStore((s) => s.selectedLightId)
	const pickingFocus = useStudioStore((s) => s.pickingFocus)
	const eyedropperHex = useStudioStore((s) => s.eyedropperHex)
	const zoom = useStudioStore((s) => s.zoom)

	const updateTextStyle = useStudioStore((s) => s.updateTextStyle)
	const addTextLayer = useStudioStore((s) => s.addTextLayer)
	const commitHistory = useStudioStore((s) => s.commitHistory)
	const requestFitView = useStudioStore((s) => s.requestFitView)
	const updateRelight = useStudioStore((s) => s.updateRelight)
	const updateLight = useStudioStore((s) => s.updateLight)
	const addLight = useStudioStore((s) => s.addLight)
	const applyLightingPreset = useStudioStore((s) => s.applyLightingPreset)
	const setPickingFocus = useStudioStore((s) => s.setPickingFocus)
	const setBrush = useStudioStore((s) => s.setBrush)
	const setShapeOptions = useStudioStore((s) => s.setShapeOptions)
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
					aria-label="Zoom out"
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
					aria-label="Zoom in"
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

	if (activeTool === 'text') {
		return (
			<div className="flex items-center gap-2">
				{selectedLayer?.kind === 'text' && selectedLayer.textStyle ? (
					<>
						<select
							id="options-text-font"
							name="textFontFamily"
							aria-label="Font family"
							value={selectedLayer.textStyle.fontFamily}
							onChange={(e) =>
								updateTextStyle(selectedLayer.id, { fontFamily: e.target.value }, true)
							}
							className="bg-well border-border-subtle h-[22px] rounded border px-1.5 text-[11px]"
						>
							{FONT_FAMILIES.map((f) => (
								<option key={f} value={f}>
									{f}
								</option>
							))}
						</select>
						<input
							id="options-text-size"
							name="textFontSize"
							type="number"
							aria-label="Font size"
							min={8}
							max={400}
							value={selectedLayer.textStyle.fontSize}
							onChange={(e) =>
								updateTextStyle(
									selectedLayer.id,
									{ fontSize: Math.max(8, Number(e.target.value) || 24) },
									true
								)
							}
							className="bg-well border-border-subtle font-mono-num h-[22px] w-14 rounded border px-1.5 text-[11px]"
						/>
						<input
							id="options-text-color"
							name="textColor"
							type="color"
							aria-label="Text color"
							value={selectedLayer.textStyle.color}
							onChange={(e) => {
								const val = e.target.value
								scheduleColorUpdate(() => updateTextStyle(selectedLayer.id, { color: val }, false))
							}}
							onBlur={() => commitHistory('Edit Text', 'text')}
							className="h-5 w-6 cursor-pointer border-0 bg-transparent"
						/>
						<button
							type="button"
							aria-pressed={selectedLayer.textStyle.italic}
							aria-label="Italic"
							onClick={() =>
								updateTextStyle(
									selectedLayer.id,
									{ italic: !selectedLayer.textStyle!.italic },
									true
								)
							}
							className={`border-border-subtle rounded border px-1.5 ${
								selectedLayer.textStyle.italic
									? 'bg-accent-soft text-accent border-accent'
									: 'hover:bg-hover'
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
									aria-pressed={selectedLayer.textStyle!.align === id}
									onClick={() => updateTextStyle(selectedLayer.id, { align: id }, true)}
									className="ds-chrome-toggle"
								>
									<Icon className="h-3 w-3" aria-hidden="true" />
								</button>
							))}
						</div>
					</>
				) : (
					<span className="text-ink-muted text-[11px] whitespace-nowrap">
						{t('optClickCanvasText')}
					</span>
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
				<div className="ds-segmented" role="group" aria-label="Lighting mood presets">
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
							aria-label="Light kind"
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
							aria-label="Light color"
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
							? 'bg-accent-soft border-accent text-accent font-medium'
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
								showToast(`Shape fill set to ${eyedropperHex}`, 'info')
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
