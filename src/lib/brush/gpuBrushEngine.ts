// WebGL2 GPU Brush Engine (with Automatic Canvas2D Fallback)
// ----------------------------------------------------------
// Description: Imperative zero-lag GPU brush rasterizer driving ImageLab's live
// Compose canvas, Brush Studio Scratchpad, Wet Color Smudge / Mixer, Kubelka-Munk
// optical pigment mixing, 3D Impasto heightmaps, Dual Brush, Texturized/Moving Grain,
// Multi-Tip cycling, Ribbon stretching, Symmetry, and Seamless Wrapping.

import { evaluatePigmentMix } from '../blendModes'
import { computeSymmetryPoints, computeWrappedDabPoints } from '../brushGeometry'
import { evaluateDabParameters, hashRand01 } from './brushCurves'
import {
	BRUSH_DAB_FRAG,
	BRUSH_DAB_VERT,
	BRUSH_IMPASTO_DAB_FRAG,
	BRUSH_QUAD_VERT,
	BRUSH_STROKE_COMPOSITE_FRAG,
	IMPASTO_FLAT_SHEEN_FRAG,
	IMPASTO_NORMAL_COMBINE_FRAG
} from './brushShaders'
import { getGrainCanvas, getProceduralTipCanvas, loadBitmapAssetCanvas } from './brushTextures'
import {
	type BrushDualBlendMode,
	type BrushGrainBlendMode,
	type BrushPreset,
	type BrushWatercolorSettings,
	DEFAULT_BRUSH_WATERCOLOR,
	DEFAULT_DOCUMENT_PAPER_SUBSTRATE,
	type DocumentPaperSubstrate,
	type InterpolatedDab,
	PAPER_SUBSTRATE_LIST,
	type VectorBrushStroke
} from './brushTypes'
import { WetPaperSim, type WetPaperStatus, type WetPaperStepParams } from './wetPaperSim'
import type { CanvasWrapMode, SymmetryMode } from '../types'

function parseHexRgb(hex: string): [number, number, number] {
	const raw = hex.trim().replace(/^#/, '')
	if (raw.length === 3 && /^[0-9a-fA-F]{3}$/.test(raw)) {
		return [
			Number.parseInt(raw[0]! + raw[0]!, 16) / 255,
			Number.parseInt(raw[1]! + raw[1]!, 16) / 255,
			Number.parseInt(raw[2]! + raw[2]!, 16) / 255
		]
	}
	if (raw.length >= 6 && /^[0-9a-fA-F]{6}/.test(raw)) {
		return [
			Number.parseInt(raw.slice(0, 2), 16) / 255,
			Number.parseInt(raw.slice(2, 4), 16) / 255,
			Number.parseInt(raw.slice(4, 6), 16) / 255
		]
	}
	return [0, 0, 0]
}

function rgbToHex(r: number, g: number, b: number): string {
	const ch = (v: number) =>
		Math.max(0, Math.min(255, Math.round(v * 255)))
			.toString(16)
			.padStart(2, '0')
	return `#${ch(r)}${ch(g)}${ch(b)}`
}

/** Shifts an RGB triplet `[0..1]` by fractional H/S/L deltas for Color Dynamics. */
export function shiftRgbHsl(
	rgb: [number, number, number],
	dh: number,
	ds: number,
	dl: number
): [number, number, number] {
	if (Math.abs(dh) < 1e-4 && Math.abs(ds) < 1e-4 && Math.abs(dl) < 1e-4) return rgb
	const [r, g, b] = rgb
	const mx = Math.max(r, g, b)
	const mn = Math.min(r, g, b)
	let h = 0
	let s = 0
	let l = (mx + mn) * 0.5
	const d = mx - mn
	if (d > 1e-5) {
		s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn)
		if (mx === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6
		else if (mx === g) h = ((b - r) / d + 2) / 6
		else h = ((r - g) / d + 4) / 6
	}
	h = (((h + dh) % 1) + 1) % 1
	s = Math.max(0, Math.min(1, s + ds))
	l = Math.max(0, Math.min(1, l + dl))

	if (s < 1e-5) return [l, l, l]
	const q = l < 0.5 ? l * (1 + s) : l + s - l * s
	const p = 2 * l - q
	const hue2rgb = (t0: number) => {
		let t = t0
		if (t < 0) t += 1
		if (t > 1) t -= 1
		if (t < 1 / 6) return p + (q - p) * 6 * t
		if (t < 1 / 2) return q
		if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6
		return p
	}
	return [hue2rgb(h + 1 / 3), hue2rgb(h), hue2rgb(h - 1 / 3)]
}

function dualBlendToInt(mode: BrushDualBlendMode): number {
	switch (mode) {
		case 'subtract':
			return 1
		case 'linear-burn':
			return 2
		case 'darken':
			return 3
		case 'color-burn':
			return 4
		case 'overlay':
			return 5
		case 'color-dodge':
			return 6
		case 'hard-mix':
			return 7
		case 'linear-height':
			return 8
		default:
			return 0
	}
}

function grainBlendToInt(mode: BrushGrainBlendMode): number {
	switch (mode) {
		case 'subtract':
			return 1
		case 'linear-burn':
			return 2
		case 'height':
			return 3
		case 'linear-height':
			return 4
		case 'darken':
			return 5
		case 'overlay':
			return 6
		case 'color-dodge':
			return 7
		case 'color-burn':
			return 8
		default:
			return 0
	}
}

function compileShader(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader {
	const sh = gl.createShader(type)
	if (!sh) throw new Error('Unable to create WebGL2 brush shader')
	gl.shaderSource(sh, src)
	gl.compileShader(sh)
	if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
		const info = gl.getShaderInfoLog(sh) || 'Shader compile failed'
		gl.deleteShader(sh)
		throw new Error(`Brush shader error: ${info}`)
	}
	return sh
}

function linkProgram(gl: WebGL2RenderingContext, vsSrc: string, fsSrc: string): WebGLProgram {
	const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc)
	const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc)
	const prog = gl.createProgram()
	if (!prog) throw new Error('Unable to link WebGL2 brush program')
	gl.attachShader(prog, vs)
	gl.attachShader(prog, fs)
	gl.linkProgram(prog)
	gl.deleteShader(vs)
	gl.deleteShader(fs)
	if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
		const info = gl.getProgramInfoLog(prog) || 'Program link failed'
		gl.deleteProgram(prog)
		throw new Error(`Brush program error: ${info}`)
	}
	return prog
}

function makeTexture(
	gl: WebGL2RenderingContext,
	w: number,
	h: number,
	repeat = false,
	useHalfFloat = false
): WebGLTexture {
	const tex = gl.createTexture()!
	gl.bindTexture(gl.TEXTURE_2D, tex)
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE)
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE)
	if (useHalfFloat) {
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null)
	} else {
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
	}
	return tex
}

function makeFbo(gl: WebGL2RenderingContext, tex: WebGLTexture): WebGLFramebuffer {
	const fbo = gl.createFramebuffer()!
	gl.bindFramebuffer(gl.FRAMEBUFFER, fbo)
	gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0)
	return fbo
}

export interface GpuStrokeContext {
	preset: BrushPreset
	color: string
	bgColor?: string
	overrideSize?: number
	overrideOpacity?: number
	overrideFlow?: number
	erase?: boolean
	alphaLock?: boolean
	symmetry?: SymmetryMode
	wrapMode?: CanvasWrapMode
	strokeSeed?: number
	hasSelection?: boolean
	tiltSensitivity?: number
	paperSubstrate?: DocumentPaperSubstrate
}

/**
 * Virtual Wet Bristle State (CPU-tracked pigment reservoir sampled cleanly from canvas).
 */
export interface WetBristleState {
	color: [number, number, number]
	loadRemaining: number
	initialized: boolean
}

export function stepWetBristleMix(
	state: WetBristleState,
	fgRgb: [number, number, number],
	canvasRgb: [number, number, number] | null,
	wet: BrushPreset['wet'],
	mixOverride?: number,
	spacingScale = 1
): [number, number, number] | null {
	const mixAmt = mixOverride ?? wet.mix
	const sScale = Math.max(0.1, Math.min(1, spacingScale))
	const blendRgb = (
		a: [number, number, number],
		b: [number, number, number],
		t: number
	): [number, number, number] => {
		if (wet.spectralPigment) {
			const res = evaluatePigmentMix(a, b, t)
			return [res[0], res[1], res[2]]
		}
		return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
	}

	if (!state.initialized) {
		if (wet.smudgeOnly || wet.load <= 0.001) {
			if (!canvasRgb) {
				// Pure smudge/dry blender over transparent pixels must not deposit FG paint!
				return null
			}
			state.color = [...canvasRgb]
			state.loadRemaining = 0
			state.initialized = true
		} else {
			state.color = [...fgRgb]
			state.loadRemaining = Math.max(0.05, wet.load)
			state.initialized = true
		}
	} else if (canvasRgb) {
		// Pull pigment off canvas smoothly (scaled by dab spacing so tight brushes glide instead of snapping)
		const baseRate = Math.max(0.04, Math.min(0.95, wet.wetness * (1 - wet.persistence * 0.55)))
		const pickupRate = Math.max(0.015, baseRate * sScale)
		state.color = blendRgb(state.color, canvasRgb, pickupRate)
	}

	if (wet.smudgeOnly || wet.load <= 0.001) {
		return state.color
	}

	// Gradually replenish from active foreground color while Load remains
	const replenish = Math.max(
		0,
		Math.min(1, mixAmt * wet.load * state.loadRemaining * Math.max(0.35, sScale))
	)
	const deposit = blendRgb(state.color, fgRgb, replenish)
	state.color = deposit
	const decay = 1 - (1 - (0.985 + wet.persistence * 0.012)) * sScale
	state.loadRemaining = Math.max(0.02, state.loadRemaining * decay)
	return deposit
}

export const OIL_BRISTLE_STRANDS = 16

export interface MultiBristleOilState {
	strands: WetBristleState[]
	hasActiveData: boolean
}

export function createMultiBristleOilState(): MultiBristleOilState {
	const strands: WetBristleState[] = []
	for (let i = 0; i < OIL_BRISTLE_STRANDS; i++) {
		strands.push({ color: [0, 0, 0], loadRemaining: 1, initialized: false })
	}
	return { strands, hasActiveData: false }
}

/**
 * Pure per-strand canvas pickup sampler across the brush width (`16` points along `perp`
 * perpendicular to `angleRad`). Reads from an already-snapshotted RGBA Uint8ClampedArray
 * for zero-stall 120 FPS performance.
 */
export function sampleBristleStripFromRgba(
	rgba: Uint8ClampedArray,
	bufW: number,
	bufH: number,
	canvasW: number,
	canvasH: number,
	centerX: number,
	centerY: number,
	brushSize: number,
	roundness: number,
	angleRad: number
): Array<[number, number, number] | null> {
	const out: Array<[number, number, number] | null> = new Array(OIL_BRISTLE_STRANDS)
	const sx = bufW / Math.max(1, canvasW)
	const sy = bufH / Math.max(1, canvasH)
	const perpX = -Math.sin(angleRad)
	const perpY = Math.cos(angleRad)
	const halfSpan = Math.max(2, brushSize * Math.max(0.18, roundness) * 0.44)
	for (let s = 0; s < OIL_BRISTLE_STRANDS; s++) {
		const frac = (s / (OIL_BRISTLE_STRANDS - 1)) * 2 - 1
		const px = Math.max(0, Math.min(bufW - 1, Math.round((centerX + perpX * frac * halfSpan) * sx)))
		const py = Math.max(0, Math.min(bufH - 1, Math.round((centerY + perpY * frac * halfSpan) * sy)))
		const off = (py * bufW + px) * 4
		const a = rgba[off + 3] ?? 0
		if (a < 14) {
			out[s] = null
		} else {
			out[s] = [(rgba[off] ?? 0) / 255, (rgba[off + 1] ?? 0) / 255, (rgba[off + 2] ?? 0) / 255]
		}
	}
	return out
}

/**
 * Computes natural oil paint depletion (`0` = freshly loaded buttery paint, `0..0.88` = running
 * dry into frayed hog bristles + canvas weave skip). `load >= 0.995` disables depletion (infinite).
 */
export function computeOilLoadDryness(
	distancePx: number,
	brushSize: number,
	wet: BrushPreset['wet']
): number {
	const dep = wet.depletion ?? 0
	if (!wet.enabled || wet.smudgeOnly || wet.load >= 0.995 || dep <= 0.001) return 0
	const sizeFactor = Math.max(0.65, Math.sqrt(Math.max(8, brushSize) / 48))
	const spanPx = Math.max(120, (0.32 + wet.load * 1.48) * (460 / Math.max(0.12, dep)) * sizeFactor)
	const t = Math.max(0, distancePx / spanPx)
	// Gentle S-curve: holds loaded butter near head, breaks smoothly into dry bristles along tail
	const shaped = Math.max(0, (t - 0.14) / 0.86)
	return Math.min(0.88, Math.pow(shaped, 1.25) * 0.88)
}

/**
 * Advances all 16 oil bristle strands independently with Kubelka-Munk pigment mixing and
 * returns a flat 64-float `uBristleColor[16]` uniform buffer `(r, g, b, strandAlpha)` plus
 * whether any strand has paint to deposit.
 */
export function stepMultiBristleOilMix(
	state: MultiBristleOilState,
	fgRgb: [number, number, number],
	stripSamples: ReadonlyArray<[number, number, number] | null>,
	wet: BrushPreset['wet'],
	mixOverride: number | undefined,
	spacingScale: number,
	loadDryness: number,
	outFloat64: Float32Array
): { anyPaint: boolean; avgRgb: [number, number, number] } {
	let anyPaint = false
	let rSum = 0
	let gSum = 0
	let bSum = 0
	let count = 0
	// Scale FG belly replenishment down with persistence & dryness so picked-up multi-color
	// canvas ribbons actually drag naturally across 60-200px instead of washing out immediately
	const baseMix = mixOverride ?? wet.mix
	const oilEffectiveMix = baseMix * (1 - wet.persistence * 0.72) * (1 - loadDryness * 0.75) * 0.42
	for (let s = 0; s < OIL_BRISTLE_STRANDS; s++) {
		const strand = state.strands[s]!
		const sample = stripSamples[s] ?? null
		const mixed = stepWetBristleMix(strand, fgRgb, sample, wet, oilEffectiveMix, spacingScale)
		const baseOff = s * 4
		if (!mixed) {
			outFloat64[baseOff] = fgRgb[0]
			outFloat64[baseOff + 1] = fgRgb[1]
			outFloat64[baseOff + 2] = fgRgb[2]
			outFloat64[baseOff + 3] = 0
			continue
		}
		anyPaint = true
		rSum += mixed[0]
		gSum += mixed[1]
		bSum += mixed[2]
		count++
		// Slight per-strand edge depletion variance (outer bristles run dry slightly faster than center belly)
		const edgeDist = Math.abs((s / (OIL_BRISTLE_STRANDS - 1)) * 2 - 1)
		const strandJitter = 0.88 + 0.24 * hashRand01(s * 17 + 5, 811)
		const strandAlpha = Math.max(
			0.12,
			Math.min(1, 1 - loadDryness * (0.28 + edgeDist * 0.42) * strandJitter)
		)
		outFloat64[baseOff] = mixed[0]
		outFloat64[baseOff + 1] = mixed[1]
		outFloat64[baseOff + 2] = mixed[2]
		outFloat64[baseOff + 3] = wet.smudgeOnly ? 1 : strandAlpha
	}
	if (anyPaint) state.hasActiveData = true
	return {
		anyPaint,
		avgRgb: count > 0 ? [rSum / count, gSum / count, bSum / count] : fgRgb
	}
}

/**
 * High-performance WebGL2 GPU Brush Engine powering Compose layers and the live
 * Brush Studio Scratchpad. Automatically falls back to an offscreen Canvas2D context
 * if WebGL2 is unavailable.
 */
export class GpuBrushEngine {
	public canvas: HTMLCanvasElement
	private gl: WebGL2RenderingContext | null = null
	private ctx2d: CanvasRenderingContext2D | null = null
	private width = 1
	private height = 1

	private vao: WebGLVertexArrayObject | null = null
	private progDab: WebGLProgram | null = null
	private progComp: WebGLProgram | null = null
	private progImpastoDab: WebGLProgram | null = null
	private progImpastoNorm: WebGLProgram | null = null
	private progImpastoSheen: WebGLProgram | null = null
	private uniformCache = new Map<WebGLProgram, Map<string, WebGLUniformLocation | null>>()

	// Core GPU Ping-Pong FBOs (strokeFbo carries 3 MRT attachments: color, phys, flow)
	private baseTex: WebGLTexture | null = null
	private baseFbo: WebGLFramebuffer | null = null
	private workTex: WebGLTexture | null = null
	private workFbo: WebGLFramebuffer | null = null
	private strokeTex: WebGLTexture | null = null
	private strokePhysTex: WebGLTexture | null = null
	private strokeFlowTex: WebGLTexture | null = null
	private strokeFbo: WebGLFramebuffer | null = null
	private selMaskTex: WebGLTexture | null = null
	private dummyWhiteTex: WebGLTexture | null = null

	// Tier-2 Lazy Half-Res Live Wet-Paper Fluid Diffusion Solver
	private wetSim: WetPaperSim | null = null
	private useFloatStroke = false
	private lastPaperSubstrate: DocumentPaperSubstrate = { ...DEFAULT_DOCUMENT_PAPER_SUBSTRATE }
	private lastWcSettings: BrushWatercolorSettings = { ...DEFAULT_BRUSH_WATERCOLOR }

	// Lazy 3D Impasto Height FBOs (allocated only when an impasto stroke happens)
	private impastoTex: WebGLTexture | null = null
	private impastoFbo: WebGLFramebuffer | null = null
	private impastoBaseTex: WebGLTexture | null = null
	private impastoBaseFbo: WebGLFramebuffer | null = null
	private impastoNormTex: WebGLTexture | null = null
	private impastoNormFbo: WebGLFramebuffer | null = null
	private hasImpastoData = false

	// Dynamic tip & grain GPU texture cache
	private texCache = new Map<string, WebGLTexture>()
	private bitmapCanvasCache = new Map<string, HTMLCanvasElement>()

	// Wet bristle CPU sampling snapshot (taken once at stroke start for zero-stall 120 FPS pickups)
	private pickupCanvas: HTMLCanvasElement | null = null
	private pickupCtx: CanvasRenderingContext2D | null = null
	private pickupPixels: Uint8ClampedArray | null = null
	private pickupW = 0
	private pickupH = 0
	private wetState: WetBristleState = { color: [0, 0, 0], loadRemaining: 1, initialized: false }
	private multiBristleState: MultiBristleOilState = createMultiBristleOilState()
	private bristleUniformBuf = new Float32Array(OIL_BRISTLE_STRANDS * 4)

	private activeStroke: GpuStrokeContext | null = null
	private strokeRand = 1337
	private strokeInitialDir: number | null = null
	private dirty = false
	private strokeCompositeDirty = false
	private hasExportedImpasto = false
	private lastCleanCanvas: HTMLCanvasElement | null = null
	private lastImpastoNormalCanvas: HTMLCanvasElement | null = null
	private lastImpastoStrength = 3.8 + 0.72 * 2.2

	constructor(width = 512, height = 512, targetCanvas?: HTMLCanvasElement) {
		this.width = Math.max(16, Math.round(width))
		this.height = Math.max(16, Math.round(height))
		this.canvas = targetCanvas ?? document.createElement('canvas')
		this.canvas.width = this.width
		this.canvas.height = this.height

		if (typeof document !== 'undefined') {
			const gl = this.canvas.getContext('webgl2', {
				premultipliedAlpha: true,
				preserveDrawingBuffer: true,
				alpha: true,
				antialias: false
			})
			if (gl) {
				try {
					const maxTex = (gl.getParameter(gl.MAX_TEXTURE_SIZE) as number) || 4096
					this.width = Math.min(this.width, maxTex)
					this.height = Math.min(this.height, maxTex)
					this.canvas.width = this.width
					this.canvas.height = this.height
					this.initGl(gl)
					this.gl = gl
					this.canvas.addEventListener('webglcontextlost', (e) => {
						e.preventDefault()
						this.gl = null
					})
					this.canvas.addEventListener('webglcontextrestored', () => {
						const restored = this.canvas.getContext('webgl2', {
							premultipliedAlpha: true,
							preserveDrawingBuffer: true,
							alpha: true,
							antialias: false
						})
						if (!restored) return
						try {
							this.uniformCache.clear()
							this.initGl(restored)
							this.gl = restored
						} catch {
							this.gl = null
						}
					})
				} catch {
					this.gl = null
				}
			}
			if (!this.gl) {
				this.ctx2d = this.canvas.getContext('2d')
			}
		}
	}

	public isWebGL2(): boolean {
		return this.gl !== null
	}

	public hasImpasto(): boolean {
		return this.hasImpastoData
	}

	private getLoc(prog: WebGLProgram, name: string): WebGLUniformLocation | null {
		let m = this.uniformCache.get(prog)
		if (!m) {
			m = new Map()
			this.uniformCache.set(prog, m)
		}
		if (m.has(name)) return m.get(name)!
		const loc = this.gl!.getUniformLocation(prog, name)
		m.set(name, loc)
		return loc
	}

	private initGl(gl: WebGL2RenderingContext): void {
		const extFloat =
			gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float')
		this.useFloatStroke = Boolean(extFloat)
		this.vao = gl.createVertexArray()
		this.progDab = linkProgram(gl, BRUSH_DAB_VERT, BRUSH_DAB_FRAG)
		this.progComp = linkProgram(gl, BRUSH_QUAD_VERT, BRUSH_STROKE_COMPOSITE_FRAG)
		this.progImpastoDab = linkProgram(gl, BRUSH_DAB_VERT, BRUSH_IMPASTO_DAB_FRAG)
		this.progImpastoNorm = linkProgram(gl, BRUSH_QUAD_VERT, IMPASTO_NORMAL_COMBINE_FRAG)
		this.progImpastoSheen = linkProgram(gl, BRUSH_QUAD_VERT, IMPASTO_FLAT_SHEEN_FRAG)

		this.dummyWhiteTex = gl.createTexture()!
		gl.bindTexture(gl.TEXTURE_2D, this.dummyWhiteTex)
		gl.texImage2D(
			gl.TEXTURE_2D,
			0,
			gl.RGBA8,
			1,
			1,
			0,
			gl.RGBA,
			gl.UNSIGNED_BYTE,
			new Uint8Array([255, 255, 255, 255])
		)
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)

		this.allocateFbos(gl)
	}

	private allocateFbos(gl: WebGL2RenderingContext): void {
		const del = (t: WebGLTexture | null, f: WebGLFramebuffer | null) => {
			if (f) gl.deleteFramebuffer(f)
			if (t) gl.deleteTexture(t)
		}
		del(this.baseTex, this.baseFbo)
		del(this.workTex, this.workFbo)
		del(this.strokeTex, this.strokeFbo)
		if (this.strokePhysTex) gl.deleteTexture(this.strokePhysTex)
		if (this.strokeFlowTex) gl.deleteTexture(this.strokeFlowTex)
		if (this.selMaskTex) gl.deleteTexture(this.selMaskTex)

		this.baseTex = makeTexture(gl, this.width, this.height)
		this.baseFbo = makeFbo(gl, this.baseTex)
		this.workTex = makeTexture(gl, this.width, this.height)
		this.workFbo = makeFbo(gl, this.workTex)
		this.strokeTex = makeTexture(gl, this.width, this.height, false, this.useFloatStroke)
		this.strokePhysTex = makeTexture(gl, this.width, this.height, false, this.useFloatStroke)
		this.strokeFlowTex = makeTexture(gl, this.width, this.height, false, this.useFloatStroke)
		this.strokeFbo = gl.createFramebuffer()!
		gl.bindFramebuffer(gl.FRAMEBUFFER, this.strokeFbo)
		gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.strokeTex, 0)
		gl.framebufferTexture2D(
			gl.FRAMEBUFFER,
			gl.COLOR_ATTACHMENT1,
			gl.TEXTURE_2D,
			this.strokePhysTex,
			0
		)
		gl.framebufferTexture2D(
			gl.FRAMEBUFFER,
			gl.COLOR_ATTACHMENT2,
			gl.TEXTURE_2D,
			this.strokeFlowTex,
			0
		)
		gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1, gl.COLOR_ATTACHMENT2])
		if (
			this.useFloatStroke &&
			gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE
		) {
			// Mesa / Intel / WebKit fallback: downgrade 3-MRT stroke buffer to RGBA8 when float MRT is rejected
			this.useFloatStroke = false
			gl.deleteTexture(this.strokeTex)
			gl.deleteTexture(this.strokePhysTex)
			gl.deleteTexture(this.strokeFlowTex)
			this.strokeTex = makeTexture(gl, this.width, this.height, false, false)
			this.strokePhysTex = makeTexture(gl, this.width, this.height, false, false)
			this.strokeFlowTex = makeTexture(gl, this.width, this.height, false, false)
			gl.framebufferTexture2D(
				gl.FRAMEBUFFER,
				gl.COLOR_ATTACHMENT0,
				gl.TEXTURE_2D,
				this.strokeTex,
				0
			)
			gl.framebufferTexture2D(
				gl.FRAMEBUFFER,
				gl.COLOR_ATTACHMENT1,
				gl.TEXTURE_2D,
				this.strokePhysTex,
				0
			)
			gl.framebufferTexture2D(
				gl.FRAMEBUFFER,
				gl.COLOR_ATTACHMENT2,
				gl.TEXTURE_2D,
				this.strokeFlowTex,
				0
			)
			gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1, gl.COLOR_ATTACHMENT2])
		}
		this.selMaskTex = makeTexture(gl, this.width, this.height)

		gl.bindFramebuffer(gl.FRAMEBUFFER, this.baseFbo)
		gl.clearColor(0, 0, 0, 0)
		gl.clear(gl.COLOR_BUFFER_BIT)
		gl.bindFramebuffer(gl.FRAMEBUFFER, this.workFbo)
		gl.clear(gl.COLOR_BUFFER_BIT)
		gl.bindFramebuffer(gl.FRAMEBUFFER, this.strokeFbo)
		gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1, gl.COLOR_ATTACHMENT2])
		gl.clear(gl.COLOR_BUFFER_BIT)
		gl.bindFramebuffer(gl.FRAMEBUFFER, null)

		if (this.wetSim) {
			this.wetSim.resize(this.width, this.height)
		}

		// Reallocate lazy impasto only if already active
		if (this.hasImpastoData) {
			this.ensureImpastoFbos(true)
		}
	}

	private ensureImpastoFbos(forceRealloc = false): boolean {
		const gl = this.gl
		if (!gl) return false
		if (
			!forceRealloc &&
			this.impastoTex &&
			this.impastoFbo &&
			this.impastoBaseTex &&
			this.impastoNormTex
		) {
			return true
		}
		if (this.impastoFbo) gl.deleteFramebuffer(this.impastoFbo)
		if (this.impastoTex) gl.deleteTexture(this.impastoTex)
		if (this.impastoBaseFbo) gl.deleteFramebuffer(this.impastoBaseFbo)
		if (this.impastoBaseTex) gl.deleteTexture(this.impastoBaseTex)
		if (this.impastoNormFbo) gl.deleteFramebuffer(this.impastoNormFbo)
		if (this.impastoNormTex) gl.deleteTexture(this.impastoNormTex)

		this.impastoTex = makeTexture(gl, this.width, this.height)
		this.impastoFbo = makeFbo(gl, this.impastoTex)
		this.impastoBaseTex = makeTexture(gl, this.width, this.height)
		this.impastoBaseFbo = makeFbo(gl, this.impastoBaseTex)
		this.impastoNormTex = makeTexture(gl, this.width, this.height)
		this.impastoNormFbo = makeFbo(gl, this.impastoNormTex)

		gl.bindFramebuffer(gl.FRAMEBUFFER, this.impastoFbo)
		gl.clearColor(0, 0, 0, 0)
		gl.clear(gl.COLOR_BUFFER_BIT)
		gl.bindFramebuffer(gl.FRAMEBUFFER, this.impastoBaseFbo)
		gl.clear(gl.COLOR_BUFFER_BIT)
		gl.bindFramebuffer(gl.FRAMEBUFFER, null)
		return true
	}

	public resize(width: number, height: number): void {
		const maxTex = this.gl
			? (this.gl.getParameter(this.gl.MAX_TEXTURE_SIZE) as number) || 4096
			: 8192
		const w = Math.min(maxTex, Math.max(16, Math.round(width)))
		const h = Math.min(maxTex, Math.max(16, Math.round(height)))
		if (w === this.width && h === this.height) return
		this.width = w
		this.height = h
		this.canvas.width = w
		this.canvas.height = h
		this.lastCleanCanvas = null
		this.lastImpastoNormalCanvas = null
		this.clearPickupBuffer()
		if (this.gl) {
			this.allocateFbos(this.gl)
		}
	}

	public getSize(): { width: number; height: number } {
		return { width: this.width, height: this.height }
	}

	public getLastCleanCanvas(): HTMLCanvasElement | null {
		return this.lastCleanCanvas
	}

	public getLastImpastoNormalCanvas(): HTMLCanvasElement | null {
		return this.lastImpastoNormalCanvas
	}

	public resetImpasto(): void {
		this.hasImpastoData = false
		this.hasExportedImpasto = false
		this.lastImpastoNormalCanvas = null
		this.lastImpastoStrength = 3.8 + 0.72 * 2.2
		if (this.gl) {
			const gl = this.gl
			for (const fbo of [this.impastoFbo, this.impastoBaseFbo]) {
				if (!fbo) continue
				gl.bindFramebuffer(gl.FRAMEBUFFER, fbo)
				gl.clearColor(0, 0, 0, 0)
				gl.clear(gl.COLOR_BUFFER_BIT)
			}
			gl.bindFramebuffer(gl.FRAMEBUFFER, null)
		}
	}

	public clear(): void {
		this.hasImpastoData = false
		this.hasExportedImpasto = false
		this.strokeCompositeDirty = false
		this.lastCleanCanvas = null
		this.lastImpastoNormalCanvas = null
		this.lastImpastoStrength = 3.8 + 0.72 * 2.2
		this.clearPickupBuffer()
		this.wetSim?.clear()
		this.wetState = { color: [0, 0, 0], loadRemaining: 1, initialized: false }
		if (this.gl) {
			const gl = this.gl
			for (const fbo of [
				this.baseFbo,
				this.workFbo,
				this.strokeFbo,
				this.impastoFbo,
				this.impastoBaseFbo
			]) {
				if (!fbo) continue
				gl.bindFramebuffer(gl.FRAMEBUFFER, fbo)
				gl.clearColor(0, 0, 0, 0)
				gl.clear(gl.COLOR_BUFFER_BIT)
			}
			gl.bindFramebuffer(gl.FRAMEBUFFER, null)
			this.presentToCanvas()
		} else if (this.ctx2d) {
			this.ctx2d.clearRect(0, 0, this.width, this.height)
		}
	}

	public async preloadPresetAssets(preset: BrushPreset): Promise<void> {
		const ids = new Set<string>()
		if (preset.tip.tipId) ids.add(preset.tip.tipId)
		for (const id of preset.tip.tipIds ?? []) ids.add(id)
		if (preset.dual.tipId) ids.add(preset.dual.tipId)
		if (preset.grain.grainId) ids.add(preset.grain.grainId)
		await Promise.all(
			Array.from(ids).map(async (id) => {
				if (this.bitmapCanvasCache.has(id)) return
				const c = await loadBitmapAssetCanvas(id)
				if (c) this.bitmapCanvasCache.set(id, c)
			})
		)
	}

	public async loadColorDataUrl(dataUrl?: string): Promise<void> {
		if (!dataUrl) {
			this.clear()
			return
		}
		const img = await new Promise<HTMLImageElement | null>((resolve) => {
			const el = new Image()
			el.crossOrigin = 'anonymous'
			el.onload = () => resolve(el)
			el.onerror = () => resolve(null)
			el.src = dataUrl
		})
		if (!img) return
		this.loadColorSource(img)
	}

	public loadColorSource(source: HTMLImageElement | HTMLCanvasElement): void {
		if (this.gl) {
			const gl = this.gl
			gl.bindTexture(gl.TEXTURE_2D, this.baseTex)
			gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
			gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
			gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, source)
			gl.bindTexture(gl.TEXTURE_2D, this.workTex)
			gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, source)
			gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
			this.updatePickupCanvas(source)
			this.presentToCanvas()
		} else if (this.ctx2d) {
			this.ctx2d.clearRect(0, 0, this.width, this.height)
			this.ctx2d.drawImage(source, 0, 0, this.width, this.height)
		}
	}

	public async loadImpastoDataUrl(dataUrl?: string): Promise<void> {
		if (!dataUrl || !this.gl) {
			this.hasImpastoData = false
			return
		}
		const img = await new Promise<HTMLImageElement | null>((resolve) => {
			const el = new Image()
			el.crossOrigin = 'anonymous'
			el.onload = () => resolve(el)
			el.onerror = () => resolve(null)
			el.src = dataUrl
		})
		if (!img) return
		this.ensureImpastoFbos()
		const gl = this.gl
		gl.bindTexture(gl.TEXTURE_2D, this.impastoTex)
		gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, img)
		gl.bindTexture(gl.TEXTURE_2D, this.impastoBaseTex)
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, img)
		this.hasImpastoData = true
		this.hasExportedImpasto = true
	}

	public attachSelectionMask(maskCanvas: HTMLCanvasElement | null): void {
		if (!this.gl || !this.selMaskTex) return
		const gl = this.gl
		gl.bindTexture(gl.TEXTURE_2D, this.selMaskTex)
		if (maskCanvas) {
			gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, maskCanvas)
		} else {
			gl.texImage2D(
				gl.TEXTURE_2D,
				0,
				gl.RGBA8,
				1,
				1,
				0,
				gl.RGBA,
				gl.UNSIGNED_BYTE,
				new Uint8Array([255, 255, 255, 255])
			)
		}
	}

	public loadPickupSource(source: HTMLImageElement | HTMLCanvasElement): void {
		this.updatePickupCanvas(source)
	}

	private clearPickupBuffer(): void {
		if (this.pickupCtx && this.pickupCanvas) {
			this.pickupCtx.clearRect(0, 0, this.pickupCanvas.width, this.pickupCanvas.height)
		}
		this.pickupPixels = null
		this.pickupW = 0
		this.pickupH = 0
	}

	private updatePickupCanvas(source: HTMLImageElement | HTMLCanvasElement): void {
		if (typeof document === 'undefined') return
		if (!this.pickupCanvas) {
			this.pickupCanvas = document.createElement('canvas')
		}
		// Keep pickup sampling buffer lightweight & snapshot pixel bytes ONCE for O(1) 120 FPS reads
		const maxE = 512
		const scale = Math.min(1, maxE / Math.max(1, this.width, this.height))
		const pw = Math.max(16, Math.round(this.width * scale))
		const ph = Math.max(16, Math.round(this.height * scale))
		this.pickupCanvas.width = pw
		this.pickupCanvas.height = ph
		this.pickupCtx = this.pickupCanvas.getContext('2d', { willReadFrequently: true })
		if (this.pickupCtx) {
			this.pickupCtx.clearRect(0, 0, pw, ph)
			this.pickupCtx.drawImage(source, 0, 0, pw, ph)
			try {
				this.pickupPixels = this.pickupCtx.getImageData(0, 0, pw, ph).data
				this.pickupW = pw
				this.pickupH = ph
			} catch {
				this.pickupPixels = null
				this.pickupW = 0
				this.pickupH = 0
			}
		}
	}

	private sampleCanvasPickupRgb(
		x: number,
		y: number,
		brushSize = 24
	): [number, number, number] | null {
		if (!this.pickupPixels || this.pickupW <= 0 || this.pickupH <= 0) return null
		const pw = this.pickupW
		const ph = this.pickupH
		const data = this.pickupPixels
		const sx = pw / Math.max(1, this.width)
		const sy = ph / Math.max(1, this.height)
		const cx = Math.max(0, Math.min(pw - 1, Math.round(x * sx)))
		const cy = Math.max(0, Math.min(ph - 1, Math.round(y * sy)))
		// Alpha-weighted 5-tap footprint sample across the brush radius prevents hard mid-stroke color snaps
		const pr = Math.max(1, Math.min(10, Math.round(brushSize * 0.35 * Math.min(sx, sy))))
		const x0 = Math.max(0, cx - pr)
		const y0 = Math.max(0, cy - pr)
		const x1 = Math.min(pw - 1, cx + pr)
		const y1 = Math.min(ph - 1, cy + pr)
		const taps: ReadonlyArray<[number, number, number]> = [
			[cx, cy, 2],
			[x0, cy, 1],
			[x1, cy, 1],
			[cx, y0, 1],
			[cx, y1, 1]
		]
		let rSum = 0
		let gSum = 0
		let bSum = 0
		let wSum = 0
		for (const [tx, ty, weight] of taps) {
			const off = (ty * pw + tx) * 4
			const a = data[off + 3]!
			if (a < 12) continue
			const w = weight * (a / 255)
			rSum += (data[off]! / 255) * w
			gSum += (data[off + 1]! / 255) * w
			bSum += (data[off + 2]! / 255) * w
			wSum += w
		}
		if (wSum <= 0.001) return null
		return [rSum / wSum, gSum / wSum, bSum / wSum]
	}

	private getOrUploadTexture(
		cacheKey: string,
		canvas: HTMLCanvasElement | null,
		repeat = false
	): WebGLTexture {
		const gl = this.gl!
		if (!canvas) return this.dummyWhiteTex!
		const hit = this.texCache.get(cacheKey)
		if (hit) return hit
		const tex = gl.createTexture()!
		gl.bindTexture(gl.TEXTURE_2D, tex)
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE)
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE)
		gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, canvas)
		this.texCache.set(cacheKey, tex)
		return tex
	}

	private resolveTipTexture(
		tipKind: BrushPreset['tip']['kind'],
		hardness: number,
		tipId: string | undefined
	): { tex: WebGLTexture; isBitmap: boolean } {
		if (tipKind === 'bitmap' && tipId) {
			const bmp = this.bitmapCanvasCache.get(tipId)
			if (bmp) {
				return { tex: this.getOrUploadTexture(`bmp:${tipId}`, bmp, false), isBitmap: true }
			}
		}
		const resolvedKind = tipKind === 'bitmap' ? 'round' : tipKind
		const qHard = Math.round(Math.max(0, Math.min(1, hardness)) * 20)
		const cacheKey = `tip:${resolvedKind}:${qHard}`
		const hit = this.texCache.get(cacheKey)
		if (hit) {
			return { tex: hit, isBitmap: true }
		}
		const tipRes =
			resolvedKind === 'splash-plume' ||
			resolvedKind === 'splash-mist' ||
			resolvedKind === 'splash-arc'
				? 384
				: resolvedKind === 'pastel' ||
					  resolvedKind === 'oil-filbert' ||
					  resolvedKind === 'oil-hog' ||
					  resolvedKind === 'oil-knife'
					? 256
					: 192
		const c = getProceduralTipCanvas(resolvedKind, hardness, tipRes)
		return {
			tex: this.getOrUploadTexture(cacheKey, c, false),
			isBitmap: true
		}
	}

	public beginStroke(ctx: GpuStrokeContext): void {
		this.activeStroke = ctx
		this.strokeRand = ctx.strokeSeed ?? Math.floor(Math.random() * 100000)
		this.strokeInitialDir = null
		this.dirty = false
		this.strokeCompositeDirty = false
		this.lastCleanCanvas = null
		this.lastImpastoNormalCanvas = null

		if (ctx.paperSubstrate) {
			this.lastPaperSubstrate = { ...ctx.paperSubstrate }
		}
		if (ctx.preset.watercolor?.enabled) {
			this.lastWcSettings = { ...DEFAULT_BRUSH_WATERCOLOR, ...ctx.preset.watercolor }
		}

		const fgStart = parseHexRgb(ctx.color)
		const startLoad = ctx.preset.wet.smudgeOnly ? 0 : Math.max(0.05, ctx.preset.wet.load)
		if (ctx.preset.wet.cleanBetweenStrokes || !this.wetState.initialized) {
			this.wetState = {
				color: [...fgStart],
				loadRemaining: startLoad,
				initialized: false
			}
		} else {
			// Dirty bristle carryover: keep picked-up hue while auto-dipping fresh paint load per stroke
			this.wetState.loadRemaining = startLoad
		}

		if (ctx.preset.wet.cleanBetweenStrokes || !this.multiBristleState.hasActiveData) {
			this.multiBristleState = createMultiBristleOilState()
		} else {
			for (let s = 0; s < OIL_BRISTLE_STRANDS; s++) {
				this.multiBristleState.strands[s]!.loadRemaining = startLoad
			}
		}

		if (this.gl) {
			const gl = this.gl
			// Snapshot current workTex -> baseTex so Stroke Accumulator caps Opacity per continuous stroke
			gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.workFbo)
			gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.baseFbo)
			gl.blitFramebuffer(
				0,
				0,
				this.width,
				this.height,
				0,
				0,
				this.width,
				this.height,
				gl.COLOR_BUFFER_BIT,
				gl.NEAREST
			)

			gl.bindFramebuffer(gl.FRAMEBUFFER, this.strokeFbo)
			gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1, gl.COLOR_ATTACHMENT2])
			gl.clearColor(0, 0, 0, 0)
			gl.clear(gl.COLOR_BUFFER_BIT)
			gl.bindFramebuffer(gl.FRAMEBUFFER, null)

			if (ctx.preset.impasto.enabled) {
				this.ensureImpastoFbos()
				this.hasImpastoData = true
				this.lastImpastoStrength = 1.85 + ctx.preset.impasto.ridgeSharpness * 1.45
				gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.impastoFbo)
				gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.impastoBaseFbo)
				gl.blitFramebuffer(
					0,
					0,
					this.width,
					this.height,
					0,
					0,
					this.width,
					this.height,
					gl.COLOR_BUFFER_BIT,
					gl.NEAREST
				)
				gl.bindFramebuffer(gl.FRAMEBUFFER, null)
			}
			// Present immediately when the layer carries impasto relief so deferred followStroke
			// starts never flash flat un-sheened between pointerdown and the first 2px move.
			if (this.hasImpastoData && this.impastoTex) {
				this.presentToCanvas()
			}
		}
	}

	public stampDabs(dabs: readonly InterpolatedDab[], deferFlush = false): void {
		if (!this.activeStroke || dabs.length === 0) return
		if (this.gl) {
			this.stampDabsWebGL(dabs, deferFlush)
		} else if (this.ctx2d) {
			this.stampDabsCanvas2D(dabs)
		}
		this.dirty = true
	}

	/**
	 * Runs the per-frame stroke composite + present pass once after batching one or more
	 * high-frequency pointermove dab stamps (eliminates redundant full-canvas passes per event).
	 */
	public flushStrokeFrame(): void {
		if (!this.gl || !this.activeStroke || !this.strokeCompositeDirty) return
		this.strokeCompositeDirty = false
		this.compositeStrokeToWork(this.activeStroke)
		this.presentToCanvas()
	}

	private stampDabsWebGL(dabs: readonly InterpolatedDab[], deferFlush = false): void {
		const gl = this.gl!
		const sc = this.activeStroke!
		const preset = sc.preset
		const baseRgb = parseHexRgb(sc.color)
		const bgRgb = parseHexRgb(sc.bgColor ?? '#ffffff')
		const sym = sc.symmetry ?? 'none'
		const wrap = sc.wrapMode ?? 'off'

		gl.bindVertexArray(this.vao)
		gl.viewport(0, 0, this.width, this.height)
		gl.enable(gl.BLEND)

		// 1. Stamp dabs into 3-Attachment MRT stroke accumulator FBO
		gl.bindFramebuffer(gl.FRAMEBUFFER, this.strokeFbo)
		gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1, gl.COLOR_ATTACHMENT2])
		gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
		gl.useProgram(this.progDab!)

		const grainTex = preset.grain.enabled
			? (() => {
					const custom = this.bitmapCanvasCache.get(preset.grain.grainId)
					return this.getOrUploadTexture(
						custom ? `bmp:${preset.grain.grainId}` : `grain:${preset.grain.grainId}`,
						custom ?? getGrainCanvas(preset.grain.grainId, 256),
						true
					)
				})()
			: this.dummyWhiteTex!

		const dualTex = preset.dual.enabled
			? this.resolveTipTexture(preset.dual.tipKind, preset.dual.hardness ?? 0.7, preset.dual.tipId)
					.tex
			: this.dummyWhiteTex!
		const isAbrDualCanvas = preset.dual.enabled && preset.sourceFormat === 'abr'
		const baseStrokeSize = Math.max(1, sc.overrideSize ?? preset.tip.size)

		gl.uniform2f(this.getLoc(this.progDab!, 'uCanvasSize'), this.width, this.height)
		gl.uniform1i(this.getLoc(this.progDab!, 'uTipTex'), 0)
		gl.uniform1i(this.getLoc(this.progDab!, 'uDualTex'), 1)
		gl.uniform1i(this.getLoc(this.progDab!, 'uGrainTex'), 2)
		gl.uniform1i(this.getLoc(this.progDab!, 'uFlipX'), preset.tip.flipX ? 1 : 0)
		gl.uniform1i(this.getLoc(this.progDab!, 'uFlipY'), preset.tip.flipY ? 1 : 0)
		gl.uniform1i(this.getLoc(this.progDab!, 'uDualEnabled'), preset.dual.enabled ? 1 : 0)
		gl.uniform1i(this.getLoc(this.progDab!, 'uDualBlend'), dualBlendToInt(preset.dual.blendMode))
		gl.uniform1f(this.getLoc(this.progDab!, 'uDualScale'), preset.dual.sizeRatio)
		gl.uniform1i(this.getLoc(this.progDab!, 'uDualCanvasMode'), isAbrDualCanvas ? 1 : 0)
		gl.uniform1f(
			this.getLoc(this.progDab!, 'uDualSizePx'),
			Math.max(4, baseStrokeSize * preset.dual.sizeRatio)
		)
		gl.uniform1f(this.getLoc(this.progDab!, 'uDualSpacing'), preset.dual.spacing)
		gl.uniform1f(this.getLoc(this.progDab!, 'uDualRoundness'), preset.dual.roundness)
		gl.uniform1f(this.getLoc(this.progDab!, 'uDualScatter'), preset.dual.scatter)
		gl.uniform1i(this.getLoc(this.progDab!, 'uDualFlip'), preset.dual.flip ? 1 : 0)
		gl.uniform1i(this.getLoc(this.progDab!, 'uDualFlipX'), preset.dual.flipX ? 1 : 0)
		gl.uniform1i(this.getLoc(this.progDab!, 'uDualFlipY'), preset.dual.flipY ? 1 : 0)
		gl.uniform1i(this.getLoc(this.progDab!, 'uNoise'), preset.tip.noise ? 1 : 0)
		gl.uniform1i(this.getLoc(this.progDab!, 'uGrainEnabled'), preset.grain.enabled ? 1 : 0)
		gl.uniform1i(this.getLoc(this.progDab!, 'uGrainMode'), preset.grain.mode === 'moving' ? 1 : 0)
		gl.uniform1f(this.getLoc(this.progDab!, 'uGrainScale'), preset.grain.scale)
		gl.uniform1f(this.getLoc(this.progDab!, 'uGrainContrast'), preset.grain.contrast)
		gl.uniform1f(this.getLoc(this.progDab!, 'uGrainBrightness'), preset.grain.brightness)
		gl.uniform1i(this.getLoc(this.progDab!, 'uGrainBlend'), grainBlendToInt(preset.grain.blendMode))
		gl.uniform1i(this.getLoc(this.progDab!, 'uGrainInvertTex'), preset.grain.invertTexture ? 1 : 0)
		gl.uniform1i(
			this.getLoc(this.progDab!, 'uGrainInvertAlpha'),
			preset.grain.invertForTransparency ? 1 : 0
		)

		gl.activeTexture(gl.TEXTURE1)
		gl.bindTexture(gl.TEXTURE_2D, dualTex)
		gl.activeTexture(gl.TEXTURE2)
		gl.bindTexture(gl.TEXTURE_2D, grainTex)

		const tipIds = preset.tip.tipIds && preset.tip.tipIds.length > 0 ? preset.tip.tipIds : null

		const wc = preset.watercolor ?? DEFAULT_BRUSH_WATERCOLOR
		const gravRad = (wc.gravityAngleDeg * Math.PI) / 180
		const gravX = Math.cos(gravRad)
		const gravY = Math.sin(gravRad)

		for (let i = 0; i < dabs.length; i++) {
			const dab = dabs[i]!
			const ep = evaluateDabParameters(
				preset,
				dab,
				this.strokeRand,
				sc.overrideSize,
				sc.overrideOpacity,
				sc.overrideFlow,
				sc.tiltSensitivity ?? 1
			)

			// Multi-Tip RGBA/bitmap cycling
			const chosenTipId = tipIds
				? preset.tip.tipCycleMode === 'random'
					? tipIds[Math.floor(hashRand01(dab.index, this.strokeRand) * tipIds.length)]
					: tipIds[dab.index % tipIds.length]
				: preset.tip.tipId
			const { tex: tipTex, isBitmap } = this.resolveTipTexture(
				preset.tip.kind,
				ep.hardness,
				chosenTipId
			)
			gl.activeTexture(gl.TEXTURE0)
			gl.bindTexture(gl.TEXTURE_2D, tipTex)
			gl.uniform1i(this.getLoc(this.progDab!, 'uUseBitmapTip'), isBitmap ? 1 : 0)
			gl.uniform1i(
				this.getLoc(this.progDab!, 'uColoredTip'),
				preset.tip.coloredTip && preset.tip.kind === 'bitmap' ? 1 : 0
			)
			const baseOpCeil = Math.max(0.01, sc.overrideOpacity ?? preset.opacity)
			const relOp = Math.max(0.04, Math.min(1, ep.opacity / baseOpCeil))
			gl.uniform1f(this.getLoc(this.progDab!, 'uHardness'), ep.hardness)
			gl.uniform1f(this.getLoc(this.progDab!, 'uFlow'), ep.flow)
			gl.uniform1f(this.getLoc(this.progDab!, 'uOpacityEnv'), relOp)
			gl.uniform1f(this.getLoc(this.progDab!, 'uWaterLoad'), wc.enabled ? ep.water : 0)
			gl.uniform1f(
				this.getLoc(this.progDab!, 'uDwellPool'),
				wc.enabled ? (dab.dwell ?? Math.max(0, 1 - dab.velocity / 0.45)) : 0
			)
			gl.uniform1f(this.getLoc(this.progDab!, 'uEdgePool'), wc.enabled ? ep.edgePool : 0)

			// Directional push vector for asymmetric watercolor pooling (pushed edge bundles, opposite lightens)
			let pxDir = Math.cos(dab.direction)
			let pyDir = Math.sin(dab.direction)
			if (wc.flowDriver === 'gravity') {
				pxDir = gravX
				pyDir = gravY
			} else if (wc.flowDriver === 'pen-tilt' && dab.tilt < 0.96) {
				pxDir = Math.cos(dab.azimuth)
				pyDir = Math.sin(dab.azimuth)
			} else if (wc.flowDriver === 'hybrid') {
				const tiltW = dab.tilt < 0.94 ? Math.min(0.65, (1 - dab.tilt) * 1.4) : 0
				const tx = Math.cos(dab.azimuth)
				const ty = Math.sin(dab.azimuth)
				const hx = pxDir * (1 - tiltW) + tx * tiltW + gravX * wc.gravityStrength * 0.4
				const hy = pyDir * (1 - tiltW) + ty * tiltW + gravY * wc.gravityStrength * 0.4
				const hLen = Math.hypot(hx, hy)
				if (hLen > 1e-4) {
					pxDir = hx / hLen
					pyDir = hy / hLen
				}
			}
			gl.uniform2f(this.getLoc(this.progDab!, 'uPushDir'), pxDir, pyDir)
			gl.uniform1f(this.getLoc(this.progDab!, 'uGrainDepth'), ep.grainDepth)

			// Honor PS Initial Direction (bVTy === 5) by locking heading to first moved dab
			if (preset.tip.initialDirection && this.strokeInitialDir === null && dab.distance > 0.5) {
				this.strokeInitialDir = dab.direction
			}
			const ribbonAngle =
				preset.tip.initialDirection && this.strokeInitialDir !== null
					? ep.angleRad + this.strokeInitialDir
					: ep.angleRad

			// Wet Color Smudge / 16-Strand Multi-Bristle Oil Ribbons + Natural Paint Load Depletion
			let dabRgb: [number, number, number] = baseRgb
			const useMultiBristle = Boolean(preset.wet.enabled && preset.wet.multiBristle && !sc.erase)
			const loadDryness =
				preset.wet.enabled && !sc.erase
					? computeOilLoadDryness(dab.distance, ep.size, preset.wet)
					: 0

			if (useMultiBristle) {
				const spacingScale = Math.max(0.18, Math.min(1, (preset.tip.spacing || 0.1) / 0.2))
				const strip =
					this.pickupPixels && this.pickupW > 0 && this.pickupH > 0
						? sampleBristleStripFromRgba(
								this.pickupPixels,
								this.pickupW,
								this.pickupH,
								this.width,
								this.height,
								dab.x,
								dab.y,
								ep.size,
								ep.roundness,
								ribbonAngle
							)
						: new Array<[number, number, number] | null>(OIL_BRISTLE_STRANDS).fill(null)
				const stepRes = stepMultiBristleOilMix(
					this.multiBristleState,
					baseRgb,
					strip,
					preset.wet,
					ep.mix,
					spacingScale,
					loadDryness,
					this.bristleUniformBuf
				)
				if (!stepRes.anyPaint) continue
				dabRgb = stepRes.avgRgb
				if (
					Math.abs(ep.hueShift) > 1e-4 ||
					Math.abs(ep.satShift) > 1e-4 ||
					Math.abs(ep.lumShift) > 1e-4
				) {
					for (let s = 0; s < OIL_BRISTLE_STRANDS; s++) {
						const o = s * 4
						const shifted = shiftRgbHsl(
							[
								this.bristleUniformBuf[o]!,
								this.bristleUniformBuf[o + 1]!,
								this.bristleUniformBuf[o + 2]!
							],
							ep.hueShift,
							ep.satShift,
							ep.lumShift
						)
						this.bristleUniformBuf[o] = shifted[0]
						this.bristleUniformBuf[o + 1] = shifted[1]
						this.bristleUniformBuf[o + 2] = shifted[2]
					}
				}
				gl.uniform1i(this.getLoc(this.progDab!, 'uMultiBristle'), 1)
				gl.uniform4fv(this.getLoc(this.progDab!, 'uBristleColor[0]'), this.bristleUniformBuf)
				gl.uniform1f(
					this.getLoc(this.progDab!, 'uRibbonStrength'),
					preset.wet.ribbonStrength ?? 0.88
				)
				gl.uniform1f(this.getLoc(this.progDab!, 'uLoadDryness'), loadDryness)
			} else {
				gl.uniform1i(this.getLoc(this.progDab!, 'uMultiBristle'), 0)
				gl.uniform1f(this.getLoc(this.progDab!, 'uRibbonStrength'), 0)
				gl.uniform1f(this.getLoc(this.progDab!, 'uLoadDryness'), loadDryness)
				if (preset.wet.enabled && !sc.erase) {
					const sampled = this.sampleCanvasPickupRgb(dab.x, dab.y, ep.size)
					const spacingScale = Math.max(0.18, Math.min(1, (preset.tip.spacing || 0.1) / 0.2))
					const mixed = stepWetBristleMix(
						this.wetState,
						baseRgb,
						sampled,
						preset.wet,
						ep.mix,
						spacingScale
					)
					if (!mixed) continue
					dabRgb = mixed
				}
			}
			if (preset.colorDynamics.enabled && !sc.erase) {
				const cd = preset.colorDynamics
				if (cd.fgBgJitter > 0.001) {
					const mixFg = hashRand01(dab.index + 3, this.strokeRand + 7) * cd.fgBgJitter
					dabRgb = [
						dabRgb[0] + (bgRgb[0] - dabRgb[0]) * mixFg,
						dabRgb[1] + (bgRgb[1] - dabRgb[1]) * mixFg,
						dabRgb[2] + (bgRgb[2] - dabRgb[2]) * mixFg
					]
				}
			}
			dabRgb = shiftRgbHsl(dabRgb, ep.hueShift, ep.satShift, ep.lumShift)
			gl.uniform3f(this.getLoc(this.progDab!, 'uColor'), dabRgb[0], dabRgb[1], dabRgb[2])

			const count = Math.max(1, Math.min(12, Math.round(preset.tip.count)))

			for (let ci = 0; ci < count; ci++) {
				const r1 = hashRand01(dab.index * 17 + ci, this.strokeRand + 3) * 2 - 1
				const r2 = hashRand01(dab.index * 17 + ci, this.strokeRand + 19) * 2 - 1
				// Photoshop Scatter: bothAxes=false scatters perpendicular to stroke heading!
				let jx: number
				let jy: number
				if (preset.tip.scatterBothAxes === false) {
					const perpX = -Math.sin(dab.direction)
					const perpY = Math.cos(dab.direction)
					const sDist = r1 * ep.scatterX * ep.size * 0.5
					jx = perpX * sDist
					jy = perpY * sDist
				} else {
					const scale = preset.sourceFormat === 'abr' ? 0.5 : 1
					jx = r1 * ep.scatterX * ep.size * scale
					jy = r2 * ep.scatterY * ep.size * scale
				}
				const symPts = computeSymmetryPoints(dab.x + jx, dab.y + jy, this.width, this.height, sym)

				// Photoshop Shape Dynamics per-dab random Flip X / Flip Y Jitter
				if (preset.tip.flipXJitter || preset.tip.flipYJitter) {
					const fxRand = preset.tip.flipXJitter
						? hashRand01(dab.index * 23 + ci, this.strokeRand + 41) > 0.5
						: false
					const fyRand = preset.tip.flipYJitter
						? hashRand01(dab.index * 29 + ci, this.strokeRand + 59) > 0.5
						: false
					gl.uniform1i(this.getLoc(this.progDab!, 'uFlipX'), preset.tip.flipX !== fxRand ? 1 : 0)
					gl.uniform1i(this.getLoc(this.progDab!, 'uFlipY'), preset.tip.flipY !== fyRand ? 1 : 0)
				}

				gl.uniform1f(
					this.getLoc(this.progDab!, 'uDualAngle'),
					isAbrDualCanvas
						? (preset.dual.angle * Math.PI) / 180
						: (preset.dual.angle * Math.PI) / 180 + r1 * preset.dual.scatter * 1.4
				)
				gl.uniform2f(
					this.getLoc(this.progDab!, 'uDualOffset'),
					r1 * 0.25 * preset.dual.scatter,
					r2 * 0.25 * preset.dual.scatter
				)

				for (const sp of symPts) {
					const pts =
						wrap !== 'off'
							? computeWrappedDabPoints(sp.x, sp.y, ep.size * 0.7, this.width, this.height, wrap)
							: [sp]
					for (const wp of pts) {
						gl.uniform2f(this.getLoc(this.progDab!, 'uCenter'), wp.x, wp.y)
						gl.uniform1f(this.getLoc(this.progDab!, 'uSize'), ep.size)
						gl.uniform1f(this.getLoc(this.progDab!, 'uRoundness'), ep.roundness)
						gl.uniform1f(this.getLoc(this.progDab!, 'uAngle'), ribbonAngle)
						gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
					}
				}
			}
		}

		// 2. Deposit / scrape lazy 3D Impasto heightmap if enabled
		if (preset.impasto.enabled && !sc.erase && this.impastoFbo) {
			gl.bindFramebuffer(gl.FRAMEBUFFER, this.impastoFbo)
			if (preset.impasto.scrape) {
				gl.blendEquation(gl.FUNC_REVERSE_SUBTRACT)
				gl.blendFunc(gl.ONE, gl.ONE)
			} else {
				gl.blendEquation(gl.FUNC_ADD)
				gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
			}
			gl.useProgram(this.progImpastoDab!)
			gl.uniform2f(this.getLoc(this.progImpastoDab!, 'uCanvasSize'), this.width, this.height)
			gl.uniform1i(this.getLoc(this.progImpastoDab!, 'uTipTex'), 0)
			gl.uniform1f(this.getLoc(this.progImpastoDab!, 'uHardness'), preset.tip.hardness)
			gl.uniform1f(this.getLoc(this.progImpastoDab!, 'uDepth'), preset.impasto.depth)
			gl.uniform1f(
				this.getLoc(this.progImpastoDab!, 'uRidgeSharpness'),
				preset.impasto.ridgeSharpness
			)
			gl.uniform1i(this.getLoc(this.progImpastoDab!, 'uScrape'), preset.impasto.scrape ? 1 : 0)
			const { tex: impTip } = this.resolveTipTexture(
				preset.tip.kind,
				preset.tip.hardness,
				preset.tip.tipId
			)
			gl.activeTexture(gl.TEXTURE0)
			gl.bindTexture(gl.TEXTURE_2D, impTip)
			gl.uniform1i(this.getLoc(this.progImpastoDab!, 'uUseBitmapTip'), 1)

			for (const dab of dabs) {
				const ep = evaluateDabParameters(
					preset,
					dab,
					this.strokeRand,
					sc.overrideSize,
					sc.overrideOpacity,
					sc.overrideFlow,
					sc.tiltSensitivity ?? 1
				)
				const symPts = computeSymmetryPoints(dab.x, dab.y, this.width, this.height, sym)
				const impDry = preset.wet.enabled
					? computeOilLoadDryness(dab.distance, ep.size, preset.wet)
					: 0
				gl.uniform1f(
					this.getLoc(this.progImpastoDab!, 'uDepth'),
					ep.impastoDepth * (1 - impDry * 0.72)
				)
				for (const sp of symPts) {
					gl.uniform2f(this.getLoc(this.progImpastoDab!, 'uCenter'), sp.x, sp.y)
					gl.uniform1f(this.getLoc(this.progImpastoDab!, 'uSize'), ep.size)
					gl.uniform1f(this.getLoc(this.progImpastoDab!, 'uRoundness'), ep.roundness)
					gl.uniform1f(this.getLoc(this.progImpastoDab!, 'uAngle'), ep.angleRad)
					gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
				}
			}
			gl.blendEquation(gl.FUNC_ADD)
		}

		// 3. Composite stroke accumulator onto working color FBO (enforces Opacity ceiling!)
		// Deferred during high-frequency pointermove so Viewport flushes once per display frame.
		if (deferFlush) {
			this.strokeCompositeDirty = true
		} else {
			this.strokeCompositeDirty = false
			this.compositeStrokeToWork(sc)
			this.presentToCanvas()
		}
	}

	private resolvePaperTexture(substrate?: DocumentPaperSubstrate): {
		tex: WebGLTexture
		scale: number
		tooth: number
		absorbency: number
	} {
		const sub = substrate ?? this.lastPaperSubstrate ?? DEFAULT_DOCUMENT_PAPER_SUBSTRATE
		if (sub.id === 'off') {
			return { tex: this.dummyWhiteTex!, scale: 1, tooth: 0, absorbency: 0.2 }
		}
		const meta = PAPER_SUBSTRATE_LIST.find((p) => p.id === sub.id)
		const grainId = meta?.grainId ?? 'paper-cold'
		const tex = this.getOrUploadTexture(`grain:${grainId}`, getGrainCanvas(grainId, 256), true)
		return {
			tex,
			scale: Math.max(0.25, sub.scale || 1),
			tooth: Math.max(0, Math.min(1, sub.tooth)),
			absorbency: Math.max(0, Math.min(1, sub.absorbency))
		}
	}

	private buildWetStepParams(
		wc: BrushWatercolorSettings,
		substrate?: DocumentPaperSubstrate
	): WetPaperStepParams {
		const paper = this.resolvePaperTexture(substrate)
		const gRad = (wc.gravityAngleDeg * Math.PI) / 180
		return {
			paperTex: paper.tex,
			canvasW: this.width,
			canvasH: this.height,
			paperScale: paper.scale,
			paperTooth: paper.tooth,
			paperAbsorbency: paper.absorbency,
			bleedSpeed: wc.bleedSpeed,
			dryingSpeed: wc.dryingSpeed,
			backrunBloom: wc.backrunBloom,
			edgePool: wc.edgePooling,
			granulation: wc.granulation,
			glazeTransparency: wc.glazeTransparency,
			gravityVec: [Math.cos(gRad) * wc.gravityStrength, Math.sin(gRad) * wc.gravityStrength]
		}
	}

	private compositeStrokeToWork(sc: GpuStrokeContext): void {
		const gl = this.gl!
		const wc = sc.preset.watercolor ?? DEFAULT_BRUSH_WATERCOLOR
		const wcActive = Boolean(wc.enabled && !sc.erase)
		const paper = wc.useDocumentPaper
			? this.resolvePaperTexture(sc.paperSubstrate)
			: {
					tex: this.getOrUploadTexture(
						`grain:${sc.preset.grain.grainId || 'paper-cold'}`,
						getGrainCanvas(sc.preset.grain.grainId || 'paper-cold', 256),
						true
					),
					scale: Math.max(0.25, sc.preset.grain.scale || 1),
					tooth: Math.max(0, Math.min(1, sc.preset.grain.depth || 0.6)),
					absorbency: 0.55
				}
		const wcModeInt =
			wc.depositionMode === 'optical-glaze'
				? 1
				: wc.depositionMode === 'water-push'
					? 2
					: wc.depositionMode === 'pigment-lift'
						? 3
						: wc.depositionMode === 'water-wet'
							? 4
							: 0
		const gRad = (wc.gravityAngleDeg * Math.PI) / 180

		gl.disable(gl.BLEND)
		gl.bindFramebuffer(gl.FRAMEBUFFER, this.workFbo)
		gl.viewport(0, 0, this.width, this.height)
		gl.useProgram(this.progComp!)
		gl.activeTexture(gl.TEXTURE0)
		gl.bindTexture(gl.TEXTURE_2D, this.baseTex)
		gl.activeTexture(gl.TEXTURE1)
		gl.bindTexture(gl.TEXTURE_2D, this.strokeTex)
		gl.activeTexture(gl.TEXTURE2)
		gl.bindTexture(gl.TEXTURE_2D, this.strokePhysTex)
		gl.activeTexture(gl.TEXTURE3)
		gl.bindTexture(gl.TEXTURE_2D, this.strokeFlowTex)
		gl.activeTexture(gl.TEXTURE4)
		gl.bindTexture(gl.TEXTURE_2D, paper.tex)
		gl.activeTexture(gl.TEXTURE5)
		gl.bindTexture(gl.TEXTURE_2D, this.selMaskTex ?? this.dummyWhiteTex)

		gl.uniform1i(this.getLoc(this.progComp!, 'uBaseTex'), 0)
		gl.uniform1i(this.getLoc(this.progComp!, 'uStrokeTex'), 1)
		gl.uniform1i(this.getLoc(this.progComp!, 'uStrokePhysTex'), 2)
		gl.uniform1i(this.getLoc(this.progComp!, 'uStrokeFlowTex'), 3)
		gl.uniform1i(this.getLoc(this.progComp!, 'uPaperTex'), 4)
		gl.uniform1i(this.getLoc(this.progComp!, 'uSelMaskTex'), 5)
		gl.uniform2f(this.getLoc(this.progComp!, 'uCanvasSize'), this.width, this.height)
		gl.uniform1f(this.getLoc(this.progComp!, 'uOpacity'), sc.overrideOpacity ?? sc.preset.opacity)
		gl.uniform1f(this.getLoc(this.progComp!, 'uWetEdges'), sc.preset.wetEdges)
		gl.uniform1i(this.getLoc(this.progComp!, 'uBuildup'), sc.preset.buildup ? 1 : 0)
		gl.uniform1i(
			this.getLoc(this.progComp!, 'uSpectralMix'),
			sc.preset.spectralBlend || (sc.preset.wet.enabled && sc.preset.wet.spectralPigment) ? 1 : 0
		)
		gl.uniform1i(this.getLoc(this.progComp!, 'uErase'), sc.erase ? 1 : 0)
		gl.uniform1i(this.getLoc(this.progComp!, 'uAlphaLock'), sc.alphaLock ? 1 : 0)
		gl.uniform1i(this.getLoc(this.progComp!, 'uHasSelection'), sc.hasSelection ? 1 : 0)

		gl.uniform1i(this.getLoc(this.progComp!, 'uWcEnabled'), wcActive ? 1 : 0)
		gl.uniform1i(this.getLoc(this.progComp!, 'uWcMode'), wcModeInt)
		gl.uniform1f(this.getLoc(this.progComp!, 'uWcEdgePool'), wc.edgePooling)
		gl.uniform1f(this.getLoc(this.progComp!, 'uWcRimWidthPx'), wc.rimWidthPx)
		gl.uniform1f(this.getLoc(this.progComp!, 'uWcInteriorDepletion'), wc.interiorDepletion)
		gl.uniform1f(this.getLoc(this.progComp!, 'uWcTerminalBead'), wc.terminalBead)
		gl.uniform1f(this.getLoc(this.progComp!, 'uWcAsymmetricPush'), wc.asymmetricPush)
		gl.uniform1f(this.getLoc(this.progComp!, 'uWcOppositeLighten'), wc.oppositeLighten)
		gl.uniform2f(this.getLoc(this.progComp!, 'uWcGravityDir'), Math.cos(gRad), Math.sin(gRad))
		gl.uniform1f(this.getLoc(this.progComp!, 'uWcGravityMix'), wc.gravityStrength)
		gl.uniform1f(this.getLoc(this.progComp!, 'uWcGranulation'), wc.granulation)
		gl.uniform1f(this.getLoc(this.progComp!, 'uWcPaperWarp'), wc.paperWarp)
		gl.uniform1f(this.getLoc(this.progComp!, 'uWcGlazeTransparency'), wc.glazeTransparency)
		gl.uniform1f(this.getLoc(this.progComp!, 'uPaperScale'), paper.scale)
		gl.uniform1f(this.getLoc(this.progComp!, 'uPaperTooth'), paper.tooth)

		gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
		gl.bindFramebuffer(gl.FRAMEBUFFER, null)
	}

	private showWaterSheenPref = true

	private ensureWetSim(): WetPaperSim | null {
		if (!this.gl || !this.vao) return null
		if (!this.wetSim) {
			this.wetSim = new WetPaperSim(this.gl, this.vao, this.width, this.height)
			this.wetSim.setShowWaterSheen(this.showWaterSheenPref)
		}
		return this.wetSim
	}

	public getWetPaperStatus(): WetPaperStatus {
		return (
			this.wetSim?.getStatus() ?? {
				active: false,
				wetnessPct: 0,
				paused: false,
				keepWet: false,
				showWaterSheen: this.showWaterSheenPref
			}
		)
	}

	public isWetSimActive(): boolean {
		return Boolean(this.wetSim?.isActive())
	}

	public setWetPaperPaused(paused: boolean): void {
		this.wetSim?.setPaused(paused)
	}

	public setWetPaperKeepWet(keepWet: boolean): void {
		this.wetSim?.setKeepWet(keepWet)
	}

	public setWetPaperShowSheen(show: boolean): void {
		this.showWaterSheenPref = show
		this.wetSim?.setShowWaterSheen(show)
		if (this.wetSim?.isActive()) {
			this.presentToCanvas()
		}
	}

	public reWetPaper(amount = 0.42, substrate?: DocumentPaperSubstrate): void {
		const sim = this.ensureWetSim()
		if (!sim) return
		const params = this.buildWetStepParams(this.lastWcSettings, substrate)
		sim.reWetMist(amount, params)
		this.presentToCanvas()
	}

	/**
	 * Steps Tier-2 Live Wet-Paper Diffusion by one frame (~0.35 ms) and updates `this.canvas`.
	 * When Smart Auto-Settle completes, bakes cleanly into `workFbo` and returns `'settled'`.
	 */
	public stepWetPaper(dtSec: number): 'idle' | 'still-wet' | 'settled' {
		if (!this.gl || !this.wetSim || !this.wetSim.isActive()) return 'idle'
		const res = this.wetSim.step(dtSec)
		if (res === 'settled') {
			this.bakeWetPaperNow()
			return 'settled'
		}
		this.presentToCanvas()
		return res
	}

	/** Immediately bakes all suspended live wet pigment into `workFbo` and dries the paper cleanly. */
	public bakeWetPaperNow(): HTMLCanvasElement | null {
		if (!this.gl || !this.wetSim || !this.wetSim.isActive() || !this.workTex || !this.baseFbo) {
			return this.lastCleanCanvas
		}
		const gl = this.gl
		// Composite workTex + wetPigment -> baseFbo, then copy back into workFbo
		this.wetSim.compositeWithWork({
			targetFbo: this.baseFbo,
			workTex: this.workTex,
			canvasW: this.width,
			canvasH: this.height,
			flipY: false,
			depositFactor: 1
		})
		gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.baseFbo)
		gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.workFbo)
		gl.blitFramebuffer(
			0,
			0,
			this.width,
			this.height,
			0,
			0,
			this.width,
			this.height,
			gl.COLOR_BUFFER_BIT,
			gl.NEAREST
		)
		gl.bindFramebuffer(gl.FRAMEBUFFER, null)
		this.wetSim.clear()
		this.presentToCanvas()
		const clean = this.renderCleanWorkToCanvas()
		this.lastCleanCanvas = clean
		if (clean) this.updatePickupCanvas(clean)
		return clean
	}

	private presentToCanvas(): void {
		const gl = this.gl
		if (!gl) return
		const activeWc = this.activeStroke?.preset.watercolor
		const isActiveWaterStroke = Boolean(
			this.activeStroke &&
			!this.activeStroke.erase &&
			activeWc?.enabled &&
			(activeWc.depositionMode === 'water-wet' || activeWc.depositionMode === 'water-push')
		)
		if ((this.wetSim?.isActive() || isActiveWaterStroke) && this.workTex) {
			const sim = this.ensureWetSim()
			if (sim) {
				sim.compositeWithWork({
					targetFbo: null,
					workTex: this.workTex,
					canvasW: this.width,
					canvasH: this.height,
					flipY: true,
					depositFactor: 1,
					previewWaterTex: isActiveWaterStroke ? this.strokeTex : null,
					previewWaterAmt:
						isActiveWaterStroke && activeWc ? Math.max(0.4, activeWc.waterAmount) : 0,
					params:
						isActiveWaterStroke && activeWc && this.activeStroke
							? this.buildWetStepParams(activeWc, this.activeStroke.paperSubstrate)
							: undefined
				})
				return
			}
		}
		// Keep impasto sheen active whenever the layer has height data (even when painting with a non-3D brush).
		const applySheen = this.hasImpastoData && Boolean(this.impastoTex)
		gl.bindFramebuffer(gl.FRAMEBUFFER, null)
		gl.viewport(0, 0, this.width, this.height)
		gl.disable(gl.BLEND)
		gl.bindVertexArray(this.vao)

		if (applySheen && this.impastoTex) {
			gl.useProgram(this.progImpastoSheen!)
			gl.activeTexture(gl.TEXTURE0)
			gl.bindTexture(gl.TEXTURE_2D, this.workTex)
			gl.activeTexture(gl.TEXTURE1)
			gl.bindTexture(gl.TEXTURE_2D, this.impastoTex)
			gl.uniform1i(this.getLoc(this.progImpastoSheen!, 'uColorTex'), 0)
			gl.uniform1i(this.getLoc(this.progImpastoSheen!, 'uHeightTex'), 1)
			gl.uniform2f(
				this.getLoc(this.progImpastoSheen!, 'uTexelSize'),
				1 / Math.max(1, this.width),
				1 / Math.max(1, this.height)
			)
			// Match baked normal strength & LAYER_FRAG flat-mode gloss 1:1 (zero jump on release).
			gl.uniform1f(this.getLoc(this.progImpastoSheen!, 'uGloss'), 0.42)
			gl.uniform1f(this.getLoc(this.progImpastoSheen!, 'uStrength'), this.lastImpastoStrength)
			gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
		} else {
			gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.workFbo)
			gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null)
			gl.blitFramebuffer(
				0,
				0,
				this.width,
				this.height,
				0,
				this.height,
				this.width,
				0,
				gl.COLOR_BUFFER_BIT,
				gl.NEAREST
			)
		}
		gl.bindFramebuffer(gl.FRAMEBUFFER, null)
	}

	private stampDabsCanvas2D(dabs: readonly InterpolatedDab[]): void {
		const ctx = this.ctx2d!
		const sc = this.activeStroke!
		const preset = sc.preset
		const baseRgb = parseHexRgb(sc.color)
		for (const dab of dabs) {
			const ep = evaluateDabParameters(
				preset,
				dab,
				this.strokeRand,
				sc.overrideSize,
				sc.overrideOpacity,
				sc.overrideFlow,
				sc.tiltSensitivity ?? 1
			)
			const rgb = shiftRgbHsl(baseRgb, ep.hueShift, ep.satShift, ep.lumShift)
			ctx.save()
			ctx.globalCompositeOperation = sc.erase
				? 'destination-out'
				: sc.alphaLock
					? 'source-atop'
					: 'source-over'
			ctx.globalAlpha = Math.max(0.01, Math.min(1, ep.opacity * ep.flow))
			ctx.translate(dab.x, dab.y)
			ctx.rotate(ep.angleRad)
			ctx.scale(1, Math.max(0.08, ep.roundness))
			ctx.fillStyle = rgbToHex(rgb[0], rgb[1], rgb[2])
			ctx.beginPath()
			ctx.arc(0, 0, ep.size * 0.5, 0, Math.PI * 2)
			ctx.fill()
			ctx.restore()
		}
	}

	public endStroke(): void {
		if (this.gl && this.strokeCompositeDirty) {
			this.flushStrokeFrame()
		}
		const sc = this.activeStroke
		const wc = sc?.preset.watercolor
		const isWaterWet = Boolean(wc?.enabled && wc.depositionMode === 'water-wet')
		const isWaterPush = Boolean(wc?.enabled && wc.depositionMode === 'water-push')
		const wasWetActive = Boolean(this.wetSim?.isActive())
		const shouldInjectWet = Boolean(
			this.gl &&
			this.dirty &&
			sc &&
			!sc.erase &&
			wc?.enabled &&
			(wc.liveDiffusion > 0.01 || isWaterWet || isWaterPush || wasWetActive)
		)

		if (
			shouldInjectWet &&
			sc &&
			wc &&
			this.strokeTex &&
			this.strokePhysTex &&
			this.strokeFlowTex &&
			this.baseTex &&
			this.workTex &&
			this.workFbo &&
			this.baseFbo &&
			this.strokeFbo
		) {
			const sim = this.ensureWetSim()
			if (sim) {
				const gl = this.gl!
				const waterMode: 0 | 1 | 2 = isWaterWet ? 2 : isWaterPush ? 1 : 0
				const wetRegionOnly = waterMode === 0 && wc.liveDiffusion <= 0.01 && wasWetActive
				const strokeOp = sc.overrideOpacity ?? sc.preset.opacity
				const fullLive = waterMode === 0 && !wetRegionOnly
				if (fullLive) {
					// Transfer live-diffusion strokes cleanly from baseFbo -> WetPaperSim (zero double-deposit!)
					gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.baseFbo)
					gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.workFbo)
					gl.blitFramebuffer(
						0,
						0,
						this.width,
						this.height,
						0,
						0,
						this.width,
						this.height,
						gl.COLOR_BUFFER_BIT,
						gl.NEAREST
					)
					gl.bindFramebuffer(gl.FRAMEBUFFER, null)
				}

				const effectiveWc: BrushWatercolorSettings = wetRegionOnly
					? {
							...wc,
							bleedSpeed: Math.max(0.56, wc.bleedSpeed),
							dryingSpeed: Math.min(0.42, wc.dryingSpeed || 0.42)
						}
					: wc
				const params = this.buildWetStepParams(effectiveWc, sc.paperSubstrate)
				const waterBoost = Math.max(0.28, wc.waterAmount)
				const redissolveStrength = isWaterWet ? 0.42 : 0

				const prevWaterTex = sim.injectStroke({
					strokeTex: this.strokeTex,
					strokePhysTex: this.strokePhysTex,
					strokeFlowTex: this.strokeFlowTex,
					workTex: isWaterWet ? this.baseTex : null,
					injectWeight: waterMode !== 0 ? 0 : strokeOp,
					waterBoost,
					waterMode,
					wetRegionOnly,
					redissolveStrength,
					params
				})

				if (wetRegionOnly && prevWaterTex) {
					// Split dry-paper watercolor strokes 1:1: crisp on dry paper, live fluid inside wet puddle!
					gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.workFbo)
					gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.strokeFbo)
					gl.drawBuffers([gl.COLOR_ATTACHMENT0])
					gl.blitFramebuffer(
						0,
						0,
						this.width,
						this.height,
						0,
						0,
						this.width,
						this.height,
						gl.COLOR_BUFFER_BIT,
						gl.NEAREST
					)
					gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1, gl.COLOR_ATTACHMENT2])
					gl.bindFramebuffer(gl.FRAMEBUFFER, null)

					sim.applyMaskRestore({
						targetFbo: this.workFbo,
						canvasW: this.width,
						canvasH: this.height,
						restoreMode: 0,
						baseTex: this.baseTex,
						newWorkTex: this.strokeTex,
						maskTex: prevWaterTex,
						physTex: this.strokePhysTex,
						waterBoost: 1,
						redissolveStrength: 0
					})
				} else if (isWaterWet && redissolveStrength > 0.001) {
					// Conserve dry pigment 1:1 when Water Brush re-dissolves dried strokes into live fluid
					sim.applyMaskRestore({
						targetFbo: this.workFbo,
						canvasW: this.width,
						canvasH: this.height,
						restoreMode: 1,
						baseTex: this.baseTex,
						newWorkTex: this.baseTex,
						maskTex: this.strokeTex,
						physTex: this.strokePhysTex,
						waterBoost,
						redissolveStrength
					})
				}

				// Clear activeStroke BEFORE presentToCanvas so previewWaterTex stops overlaying committed water
				this.activeStroke = null
				this.dirty = false
				this.strokeCompositeDirty = false
				this.presentToCanvas()
				// Produce a clean snapshot combining work + current wet pigment (with ZERO water sheen!)
				const cleanCanvas = this.renderCompositedWetWorkToCanvas()
				this.lastCleanCanvas = cleanCanvas
				if (cleanCanvas) this.updatePickupCanvas(cleanCanvas)
				this.hasExportedImpasto = this.hasImpastoData
				return
			}
		}

		if (this.gl && this.dirty) {
			const cleanCanvas = this.renderCleanWorkToCanvas()
			this.lastCleanCanvas = cleanCanvas
			if (cleanCanvas) this.updatePickupCanvas(cleanCanvas)
			this.hasExportedImpasto = this.hasImpastoData
		} else {
			this.lastCleanCanvas = null
		}
		this.activeStroke = null
		this.dirty = false
		this.strokeCompositeDirty = false
	}

	private renderCompositedWetWorkToCanvas(): HTMLCanvasElement | null {
		if (!this.gl || !this.wetSim || !this.workTex || !this.baseFbo) {
			return this.renderCleanWorkToCanvas()
		}
		const gl = this.gl
		// Temporarily composite work + wet into baseFbo and read straight alpha cleanly
		this.wetSim.compositeWithWork({
			targetFbo: this.baseFbo,
			workTex: this.workTex,
			canvasW: this.width,
			canvasH: this.height,
			flipY: false,
			depositFactor: 1
		})
		const pixels = new Uint8Array(this.width * this.height * 4)
		gl.bindFramebuffer(gl.FRAMEBUFFER, this.baseFbo)
		gl.readPixels(0, 0, this.width, this.height, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
		gl.bindFramebuffer(gl.FRAMEBUFFER, null)

		const out = document.createElement('canvas')
		out.width = this.width
		out.height = this.height
		const ctx = out.getContext('2d')
		if (!ctx) return null
		const img = ctx.createImageData(this.width, this.height)
		const dst = img.data
		for (let i = 0; i < pixels.length; i += 4) {
			const a = pixels[i + 3]!
			if (a === 0) continue
			if (a === 255) {
				dst[i] = pixels[i]!
				dst[i + 1] = pixels[i + 1]!
				dst[i + 2] = pixels[i + 2]!
				dst[i + 3] = 255
			} else {
				const invA = 255 / a
				dst[i] = Math.min(255, Math.round(pixels[i]! * invA))
				dst[i + 1] = Math.min(255, Math.round(pixels[i + 1]! * invA))
				dst[i + 2] = Math.min(255, Math.round(pixels[i + 2]! * invA))
				dst[i + 3] = a
			}
		}
		ctx.putImageData(img, 0, 0)
		return out
	}

	/**
	 * Reads clean, un-sheened premultiplied RGBA pixels from `workFbo`, un-premultiplies
	 * straight alpha cleanly, and draws them top-down onto a 2D canvas so `IMPASTO_FLAT_SHEEN_FRAG`
	 * never compounds brightness into saved `layer.srcDataUrl` pixels across repeated strokes.
	 */
	private renderCleanWorkToCanvas(): HTMLCanvasElement | null {
		if (!this.gl || !this.workFbo || typeof document === 'undefined') return null
		const gl = this.gl
		const pixels = new Uint8Array(this.width * this.height * 4)
		gl.bindFramebuffer(gl.FRAMEBUFFER, this.workFbo)
		gl.readPixels(0, 0, this.width, this.height, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
		gl.bindFramebuffer(gl.FRAMEBUFFER, null)

		const out = document.createElement('canvas')
		out.width = this.width
		out.height = this.height
		const ctx = out.getContext('2d')
		if (!ctx) return null
		const img = ctx.createImageData(this.width, this.height)
		const dst = img.data
		for (let i = 0; i < pixels.length; i += 4) {
			const a = pixels[i + 3]!
			if (a === 0) continue
			if (a === 255) {
				dst[i] = pixels[i]!
				dst[i + 1] = pixels[i + 1]!
				dst[i + 2] = pixels[i + 2]!
				dst[i + 3] = 255
			} else {
				const invA = 255 / a
				dst[i] = Math.min(255, Math.round(pixels[i]! * invA))
				dst[i + 1] = Math.min(255, Math.round(pixels[i + 1]! * invA))
				dst[i + 2] = Math.min(255, Math.round(pixels[i + 2]! * invA))
				dst[i + 3] = a
			}
		}
		ctx.putImageData(img, 0, 0)
		return out
	}

	public exportColorDataUrl(): string {
		if (this.lastCleanCanvas) {
			return this.lastCleanCanvas.toDataURL('image/png')
		}
		if (this.gl && this.workFbo) {
			const clean = this.renderCleanWorkToCanvas()
			if (clean) {
				this.lastCleanCanvas = clean
				return clean.toDataURL('image/png')
			}
		}
		return this.canvas.toDataURL('image/png')
	}

	/**
	 * Exports the lazy per-layer 3D Impasto Heightmap PNG (null if no impasto was painted).
	 */
	public exportImpastoHeightDataUrl(): string | null {
		if (!this.gl || !this.hasExportedImpasto || !this.impastoFbo) return null
		const gl = this.gl
		const pixels = new Uint8Array(this.width * this.height * 4)
		gl.bindFramebuffer(gl.FRAMEBUFFER, this.impastoFbo)
		gl.readPixels(0, 0, this.width, this.height, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
		gl.bindFramebuffer(gl.FRAMEBUFFER, null)
		const out = document.createElement('canvas')
		out.width = this.width
		out.height = this.height
		const ctx = out.getContext('2d')
		if (!ctx) return null
		const img = ctx.createImageData(this.width, this.height)
		img.data.set(pixels)
		ctx.putImageData(img, 0, 0)
		return out.toDataURL('image/png')
	}

	/**
	 * Generates a live RNM-combined tangent-space normal + cavity AO PNG data URL from
	 * the layer's Impasto Heightmap (optionally blended with an existing AI normal map).
	 */
	public bakeImpastoCombinedNormalDataUrl(strength = this.lastImpastoStrength): string | null {
		if (!this.gl || !this.hasImpastoData || !this.impastoTex || !this.impastoNormFbo) return null
		this.lastImpastoStrength = strength
		const gl = this.gl
		gl.bindVertexArray(this.vao)
		gl.bindFramebuffer(gl.FRAMEBUFFER, this.impastoNormFbo)
		gl.viewport(0, 0, this.width, this.height)
		gl.disable(gl.BLEND)
		gl.useProgram(this.progImpastoNorm!)
		gl.activeTexture(gl.TEXTURE0)
		gl.bindTexture(gl.TEXTURE_2D, this.impastoTex)
		gl.activeTexture(gl.TEXTURE1)
		gl.bindTexture(gl.TEXTURE_2D, this.dummyWhiteTex)
		gl.uniform1i(this.getLoc(this.progImpastoNorm!, 'uHeightTex'), 0)
		gl.uniform1i(this.getLoc(this.progImpastoNorm!, 'uBaseNormalTex'), 1)
		gl.uniform1i(this.getLoc(this.progImpastoNorm!, 'uHasBaseNormal'), 0)
		gl.uniform2f(
			this.getLoc(this.progImpastoNorm!, 'uTexelSize'),
			1 / Math.max(1, this.width),
			1 / Math.max(1, this.height)
		)
		gl.uniform1f(this.getLoc(this.progImpastoNorm!, 'uStrength'), strength)
		gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)

		const pixels = new Uint8Array(this.width * this.height * 4)
		gl.readPixels(0, 0, this.width, this.height, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
		gl.bindFramebuffer(gl.FRAMEBUFFER, null)
		const out = document.createElement('canvas')
		out.width = this.width
		out.height = this.height
		const ctx = out.getContext('2d')
		if (!ctx) return null
		const img = ctx.createImageData(this.width, this.height)
		img.data.set(pixels)
		ctx.putImageData(img, 0, 0)
		this.lastImpastoNormalCanvas = out
		return out.toDataURL('image/png')
	}

	/** Replays an entire list of editable VectorBrushStrokes through the real GPU engine! */
	public replayVectorStrokes(
		strokes: readonly VectorBrushStroke[],
		dabBuilder: (stroke: VectorBrushStroke) => InterpolatedDab[]
	): void {
		this.clear()
		for (const stroke of strokes) {
			const dabs = dabBuilder(stroke)
			if (dabs.length === 0) continue
			this.beginStroke({
				preset: stroke.preset,
				color: stroke.color,
				bgColor: stroke.bgColor,
				erase: stroke.erase,
				strokeSeed: stroke.seed
			})
			this.stampDabs(dabs)
			this.endStroke()
		}
	}

	public dispose(): void {
		if (!this.gl) return
		const gl = this.gl
		for (const tex of this.texCache.values()) gl.deleteTexture(tex)
		this.texCache.clear()
		for (const t of [
			this.baseTex,
			this.workTex,
			this.strokeTex,
			this.strokePhysTex,
			this.strokeFlowTex,
			this.selMaskTex,
			this.dummyWhiteTex,
			this.impastoTex,
			this.impastoBaseTex,
			this.impastoNormTex
		]) {
			if (t) gl.deleteTexture(t)
		}
		this.wetSim?.dispose()
		this.wetSim = null
		for (const f of [
			this.baseFbo,
			this.workFbo,
			this.strokeFbo,
			this.impastoFbo,
			this.impastoBaseFbo,
			this.impastoNormFbo
		]) {
			if (f) gl.deleteFramebuffer(f)
		}
		for (const p of [
			this.progDab,
			this.progComp,
			this.progImpastoDab,
			this.progImpastoNorm,
			this.progImpastoSheen
		]) {
			if (p) gl.deleteProgram(p)
		}
		if (this.vao) gl.deleteVertexArray(this.vao)
		this.gl = null
	}
}
