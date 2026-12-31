// Brush Studio Dialog with Live GPU Scratchpad (Surface 3)
// ----------------------------------------------------------
// Description: Full Procreate/Krita-grade Brush Studio modal featuring 8 clean
// sections (Tip & Shape, Dual Brush, Grain, Stabilization & Taper, Dynamics Matrix,
// Color & Mixing, 3D Impasto, Stylus Calibration) paired with a live WebGL2 GPU
// Scratchpad running the exact GpuBrushEngine & StrokeInputStream.

import {
	Brush,
	Droplet,
	Droplets,
	Eraser,
	GripHorizontal,
	Layers,
	Mountain,
	PanelRightClose,
	PanelRightOpen,
	Plus,
	RotateCcw,
	Save,
	Sliders,
	Sparkles,
	Trash2,
	Waves,
	X
} from 'lucide-react'
import { type PointerEvent as ReactPointerEvent, useEffect, useMemo, useRef, useState } from 'react'
import {
	applyGlobalStylusPressure,
	evaluateBrushCurve,
	fitStylusCalibrationFromSamples
} from '../../lib/brush/brushCurves'
import { useBrushLibraryStore } from '../../lib/brush/brushLibraryStore'
import { BUILTIN_GRAIN_IDS } from '../../lib/brush/brushTextures'
import {
	type BrushCurvePoint,
	type BrushDualBlendMode,
	type BrushGrainBlendMode,
	type BrushOutputTarget,
	type BrushSensorId,
	type BrushStabilizerMode,
	type BrushTipKind,
	type BrushWatercolorDepositionMode,
	type BrushWatercolorFlowDriver,
	DEFAULT_BRUSH_WATERCOLOR,
	DEFAULT_DOCUMENT_PAPER_SUBSTRATE,
	DEFAULT_LINEAR_CURVE,
	OIL_MEDIUM_PRESETS,
	type OilMediumPresetId,
	PAPER_SUBSTRATE_LIST,
	type PaperSubstrateId,
	STYLUS_CALIBRATION_VERSION,
	STYLUS_FEEL_PRESETS,
	type StylusFeelPresetId
} from '../../lib/brush/brushTypes'
import { GpuBrushEngine } from '../../lib/brush/gpuBrushEngine'
import { pointerEventToRawSample, StrokeInputStream } from '../../lib/brush/strokeInput'
import { dryActiveWetPaperNow, reWetActiveLayerPaper } from '../../lib/brush/viewportBrushSession'
import { getActiveDocument, useStudioStore } from '../../store/studioStore'
import { useTr } from '../../lib/i18n'

const SECTIONS = [
	{ id: 'tip', label: 'Tip & Shape', icon: Brush },
	{ id: 'watercolor', label: 'Watercolor & Fluid', icon: Droplet },
	{ id: 'dual', label: 'Dual Brush', icon: Layers },
	{ id: 'grain', label: 'Grain', icon: Sparkles },
	{ id: 'stabilize', label: 'Stabilize & Taper', icon: Waves },
	{ id: 'dynamics', label: 'Dynamics Matrix', icon: Sliders },
	{ id: 'color', label: 'Color & Mixing', icon: Droplets },
	{ id: 'impasto', label: '3D Impasto', icon: Mountain },
	{ id: 'calibration', label: 'Stylus Curve', icon: Eraser }
] as const

const TIP_KINDS: readonly BrushTipKind[] = [
	'round',
	'flat',
	'calligraphy',
	'bristle',
	'rake',
	'oil-filbert',
	'oil-hog',
	'oil-knife',
	'charcoal',
	'pastel',
	'spray',
	'watercolor',
	'watercolor-cloud',
	'watercolor-sable',
	'foliage',
	'splash-plume',
	'splash-mist',
	'splash-arc'
]

const SENSORS: readonly BrushSensorId[] = [
	'pressure',
	'tilt',
	'azimuth',
	'barrel',
	'direction',
	'velocity',
	'dwell',
	'distance',
	'fade',
	'random-dab',
	'random-stroke'
]

const OUTPUT_TARGETS: readonly BrushOutputTarget[] = [
	'size',
	'opacity',
	'flow',
	'water',
	'edge-pool',
	'granulation',
	'bleed',
	'roundness',
	'angle',
	'scatter',
	'spacing',
	'hardness',
	'grain-depth',
	'mix',
	'hue',
	'saturation',
	'luminance',
	'impasto'
]

const DUAL_BLENDS: readonly BrushDualBlendMode[] = [
	'multiply',
	'darken',
	'overlay',
	'color-dodge',
	'color-burn',
	'linear-burn',
	'hard-mix',
	'linear-height',
	'subtract'
]

const GRAIN_BLENDS: readonly BrushGrainBlendMode[] = [
	'multiply',
	'subtract',
	'darken',
	'overlay',
	'color-dodge',
	'color-burn',
	'linear-burn',
	'linear-height',
	'height'
]

const SCRATCH_COLORS = ['#c4681e', '#1e4b8f', '#e5b82e', '#f0e7de', '#1e191c', '#2c7d59'] as const

function MiniCurveEditor({
	points,
	onChange,
	idPrefix
}: {
	points: readonly BrushCurvePoint[]
	onChange: (next: BrushCurvePoint[]) => void
	idPrefix: string
}) {
	const tr = useTr()
	const svgRef = useRef<SVGSVGElement | null>(null)
	const [dragIdx, setDragIdx] = useState<number | null>(null)
	const sorted = useMemo(() => [...points].sort((a, b) => a.x - b.x), [points])

	const pathD = useMemo(() => {
		const steps = 32
		let d = ''
		for (let i = 0; i <= steps; i++) {
			const x = i / steps
			const y = evaluateBrushCurve(sorted, x)
			const sx = x * 160
			const sy = (1 - y) * 110
			d += i === 0 ? `M ${sx.toFixed(1)} ${sy.toFixed(1)}` : ` L ${sx.toFixed(1)} ${sy.toFixed(1)}`
		}
		return d
	}, [sorted])

	const ptFromEvent = (e: ReactPointerEvent<SVGSVGElement>) => {
		const rect = svgRef.current!.getBoundingClientRect()
		return {
			x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
			y: Math.max(0, Math.min(1, 1 - (e.clientY - rect.top) / rect.height))
		}
	}

	const onSvgDown = (e: ReactPointerEvent<SVGSVGElement>) => {
		const pt = ptFromEvent(e)
		// Hit existing handle first
		let hit = -1
		let bestD = 0.09
		for (let i = 0; i < sorted.length; i++) {
			const d = Math.hypot(sorted[i]!.x - pt.x, sorted[i]!.y - pt.y)
			if (d < bestD) {
				bestD = d
				hit = i
			}
		}
		if (hit >= 0) {
			setDragIdx(hit)
			;(e.currentTarget as Element).setPointerCapture(e.pointerId)
		} else if (sorted.length < 6) {
			const next = [...sorted, pt].sort((a, b) => a.x - b.x)
			onChange(next)
			setDragIdx(next.indexOf(pt))
			;(e.currentTarget as Element).setPointerCapture(e.pointerId)
		}
	}

	const onSvgMove = (e: ReactPointerEvent<SVGSVGElement>) => {
		if (dragIdx === null) return
		const pt = ptFromEvent(e)
		const next = sorted.map((p, i) => {
			if (i !== dragIdx) return p
			const x =
				i === 0 ? Math.min(0.35, pt.x) : i === sorted.length - 1 ? Math.max(0.65, pt.x) : pt.x
			return { x, y: pt.y }
		})
		onChange(next)
	}

	return (
		<div className="flex flex-col gap-1">
			<svg
				ref={svgRef}
				viewBox="0 0 160 110"
				onPointerDown={onSvgDown}
				onPointerMove={onSvgMove}
				onPointerUp={() => setDragIdx(null)}
				className="bg-well border-border-subtle h-[110px] w-full cursor-crosshair rounded border select-none"
				aria-label={`${idPrefix} curve editor`}
			>
				{/* Subtle 4x4 grid */}
				{[0.25, 0.5, 0.75].map((f) => (
					<g key={f} stroke="currentColor" strokeOpacity="0.1" strokeWidth="1">
						<line x1={f * 160} y1={0} x2={f * 160} y2={110} />
						<line x1={0} y1={f * 110} x2={160} y2={f * 110} />
					</g>
				))}
				<line
					x1="0"
					y1="110"
					x2="160"
					y2="0"
					stroke="currentColor"
					strokeOpacity="0.18"
					strokeDasharray="3 3"
				/>
				<path d={pathD} fill="none" stroke="var(--ds-accent)" strokeWidth="2" />
				{sorted.map((p, i) => (
					<circle
						key={i}
						cx={p.x * 160}
						cy={(1 - p.y) * 110}
						r={dragIdx === i ? 5 : 4}
						fill="var(--ds-surface)"
						stroke="var(--ds-accent)"
						strokeWidth="2"
					/>
				))}
			</svg>
			<div className="flex justify-end">
				<button
					type="button"
					onClick={() => onChange([...DEFAULT_LINEAR_CURVE])}
					className="text-ink-muted hover:text-ink text-[10px]"
				>
					{tr('Reset linear')}
				</button>
			</div>
		</div>
	)
}

function SliderRow({
	id,
	label,
	value,
	min,
	max,
	step = 0.01,
	display,
	onChange
}: {
	id: string
	label: string
	value: number
	min: number
	max: number
	step?: number
	display?: string
	onChange: (v: number) => void
}) {
	const tr = useTr()
	return (
		<div className="flex items-center gap-2 text-[11px]">
			<label htmlFor={id} className="text-ink-muted w-28 shrink-0 truncate">
				{tr(label)}
			</label>
			<input
				id={id}
				name={id}
				type="range"
				min={min}
				max={max}
				step={step}
				value={value}
				onChange={(e) => onChange(Number(e.target.value))}
				className="min-w-0 flex-1 accent-[var(--ds-accent)]"
			/>
			<span className="font-mono-num text-ink w-11 shrink-0 text-right text-[10.5px]">
				{display ?? value.toFixed(step < 0.1 ? 2 : 0)}
			</span>
		</div>
	)
}

export function BrushStudioDialog() {
	const tr = useTr()
	const open = useBrushLibraryStore((s) => s.brushStudioOpen)
	const section = useBrushLibraryStore((s) => s.brushStudioSection)
	const draft = useBrushLibraryStore((s) => s.activeDraft)
	const isDirty = useBrushLibraryStore((s) => s.isDirty)
	const calibration = useBrushLibraryStore((s) => s.calibration)
	const sameBrushEraser = useBrushLibraryStore((s) => s.sameBrushEraser)
	const activePresetId = useBrushLibraryStore((s) => s.activePresetId)
	const presets = useBrushLibraryStore((s) => s.presets)

	const setBrushStudioOpen = useBrushLibraryStore((s) => s.setBrushStudioOpen)
	const updateDraft = useBrushLibraryStore((s) => s.updateDraft)
	const resetDraftToPreset = useBrushLibraryStore((s) => s.resetDraftToPreset)
	const saveDraftToPreset = useBrushLibraryStore((s) => s.saveDraftToPreset)
	const saveDraftAsNewPreset = useBrushLibraryStore((s) => s.saveDraftAsNewPreset)
	const setCalibration = useBrushLibraryStore((s) => s.setCalibration)
	const setSameBrushEraser = useBrushLibraryStore((s) => s.setSameBrushEraser)
	const setPresetHotkey = useBrushLibraryStore((s) => s.setPresetHotkey)

	const brushColor = useStudioStore((s) => s.brushColor)
	const activeDoc = useStudioStore((s) => getActiveDocument(s))
	const setDocumentPaperSubstrate = useStudioStore((s) => s.setDocumentPaperSubstrate)
	const showToast = useStudioStore((s) => s.showToast)
	const setBrush = useStudioStore((s) => s.setBrush)

	const [dynTarget, setDynTarget] = useState<BrushOutputTarget>('size')
	const [scratchColor, setScratchColor] = useState(brushColor || '#c4681e')
	const [scratchBg, setScratchBg] = useState<'dark' | 'paper' | 'checker'>('paper')
	const [showScratchpad, setShowScratchpad] = useState(true)
	const [saveAsName, setSaveAsName] = useState('')
	const [showSaveAs, setShowSaveAs] = useState(false)

	// Floating non-modal drag position (keeps real canvas live-paintable while tweaking!)
	const [panelPos, setPanelPos] = useState<{ x: number; y: number }>(() => ({
		x: typeof window !== 'undefined' ? Math.max(20, window.innerWidth - 940) : 120,
		y: 80
	}))
	const dragHeaderRef = useRef<{
		pointerId: number
		startX: number
		startY: number
		origX: number
		origY: number
	} | null>(null)

	// Live Wacom Force Gauge & 1-Stroke Auto-Calibrator state
	const [liveForce, setLiveForce] = useState<{ raw: number; mapped: number; peak: number }>({
		raw: 0,
		mapped: 0,
		peak: 0
	})
	const [calibratingStroke, setCalibratingStroke] = useState(false)
	const calSamplesRef = useRef<number[]>([])

	const scratchCanvasRef = useRef<HTMLCanvasElement | null>(null)
	const scratchEngineRef = useRef<GpuBrushEngine | null>(null)
	const scratchStreamRef = useRef<StrokeInputStream | null>(null)
	const scratchWetRafRef = useRef<number | null>(null)
	const drawingRef = useRef(false)

	// Mount / dispose live GPU scratchpad engine when floating studio opens
	useEffect(() => {
		if (!open || !showScratchpad) return
		const c = scratchCanvasRef.current
		if (!c) return
		const eng = new GpuBrushEngine(340, 290, c)
		scratchEngineRef.current = eng
		return () => {
			if (scratchWetRafRef.current !== null) {
				window.cancelAnimationFrame(scratchWetRafRef.current)
				scratchWetRafRef.current = null
			}
			eng.dispose()
			scratchEngineRef.current = null
		}
	}, [open, showScratchpad])

	useEffect(() => {
		if (!open) return
		const onKeyDown = (e: KeyboardEvent) => {
			if (e.key === 'Escape') {
				e.stopPropagation()
				setBrushStudioOpen(false)
			}
		}
		window.addEventListener('keydown', onKeyDown)
		return () => window.removeEventListener('keydown', onKeyDown)
	}, [open, setBrushStudioOpen])

	if (!open) return null

	const activeSaved = presets.find((p) => p.id === activePresetId)
	const bindings = draft.dynamics[dynTarget] ?? []
	const wc = { ...DEFAULT_BRUSH_WATERCOLOR, ...(draft.watercolor ?? {}) }
	const docPaper = activeDoc.paperSubstrate ?? DEFAULT_DOCUMENT_PAPER_SUBSTRATE

	const updateWc = (patch: Partial<typeof wc>) => {
		updateDraft((c) => ({
			...c,
			watercolor: { ...DEFAULT_BRUSH_WATERCOLOR, ...(c.watercolor ?? {}), ...patch }
		}))
	}

	const kickScratchWetLoop = () => {
		if (scratchWetRafRef.current !== null) return
		let lastTs = performance.now()
		const step = (now: number) => {
			scratchWetRafRef.current = null
			const eng = scratchEngineRef.current
			if (!eng || !eng.isWetSimActive()) return
			const dt = Math.max(0.004, Math.min(0.05, (now - lastTs) / 1000))
			lastTs = now
			const res = eng.stepWetPaper(dt)
			if (res === 'still-wet') {
				scratchWetRafRef.current = window.requestAnimationFrame(step)
			}
		}
		scratchWetRafRef.current = window.requestAnimationFrame(step)
	}

	const recordForceSample = (ev: PointerEvent) => {
		const rawP = typeof ev.pressure === 'number' ? ev.pressure : 0.5
		const mapped = applyGlobalStylusPressure(rawP, ev.pointerType || 'pen', calibration)
		setLiveForce((prev) => ({
			raw: rawP,
			mapped,
			peak: Math.max(prev.peak, rawP)
		}))
		if (calibratingStroke && rawP > 0.001) {
			calSamplesRef.current.push(rawP)
		}
	}

	const onHeaderPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
		if ((e.target as HTMLElement).closest('button, input, select')) return
		dragHeaderRef.current = {
			pointerId: e.pointerId,
			startX: e.clientX,
			startY: e.clientY,
			origX: panelPos.x,
			origY: panelPos.y
		}
		;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
	}

	const onHeaderPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
		const dr = dragHeaderRef.current
		if (!dr || dr.pointerId !== e.pointerId) return
		const maxW = Math.max(240, window.innerWidth - 260)
		const maxH = Math.max(180, window.innerHeight - 120)
		setPanelPos({
			x: Math.max(8, Math.min(maxW, dr.origX + (e.clientX - dr.startX))),
			y: Math.max(44, Math.min(maxH, dr.origY + (e.clientY - dr.startY)))
		})
	}

	const onHeaderPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
		if (dragHeaderRef.current?.pointerId === e.pointerId) {
			dragHeaderRef.current = null
		}
	}

	const onScratchDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
		const eng = scratchEngineRef.current
		const c = scratchCanvasRef.current
		if (!eng || !c) return
		c.setPointerCapture(e.pointerId)
		if (calibratingStroke) calSamplesRef.current = []
		recordForceSample(e.nativeEvent)
		const rect = c.getBoundingClientRect()
		const x = ((e.clientX - rect.left) / rect.width) * eng.getSize().width
		const y = ((e.clientY - rect.top) / rect.height) * eng.getSize().height
		const sample = pointerEventToRawSample(x, y, e.nativeEvent, calibration)
		const stream = new StrokeInputStream(draft.stabilization, Math.floor(Math.random() * 99999))
		scratchStreamRef.current = stream
		drawingRef.current = true
		eng.beginStroke({
			preset: draft,
			color: scratchColor,
			bgColor: '#f8f4ed',
			overrideSize: Math.min(84, draft.tip.size),
			overrideOpacity: draft.opacity,
			overrideFlow: draft.flow,
			tiltSensitivity: calibration.tiltSensitivity,
			paperSubstrate: docPaper
		})
		eng.stampDabs(
			stream.begin(
				sample,
				Math.min(84, draft.tip.size),
				draft.tip.spacing,
				Boolean(draft.tip.followStroke)
			)
		)
	}

	const onScratchMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
		if (!drawingRef.current) return
		const eng = scratchEngineRef.current
		const stream = scratchStreamRef.current
		const c = scratchCanvasRef.current
		if (!eng || !stream || !c) return
		const rect = c.getBoundingClientRect()
		const nativeList =
			typeof e.nativeEvent.getCoalescedEvents === 'function'
				? e.nativeEvent.getCoalescedEvents()
				: [e.nativeEvent]
		for (const ev of nativeList.length > 0 ? nativeList : [e.nativeEvent]) {
			recordForceSample(ev)
			const x = ((ev.clientX - rect.left) / rect.width) * eng.getSize().width
			const y = ((ev.clientY - rect.top) / rect.height) * eng.getSize().height
			const sample = pointerEventToRawSample(x, y, ev, calibration, true)
			const dabs = stream.push(sample, Math.min(84, draft.tip.size), draft.tip.spacing)
			if (dabs.length > 0) eng.stampDabs(dabs)
		}
	}

	const onScratchUp = () => {
		if (!drawingRef.current) return
		drawingRef.current = false
		const eng = scratchEngineRef.current
		const stream = scratchStreamRef.current
		if (eng && stream) {
			const tail = stream.finish(Math.min(84, draft.tip.size), draft.tip.spacing)
			if (tail.length > 0) eng.stampDabs(tail)
			eng.endStroke()
			if (eng.isWetSimActive()) {
				kickScratchWetLoop()
			}
		}
		scratchStreamRef.current = null
		if (calibratingStroke) {
			setCalibratingStroke(false)
			if (calSamplesRef.current.length >= 6) {
				const fitted = fitStylusCalibrationFromSamples(calSamplesRef.current)
				setCalibration({
					...fitted,
					calibrationVersion: STYLUS_CALIBRATION_VERSION
				})
				showToast(
					`Calibrated stylus curve (${calSamplesRef.current.length} samples · DZ ${Math.round(fitted.deadZone * 1000) / 10}%)`,
					'success'
				)
			} else {
				showToast('Draw a full light-to-firm stroke on the pad to calibrate', 'info')
			}
			calSamplesRef.current = []
		}
	}

	const bgClass =
		scratchBg === 'dark'
			? 'bg-[#1a1411]'
			: scratchBg === 'paper'
				? 'bg-[#f4efe7]'
				: 'bg-[repeating-conic-gradient(#d4cabd_0%_25%,#eee8de_0%_50%)_0_0/16px_16px]'

	const applyAndClose = () => {
		setBrush({
			size: draft.tip.size,
			hardness: draft.tip.hardness,
			opacity: draft.opacity,
			flow: draft.flow,
			spacing: draft.tip.spacing,
			smoothing: draft.stabilization.strength
		})
		setBrushStudioOpen(false)
	}

	return (
		<div
			role="dialog"
			aria-modal="false"
			aria-label={tr('Brush Studio')}
			style={{ left: `${panelPos.x}px`, top: `${panelPos.y}px` }}
			className={`bg-panel/95 border-border-strong fixed z-40 flex h-[min(620px,84vh)] flex-col overflow-hidden rounded-xl border shadow-2xl backdrop-blur-md ${
				showScratchpad ? 'w-[min(920px,94vw)]' : 'w-[min(580px,92vw)]'
			}`}
		>
			{/* Draggable Header */}
			<div
				onPointerDown={onHeaderPointerDown}
				onPointerMove={onHeaderPointerMove}
				onPointerUp={onHeaderPointerUp}
				onPointerCancel={onHeaderPointerUp}
				className="border-border-subtle flex shrink-0 cursor-move items-center justify-between gap-2 border-b px-3.5 py-2 select-none"
			>
				<div className="flex min-w-0 items-center gap-2">
					<GripHorizontal className="text-ink-muted h-3.5 w-3.5 shrink-0" aria-hidden="true" />
					<Brush className="text-accent h-3.5 w-3.5 shrink-0" aria-hidden="true" />
					<h2 className="text-ink text-[13px] font-semibold whitespace-nowrap">
						{tr('Brush Studio')}
					</h2>
					<span className="bg-elevated text-ink-muted max-w-[170px] truncate rounded px-2 py-0.5 text-[11px] font-medium">
						{draft.name}
					</span>
					{isDirty && (
						<span className="bg-accent-soft text-accent-ink rounded px-1.5 py-0.5 text-[9.5px] font-semibold">
							{tr('Modified')}
						</span>
					)}
				</div>

				<div className="flex items-center gap-1.5">
					<button
						type="button"
						aria-pressed={showScratchpad}
						onClick={() => setShowScratchpad((v) => !v)}
						title={tr(
							'Toggle embedded scratchpad (collapse to paint live on canvas beside Studio)'
						)}
						className="ds-btn ds-btn-secondary h-7 gap-1 px-2 text-[11px]"
					>
						{showScratchpad ? (
							<PanelRightClose className="h-3.5 w-3.5" aria-hidden="true" />
						) : (
							<PanelRightOpen className="h-3.5 w-3.5" aria-hidden="true" />
						)}
						<span>{tr('Pad')}</span>
					</button>
					<button
						type="button"
						disabled={!isDirty}
						onClick={resetDraftToPreset}
						className="ds-btn ds-btn-secondary h-7 gap-1 px-2 text-[11px] disabled:opacity-40"
					>
						<RotateCcw className="h-3 w-3" aria-hidden="true" />
						<span>{tr('Reset')}</span>
					</button>
					<button
						type="button"
						onClick={() => {
							setSaveAsName(`${draft.name} Custom`)
							setShowSaveAs(true)
						}}
						className="ds-btn ds-btn-secondary h-7 gap-1 px-2 text-[11px]"
					>
						<Plus className="h-3 w-3" aria-hidden="true" />
						<span>{tr('Save As')}</span>
					</button>
					<button
						type="button"
						onClick={() => {
							saveDraftToPreset()
							showToast(`Saved "${draft.name}"`, 'success')
						}}
						className="ds-btn ds-btn-primary h-7 gap-1 px-2.5 text-[11px]"
					>
						<Save className="h-3 w-3" aria-hidden="true" />
						<span>{activeSaved?.builtIn ? tr('Save Copy') : tr('Save')}</span>
					</button>
					<button
						type="button"
						onClick={applyAndClose}
						aria-label={tr('Close Brush Studio')}
						className="text-ink-muted hover:bg-hover hover:text-ink flex h-7 w-7 items-center justify-center rounded"
					>
						<X className="h-4 w-4" aria-hidden="true" />
					</button>
				</div>
			</div>

			{/* Save-As bar */}
			{showSaveAs && (
				<div className="bg-accent-soft/45 border-border-subtle flex items-center gap-2 border-b px-4 py-1.5">
					<input
						id="bs-save-as-name"
						name="saveAsName"
						type="text"
						value={saveAsName}
						onChange={(e) => setSaveAsName(e.target.value)}
						placeholder={tr('New preset name…')}
						className="bg-surface border-border-subtle text-ink h-6.5 w-60 rounded border px-2 text-[11.5px]"
					/>
					<button
						type="button"
						onClick={() => {
							const saved = saveDraftAsNewPreset(saveAsName)
							setShowSaveAs(false)
							showToast(`Created preset "${saved.name}"`, 'success')
						}}
						className="ds-btn ds-btn-primary h-6.5 px-2.5 text-[11px]"
					>
						{tr('Create')}
					</button>
					<button
						type="button"
						onClick={() => setShowSaveAs(false)}
						className="text-ink-muted text-[11px]"
					>
						{tr('Cancel')}
					</button>
				</div>
			)}

			{/* Body: Nav + Section Controls + Collapsible Live GPU Scratchpad */}
			<div
				className={`grid min-h-0 flex-1 ${
					showScratchpad ? 'grid-cols-[152px_1fr_340px]' : 'grid-cols-[152px_1fr]'
				}`}
			>
				{/* Left Nav */}
				<nav className="border-border-subtle bg-well/40 flex flex-col gap-0.5 overflow-y-auto border-r p-2">
					{SECTIONS.map((s) => {
						const Icon = s.icon
						const active = section === s.id
						return (
							<button
								key={s.id}
								type="button"
								onClick={() => setBrushStudioOpen(true, s.id)}
								className={`flex h-8 items-center gap-2 rounded-md px-2.5 text-left text-[11.5px] transition-colors ${
									active
										? 'bg-accent-soft text-accent-ink font-semibold'
										: 'text-ink-muted hover:bg-hover hover:text-ink'
								}`}
							>
								<Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
								<span className="truncate">{s.label}</span>
							</button>
						)
					})}
				</nav>

				{/* Middle Controls */}
				<div className="min-h-0 space-y-3 overflow-y-auto p-4">
					{section === 'watercolor' && (
						<div className="space-y-3">
							<div className="flex items-center justify-between gap-2">
								<label className="flex cursor-pointer items-center gap-2 text-[12px] font-medium">
									<input
										id="bs-wc-en"
										name="wcEnabled"
										type="checkbox"
										checked={wc.enabled}
										onChange={(e) => updateWc({ enabled: e.target.checked })}
										className="accent-[var(--ds-accent)]"
									/>
									<span>{tr('Watercolor Fluid Physics')}</span>
								</label>
								<div className="flex items-center gap-1">
									<button
										type="button"
										onClick={() => {
											if (dryActiveWetPaperNow()) {
												showToast('Dried wet watercolor layer', 'info')
											}
											scratchEngineRef.current?.bakeWetPaperNow()
										}}
										title={tr('Dry wet paper immediately (Shift+D)')}
										className="ds-btn ds-btn-secondary h-6 px-2 text-[10.5px]"
									>
										{tr('Dry (Shift+D)')}
									</button>
									<button
										type="button"
										onClick={() => {
											if (activeDoc.selectedLayerId) {
												reWetActiveLayerPaper(activeDoc.selectedLayerId, 0.45, docPaper)
												showToast('Misted active layer paper', 'info')
											}
										}}
										title={tr('Add damp water mist to active layer for wet-on-wet blooms')}
										className="ds-btn ds-btn-secondary h-6 px-2 text-[10.5px]"
									>
										{tr('Re-Wet')}
									</button>
								</div>
							</div>

							{/* Deposition Mode */}
							<div className="space-y-1">
								<div className="text-ink-muted text-[10px] font-semibold tracking-wider uppercase">
									{tr('Deposition Mode')}
								</div>
								<div
									className="ds-segmented w-full"
									role="group"
									aria-label={tr('Watercolor deposition mode')}
								>
									{(
										[
											['optical-glaze', 'Glaze'],
											['normal', 'Normal'],
											['water-wet', 'Water'],
											['water-push', 'Bloom'],
											['pigment-lift', 'Lift']
										] as ReadonlyArray<[BrushWatercolorDepositionMode, string]>
									).map(([id, label]) => (
										<button
											key={id}
											type="button"
											aria-pressed={wc.depositionMode === id}
											onClick={() => updateWc({ depositionMode: id, enabled: true })}
											className="ds-segmented-btn flex-1 text-[10.5px]"
										>
											{label}
										</button>
									))}
								</div>
							</div>

							{/* Capillary & Asymmetric Edge Pooling */}
							<div className="border-border-subtle space-y-2 border-t pt-2.5">
								<div className="text-ink-muted text-[10px] font-semibold tracking-wider uppercase">
									{tr('Capillary & Asymmetric Pooling')}
								</div>
								<SliderRow
									id="bs-wc-water"
									label="Water Load"
									value={wc.waterAmount}
									min={0}
									max={1}
									display={`${Math.round(wc.waterAmount * 100)}%`}
									onChange={(v) => updateWc({ waterAmount: v })}
								/>
								<SliderRow
									id="bs-wc-pool"
									label="Edge Pooling"
									value={wc.edgePooling}
									min={0}
									max={1}
									display={`${Math.round(wc.edgePooling * 100)}%`}
									onChange={(v) => updateWc({ edgePooling: v })}
								/>
								<SliderRow
									id="bs-wc-rim"
									label="Rim Width"
									value={wc.rimWidthPx}
									min={2}
									max={32}
									step={1}
									display={`${Math.round(wc.rimWidthPx)}px`}
									onChange={(v) => updateWc({ rimWidthPx: v })}
								/>
								<SliderRow
									id="bs-wc-deplete"
									label="Center Deplete"
									value={wc.interiorDepletion}
									min={0}
									max={1}
									display={`${Math.round(wc.interiorDepletion * 100)}%`}
									onChange={(v) => updateWc({ interiorDepletion: v })}
								/>
								<SliderRow
									id="bs-wc-terminal"
									label="Terminal Bead"
									value={wc.terminalBead}
									min={0}
									max={1}
									display={`${Math.round(wc.terminalBead * 100)}%`}
									onChange={(v) => updateWc({ terminalBead: v })}
								/>
								<SliderRow
									id="bs-wc-asym"
									label="Pushed Side"
									value={wc.asymmetricPush}
									min={0}
									max={1}
									display={`${Math.round(wc.asymmetricPush * 100)}%`}
									onChange={(v) => updateWc({ asymmetricPush: v })}
								/>
								<SliderRow
									id="bs-wc-opp"
									label="Opposite Light"
									value={wc.oppositeLighten}
									min={0}
									max={1}
									display={`${Math.round(wc.oppositeLighten * 100)}%`}
									onChange={(v) => updateWc({ oppositeLighten: v })}
								/>
							</div>

							{/* Directional Flow & Gravity */}
							<div className="border-border-subtle space-y-2 border-t pt-2.5">
								<div className="text-ink-muted text-[10px] font-semibold tracking-wider uppercase">
									{tr('Flow Driver & Gravity')}
								</div>
								<div className="ds-segmented w-full" role="group" aria-label={tr('Flow driver')}>
									{(
										[
											['hybrid', 'Hybrid'],
											['stroke-dir', 'Stroke'],
											['pen-tilt', 'Pen Tilt'],
											['gravity', 'Gravity']
										] as ReadonlyArray<[BrushWatercolorFlowDriver, string]>
									).map(([id, label]) => (
										<button
											key={id}
											type="button"
											aria-pressed={wc.flowDriver === id}
											onClick={() => updateWc({ flowDriver: id })}
											className="ds-segmented-btn flex-1 text-[10.5px]"
										>
											{label}
										</button>
									))}
								</div>
								<SliderRow
									id="bs-wc-gangle"
									label="Gravity Angle"
									value={wc.gravityAngleDeg}
									min={0}
									max={360}
									step={1}
									display={`${Math.round(wc.gravityAngleDeg)}°`}
									onChange={(v) => updateWc({ gravityAngleDeg: v })}
								/>
								<SliderRow
									id="bs-wc-gstr"
									label="Gravity Pull"
									value={wc.gravityStrength}
									min={0}
									max={1}
									display={`${Math.round(wc.gravityStrength * 100)}%`}
									onChange={(v) => updateWc({ gravityStrength: v })}
								/>
							</div>

							{/* Paper Substrate & Granulation */}
							<div className="border-border-subtle space-y-2 border-t pt-2.5">
								<div className="flex items-center justify-between">
									<span className="text-ink-muted text-[10px] font-semibold tracking-wider uppercase">
										{tr('Paper Tooth & Glaze')}
									</span>
									<label className="flex cursor-pointer items-center gap-1.5 text-[10.5px]">
										<input
											id="bs-wc-docpaper"
											name="useDocumentPaper"
											type="checkbox"
											checked={wc.useDocumentPaper}
											onChange={(e) => updateWc({ useDocumentPaper: e.target.checked })}
											className="accent-[var(--ds-accent)]"
										/>
										<span>{tr('Shared Doc Paper')}</span>
									</label>
								</div>
								<div className="flex items-center gap-2 text-[11px]">
									<label htmlFor="bs-doc-paper" className="text-ink-muted w-28 shrink-0">
										{tr('Paper Stock')}
									</label>
									<select
										id="bs-doc-paper"
										name="paperSubstrateId"
										value={docPaper.id}
										onChange={(e) =>
											setDocumentPaperSubstrate({ id: e.target.value as PaperSubstrateId })
										}
										className="bg-surface border-border-subtle text-ink h-7 min-w-0 flex-1 rounded border px-2 text-[11px]"
									>
										{PAPER_SUBSTRATE_LIST.map((p) => (
											<option key={p.id} value={p.id}>
												{p.label}
											</option>
										))}
									</select>
								</div>
								<SliderRow
									id="bs-wc-gran"
									label="Granulation"
									value={wc.granulation}
									min={0}
									max={1}
									display={`${Math.round(wc.granulation * 100)}%`}
									onChange={(v) => updateWc({ granulation: v })}
								/>
								<SliderRow
									id="bs-wc-warp"
									label="Fiber Warp"
									value={wc.paperWarp}
									min={0}
									max={1}
									display={`${Math.round(wc.paperWarp * 100)}%`}
									onChange={(v) => updateWc({ paperWarp: v })}
								/>
								<SliderRow
									id="bs-wc-glaze"
									label="Glaze Depth"
									value={wc.glazeTransparency}
									min={0}
									max={1}
									display={`${Math.round(wc.glazeTransparency * 100)}%`}
									onChange={(v) => updateWc({ glazeTransparency: v })}
								/>
								<SliderRow
									id="bs-doc-tooth"
									label="Paper Tooth"
									value={docPaper.tooth}
									min={0}
									max={1}
									display={`${Math.round(docPaper.tooth * 100)}%`}
									onChange={(v) => setDocumentPaperSubstrate({ tooth: v })}
								/>
							</div>

							{/* Tier-2 Live Wet-Paper Diffusion */}
							<div className="border-border-subtle space-y-2 border-t pt-2.5">
								<div className="text-ink-muted text-[10px] font-semibold tracking-wider uppercase">
									{tr('Live Wet-Paper Diffusion (120 FPS)')}
								</div>
								<SliderRow
									id="bs-wc-live"
									label="Live Diffusion"
									value={wc.liveDiffusion}
									min={0}
									max={1}
									display={
										wc.liveDiffusion <= 0.01 ? 'Off' : `${Math.round(wc.liveDiffusion * 100)}%`
									}
									onChange={(v) => updateWc({ liveDiffusion: v })}
								/>
								<SliderRow
									id="bs-wc-bleed"
									label="Bleed Speed"
									value={wc.bleedSpeed}
									min={0}
									max={1}
									display={`${Math.round(wc.bleedSpeed * 100)}%`}
									onChange={(v) => updateWc({ bleedSpeed: v })}
								/>
								<SliderRow
									id="bs-wc-dry"
									label="Drying Speed"
									value={wc.dryingSpeed}
									min={0.05}
									max={1}
									display={`${Math.round(wc.dryingSpeed * 100)}%`}
									onChange={(v) => updateWc({ dryingSpeed: v })}
								/>
								<SliderRow
									id="bs-wc-backrun"
									label="Backrun Bloom"
									value={wc.backrunBloom}
									min={0}
									max={1}
									display={`${Math.round(wc.backrunBloom * 100)}%`}
									onChange={(v) => updateWc({ backrunBloom: v })}
								/>
							</div>
						</div>
					)}

					{section === 'tip' && (
						<div className="space-y-3">
							<div className="grid grid-cols-4 gap-1">
								{TIP_KINDS.map((k) => (
									<button
										key={k}
										type="button"
										aria-pressed={draft.tip.kind === k}
										onClick={() => updateDraft((c) => ({ ...c, tip: { ...c.tip, kind: k } }))}
										className={`h-7 rounded border text-[10.5px] capitalize ${
											draft.tip.kind === k
												? 'bg-accent-soft text-accent-ink border-transparent font-medium'
												: 'bg-surface border-border-subtle text-ink-muted hover:text-ink'
										}`}
									>
										{k}
									</button>
								))}
							</div>
							<SliderRow
								id="bs-size"
								label="Size"
								value={draft.tip.size}
								min={1}
								max={500}
								step={1}
								display={`${Math.round(draft.tip.size)}px`}
								onChange={(v) => updateDraft((c) => ({ ...c, tip: { ...c.tip, size: v } }))}
							/>
							<SliderRow
								id="bs-hardness"
								label="Hardness"
								value={draft.tip.hardness}
								min={0}
								max={1}
								display={`${Math.round(draft.tip.hardness * 100)}%`}
								onChange={(v) => updateDraft((c) => ({ ...c, tip: { ...c.tip, hardness: v } }))}
							/>
							<SliderRow
								id="bs-round"
								label="Roundness"
								value={draft.tip.roundness}
								min={0.05}
								max={1}
								display={`${Math.round(draft.tip.roundness * 100)}%`}
								onChange={(v) => updateDraft((c) => ({ ...c, tip: { ...c.tip, roundness: v } }))}
							/>
							<SliderRow
								id="bs-angle"
								label="Angle"
								value={draft.tip.angle}
								min={-180}
								max={180}
								step={1}
								display={`${Math.round(draft.tip.angle)}°`}
								onChange={(v) => updateDraft((c) => ({ ...c, tip: { ...c.tip, angle: v } }))}
							/>
							<SliderRow
								id="bs-spacing"
								label="Spacing"
								value={draft.tip.spacing}
								min={0.02}
								max={1.5}
								display={`${Math.round(draft.tip.spacing * 100)}%`}
								onChange={(v) => updateDraft((c) => ({ ...c, tip: { ...c.tip, spacing: v } }))}
							/>
							<SliderRow
								id="bs-scatx"
								label="Scatter X"
								value={draft.tip.scatterX}
								min={0}
								max={2}
								display={`${Math.round(draft.tip.scatterX * 100)}%`}
								onChange={(v) => updateDraft((c) => ({ ...c, tip: { ...c.tip, scatterX: v } }))}
							/>
							<SliderRow
								id="bs-scaty"
								label="Scatter Y"
								value={draft.tip.scatterY}
								min={0}
								max={2}
								display={`${Math.round(draft.tip.scatterY * 100)}%`}
								onChange={(v) => updateDraft((c) => ({ ...c, tip: { ...c.tip, scatterY: v } }))}
							/>
							<SliderRow
								id="bs-count"
								label="Dab Count"
								value={draft.tip.count}
								min={1}
								max={12}
								step={1}
								onChange={(v) => updateDraft((c) => ({ ...c, tip: { ...c.tip, count: v } }))}
							/>
							<div className="grid grid-cols-2 gap-2 pt-1 text-[11px]">
								<label className="flex cursor-pointer items-center gap-1.5">
									<input
										id="bs-follow"
										name="followStroke"
										type="checkbox"
										checked={draft.tip.followStroke}
										onChange={(e) =>
											updateDraft((c) => ({
												...c,
												tip: { ...c.tip, followStroke: e.target.checked }
											}))
										}
										className="accent-[var(--ds-accent)]"
									/>
									<span>{tr('Follow Stroke Direction')}</span>
								</label>
								<label className="flex cursor-pointer items-center gap-1.5">
									<input
										id="bs-ribbon"
										name="ribbon"
										type="checkbox"
										checked={draft.tip.ribbon}
										onChange={(e) =>
											updateDraft((c) => ({ ...c, tip: { ...c.tip, ribbon: e.target.checked } }))
										}
										className="accent-[var(--ds-accent)]"
									/>
									<span>{tr('Ribbon Stretch Mode')}</span>
								</label>
								<label className="flex cursor-pointer items-center gap-1.5">
									<input
										id="bs-flipx"
										name="flipX"
										type="checkbox"
										checked={draft.tip.flipX}
										onChange={(e) =>
											updateDraft((c) => ({ ...c, tip: { ...c.tip, flipX: e.target.checked } }))
										}
										className="accent-[var(--ds-accent)]"
									/>
									<span>{tr('Flip X')}</span>
								</label>
								<label className="flex cursor-pointer items-center gap-1.5">
									<input
										id="bs-flipy"
										name="flipY"
										type="checkbox"
										checked={draft.tip.flipY}
										onChange={(e) =>
											updateDraft((c) => ({ ...c, tip: { ...c.tip, flipY: e.target.checked } }))
										}
										className="accent-[var(--ds-accent)]"
									/>
									<span>{tr('Flip Y')}</span>
								</label>
							</div>
							<div className="border-border-subtle flex items-center justify-between border-t pt-2.5 text-[11px]">
								<label htmlFor="bs-hotkey" className="text-ink-muted">
									{tr('Preset Hotkey')}
								</label>
								<input
									id="bs-hotkey"
									name="presetHotkey"
									type="text"
									maxLength={8}
									value={activeSaved?.hotkey ?? ''}
									onChange={(e) => setPresetHotkey(activePresetId, e.target.value)}
									placeholder="e.g. 1"
									className="bg-surface border-border-subtle text-ink font-mono-num h-6 w-20 rounded border px-2 text-center text-[11px]"
								/>
							</div>
						</div>
					)}

					{section === 'dual' && (
						<div className="space-y-3">
							<label className="flex cursor-pointer items-center gap-2 text-[12px] font-medium">
								<input
									id="bs-dual-en"
									name="dualEnabled"
									type="checkbox"
									checked={draft.dual.enabled}
									onChange={(e) =>
										updateDraft((c) => ({ ...c, dual: { ...c.dual, enabled: e.target.checked } }))
									}
									className="accent-[var(--ds-accent)]"
								/>
								<span>{tr('Enable Dual Brush Mask')}</span>
							</label>
							<div className="flex items-center justify-between text-[11px]">
								<label htmlFor="bs-dual-tip" className="text-ink-muted">
									{tr('Secondary Tip')}
								</label>
								<select
									id="bs-dual-tip"
									name="dualTip"
									value={draft.dual.tipKind}
									onChange={(e) =>
										updateDraft((c) => ({
											...c,
											dual: { ...c.dual, tipKind: e.target.value as BrushTipKind }
										}))
									}
									className="bg-surface border-border-subtle text-ink h-6.5 rounded border px-2 text-[11px] capitalize"
								>
									{TIP_KINDS.map((k) => (
										<option key={k} value={k}>
											{k}
										</option>
									))}
								</select>
							</div>
							<div className="flex items-center justify-between text-[11px]">
								<label htmlFor="bs-dual-blend" className="text-ink-muted">
									{tr('Blend Mode')}
								</label>
								<select
									id="bs-dual-blend"
									name="dualBlend"
									value={draft.dual.blendMode}
									onChange={(e) =>
										updateDraft((c) => ({
											...c,
											dual: { ...c.dual, blendMode: e.target.value as BrushDualBlendMode }
										}))
									}
									className="bg-surface border-border-subtle text-ink h-6.5 rounded border px-2 text-[11px] capitalize"
								>
									{DUAL_BLENDS.map((m) => (
										<option key={m} value={m}>
											{m}
										</option>
									))}
								</select>
							</div>
							<SliderRow
								id="bs-dual-ratio"
								label="Size Ratio"
								value={draft.dual.sizeRatio}
								min={0.2}
								max={2.5}
								display={`${Math.round(draft.dual.sizeRatio * 100)}%`}
								onChange={(v) => updateDraft((c) => ({ ...c, dual: { ...c.dual, sizeRatio: v } }))}
							/>
							<SliderRow
								id="bs-dual-scatter"
								label="Scatter"
								value={draft.dual.scatter}
								min={0}
								max={2}
								display={`${Math.round(draft.dual.scatter * 100)}%`}
								onChange={(v) => updateDraft((c) => ({ ...c, dual: { ...c.dual, scatter: v } }))}
							/>
							<SliderRow
								id="bs-dual-angle"
								label="Angle"
								value={draft.dual.angle}
								min={-180}
								max={180}
								step={1}
								display={`${Math.round(draft.dual.angle)}°`}
								onChange={(v) => updateDraft((c) => ({ ...c, dual: { ...c.dual, angle: v } }))}
							/>
						</div>
					)}

					{section === 'grain' && (
						<div className="space-y-3">
							<label className="flex cursor-pointer items-center gap-2 text-[12px] font-medium">
								<input
									id="bs-grain-en"
									name="grainEnabled"
									type="checkbox"
									checked={draft.grain.enabled}
									onChange={(e) =>
										updateDraft((c) => ({
											...c,
											grain: { ...c.grain, enabled: e.target.checked }
										}))
									}
									className="accent-[var(--ds-accent)]"
								/>
								<span>{tr('Enable Paper / Canvas Grain')}</span>
							</label>
							<div className="flex items-center justify-between text-[11px]">
								<label htmlFor="bs-grain-id" className="text-ink-muted">
									{tr('Texture')}
								</label>
								<select
									id="bs-grain-id"
									name="grainId"
									value={draft.grain.grainId}
									onChange={(e) =>
										updateDraft((c) => ({ ...c, grain: { ...c.grain, grainId: e.target.value } }))
									}
									className="bg-surface border-border-subtle text-ink h-6.5 rounded border px-2 text-[11px]"
								>
									{BUILTIN_GRAIN_IDS.map((g) => (
										<option key={g.id} value={g.id}>
											{g.label}
										</option>
									))}
								</select>
							</div>
							<div className="ds-segmented grid grid-cols-2">
								{(['texturized', 'moving'] as const).map((m) => (
									<button
										key={m}
										type="button"
										aria-pressed={draft.grain.mode === m}
										onClick={() => updateDraft((c) => ({ ...c, grain: { ...c.grain, mode: m } }))}
										className="ds-segmented-btn h-6.5 text-[11px] capitalize"
									>
										{m === 'texturized' ? tr('Texturized (Locked)') : tr('Moving (Rolling)')}
									</button>
								))}
							</div>
							<SliderRow
								id="bs-grain-scale"
								label="Scale"
								value={draft.grain.scale}
								min={0.25}
								max={4}
								display={`${draft.grain.scale.toFixed(2)}×`}
								onChange={(v) => updateDraft((c) => ({ ...c, grain: { ...c.grain, scale: v } }))}
							/>
							<SliderRow
								id="bs-grain-depth"
								label="Depth"
								value={draft.grain.depth}
								min={0}
								max={1}
								display={`${Math.round(draft.grain.depth * 100)}%`}
								onChange={(v) => updateDraft((c) => ({ ...c, grain: { ...c.grain, depth: v } }))}
							/>
							<SliderRow
								id="bs-grain-contrast"
								label="Contrast"
								value={draft.grain.contrast}
								min={-1}
								max={1}
								onChange={(v) => updateDraft((c) => ({ ...c, grain: { ...c.grain, contrast: v } }))}
							/>
							<SliderRow
								id="bs-grain-bright"
								label="Brightness"
								value={draft.grain.brightness}
								min={-1}
								max={1}
								onChange={(v) =>
									updateDraft((c) => ({ ...c, grain: { ...c.grain, brightness: v } }))
								}
							/>
							<label className="flex items-center justify-between gap-2 text-[11px]">
								<span className="text-ink-muted">{tr('Blend Mode')}</span>
								<select
									id="bs-grain-blend"
									name="grainBlend"
									value={draft.grain.blendMode}
									onChange={(e) =>
										updateDraft((c) => ({
											...c,
											grain: { ...c.grain, blendMode: e.target.value as BrushGrainBlendMode }
										}))
									}
									className="bg-surface border-border-subtle text-ink h-6.5 rounded border px-2 text-[11px] capitalize"
								>
									{GRAIN_BLENDS.map((m) => (
										<option key={m} value={m}>
											{m.replace('-', ' ')}
										</option>
									))}
								</select>
							</label>
							<label className="flex cursor-pointer items-center gap-2 pt-1 text-[11px]">
								<input
									id="bs-grain-inv-tex"
									name="invertTexture"
									type="checkbox"
									checked={Boolean(draft.grain.invertTexture)}
									onChange={(e) =>
										updateDraft((c) => ({
											...c,
											grain: { ...c.grain, invertTexture: e.target.checked }
										}))
									}
									className="accent-[var(--ds-accent)]"
								/>
								<span>{tr('Invert Texture Pattern (PS InvT)')}</span>
							</label>
							<label className="flex cursor-pointer items-center gap-2 pt-0.5 text-[11px]">
								<input
									id="bs-grain-inv"
									name="invertForTransparency"
									type="checkbox"
									checked={draft.grain.invertForTransparency}
									onChange={(e) =>
										updateDraft((c) => ({
											...c,
											grain: { ...c.grain, invertForTransparency: e.target.checked }
										}))
									}
									className="accent-[var(--ds-accent)]"
								/>
								<span>{tr('Invert for Transparency (SAI/Krita breakup)')}</span>
							</label>
						</div>
					)}

					{section === 'stabilize' && (
						<div className="space-y-3">
							<div className="grid grid-cols-2 gap-1.5">
								{(
									[
										{ id: 'off', label: 'Off' },
										{ id: 'weighted', label: 'Weighted Avg' },
										{ id: 'lazy-mouse', label: 'Lazy Mouse' },
										{ id: 'velocity-adaptive', label: 'Velocity Adaptive' }
									] as const
								).map((m) => (
									<button
										key={m.id}
										type="button"
										aria-pressed={draft.stabilization.mode === m.id}
										onClick={() =>
											updateDraft((c) => ({
												...c,
												stabilization: { ...c.stabilization, mode: m.id as BrushStabilizerMode }
											}))
										}
										className={`h-7 rounded border text-[11px] ${
											draft.stabilization.mode === m.id
												? 'bg-accent-soft text-accent-ink border-transparent font-medium'
												: 'bg-surface border-border-subtle text-ink-muted hover:text-ink'
										}`}
									>
										{m.label}
									</button>
								))}
							</div>
							<SliderRow
								id="bs-stab-str"
								label="Strength"
								value={draft.stabilization.strength}
								min={0}
								max={1}
								display={`${Math.round(draft.stabilization.strength * 100)}%`}
								onChange={(v) =>
									updateDraft((c) => ({
										...c,
										stabilization: { ...c.stabilization, strength: v }
									}))
								}
							/>
							{draft.stabilization.mode === 'lazy-mouse' && (
								<SliderRow
									id="bs-stab-lazy"
									label="Tether Radius"
									value={draft.stabilization.lazyRadius}
									min={4}
									max={160}
									step={1}
									display={`${Math.round(draft.stabilization.lazyRadius)}px`}
									onChange={(v) =>
										updateDraft((c) => ({
											...c,
											stabilization: { ...c.stabilization, lazyRadius: v }
										}))
									}
								/>
							)}
							<div className="border-border-subtle space-y-2.5 border-t pt-2.5">
								<div className="text-ink text-[11px] font-semibold">{tr('Start & End Taper')}</div>
								<SliderRow
									id="bs-taper-start"
									label="Start Length"
									value={draft.stabilization.taperStartLength}
									min={0}
									max={240}
									step={2}
									display={`${Math.round(draft.stabilization.taperStartLength)}px`}
									onChange={(v) =>
										updateDraft((c) => ({
											...c,
											stabilization: { ...c.stabilization, taperStartLength: v }
										}))
									}
								/>
								<SliderRow
									id="bs-taper-end"
									label="End Length"
									value={draft.stabilization.taperEndLength}
									min={0}
									max={240}
									step={2}
									display={`${Math.round(draft.stabilization.taperEndLength)}px`}
									onChange={(v) =>
										updateDraft((c) => ({
											...c,
											stabilization: { ...c.stabilization, taperEndLength: v }
										}))
									}
								/>
								<SliderRow
									id="bs-taper-min"
									label="Min Tip Size"
									value={draft.stabilization.taperMinSize}
									min={0}
									max={1}
									display={`${Math.round(draft.stabilization.taperMinSize * 100)}%`}
									onChange={(v) =>
										updateDraft((c) => ({
											...c,
											stabilization: { ...c.stabilization, taperMinSize: v }
										}))
									}
								/>
								<SliderRow
									id="bs-taper-op"
									label="Opacity Taper"
									value={draft.stabilization.taperOpacity}
									min={0}
									max={1}
									display={`${Math.round(draft.stabilization.taperOpacity * 100)}%`}
									onChange={(v) =>
										updateDraft((c) => ({
											...c,
											stabilization: { ...c.stabilization, taperOpacity: v }
										}))
									}
								/>
							</div>
						</div>
					)}

					{section === 'dynamics' && (
						<div className="space-y-3">
							<div className="flex items-center justify-between gap-2">
								<select
									id="bs-dyn-target"
									name="dynamicsTarget"
									value={dynTarget}
									onChange={(e) => setDynTarget(e.target.value as BrushOutputTarget)}
									className="bg-surface border-border-subtle text-ink h-7 flex-1 rounded border px-2 text-[11px] capitalize"
								>
									{OUTPUT_TARGETS.map((tgt) => (
										<option key={tgt} value={tgt}>
											{tr('Target:')} {tgt} ({(draft.dynamics[tgt] ?? []).length})
										</option>
									))}
								</select>
								<button
									type="button"
									onClick={() =>
										updateDraft((c) => ({
											...c,
											dynamics: {
												...c.dynamics,
												[dynTarget]: [
													...(c.dynamics[dynTarget] ?? []),
													{ sensor: 'pressure', amount: 0.8, curve: [...DEFAULT_LINEAR_CURVE] }
												]
											}
										}))
									}
									className="ds-btn ds-btn-secondary h-7 gap-1 px-2 text-[10.5px]"
								>
									<Plus className="h-3 w-3" aria-hidden="true" />
									<span>{tr('Add Sensor')}</span>
								</button>
							</div>

							{bindings.length === 0 && (
								<div className="text-ink-muted py-4 text-center text-[11px]">
									{tr('No sensors bound to `')}
									{dynTarget}`.
								</div>
							)}

							{bindings.map((b, idx) => (
								<div
									key={idx}
									className="bg-surface border-border-subtle space-y-2 rounded-lg border p-2.5"
								>
									<div className="flex items-center gap-2">
										<select
											id={`bs-dyn-sensor-${idx}`}
											name={`dynSensor${idx}`}
											value={b.sensor}
											onChange={(e) =>
												updateDraft((c) => ({
													...c,
													dynamics: {
														...c.dynamics,
														[dynTarget]: (c.dynamics[dynTarget] ?? []).map((x, i) =>
															i === idx ? { ...x, sensor: e.target.value as BrushSensorId } : x
														)
													}
												}))
											}
											className="bg-well border-border-subtle text-ink h-6 flex-1 rounded border px-1.5 text-[10.5px] capitalize"
										>
											{SENSORS.map((s) => (
												<option key={s} value={s}>
													{s}
												</option>
											))}
										</select>
										<label className="flex cursor-pointer items-center gap-1 text-[10.5px]">
											<input
												id={`bs-dyn-inv-${idx}`}
												name={`dynInv${idx}`}
												type="checkbox"
												checked={Boolean(b.invert)}
												onChange={(e) =>
													updateDraft((c) => ({
														...c,
														dynamics: {
															...c.dynamics,
															[dynTarget]: (c.dynamics[dynTarget] ?? []).map((x, i) =>
																i === idx ? { ...x, invert: e.target.checked } : x
															)
														}
													}))
												}
												className="accent-[var(--ds-accent)]"
											/>
											<span>{tr('Inv')}</span>
										</label>
										<button
											type="button"
											onClick={() =>
												updateDraft((c) => ({
													...c,
													dynamics: {
														...c.dynamics,
														[dynTarget]: (c.dynamics[dynTarget] ?? []).filter((_, i) => i !== idx)
													}
												}))
											}
											className="text-ink-muted hover:text-danger p-0.5"
										>
											<Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
										</button>
									</div>
									<SliderRow
										id={`bs-dyn-amt-${idx}`}
										label="Amount"
										value={b.amount}
										min={0}
										max={1}
										display={`${Math.round(b.amount * 100)}%`}
										onChange={(v) =>
											updateDraft((c) => ({
												...c,
												dynamics: {
													...c.dynamics,
													[dynTarget]: (c.dynamics[dynTarget] ?? []).map((x, i) =>
														i === idx ? { ...x, amount: v } : x
													)
												}
											}))
										}
									/>
									<MiniCurveEditor
										idPrefix={`${dynTarget}-${idx}`}
										points={b.curve}
										onChange={(curve) =>
											updateDraft((c) => ({
												...c,
												dynamics: {
													...c.dynamics,
													[dynTarget]: (c.dynamics[dynTarget] ?? []).map((x, i) =>
														i === idx ? { ...x, curve } : x
													)
												}
											}))
										}
									/>
								</div>
							))}
						</div>
					)}

					{section === 'color' && (
						<div className="space-y-3">
							<SliderRow
								id="bs-op"
								label="Opacity (Glaze)"
								value={draft.opacity}
								min={0.01}
								max={1}
								display={`${Math.round(draft.opacity * 100)}%`}
								onChange={(v) => updateDraft((c) => ({ ...c, opacity: v }))}
							/>
							<SliderRow
								id="bs-flow"
								label="Flow (Buildup)"
								value={draft.flow}
								min={0.01}
								max={1}
								display={`${Math.round(draft.flow * 100)}%`}
								onChange={(v) => updateDraft((c) => ({ ...c, flow: v }))}
							/>
							<SliderRow
								id="bs-wetedge"
								label="Wet Edges"
								value={draft.wetEdges}
								min={0}
								max={1}
								display={`${Math.round(draft.wetEdges * 100)}%`}
								onChange={(v) => updateDraft((c) => ({ ...c, wetEdges: v }))}
							/>
							<label className="flex cursor-pointer items-center gap-2 text-[11px]">
								<input
									id="bs-km"
									name="spectralBlend"
									type="checkbox"
									checked={draft.spectralBlend}
									onChange={(e) => updateDraft((c) => ({ ...c, spectralBlend: e.target.checked }))}
									className="accent-[var(--ds-accent)]"
								/>
								<span>{tr('Optical Kubelka-Munk Mixing (Blue + Yellow → Green)')}</span>
							</label>

							<div className="border-border-subtle space-y-2 border-t pt-2.5">
								<label className="flex cursor-pointer items-center gap-2 text-[11.5px] font-semibold">
									<input
										id="bs-wet-en"
										name="wetEnabled"
										type="checkbox"
										checked={draft.wet.enabled}
										onChange={(e) =>
											updateDraft((c) => ({ ...c, wet: { ...c.wet, enabled: e.target.checked } }))
										}
										className="accent-[var(--ds-accent)]"
									/>
									<span>{tr('Wet Color Smudge / Mixer')}</span>
								</label>
								{draft.wet.enabled && (
									<>
										<div className="space-y-1">
											<div className="text-ink-muted text-[10px] font-semibold tracking-wider uppercase">
												{tr('Oil Medium Preset')}
											</div>
											<div
												className="ds-segmented w-full"
												role="group"
												aria-label={tr('Oil medium')}
											>
												{(['lean', 'alla-prima', 'impasto', 'knife'] as const).map(
													(mid: OilMediumPresetId) => {
														const spec = OIL_MEDIUM_PRESETS[mid]
														return (
															<button
																key={mid}
																type="button"
																title={spec.title}
																onClick={() => {
																	updateDraft((c) => ({
																		...c,
																		opacity: spec.opacity,
																		flow: spec.flow,
																		wet: {
																			...c.wet,
																			enabled: true,
																			smudgeOnly: false,
																			load: spec.load,
																			wetness: spec.wetness,
																			persistence: spec.persistence,
																			mix: spec.mix,
																			depletion: spec.depletion,
																			multiBristle:
																				mid === 'impasto' || mid === 'knife'
																					? true
																					: (c.wet.multiBristle ?? true)
																		},
																		impasto: {
																			...c.impasto,
																			enabled: spec.body > 0.02,
																			depth: spec.body,
																			gloss: spec.gloss,
																			scrape: mid === 'knife'
																		},
																		grain: {
																			...c.grain,
																			depth: spec.grainDepth
																		}
																	}))
																}}
																className="ds-segmented-btn flex-1 text-[10.5px]"
															>
																{spec.short}
															</button>
														)
													}
												)}
											</div>
										</div>
										<SliderRow
											id="bs-wet-load"
											label="Load"
											value={draft.wet.load}
											min={0}
											max={1}
											display={
												draft.wet.load >= 0.995 ? '∞' : `${Math.round(draft.wet.load * 100)}%`
											}
											onChange={(v) => updateDraft((c) => ({ ...c, wet: { ...c.wet, load: v } }))}
										/>
										<SliderRow
											id="bs-wet-wet"
											label="Wetness"
											value={draft.wet.wetness}
											min={0}
											max={1}
											display={`${Math.round(draft.wet.wetness * 100)}%`}
											onChange={(v) =>
												updateDraft((c) => ({ ...c, wet: { ...c.wet, wetness: v } }))
											}
										/>
										<SliderRow
											id="bs-wet-pers"
											label="Persistence"
											value={draft.wet.persistence}
											min={0}
											max={1}
											display={`${Math.round(draft.wet.persistence * 100)}%`}
											onChange={(v) =>
												updateDraft((c) => ({ ...c, wet: { ...c.wet, persistence: v } }))
											}
										/>
										<SliderRow
											id="bs-wet-mix"
											label="Mix"
											value={draft.wet.mix}
											min={0}
											max={1}
											display={`${Math.round(draft.wet.mix * 100)}%`}
											onChange={(v) => updateDraft((c) => ({ ...c, wet: { ...c.wet, mix: v } }))}
										/>
										<SliderRow
											id="bs-wet-deplete"
											label="Dry-Tail Depletion"
											value={draft.wet.depletion ?? 0}
											min={0}
											max={1}
											display={`${Math.round((draft.wet.depletion ?? 0) * 100)}%`}
											onChange={(v) =>
												updateDraft((c) => ({ ...c, wet: { ...c.wet, depletion: v } }))
											}
										/>
										{draft.wet.multiBristle && (
											<SliderRow
												id="bs-wet-ribbon"
												label="Multi-Bristle Ribbon"
												value={draft.wet.ribbonStrength ?? 0.85}
												min={0}
												max={1}
												display={`${Math.round((draft.wet.ribbonStrength ?? 0.85) * 100)}%`}
												onChange={(v) =>
													updateDraft((c) => ({ ...c, wet: { ...c.wet, ribbonStrength: v } }))
												}
											/>
										)}
										<div className="grid grid-cols-2 gap-1.5 text-[10.5px]">
											<label className="flex cursor-pointer items-center gap-1.5">
												<input
													id="bs-wet-multibristle"
													name="multiBristle"
													type="checkbox"
													checked={Boolean(draft.wet.multiBristle)}
													onChange={(e) =>
														updateDraft((c) => ({
															...c,
															wet: { ...c.wet, multiBristle: e.target.checked }
														}))
													}
													className="accent-[var(--ds-accent)]"
												/>
												<span>{tr('16-Strand Bristles')}</span>
											</label>
											<label className="flex cursor-pointer items-center gap-1.5">
												<input
													id="bs-wet-clean"
													name="cleanBetweenStrokes"
													type="checkbox"
													checked={draft.wet.cleanBetweenStrokes}
													onChange={(e) =>
														updateDraft((c) => ({
															...c,
															wet: { ...c.wet, cleanBetweenStrokes: e.target.checked }
														}))
													}
													className="accent-[var(--ds-accent)]"
												/>
												<span>{tr('Clean Each Stroke')}</span>
											</label>
											<label className="flex cursor-pointer items-center gap-1.5">
												<input
													id="bs-wet-smudge"
													name="smudgeOnly"
													type="checkbox"
													checked={Boolean(draft.wet.smudgeOnly)}
													onChange={(e) =>
														updateDraft((c) => ({
															...c,
															wet: { ...c.wet, smudgeOnly: e.target.checked }
														}))
													}
													className="accent-[var(--ds-accent)]"
												/>
												<span>{tr('Smudge Only')}</span>
											</label>
											<label className="flex cursor-pointer items-center gap-1.5">
												<input
													id="bs-wet-all"
													name="sampleAllLayers"
													type="checkbox"
													checked={draft.wet.sampleAllLayers}
													onChange={(e) =>
														updateDraft((c) => ({
															...c,
															wet: { ...c.wet, sampleAllLayers: e.target.checked }
														}))
													}
													className="accent-[var(--ds-accent)]"
												/>
												<span>{tr('Sample All Layers')}</span>
											</label>
										</div>
									</>
								)}
							</div>

							<div className="border-border-subtle space-y-2 border-t pt-2.5">
								<label className="flex cursor-pointer items-center gap-2 text-[11.5px] font-semibold">
									<input
										id="bs-cd-en"
										name="colorDynEnabled"
										type="checkbox"
										checked={draft.colorDynamics.enabled}
										onChange={(e) =>
											updateDraft((c) => ({
												...c,
												colorDynamics: { ...c.colorDynamics, enabled: e.target.checked }
											}))
										}
										className="accent-[var(--ds-accent)]"
									/>
									<span>{tr('Color Dynamics')}</span>
								</label>
								{draft.colorDynamics.enabled && (
									<>
										<SliderRow
											id="bs-cd-fg"
											label="FG / BG Jitter"
											value={draft.colorDynamics.fgBgJitter}
											min={0}
											max={1}
											display={`${Math.round(draft.colorDynamics.fgBgJitter * 100)}%`}
											onChange={(v) =>
												updateDraft((c) => ({
													...c,
													colorDynamics: { ...c.colorDynamics, fgBgJitter: v }
												}))
											}
										/>
										<SliderRow
											id="bs-cd-h"
											label="Hue Jitter"
											value={draft.colorDynamics.hueJitter}
											min={0}
											max={0.5}
											display={`${Math.round(draft.colorDynamics.hueJitter * 360)}°`}
											onChange={(v) =>
												updateDraft((c) => ({
													...c,
													colorDynamics: { ...c.colorDynamics, hueJitter: v }
												}))
											}
										/>
										<SliderRow
											id="bs-cd-s"
											label="Sat Jitter"
											value={draft.colorDynamics.saturationJitter}
											min={0}
											max={1}
											display={`${Math.round(draft.colorDynamics.saturationJitter * 100)}%`}
											onChange={(v) =>
												updateDraft((c) => ({
													...c,
													colorDynamics: { ...c.colorDynamics, saturationJitter: v }
												}))
											}
										/>
										<SliderRow
											id="bs-cd-l"
											label="Lum Jitter"
											value={draft.colorDynamics.luminanceJitter}
											min={0}
											max={1}
											display={`${Math.round(draft.colorDynamics.luminanceJitter * 100)}%`}
											onChange={(v) =>
												updateDraft((c) => ({
													...c,
													colorDynamics: { ...c.colorDynamics, luminanceJitter: v }
												}))
											}
										/>
										<label className="flex cursor-pointer items-center gap-1.5 text-[10.5px]">
											<input
												id="bs-cd-pertip"
												name="applyPerTip"
												type="checkbox"
												checked={draft.colorDynamics.applyPerTip}
												onChange={(e) =>
													updateDraft((c) => ({
														...c,
														colorDynamics: { ...c.colorDynamics, applyPerTip: e.target.checked }
													}))
												}
												className="accent-[var(--ds-accent)]"
											/>
											<span>{tr('Apply Per Tip')}</span>
										</label>
									</>
								)}
							</div>
						</div>
					)}

					{section === 'impasto' && (
						<div className="space-y-3">
							<label className="flex cursor-pointer items-center gap-2 text-[12px] font-medium">
								<input
									id="bs-imp-en"
									name="impastoEnabled"
									type="checkbox"
									checked={draft.impasto.enabled}
									onChange={(e) =>
										updateDraft((c) => ({
											...c,
											impasto: { ...c.impasto, enabled: e.target.checked }
										}))
									}
									className="accent-[var(--ds-accent)]"
								/>
								<span>{tr('Enable 3D Impasto Height Channel')}</span>
							</label>
							<SliderRow
								id="bs-imp-depth"
								label="Thickness"
								value={draft.impasto.depth}
								min={0}
								max={1}
								display={`${Math.round(draft.impasto.depth * 100)}%`}
								onChange={(v) =>
									updateDraft((c) => ({ ...c, impasto: { ...c.impasto, depth: v } }))
								}
							/>
							<SliderRow
								id="bs-imp-ridge"
								label="Ridge Sharpness"
								value={draft.impasto.ridgeSharpness}
								min={0}
								max={1}
								display={`${Math.round(draft.impasto.ridgeSharpness * 100)}%`}
								onChange={(v) =>
									updateDraft((c) => ({ ...c, impasto: { ...c.impasto, ridgeSharpness: v } }))
								}
							/>
							<SliderRow
								id="bs-imp-gloss"
								label="Oil Gloss"
								value={draft.impasto.gloss}
								min={0}
								max={1}
								display={`${Math.round(draft.impasto.gloss * 100)}%`}
								onChange={(v) =>
									updateDraft((c) => ({ ...c, impasto: { ...c.impasto, gloss: v } }))
								}
							/>
							<label className="flex cursor-pointer items-center gap-2 text-[11px]">
								<input
									id="bs-imp-scrape"
									name="impastoScrape"
									type="checkbox"
									checked={draft.impasto.scrape}
									onChange={(e) =>
										updateDraft((c) => ({
											...c,
											impasto: { ...c.impasto, scrape: e.target.checked }
										}))
									}
									className="accent-[var(--ds-accent)]"
								/>
								<span>{tr('Palette Knife Scrape Mode')}</span>
							</label>
						</div>
					)}

					{section === 'calibration' && (
						<div className="space-y-3">
							<div className="flex items-center justify-between gap-2">
								<span className="text-ink text-[11.5px] font-semibold">
									{tr('Wacom / Stylus Feel')}
								</span>
								<button
									type="button"
									aria-pressed={calibratingStroke}
									onClick={() => {
										if (!showScratchpad) setShowScratchpad(true)
										calSamplesRef.current = []
										setCalibratingStroke((v) => !v)
									}}
									title={tr(
										'Draw one smooth light-to-firm stroke on the Scratchpad to auto-fit your tablet pressure curve'
									)}
									className={`h-6 rounded border px-2 text-[10.5px] font-medium transition-colors ${
										calibratingStroke
											? 'bg-accent border-transparent text-white'
											: 'border-border-subtle bg-surface hover:bg-hover text-ink'
									}`}
								>
									{calibratingStroke ? tr('Drawing… Lift to Fit') : tr('Auto-Calibrate Stroke')}
								</button>
							</div>

							{/* 4 Quick Wacom Feel Presets */}
							<div
								className="grid grid-cols-2 gap-1"
								role="group"
								aria-label={tr('Stylus feel presets')}
							>
								{(
									Object.entries(STYLUS_FEEL_PRESETS) as Array<
										[
											Exclude<StylusFeelPresetId, 'custom'>,
											(typeof STYLUS_FEEL_PRESETS)['painterly']
										]
									>
								).map(([id, preset]) => (
									<button
										key={id}
										type="button"
										aria-pressed={(calibration.feelPreset ?? 'painterly') === id}
										onClick={() =>
											setCalibration({
												curve: preset.curve.map((p) => ({ ...p })),
												deadZone: preset.deadZone,
												pressureGain: preset.pressureGain,
												feelPreset: id,
												calibrationVersion: STYLUS_CALIBRATION_VERSION
											})
										}
										className={`h-7 rounded border px-2 text-[10.5px] transition-colors ${
											(calibration.feelPreset ?? 'painterly') === id
												? 'bg-accent-soft text-accent-ink border-transparent font-semibold'
												: 'bg-surface border-border-subtle text-ink-muted hover:text-ink'
										}`}
									>
										{tr(preset.label)}
									</button>
								))}
							</div>

							{/* Live Wacom Force Gauge */}
							<div className="bg-well border-border-subtle space-y-1.5 rounded-lg border p-2.5 text-[10.5px]">
								<div className="flex items-center justify-between">
									<span className="text-ink-muted font-medium">{tr('Live Force')}</span>
									<span className="font-mono-num text-ink">
										Raw {Math.round(liveForce.raw * 100)}
										{tr('% → Out')} {Math.round(liveForce.mapped * 100)}
										{tr('% (Peak')} {Math.round(liveForce.peak * 100)}%)
									</span>
								</div>
								<div className="bg-surface relative h-2 w-full overflow-hidden rounded-full">
									<div
										className="bg-ink-muted/35 absolute inset-y-0 left-0 transition-[width] duration-75"
										style={{ width: `${Math.round(liveForce.raw * 100)}%` }}
									/>
									<div
										className="bg-accent absolute inset-y-0 left-0 transition-[width] duration-75"
										style={{ width: `${Math.round(liveForce.mapped * 100)}%` }}
									/>
								</div>
							</div>

							<MiniCurveEditor
								idPrefix="global-stylus"
								points={calibration.curve}
								onChange={(curve) =>
									setCalibration({
										curve,
										feelPreset: 'custom',
										calibrationVersion: STYLUS_CALIBRATION_VERSION
									})
								}
							/>
							<SliderRow
								id="bs-cal-gain"
								label="Sensitivity Gain"
								value={calibration.pressureGain ?? 1}
								min={0.6}
								max={1.8}
								step={0.02}
								display={`${(calibration.pressureGain ?? 1).toFixed(2)}×`}
								onChange={(v) => setCalibration({ pressureGain: v, feelPreset: 'custom' })}
							/>
							<SliderRow
								id="bs-cal-dz"
								label="Dead Zone"
								value={calibration.deadZone}
								min={0}
								max={0.15}
								step={0.002}
								display={`${(calibration.deadZone * 100).toFixed(1)}%`}
								onChange={(v) => setCalibration({ deadZone: v, feelPreset: 'custom' })}
							/>
							<SliderRow
								id="bs-cal-tilt"
								label="Tilt Sensitivity"
								value={calibration.tiltSensitivity}
								min={0.25}
								max={2}
								display={`${calibration.tiltSensitivity.toFixed(2)}×`}
								onChange={(v) => setCalibration({ tiltSensitivity: v })}
							/>
							<div className="border-border-subtle border-t pt-2.5">
								<label className="flex cursor-pointer items-center gap-2 text-[11px]">
									<input
										id="bs-same-eraser"
										name="sameBrushEraser"
										type="checkbox"
										checked={sameBrushEraser}
										onChange={(e) => setSameBrushEraser(e.target.checked)}
										className="accent-[var(--ds-accent)]"
									/>
									<span>{tr('Same-Brush Eraser on E (preserve tip & grain)')}</span>
								</label>
							</div>
						</div>
					)}
				</div>

				{/* Collapsible Live GPU Scratchpad */}
				{showScratchpad && (
					<div className="border-border-subtle bg-well/30 flex flex-col gap-2 border-l p-3">
						<div className="flex items-center justify-between">
							<span className="text-ink text-[11px] font-semibold">
								{calibratingStroke ? tr('Draw Light → Firm') : tr('Live Scratchpad')}
							</span>
							<div className="flex items-center gap-1">
								<div className="ds-segmented">
									{(['paper', 'dark', 'checker'] as const).map((bg) => (
										<button
											key={bg}
											type="button"
											aria-pressed={scratchBg === bg}
											onClick={() => setScratchBg(bg)}
											className="ds-segmented-btn h-5 px-1.5 text-[9.5px] capitalize"
										>
											{bg}
										</button>
									))}
								</div>
								{wc.enabled && wc.liveDiffusion > 0.01 && (
									<button
										type="button"
										onClick={() => scratchEngineRef.current?.bakeWetPaperNow()}
										className="text-ink-muted hover:text-ink border-border-subtle bg-surface rounded border px-1.5 py-0.5 text-[10px]"
									>
										{tr('Dry')}
									</button>
								)}
								<button
									type="button"
									onClick={() => {
										scratchEngineRef.current?.clear()
										setLiveForce({ raw: 0, mapped: 0, peak: 0 })
									}}
									className="text-ink-muted hover:text-ink border-border-subtle bg-surface rounded border px-1.5 py-0.5 text-[10px]"
								>
									{tr('Clear')}
								</button>
							</div>
						</div>

						<canvas
							ref={scratchCanvasRef}
							width={340}
							height={290}
							aria-label={tr('Brush Studio live scratchpad canvas')}
							onPointerDown={onScratchDown}
							onPointerMove={onScratchMove}
							onPointerUp={onScratchUp}
							onPointerCancel={onScratchUp}
							className={`${bgClass} border-border-subtle h-[290px] w-full cursor-crosshair touch-none rounded-lg border`}
						/>

						<div className="flex items-center justify-between gap-1.5">
							<div className="flex items-center gap-1.5">
								{SCRATCH_COLORS.map((hex) => (
									<button
										key={hex}
										type="button"
										onClick={() => setScratchColor(hex)}
										title={hex}
										className={`h-5 w-5 rounded-full border transition-transform ${
											scratchColor.toLowerCase() === hex
												? 'border-border-strong ring-border-strong scale-110 ring-1'
												: 'border-border-strong'
										}`}
										style={{ background: hex }}
									/>
								))}
							</div>
							<span className="font-mono-num text-ink-muted text-[9.5px]">
								{Math.round(liveForce.mapped * 100)}%
							</span>
						</div>
					</div>
				)}
			</div>
		</div>
	)
}
