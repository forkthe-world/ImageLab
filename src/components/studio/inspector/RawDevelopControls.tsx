// Linear 16-bit Camera RAW Develop Studio Controls
// ------------------------------------------------
// Description: Progressive-disclosure, scene-referred 16-bit RAW develop studio organized into
// 6 compact accordions: Light & WB (with Auto Tone, Zebras & Hold-Compare), Profile & Presence
// (8 camera/cinema profiles + Filmic/AgX rolloff + Dehaze/Vibrance), 8-Band HSL Color Mixer,
// Optics & Lens (Distortion + Lateral CA + Vignette), ISO-Aware Detail & Noise, and Camera Calibration.

import {
	ChevronDown,
	ChevronRight,
	Contrast,
	Eye,
	Pipette,
	RotateCcw,
	Sparkles,
	Wand2
} from 'lucide-react'
import { useState, type ReactNode } from 'react'
import {
	DEFAULT_RAW_CALIBRATION,
	DEFAULT_RAW_DEVELOP,
	formatExifSummary,
	RAW_HSL_BANDS,
	type RawCalibrationParams,
	type RawHslBandAdjust,
	type RawHslBandId,
	type RawProfileId,
	type RawWbPreset
} from '../../../lib/raw/rawFormats'
import {
	computeRawAutoNr,
	computeRawAutoTone,
	RAW_PROFILE_OPTIONS,
	RAW_WB_PRESETS
} from '../../../lib/raw/rawMath'
import { getCachedRawBuffer } from '../../../lib/raw/rawTextureCache'
import type { Layer } from '../../../lib/types'
import { useStudioStore } from '../../../store/studioStore'
import { StudioSlider } from '../StudioSlider'
import { useTr } from '../../../lib/i18n'

type RawSectionId = 'presence' | 'hsl' | 'optics' | 'detail' | 'calibration'
type CalibChannel = 'red' | 'green' | 'blue'

const ZERO_HSL: RawHslBandAdjust = { h: 0, s: 0, l: 0 }

function isHslBandDirty(adj?: RawHslBandAdjust): boolean {
	if (!adj) return false
	return Math.abs(adj.h) > 0.005 || Math.abs(adj.s) > 0.005 || Math.abs(adj.l) > 0.005
}

function RawAccordion({
	title,
	open,
	dirty,
	onToggle,
	trailing,
	children
}: {
	title: string
	open: boolean
	dirty: boolean
	onToggle: () => void
	trailing?: ReactNode
	children: ReactNode
}) {
	const tr = useTr()
	return (
		<div className="border-border-subtle border-t pt-1.5">
			<div className="flex items-center justify-between gap-1">
				<button
					type="button"
					aria-expanded={open}
					onClick={onToggle}
					className="text-ink-muted hover:text-ink flex min-w-0 flex-1 items-center gap-1 text-[10px] font-medium"
				>
					{open ? (
						<ChevronDown className="h-3 w-3 shrink-0" aria-hidden="true" />
					) : (
						<ChevronRight className="h-3 w-3 shrink-0" aria-hidden="true" />
					)}
					<span className="truncate">{title}</span>
					{dirty && (
						<span
							className="bg-accent h-1.5 w-1.5 shrink-0 rounded-full"
							aria-label={tr('Modified')}
						/>
					)}
				</button>
				{trailing}
			</div>
			{open && <div className="mt-1.5 space-y-1.5">{children}</div>}
		</div>
	)
}

export function RawDevelopControls({ layer }: { layer: Layer }) {
	const tr = useTr()
	const updateLayerRawDevelop = useStudioStore((s) => s.updateLayerRawDevelop)
	const resetLayerRawDevelop = useStudioStore((s) => s.resetLayerRawDevelop)
	const commitHistory = useStudioStore((s) => s.commitHistory)
	const pickingWhiteBalance = useStudioStore((s) => s.pickingWhiteBalance)
	const setPickingWhiteBalance = useStudioStore((s) => s.setPickingWhiteBalance)
	const showClippingZebras = useStudioStore((s) => s.showClippingZebras)
	const setShowClippingZebras = useStudioStore((s) => s.setShowClippingZebras)
	const rawCompareAsShot = useStudioStore((s) => s.rawCompareAsShot)
	const setRawCompareAsShot = useStudioStore((s) => s.setRawCompareAsShot)
	const showToast = useStudioStore((s) => s.showToast)

	const [openSections, setOpenSections] = useState<Record<RawSectionId, boolean>>({
		presence: false,
		hsl: false,
		optics: false,
		detail: false,
		calibration: false
	})
	const [activeHslBand, setActiveHslBand] = useState<RawHslBandId>('orange')
	const [activeCalib, setActiveCalib] = useState<CalibChannel>('red')

	const spec = layer.rawSpec
	if (!spec) return null
	const dev = { ...DEFAULT_RAW_DEVELOP, ...spec.develop }
	const cal: RawCalibrationParams = { ...DEFAULT_RAW_CALIBRATION, ...(dev.calibration ?? {}) }
	const exifSummary = formatExifSummary(spec.exif)

	const toggleSection = (id: RawSectionId) => {
		setOpenSections((prev) => ({ ...prev, [id]: !prev[id] }))
	}

	const applyPreset = (preset: RawWbPreset) => {
		if (preset === 'as-shot') {
			updateLayerRawDevelop(
				layer.id,
				{
					wbPreset: 'as-shot',
					temperatureK: spec.asShotKelvin ?? 5500,
					tint: spec.asShotTint ?? 0
				},
				true
			)
			return
		}
		if (preset === 'custom') {
			updateLayerRawDevelop(layer.id, { wbPreset: 'custom' }, false)
			return
		}
		const target = RAW_WB_PRESETS.find((p) => p.id === preset)
		if (!target) return
		updateLayerRawDevelop(
			layer.id,
			{
				wbPreset: preset,
				temperatureK: target.kelvin,
				tint: target.tint
			},
			true
		)
	}

	const handleAutoTone = () => {
		const cached = getCachedRawBuffer(spec.rawAssetId)
		if (!cached) {
			showToast('RAW buffer not hydrated yet', 'info')
			return
		}
		const autoPatch = computeRawAutoTone(cached.halfFloatRgba, cached.width, cached.height)
		updateLayerRawDevelop(layer.id, autoPatch, true)
		showToast('Applied linear RAW Auto Tone', 'success')
	}

	const handleAutoNr = () => {
		const nrPatch = computeRawAutoNr(spec.exif.iso)
		updateLayerRawDevelop(layer.id, nrPatch, true)
		showToast(
			spec.exif.iso ? `Auto NR tuned for ISO ${Math.round(spec.exif.iso)}` : 'Applied Auto NR',
			'success'
		)
	}

	const updateHslBand = (patch: Partial<RawHslBandAdjust>, commit = false) => {
		const cur = dev.hsl?.[activeHslBand] ?? ZERO_HSL
		const nextBand: RawHslBandAdjust = { ...cur, ...patch }
		updateLayerRawDevelop(
			layer.id,
			{
				hsl: {
					...(dev.hsl ?? {}),
					[activeHslBand]: nextBand
				}
			},
			commit
		)
	}

	const updateCalib = (patch: Partial<RawCalibrationParams>, commit = false) => {
		updateLayerRawDevelop(
			layer.id,
			{
				calibration: { ...cal, ...patch }
			},
			commit
		)
	}

	const activeBandDef = RAW_HSL_BANDS.find((b) => b.id === activeHslBand) ?? RAW_HSL_BANDS[0]!
	const activeBandVal = dev.hsl?.[activeHslBand] ?? ZERO_HSL

	const presenceDirty =
		dev.profile !== DEFAULT_RAW_DEVELOP.profile ||
		Math.abs(dev.profileStrength - 1) > 0.01 ||
		Math.abs(dev.highlightRecovery - DEFAULT_RAW_DEVELOP.highlightRecovery) > 0.01 ||
		Math.abs(dev.highlightRolloff - DEFAULT_RAW_DEVELOP.highlightRolloff) > 0.01 ||
		Math.abs(dev.dehaze) > 0.01 ||
		Math.abs(dev.vibrance) > 0.01 ||
		Math.abs(dev.saturation) > 0.01

	const hslDirty = RAW_HSL_BANDS.some((b) => isHslBandDirty(dev.hsl?.[b.id]))
	const opticsDirty =
		Math.abs(dev.lensDistortion) > 0.01 ||
		Math.abs(dev.caRedCyan) > 0.01 ||
		Math.abs(dev.caBlueYellow) > 0.01 ||
		Math.abs(dev.lensVignette) > 0.01
	const detailDirty =
		Math.abs(dev.chromaDenoise - DEFAULT_RAW_DEVELOP.chromaDenoise) > 0.01 ||
		dev.lumaDenoise > 0.01 ||
		Math.abs(dev.sharpen - DEFAULT_RAW_DEVELOP.sharpen) > 0.01 ||
		Math.abs(dev.sharpenMask - DEFAULT_RAW_DEVELOP.sharpenMask) > 0.01
	const calibDirty =
		Math.abs(cal.redHue) > 0.01 ||
		Math.abs(cal.redSat) > 0.01 ||
		Math.abs(cal.greenHue) > 0.01 ||
		Math.abs(cal.greenSat) > 0.01 ||
		Math.abs(cal.blueHue) > 0.01 ||
		Math.abs(cal.blueSat) > 0.01

	const calibHueKey: keyof RawCalibrationParams =
		activeCalib === 'red' ? 'redHue' : activeCalib === 'green' ? 'greenHue' : 'blueHue'
	const calibSatKey: keyof RawCalibrationParams =
		activeCalib === 'red' ? 'redSat' : activeCalib === 'green' ? 'greenSat' : 'blueSat'

	return (
		<div className="min-w-0 space-y-2 text-[11px]">
			{/* EXIF & Sensor Readout */}
			<div className="border-border-subtle bg-surface/60 flex min-w-0 items-center justify-between gap-2 rounded border px-2 py-1">
				<div
					className="text-ink-muted min-w-0 truncate text-[10px]"
					title={exifSummary || spec.sourceFileName}
				>
					{exifSummary || spec.sourceFileName}
				</div>
				<span className="font-mono-num text-accent bg-accent-soft shrink-0 rounded px-1.5 py-0.5 text-[9.5px] font-semibold">
					{spec.format} · {spec.fullWidth}×{spec.fullHeight}
				</span>
			</div>

			{/* WB Preset + Quick Studio Action Bar */}
			<div className="flex min-w-0 items-center gap-1">
				<select
					aria-label={tr('White Balance Preset')}
					value={dev.wbPreset}
					onChange={(e) => applyPreset(e.target.value as RawWbPreset)}
					className="ds-select h-6 min-w-0 flex-1 text-[10.5px]"
				>
					{RAW_WB_PRESETS.map((p) => (
						<option key={p.id} value={p.id}>
							{tr('WB ·')} {p.label}
						</option>
					))}
				</select>
				<button
					type="button"
					onClick={() => setPickingWhiteBalance(!pickingWhiteBalance)}
					aria-pressed={pickingWhiteBalance}
					title={tr('Pick neutral gray point for linear RAW white balance')}
					className={`ds-btn h-6 shrink-0 px-1.5 text-[10px] ${pickingWhiteBalance ? 'ds-btn-primary' : 'ds-btn-ghost'}`}
				>
					<Pipette className="h-3 w-3" aria-hidden="true" />
				</button>
				<button
					type="button"
					onClick={handleAutoTone}
					title={tr('Auto Tone from linear 16-bit histogram')}
					className="ds-btn ds-btn-ghost h-6 shrink-0 px-1.5 text-[10px]"
				>
					<Wand2 className="h-3 w-3" aria-hidden="true" />
				</button>
				<button
					type="button"
					onClick={() => setShowClippingZebras(!showClippingZebras)}
					aria-pressed={showClippingZebras}
					title={tr('Toggle highlight / shadow clipping zebras')}
					className={`ds-btn h-6 shrink-0 px-1.5 text-[10px] ${showClippingZebras ? 'ds-btn-primary' : 'ds-btn-ghost'}`}
				>
					<Contrast className="h-3 w-3" aria-hidden="true" />
				</button>
				<button
					type="button"
					onPointerDown={() => setRawCompareAsShot(true)}
					onPointerUp={() => setRawCompareAsShot(false)}
					onPointerLeave={() => setRawCompareAsShot(false)}
					onPointerCancel={() => setRawCompareAsShot(false)}
					onBlur={() => setRawCompareAsShot(false)}
					aria-pressed={rawCompareAsShot}
					title={tr('Hold to compare As-Shot linear RAW')}
					className={`ds-btn h-6 shrink-0 px-1.5 text-[10px] ${rawCompareAsShot ? 'ds-btn-primary' : 'ds-btn-ghost'}`}
				>
					<Eye className="h-3 w-3" aria-hidden="true" />
				</button>
				<button
					type="button"
					onClick={() => resetLayerRawDevelop(layer.id)}
					title={tr('Reset all RAW Develop controls')}
					className="ds-btn ds-btn-ghost h-6 shrink-0 px-1.5 text-[10px]"
				>
					<RotateCcw className="h-3 w-3" aria-hidden="true" />
				</button>
			</div>

			{/* 1. Light & White Balance (always open) */}
			<div className="space-y-1.5">
				<StudioSlider
					label="Temp"
					min={2000}
					max={12000}
					step={50}
					value={dev.temperatureK}
					defaultValue={spec.asShotKelvin ?? 5500}
					unit="K"
					decimals={0}
					onChange={(v) =>
						updateLayerRawDevelop(layer.id, { wbPreset: 'custom', temperatureK: Math.round(v) })
					}
					onCommit={() => commitHistory('RAW: White Balance', 'layer')}
				/>
				<StudioSlider
					label="Tint"
					min={-150}
					max={150}
					step={1}
					value={dev.tint}
					defaultValue={spec.asShotTint ?? 0}
					decimals={0}
					onChange={(v) =>
						updateLayerRawDevelop(layer.id, { wbPreset: 'custom', tint: Math.round(v) })
					}
					onCommit={() => commitHistory('RAW: White Balance', 'layer')}
				/>
				<StudioSlider
					label="Exposure"
					min={-5}
					max={5}
					step={0.05}
					value={dev.exposureEv}
					defaultValue={0}
					unit=" EV"
					decimals={2}
					onChange={(v) => updateLayerRawDevelop(layer.id, { exposureEv: v })}
					onCommit={() => commitHistory('RAW: Exposure', 'layer')}
				/>
				<StudioSlider
					label="Contrast"
					min={-1}
					max={1}
					step={0.01}
					value={dev.contrast}
					defaultValue={0}
					displayScale={100}
					decimals={0}
					onChange={(v) => updateLayerRawDevelop(layer.id, { contrast: v })}
					onCommit={() => commitHistory('RAW: Contrast', 'layer')}
				/>
				<StudioSlider
					label="Highlights"
					min={-1}
					max={1}
					step={0.01}
					value={dev.highlights}
					defaultValue={0}
					displayScale={100}
					decimals={0}
					onChange={(v) => updateLayerRawDevelop(layer.id, { highlights: v })}
					onCommit={() => commitHistory('RAW: Highlights', 'layer')}
				/>
				<StudioSlider
					label="Shadows"
					min={-1}
					max={1}
					step={0.01}
					value={dev.shadowLift}
					defaultValue={0}
					displayScale={100}
					decimals={0}
					onChange={(v) => updateLayerRawDevelop(layer.id, { shadowLift: v })}
					onCommit={() => commitHistory('RAW: Shadows', 'layer')}
				/>
				<StudioSlider
					label="Whites"
					min={-1}
					max={1}
					step={0.01}
					value={dev.whites}
					defaultValue={0}
					displayScale={100}
					decimals={0}
					onChange={(v) => updateLayerRawDevelop(layer.id, { whites: v })}
					onCommit={() => commitHistory('RAW: Whites', 'layer')}
				/>
				<StudioSlider
					label="Blacks"
					min={-1}
					max={1}
					step={0.01}
					value={dev.blacks}
					defaultValue={0}
					displayScale={100}
					decimals={0}
					onChange={(v) => updateLayerRawDevelop(layer.id, { blacks: v })}
					onCommit={() => commitHistory('RAW: Blacks', 'layer')}
				/>
			</div>

			{/* 2. Profile & Presence */}
			<RawAccordion
				title={tr('Profile & Presence')}
				open={openSections.presence}
				dirty={presenceDirty}
				onToggle={() => toggleSection('presence')}
			>
				<label className="flex min-w-0 items-center justify-between gap-2">
					<span className="text-ink-muted shrink-0 text-[10.5px]">{tr('Profile')}</span>
					<select
						aria-label={tr('RAW Camera Profile')}
						value={dev.profile}
						onChange={(e) =>
							updateLayerRawDevelop(layer.id, { profile: e.target.value as RawProfileId }, true)
						}
						className="ds-select h-6 min-w-0 flex-1 text-[10.5px]"
					>
						{RAW_PROFILE_OPTIONS.map((opt) => (
							<option key={opt.id} value={opt.id}>
								{opt.label}
							</option>
						))}
					</select>
				</label>
				<StudioSlider
					label="Amount"
					min={0}
					max={1.5}
					step={0.02}
					value={dev.profileStrength}
					defaultValue={1}
					displayScale={100}
					unit="%"
					decimals={0}
					onChange={(v) => updateLayerRawDevelop(layer.id, { profileStrength: v })}
					onCommit={() => commitHistory('RAW: Profile Amount', 'layer')}
				/>
				{dev.profile === 'monochrome' && (
					<StudioSlider
						label="Filter Hue"
						min={0}
						max={360}
						step={1}
						value={dev.monoFilterHue}
						defaultValue={40}
						unit="°"
						decimals={0}
						onChange={(v) => updateLayerRawDevelop(layer.id, { monoFilterHue: v })}
						onCommit={() => commitHistory('RAW: Mono Filter', 'layer')}
					/>
				)}
				<StudioSlider
					label="HDR Recov"
					min={0}
					max={1}
					step={0.01}
					value={dev.highlightRecovery}
					defaultValue={DEFAULT_RAW_DEVELOP.highlightRecovery}
					displayScale={100}
					unit="%"
					decimals={0}
					onChange={(v) => updateLayerRawDevelop(layer.id, { highlightRecovery: v })}
					onCommit={() => commitHistory('RAW: Highlight Recovery', 'layer')}
				/>
				<StudioSlider
					label="Roll-off"
					min={0}
					max={1}
					step={0.01}
					value={dev.highlightRolloff}
					defaultValue={DEFAULT_RAW_DEVELOP.highlightRolloff}
					displayScale={100}
					unit="%"
					decimals={0}
					onChange={(v) => updateLayerRawDevelop(layer.id, { highlightRolloff: v })}
					onCommit={() => commitHistory('RAW: Highlight Roll-off', 'layer')}
				/>
				<StudioSlider
					label="Dehaze"
					min={-1}
					max={1}
					step={0.01}
					value={dev.dehaze}
					defaultValue={0}
					displayScale={100}
					decimals={0}
					onChange={(v) => updateLayerRawDevelop(layer.id, { dehaze: v })}
					onCommit={() => commitHistory('RAW: Dehaze', 'layer')}
				/>
				<StudioSlider
					label="Vibrance"
					min={-1}
					max={1}
					step={0.01}
					value={dev.vibrance}
					defaultValue={0}
					displayScale={100}
					decimals={0}
					onChange={(v) => updateLayerRawDevelop(layer.id, { vibrance: v })}
					onCommit={() => commitHistory('RAW: Vibrance', 'layer')}
				/>
				<StudioSlider
					label="Saturation"
					min={-1}
					max={1}
					step={0.01}
					value={dev.saturation}
					defaultValue={0}
					displayScale={100}
					decimals={0}
					onChange={(v) => updateLayerRawDevelop(layer.id, { saturation: v })}
					onCommit={() => commitHistory('RAW: Saturation', 'layer')}
				/>
			</RawAccordion>

			{/* 3. 8-Band Targeted HSL Color Mixer */}
			<RawAccordion
				title={tr('HSL Color Mixer')}
				open={openSections.hsl}
				dirty={hslDirty}
				onToggle={() => toggleSection('hsl')}
				trailing={
					openSections.hsl && hslDirty ? (
						<button
							type="button"
							title={tr('Reset all HSL bands')}
							onClick={() => updateLayerRawDevelop(layer.id, { hsl: undefined }, true)}
							className="text-ink-muted hover:text-ink text-[9.5px]"
						>
							{tr('Reset')}
						</button>
					) : null
				}
			>
				<div className="flex items-center justify-between gap-1 py-0.5">
					{RAW_HSL_BANDS.map((band) => {
						const selected = band.id === activeHslBand
						const bandDirty = isHslBandDirty(dev.hsl?.[band.id])
						return (
							<button
								key={band.id}
								type="button"
								title={band.label}
								aria-label={`${band.label} HSL band`}
								aria-pressed={selected}
								onClick={() => setActiveHslBand(band.id)}
								className={`relative flex h-5 w-5 items-center justify-center rounded-full border transition-transform ${
									selected
										? 'border-border-strong ring-border-strong scale-110 ring-1'
										: 'border-border-subtle hover:scale-105'
								}`}
								style={{ backgroundColor: band.swatch }}
							>
								{bandDirty && (
									<span className="border-surface bg-surface h-1.5 w-1.5 rounded-full border shadow-sm" />
								)}
							</button>
						)
					})}
				</div>
				<div className="flex items-center justify-between text-[10px]">
					<span className="text-ink font-medium">{activeBandDef.label}</span>
					{isHslBandDirty(activeBandVal) && (
						<button
							type="button"
							onClick={() => updateHslBand({ h: 0, s: 0, l: 0 }, true)}
							className="text-ink-muted hover:text-ink text-[9.5px]"
						>
							{tr('Reset')} {activeBandDef.label}
						</button>
					)}
				</div>
				<StudioSlider
					label="Hue"
					min={-1}
					max={1}
					step={0.01}
					value={activeBandVal.h}
					defaultValue={0}
					displayScale={30}
					unit="°"
					decimals={0}
					onChange={(v) => updateHslBand({ h: v })}
					onCommit={() => commitHistory(`RAW HSL: ${activeBandDef.label}`, 'layer')}
				/>
				<StudioSlider
					label="Saturation"
					min={-1}
					max={1}
					step={0.01}
					value={activeBandVal.s}
					defaultValue={0}
					displayScale={100}
					decimals={0}
					onChange={(v) => updateHslBand({ s: v })}
					onCommit={() => commitHistory(`RAW HSL: ${activeBandDef.label}`, 'layer')}
				/>
				<StudioSlider
					label="Luminance"
					min={-1}
					max={1}
					step={0.01}
					value={activeBandVal.l}
					defaultValue={0}
					displayScale={100}
					decimals={0}
					onChange={(v) => updateHslBand({ l: v })}
					onCommit={() => commitHistory(`RAW HSL: ${activeBandDef.label}`, 'layer')}
				/>
			</RawAccordion>

			{/* 4. Optics & Lens Corrections */}
			<RawAccordion
				title={tr('Optics & Lens')}
				open={openSections.optics}
				dirty={opticsDirty}
				onToggle={() => toggleSection('optics')}
			>
				<StudioSlider
					label="Distortion"
					min={-1}
					max={1}
					step={0.01}
					value={dev.lensDistortion}
					defaultValue={0}
					displayScale={100}
					decimals={0}
					onChange={(v) => updateLayerRawDevelop(layer.id, { lensDistortion: v })}
					onCommit={() => commitHistory('RAW: Lens Distortion', 'layer')}
				/>
				<StudioSlider
					label="CA Red/Cyan"
					min={-1}
					max={1}
					step={0.01}
					value={dev.caRedCyan}
					defaultValue={0}
					displayScale={100}
					decimals={0}
					onChange={(v) => updateLayerRawDevelop(layer.id, { caRedCyan: v })}
					onCommit={() => commitHistory('RAW: CA Defringe', 'layer')}
				/>
				<StudioSlider
					label="CA Blue/Yel"
					min={-1}
					max={1}
					step={0.01}
					value={dev.caBlueYellow}
					defaultValue={0}
					displayScale={100}
					decimals={0}
					onChange={(v) => updateLayerRawDevelop(layer.id, { caBlueYellow: v })}
					onCommit={() => commitHistory('RAW: CA Defringe', 'layer')}
				/>
				<StudioSlider
					label="Vignette"
					min={-1}
					max={1}
					step={0.01}
					value={dev.lensVignette}
					defaultValue={0}
					displayScale={100}
					decimals={0}
					onChange={(v) => updateLayerRawDevelop(layer.id, { lensVignette: v })}
					onCommit={() => commitHistory('RAW: Lens Vignette', 'layer')}
				/>
			</RawAccordion>

			{/* 5. ISO-Aware Detail & Noise */}
			<RawAccordion
				title={tr('Detail & Noise')}
				open={openSections.detail}
				dirty={detailDirty}
				onToggle={() => toggleSection('detail')}
				trailing={
					openSections.detail ? (
						<button
							type="button"
							onClick={handleAutoNr}
							title={tr('Tune noise reduction and edge masking from EXIF ISO')}
							className="border-border-subtle bg-panel hover:bg-hover text-ink-muted hover:text-ink flex h-5 items-center gap-1 rounded border px-1.5 text-[9.5px]"
						>
							<Sparkles className="h-2.5 w-2.5" aria-hidden="true" />
							<span>{spec.exif.iso ? `Auto ISO ${Math.round(spec.exif.iso)}` : tr('Auto NR')}</span>
						</button>
					) : null
				}
			>
				<StudioSlider
					label="Luma NR"
					min={0}
					max={1}
					step={0.01}
					value={dev.lumaDenoise}
					defaultValue={0}
					displayScale={100}
					decimals={0}
					onChange={(v) => updateLayerRawDevelop(layer.id, { lumaDenoise: v })}
					onCommit={() => commitHistory('RAW: Luma Denoise', 'layer')}
				/>
				<StudioSlider
					label="Chroma NR"
					min={0}
					max={1}
					step={0.01}
					value={dev.chromaDenoise}
					defaultValue={DEFAULT_RAW_DEVELOP.chromaDenoise}
					displayScale={100}
					decimals={0}
					onChange={(v) => updateLayerRawDevelop(layer.id, { chromaDenoise: v })}
					onCommit={() => commitHistory('RAW: Chroma Denoise', 'layer')}
				/>
				<StudioSlider
					label="Sharpen"
					min={0}
					max={1}
					step={0.01}
					value={dev.sharpen}
					defaultValue={DEFAULT_RAW_DEVELOP.sharpen}
					displayScale={100}
					decimals={0}
					onChange={(v) => updateLayerRawDevelop(layer.id, { sharpen: v })}
					onCommit={() => commitHistory('RAW: Sharpen', 'layer')}
				/>
				<StudioSlider
					label="Edge Mask"
					min={0}
					max={1}
					step={0.01}
					value={dev.sharpenMask}
					defaultValue={DEFAULT_RAW_DEVELOP.sharpenMask}
					displayScale={100}
					decimals={0}
					onChange={(v) => updateLayerRawDevelop(layer.id, { sharpenMask: v })}
					onCommit={() => commitHistory('RAW: Sharpen Mask', 'layer')}
				/>
			</RawAccordion>

			{/* 6. Camera Calibration (RGB Primary Matrix) */}
			<RawAccordion
				title={tr('Camera Calibration')}
				open={openSections.calibration}
				dirty={calibDirty}
				onToggle={() => toggleSection('calibration')}
				trailing={
					openSections.calibration && calibDirty ? (
						<button
							type="button"
							title={tr('Reset camera primary calibration')}
							onClick={() => updateLayerRawDevelop(layer.id, { calibration: undefined }, true)}
							className="text-ink-muted hover:text-ink text-[9.5px]"
						>
							{tr('Reset')}
						</button>
					) : null
				}
			>
				<div className="ds-segmented flex w-full">
					{(['red', 'green', 'blue'] as const).map((ch) => (
						<button
							key={ch}
							type="button"
							aria-pressed={activeCalib === ch}
							onClick={() => setActiveCalib(ch)}
							className="ds-segmented-btn h-5 flex-1 text-[10px] capitalize"
						>
							{ch}
						</button>
					))}
				</div>
				<StudioSlider
					label="Hue"
					min={-1}
					max={1}
					step={0.01}
					value={cal[calibHueKey]}
					defaultValue={0}
					displayScale={100}
					decimals={0}
					onChange={(v) => updateCalib({ [calibHueKey]: v })}
					onCommit={() => commitHistory('RAW: Camera Calibration', 'layer')}
				/>
				<StudioSlider
					label="Saturation"
					min={-1}
					max={1}
					step={0.01}
					value={cal[calibSatKey]}
					defaultValue={0}
					displayScale={100}
					decimals={0}
					onChange={(v) => updateCalib({ [calibSatKey]: v })}
					onCommit={() => commitHistory('RAW: Camera Calibration', 'layer')}
				/>
			</RawAccordion>
		</div>
	)
}
