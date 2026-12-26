// Imperative GPU Brush Session Bridge for ImageLab Viewport
// -----------------------------------------------------------
// Description: Connects GpuBrushEngine + StrokeInputStream + VectorBrushStroke
// recording + Lazy Mouse tether HUD + 3D Impasto RNM normal bake cleanly into
// Viewport pointer handlers with zero React DOM overhead mid-stroke.

import type { CanvasWrapMode, Layer, SymmetryMode } from '../types'
import { useBrushLibraryStore } from './brushLibraryStore'
import { type BrushPreset, type VectorBrushNode, type VectorBrushStroke } from './brushTypes'
import { GpuBrushEngine } from './gpuBrushEngine'
import { pointerEventToRawSample, StrokeInputStream } from './strokeInput'
import {
	buildDabsFromVectorStroke,
	createVectorBrushStroke,
	eraseVectorStrokeToIntersection,
	pinchVectorStrokeWidth
} from './vectorStrokeEngine'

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

	const engine = getSharedGpuBrushEngine(opts.layer.width, opts.layer.height)
	await engine.preloadPresetAssets(preset)

	const isSampleAllWet =
		!opts.layer.srcDataUrl &&
		Boolean(opts.flattenedUnderlayCanvas) &&
		preset.wet.enabled &&
		preset.wet.sampleAllLayers
	const colorKey = opts.layer.srcDataUrl ? `${opts.layer.id}\0${opts.layer.srcDataUrl}` : null
	if (isSampleAllWet && opts.flattenedUnderlayCanvas) {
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
	const sample = pointerEventToRawSample(opts.lx, opts.ly, opts.event, lib.calibration)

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
		tiltSensitivity: lib.calibration.tiltSensitivity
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
	const sample = pointerEventToRawSample(opts.lx, opts.ly, opts.event, lib.calibration)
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
		label: sess.isErase
			? 'Erase Stroke'
			: sess.preset.impasto.enabled
				? `Impasto · ${sess.preset.name}`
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
