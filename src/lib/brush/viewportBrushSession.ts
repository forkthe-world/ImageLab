// Imperative GPU Brush Session Bridge for ImageLab Viewport
// -----------------------------------------------------------
// Description: Connects GpuBrushEngine + StrokeInputStream + VectorBrushStroke
// recording + Lazy Mouse tether HUD + 3D Impasto RNM normal bake cleanly into
// Viewport pointer handlers with zero React DOM overhead mid-stroke.

import type { CanvasWrapMode, Layer, SymmetryMode } from '../types'
import { useBrushLibraryStore } from './brushLibraryStore'
import {
	type BrushPreset,
	type DocumentPaperSubstrate,
	type VectorBrushNode,
	type VectorBrushStroke
} from './brushTypes'
import { GpuBrushEngine } from './gpuBrushEngine'
import { pointerEventToRawSample, StrokeInputStream } from './strokeInput'
import {
	buildDabsFromVectorStroke,
	createVectorBrushStroke,
	eraseVectorStrokeToIntersection,
	pinchVectorStrokeWidth
} from './vectorStrokeEngine'
import type { WetPaperStatus } from './wetPaperSim'

export interface ActiveGpuBrushSession {
	engine: GpuBrushEngine
	stream: StrokeInputStream
	layerId: string
	preset: BrushPreset
	isErase: boolean
	isVectorInk: boolean
	color: string
	bgColor: string
	recordedNodes: VectorBrushNode[]
	strokeSeed: number
}

let sharedEngine: GpuBrushEngine | null = null
let activeSession: ActiveGpuBrushSession | null = null
let lastLoadedColorKey: string | null = null
let lastLoadedImpastoKey: string | null = null

// Tier-2 Live Wet-Paper Simulation Ticker & HUD Subscriptions
export interface ViewportWetPaperStatus extends WetPaperStatus {
	layerId: string | null
}

let wetSimLayerId: string | null = null
let wetSimRafId: number | null = null
let wetSimLastTs = 0
let wetSimHandlers: {
	onFrame: (layerId: string, canvas: HTMLCanvasElement) => void
	onSettled: (layerId: string, srcDataUrl: string, cleanCanvas: HTMLCanvasElement | null) => void
} | null = null
const wetStatusListeners = new Set<(st: ViewportWetPaperStatus) => void>()

function emitWetStatus(): void {
	const st = getViewportWetPaperStatus()
	for (const cb of wetStatusListeners) cb(st)
}

export function getViewportWetPaperStatus(): ViewportWetPaperStatus {
	const raw = sharedEngine?.getWetPaperStatus() ?? {
		active: false,
		wetnessPct: 0,
		paused: false,
		keepWet: false,
		showWaterSheen: true
	}
	return { ...raw, layerId: raw.active ? wetSimLayerId : null }
}

export function subscribeViewportWetPaperStatus(
	cb: (st: ViewportWetPaperStatus) => void
): () => void {
	wetStatusListeners.add(cb)
	cb(getViewportWetPaperStatus())
	return () => {
		wetStatusListeners.delete(cb)
	}
}

export function registerViewportWetPaperHandlers(
	handlers: {
		onFrame: (layerId: string, canvas: HTMLCanvasElement) => void
		onSettled: (layerId: string, srcDataUrl: string, cleanCanvas: HTMLCanvasElement | null) => void
	} | null
): void {
	wetSimHandlers = handlers
}

function stopWetSimTicker(): void {
	if (wetSimRafId !== null && typeof window !== 'undefined') {
		window.cancelAnimationFrame(wetSimRafId)
		wetSimRafId = null
	}
}

function startWetSimTicker(layerId: string): void {
	wetSimLayerId = layerId
	if (wetSimRafId !== null || typeof window === 'undefined') {
		emitWetStatus()
		return
	}
	wetSimLastTs = performance.now()
	const tick = (now: number) => {
		wetSimRafId = null
		if (!sharedEngine || !sharedEngine.isWetSimActive() || !wetSimLayerId) {
			wetSimLayerId = null
			emitWetStatus()
			return
		}
		// Never auto-settle or mutate FBOs mid-stroke while user is actively painting into the wet puddle
		if (activeSession) {
			wetSimLastTs = now
			wetSimRafId = window.requestAnimationFrame(tick)
			return
		}
		const dtSec = Math.max(0.004, Math.min(0.05, (now - wetSimLastTs) / 1000))
		wetSimLastTs = now
		const res = sharedEngine.stepWetPaper(dtSec)
		if (res === 'settled') {
			const lid = wetSimLayerId
			wetSimLayerId = null
			const clean = sharedEngine.getLastCleanCanvas()
			const srcDataUrl = sharedEngine.exportColorDataUrl()
			lastLoadedColorKey = `${lid}\0${srcDataUrl}`
			wetSimHandlers?.onSettled(lid, srcDataUrl, clean)
			emitWetStatus()
			return
		}
		wetSimHandlers?.onFrame(wetSimLayerId, sharedEngine.canvas)
		emitWetStatus()
		wetSimRafId = window.requestAnimationFrame(tick)
	}
	emitWetStatus()
	wetSimRafId = window.requestAnimationFrame(tick)
}

export function dryActiveWetPaperNow(): boolean {
	stopWetSimTicker()
	if (!sharedEngine || !sharedEngine.isWetSimActive() || !wetSimLayerId) {
		wetSimLayerId = null
		emitWetStatus()
		return false
	}
	const lid = wetSimLayerId
	wetSimLayerId = null
	const clean = sharedEngine.bakeWetPaperNow()
	const srcDataUrl = sharedEngine.exportColorDataUrl()
	lastLoadedColorKey = `${lid}\0${srcDataUrl}`
	wetSimHandlers?.onSettled(lid, srcDataUrl, clean)
	emitWetStatus()
	return true
}

export function reWetActiveLayerPaper(
	layerId: string,
	amount = 0.42,
	paperSubstrate?: DocumentPaperSubstrate
): void {
	if (!sharedEngine) return
	sharedEngine.reWetPaper(amount, paperSubstrate)
	startWetSimTicker(layerId)
}

export function setViewportWetPaperPaused(paused: boolean): void {
	sharedEngine?.setWetPaperPaused(paused)
	emitWetStatus()
}

export function setViewportWetPaperKeepWet(keepWet: boolean): void {
	sharedEngine?.setWetPaperKeepWet(keepWet)
	emitWetStatus()
}

export function setViewportWetPaperShowSheen(show: boolean): void {
	if (!sharedEngine) return
	sharedEngine.setWetPaperShowSheen(show)
	if (sharedEngine.isWetSimActive() && wetSimLayerId) {
		wetSimHandlers?.onFrame(wetSimLayerId, sharedEngine.canvas)
	}
	emitWetStatus()
}

export function getActiveWetSimCanvas(): HTMLCanvasElement | null {
	return sharedEngine?.isWetSimActive() ? sharedEngine.canvas : null
}

export function getSharedGpuBrushEngine(width = 1024, height = 1024): GpuBrushEngine {
	if (!sharedEngine) {
		sharedEngine = new GpuBrushEngine(width, height)
		lastLoadedColorKey = null
		lastLoadedImpastoKey = null
	} else {
		const prev = sharedEngine.getSize()
		sharedEngine.resize(width, height)
		if (
			prev.width !== Math.max(16, Math.round(width)) ||
			prev.height !== Math.max(16, Math.round(height))
		) {
			lastLoadedColorKey = null
			lastLoadedImpastoKey = null
		}
	}
	return sharedEngine
}

export function getActiveBrushTether(): {
	fromX: number
	fromY: number
	toX: number
	toY: number
	layerId: string
} | null {
	if (!activeSession || !activeSession.stream.activeTether) return null
	return {
		...activeSession.stream.activeTether,
		layerId: activeSession.layerId
	}
}

export async function beginViewportGpuBrushStroke(opts: {
	layer: Layer
	lx: number
	ly: number
	event: {
		pressure?: number
		buttons?: number
		tiltX?: number
		tiltY?: number
		twist?: number
		pointerType?: string
		timeStamp?: number
	}
	color: string
	bgColor: string
	overrideSize: number
	overrideOpacity: number
	overrideFlow: number
	isErase: boolean
	symmetry: SymmetryMode
	wrapMode: CanvasWrapMode
	selectionMaskCanvas: HTMLCanvasElement | null
	flattenedUnderlayCanvas?: HTMLCanvasElement | null
	paperSubstrate?: DocumentPaperSubstrate
}): Promise<HTMLCanvasElement | null> {
	const lib = useBrushLibraryStore.getState()
	const preset = lib.getEffectiveBrushForTool(opts.isErase && !lib.quickEraseHeld)
	const effectiveErase = opts.isErase || lib.quickEraseHeld
	const isVectorInk = Boolean(opts.layer.vectorBrushStrokes)

	// Dedicated Vector Brush Layer post-stroke modes (Pinch Width / Intersection Overshoot Eraser)
	if (isVectorInk && opts.layer.vectorBrushStrokes) {
		if (effectiveErase && lib.vectorStrokeMode === 'erase-intersect') {
			return null
		}
	}

	// If a different layer still has live wet diffusion running, settle & dry it cleanly before switching layers
	if (wetSimLayerId && wetSimLayerId !== opts.layer.id) {
		dryActiveWetPaperNow()
	}

	const engine = getSharedGpuBrushEngine(opts.layer.width, opts.layer.height)
	await engine.preloadPresetAssets(preset)

	const isSampleAllWet =
		!opts.layer.srcDataUrl &&
		Boolean(opts.flattenedUnderlayCanvas) &&
		preset.wet.enabled &&
		preset.wet.sampleAllLayers
	const keepLiveWetBuffer = Boolean(wetSimLayerId === opts.layer.id && engine.isWetSimActive())
	const colorKey = opts.layer.srcDataUrl ? `${opts.layer.id}\0${opts.layer.srcDataUrl}` : null
	if (keepLiveWetBuffer) {
		// Painting wet-into-wet on the same active damp layer: keep workFbo + live wet buffer intact!
	} else if (isSampleAllWet && opts.flattenedUnderlayCanvas) {
		engine.clear()
		engine.loadPickupSource(opts.flattenedUnderlayCanvas)
		lastLoadedColorKey = null
		lastLoadedImpastoKey = null
	} else if (opts.layer.srcDataUrl) {
		// Reuse workFbo directly across consecutive strokes on the same unchanged layer (0ms pointerdown).
		if (colorKey !== lastLoadedColorKey) {
			await engine.loadColorDataUrl(opts.layer.srcDataUrl)
			lastLoadedColorKey = colorKey
			lastLoadedImpastoKey = null
		}
	} else {
		engine.clear()
		lastLoadedColorKey = null
		lastLoadedImpastoKey = null
	}

	if (opts.layer.impastoHeightDataUrl && preset.impasto.enabled) {
		const impKey = `${opts.layer.id}\0${opts.layer.impastoHeightDataUrl}`
		if (impKey !== lastLoadedImpastoKey) {
			await engine.loadImpastoDataUrl(opts.layer.impastoHeightDataUrl)
			lastLoadedImpastoKey = impKey
		}
	} else if (!opts.layer.impastoHeightDataUrl && engine.hasImpasto()) {
		engine.resetImpasto()
		lastLoadedImpastoKey = null
	}

	engine.attachSelectionMask(opts.selectionMaskCanvas)

	const seed = Math.floor(Math.random() * 100000)
	const stream = new StrokeInputStream(preset.stabilization, seed)
	const sample = pointerEventToRawSample(opts.lx, opts.ly, opts.event, lib.calibration, true)

	engine.beginStroke({
		preset,
		color: opts.color,
		bgColor: opts.bgColor,
		overrideSize: opts.overrideSize,
		overrideOpacity: opts.overrideOpacity,
		overrideFlow: opts.overrideFlow,
		erase: effectiveErase,
		alphaLock: effectiveErase ? false : opts.layer.alphaLock,
		symmetry: opts.symmetry,
		wrapMode: opts.wrapMode,
		strokeSeed: seed,
		hasSelection: Boolean(opts.selectionMaskCanvas),
		tiltSensitivity: lib.calibration.tiltSensitivity,
		paperSubstrate: opts.paperSubstrate
	})

	const firstDabs = stream.begin(
		sample,
		opts.overrideSize,
		preset.tip.spacing,
		Boolean(preset.tip.followStroke)
	)
	engine.stampDabs(firstDabs)

	activeSession = {
		engine,
		stream,
		layerId: opts.layer.id,
		preset,
		isErase: effectiveErase,
		isVectorInk,
		color: opts.color,
		bgColor: opts.bgColor,
		recordedNodes: isVectorInk
			? [
					{
						x: opts.lx,
						y: opts.ly,
						pressure: sample.pressure,
						tiltX: sample.tiltX,
						tiltY: sample.tiltY,
						barrel: sample.barrel,
						widthScale: 1
					}
				]
			: [],
		strokeSeed: seed
	}

	return engine.canvas
}

export function moveViewportGpuBrushStroke(opts: {
	lx: number
	ly: number
	event: {
		pressure?: number
		buttons?: number
		tiltX?: number
		tiltY?: number
		twist?: number
		pointerType?: string
		timeStamp?: number
	}
	overrideSize: number
}): boolean {
	if (!activeSession) return false
	const lib = useBrushLibraryStore.getState()
	const sample = pointerEventToRawSample(opts.lx, opts.ly, opts.event, lib.calibration, true)
	const dabs = activeSession.stream.push(
		sample,
		opts.overrideSize,
		activeSession.preset.tip.spacing
	)
	if (dabs.length > 0) {
		// Defer full-canvas stroke composite/present until Viewport's rAF flush runs once per frame.
		activeSession.engine.stampDabs(dabs, true)
	}
	if (activeSession.isVectorInk) {
		const last = activeSession.recordedNodes[activeSession.recordedNodes.length - 1]
		if (!last || Math.hypot(opts.lx - last.x, opts.ly - last.y) >= 1.5) {
			activeSession.recordedNodes.push({
				x: opts.lx,
				y: opts.ly,
				pressure: sample.pressure,
				tiltX: sample.tiltX,
				tiltY: sample.tiltY,
				barrel: sample.barrel,
				widthScale: 1
			})
		}
	}
	return dabs.length > 0
}

export function flushViewportGpuBrushFrame(): void {
	if (!activeSession) return
	activeSession.engine.flushStrokeFrame()
}

export interface FinishedGpuBrushStroke {
	layerId: string
	srcDataUrl: string
	cleanCanvas?: HTMLCanvasElement
	impastoHeightDataUrl?: string
	impastoNormalDataUrl?: string
	impastoNormalCanvas?: HTMLCanvasElement
	newVectorStroke?: VectorBrushStroke
	isWetSimActive?: boolean
	wetCanvas?: HTMLCanvasElement
	label: string
}

export function endViewportGpuBrushStroke(overrideSize: number): FinishedGpuBrushStroke | null {
	const sess = activeSession
	if (!sess) return null
	activeSession = null

	const tailDabs = sess.stream.finish(overrideSize, sess.preset.tip.spacing)
	if (tailDabs.length > 0) sess.engine.stampDabs(tailDabs, true)
	sess.engine.endStroke()
	sess.engine.attachSelectionMask(null)

	const isWetSimActive = sess.engine.isWetSimActive()
	if (isWetSimActive) {
		startWetSimTicker(sess.layerId)
	}

	const cleanCanvas = sess.engine.getLastCleanCanvas() ?? undefined
	const srcDataUrl = sess.engine.exportColorDataUrl()
	lastLoadedColorKey = `${sess.layerId}\0${srcDataUrl}`
	const impastoHeightDataUrl =
		sess.preset.impasto.enabled && sess.engine.hasImpasto()
			? (sess.engine.exportImpastoHeightDataUrl() ?? undefined)
			: undefined
	if (impastoHeightDataUrl) {
		lastLoadedImpastoKey = `${sess.layerId}\0${impastoHeightDataUrl}`
	}
	const impastoNormalDataUrl = impastoHeightDataUrl
		? (sess.engine.bakeImpastoCombinedNormalDataUrl(
				3.8 + sess.preset.impasto.ridgeSharpness * 2.2
			) ?? undefined)
		: undefined
	const impastoNormalCanvas = impastoNormalDataUrl
		? (sess.engine.getLastImpastoNormalCanvas() ?? undefined)
		: undefined

	const newVectorStroke = sess.isVectorInk
		? createVectorBrushStroke(sess.recordedNodes, sess.color, sess.preset, {
				bgColor: sess.bgColor,
				erase: sess.isErase,
				seed: sess.strokeSeed
			})
		: undefined

	return {
		layerId: sess.layerId,
		srcDataUrl,
		cleanCanvas,
		impastoHeightDataUrl,
		impastoNormalDataUrl,
		impastoNormalCanvas,
		newVectorStroke,
		isWetSimActive,
		wetCanvas: isWetSimActive ? sess.engine.canvas : undefined,
		label: sess.isErase
			? 'Erase Stroke'
			: sess.preset.impasto.enabled
				? `Impasto · ${sess.preset.name}`
				: sess.preset.watercolor?.enabled
					? `Watercolor · ${sess.preset.name}`
					: sess.preset.wet.enabled
						? `Wet Mix · ${sess.preset.name}`
						: sess.preset.name
	}
}

export function applyVectorOvershootEraseToLayer(
	layer: Layer,
	lx: number,
	ly: number,
	tolerance = 14
): { nextStrokes: VectorBrushStroke[]; srcDataUrl: string } | null {
	if (!layer.vectorBrushStrokes) return null
	const nextStrokes = eraseVectorStrokeToIntersection(layer.vectorBrushStrokes, lx, ly, tolerance)
	if (nextStrokes === layer.vectorBrushStrokes) return null
	const eng = getSharedGpuBrushEngine(layer.width, layer.height)
	eng.replayVectorStrokes(nextStrokes, buildDabsFromVectorStroke)
	lastLoadedColorKey = null
	lastLoadedImpastoKey = null
	return { nextStrokes, srcDataUrl: eng.exportColorDataUrl() }
}

export function applyVectorPinchWidthToLayer(
	layer: Layer,
	lx: number,
	ly: number,
	radius: number,
	delta: number
): { nextStrokes: VectorBrushStroke[]; srcDataUrl: string } | null {
	if (!layer.vectorBrushStrokes) return null
	const nextStrokes = pinchVectorStrokeWidth(layer.vectorBrushStrokes, lx, ly, radius, delta)
	const eng = getSharedGpuBrushEngine(layer.width, layer.height)
	eng.replayVectorStrokes(nextStrokes, buildDabsFromVectorStroke)
	lastLoadedColorKey = null
	lastLoadedImpastoKey = null
	return { nextStrokes, srcDataUrl: eng.exportColorDataUrl() }
}

export function replayVectorBrushLayerToDataUrl(layer: Layer): string | null {
	if (!layer.vectorBrushStrokes) return null
	const eng = getSharedGpuBrushEngine(layer.width, layer.height)
	eng.replayVectorStrokes(layer.vectorBrushStrokes, buildDabsFromVectorStroke)
	lastLoadedColorKey = null
	lastLoadedImpastoKey = null
	return eng.exportColorDataUrl()
}
