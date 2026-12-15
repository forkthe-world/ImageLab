// Imperative WebGL2 + Canvas2D Fallback Compositor
// --------------------------------------------------
// Description: Ping-pong FBO compositor supporting 12 blend modes, 3D normal relighting,
// Vogel DoF bokeh, depth fog, 2.5D parallax, live text rasterization, and clean export.

import { evaluateDarkroomRgb } from '../darkroomMath'
import { buildGroupMap, resolveEffectiveLayerProps } from '../layerGroups'
import { hasActiveLayerEffects } from '../layerModules'
import { clampMaskDensity, computeEffectiveMaskAlpha } from '../maskOps'
import { renderPatternSpecToCanvas } from '../patternMaker'
import { applyPerceptionUv } from '../perceptionAlign'
import { proceduralSvgToDataUrl, renderProceduralSvgMarkup } from '../proceduralSvg'
import { sanitizeSvgMarkup } from '../svgParser'
import { buildCombinedRgbaCurveLut, isDefaultToneCurveSet } from '../toneCurve'
import type {
	BlendMode,
	CanvasWrapMode,
	DepthColormap,
	DepthFxSettings,
	Layer,
	PerceptionUvTransform,
	RelightSettings,
	StudioDocument,
	TextLayerStyle,
	ViewChannel
} from '../types'
import { computeNormalRotMat2, decodeNormalSample } from './normalMath'
import {
	computeCalibratedWorldDepth,
	computeLayerBaseZ,
	DEFAULT_LAYER_DEPTH_SPREAD,
	DEFAULT_SHADOW_SOFTNESS,
	DEFAULT_SHADOW_STRENGTH
} from './pbrMath'
import {
	FULLSCREEN_VERT,
	FX_BLUR_FRAG,
	FX_STYLE_FRAG,
	LAYER_FRAG,
	POST_FRAG,
	PRESENT_FRAG,
	SHADOW_FRAG,
	WORLD_DEPTH_FRAG
} from './shaders'

const BLEND_MODE_INDEX: Record<BlendMode, number> = {
	normal: 0,
	multiply: 1,
	screen: 2,
	overlay: 3,
	darken: 4,
	lighten: 5,
	'color-dodge': 6,
	'color-burn': 7,
	'hard-light': 8,
	'soft-light': 9,
	difference: 10,
	exclusion: 11
}

const CANVAS2D_BLEND: Record<BlendMode, GlobalCompositeOperation> = {
	normal: 'source-over',
	multiply: 'multiply',
	screen: 'screen',
	overlay: 'overlay',
	darken: 'darken',
	lighten: 'lighten',
	'color-dodge': 'color-dodge',
	'color-burn': 'color-burn',
	'hard-light': 'hard-light',
	'soft-light': 'soft-light',
	difference: 'difference',
	exclusion: 'exclusion'
}

function hexToRgb01(hex: string): [number, number, number] {
	const clean = hex.replace('#', '')
	if (clean.length === 3) {
		const r = parseInt(clean[0] + clean[0], 16) / 255
		const g = parseInt(clean[1] + clean[1], 16) / 255
		const b = parseInt(clean[2] + clean[2], 16) / 255
		return [r, g, b]
	}
	if (clean.length >= 6) {
		const r = parseInt(clean.slice(0, 2), 16) / 255
		const g = parseInt(clean.slice(2, 4), 16) / 255
		const b = parseInt(clean.slice(4, 6), 16) / 255
		return [Number.isFinite(r) ? r : 1, Number.isFinite(g) ? g : 1, Number.isFinite(b) ? b : 1]
	}
	return [1, 1, 1]
}

function invertAffine3x3(layer: Layer, docW: number, docH: number): Float32Array {
	const absSx = Math.max(0.01, Math.abs(layer.scaleX))
	const absSy = Math.max(0.01, Math.abs(layer.scaleY))
	const cx = layer.x + layer.width * absSx * 0.5
	const cy = layer.y + layer.height * absSy * 0.5
	const rad = (layer.rotation * Math.PI) / 180
	const cos = Math.cos(rad)
	const sin = Math.sin(rad)
	const sx = (layer.scaleX < 0 ? -1 : 1) * absSx * layer.width
	const sy = (layer.scaleY < 0 ? -1 : 1) * absSy * layer.height

	// Forward maps layerUv (0..1) -> artPx (0..docW, 0..docH):
	// First center UV at (-0.5..0.5), scale by (sx, sy), rotate by (cos, sin), translate by (cx, cy).
	// Inverse maps artPx -> layerUv:
	// dx = artPx.x - cx, dy = artPx.y - cy
	// rx = (dx * cos + dy * sin) / sx + 0.5
	// ry = (-dx * sin + dy * cos) / sy + 0.5
	const a00 = cos / sx
	const a01 = sin / sx
	const a02 = 0.5 - (cx * cos + cy * sin) / sx

	const a10 = -sin / sy
	const a11 = cos / sy
	const a12 = 0.5 - (-cx * sin + cy * cos) / sy

	void docW
	void docH
	// Column-major 3x3 for GLSL mat3
	return new Float32Array([a00, a10, 0, a01, a11, 0, a02, a12, 1])
}

export function renderTextToCanvas(
	style: TextLayerStyle,
	width: number,
	height: number,
	supersample = 1
): HTMLCanvasElement {
	const ss = Math.max(1, Math.min(4, supersample))
	const logicalW = Math.max(16, Math.round(width))
	const logicalH = Math.max(16, Math.round(height))
	const canvas = document.createElement('canvas')
	canvas.width = Math.max(16, Math.round(logicalW * ss))
	canvas.height = Math.max(16, Math.round(logicalH * ss))
	const ctx = canvas.getContext('2d')
	if (!ctx) return canvas

	ctx.clearRect(0, 0, canvas.width, canvas.height)
	ctx.save()
	ctx.scale(ss, ss)
	const italic = style.italic ? 'italic ' : ''
	ctx.font = `${italic}${style.fontWeight} ${style.fontSize}px "${style.fontFamily}", sans-serif`
	ctx.fillStyle = style.color
	ctx.textBaseline = 'top'
	ctx.textAlign = style.align

	if (style.shadowBlur > 0 || style.shadowOffsetX !== 0 || style.shadowOffsetY !== 0) {
		ctx.shadowBlur = style.shadowBlur * ss
		ctx.shadowColor = style.shadowColor
		ctx.shadowOffsetX = style.shadowOffsetX * ss
		ctx.shadowOffsetY = style.shadowOffsetY * ss
	}

	const lines = style.text.split('\n')
	const linePx = style.fontSize * style.lineHeight
	const anchorX =
		style.align === 'center' ? logicalW * 0.5 : style.align === 'right' ? logicalW - 8 : 8
	let y = 8

	for (const line of lines) {
		if (style.letterSpacing !== 0 && 'letterSpacing' in ctx) {
			;(ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing =
				`${style.letterSpacing}px`
		}
		ctx.fillText(line, anchorX, y)
		y += linePx
	}
	ctx.restore()
	return canvas
}

interface CachedTex {
	key: string
	tex: WebGLTexture | null
	source: HTMLImageElement | HTMLCanvasElement | null
	loading: boolean
	hasMipmaps?: boolean
	loadPromise?: Promise<void>
}

export interface CompositorCamera {
	panX: number
	panY: number
	zoom: number
}

export interface InspectPixelSample {
	layerId: string
	layerName: string
	channel: ViewChannel
	hasMap: boolean
	inBounds: boolean
	artX: number
	artY: number
	alpha: number
	nx?: number
	ny?: number
	nz?: number
	rawLen?: number
	validity?: number
	depth?: number
	hex?: string
	maskPct?: number
	maskMode?: 'ai-edit' | 'opacity'
}

export interface PerceptionDimInfo {
	srcW: number
	srcH: number
	mapW: number
	mapH: number
	ratioMismatch: boolean
}

export interface CompositorViewOptions {
	channel: ViewChannel
	inspectSoloSelected?: boolean
	depthColormap?: DepthColormap
	normalDiagOverlay?: boolean
	inspectOverlayOpacity?: number
	wipeEnabled: boolean
	wipeX: number
	wipeMode?: 'relight' | 'history'
	historyPrevLayers?: Layer[]
	compareUnlit?: boolean
	maskRubylithOverlay?: boolean
	liveMaskOverride?: { layerId: string; canvas: HTMLCanvasElement } | null
	liveRasterOverride?: { layerId: string; canvas: HTMLCanvasElement } | null
	wrapMode?: CanvasWrapMode
	showZebras?: boolean
	pixelArtMode?: boolean
	workspaceBgHex: string
	doodleCanvas?: HTMLCanvasElement | null
}

export class ImageLabCompositor {
	private canvas: HTMLCanvasElement
	private gl: WebGL2RenderingContext | null = null
	private ctx2d: CanvasRenderingContext2D | null = null
	private isWebGL2 = false

	private progLayer: WebGLProgram | null = null
	private progShadow: WebGLProgram | null = null
	private progWorldDepth: WebGLProgram | null = null
	private progPost: WebGLProgram | null = null
	private progPresent: WebGLProgram | null = null
	private progFxBlur: WebGLProgram | null = null
	private progFxStyle: WebGLProgram | null = null
	private emptyVao: WebGLVertexArrayObject | null = null
	private useFloatFbo = false

	private fboA: { fbo: WebGLFramebuffer; tex: WebGLTexture } | null = null
	private fboB: { fbo: WebGLFramebuffer; tex: WebGLTexture } | null = null
	private fboRaw: { fbo: WebGLFramebuffer; tex: WebGLTexture } | null = null
	private fboFinal: { fbo: WebGLFramebuffer; tex: WebGLTexture } | null = null
	private fboPostOut: { fbo: WebGLFramebuffer; tex: WebGLTexture } | null = null
	private fboWorldDepthA: { fbo: WebGLFramebuffer; tex: WebGLTexture } | null = null
	private fboWorldDepthB: { fbo: WebGLFramebuffer; tex: WebGLTexture } | null = null
	private fboShadow0: { fbo: WebGLFramebuffer; tex: WebGLTexture } | null = null
	private fboShadow1: { fbo: WebGLFramebuffer; tex: WebGLTexture } | null = null
	private fboFxSrc: { fbo: WebGLFramebuffer; tex: WebGLTexture } | null = null
	private fboFxTmp: { fbo: WebGLFramebuffer; tex: WebGLTexture } | null = null
	private fboFxBlur: { fbo: WebGLFramebuffer; tex: WebGLTexture } | null = null
	private fboW = 0
	private fboH = 0
	private shadowW = 0
	private shadowH = 0

	private texCache = new Map<string, CachedTex>()
	private curveLutCache = new Map<string, { key: string; tex: WebGLTexture }>()
	private masked2dCache = new Map<string, { key: string; canvas: HTMLCanvasElement }>()
	private uniformCache = new Map<WebGLProgram, Map<string, WebGLUniformLocation | null>>()
	private liveMaskTex: WebGLTexture | null = null
	private liveRasterTex: WebGLTexture | null = null
	private hitCanvas: HTMLCanvasElement | null = null
	private hitCtx: CanvasRenderingContext2D | null = null
	private dirty = true
	private exportStraightAlpha = false
	private fboCapOverride: number | null = null
	private lastDocId: string | null = null
	private onContextStatus?: (status: 'lost' | 'restored') => void
	private rafId = 0
	private destroyed = false
	private latestDoc: StudioDocument | null = null
	private latestCam: CompositorCamera = { panX: 0, panY: 0, zoom: 1 }
	private latestOpts: CompositorViewOptions = {
		channel: 'composite',
		wipeEnabled: false,
		wipeX: 0.5,
		workspaceBgHex: '#0d0f12'
	}

	constructor(
		canvas: HTMLCanvasElement,
		onBackendChange?: (backend: 'webgl2' | 'canvas2d') => void,
		onContextStatus?: (status: 'lost' | 'restored') => void
	) {
		this.canvas = canvas
		this.onContextStatus = onContextStatus
		const gl = canvas.getContext('webgl2', {
			alpha: false,
			antialias: false,
			preserveDrawingBuffer: false,
			powerPreference: 'high-performance'
		})

		if (gl) {
			this.gl = gl
			this.isWebGL2 = true
			this.initGlResources()
			onBackendChange?.('webgl2')
			canvas.addEventListener('webglcontextlost', this.handleContextLost)
			canvas.addEventListener('webglcontextrestored', this.handleContextRestored)
		} else {
			this.ctx2d = canvas.getContext('2d')
			this.isWebGL2 = false
			onBackendChange?.('canvas2d')
		}

		this.requestRender()
	}

	public getBackend(): 'webgl2' | 'canvas2d' {
		return this.isWebGL2 ? 'webgl2' : 'canvas2d'
	}

	private handleContextLost = (e: Event) => {
		e.preventDefault()
		this.progLayer = null
		this.progShadow = null
		this.progWorldDepth = null
		this.progPost = null
		this.progPresent = null
		this.progFxBlur = null
		this.progFxStyle = null
		this.fboA = null
		this.fboB = null
		this.fboRaw = null
		this.fboFinal = null
		this.fboPostOut = null
		this.fboWorldDepthA = null
		this.fboWorldDepthB = null
		this.fboShadow0 = null
		this.fboShadow1 = null
		this.fboFxSrc = null
		this.fboFxTmp = null
		this.fboFxBlur = null
		this.liveMaskTex = null
		this.liveRasterTex = null
		this.emptyVao = null
		this.texCache.clear()
		this.curveLutCache.clear()
		this.uniformCache.clear()
		this.onContextStatus?.('lost')
	}

	private getUniformLoc(prog: WebGLProgram, name: string): WebGLUniformLocation | null {
		let map = this.uniformCache.get(prog)
		if (!map) {
			map = new Map<string, WebGLUniformLocation | null>()
			this.uniformCache.set(prog, map)
		}
		if (map.has(name)) {
			return map.get(name) ?? null
		}
		const loc = this.gl!.getUniformLocation(prog, name)
		map.set(name, loc)
		return loc
	}

	private handleContextRestored = () => {
		if (!this.gl) return
		this.texCache.clear()
		this.curveLutCache.clear()
		this.fboW = 0
		this.fboH = 0
		this.initGlResources()
		this.onContextStatus?.('restored')
		this.requestRender()
	}

	private compileShader(type: number, src: string): WebGLShader {
		const gl = this.gl!
		const sh = gl.createShader(type)!
		gl.shaderSource(sh, src)
		gl.compileShader(sh)
		if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
			const log = gl.getShaderInfoLog(sh)
			gl.deleteShader(sh)
			throw new Error(`Shader compile error: ${log}`)
		}
		return sh
	}

	private linkProgram(vertSrc: string, fragSrc: string): WebGLProgram {
		const gl = this.gl!
		const v = this.compileShader(gl.VERTEX_SHADER, vertSrc)
		const f = this.compileShader(gl.FRAGMENT_SHADER, fragSrc)
		const prog = gl.createProgram()!
		gl.attachShader(prog, v)
		gl.attachShader(prog, f)
		gl.linkProgram(prog)
		gl.deleteShader(v)
		gl.deleteShader(f)
		if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
			const log = gl.getProgramInfoLog(prog)
			gl.deleteProgram(prog)
			throw new Error(`Program link error: ${log}`)
		}
		return prog
	}

	private initGlResources(): void {
		const gl = this.gl
		if (!gl) return
		this.uniformCache.clear()
		const extFloat = gl.getExtension('EXT_color_buffer_float')
		const extFloatLin = gl.getExtension('OES_texture_float_linear')
		this.useFloatFbo = Boolean(extFloat && extFloatLin)
		this.progLayer = this.linkProgram(FULLSCREEN_VERT, LAYER_FRAG)
		this.progShadow = this.linkProgram(FULLSCREEN_VERT, SHADOW_FRAG)
		this.progWorldDepth = this.linkProgram(FULLSCREEN_VERT, WORLD_DEPTH_FRAG)
		this.progPost = this.linkProgram(FULLSCREEN_VERT, POST_FRAG)
		this.progPresent = this.linkProgram(FULLSCREEN_VERT, PRESENT_FRAG)
		this.progFxBlur = this.linkProgram(FULLSCREEN_VERT, FX_BLUR_FRAG)
		this.progFxStyle = this.linkProgram(FULLSCREEN_VERT, FX_STYLE_FRAG)
		this.emptyVao = gl.createVertexArray()
	}

	private makeFbo(
		w: number,
		h: number,
		floatFbo = false
	): { fbo: WebGLFramebuffer; tex: WebGLTexture } {
		const gl = this.gl!
		const tex = gl.createTexture()!
		gl.bindTexture(gl.TEXTURE_2D, tex)
		if (floatFbo && this.useFloatFbo) {
			gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null)
		} else {
			gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
		}
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)

		const fbo = gl.createFramebuffer()!
		gl.bindFramebuffer(gl.FRAMEBUFFER, fbo)
		gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0)
		if (
			floatFbo &&
			this.useFloatFbo &&
			gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE
		) {
			this.useFloatFbo = false
			gl.bindTexture(gl.TEXTURE_2D, tex)
			gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
		}
		gl.bindFramebuffer(gl.FRAMEBUFFER, null)
		return { fbo, tex }
	}

	private ensureFbos(w: number, h: number): void {
		const gl = this.gl!
		const hwMax = Math.min(8192, (gl.getParameter(gl.MAX_TEXTURE_SIZE) as number) || 4096)
		const maxTex =
			this.fboCapOverride !== null ? Math.min(this.fboCapOverride, hwMax) : Math.min(2048, hwMax)
		const scale = Math.min(1, maxTex / Math.max(1, w, h))
		const tw = Math.max(4, Math.round(w * scale))
		const th = Math.max(4, Math.round(h * scale))
		if (
			this.fboW === tw &&
			this.fboH === th &&
			this.fboA &&
			this.fboB &&
			this.fboRaw &&
			this.fboFinal &&
			this.fboPostOut &&
			this.fboWorldDepthA &&
			this.fboWorldDepthB &&
			this.fboShadow0 &&
			this.fboShadow1
		) {
			return
		}
		for (const target of [
			this.fboA,
			this.fboB,
			this.fboRaw,
			this.fboFinal,
			this.fboPostOut,
			this.fboWorldDepthA,
			this.fboWorldDepthB,
			this.fboShadow0,
			this.fboShadow1,
			this.fboFxSrc,
			this.fboFxTmp,
			this.fboFxBlur
		]) {
			if (target) {
				gl.deleteFramebuffer(target.fbo)
				gl.deleteTexture(target.tex)
			}
		}
		this.fboFxSrc = null
		this.fboFxTmp = null
		this.fboFxBlur = null
		const shScale = Math.min(1, 512 / Math.max(1, w, h))
		const sw = Math.max(32, Math.round(w * shScale))
		const sh = Math.max(32, Math.round(h * shScale))
		const wasFloat = this.useFloatFbo
		this.fboA = this.makeFbo(tw, th, true)
		this.fboB = this.makeFbo(tw, th, true)
		this.fboRaw = this.makeFbo(tw, th, true)
		this.fboFinal = this.makeFbo(tw, th, true)
		this.fboPostOut = this.makeFbo(tw, th, false)
		this.fboWorldDepthA = this.makeFbo(tw, th, false)
		this.fboWorldDepthB = this.makeFbo(tw, th, false)
		this.fboShadow0 = this.makeFbo(sw, sh, false)
		this.fboShadow1 = this.makeFbo(sw, sh, false)
		this.fboW = tw
		this.fboH = th
		this.shadowW = sw
		this.shadowH = sh
		// If RGBA16F completeness failed mid-allocation, rebuild uniformly as RGBA8
		if (wasFloat && !this.useFloatFbo) {
			this.fboW = 0
			this.fboH = 0
			this.ensureFbos(w, h)
		}
	}

	private ensureFxFbos(): void {
		if (!this.fboFxSrc) this.fboFxSrc = this.makeFbo(this.fboW, this.fboH, true)
		if (!this.fboFxTmp) this.fboFxTmp = this.makeFbo(this.fboW, this.fboH, true)
		if (!this.fboFxBlur) this.fboFxBlur = this.makeFbo(this.fboW, this.fboH, true)
	}

	private runFxBlurPass(
		srcFbo: { fbo: WebGLFramebuffer; tex: WebGLTexture },
		dstFbo: { fbo: WebGLFramebuffer; tex: WebGLTexture },
		radiusArtPx: number,
		docW: number
	): void {
		const gl = this.gl
		const prog = this.progFxBlur
		if (!gl || !prog || !this.fboFxTmp) return
		const fboScale = this.fboW / Math.max(1, docW)
		const rPx = Math.max(0, radiusArtPx * fboScale)

		gl.useProgram(prog)
		gl.bindVertexArray(this.emptyVao)
		const loc = (n: string) => this.getUniformLoc(prog, n)
		gl.uniform1f(loc('uRadiusPx'), rPx)

		// Pass 1: Horizontal srcFbo -> fboFxTmp
		gl.bindFramebuffer(gl.FRAMEBUFFER, this.fboFxTmp.fbo)
		gl.activeTexture(gl.TEXTURE0)
		gl.bindTexture(gl.TEXTURE_2D, srcFbo.tex)
		gl.uniform1i(loc('uSrcTex'), 0)
		gl.uniform2f(loc('uTexelDir'), 1 / Math.max(1, this.fboW), 0)
		gl.drawArrays(gl.TRIANGLES, 0, 6)

		// Pass 2: Vertical fboFxTmp -> dstFbo
		gl.bindFramebuffer(gl.FRAMEBUFFER, dstFbo.fbo)
		gl.activeTexture(gl.TEXTURE0)
		gl.bindTexture(gl.TEXTURE_2D, this.fboFxTmp.tex)
		gl.uniform1i(loc('uSrcTex'), 0)
		gl.uniform2f(loc('uTexelDir'), 0, 1 / Math.max(1, this.fboH))
		gl.drawArrays(gl.TRIANGLES, 0, 6)
	}

	private renderShadowMapsForLayer(
		doc: StudioDocument,
		occluders: Layer[],
		recvBaseZ: number,
		spread: number,
		softness: number,
		lightCount: number,
		posKind: Float32Array,
		dfx: DepthFxSettings
	): void {
		const gl = this.gl!
		const sProg = this.progShadow!
		const sLoc = (n: string) => this.getUniformLoc(sProg, n)
		const passes: Array<[{ fbo: WebGLFramebuffer; tex: WebGLTexture }, number]> = [
			[this.fboShadow0!, 0]
		]
		if (lightCount > 4) {
			passes.push([this.fboShadow1!, 4])
		} else {
			gl.bindFramebuffer(gl.FRAMEBUFFER, this.fboShadow1!.fbo)
			gl.clearColor(0, 0, 0, 0)
			gl.clear(gl.COLOR_BUFFER_BIT)
		}

		gl.viewport(0, 0, this.shadowW, this.shadowH)
		gl.useProgram(sProg)
		gl.bindVertexArray(this.emptyVao)
		gl.uniform2f(sLoc('uArtboardSize'), doc.width, doc.height)
		gl.uniform1f(sLoc('uParallaxEnabled'), dfx.parallaxEnabled ? 1 : 0)
		gl.uniform2f(
			sLoc('uParallaxOffset'),
			dfx.parallaxX * dfx.parallaxStrength,
			dfx.parallaxY * dfx.parallaxStrength
		)
		gl.uniform1f(sLoc('uRecvBaseZ'), recvBaseZ)
		gl.uniform1f(sLoc('uShadowSoftness'), softness)
		gl.uniform1i(sLoc('uLightCount'), lightCount)
		gl.uniform4fv(sLoc('uLightPosKind[0]'), posKind)

		gl.enable(gl.BLEND)
		gl.blendEquation(gl.FUNC_ADD)
		gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_COLOR)

		for (const [target, offset] of passes) {
			gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo)
			gl.clearColor(0, 0, 0, 0)
			gl.clear(gl.COLOR_BUFFER_BIT)
			gl.uniform1i(sLoc('uLightOffset'), offset)

			for (const occ of occluders) {
				const primary = this.getLayerPrimaryTex(occ)
				if (!primary.tex) continue
				const maskTex = this.resolveLayerMaskTex(occ)
				gl.activeTexture(gl.TEXTURE0)
				gl.bindTexture(gl.TEXTURE_2D, primary.tex)
				gl.uniform1i(sLoc('uOccTex'), 0)
				gl.activeTexture(gl.TEXTURE1)
				gl.bindTexture(gl.TEXTURE_2D, maskTex ?? primary.tex)
				gl.uniform1i(sLoc('uOccMaskTex'), 1)
				gl.uniformMatrix3fv(sLoc('uOccMatInv'), false, invertAffine3x3(occ, doc.width, doc.height))
				gl.uniform1f(sLoc('uOccOpacity'), occ.opacity)
				gl.uniform1i(sLoc('uOccHasMask'), maskTex ? 1 : 0)
				gl.uniform1i(sLoc('uOccMaskMode'), occ.maskMode === 'ai-edit' ? 1 : 0)
				gl.uniform1i(sLoc('uOccMaskInverted'), occ.maskInverted ? 1 : 0)
				gl.uniform1f(sLoc('uOccMaskDensity'), clampMaskDensity(occ.maskDensity))
				gl.uniform1i(sLoc('uOccMaskDisabled'), occ.maskDisabled ? 1 : 0)
				gl.uniform1f(sLoc('uOccZDepth'), occ.zDepth)
				gl.uniform1f(sLoc('uOccBaseZ'), computeLayerBaseZ(occ.zDepth, spread))
				gl.drawArrays(gl.TRIANGLES, 0, 6)
			}
		}

		gl.disable(gl.BLEND)
	}

	private resolveLayerCurveLutTex(layer: Layer): WebGLTexture | null {
		const gl = this.gl
		if (!gl || isDefaultToneCurveSet(layer.adjustments.curves)) {
			const stale = this.curveLutCache.get(layer.id)
			if (stale && gl) gl.deleteTexture(stale.tex)
			if (stale) this.curveLutCache.delete(layer.id)
			return null
		}
		const key = JSON.stringify(layer.adjustments.curves)
		const existing = this.curveLutCache.get(layer.id)
		if (existing && existing.key === key) return existing.tex
		const lutBytes = buildCombinedRgbaCurveLut(layer.adjustments.curves)
		const tex = existing?.tex ?? gl.createTexture()!
		gl.bindTexture(gl.TEXTURE_2D, tex)
		gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0)
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, lutBytes)
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
		this.curveLutCache.set(layer.id, { key, tex })
		return tex
	}

	private resolveLayerMaskTex(layer: Layer): WebGLTexture | null {
		const gl = this.gl!
		const liveOverride = this.latestOpts.liveMaskOverride
		if (liveOverride && liveOverride.layerId === layer.id) {
			if (!this.liveMaskTex) this.liveMaskTex = gl.createTexture()
			if (this.liveMaskTex) {
				gl.bindTexture(gl.TEXTURE_2D, this.liveMaskTex)
				gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0)
				gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, liveOverride.canvas)
				gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
				gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
				gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
				gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
				return this.liveMaskTex
			}
		}
		const maskEntry = this.getOrLoadUrlTex(`${layer.id}:mask`, layer.maskDataUrl)
		return maskEntry?.tex ?? null
	}

	private uploadCanvasTex(
		cacheId: string,
		sourceKey: string,
		canvasEl: HTMLCanvasElement,
		useMipmaps = true
	): WebGLTexture | null {
		const gl = this.gl
		const existing = this.texCache.get(cacheId)
		if (existing && existing.key === sourceKey) {
			return existing.tex
		}
		if (!gl) {
			this.texCache.set(cacheId, { key: sourceKey, tex: null, source: canvasEl, loading: false })
			return null
		}
		const tex = existing?.tex ?? gl.createTexture()!
		gl.bindTexture(gl.TEXTURE_2D, tex)
		// Premultiply alpha on upload so GPU bilinear/mipmap filtering never dark-fringes transparent edges
		gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 1)
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvasEl)
		if (useMipmaps) {
			gl.generateMipmap(gl.TEXTURE_2D)
		}
		gl.texParameteri(
			gl.TEXTURE_2D,
			gl.TEXTURE_MIN_FILTER,
			useMipmaps ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR
		)
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
		this.texCache.set(cacheId, {
			key: sourceKey,
			tex,
			source: canvasEl,
			loading: false,
			hasMipmaps: useMipmaps
		})
		return tex
	}

	private getOrLoadUrlTex(
		cacheId: string,
		dataUrl?: string,
		svgExactDims?: { width: number; height: number }
	): CachedTex | null {
		if (!dataUrl) return null
		const cacheKey = svgExactDims
			? `${dataUrl}#${svgExactDims.width}x${svgExactDims.height}`
			: dataUrl
		const existing = this.texCache.get(cacheId)
		if (existing && existing.key === cacheKey) {
			return existing
		}

		let resolveLoad!: () => void
		const loadPromise = new Promise<void>((res) => {
			resolveLoad = res
		})
		const entry: CachedTex = {
			key: cacheKey,
			tex: existing?.tex ?? null,
			source: null,
			loading: true,
			hasMipmaps: false,
			loadPromise
		}
		this.texCache.set(cacheId, entry)

		const isColorLayerTex = cacheId.endsWith(':src') || cacheId.endsWith(':svg')
		const img = new Image()
		img.crossOrigin = 'anonymous'
		img.onerror = () => {
			const latest = this.texCache.get(cacheId)
			if (latest && latest.key === cacheKey) latest.loading = false
			resolveLoad()
		}
		img.onload = () => {
			if (this.destroyed) {
				resolveLoad()
				return
			}
			const latest = this.texCache.get(cacheId)
			if (!latest || latest.key !== cacheKey) {
				resolveLoad()
				return
			}
			let uploadSource: HTMLImageElement | HTMLCanvasElement = img
			if (svgExactDims && typeof document !== 'undefined') {
				const sc = document.createElement('canvas')
				sc.width = svgExactDims.width
				sc.height = svgExactDims.height
				const sctx = sc.getContext('2d')
				if (sctx) {
					sctx.clearRect(0, 0, sc.width, sc.height)
					sctx.drawImage(img, 0, 0, sc.width, sc.height)
					uploadSource = sc
				}
			} else if (this.gl && typeof document !== 'undefined') {
				// Clamp huge DSLR/4K+ uploads safely to hardware MAX_TEXTURE_SIZE to avoid GL_INVALID_VALUE
				const hwMax = (this.gl.getParameter(this.gl.MAX_TEXTURE_SIZE) as number) || 4096
				const natW = img.naturalWidth || 0
				const natH = img.naturalHeight || 0
				if (natW > hwMax || natH > hwMax) {
					const down = Math.min(1, hwMax / Math.max(natW, natH))
					const sc = document.createElement('canvas')
					sc.width = Math.max(1, Math.round(natW * down))
					sc.height = Math.max(1, Math.round(natH * down))
					const sctx = sc.getContext('2d')
					if (sctx) {
						sctx.imageSmoothingEnabled = true
						sctx.imageSmoothingQuality = 'high'
						sctx.drawImage(img, 0, 0, sc.width, sc.height)
						uploadSource = sc
					}
				}
			}
			latest.source = uploadSource
			latest.loading = false
			if (this.gl) {
				const tex = latest.tex ?? this.gl.createTexture()!
				this.gl.bindTexture(this.gl.TEXTURE_2D, tex)
				this.gl.pixelStorei(this.gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, isColorLayerTex ? 1 : 0)
				this.gl.texImage2D(
					this.gl.TEXTURE_2D,
					0,
					this.gl.RGBA,
					this.gl.RGBA,
					this.gl.UNSIGNED_BYTE,
					uploadSource
				)
				// Exact 1:1 FBO-matched SVG rasterizations sample mip-0 directly (zero box-filter mipmap feathering)
				const useMipmaps = !svgExactDims && !cacheId.endsWith(':seg') && !cacheId.endsWith(':mask')
				if (useMipmaps) {
					this.gl.generateMipmap(this.gl.TEXTURE_2D)
				}
				this.gl.texParameteri(
					this.gl.TEXTURE_2D,
					this.gl.TEXTURE_MIN_FILTER,
					useMipmaps ? this.gl.LINEAR_MIPMAP_LINEAR : this.gl.LINEAR
				)
				this.gl.texParameteri(this.gl.TEXTURE_2D, this.gl.TEXTURE_MAG_FILTER, this.gl.LINEAR)
				this.gl.texParameteri(this.gl.TEXTURE_2D, this.gl.TEXTURE_WRAP_S, this.gl.CLAMP_TO_EDGE)
				this.gl.texParameteri(this.gl.TEXTURE_2D, this.gl.TEXTURE_WRAP_T, this.gl.CLAMP_TO_EDGE)
				latest.tex = tex
				latest.hasMipmaps = useMipmaps
			}
			resolveLoad()
			this.requestRender()
		}
		img.src = dataUrl
		return entry
	}

	private getLayerPrimaryTex(layer: Layer): {
		tex: WebGLTexture | null
		source: HTMLImageElement | HTMLCanvasElement | null
		hasMipmaps?: boolean
	} {
		const liveRaster = this.latestOpts.liveRasterOverride
		if (liveRaster && liveRaster.layerId === layer.id) {
			if (this.gl) {
				if (!this.liveRasterTex) this.liveRasterTex = this.gl.createTexture()
				if (this.liveRasterTex) {
					this.gl.bindTexture(this.gl.TEXTURE_2D, this.liveRasterTex)
					this.gl.pixelStorei(this.gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 1)
					this.gl.texImage2D(
						this.gl.TEXTURE_2D,
						0,
						this.gl.RGBA,
						this.gl.RGBA,
						this.gl.UNSIGNED_BYTE,
						liveRaster.canvas
					)
					this.gl.texParameteri(this.gl.TEXTURE_2D, this.gl.TEXTURE_MIN_FILTER, this.gl.LINEAR)
					this.gl.texParameteri(this.gl.TEXTURE_2D, this.gl.TEXTURE_MAG_FILTER, this.gl.LINEAR)
					this.gl.texParameteri(this.gl.TEXTURE_2D, this.gl.TEXTURE_WRAP_S, this.gl.CLAMP_TO_EDGE)
					this.gl.texParameteri(this.gl.TEXTURE_2D, this.gl.TEXTURE_WRAP_T, this.gl.CLAMP_TO_EDGE)
					return { tex: this.liveRasterTex, source: liveRaster.canvas, hasMipmaps: false }
				}
			}
			return { tex: null, source: liveRaster.canvas, hasMipmaps: false }
		}
		const fboScale =
			this.fboW > 0 && this.latestDoc ? this.fboW / Math.max(1, this.latestDoc.width) : 1
		if (layer.kind === 'text' && layer.textStyle) {
			// Rasterize text directly to exact destination FBO pixel dimensions (1:1 Skia AA, zero mip blur)
			const effScale = Math.max(Math.abs(layer.scaleX || 1), Math.abs(layer.scaleY || 1)) * fboScale
			const maxDim = Math.max(16, layer.width, layer.height)
			const maxAllowedSs = Math.max(0.25, 2048 / maxDim)
			const ss = Math.max(0.25, Math.min(maxAllowedSs, Math.round(effScale * 4) / 4))
			const styleKey = JSON.stringify(layer.textStyle) + `:${layer.width}x${layer.height}@${ss}`
			const existing = this.texCache.get(`${layer.id}:text`)
			if (existing && existing.key === styleKey) {
				return { tex: existing.tex, source: existing.source }
			}
			const c = renderTextToCanvas(layer.textStyle, layer.width, layer.height, ss)
			const tex = this.uploadCanvasTex(`${layer.id}:text`, styleKey, c, false)
			return { tex, source: c }
		}
		if (layer.patternSpec) {
			const spec = layer.patternSpec
			let tileUrl = spec.tileDataUrl
			if (!tileUrl && spec.proceduralSpec) {
				const svg = renderProceduralSvgMarkup(
					spec.proceduralSpec,
					320,
					320,
					this.latestDoc?.brandKit
				)
				tileUrl = proceduralSvgToDataUrl(svg)
			}
			const tileEntry = tileUrl ? this.getOrLoadUrlTex(`${layer.id}:pat-tile`, tileUrl) : null
			const tileReady = Boolean(tileEntry && !tileEntry.loading && tileEntry.source)
			const maxDim = 2048
			const rw = Math.max(16, Math.round(layer.width))
			const rh = Math.max(16, Math.round(layer.height))
			const sc = Math.min(1, maxDim / Math.max(rw, rh))
			const outW = Math.max(16, Math.round(rw * sc))
			const outH = Math.max(16, Math.round(rh * sc))
			const patKey = `${JSON.stringify(spec)}:${outW}x${outH}:${tileReady ? '1' : '0'}`
			const existing = this.texCache.get(`${layer.id}:pat`)
			if (existing && existing.key === patKey) {
				return { tex: existing.tex, source: existing.source }
			}
			const c = renderPatternSpecToCanvas(spec, tileReady ? tileEntry!.source : null, outW, outH)
			const tex = this.uploadCanvasTex(`${layer.id}:pat`, patKey, c)
			return { tex, source: c }
		}
		if (layer.kind === 'svg' && layer.svgMarkup) {
			const safe = sanitizeSvgMarkup(layer.svgMarkup)
			const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(safe)}`
			const rawW = Math.max(16, Math.round(layer.width * Math.abs(layer.scaleX || 1) * fboScale))
			const rawH = Math.max(16, Math.round(layer.height * Math.abs(layer.scaleY || 1) * fboScale))
			const cap = Math.min(1, 2048 / Math.max(rawW, rawH))
			const dims = {
				width: Math.max(16, Math.round(rawW * cap)),
				height: Math.max(16, Math.round(rawH * cap))
			}
			const entry = this.getOrLoadUrlTex(`${layer.id}:svg`, url, dims)
			return {
				tex: entry?.tex ?? null,
				source: entry?.source ?? null,
				hasMipmaps: entry?.hasMipmaps
			}
		}
		let svgDims: { width: number; height: number } | undefined
		if (layer.srcDataUrl?.startsWith('data:image/svg+xml')) {
			const rawW = Math.max(16, Math.round(layer.width * Math.abs(layer.scaleX || 1) * fboScale))
			const rawH = Math.max(16, Math.round(layer.height * Math.abs(layer.scaleY || 1) * fboScale))
			const cap = Math.min(1, 2048 / Math.max(rawW, rawH))
			svgDims = {
				width: Math.max(16, Math.round(rawW * cap)),
				height: Math.max(16, Math.round(rawH * cap))
			}
		}
		const entry = this.getOrLoadUrlTex(`${layer.id}:src`, layer.srcDataUrl, svgDims)
		return { tex: entry?.tex ?? null, source: entry?.source ?? null, hasMipmaps: entry?.hasMipmaps }
	}

	public updateScene(
		doc: StudioDocument | null,
		cam: CompositorCamera,
		opts: CompositorViewOptions
	): void {
		const docSwitched = Boolean(doc && this.lastDocId && doc.id !== this.lastDocId)
		this.lastDocId = doc?.id ?? null
		this.latestDoc = doc
		this.latestCam = cam
		this.latestOpts = opts
		if (doc && (docSwitched || this.texCache.size > 48 || this.curveLutCache.size > 16)) {
			const activeLayerIds = new Set(doc.layers.map((l) => l.id))
			if (opts.historyPrevLayers) {
				for (const pl of opts.historyPrevLayers) activeLayerIds.add(pl.id)
			}
			for (const [key, entry] of this.texCache.entries()) {
				const layerPrefix = key.split(':')[0] ?? ''
				if (!activeLayerIds.has(layerPrefix)) {
					if (entry.tex && this.gl) this.gl.deleteTexture(entry.tex)
					this.texCache.delete(key)
				}
			}
			for (const [layerId, entry] of this.curveLutCache.entries()) {
				if (!activeLayerIds.has(layerId)) {
					if (this.gl) this.gl.deleteTexture(entry.tex)
					this.curveLutCache.delete(layerId)
				}
			}
			for (const layerId of this.masked2dCache.keys()) {
				if (!activeLayerIds.has(layerId)) this.masked2dCache.delete(layerId)
			}
		}
		this.requestRender()
	}

	private onFrame = (): void => {
		this.rafId = 0
		if (this.destroyed) return
		if (this.dirty && this.latestDoc) {
			this.dirty = false
			this.renderNow()
		}
	}

	public requestRender(): void {
		this.dirty = true
		if (!this.destroyed && this.rafId === 0 && typeof requestAnimationFrame !== 'undefined') {
			this.rafId = requestAnimationFrame(this.onFrame)
		}
	}

	private renderNow(): void {
		const doc = this.latestDoc
		if (!doc) return
		if (this.isWebGL2 && this.gl && this.progLayer && this.progPost && this.progPresent) {
			this.renderWebGL2(doc)
		} else if (this.ctx2d) {
			this.renderCanvas2D(doc)
		}
	}

	private renderPassLayers(
		doc: StudioDocument,
		targetFbo: { fbo: WebGLFramebuffer; tex: WebGLTexture },
		relightOverride: boolean,
		inspectChannelIdx: number,
		layersOverride?: Layer[]
	): { activeDepthTex: WebGLTexture | null; activeDepthLayer: Layer | null } {
		const gl = this.gl!
		const prog = this.progLayer!
		this.ensureFbos(doc.width, doc.height)

		gl.viewport(0, 0, this.fboW, this.fboH)
		gl.useProgram(prog)
		gl.bindVertexArray(this.emptyVao)

		// Clear ping-pong fboA to transparent
		let readBuf = this.fboA!
		let writeBuf = this.fboB!
		gl.bindFramebuffer(gl.FRAMEBUFFER, readBuf.fbo)
		gl.clearColor(0, 0, 0, 0)
		gl.clear(gl.COLOR_BUFFER_BIT)

		const relight: RelightSettings = doc.relight
		const dfx: DepthFxSettings = doc.depthFx
		let activeDepthTex: WebGLTexture | null = null
		let activeDepthLayer: Layer | null = null
		const inspectSolo = this.latestOpts.inspectSoloSelected ?? true
		const artboardAspect = doc.width / Math.max(1, doc.height)

		const uLoc = (n: string) => this.getUniformLoc(prog, n)

		// Pack lights once
		const posKind = new Float32Array(24)
		const colInt = new Float32Array(24)
		const specRad = new Float32Array(24)
		const enabledLights = relight.lights.filter((l) => l.enabled).slice(0, 6)
		for (let i = 0; i < enabledLights.length; i++) {
			const l = enabledLights[i]
			posKind[i * 4] = l.x
			posKind[i * 4 + 1] = l.y
			posKind[i * 4 + 2] = l.z
			posKind[i * 4 + 3] = l.kind === 'directional' ? 1 : l.kind === 'rim' ? 2 : 0
			const [r, g, b] = hexToRgb01(l.color)
			colInt[i * 4] = r
			colInt[i * 4 + 1] = g
			colInt[i * 4 + 2] = b
			colInt[i * 4 + 3] = l.intensity
			specRad[i * 4] = l.radius
			specRad[i * 4 + 1] = l.specular
		}
		const [ambR, ambG, ambB] = hexToRgb01(relight.ambientColor)

		const layerList = layersOverride ?? doc.layers
		const layerDepthSpread = relight.layerDepthSpread ?? DEFAULT_LAYER_DEPTH_SPREAD
		const castShadowsEnabled =
			relightOverride &&
			inspectChannelIdx === 0 &&
			relight.castShadows !== false &&
			layerDepthSpread > 0.005 &&
			enabledLights.length > 0 &&
			(relight.shadowStrength ?? DEFAULT_SHADOW_STRENGTH) > 0.001
		const shadowStrength = relight.shadowStrength ?? DEFAULT_SHADOW_STRENGTH
		const shadowSoftness = relight.shadowSoftness ?? DEFAULT_SHADOW_SOFTNESS
		let clipBaseLayer: Layer | null = null
		let clipBaseTex: WebGLTexture | null = null
		const groupMap = buildGroupMap(doc.groups)

		for (let layerIdx = 0; layerIdx < layerList.length; layerIdx++) {
			const layer = layerList[layerIdx]
			const effProps = resolveEffectiveLayerProps(layer, groupMap)
			if (!effProps.visible) continue
			if (inspectChannelIdx !== 0 && inspectSolo && layer.id !== doc.selectedLayerId) continue

			// Full-GPU Adjustment Layer Pass: grades accumulated backdrop without overwriting clipBaseLayer
			if (layer.kind === 'adjustment') {
				const maskTex = this.resolveLayerMaskTex(layer)
				if (inspectChannelIdx !== 0 && !(inspectChannelIdx === 4 && maskTex)) continue
				const useClipBase = Boolean(layer.clippedToBelow && clipBaseLayer && clipBaseTex)
				const curveLutTex = this.resolveLayerCurveLutTex(layer)
				const fallbackTex = readBuf.tex

				gl.bindFramebuffer(gl.FRAMEBUFFER, writeBuf.fbo)
				gl.activeTexture(gl.TEXTURE0)
				gl.bindTexture(gl.TEXTURE_2D, readBuf.tex)
				gl.uniform1i(uLoc('uBackdrop'), 0)

				gl.activeTexture(gl.TEXTURE1)
				gl.bindTexture(gl.TEXTURE_2D, fallbackTex)
				gl.uniform1i(uLoc('uLayerTex'), 1)

				gl.activeTexture(gl.TEXTURE2)
				gl.bindTexture(gl.TEXTURE_2D, maskTex ?? fallbackTex)
				gl.uniform1i(uLoc('uMaskTex'), 2)

				gl.activeTexture(gl.TEXTURE13)
				gl.bindTexture(gl.TEXTURE_2D, useClipBase ? clipBaseTex! : fallbackTex)
				gl.uniform1i(uLoc('uClipBaseTex'), 13)
				gl.uniform1i(uLoc('uHasClipBase'), useClipBase ? 1 : 0)
				gl.uniformMatrix3fv(
					uLoc('uClipBaseMatInv'),
					false,
					useClipBase && clipBaseLayer
						? invertAffine3x3(clipBaseLayer, doc.width, doc.height)
						: invertAffine3x3(layer, doc.width, doc.height)
				)

				gl.activeTexture(gl.TEXTURE14)
				gl.bindTexture(gl.TEXTURE_2D, curveLutTex ?? fallbackTex)
				gl.uniform1i(uLoc('uCurveLutTex'), 14)
				gl.uniform1i(uLoc('uHasCurveLut'), curveLutTex ? 1 : 0)

				gl.uniform2f(uLoc('uArtboardSize'), doc.width, doc.height)
				gl.uniform1f(uLoc('uArtboardAspect'), artboardAspect)
				gl.uniform2f(
					uLoc('uLayerTexelSize'),
					1 / Math.max(1, this.fboW),
					1 / Math.max(1, this.fboH)
				)
				gl.uniform1i(uLoc('uIsAdjustment'), 1)
				gl.uniform1f(uLoc('uOpacity'), effProps.opacity)
				gl.uniform1i(uLoc('uBlendMode'), BLEND_MODE_INDEX[layer.blendMode] ?? 0)
				gl.uniform1i(uLoc('uHasMask'), maskTex ? 1 : 0)
				const isAiMask = layer.maskMode === 'ai-edit'
				gl.uniform1i(uLoc('uMaskMode'), isAiMask ? 1 : 0)
				gl.uniform1i(uLoc('uMaskInverted'), layer.maskInverted ? 1 : 0)
				gl.uniform1f(uLoc('uMaskFeather'), Math.max(0, Number(layer.maskFeather) || 0))
				gl.uniform1f(uLoc('uMaskDensity'), clampMaskDensity(layer.maskDensity))
				gl.uniform1i(uLoc('uMaskDisabled'), layer.maskDisabled ? 1 : 0)
				const showRubylith =
					inspectChannelIdx === 0 &&
					!this.exportStraightAlpha &&
					Boolean(maskTex) &&
					!layer.maskDisabled &&
					(isAiMask ||
						(Boolean(this.latestOpts.maskRubylithOverlay) && layer.id === doc.selectedLayerId))
				gl.uniform1i(uLoc('uMaskRubylith'), showRubylith ? 1 : 0)
				gl.uniform1i(uLoc('uInspectChannel'), inspectChannelIdx)

				gl.uniform1f(uLoc('uExposure'), layer.adjustments.exposure)
				gl.uniform1f(uLoc('uContrast'), layer.adjustments.contrast)
				gl.uniform1f(uLoc('uSaturation'), layer.adjustments.saturation)
				gl.uniform1f(uLoc('uTemperature'), layer.adjustments.temperature)
				gl.uniform1f(uLoc('uTint'), layer.adjustments.tint)
				gl.uniform1f(uLoc('uVignette'), layer.adjustments.vignette)
				gl.uniform1f(uLoc('uHighlights'), layer.adjustments.highlights ?? 0)
				gl.uniform1f(uLoc('uShadows'), layer.adjustments.shadows ?? 0)
				gl.uniform1f(uLoc('uWhites'), layer.adjustments.whites ?? 0)
				gl.uniform1f(uLoc('uBlacks'), layer.adjustments.blacks ?? 0)
				gl.uniform1f(uLoc('uClarity'), layer.adjustments.clarity ?? 0)
				gl.uniform1f(uLoc('uDehaze'), layer.adjustments.dehaze ?? 0)
				gl.uniform2f(
					uLoc('uShadowTint'),
					layer.adjustments.shadowTint?.[0] ?? 0,
					layer.adjustments.shadowTint?.[1] ?? 0
				)
				gl.uniform2f(
					uLoc('uMidtoneTint'),
					layer.adjustments.midtoneTint?.[0] ?? 0,
					layer.adjustments.midtoneTint?.[1] ?? 0
				)
				gl.uniform2f(
					uLoc('uHighlightTint'),
					layer.adjustments.highlightTint?.[0] ?? 0,
					layer.adjustments.highlightTint?.[1] ?? 0
				)

				gl.drawArrays(gl.TRIANGLES, 0, 6)
				const tmpA = readBuf
				readBuf = writeBuf
				writeBuf = tmpA
				continue
			}

			const primary = this.getLayerPrimaryTex(layer)
			if (!primary.tex) continue
			if (!layer.clippedToBelow) {
				clipBaseLayer = layer
				clipBaseTex = primary.tex
			}
			const useClipBase = Boolean(layer.clippedToBelow && clipBaseLayer && clipBaseTex)

			const maskTex = this.resolveLayerMaskTex(layer)

			const normEntry = this.getOrLoadUrlTex(`${layer.id}:norm`, layer.perception.normalDataUrl)
			const depthEntry = this.getOrLoadUrlTex(`${layer.id}:depth`, layer.perception.depthDataUrl)
			const segEntry = this.getOrLoadUrlTex(`${layer.id}:seg`, layer.perception.segmentationDataUrl)
			const albedoEntry = this.getOrLoadUrlTex(`${layer.id}:albedo`, layer.perception.albedoDataUrl)
			const roughEntry = this.getOrLoadUrlTex(
				`${layer.id}:rough`,
				layer.perception.roughnessDataUrl
			)
			const metalEntry = this.getOrLoadUrlTex(`${layer.id}:metal`, layer.perception.metallicDataUrl)
			const aoEntry = this.getOrLoadUrlTex(`${layer.id}:ao`, layer.perception.aoDataUrl)
			const emissiveEntry = this.getOrLoadUrlTex(
				`${layer.id}:emissive`,
				layer.perception.emissiveDataUrl
			)

			if (depthEntry?.tex && (layer.id === doc.selectedLayerId || !activeDepthTex)) {
				activeDepthTex = depthEntry.tex
				activeDepthLayer = layer
			}

			if (inspectChannelIdx === 2 && !normEntry?.tex) continue
			if (inspectChannelIdx === 3 && !depthEntry?.tex) continue
			if (inspectChannelIdx === 4 && !maskTex) continue
			if (inspectChannelIdx === 5 && !segEntry?.tex) continue

			const texToDraw = primary.tex
			const layerRelightIntensity = layer.relight?.intensity ?? 1
			const layerRelightActive =
				relightOverride &&
				layer.relight?.enabled !== false &&
				layerRelightIntensity > 0.001 &&
				(Boolean(normEntry?.tex) || (Boolean(depthEntry?.tex) && relight.bumpFromDepth))

			let hasShadowMap = false
			if (castShadowsEnabled && layerRelightActive && this.progShadow) {
				const recvBaseZ = computeLayerBaseZ(layer.zDepth, layerDepthSpread)
				const occluders: Layer[] = []
				for (let j = layerIdx + 1; j < layerList.length; j++) {
					const upper = layerList[j]
					if (
						upper.kind === 'adjustment' ||
						!upper.visible ||
						upper.opacity <= 0.02 ||
						upper.relight?.castShadow === false
					) {
						continue
					}
					if (computeLayerBaseZ(upper.zDepth, layerDepthSpread) > recvBaseZ + 0.005) {
						occluders.push(upper)
					}
				}
				if (occluders.length > 0) {
					this.renderShadowMapsForLayer(
						doc,
						occluders,
						recvBaseZ,
						layerDepthSpread,
						shadowSoftness,
						enabledLights.length,
						posKind,
						dfx
					)
					gl.viewport(0, 0, this.fboW, this.fboH)
					gl.useProgram(prog)
					gl.bindVertexArray(this.emptyVao)
					hasShadowMap = true
				}
			}

			const layerFxActive =
				inspectChannelIdx === 0 &&
				hasActiveLayerEffects(layer.effects) &&
				Boolean(this.progFxBlur && this.progFxStyle)
			if (layerFxActive) {
				this.ensureFxFbos()
				// Clear fboFxTmp as transparent backdrop and isolate this layer into fboFxSrc
				gl.bindFramebuffer(gl.FRAMEBUFFER, this.fboFxTmp!.fbo)
				gl.clearColor(0, 0, 0, 0)
				gl.clear(gl.COLOR_BUFFER_BIT)
				gl.bindFramebuffer(gl.FRAMEBUFFER, this.fboFxSrc!.fbo)
				gl.clearColor(0, 0, 0, 0)
				gl.clear(gl.COLOR_BUFFER_BIT)
				gl.activeTexture(gl.TEXTURE0)
				gl.bindTexture(gl.TEXTURE_2D, this.fboFxTmp!.tex)
				gl.uniform1i(uLoc('uBackdrop'), 0)
			} else {
				gl.bindFramebuffer(gl.FRAMEBUFFER, writeBuf.fbo)
				gl.activeTexture(gl.TEXTURE0)
				gl.bindTexture(gl.TEXTURE_2D, readBuf.tex)
				gl.uniform1i(uLoc('uBackdrop'), 0)
			}

			const isLayerPixelArt =
				layer.pixelSampling === 'nearest'
					? true
					: layer.pixelSampling === 'smooth'
						? false
						: Boolean(doc.pixelArtMode || this.latestOpts.pixelArtMode || layer.pixelSpec)
			gl.activeTexture(gl.TEXTURE1)
			gl.bindTexture(gl.TEXTURE_2D, texToDraw)
			gl.texParameteri(
				gl.TEXTURE_2D,
				gl.TEXTURE_MAG_FILTER,
				isLayerPixelArt ? gl.NEAREST : gl.LINEAR
			)
			if (isLayerPixelArt) {
				gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
			} else {
				const wantMips = primary.hasMipmaps === true
				gl.texParameteri(
					gl.TEXTURE_2D,
					gl.TEXTURE_MIN_FILTER,
					wantMips ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR
				)
			}
			gl.uniform1i(uLoc('uLayerTex'), 1)

			gl.activeTexture(gl.TEXTURE2)
			gl.bindTexture(gl.TEXTURE_2D, maskTex ?? texToDraw)
			gl.uniform1i(uLoc('uMaskTex'), 2)

			gl.activeTexture(gl.TEXTURE3)
			gl.bindTexture(gl.TEXTURE_2D, normEntry?.tex ?? texToDraw)
			gl.uniform1i(uLoc('uNormalTex'), 3)

			gl.activeTexture(gl.TEXTURE4)
			gl.bindTexture(gl.TEXTURE_2D, depthEntry?.tex ?? texToDraw)
			gl.uniform1i(uLoc('uDepthTex'), 4)

			gl.activeTexture(gl.TEXTURE5)
			gl.bindTexture(gl.TEXTURE_2D, segEntry?.tex ?? texToDraw)
			if (segEntry?.tex) {
				gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
				gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
			}
			gl.uniform1i(uLoc('uSegTex'), 5)

			gl.activeTexture(gl.TEXTURE6)
			gl.bindTexture(gl.TEXTURE_2D, this.fboShadow0!.tex)
			gl.uniform1i(uLoc('uShadowTex0'), 6)

			gl.activeTexture(gl.TEXTURE7)
			gl.bindTexture(gl.TEXTURE_2D, this.fboShadow1!.tex)
			gl.uniform1i(uLoc('uShadowTex1'), 7)

			gl.activeTexture(gl.TEXTURE8)
			gl.bindTexture(gl.TEXTURE_2D, albedoEntry?.tex ?? texToDraw)
			gl.uniform1i(uLoc('uAlbedoTex'), 8)

			gl.activeTexture(gl.TEXTURE9)
			gl.bindTexture(gl.TEXTURE_2D, roughEntry?.tex ?? texToDraw)
			gl.uniform1i(uLoc('uRoughnessTex'), 9)

			gl.activeTexture(gl.TEXTURE10)
			gl.bindTexture(gl.TEXTURE_2D, metalEntry?.tex ?? texToDraw)
			gl.uniform1i(uLoc('uMetallicTex'), 10)

			gl.activeTexture(gl.TEXTURE11)
			gl.bindTexture(gl.TEXTURE_2D, aoEntry?.tex ?? texToDraw)
			gl.uniform1i(uLoc('uAoTex'), 11)

			gl.activeTexture(gl.TEXTURE12)
			gl.bindTexture(gl.TEXTURE_2D, emissiveEntry?.tex ?? texToDraw)
			gl.uniform1i(uLoc('uEmissiveTex'), 12)

			gl.activeTexture(gl.TEXTURE13)
			gl.bindTexture(gl.TEXTURE_2D, useClipBase ? clipBaseTex! : texToDraw)
			gl.uniform1i(uLoc('uClipBaseTex'), 13)
			gl.uniform1i(uLoc('uHasClipBase'), useClipBase ? 1 : 0)

			const curveLutTex = this.resolveLayerCurveLutTex(layer)
			gl.activeTexture(gl.TEXTURE14)
			gl.bindTexture(gl.TEXTURE_2D, curveLutTex ?? texToDraw)
			gl.uniform1i(uLoc('uCurveLutTex'), 14)
			gl.uniform1i(uLoc('uHasCurveLut'), curveLutTex ? 1 : 0)
			gl.uniformMatrix3fv(
				uLoc('uClipBaseMatInv'),
				false,
				useClipBase && clipBaseLayer
					? invertAffine3x3(clipBaseLayer, doc.width, doc.height)
					: invertAffine3x3(layer, doc.width, doc.height)
			)

			const depthSrc = depthEntry?.source
			const depthW =
				depthSrc instanceof HTMLImageElement
					? depthSrc.naturalWidth || layer.width
					: depthSrc?.width || layer.width
			const depthH =
				depthSrc instanceof HTMLImageElement
					? depthSrc.naturalHeight || layer.height
					: depthSrc?.height || layer.height
			const priW =
				primary.source instanceof HTMLImageElement
					? primary.source.naturalWidth || layer.width
					: primary.source?.width || layer.width
			const priH =
				primary.source instanceof HTMLImageElement
					? primary.source.naturalHeight || layer.height
					: primary.source?.height || layer.height

			const toneMapperIdx =
				relight.toneMapper === 'agx'
					? 1
					: relight.toneMapper === 'pbr-neutral'
						? 2
						: relight.toneMapper === 'reinhard'
							? 3
							: relight.toneMapper === 'linear'
								? 4
								: 0
			const [sssR, sssG, sssB] = hexToRgb01(relight.subsurfaceColor ?? '#ff6b4a')
			const lightLayerMask = new Float32Array(6)
			for (let li = 0; li < enabledLights.length; li++) {
				const aff = enabledLights[li].affectedLayerIds
				lightLayerMask[li] = !aff || aff.length === 0 || aff.includes(layer.id) ? 1 : 0
			}

			gl.uniform2f(uLoc('uArtboardSize'), doc.width, doc.height)
			gl.uniform1f(uLoc('uArtboardAspect'), artboardAspect)
			gl.uniformMatrix3fv(
				uLoc('uLayerMatInv'),
				false,
				invertAffine3x3(layer, doc.width, doc.height)
			)
			gl.uniformMatrix2fv(
				uLoc('uNormalRotMat'),
				false,
				computeNormalRotMat2(layer.scaleX, layer.scaleY, layer.rotation)
			)
			gl.uniform1i(uLoc('uIsAdjustment'), 0)
			gl.uniform1f(uLoc('uOpacity'), layerFxActive ? 1 : effProps.opacity)
			gl.uniform1i(uLoc('uBlendMode'), layerFxActive ? 0 : (BLEND_MODE_INDEX[layer.blendMode] ?? 0))
			gl.uniform1i(uLoc('uHasMask'), maskTex ? 1 : 0)
			const isAiMask = layer.maskMode === 'ai-edit'
			gl.uniform1i(uLoc('uMaskMode'), isAiMask ? 1 : 0)
			gl.uniform1i(uLoc('uMaskInverted'), layer.maskInverted ? 1 : 0)
			gl.uniform1f(uLoc('uMaskFeather'), Math.max(0, Number(layer.maskFeather) || 0))
			gl.uniform1f(uLoc('uMaskDensity'), clampMaskDensity(layer.maskDensity))
			gl.uniform1i(uLoc('uMaskDisabled'), layer.maskDisabled ? 1 : 0)
			const showRubylith =
				inspectChannelIdx === 0 &&
				!this.exportStraightAlpha &&
				Boolean(maskTex) &&
				!layer.maskDisabled &&
				(isAiMask ||
					(Boolean(this.latestOpts.maskRubylithOverlay) && layer.id === doc.selectedLayerId))
			gl.uniform1i(uLoc('uMaskRubylith'), showRubylith ? 1 : 0)
			gl.uniform1i(uLoc('uHasNormal'), normEntry?.tex ? 1 : 0)
			gl.uniform1i(uLoc('uHasDepth'), depthEntry?.tex ? 1 : 0)
			gl.uniform1i(uLoc('uHasSeg'), segEntry?.tex ? 1 : 0)
			gl.uniform1i(uLoc('uHasAlbedo'), albedoEntry?.tex ? 1 : 0)
			gl.uniform1i(uLoc('uHasRoughness'), roughEntry?.tex ? 1 : 0)
			gl.uniform1i(uLoc('uHasMetallic'), metalEntry?.tex ? 1 : 0)
			gl.uniform1i(uLoc('uHasAo'), aoEntry?.tex ? 1 : 0)
			gl.uniform1i(uLoc('uHasEmissive'), emissiveEntry?.tex ? 1 : 0)
			gl.uniform1i(uLoc('uBumpFromDepth'), relight.bumpFromDepth ? 1 : 0)
			gl.uniform2f(uLoc('uDepthTexelSize'), 1 / Math.max(1, depthW), 1 / Math.max(1, depthH))

			gl.uniform1f(uLoc('uExposure'), layer.adjustments.exposure)
			gl.uniform1f(uLoc('uContrast'), layer.adjustments.contrast)
			gl.uniform1f(uLoc('uSaturation'), layer.adjustments.saturation)
			gl.uniform1f(uLoc('uTemperature'), layer.adjustments.temperature)
			gl.uniform1f(uLoc('uTint'), layer.adjustments.tint)
			gl.uniform1f(uLoc('uVignette'), layer.adjustments.vignette)
			gl.uniform1f(uLoc('uHighlights'), layer.adjustments.highlights ?? 0)
			gl.uniform1f(uLoc('uShadows'), layer.adjustments.shadows ?? 0)
			gl.uniform1f(uLoc('uWhites'), layer.adjustments.whites ?? 0)
			gl.uniform1f(uLoc('uBlacks'), layer.adjustments.blacks ?? 0)
			gl.uniform1f(uLoc('uClarity'), layer.adjustments.clarity ?? 0)
			gl.uniform1f(uLoc('uDehaze'), layer.adjustments.dehaze ?? 0)
			gl.uniform2f(
				uLoc('uShadowTint'),
				layer.adjustments.shadowTint?.[0] ?? 0,
				layer.adjustments.shadowTint?.[1] ?? 0
			)
			gl.uniform2f(
				uLoc('uMidtoneTint'),
				layer.adjustments.midtoneTint?.[0] ?? 0,
				layer.adjustments.midtoneTint?.[1] ?? 0
			)
			gl.uniform2f(
				uLoc('uHighlightTint'),
				layer.adjustments.highlightTint?.[0] ?? 0,
				layer.adjustments.highlightTint?.[1] ?? 0
			)

			gl.uniform1f(uLoc('uParallaxEnabled'), dfx.parallaxEnabled ? 1 : 0)
			gl.uniform2f(
				uLoc('uParallaxOffset'),
				dfx.parallaxX * dfx.parallaxStrength,
				dfx.parallaxY * dfx.parallaxStrength
			)
			gl.uniform1f(uLoc('uLayerZDepth'), layer.zDepth)

			gl.uniform1f(uLoc('uRelightEnabled'), layerRelightActive ? 1 : 0)
			gl.uniform1f(uLoc('uAmbientIntensity'), relight.ambientIntensity)
			gl.uniform3f(uLoc('uAmbientColor'), ambR, ambG, ambB)
			gl.uniform1f(uLoc('uRoughness'), layer.relight?.roughness ?? relight.roughness)
			gl.uniform1f(uLoc('uMetallic'), layer.relight?.metallic ?? relight.metallic ?? 0)
			gl.uniform1f(uLoc('uNormalStrength'), relight.normalStrength)
			gl.uniform1i(uLoc('uFlipNormalX'), relight.flipNormalX ? 1 : 0)
			gl.uniform1i(uLoc('uFlipNormalY'), relight.flipNormalY ? 1 : 0)
			gl.uniform1f(uLoc('uDepthHeightScale'), relight.depthHeightScale ?? 0.14)
			gl.uniform1f(uLoc('uLayerDepthSpread'), layerDepthSpread)
			gl.uniform1f(uLoc('uLayerRelightIntensity'), layerRelightIntensity)
			gl.uniform1i(uLoc('uHasShadowMap'), hasShadowMap ? 1 : 0)
			gl.uniform1f(uLoc('uShadowStrength'), shadowStrength)
			gl.uniform1i(uLoc('uToneMapper'), toneMapperIdx)
			gl.uniform1f(uLoc('uClearcoat'), layer.relight?.clearcoat ?? relight.clearcoat ?? 0)
			gl.uniform1f(uLoc('uClearcoatRoughness'), relight.clearcoatRoughness ?? 0.15)
			gl.uniform1f(uLoc('uSubsurface'), layer.relight?.subsurface ?? relight.subsurface ?? 0)
			gl.uniform3f(uLoc('uSubsurfaceColor'), sssR, sssG, sssB)
			gl.uniform1f(uLoc('uMicroBump'), relight.microBump ?? 0)
			gl.uniform2f(uLoc('uLayerTexelSize'), 1 / Math.max(1, priW), 1 / Math.max(1, priH))
			gl.uniform1f(uLoc('uSelfShadowStrength'), relight.selfShadowStrength ?? 0)
			gl.uniform1fv(uLoc('uLightLayerMask[0]'), lightLayerMask)
			gl.uniform1i(uLoc('uLightCount'), enabledLights.length)
			gl.uniform4fv(uLoc('uLightPosKind[0]'), posKind)
			gl.uniform4fv(uLoc('uLightColorInt[0]'), colInt)
			gl.uniform4fv(uLoc('uLightSpecRad[0]'), specRad)
			gl.uniform1i(uLoc('uInspectChannel'), inspectChannelIdx)
			gl.uniform1i(uLoc('uDepthColormap'), this.latestOpts.depthColormap === 'grayscale' ? 0 : 1)
			gl.uniform1i(uLoc('uNormalDiag'), this.latestOpts.normalDiagOverlay ? 1 : 0)
			gl.uniform1i(uLoc('uInspectSolo'), inspectSolo ? 1 : 0)
			gl.uniform1f(uLoc('uInspectOpacity'), this.latestOpts.inspectOverlayOpacity ?? 1)
			gl.uniform1f(uLoc('uDelightStrength'), relight.delightStrength ?? 0)

			const setUvXform = (name: string, t?: PerceptionUvTransform) => {
				gl.uniform4f(uLoc(name), t?.offsetX ?? 0, t?.offsetY ?? 0, t?.scaleX ?? 1, t?.scaleY ?? 1)
			}
			setUvXform('uNormalUvXform', layer.perception.normalTransform)
			setUvXform('uDepthUvXform', layer.perception.depthTransform)
			setUvXform('uSegUvXform', layer.perception.segmentationTransform)
			setUvXform('uAlbedoUvXform', layer.perception.albedoTransform)

			gl.drawArrays(gl.TRIANGLES, 0, 6)

			if (layerFxActive && this.progFxStyle && this.fboFxSrc && this.fboFxBlur) {
				const fx = layer.effects!
				const fboScale = this.fboW / Math.max(1, doc.width)
				const sProg = this.progFxStyle
				const sLoc = (n: string) => this.getUniformLoc(sProg, n)

				// 1. Optional Gaussian blur directly on isolated artboard-space layer
				if ((fx.blurRadius ?? 0) > 0.15) {
					this.runFxBlurPass(this.fboFxSrc, this.fboFxSrc, fx.blurRadius!, doc.width)
				}

				// 2. Optional Drop Shadow behind layer
				if (fx.dropShadow?.enabled && fx.dropShadow.opacity > 0.001) {
					const ds = fx.dropShadow
					const shadowSrc =
						ds.blur > 0.15
							? (() => {
									this.runFxBlurPass(this.fboFxSrc!, this.fboFxBlur!, ds.blur, doc.width)
									return this.fboFxBlur!
								})()
							: this.fboFxSrc
					const [sr, sg, sb] = hexToRgb01(ds.color)
					gl.useProgram(sProg)
					gl.bindVertexArray(this.emptyVao)
					gl.bindFramebuffer(gl.FRAMEBUFFER, writeBuf.fbo)
					gl.activeTexture(gl.TEXTURE0)
					gl.bindTexture(gl.TEXTURE_2D, readBuf.tex)
					gl.uniform1i(sLoc('uBackdrop'), 0)
					gl.activeTexture(gl.TEXTURE1)
					gl.bindTexture(gl.TEXTURE_2D, shadowSrc.tex)
					gl.uniform1i(sLoc('uSrcTex'), 1)
					gl.uniform1i(sLoc('uMode'), 0)
					// FBO Y=0 is bottom, so +offsetY down in artboard coords samples higher FBO Y!
					gl.uniform2f(
						sLoc('uOffsetUv'),
						-ds.offsetX / Math.max(1, doc.width),
						ds.offsetY / Math.max(1, doc.height)
					)
					gl.uniform3f(sLoc('uTintColor'), sr, sg, sb)
					gl.uniform1f(sLoc('uTintOpacity'), Math.max(0, Math.min(1, ds.opacity)))
					gl.uniform1f(sLoc('uSpread'), Math.max(0, Math.min(0.9, ds.spread)))
					gl.uniform1i(sLoc('uScreenBlend'), 0)
					gl.uniform1f(sLoc('uOpacity'), effProps.opacity)
					gl.drawArrays(gl.TRIANGLES, 0, 6)
					const tmpS = readBuf
					readBuf = writeBuf
					writeBuf = tmpS
				}

				// 3. Optional Outer Glow behind layer
				if (fx.outerGlow?.enabled && fx.outerGlow.opacity > 0.001) {
					const og = fx.outerGlow
					const glowSrc =
						og.blur > 0.15
							? (() => {
									this.runFxBlurPass(this.fboFxSrc!, this.fboFxBlur!, og.blur, doc.width)
									return this.fboFxBlur!
								})()
							: this.fboFxSrc
					const [gr, gg, gb] = hexToRgb01(og.color)
					gl.useProgram(sProg)
					gl.bindVertexArray(this.emptyVao)
					gl.bindFramebuffer(gl.FRAMEBUFFER, writeBuf.fbo)
					gl.activeTexture(gl.TEXTURE0)
					gl.bindTexture(gl.TEXTURE_2D, readBuf.tex)
					gl.uniform1i(sLoc('uBackdrop'), 0)
					gl.activeTexture(gl.TEXTURE1)
					gl.bindTexture(gl.TEXTURE_2D, glowSrc.tex)
					gl.uniform1i(sLoc('uSrcTex'), 1)
					gl.uniform1i(sLoc('uMode'), 0)
					gl.uniform2f(sLoc('uOffsetUv'), 0, 0)
					gl.uniform3f(sLoc('uTintColor'), gr, gg, gb)
					gl.uniform1f(sLoc('uTintOpacity'), Math.max(0, Math.min(1, og.opacity)))
					gl.uniform1f(sLoc('uSpread'), Math.max(0, Math.min(0.9, og.spread)))
					gl.uniform1i(sLoc('uScreenBlend'), 1)
					gl.uniform1f(sLoc('uOpacity'), effProps.opacity)
					gl.drawArrays(gl.TRIANGLES, 0, 6)
					const tmpG = readBuf
					readBuf = writeBuf
					writeBuf = tmpG
				}

				// 4. Composite isolated layer + optional Stroke with true blend mode & opacity
				const st = fx.stroke
				const [strR, strG, strB] = hexToRgb01(st?.color ?? '#c4681e')
				const strokePosIdx = st?.position === 'inside' ? 2 : st?.position === 'center' ? 1 : 0
				gl.useProgram(sProg)
				gl.bindVertexArray(this.emptyVao)
				gl.bindFramebuffer(gl.FRAMEBUFFER, writeBuf.fbo)
				gl.activeTexture(gl.TEXTURE0)
				gl.bindTexture(gl.TEXTURE_2D, readBuf.tex)
				gl.uniform1i(sLoc('uBackdrop'), 0)
				gl.activeTexture(gl.TEXTURE1)
				gl.bindTexture(gl.TEXTURE_2D, this.fboFxSrc.tex)
				gl.uniform1i(sLoc('uSrcTex'), 1)
				gl.uniform1i(sLoc('uMode'), 1)
				gl.uniform1i(sLoc('uStrokeEnabled'), st?.enabled ? 1 : 0)
				gl.uniform1f(sLoc('uStrokeWidthPx'), (st?.width ?? 0) * fboScale)
				gl.uniform1i(sLoc('uStrokePos'), strokePosIdx)
				gl.uniform3f(sLoc('uStrokeColor'), strR, strG, strB)
				gl.uniform1f(sLoc('uStrokeOpacity'), Math.max(0, Math.min(1, st?.opacity ?? 1)))
				gl.uniform2f(sLoc('uFboTexelSize'), 1 / Math.max(1, this.fboW), 1 / Math.max(1, this.fboH))
				gl.uniform1i(sLoc('uBlendMode'), BLEND_MODE_INDEX[layer.blendMode] ?? 0)
				gl.uniform1f(sLoc('uOpacity'), effProps.opacity)
				gl.drawArrays(gl.TRIANGLES, 0, 6)

				const tmpL = readBuf
				readBuf = writeBuf
				writeBuf = tmpL

				// Restore layer shader for subsequent layers
				gl.useProgram(prog)
				gl.bindVertexArray(this.emptyVao)
			} else {
				const tmp = readBuf
				readBuf = writeBuf
				writeBuf = tmp
			}
		}

		// Copy result into targetFbo if needed
		if (readBuf !== targetFbo) {
			gl.bindFramebuffer(gl.READ_FRAMEBUFFER, readBuf.fbo)
			gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, targetFbo.fbo)
			gl.blitFramebuffer(
				0,
				0,
				this.fboW,
				this.fboH,
				0,
				0,
				this.fboW,
				this.fboH,
				gl.COLOR_BUFFER_BIT,
				gl.NEAREST
			)
		}

		return { activeDepthTex, activeDepthLayer }
	}

	private renderWorldDepthPass(doc: StudioDocument): WebGLTexture | null {
		const gl = this.gl
		const prog = this.progWorldDepth
		if (!gl || !prog || !this.fboWorldDepthA || !this.fboWorldDepthB) return null

		gl.viewport(0, 0, this.fboW, this.fboH)
		gl.useProgram(prog)
		gl.bindVertexArray(this.emptyVao)
		const wLoc = (n: string) => this.getUniformLoc(prog, n)

		let readBuf = this.fboWorldDepthA
		let writeBuf = this.fboWorldDepthB
		gl.bindFramebuffer(gl.FRAMEBUFFER, readBuf.fbo)
		gl.clearColor(0, 0, 0, 0)
		gl.clear(gl.COLOR_BUFFER_BIT)

		const dfx = doc.depthFx
		for (const layer of doc.layers) {
			if (!layer.visible || layer.opacity <= 0.02) continue
			const primary = this.getLayerPrimaryTex(layer)
			if (!primary.tex) continue
			const maskTex = this.resolveLayerMaskTex(layer)
			const depthEntry = this.getOrLoadUrlTex(`${layer.id}:depth`, layer.perception.depthDataUrl)

			gl.bindFramebuffer(gl.FRAMEBUFFER, writeBuf.fbo)
			gl.activeTexture(gl.TEXTURE0)
			gl.bindTexture(gl.TEXTURE_2D, readBuf.tex)
			gl.uniform1i(wLoc('uBackdrop'), 0)

			gl.activeTexture(gl.TEXTURE1)
			gl.bindTexture(gl.TEXTURE_2D, primary.tex)
			gl.uniform1i(wLoc('uLayerTex'), 1)

			gl.activeTexture(gl.TEXTURE2)
			gl.bindTexture(gl.TEXTURE_2D, maskTex ?? primary.tex)
			gl.uniform1i(wLoc('uMaskTex'), 2)

			gl.activeTexture(gl.TEXTURE3)
			gl.bindTexture(gl.TEXTURE_2D, depthEntry?.tex ?? primary.tex)
			gl.uniform1i(wLoc('uDepthTex'), 3)

			gl.uniform2f(wLoc('uArtboardSize'), doc.width, doc.height)
			gl.uniformMatrix3fv(
				wLoc('uLayerMatInv'),
				false,
				invertAffine3x3(layer, doc.width, doc.height)
			)
			gl.uniform1f(wLoc('uOpacity'), layer.opacity)
			gl.uniform1i(wLoc('uHasMask'), maskTex ? 1 : 0)
			gl.uniform1i(wLoc('uMaskMode'), layer.maskMode === 'ai-edit' ? 1 : 0)
			gl.uniform1i(wLoc('uMaskInverted'), layer.maskInverted ? 1 : 0)
			gl.uniform1f(wLoc('uMaskDensity'), clampMaskDensity(layer.maskDensity))
			gl.uniform1i(wLoc('uMaskDisabled'), layer.maskDisabled ? 1 : 0)
			gl.uniform1i(wLoc('uHasDepth'), depthEntry?.tex ? 1 : 0)
			const dt = layer.perception.depthTransform
			gl.uniform4f(
				wLoc('uDepthUvXform'),
				dt?.offsetX ?? 0,
				dt?.offsetY ?? 0,
				dt?.scaleX ?? 1,
				dt?.scaleY ?? 1
			)
			gl.uniform1f(wLoc('uLayerZDepth'), layer.zDepth)
			gl.uniform1f(wLoc('uParallaxEnabled'), dfx.parallaxEnabled ? 1 : 0)
			gl.uniform2f(
				wLoc('uParallaxOffset'),
				dfx.parallaxX * dfx.parallaxStrength,
				dfx.parallaxY * dfx.parallaxStrength
			)

			gl.drawArrays(gl.TRIANGLES, 0, 6)
			const tmp = readBuf
			readBuf = writeBuf
			writeBuf = tmp
		}
		return readBuf.tex
	}

	private renderWebGL2(doc: StudioDocument): void {
		const gl = this.gl!
		this.ensureFbos(doc.width, doc.height)
		const channelIdx =
			this.latestOpts.channel === 'alpha'
				? 1
				: this.latestOpts.channel === 'normals'
					? 2
					: this.latestOpts.channel === 'depth'
						? 3
						: this.latestOpts.channel === 'mask'
							? 4
							: this.latestOpts.channel === 'segmentation'
								? 5
								: this.latestOpts.channel === 'albedo'
									? 6
									: 0

		const compareUnlit = Boolean(this.latestOpts.compareUnlit) && channelIdx === 0
		const wipeActive = !compareUnlit && this.latestOpts.wipeEnabled && channelIdx === 0
		if (wipeActive) {
			const prevLayers =
				this.latestOpts.wipeMode === 'history' ? this.latestOpts.historyPrevLayers : undefined
			this.renderPassLayers(doc, this.fboRaw!, false, 0, prevLayers)
		}
		const { activeDepthTex, activeDepthLayer } = this.renderPassLayers(
			doc,
			this.fboFinal!,
			compareUnlit ? false : doc.relight.enabled,
			channelIdx
		)

		const dfx = doc.depthFx
		const ssaoStrength = compareUnlit ? 0 : (doc.relight.ssaoStrength ?? 0)
		const needsWorldDepth =
			channelIdx === 0 &&
			!compareUnlit &&
			(dfx.dofEnabled || dfx.fogEnabled || ssaoStrength > 0.001)
		const worldDepthTex = needsWorldDepth ? this.renderWorldDepthPass(doc) : null

		// Post pass: DoF bokeh + SSAO + Depth fog + Split wipe + triangular dithering -> fboPostOut (RGBA8)
		gl.bindFramebuffer(gl.FRAMEBUFFER, this.fboPostOut!.fbo)
		gl.viewport(0, 0, this.fboW, this.fboH)
		gl.useProgram(this.progPost!)
		gl.bindVertexArray(this.emptyVao)
		const pLoc = (n: string) => this.getUniformLoc(this.progPost!, n)

		gl.activeTexture(gl.TEXTURE0)
		gl.bindTexture(gl.TEXTURE_2D, this.fboFinal!.tex)
		gl.uniform1i(pLoc('uColorTex'), 0)

		gl.activeTexture(gl.TEXTURE1)
		gl.bindTexture(gl.TEXTURE_2D, this.fboRaw!.tex)
		gl.uniform1i(pLoc('uRawTex'), 1)

		gl.activeTexture(gl.TEXTURE2)
		gl.bindTexture(gl.TEXTURE_2D, worldDepthTex ?? activeDepthTex ?? this.fboFinal!.tex)
		gl.uniform1i(pLoc('uDepthTex'), 2)

		gl.uniform1i(
			pLoc('uHasDepth'),
			!compareUnlit && channelIdx === 0 && (Boolean(worldDepthTex) || Boolean(activeDepthTex))
				? 1
				: 0
		)
		gl.uniform1i(pLoc('uUseWorldDepth'), worldDepthTex ? 1 : 0)
		gl.uniform2f(pLoc('uResolution'), this.fboW, this.fboH)
		gl.uniform2f(pLoc('uArtboardSize'), doc.width, doc.height)

		if (activeDepthLayer) {
			gl.uniformMatrix3fv(
				pLoc('uDepthLayerMatInv'),
				false,
				invertAffine3x3(activeDepthLayer, doc.width, doc.height)
			)
			const dt = activeDepthLayer.perception.depthTransform
			gl.uniform4f(
				pLoc('uDepthUvXform'),
				dt?.offsetX ?? 0,
				dt?.offsetY ?? 0,
				dt?.scaleX ?? 1,
				dt?.scaleY ?? 1
			)
			gl.uniform1f(pLoc('uDepthLayerZDepth'), activeDepthLayer.zDepth)
		} else {
			gl.uniformMatrix3fv(
				pLoc('uDepthLayerMatInv'),
				false,
				new Float32Array([
					1 / Math.max(1, doc.width),
					0,
					0,
					0,
					1 / Math.max(1, doc.height),
					0,
					0,
					0,
					1
				])
			)
			gl.uniform4f(pLoc('uDepthUvXform'), 0, 0, 1, 1)
			gl.uniform1f(pLoc('uDepthLayerZDepth'), 0.5)
		}
		gl.uniform1f(
			pLoc('uDepthParallaxEnabled'),
			!compareUnlit && dfx.parallaxEnabled && channelIdx === 0 ? 1 : 0
		)
		gl.uniform2f(
			pLoc('uDepthParallaxOffset'),
			dfx.parallaxX * dfx.parallaxStrength,
			dfx.parallaxY * dfx.parallaxStrength
		)

		gl.uniform1f(pLoc('uDofEnabled'), dfx.dofEnabled && channelIdx === 0 ? 1 : 0)
		gl.uniform1f(pLoc('uFocusDepth'), dfx.focusDepth)
		gl.uniform1f(pLoc('uAperture'), dfx.aperture)
		gl.uniform1f(pLoc('uMaxBlurPx'), dfx.maxBlurPx)

		gl.uniform1f(pLoc('uSsaoStrength'), channelIdx === 0 ? ssaoStrength : 0)
		gl.uniform1f(pLoc('uSsaoRadius'), doc.relight.ssaoRadius ?? 8)

		const [fogR, fogG, fogB] = hexToRgb01(dfx.fogColor)
		gl.uniform1f(pLoc('uFogEnabled'), !compareUnlit && dfx.fogEnabled && channelIdx === 0 ? 1 : 0)
		gl.uniform3f(pLoc('uFogColor'), fogR, fogG, fogB)
		gl.uniform1f(pLoc('uFogDensity'), dfx.fogDensity)
		gl.uniform1f(pLoc('uFogStart'), dfx.fogStart)

		gl.uniform1f(pLoc('uWipeEnabled'), wipeActive ? 1 : 0)
		gl.uniform1f(pLoc('uWipeX'), this.latestOpts.wipeX)

		const pfx = doc.postFx
		const pfxOn = !compareUnlit && channelIdx === 0 && Boolean(pfx)
		gl.uniform1f(pLoc('uFilmGrain'), pfxOn ? (pfx?.filmGrain ?? 0) : 0)
		gl.uniform1f(pLoc('uChromaticAberration'), pfxOn ? (pfx?.chromaticAberration ?? 0) : 0)
		gl.uniform1f(pLoc('uHalftone'), pfxOn ? (pfx?.halftone ?? 0) : 0)
		gl.uniform1f(pLoc('uHalftoneScale'), pfx?.halftoneScale ?? 10)
		gl.uniform1f(pLoc('uRisograph'), pfxOn ? (pfx?.risograph ?? 0) : 0)
		gl.uniform1f(pLoc('uPaperEmboss'), pfxOn ? (pfx?.paperEmboss ?? 0) : 0)
		gl.uniform1f(pLoc('uBloom'), pfxOn ? (pfx?.bloom ?? 0) : 0)
		gl.uniform1i(pLoc('uOutputPremult'), this.exportStraightAlpha ? 0 : 1)
		gl.uniform1i(
			pLoc('uShowZebras'),
			Boolean(this.latestOpts.showZebras) && channelIdx === 0 && !this.exportStraightAlpha ? 1 : 0
		)

		gl.drawArrays(gl.TRIANGLES, 0, 6)

		// When rendering strictly for straight-alpha export readback, skip screen presentation
		if (this.exportStraightAlpha) return

		// Present to screen canvas
		gl.bindFramebuffer(gl.FRAMEBUFFER, null)
		gl.viewport(0, 0, this.canvas.width, this.canvas.height)
		gl.useProgram(this.progPresent!)

		const dpr = window.devicePixelRatio || 1
		const effZoom = this.latestCam.zoom * dpr
		const prLoc = (n: string) => this.getUniformLoc(this.progPresent!, n)
		gl.activeTexture(gl.TEXTURE0)
		gl.bindTexture(gl.TEXTURE_2D, this.fboPostOut!.tex)
		const isDocPixelArt = Boolean(doc.pixelArtMode || this.latestOpts.pixelArtMode)
		const needsMipMin =
			!isDocPixelArt && effZoom * (doc.width / Math.max(1, this.fboW)) < 0.999 && channelIdx !== 5
		if (needsMipMin) {
			gl.generateMipmap(gl.TEXTURE_2D)
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
		} else {
			gl.texParameteri(
				gl.TEXTURE_2D,
				gl.TEXTURE_MIN_FILTER,
				isDocPixelArt || channelIdx === 5 ? gl.NEAREST : gl.LINEAR
			)
		}
		gl.texParameteri(
			gl.TEXTURE_2D,
			gl.TEXTURE_MAG_FILTER,
			isDocPixelArt || channelIdx === 5 ? gl.NEAREST : gl.LINEAR
		)
		gl.uniform1i(prLoc('uFinalTex'), 0)
		gl.uniform1i(prLoc('uPixelArtMode'), isDocPixelArt ? 1 : 0)

		gl.uniform2f(prLoc('uViewportPx'), this.canvas.width, this.canvas.height)
		gl.uniform2f(prLoc('uArtboardPx'), doc.width, doc.height)
		gl.uniform2f(prLoc('uPanPx'), this.latestCam.panX * dpr, this.latestCam.panY * dpr)
		gl.uniform1f(prLoc('uZoom'), effZoom)

		const [wsR, wsG, wsB] = hexToRgb01(this.latestOpts.workspaceBgHex)
		gl.uniform3f(prLoc('uWorkspaceBg'), wsR, wsG, wsB)
		const hasBg = doc.backgroundColor !== 'transparent' && channelIdx === 0
		const [bgR, bgG, bgB] = hasBg ? hexToRgb01(doc.backgroundColor) : [1, 1, 1]
		gl.uniform1f(prLoc('uHasBgColor'), hasBg ? 1 : 0)
		gl.uniform3f(prLoc('uBgColor'), bgR, bgG, bgB)
		const wrapIdx =
			this.latestOpts.wrapMode === 'grid'
				? 1
				: this.latestOpts.wrapMode === 'brick-row'
					? 2
					: this.latestOpts.wrapMode === 'brick-col'
						? 3
						: 0
		gl.uniform1i(prLoc('uWrapMode'), wrapIdx)

		gl.drawArrays(gl.TRIANGLES, 0, 6)
	}

	private readSourceRgbaAt(
		source: HTMLImageElement | HTMLCanvasElement,
		u: number,
		v: number
	): [number, number, number, number] | null {
		const srcW = source instanceof HTMLImageElement ? source.naturalWidth : source.width
		const srcH = source instanceof HTMLImageElement ? source.naturalHeight : source.height
		if (srcW <= 0 || srcH <= 0) return null
		try {
			if (!this.hitCanvas) {
				this.hitCanvas = document.createElement('canvas')
				this.hitCanvas.width = 1
				this.hitCanvas.height = 1
				this.hitCtx = this.hitCanvas.getContext('2d', { willReadFrequently: true })
			}
			if (!this.hitCtx) return null
			this.hitCtx.clearRect(0, 0, 1, 1)
			const sx = Math.min(srcW - 1, Math.max(0, Math.floor(u * srcW)))
			const sy = Math.min(srcH - 1, Math.max(0, Math.floor(v * srcH)))
			this.hitCtx.drawImage(source, sx, sy, 1, 1, 0, 0, 1, 1)
			const d = this.hitCtx.getImageData(0, 0, 1, 1).data
			return [d[0], d[1], d[2], d[3]]
		} catch {
			return null
		}
	}

	private resolveLayerMaskSource(layer: Layer): HTMLImageElement | HTMLCanvasElement | null {
		const live = this.latestOpts.liveMaskOverride
		if (live && live.layerId === layer.id) return live.canvas
		return this.getOrLoadUrlTex(`${layer.id}:mask`, layer.maskDataUrl)?.source ?? null
	}

	private buildMaskedCanvas2DSource(
		layer: Layer,
		source: HTMLImageElement | HTMLCanvasElement
	): HTMLImageElement | HTMLCanvasElement {
		if (layer.maskMode === 'ai-edit' || layer.maskDisabled) return source
		const maskSrc = this.resolveLayerMaskSource(layer)
		if (!maskSrc) return source
		const isLiveMask = this.latestOpts.liveMaskOverride?.layerId === layer.id
		const isLiveRaster = this.latestOpts.liveRasterOverride?.layerId === layer.id
		const cacheKey =
			!isLiveMask && !isLiveRaster
				? `${layer.srcDataUrl?.length ?? 0}:${layer.maskDataUrl?.length ?? 0}:${layer.maskInverted ? 1 : 0}:${layer.maskFeather}:${clampMaskDensity(layer.maskDensity)}:${layer.width}x${layer.height}`
				: null
		if (cacheKey) {
			const hit = this.masked2dCache.get(layer.id)
			if (hit && hit.key === cacheKey) return hit.canvas
		}
		const w = Math.max(
			1,
			Math.round(
				source instanceof HTMLImageElement
					? source.naturalWidth || layer.width
					: source.width || layer.width
			)
		)
		const h = Math.max(
			1,
			Math.round(
				source instanceof HTMLImageElement
					? source.naturalHeight || layer.height
					: source.height || layer.height
			)
		)
		const out = document.createElement('canvas')
		out.width = w
		out.height = h
		const octx = out.getContext('2d')
		if (!octx) return source
		octx.drawImage(source, 0, 0, w, h)
		const srcData = octx.getImageData(0, 0, w, h)

		const mCanvas = document.createElement('canvas')
		mCanvas.width = w
		mCanvas.height = h
		const mctx = mCanvas.getContext('2d')
		if (!mctx) return source
		const feather = Math.max(0, Number(layer.maskFeather) || 0)
		if (feather > 0.1) mctx.filter = `blur(${feather.toFixed(2)}px)`
		mctx.drawImage(maskSrc, 0, 0, w, h)
		mctx.filter = 'none'
		const mData = mctx.getImageData(0, 0, w, h).data
		const sp = srcData.data
		const density = clampMaskDensity(layer.maskDensity)
		const inverted = Boolean(layer.maskInverted)
		for (let i = 0; i < sp.length; i += 4) {
			const raw = (mData[i]! / 255) * (mData[i + 3]! / 255)
			const eff = computeEffectiveMaskAlpha(raw, { inverted, density, disabled: false })
			sp[i + 3] = Math.round(sp[i + 3]! * eff)
		}
		octx.putImageData(srcData, 0, 0)
		if (cacheKey) this.masked2dCache.set(layer.id, { key: cacheKey, canvas: out })
		return out
	}

	private renderCanvas2D(doc: StudioDocument): void {
		const ctx = this.ctx2d!
		const dpr = window.devicePixelRatio || 1
		const channel = this.latestOpts.channel
		const solo = this.latestOpts.inspectSoloSelected ?? true
		const groupMap = buildGroupMap(doc.groups)
		ctx.save()
		ctx.fillStyle = this.latestOpts.workspaceBgHex
		ctx.fillRect(0, 0, this.canvas.width, this.canvas.height)

		ctx.translate(this.latestCam.panX * dpr, this.latestCam.panY * dpr)
		ctx.scale(this.latestCam.zoom * dpr, this.latestCam.zoom * dpr)

		ctx.fillStyle =
			doc.backgroundColor === 'transparent' || channel !== 'composite'
				? '#e5e5e5'
				: doc.backgroundColor
		ctx.fillRect(0, 0, doc.width, doc.height)

		let baseLayer: Layer | null = null
		let baseSource: HTMLImageElement | HTMLCanvasElement | null = null

		for (const layer of doc.layers) {
			const eff = resolveEffectiveLayerProps(layer, groupMap)
			if (!eff.visible) continue
			if (channel !== 'composite' && solo && layer.id !== doc.selectedLayerId) continue

			// Canvas2D fallback for Adjustment Layers
			if (layer.kind === 'adjustment') {
				if (channel !== 'composite' || eff.opacity <= 0.001) continue
				const artX = Math.max(0, Math.round(this.latestCam.panX * dpr))
				const artY = Math.max(0, Math.round(this.latestCam.panY * dpr))
				const artW = Math.min(
					this.canvas.width - artX,
					Math.max(1, Math.round(doc.width * this.latestCam.zoom * dpr))
				)
				const artH = Math.min(
					this.canvas.height - artY,
					Math.max(1, Math.round(doc.height * this.latestCam.zoom * dpr))
				)
				if (artW > 0 && artH > 0) {
					const imgData = ctx.getImageData(artX, artY, artW, artH)
					const d = imgData.data
					const op = eff.opacity
					for (let i = 0; i < d.length; i += 4) {
						if (d[i + 3]! === 0) continue
						const r0 = d[i]! / 255
						const g0 = d[i + 1]! / 255
						const b0 = d[i + 2]! / 255
						const [gr, gg, gb] = evaluateDarkroomRgb([r0, g0, b0], layer.adjustments)
						d[i] = Math.round((r0 + (gr - r0) * op) * 255)
						d[i + 1] = Math.round((g0 + (gg - g0) * op) * 255)
						d[i + 2] = Math.round((b0 + (gb - b0) * op) * 255)
					}
					ctx.putImageData(imgData, artX, artY)
				}
				continue
			}

			let drawSource = this.getLayerPrimaryTex(layer).source
			if (channel === 'normals') {
				drawSource =
					this.getOrLoadUrlTex(`${layer.id}:norm`, layer.perception.normalDataUrl)?.source ?? null
			} else if (channel === 'depth') {
				drawSource =
					this.getOrLoadUrlTex(`${layer.id}:depth`, layer.perception.depthDataUrl)?.source ?? null
			} else if (channel === 'albedo') {
				drawSource =
					this.getOrLoadUrlTex(`${layer.id}:albedo`, layer.perception.albedoDataUrl)?.source ?? null
			} else if (channel === 'segmentation') {
				drawSource =
					this.getOrLoadUrlTex(`${layer.id}:seg`, layer.perception.segmentationDataUrl)?.source ??
					null
			} else if (channel === 'mask') {
				drawSource = this.resolveLayerMaskSource(layer)
			} else if (drawSource) {
				drawSource = this.buildMaskedCanvas2DSource(layer, drawSource)
			}
			if (!drawSource) continue
			if (!layer.clippedToBelow) {
				baseLayer = layer
				baseSource = drawSource
			}

			const absW = layer.width * Math.abs(layer.scaleX)
			const absH = layer.height * Math.abs(layer.scaleY)
			const cx = layer.x + absW * 0.5
			const cy = layer.y + absH * 0.5

			if (channel === 'composite' && layer.clippedToBelow && baseLayer && baseSource) {
				const tmpClip = document.createElement('canvas')
				tmpClip.width = doc.width
				tmpClip.height = doc.height
				const tctx = tmpClip.getContext('2d')
				if (tctx) {
					tctx.save()
					tctx.translate(cx, cy)
					tctx.rotate((layer.rotation * Math.PI) / 180)
					tctx.scale(layer.scaleX < 0 ? -1 : 1, layer.scaleY < 0 ? -1 : 1)
					tctx.drawImage(drawSource, -absW * 0.5, -absH * 0.5, absW, absH)
					tctx.restore()
					tctx.globalCompositeOperation = 'destination-in'
					const bw = baseLayer.width * Math.abs(baseLayer.scaleX)
					const bh = baseLayer.height * Math.abs(baseLayer.scaleY)
					tctx.save()
					tctx.translate(baseLayer.x + bw * 0.5, baseLayer.y + bh * 0.5)
					tctx.rotate((baseLayer.rotation * Math.PI) / 180)
					tctx.scale(baseLayer.scaleX < 0 ? -1 : 1, baseLayer.scaleY < 0 ? -1 : 1)
					tctx.drawImage(baseSource, -bw * 0.5, -bh * 0.5, bw, bh)
					tctx.restore()
					ctx.save()
					ctx.globalAlpha = eff.opacity
					ctx.globalCompositeOperation = CANVAS2D_BLEND[layer.blendMode] ?? 'source-over'
					ctx.drawImage(tmpClip, 0, 0)
					ctx.restore()
					continue
				}
			}

			ctx.save()
			ctx.globalAlpha = channel === 'composite' ? eff.opacity : 1
			ctx.globalCompositeOperation =
				channel === 'composite' ? (CANVAS2D_BLEND[layer.blendMode] ?? 'source-over') : 'source-over'
			ctx.imageSmoothingEnabled =
				channel !== 'segmentation' &&
				!doc.pixelArtMode &&
				!this.latestOpts.pixelArtMode &&
				!layer.pixelSpec
			const fx = channel === 'composite' ? layer.effects : undefined
			if (fx) {
				if ((fx.blurRadius ?? 0) > 0.15) {
					ctx.filter = `blur(${(fx.blurRadius! * this.latestCam.zoom * dpr).toFixed(1)}px)`
				}
				if (fx.dropShadow?.enabled && fx.dropShadow.opacity > 0.01) {
					const [sr, sg, sb] = hexToRgb01(fx.dropShadow.color)
					ctx.shadowColor = `rgba(${Math.round(sr * 255)},${Math.round(sg * 255)},${Math.round(sb * 255)},${fx.dropShadow.opacity.toFixed(2)})`
					ctx.shadowBlur = fx.dropShadow.blur * this.latestCam.zoom * dpr
					ctx.shadowOffsetX = fx.dropShadow.offsetX * this.latestCam.zoom * dpr
					ctx.shadowOffsetY = fx.dropShadow.offsetY * this.latestCam.zoom * dpr
				} else if (fx.outerGlow?.enabled && fx.outerGlow.opacity > 0.01) {
					const [gr, gg, gb] = hexToRgb01(fx.outerGlow.color)
					ctx.shadowColor = `rgba(${Math.round(gr * 255)},${Math.round(gg * 255)},${Math.round(gb * 255)},${fx.outerGlow.opacity.toFixed(2)})`
					ctx.shadowBlur = fx.outerGlow.blur * this.latestCam.zoom * dpr
					ctx.shadowOffsetX = 0
					ctx.shadowOffsetY = 0
				}
			}
			ctx.translate(cx, cy)
			ctx.rotate((layer.rotation * Math.PI) / 180)
			ctx.scale(layer.scaleX < 0 ? -1 : 1, layer.scaleY < 0 ? -1 : 1)
			ctx.drawImage(drawSource, -absW * 0.5, -absH * 0.5, absW, absH)
			ctx.restore()
		}
		ctx.restore()
	}

	public inspectPixelAt(
		doc: StudioDocument,
		channel: ViewChannel,
		artX: number,
		artY: number,
		soloSelected = true
	): InspectPixelSample | null {
		if (channel === 'composite') return null
		const hasMapFor = (l: Layer): boolean => {
			if (channel === 'alpha') return true
			if (channel === 'albedo') return Boolean(l.perception.albedoDataUrl || l.srcDataUrl)
			if (channel === 'normals') return Boolean(l.perception.normalDataUrl)
			if (channel === 'depth') return Boolean(l.perception.depthDataUrl)
			if (channel === 'segmentation') return Boolean(l.perception.segmentationDataUrl)
			if (channel === 'mask') {
				const live = this.latestOpts.liveMaskOverride
				return Boolean(l.maskDataUrl || (live && live.layerId === l.id))
			}
			return false
		}

		let target: Layer | null = null
		if (soloSelected) {
			target = doc.layers.find((l) => l.id === doc.selectedLayerId) ?? null
		} else {
			for (let i = doc.layers.length - 1; i >= 0; i--) {
				const l = doc.layers[i]
				if (!l.visible || !hasMapFor(l)) continue
				const m = invertAffine3x3(l, doc.width, doc.height)
				const u = m[0] * artX + m[3] * artY + m[6]
				const v = m[1] * artX + m[4] * artY + m[7]
				if (u >= 0 && u <= 1 && v >= 0 && v <= 1) {
					target = l
					break
				}
			}
			if (!target) {
				target = doc.layers.find((l) => l.id === doc.selectedLayerId) ?? null
			}
		}
		if (!target) return null

		const hasMap = hasMapFor(target)
		const m = invertAffine3x3(target, doc.width, doc.height)
		const u = m[0] * artX + m[3] * artY + m[6]
		const v = m[1] * artX + m[4] * artY + m[7]
		if (u < 0 || u > 1 || v < 0 || v > 1) {
			return {
				layerId: target.id,
				layerName: target.name,
				channel,
				hasMap,
				inBounds: false,
				artX: Math.round(artX),
				artY: Math.round(artY),
				alpha: 0
			}
		}

		const primary = this.getLayerPrimaryTex(target)
		const rgba = primary.source ? this.readSourceRgbaAt(primary.source, u, v) : null
		const alpha = rgba ? rgba[3] / 255 : 0
		const base: InspectPixelSample = {
			layerId: target.id,
			layerName: target.name,
			channel,
			hasMap,
			inBounds: true,
			artX: Math.round(artX),
			artY: Math.round(artY),
			alpha
		}
		if (!hasMap) return base

		if (channel === 'normals') {
			const [mu, mv] = applyPerceptionUv(u, v, target.perception.normalTransform)
			if (mu < 0 || mu > 1 || mv < 0 || mv > 1) return { ...base, inBounds: false }
			const normSrc = this.getOrLoadUrlTex(
				`${target.id}:norm`,
				target.perception.normalDataUrl
			)?.source
			const nRgba = normSrc ? this.readSourceRgbaAt(normSrc, mu, mv) : null
			if (nRgba) {
				const decoded = decodeNormalSample(nRgba[0], nRgba[1], nRgba[2], nRgba[3], {
					flipX: doc.relight.flipNormalX,
					flipY: doc.relight.flipNormalY,
					strength: doc.relight.normalStrength,
					rotMat: computeNormalRotMat2(target.scaleX, target.scaleY, target.rotation)
				})
				base.nx = decoded.nx
				base.ny = decoded.ny
				base.nz = decoded.nz
				base.rawLen = decoded.rawLen
				base.validity = decoded.validity
			}
		} else if (channel === 'depth') {
			const [mu, mv] = applyPerceptionUv(u, v, target.perception.depthTransform)
			if (mu < 0 || mu > 1 || mv < 0 || mv > 1) return { ...base, inBounds: false }
			const depthSrc = this.getOrLoadUrlTex(
				`${target.id}:depth`,
				target.perception.depthDataUrl
			)?.source
			const dRgba = depthSrc ? this.readSourceRgbaAt(depthSrc, mu, mv) : null
			if (dRgba) base.depth = dRgba[0] / 255
		} else if (channel === 'segmentation') {
			const [mu, mv] = applyPerceptionUv(u, v, target.perception.segmentationTransform)
			if (mu < 0 || mu > 1 || mv < 0 || mv > 1) return { ...base, inBounds: false }
			const segSrc = this.getOrLoadUrlTex(
				`${target.id}:seg`,
				target.perception.segmentationDataUrl
			)?.source
			const sRgba = segSrc ? this.readSourceRgbaAt(segSrc, mu, mv) : null
			if (sRgba) {
				const toHex = (n: number) => n.toString(16).padStart(2, '0')
				base.hex = `#${toHex(sRgba[0])}${toHex(sRgba[1])}${toHex(sRgba[2])}`.toUpperCase()
			}
		} else if (channel === 'mask') {
			const live = this.latestOpts.liveMaskOverride
			const maskSrc =
				live && live.layerId === target.id
					? live.canvas
					: (this.getOrLoadUrlTex(`${target.id}:mask`, target.maskDataUrl)?.source ?? null)
			const mRgba = maskSrc ? this.readSourceRgbaAt(maskSrc, u, v) : null
			if (mRgba) {
				const raw = (mRgba[0] / 255) * (mRgba[3] / 255)
				const mv = computeEffectiveMaskAlpha(raw, {
					inverted: target.maskInverted,
					density: target.maskDensity,
					disabled: false
				})
				base.maskPct = Math.round(mv * 100)
				base.maskMode = target.maskMode ?? 'opacity'
			}
		}

		return base
	}

	public getPerceptionDimensions(
		doc: StudioDocument,
		layerId: string | null,
		channel: ViewChannel
	): PerceptionDimInfo | null {
		if (
			channel !== 'normals' &&
			channel !== 'depth' &&
			channel !== 'segmentation' &&
			channel !== 'albedo'
		)
			return null
		const layer = doc.layers.find((l) => l.id === layerId)
		if (!layer) return null
		const mapUrl =
			channel === 'normals'
				? layer.perception.normalDataUrl
				: channel === 'depth'
					? layer.perception.depthDataUrl
					: channel === 'albedo'
						? layer.perception.albedoDataUrl
						: layer.perception.segmentationDataUrl
		if (!mapUrl) return null

		const primary = this.getLayerPrimaryTex(layer).source
		const mapCacheId =
			channel === 'normals'
				? `${layer.id}:norm`
				: channel === 'depth'
					? `${layer.id}:depth`
					: channel === 'albedo'
						? `${layer.id}:albedo`
						: `${layer.id}:seg`
		const mapSrc = this.getOrLoadUrlTex(mapCacheId, mapUrl)?.source
		if (!primary || !mapSrc) return null

		const srcW = primary instanceof HTMLImageElement ? primary.naturalWidth : primary.width
		const srcH = primary instanceof HTMLImageElement ? primary.naturalHeight : primary.height
		const mapW = mapSrc instanceof HTMLImageElement ? mapSrc.naturalWidth : mapSrc.width
		const mapH = mapSrc instanceof HTMLImageElement ? mapSrc.naturalHeight : mapSrc.height
		if (srcW <= 0 || srcH <= 0 || mapW <= 0 || mapH <= 0) return null

		const ratioMismatch = Math.abs(srcW / srcH / (mapW / mapH) - 1) > 0.025
		return { srcW, srcH, mapW, mapH, ratioMismatch }
	}

	public hitTestLayerAt(doc: StudioDocument, artX: number, artY: number): Layer | null {
		const groupMap = buildGroupMap(doc.groups)
		for (let i = doc.layers.length - 1; i >= 0; i--) {
			const layer = doc.layers[i]
			if (layer.kind === 'adjustment') continue
			const effProps = resolveEffectiveLayerProps(layer, groupMap)
			if (!effProps.visible) continue
			const m = invertAffine3x3(layer, doc.width, doc.height)
			const u = m[0] * artX + m[3] * artY + m[6]
			const v = m[1] * artX + m[4] * artY + m[7]
			if (u < 0 || u > 1 || v < 0 || v > 1) continue

			if (layer.kind === 'text') return layer

			const primary = this.getLayerPrimaryTex(layer)
			const src = primary.source
			if (!src) return layer
			const srcW = src instanceof HTMLImageElement ? src.naturalWidth : src.width
			const srcH = src instanceof HTMLImageElement ? src.naturalHeight : src.height
			if (srcW <= 0 || srcH <= 0) return layer

			try {
				if (!this.hitCanvas) {
					this.hitCanvas = document.createElement('canvas')
					this.hitCanvas.width = 1
					this.hitCanvas.height = 1
					this.hitCtx = this.hitCanvas.getContext('2d', { willReadFrequently: true })
				}
				if (this.hitCtx) {
					this.hitCtx.clearRect(0, 0, 1, 1)
					const sx = Math.min(srcW - 1, Math.max(0, Math.floor(u * srcW)))
					const sy = Math.min(srcH - 1, Math.max(0, Math.floor(v * srcH)))
					this.hitCtx.drawImage(src, sx, sy, 1, 1, 0, 0, 1, 1)
					const alpha = this.hitCtx.getImageData(0, 0, 1, 1).data[3]
					let effAlpha = alpha
					if (effAlpha > 16 && layer.maskMode !== 'ai-edit' && !layer.maskDisabled) {
						const maskSrc = this.resolveLayerMaskSource(layer)
						const mRgba = maskSrc ? this.readSourceRgbaAt(maskSrc, u, v) : null
						if (mRgba) {
							const raw = (mRgba[0] / 255) * (mRgba[3] / 255)
							effAlpha *= computeEffectiveMaskAlpha(raw, {
								inverted: layer.maskInverted,
								density: layer.maskDensity,
								disabled: false
							})
						}
					}
					if (effAlpha > 16) return layer
				}
			} catch {
				return layer
			}
		}
		return null
	}

	public async exportCanvasDataUrl(doc: StudioDocument, transparentBg = false): Promise<string> {
		const blob = await this.exportCompositedBlob(doc, 'image/png', 0.95, transparentBg)
		return new Promise((resolve, reject) => {
			const reader = new FileReader()
			reader.onload = () => resolve(String(reader.result))
			reader.onerror = () => reject(reader.error)
			reader.readAsDataURL(blob)
		})
	}

	public samplePixelHex(screenX: number, screenY: number): string | null {
		const dpr = window.devicePixelRatio || 1
		const px = Math.round(screenX * dpr)
		const toHex = (n: number) => n.toString(16).padStart(2, '0')
		if (!this.gl) {
			if (!this.ctx2d) return null
			const py2d = Math.round(screenY * dpr)
			if (px < 0 || py2d < 0 || px >= this.canvas.width || py2d >= this.canvas.height) return null
			this.renderNow()
			const d = this.ctx2d.getImageData(px, py2d, 1, 1).data
			return `#${toHex(d[0]!)}${toHex(d[1]!)}${toHex(d[2]!)}`
		}
		const py = Math.round(this.canvas.height - screenY * dpr)
		if (px < 0 || py < 0 || px >= this.canvas.width || py >= this.canvas.height) return null
		this.renderNow()
		const buf = new Uint8Array(4)
		this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, null)
		this.gl.readPixels(px, py, 1, 1, this.gl.RGBA, this.gl.UNSIGNED_BYTE, buf)
		return `#${toHex(buf[0]!)}${toHex(buf[1]!)}${toHex(buf[2]!)}`
	}

	public sampleWorldDepth(doc: StudioDocument, artX: number, artY: number): number | null {
		for (let i = doc.layers.length - 1; i >= 0; i--) {
			const layer = doc.layers[i]
			if (!layer.visible || layer.opacity <= 0.02) continue
			const primary = this.getLayerPrimaryTex(layer)
			if (!primary.source) continue
			const matInv = invertAffine3x3(layer, doc.width, doc.height)
			const u = matInv[0] * artX + matInv[3] * artY + matInv[6]
			const v = matInv[1] * artX + matInv[4] * artY + matInv[7]
			if (u < 0 || u > 1 || v < 0 || v > 1) continue
			const rgba = this.readSourceRgbaAt(primary.source, u, v)
			if (!rgba || rgba[3] <= 25) continue

			const depthEntry = this.getOrLoadUrlTex(`${layer.id}:depth`, layer.perception.depthDataUrl)
			let dVal: number | null = null
			if (depthEntry?.source) {
				const [du, dv] = applyPerceptionUv(u, v, layer.perception.depthTransform)
				if (du >= 0 && du <= 1 && dv >= 0 && dv <= 1) {
					const dRgba = this.readSourceRgbaAt(depthEntry.source, du, dv)
					if (dRgba) dVal = dRgba[0] / 255
				}
			}
			return computeCalibratedWorldDepth(layer.zDepth, dVal, dVal !== null)
		}
		return null
	}

	public sampleCompositeRgba(maxDim = 160): Uint8ClampedArray | null {
		if (!this.gl) {
			if (!this.ctx2d || this.canvas.width <= 0 || this.canvas.height <= 0) return null
			this.renderNow()
			const cw = this.canvas.width
			const ch = this.canvas.height
			const step = Math.max(1, Math.floor(Math.max(cw, ch) / Math.max(16, maxDim)))
			const sw = Math.max(1, Math.floor(cw / step))
			const sh = Math.max(1, Math.floor(ch / step))
			const tmp = document.createElement('canvas')
			tmp.width = sw
			tmp.height = sh
			const tctx = tmp.getContext('2d')
			if (!tctx) return null
			tctx.drawImage(this.canvas, 0, 0, sw, sh)
			return tctx.getImageData(0, 0, sw, sh).data
		}
		if (!this.fboPostOut || this.fboW <= 0 || this.fboH <= 0) return null
		this.renderNow()
		const w = this.fboW
		const h = this.fboH
		const raw = new Uint8Array(w * h * 4)
		this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, this.fboPostOut.fbo)
		this.gl.readPixels(0, 0, w, h, this.gl.RGBA, this.gl.UNSIGNED_BYTE, raw)
		const step = Math.max(1, Math.floor(Math.max(w, h) / Math.max(16, maxDim)))
		if (step === 1) return new Uint8ClampedArray(raw)
		const sw = Math.max(1, Math.floor(w / step))
		const sh = Math.max(1, Math.floor(h / step))
		const out = new Uint8ClampedArray(sw * sh * 4)
		for (let sy = 0; sy < sh; sy++) {
			const srcY = sy * step
			for (let sx = 0; sx < sw; sx++) {
				const srcOff = (srcY * w + sx * step) * 4
				const dstOff = (sy * sw + sx) * 4
				out[dstOff] = raw[srcOff]
				out[dstOff + 1] = raw[srcOff + 1]
				out[dstOff + 2] = raw[srcOff + 2]
				out[dstOff + 3] = raw[srcOff + 3]
			}
		}
		return out
	}

	private async waitForPendingAssets(doc: StudioDocument): Promise<void> {
		const waits: Promise<void>[] = []
		const groupMap = buildGroupMap(doc.groups)
		for (const layer of doc.layers) {
			if (!resolveEffectiveLayerProps(layer, groupMap).visible) continue
			this.getLayerPrimaryTex(layer)
			if (layer.maskDataUrl) this.getOrLoadUrlTex(`${layer.id}:mask`, layer.maskDataUrl)
			if (doc.relight.enabled) {
				if (layer.perception.normalDataUrl) {
					this.getOrLoadUrlTex(`${layer.id}:norm`, layer.perception.normalDataUrl)
				}
				if (layer.perception.depthDataUrl) {
					this.getOrLoadUrlTex(`${layer.id}:depth`, layer.perception.depthDataUrl)
				}
				if (layer.perception.albedoDataUrl) {
					this.getOrLoadUrlTex(`${layer.id}:albedo`, layer.perception.albedoDataUrl)
				}
				if (layer.perception.roughnessDataUrl) {
					this.getOrLoadUrlTex(`${layer.id}:rough`, layer.perception.roughnessDataUrl)
				}
				if (layer.perception.metallicDataUrl) {
					this.getOrLoadUrlTex(`${layer.id}:metal`, layer.perception.metallicDataUrl)
				}
				if (layer.perception.aoDataUrl) {
					this.getOrLoadUrlTex(`${layer.id}:ao`, layer.perception.aoDataUrl)
				}
				if (layer.perception.emissiveDataUrl) {
					this.getOrLoadUrlTex(`${layer.id}:emissive`, layer.perception.emissiveDataUrl)
				}
			}
		}
		for (const entry of this.texCache.values()) {
			if (entry.loading && entry.loadPromise) waits.push(entry.loadPromise)
		}
		if (waits.length === 0) return
		await Promise.race([
			Promise.all(waits),
			new Promise<void>((resolve) => setTimeout(resolve, 3000))
		])
	}

	public async exportCompositedBlob(
		rawDoc: StudioDocument,
		format: 'image/png' | 'image/jpeg' | 'image/webp',
		quality = 0.92,
		transparentBg = false
	): Promise<Blob> {
		const doc = rawDoc.layers.some((l) => l.isAiGuide)
			? { ...rawDoc, layers: rawDoc.layers.filter((l) => !l.isAiGuide) }
			: rawDoc
		const canvas = document.createElement('canvas')
		canvas.width = doc.width
		canvas.height = doc.height
		const ctx = canvas.getContext('2d')!

		if (this.gl && this.progLayer && this.progPost && this.progPresent) {
			const prevDoc = this.latestDoc
			const prevOpts = this.latestOpts
			if (prevDoc !== doc) {
				this.latestDoc = doc
			}
			if (
				prevOpts.channel !== 'composite' ||
				prevOpts.wipeEnabled ||
				prevOpts.maskRubylithOverlay
			) {
				this.latestOpts = {
					...prevOpts,
					channel: 'composite',
					wipeEnabled: false,
					maskRubylithOverlay: false
				}
			}
			// Render export pass at full native document resolution up to GPU MAX_TEXTURE_SIZE (fixes <=2048px blur)
			this.fboCapOverride = Math.max(doc.width, doc.height)
			this.exportStraightAlpha = true
			let w = 0
			let h = 0
			let raw: Uint8Array | null = null
			try {
				await this.waitForPendingAssets(doc)
				this.renderNow()
				if (this.fboPostOut && this.fboW > 0 && this.fboH > 0) {
					w = this.fboW
					h = this.fboH
					raw = new Uint8Array(w * h * 4)
					this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, this.fboPostOut.fbo)
					this.gl.readPixels(0, 0, w, h, this.gl.RGBA, this.gl.UNSIGNED_BYTE, raw)
				}
			} finally {
				this.exportStraightAlpha = false
				this.fboCapOverride = null
				this.latestDoc = prevDoc
				this.latestOpts = prevOpts
				this.requestRender()
			}
			if (!raw || w <= 0 || h <= 0) {
				throw new Error('WebGL2 context unavailable during export')
			}

			// Flip Y from FBO bottom-up to ImageData top-down
			const flipped = new Uint8ClampedArray(w * h * 4)
			const rowBytes = w * 4
			for (let y = 0; y < h; y++) {
				const srcOff = (h - 1 - y) * rowBytes
				flipped.set(raw.subarray(srcOff, srcOff + rowBytes), y * rowBytes)
			}

			const tmp = document.createElement('canvas')
			tmp.width = w
			tmp.height = h
			tmp.getContext('2d')!.putImageData(new ImageData(flipped, w, h), 0, 0)

			if (!transparentBg && doc.backgroundColor !== 'transparent') {
				ctx.fillStyle = doc.backgroundColor
				ctx.fillRect(0, 0, doc.width, doc.height)
			} else if (format === 'image/jpeg') {
				ctx.fillStyle = '#ffffff'
				ctx.fillRect(0, 0, doc.width, doc.height)
			}
			ctx.drawImage(tmp, 0, 0, doc.width, doc.height)
		} else {
			await this.waitForPendingAssets(doc)
			if (!transparentBg && doc.backgroundColor !== 'transparent') {
				ctx.fillStyle = doc.backgroundColor
				ctx.fillRect(0, 0, doc.width, doc.height)
			}
			let baseLayer2d: Layer | null = null
			let baseSource2d: HTMLImageElement | HTMLCanvasElement | null = null
			const groupMap2d = buildGroupMap(doc.groups)
			for (const layer of doc.layers) {
				const eff2d = resolveEffectiveLayerProps(layer, groupMap2d)
				if (!eff2d.visible) continue
				const primary = this.getLayerPrimaryTex(layer)
				if (!primary.source) continue
				const maskedSource = this.buildMaskedCanvas2DSource(layer, primary.source)
				if (!layer.clippedToBelow) {
					baseLayer2d = layer
					baseSource2d = maskedSource
				}
				const absW = layer.width * Math.abs(layer.scaleX)
				const absH = layer.height * Math.abs(layer.scaleY)
				const cx = layer.x + absW * 0.5
				const cy = layer.y + absH * 0.5
				if (layer.clippedToBelow && baseLayer2d && baseSource2d) {
					const tmpClip = document.createElement('canvas')
					tmpClip.width = doc.width
					tmpClip.height = doc.height
					const tctx = tmpClip.getContext('2d')!
					tctx.save()
					tctx.translate(cx, cy)
					tctx.rotate((layer.rotation * Math.PI) / 180)
					tctx.scale(layer.scaleX < 0 ? -1 : 1, layer.scaleY < 0 ? -1 : 1)
					tctx.drawImage(maskedSource, -absW * 0.5, -absH * 0.5, absW, absH)
					tctx.restore()
					tctx.globalCompositeOperation = 'destination-in'
					const bw = baseLayer2d.width * Math.abs(baseLayer2d.scaleX)
					const bh = baseLayer2d.height * Math.abs(baseLayer2d.scaleY)
					tctx.save()
					tctx.translate(baseLayer2d.x + bw * 0.5, baseLayer2d.y + bh * 0.5)
					tctx.rotate((baseLayer2d.rotation * Math.PI) / 180)
					tctx.scale(baseLayer2d.scaleX < 0 ? -1 : 1, baseLayer2d.scaleY < 0 ? -1 : 1)
					tctx.drawImage(baseSource2d, -bw * 0.5, -bh * 0.5, bw, bh)
					tctx.restore()
					ctx.save()
					ctx.globalAlpha = eff2d.opacity
					ctx.globalCompositeOperation = CANVAS2D_BLEND[layer.blendMode] ?? 'source-over'
					ctx.drawImage(tmpClip, 0, 0)
					ctx.restore()
				} else {
					ctx.save()
					ctx.globalAlpha = eff2d.opacity
					ctx.globalCompositeOperation = CANVAS2D_BLEND[layer.blendMode] ?? 'source-over'
					ctx.translate(cx, cy)
					ctx.rotate((layer.rotation * Math.PI) / 180)
					ctx.scale(layer.scaleX < 0 ? -1 : 1, layer.scaleY < 0 ? -1 : 1)
					ctx.drawImage(maskedSource, -absW * 0.5, -absH * 0.5, absW, absH)
					ctx.restore()
				}
			}
		}

		return new Promise((resolve, reject) => {
			canvas.toBlob(
				(b) => (b ? resolve(b) : reject(new Error('Failed to encode exported image'))),
				format,
				quality
			)
		})
	}

	public dispose(): void {
		this.destroyed = true
		cancelAnimationFrame(this.rafId)
		this.canvas.removeEventListener('webglcontextlost', this.handleContextLost)
		this.canvas.removeEventListener('webglcontextrestored', this.handleContextRestored)
		if (this.gl) {
			const gl = this.gl
			for (const entry of this.texCache.values()) {
				if (entry.tex) gl.deleteTexture(entry.tex)
			}
			for (const entry of this.curveLutCache.values()) {
				gl.deleteTexture(entry.tex)
			}
			for (const target of [
				this.fboA,
				this.fboB,
				this.fboRaw,
				this.fboFinal,
				this.fboPostOut,
				this.fboWorldDepthA,
				this.fboWorldDepthB,
				this.fboShadow0,
				this.fboShadow1,
				this.fboFxSrc,
				this.fboFxTmp,
				this.fboFxBlur
			]) {
				if (target) {
					gl.deleteFramebuffer(target.fbo)
					gl.deleteTexture(target.tex)
				}
			}
			if (this.liveMaskTex) gl.deleteTexture(this.liveMaskTex)
			if (this.liveRasterTex) gl.deleteTexture(this.liveRasterTex)
			if (this.progLayer) gl.deleteProgram(this.progLayer)
			if (this.progShadow) gl.deleteProgram(this.progShadow)
			if (this.progWorldDepth) gl.deleteProgram(this.progWorldDepth)
			if (this.progPost) gl.deleteProgram(this.progPost)
			if (this.progPresent) gl.deleteProgram(this.progPresent)
			if (this.progFxBlur) gl.deleteProgram(this.progFxBlur)
			if (this.progFxStyle) gl.deleteProgram(this.progFxStyle)
			if (this.emptyVao) gl.deleteVertexArray(this.emptyVao)
		}
		this.texCache.clear()
		this.curveLutCache.clear()
		this.masked2dCache.clear()
		this.uniformCache.clear()
	}
}
