// WebGL2 Layer Styles Studio Runner
// ---------------------------------
// Description: Imperative GPU orchestrator executing ordered multi-instance LayerFxItem[]
// stacks using cached Jump-Flood SDF textures, 256-entry Contour & Gradient LUTs,
// pattern tile textures, Fill Opacity separation, and all 35 ImageLab blend modes.

import { BLEND_MODE_INDEX } from '../blendModes'
import { getCachedContentArtboardAabbIfReady } from '../contentBounds'
import { hasNonDefaultBlendIf, packBlendIfRangeVec4 } from '../layerFx/blendIfMath'
import { hexToRgb01 } from './compositorCanvas2d'
import {
	computeContourKey,
	evaluateContourLut256,
	type ContourSpec
} from '../layerFx/contourPresets'
import {
	computeRequiredSdfRadiusPx,
	needsJumpFloodSdf,
	partitionOrderedFxBuckets
} from '../layerFx/fxRenderOrder'
import {
	angleDistanceToOffset,
	DEFAULT_GLOBAL_LIGHT,
	getLayerFxItems,
	isLayerFxMasterEnabled,
	resolveFxAngleAltitude,
	type BevelFxItem,
	type DepthGroundShadowFxItem,
	type FoilShimmerFxItem,
	type FxGlobalLight,
	type FxGradientSpec,
	type FxPatternSpec,
	type LayerFxItem,
	type LiquidGlassFxItem,
	type LongShadowFxItem,
	type NeonTubeFxItem,
	type StickerDiecutFxItem
} from '../layerFx/fxSchema'
import type { Layer, StudioDocument } from '../types'
import { JfaSdfEngine, type SdfScissorRect } from './jfaSdf'
import {
	FX_BEVEL_FRAG,
	FX_FILL_COMPOSITE_FRAG,
	FX_FOIL_SHIMMER_FRAG,
	FX_GROUND_SHADOW_FRAG,
	FX_LIQUID_GLASS_FRAG,
	FX_LONG_SHADOW_FRAG,
	FX_NEON_TUBE_FRAG,
	FX_OVERLAY_STROKE_FRAG,
	FX_SHADOW_GLOW_FRAG,
	FX_STICKER_DIECUT_FRAG
} from './layerFxShaders'
import { FULLSCREEN_VERT } from './shaders'

export interface FxTargetFbo {
	fbo: WebGLFramebuffer
	tex: WebGLTexture
}

export class LayerFxGpuState {
	public progShadowGlow: WebGLProgram | null = null
	public progBevel: WebGLProgram | null = null
	public progOverlayStroke: WebGLProgram | null = null
	public progFillComposite: WebGLProgram | null = null
	public progLiquidGlass: WebGLProgram | null = null
	public progLongShadow: WebGLProgram | null = null
	public progNeonTube: WebGLProgram | null = null
	public progFoilShimmer: WebGLProgram | null = null
	public progStickerDiecut: WebGLProgram | null = null
	public progGroundShadow: WebGLProgram | null = null
	public jfa = new JfaSdfEngine()
	public contourTexCache = new Map<string, WebGLTexture>()
	public gradientTexCache = new Map<string, WebGLTexture>()
	public patternTexCache = new Map<string, { tex: WebGLTexture; w: number; h: number }>()
	public whiteTex: WebGLTexture | null = null
	public opaqueBoxCache = new Map<string, [number, number, number, number]>()
	private bboxFbo: WebGLFramebuffer | null = null
	private bboxTex: WebGLTexture | null = null
	private bboxPixels = new Uint8Array(64 * 64 * 4)
	private dirtyTick = 0

	public getOrComputeOpaqueBoxUv(
		gl: WebGL2RenderingContext,
		cacheKey: string,
		srcFbo: WebGLFramebuffer,
		fboW: number,
		fboH: number,
		fallback: [number, number, number, number]
	): [number, number, number, number] {
		const cached = this.opaqueBoxCache.get(cacheKey)
		if (cached) return cached
		if (fboW <= 0 || fboH <= 0) return fallback
		try {
			if (!this.bboxFbo || !this.bboxTex) {
				const tex = gl.createTexture()
				const fbo = gl.createFramebuffer()
				if (!tex || !fbo) return fallback
				gl.bindTexture(gl.TEXTURE_2D, tex)
				gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 64, 64, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
				gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
				gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
				gl.bindFramebuffer(gl.FRAMEBUFFER, fbo)
				gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0)
				this.bboxTex = tex
				this.bboxFbo = fbo
			}
			gl.bindFramebuffer(gl.READ_FRAMEBUFFER, srcFbo)
			gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.bboxFbo)
			gl.blitFramebuffer(0, 0, fboW, fboH, 0, 0, 64, 64, gl.COLOR_BUFFER_BIT, gl.LINEAR)
			gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.bboxFbo)
			gl.readPixels(0, 0, 64, 64, gl.RGBA, gl.UNSIGNED_BYTE, this.bboxPixels)
			gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null)
			gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null)

			let minX = 64
			let maxX = -1
			let minRow = 64
			let maxRow = -1
			const data = this.bboxPixels
			for (let row = 0; row < 64; row++) {
				for (let col = 0; col < 64; col++) {
					if (data[(row * 64 + col) * 4 + 3]! > 6) {
						if (col < minX) minX = col
						if (col > maxX) maxX = col
						if (row < minRow) minRow = row
						if (row > maxRow) maxRow = row
					}
				}
			}
			if (maxX < minX || maxRow < minRow) {
				return fallback
			}
			// Convert bottom-up FBO rows (0=bottom) to top-down UV box (x, y, w, h)
			const x0 = minX / 64
			const w = Math.max(1 / 64, (maxX + 1 - minX) / 64)
			const y0 = 1 - (maxRow + 1) / 64
			const h = Math.max(1 / 64, (maxRow + 1 - minRow) / 64)
			const box: [number, number, number, number] = [x0, y0, w, h]
			if (this.opaqueBoxCache.size > 64) {
				const first = this.opaqueBoxCache.keys().next().value
				if (first) this.opaqueBoxCache.delete(first)
			}
			this.opaqueBoxCache.set(cacheKey, box)
			return box
		} catch {
			return fallback
		}
	}

	public bumpDirtyTick(): number {
		return ++this.dirtyTick
	}

	public invalidateLayer(layerId: string): void {
		this.jfa.invalidateLayer(layerId)
		const prefix = `${layerId}:`
		for (const key of this.opaqueBoxCache.keys()) {
			if (key.startsWith(prefix)) {
				this.opaqueBoxCache.delete(key)
			}
		}
	}

	public ensureWhiteTex(gl: WebGL2RenderingContext): WebGLTexture | null {
		if (this.whiteTex) return this.whiteTex
		const tex = gl.createTexture()
		if (!tex) return null
		gl.bindTexture(gl.TEXTURE_2D, tex)
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
		gl.texImage2D(
			gl.TEXTURE_2D,
			0,
			gl.RGBA,
			1,
			1,
			0,
			gl.RGBA,
			gl.UNSIGNED_BYTE,
			new Uint8Array([255, 255, 255, 255])
		)
		this.whiteTex = tex
		return tex
	}

	public getContourTex(gl: WebGL2RenderingContext, spec?: ContourSpec): WebGLTexture | null {
		const key = computeContourKey(spec)
		const cached = this.contourTexCache.get(key)
		if (cached) return cached
		const lut = evaluateContourLut256(spec)
		const rgba = new Uint8Array(256 * 4)
		for (let i = 0; i < 256; i++) {
			const v = lut[i]!
			rgba[i * 4] = v
			rgba[i * 4 + 1] = v
			rgba[i * 4 + 2] = v
			rgba[i * 4 + 3] = 255
		}
		const tex = gl.createTexture()
		if (!tex) return null
		gl.bindTexture(gl.TEXTURE_2D, tex)
		gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0)
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, rgba)
		if (this.contourTexCache.size > 32) {
			const first = this.contourTexCache.keys().next().value
			if (first) {
				gl.deleteTexture(this.contourTexCache.get(first)!)
				this.contourTexCache.delete(first)
			}
		}
		this.contourTexCache.set(key, tex)
		return tex
	}

	public getGradientTex(gl: WebGL2RenderingContext, grad?: FxGradientSpec): WebGLTexture | null {
		if (!grad || grad.stops.length === 0) return this.ensureWhiteTex(gl)
		const key = grad.stops
			.map((s) => `${s.pos.toFixed(3)}:${s.color}:${(s.opacity ?? 1).toFixed(2)}`)
			.join('|')
		const cached = this.gradientTexCache.get(key)
		if (cached) return cached

		const sorted = [...grad.stops].sort((a, b) => a.pos - b.pos)
		const parsed = sorted.map((s) => ({
			pos: Math.max(0, Math.min(1, s.pos)),
			rgb: hexToRgb01(s.color),
			a: Math.max(0, Math.min(1, s.opacity ?? 1))
		}))
		const rgba = new Uint8Array(256 * 4)
		for (let i = 0; i < 256; i++) {
			const t = i / 255
			let lo = parsed[0]!
			let hi = parsed[parsed.length - 1]!
			if (t <= lo.pos) hi = lo
			else if (t >= hi.pos) lo = hi
			else {
				for (let k = 0; k < parsed.length - 1; k++) {
					if (t >= parsed[k]!.pos && t <= parsed[k + 1]!.pos) {
						lo = parsed[k]!
						hi = parsed[k + 1]!
						break
					}
				}
			}
			const span = Math.max(1e-4, hi.pos - lo.pos)
			const u = lo === hi ? 0 : (t - lo.pos) / span
			rgba[i * 4] = Math.round((lo.rgb[0] + (hi.rgb[0] - lo.rgb[0]) * u) * 255)
			rgba[i * 4 + 1] = Math.round((lo.rgb[1] + (hi.rgb[1] - lo.rgb[1]) * u) * 255)
			rgba[i * 4 + 2] = Math.round((lo.rgb[2] + (hi.rgb[2] - lo.rgb[2]) * u) * 255)
			rgba[i * 4 + 3] = Math.round((lo.a + (hi.a - lo.a) * u) * 255)
		}
		const tex = gl.createTexture()
		if (!tex) return null
		gl.bindTexture(gl.TEXTURE_2D, tex)
		gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0)
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, rgba)
		if (this.gradientTexCache.size > 32) {
			const first = this.gradientTexCache.keys().next().value
			if (first) {
				gl.deleteTexture(this.gradientTexCache.get(first)!)
				this.gradientTexCache.delete(first)
			}
		}
		this.gradientTexCache.set(key, tex)
		return tex
	}

	public getPatternTex(
		gl: WebGL2RenderingContext,
		pat?: FxPatternSpec
	): { tex: WebGLTexture; w: number; h: number } | null {
		if (!pat) return null
		const key = `${pat.patternId}:${pat.fgColor}:${pat.bgColor}:${pat.seed}:${pat.scale}`
		const cached = this.patternTexCache.get(key)
		if (cached) return cached
		if (typeof document === 'undefined') return null
		try {
			const size = 128
			const canvas = document.createElement('canvas')
			canvas.width = size
			canvas.height = size
			const ctx = canvas.getContext('2d')
			if (!ctx) return null
			ctx.fillStyle = pat.bgColor
			ctx.fillRect(0, 0, size, size)
			ctx.fillStyle = pat.fgColor
			ctx.strokeStyle = pat.fgColor
			if (pat.patternId === 'dots') {
				for (let y = 16; y < size; y += 32) {
					for (let x = 16; x < size; x += 32) {
						ctx.beginPath()
						ctx.arc(x, y, 5, 0, Math.PI * 2)
						ctx.fill()
					}
				}
			} else if (pat.patternId === 'grid') {
				ctx.lineWidth = 2
				for (let p = 0; p < size; p += 32) {
					ctx.beginPath()
					ctx.moveTo(p, 0)
					ctx.lineTo(p, size)
					ctx.moveTo(0, p)
					ctx.lineTo(size, p)
					ctx.stroke()
				}
			} else if (pat.patternId === 'stripes') {
				// Step 32 divides tile size 128 cleanly; extend strokes well past tile edges so butt caps never notch at y=0/size
				ctx.lineWidth = 10
				for (let p = -size * 3; p <= size * 3; p += 32) {
					ctx.beginPath()
					ctx.moveTo(p - size, -size)
					ctx.lineTo(p + size * 2, size * 2)
					ctx.stroke()
				}
			} else {
				// Subtle woven linen grain
				ctx.globalAlpha = 0.25
				for (let y = 0; y < size; y += 4) ctx.fillRect(0, y, size, 1)
				for (let x = 0; x < size; x += 6) ctx.fillRect(x, 0, 1, size)
			}
			const tex = gl.createTexture()
			if (!tex) return null
			gl.bindTexture(gl.TEXTURE_2D, tex)
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT)
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT)
			gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas)
			if (this.patternTexCache.size > 16) {
				const first = this.patternTexCache.keys().next().value
				if (first) {
					gl.deleteTexture(this.patternTexCache.get(first)!.tex)
					this.patternTexCache.delete(first)
				}
			}
			const entry = { tex, w: size, h: size }
			this.patternTexCache.set(key, entry)
			return entry
		} catch {
			return null
		}
	}

	public clearFbos(gl: WebGL2RenderingContext | null): void {
		this.jfa.clearFbos(gl)
	}

	public dispose(gl: WebGL2RenderingContext | null): void {
		this.jfa.dispose(gl)
		if (gl) {
			if (this.progShadowGlow) gl.deleteProgram(this.progShadowGlow)
			if (this.progBevel) gl.deleteProgram(this.progBevel)
			if (this.progOverlayStroke) gl.deleteProgram(this.progOverlayStroke)
			if (this.progFillComposite) gl.deleteProgram(this.progFillComposite)
			if (this.progLiquidGlass) gl.deleteProgram(this.progLiquidGlass)
			if (this.progLongShadow) gl.deleteProgram(this.progLongShadow)
			if (this.progNeonTube) gl.deleteProgram(this.progNeonTube)
			if (this.progFoilShimmer) gl.deleteProgram(this.progFoilShimmer)
			if (this.progStickerDiecut) gl.deleteProgram(this.progStickerDiecut)
			if (this.progGroundShadow) gl.deleteProgram(this.progGroundShadow)
			for (const t of this.contourTexCache.values()) gl.deleteTexture(t)
			for (const t of this.gradientTexCache.values()) gl.deleteTexture(t)
			for (const e of this.patternTexCache.values()) gl.deleteTexture(e.tex)
			if (this.whiteTex) gl.deleteTexture(this.whiteTex)
			if (this.bboxFbo) gl.deleteFramebuffer(this.bboxFbo)
			if (this.bboxTex) gl.deleteTexture(this.bboxTex)
		}
		this.progShadowGlow = null
		this.progBevel = null
		this.progOverlayStroke = null
		this.progFillComposite = null
		this.progLiquidGlass = null
		this.progLongShadow = null
		this.progNeonTube = null
		this.progFoilShimmer = null
		this.progStickerDiecut = null
		this.progGroundShadow = null
		this.contourTexCache.clear()
		this.gradientTexCache.clear()
		this.patternTexCache.clear()
		this.opaqueBoxCache.clear()
		this.whiteTex = null
		this.bboxFbo = null
		this.bboxTex = null
	}
}

export interface RunLayerFxOptions {
	gl: WebGL2RenderingContext
	state: LayerFxGpuState
	emptyVao: WebGLVertexArrayObject
	linkProgram: (v: string, f: string) => WebGLProgram | null
	getUniformLoc: (p: WebGLProgram, name: string) => WebGLUniformLocation | null
	runBlur: (src: FxTargetFbo, dst: FxTargetFbo, radiusArtPx: number) => void
	doc: StudioDocument
	layer: Layer
	effBlend: Layer['blendMode']
	effOpacity: number
	fboW: number
	fboH: number
	fboRect?: [number, number, number, number]
	useFloatFbo: boolean
	sdfCacheKey: string
	normalTex: WebGLTexture | null
	fxSrc: FxTargetFbo
	fxBlur: FxTargetFbo
	readBuf: FxTargetFbo
	writeBuf: FxTargetFbo
}

function gradKindIndex(kind?: FxGradientSpec['kind']): number {
	if (kind === 'radial') return 1
	if (kind === 'conic') return 2
	if (kind === 'diamond') return 3
	return 0
}

function bevelStyleIndex(style: BevelFxItem['style']): number {
	if (style === 'outer-bevel') return 1
	if (style === 'emboss') return 2
	if (style === 'pillow-emboss') return 3
	if (style === 'stroke-emboss') return 4
	return 0
}

function bevelTechIndex(tech: BevelFxItem['technique']): number {
	if (tech === 'chisel-hard') return 1
	if (tech === 'chisel-soft') return 2
	return 0
}

function strokePosIndex(pos: 'outside' | 'center' | 'inside'): number {
	if (pos === 'center') return 1
	if (pos === 'inside') return 2
	return 0
}

function ensureShadowGlow(
	state: LayerFxGpuState,
	linkProgram: (v: string, f: string) => WebGLProgram | null
): WebGLProgram | null {
	if (!state.progShadowGlow) {
		state.progShadowGlow = linkProgram(FULLSCREEN_VERT, FX_SHADOW_GLOW_FRAG)
	}
	return state.progShadowGlow
}

function ensureBevel(
	state: LayerFxGpuState,
	linkProgram: (v: string, f: string) => WebGLProgram | null
): WebGLProgram | null {
	if (!state.progBevel) state.progBevel = linkProgram(FULLSCREEN_VERT, FX_BEVEL_FRAG)
	return state.progBevel
}

function ensureOverlayStroke(
	state: LayerFxGpuState,
	linkProgram: (v: string, f: string) => WebGLProgram | null
): WebGLProgram | null {
	if (!state.progOverlayStroke) {
		state.progOverlayStroke = linkProgram(FULLSCREEN_VERT, FX_OVERLAY_STROKE_FRAG)
	}
	return state.progOverlayStroke
}

function ensureFillComposite(
	state: LayerFxGpuState,
	linkProgram: (v: string, f: string) => WebGLProgram | null
): WebGLProgram | null {
	if (!state.progFillComposite) {
		state.progFillComposite = linkProgram(FULLSCREEN_VERT, FX_FILL_COMPOSITE_FRAG)
	}
	return state.progFillComposite
}

function ensureModernProgram(
	state: LayerFxGpuState,
	kind:
		| 'liquid-glass'
		| 'long-shadow'
		| 'neon-tube'
		| 'foil-shimmer'
		| 'sticker-diecut'
		| 'depth-ground-shadow',
	linkProgram: (v: string, f: string) => WebGLProgram | null
): WebGLProgram | null {
	switch (kind) {
		case 'liquid-glass':
			if (!state.progLiquidGlass) {
				state.progLiquidGlass = linkProgram(FULLSCREEN_VERT, FX_LIQUID_GLASS_FRAG)
			}
			return state.progLiquidGlass
		case 'long-shadow':
			if (!state.progLongShadow) {
				state.progLongShadow = linkProgram(FULLSCREEN_VERT, FX_LONG_SHADOW_FRAG)
			}
			return state.progLongShadow
		case 'neon-tube':
			if (!state.progNeonTube) state.progNeonTube = linkProgram(FULLSCREEN_VERT, FX_NEON_TUBE_FRAG)
			return state.progNeonTube
		case 'foil-shimmer':
			if (!state.progFoilShimmer) {
				state.progFoilShimmer = linkProgram(FULLSCREEN_VERT, FX_FOIL_SHIMMER_FRAG)
			}
			return state.progFoilShimmer
		case 'sticker-diecut':
			if (!state.progStickerDiecut) {
				state.progStickerDiecut = linkProgram(FULLSCREEN_VERT, FX_STICKER_DIECUT_FRAG)
			}
			return state.progStickerDiecut
		case 'depth-ground-shadow':
			if (!state.progGroundShadow) {
				state.progGroundShadow = linkProgram(FULLSCREEN_VERT, FX_GROUND_SHADOW_FRAG)
			}
			return state.progGroundShadow
	}
}

function computeLayerSdfScissor(
	layer: Layer,
	fboW: number,
	fboH: number,
	fboScale: number,
	padPx: number,
	fboOriginX = 0,
	fboOriginY = 0
): SdfScissorRect | null {
	const lw = Math.max(1, layer.width * Math.abs(layer.scaleX))
	const lh = Math.max(1, layer.height * Math.abs(layer.scaleY))
	const cx = layer.x + lw * 0.5 - fboOriginX
	const cy = layer.y + lh * 0.5 - fboOriginY
	const rad = ((layer.rotation || 0) * Math.PI) / 180
	const c = Math.abs(Math.cos(rad))
	const s = Math.abs(Math.sin(rad))
	const hw = (lw * c + lh * s) * 0.5
	const hh = (lw * s + lh * c) * 0.5
	const pad = padPx + 12
	const x0 = Math.max(0, Math.floor((cx - hw) * fboScale - pad))
	const x1 = Math.min(fboW, Math.ceil((cx + hw) * fboScale + pad))
	const y0Top = Math.max(0, Math.floor((cy - hh) * fboScale - pad))
	const y1Top = Math.min(fboH, Math.ceil((cy + hh) * fboScale + pad))
	const sw = x1 - x0
	const sh = y1Top - y0Top
	if (sw <= 0 || sh <= 0) return null
	if (sw >= fboW && sh >= fboH) return null
	// WebGL framebuffer origin is bottom-left
	return { x: x0, y: fboH - y1Top, w: sw, h: sh }
}

/**
 * Executes the complete Layer Styles Studio pass on isolated `fxSrc`, compositing
 * back-to-front into `readBuf`/`writeBuf` and returning the updated `(readBuf, writeBuf)` pair.
 */
export function runLayerFxStack(opts: RunLayerFxOptions): {
	readBuf: FxTargetFbo
	writeBuf: FxTargetFbo
} {
	const {
		gl,
		state,
		emptyVao,
		linkProgram,
		getUniformLoc,
		runBlur,
		doc,
		layer,
		effBlend,
		effOpacity,
		fboW,
		fboH,
		useFloatFbo,
		sdfCacheKey,
		normalTex,
		fxSrc,
		fxBlur
	} = opts
	let { readBuf, writeBuf } = opts
	const swap = () => {
		const tmp = readBuf
		readBuf = writeBuf
		writeBuf = tmp
	}

	const fx = layer.effects
	const masterOn = isLayerFxMasterEnabled(fx)
	const items: LayerFxItem[] = masterOn ? getLayerFxItems(fx) : []
	const fboRect = opts.fboRect ?? [0, 0, doc.width, doc.height]
	const fboScale = fboW / Math.max(1, fboRect[2])
	const fillOpacity =
		layer.fillOpacity === undefined ? 1 : Math.max(0, Math.min(1, layer.fillOpacity))
	const globalLight: FxGlobalLight = doc.globalLight ?? DEFAULT_GLOBAL_LIGHT

	// 1. Optional legacy layer-wide Gaussian Blur on isolated layer pixels
	if (masterOn && (fx?.blurRadius ?? 0) > 0.15) {
		runBlur(fxSrc, fxSrc, fx!.blurRadius!)
	}

	const fallbackTex = state.ensureWhiteTex(gl)
	if (!fallbackTex) return { readBuf, writeBuf }

	const buckets = partitionOrderedFxBuckets(items)
	const preserveGlassContent = Boolean(buckets.liquidGlass?.preserveContent)

	// 2. Adaptive scissor-bounded cached Jump-Flood SDF (rebuilt ONLY on geometry/pixel change or tier growth)
	const reqSdfRadius = needsJumpFloodSdf(items) ? computeRequiredSdfRadiusPx(items, fboScale) : 0
	const blurPad = (masterOn ? (fx?.blurRadius ?? 0) : 0) * fboScale * 2
	const sdf =
		reqSdfRadius > 0
			? state.jfa.getOrComputeSdf({
					gl,
					emptyVao,
					linkProgram,
					layerId: layer.id,
					cacheKey: sdfCacheKey,
					srcTex: fxSrc.tex,
					w: fboW,
					h: fboH,
					useFloat: useFloatFbo,
					radiusPx: reqSdfRadius,
					threshold: preserveGlassContent ? 0.03 : layer.kind === 'raster' ? 0.12 : 0.45,
					scissor: computeLayerSdfScissor(
						layer,
						fboW,
						fboH,
						fboScale,
						reqSdfRadius + blurPad,
						fboRect[0],
						fboRect[1]
					)
				})
			: null

	const layerW = Math.max(1, layer.width * Math.abs(layer.scaleX))
	const layerH = Math.max(1, layer.height * Math.abs(layer.scaleY))
	const layerBoxUv: [number, number, number, number] = [
		(layer.x - fboRect[0]) / Math.max(1, fboRect[2]),
		(layer.y - fboRect[1]) / Math.max(1, fboRect[3]),
		layerW / Math.max(1, fboRect[2]),
		layerH / Math.max(1, fboRect[3])
	]
	const cachedContentAabb = getCachedContentArtboardAabbIfReady(layer)
	const contentBoxUv: [number, number, number, number] = cachedContentAabb
		? [
				(cachedContentAabb.x - fboRect[0]) / Math.max(1, fboRect[2]),
				(cachedContentAabb.y - fboRect[1]) / Math.max(1, fboRect[3]),
				Math.max(1, cachedContentAabb.width) / Math.max(1, fboRect[2]),
				Math.max(1, cachedContentAabb.height) / Math.max(1, fboRect[3])
			]
		: layerBoxUv
	const needsOpaqueBox = buckets.stickerDiecuts.length > 0 || buckets.depthGroundShadows.length > 0
	const opaqueBoxUv = needsOpaqueBox
		? state.getOrComputeOpaqueBoxUv(
				gl,
				`${layer.id}:${sdfCacheKey}`,
				fxSrc.fbo,
				fboW,
				fboH,
				contentBoxUv
			)
		: contentBoxUv

	const bindTex = (unit: number, tex: WebGLTexture | null) => {
		gl.activeTexture(gl.TEXTURE0 + unit)
		gl.bindTexture(gl.TEXTURE_2D, tex ?? fallbackTex)
	}

	const drawShadowGlow = (
		item: Extract<
			LayerFxItem,
			{ kind: 'drop-shadow' | 'inner-shadow' | 'outer-glow' | 'inner-glow' }
		>
	) => {
		const prog = ensureShadowGlow(state, linkProgram)
		if (!prog) return
		const loc = (n: string) => getUniformLoc(prog, n)
		const isDrop = item.kind === 'drop-shadow'
		const isInnerSh = item.kind === 'inner-shadow'
		const isOuterG = item.kind === 'outer-glow'
		const isInnerG = item.kind === 'inner-glow'
		const sizeArt = Math.max(0, item.size)
		const useSdfDrop = isDrop && preserveGlassContent && Boolean(sdf)
		const useBlur =
			(isDrop && !useSdfDrop) ||
			isInnerSh ||
			((isOuterG || isInnerG) && item.technique === 'softer') ||
			(isInnerG && item.source === 'edge' && !sdf)
		const alphaSrc =
			useBlur && sizeArt > 0.15
				? (() => {
						runBlur(fxSrc, fxBlur, sizeArt)
						return fxBlur.tex
					})()
				: fxSrc.tex

		let offX = 0
		let offY = 0
		if (isDrop || isInnerSh) {
			const ang = resolveFxAngleAltitude(item, globalLight).angle
			const off = angleDistanceToOffset(ang, item.distance)
			// FBO Y=0 is bottom, +offsetY down in artboard coords samples higher FBO Y
			offX = -off.x / Math.max(1, doc.width)
			offY = off.y / Math.max(1, doc.height)
		}

		const fillType = isOuterG || isInnerG ? (item.fillType === 'gradient' ? 1 : 0) : 0
		const [cr, cg, cb] = hexToRgb01(item.color)
		const contourTex = item.contour ? state.getContourTex(gl, item.contour) : null
		const gradTex =
			fillType === 1 && (isOuterG || isInnerG) && item.gradient
				? state.getGradientTex(gl, item.gradient)
				: null

		gl.viewport(0, 0, fboW, fboH)
		gl.useProgram(prog)
		gl.bindVertexArray(emptyVao)
		gl.bindFramebuffer(gl.FRAMEBUFFER, writeBuf.fbo)
		bindTex(0, readBuf.tex)
		gl.uniform1i(loc('uBackdrop'), 0)
		bindTex(1, fxSrc.tex)
		gl.uniform1i(loc('uLayerTex'), 1)
		bindTex(2, alphaSrc)
		gl.uniform1i(loc('uMaskAlphaTex'), 2)
		bindTex(3, sdf?.tex ?? null)
		gl.uniform1i(loc('uSdfTex'), 3)
		bindTex(4, contourTex)
		gl.uniform1i(loc('uContourTex'), 4)
		bindTex(5, gradTex)
		gl.uniform1i(loc('uGradTex'), 5)

		gl.uniform1i(loc('uMode'), isDrop ? 0 : isInnerSh ? 1 : isOuterG ? 2 : 3)
		gl.uniform1i(loc('uSdfIsFloat'), sdf?.isFloat ? 1 : 0)
		gl.uniform1i(loc('uHasSdf'), sdf ? 1 : 0)
		gl.uniform2f(loc('uOffsetUv'), offX, offY)
		gl.uniform3f(loc('uColor'), cr, cg, cb)
		gl.uniform1i(loc('uFillType'), fillType)
		gl.uniform1f(loc('uFxOpacity'), Math.max(0, Math.min(1, item.opacity)))
		gl.uniform1f(loc('uLayerOpacity'), effOpacity)
		gl.uniform1i(loc('uBlendMode'), BLEND_MODE_INDEX[item.blendMode] ?? 0)
		gl.uniform1f(loc('uSpread'), isDrop || isOuterG ? item.spread : item.choke)
		gl.uniform1f(loc('uSizePx'), Math.max(1, sizeArt * fboScale))
		gl.uniform1f(loc('uNoise'), Math.max(0, Math.min(1, item.noise)))
		gl.uniform1f(loc('uRange'), isOuterG || isInnerG ? item.range : 0.5)
		gl.uniform1i(
			loc('uTechnique'),
			useSdfDrop ? 1 : isOuterG || isInnerG ? (item.technique === 'precise' ? 1 : 0) : 0
		)
		gl.uniform1i(loc('uSource'), isInnerG && item.source === 'center' ? 1 : 0)
		gl.uniform1i(loc('uKnocksOut'), isDrop && item.layerKnocksOut !== false ? 1 : 0)
		gl.uniform1i(loc('uHasContour'), contourTex ? 1 : 0)
		gl.drawArrays(gl.TRIANGLES, 0, 6)
		swap()
	}

	const drawBevel = (item: BevelFxItem, pass: 0 | 1) => {
		if (!sdf) return
		const prog = ensureBevel(state, linkProgram)
		if (!prog) return
		const loc = (n: string) => getUniformLoc(prog, n)
		const { angle, altitude } = resolveFxAngleAltitude(item, globalLight)
		const [hr, hg, hb] = hexToRgb01(item.highlightColor)
		const [sr, sg, sb] = hexToRgb01(item.shadowColor)
		const glossTex = state.getContourTex(gl, item.glossContour)
		const contourTex = item.contourEnabled ? state.getContourTex(gl, item.contour) : null

		gl.viewport(0, 0, fboW, fboH)
		gl.useProgram(prog)
		gl.bindVertexArray(emptyVao)
		gl.bindFramebuffer(gl.FRAMEBUFFER, writeBuf.fbo)
		bindTex(0, readBuf.tex)
		gl.uniform1i(loc('uBackdrop'), 0)
		bindTex(1, fxSrc.tex)
		gl.uniform1i(loc('uLayerTex'), 1)
		bindTex(2, sdf.tex)
		gl.uniform1i(loc('uSdfTex'), 2)
		bindTex(3, glossTex)
		gl.uniform1i(loc('uGlossTex'), 3)
		bindTex(4, normalTex)
		gl.uniform1i(loc('uNormalTex'), 4)
		bindTex(5, contourTex)
		gl.uniform1i(loc('uContourTex'), 5)

		gl.uniform1i(loc('uSdfIsFloat'), sdf.isFloat ? 1 : 0)
		gl.uniform1i(loc('uHasNormal'), normalTex ? 1 : 0)
		gl.uniform1f(loc('uNormalMapMix'), item.normalMapMix ?? 0)
		gl.uniform2f(loc('uTexelSize'), 1 / Math.max(1, fboW), 1 / Math.max(1, fboH))
		gl.uniform4f(
			loc('uLayerBoxUv'),
			contentBoxUv[0],
			contentBoxUv[1],
			contentBoxUv[2],
			contentBoxUv[3]
		)
		gl.uniform1i(loc('uPass'), pass)
		gl.uniform1i(loc('uStyle'), bevelStyleIndex(item.style))
		gl.uniform1i(loc('uTechnique'), bevelTechIndex(item.technique))
		gl.uniform1f(loc('uDirection'), item.direction === 'down' ? -1 : 1)
		gl.uniform1f(loc('uDepth'), item.depth)
		gl.uniform1f(loc('uSizePx'), Math.max(1, item.size * fboScale))
		gl.uniform1f(loc('uSoftenPx'), Math.max(0, item.soften * fboScale))
		gl.uniform1f(loc('uAngleRad'), (angle * Math.PI) / 180)
		gl.uniform1f(loc('uAltitudeRad'), (altitude * Math.PI) / 180)
		gl.uniform1i(loc('uHighlightMode'), BLEND_MODE_INDEX[item.highlightMode] ?? 2)
		gl.uniform3f(loc('uHighlightColor'), hr, hg, hb)
		gl.uniform1f(loc('uHighlightOpacity'), item.highlightOpacity)
		gl.uniform1i(loc('uShadowMode'), BLEND_MODE_INDEX[item.shadowMode] ?? 1)
		gl.uniform3f(loc('uShadowColor'), sr, sg, sb)
		gl.uniform1f(loc('uShadowOpacity'), item.shadowOpacity)
		gl.uniform1f(loc('uFxOpacity'), Math.max(0, Math.min(1, item.opacity)))
		gl.uniform1f(loc('uLayerOpacity'), effOpacity)
		gl.uniform1i(loc('uContourEnabled'), item.contourEnabled ? 1 : 0)
		gl.uniform1f(loc('uContourRange'), item.contourRange ?? 0.5)
		gl.drawArrays(gl.TRIANGLES, 0, 6)
		swap()
	}

	const drawOverlayOrStroke = (
		item: Extract<
			LayerFxItem,
			{ kind: 'color-overlay' | 'gradient-overlay' | 'pattern-overlay' | 'satin' | 'stroke' }
		>
	) => {
		const prog = ensureOverlayStroke(state, linkProgram)
		if (!prog) return
		const loc = (n: string) => getUniformLoc(prog, n)
		const mode =
			item.kind === 'color-overlay'
				? 0
				: item.kind === 'gradient-overlay'
					? 1
					: item.kind === 'pattern-overlay'
						? 2
						: item.kind === 'satin'
							? 3
							: 4

		const fillType =
			item.kind === 'stroke'
				? item.fillType === 'gradient'
					? 1
					: item.fillType === 'pattern'
						? 2
						: 0
				: item.kind === 'gradient-overlay'
					? 1
					: item.kind === 'pattern-overlay'
						? 2
						: 0

		const colorHex =
			item.kind === 'color-overlay' || item.kind === 'satin' || item.kind === 'stroke'
				? item.color
				: '#c4681e'
		const [cr, cg, cb] = hexToRgb01(colorHex)
		const grad =
			item.kind === 'gradient-overlay'
				? item.gradient
				: item.kind === 'stroke'
					? item.gradient
					: undefined
		const pat =
			item.kind === 'pattern-overlay'
				? item.pattern
				: item.kind === 'stroke'
					? item.pattern
					: undefined
		const gradTex = fillType === 1 ? state.getGradientTex(gl, grad) : null
		const patEntry = fillType === 2 ? state.getPatternTex(gl, pat) : null
		const contourTex =
			item.kind === 'satin' && item.contour ? state.getContourTex(gl, item.contour) : null

		const angleDeg =
			item.kind === 'gradient-overlay'
				? item.gradient.angleDeg
				: item.kind === 'pattern-overlay'
					? item.pattern.rotationDeg
					: item.kind === 'satin'
						? item.angle
						: item.kind === 'stroke'
							? (item.gradient?.angleDeg ?? 135)
							: 135

		gl.viewport(0, 0, fboW, fboH)
		gl.useProgram(prog)
		gl.bindVertexArray(emptyVao)
		gl.bindFramebuffer(gl.FRAMEBUFFER, writeBuf.fbo)
		bindTex(0, readBuf.tex)
		gl.uniform1i(loc('uBackdrop'), 0)
		bindTex(1, fxSrc.tex)
		gl.uniform1i(loc('uLayerTex'), 1)
		bindTex(2, sdf?.tex ?? null)
		gl.uniform1i(loc('uSdfTex'), 2)
		bindTex(3, gradTex)
		gl.uniform1i(loc('uGradTex'), 3)
		bindTex(4, patEntry?.tex ?? null)
		gl.uniform1i(loc('uPatternTex'), 4)
		bindTex(5, contourTex)
		gl.uniform1i(loc('uContourTex'), 5)

		gl.uniform1i(loc('uMode'), mode)
		gl.uniform1i(loc('uSdfIsFloat'), sdf?.isFloat ? 1 : 0)
		gl.uniform2f(loc('uResolution'), fboW, fboH)
		gl.uniform4f(
			loc('uLayerBoxUv'),
			contentBoxUv[0],
			contentBoxUv[1],
			contentBoxUv[2],
			contentBoxUv[3]
		)
		gl.uniform1i(
			loc('uAlignWithLayer'),
			item.kind === 'gradient-overlay' ? (item.alignWithLayer ? 1 : 0) : 1
		)
		gl.uniform1i(loc('uBlendMode'), BLEND_MODE_INDEX[item.blendMode] ?? 0)
		gl.uniform1f(loc('uFxOpacity'), Math.max(0, Math.min(1, item.opacity)))
		gl.uniform1f(loc('uLayerOpacity'), effOpacity)
		gl.uniform3f(loc('uColor'), cr, cg, cb)
		gl.uniform1i(loc('uGradKind'), gradKindIndex(grad?.kind))
		gl.uniform1f(loc('uAngleRad'), (angleDeg * Math.PI) / 180)
		gl.uniform1f(
			loc('uScale'),
			item.kind === 'gradient-overlay'
				? item.scale
				: item.kind === 'pattern-overlay'
					? item.pattern.scale
					: 1
		)
		gl.uniform2f(
			loc('uOffset'),
			item.kind === 'gradient-overlay'
				? item.offsetX
				: item.kind === 'pattern-overlay'
					? item.pattern.offsetX
					: 0,
			item.kind === 'gradient-overlay'
				? item.offsetY
				: item.kind === 'pattern-overlay'
					? item.pattern.offsetY
					: 0
		)
		gl.uniform1i(
			loc('uReverse'),
			item.kind === 'gradient-overlay' ? (item.reverse || item.gradient.reverse ? 1 : 0) : 0
		)
		gl.uniform1i(loc('uDither'), item.kind === 'gradient-overlay' ? (item.dither ? 1 : 0) : 1)
		gl.uniform2f(
			loc('uPatternSizePx'),
			(patEntry?.w ?? 256) * fboScale,
			(patEntry?.h ?? 256) * fboScale
		)
		gl.uniform1f(loc('uDistancePx'), item.kind === 'satin' ? item.distance * fboScale : 0)
		gl.uniform1f(
			loc('uSizePx'),
			item.kind === 'satin' || item.kind === 'stroke' ? item.size * fboScale : 0
		)
		gl.uniform1i(loc('uInvert'), item.kind === 'satin' && item.invert ? 1 : 0)
		gl.uniform1i(loc('uHasContour'), contourTex ? 1 : 0)
		gl.uniform1i(loc('uStrokePos'), item.kind === 'stroke' ? strokePosIndex(item.position) : 0)
		gl.uniform1i(loc('uFillType'), fillType)
		gl.drawArrays(gl.TRIANGLES, 0, 6)
		swap()
	}

	const drawModern = (
		item:
			| LiquidGlassFxItem
			| LongShadowFxItem
			| NeonTubeFxItem
			| FoilShimmerFxItem
			| StickerDiecutFxItem
			| DepthGroundShadowFxItem
	) => {
		const prog = ensureModernProgram(state, item.kind, linkProgram)
		if (!prog) return
		const loc = (n: string) => getUniformLoc(prog, n)
		let subMode = 0
		let angleDeg = globalLight.angle
		let colA: [number, number, number] = [0.95, 0.93, 0.9]
		let colB: [number, number, number] = [0.77, 0.41, 0.12]
		let p0 = 0
		let p1 = 0
		let p2 = 0
		let p3 = 0
		let p4 = 0
		let blurTex: WebGLTexture | null = readBuf.tex

		if (item.kind === 'liquid-glass') {
			angleDeg = resolveFxAngleAltitude(item, globalLight).angle
			colA = hexToRgb01(item.tintColor)
			p0 = item.bevelWidth * fboScale
			p1 = item.refraction * fboScale
			p2 = item.dispersion
			p3 = item.tintOpacity
			p4 = item.specular
			if (item.frostBlur > 0.25) {
				runBlur(readBuf, fxBlur, item.frostBlur)
				blurTex = fxBlur.tex
			}
		} else if (item.kind === 'long-shadow') {
			subMode = item.mode === 'fade' ? 1 : item.mode === 'extrude' ? 2 : 0
			angleDeg = resolveFxAngleAltitude(item, globalLight).angle
			colA = hexToRgb01(item.color)
			colB = hexToRgb01(item.highlightColor)
			p0 = item.length * fboScale
		} else if (item.kind === 'neon-tube') {
			colA = hexToRgb01(item.coreColor)
			colB = hexToRgb01(item.outerColor)
			p0 = item.coreWidth * fboScale
			p1 = item.haloSize * fboScale
			p2 = item.intensity
			p3 = item.tubeRim
		} else if (item.kind === 'foil-shimmer') {
			subMode =
				item.palette === 'gold'
					? 1
					: item.palette === 'silver'
						? 2
						: item.palette === 'verdigris'
							? 3
							: 0
			angleDeg = resolveFxAngleAltitude(item, globalLight).angle
			p0 = item.anisotropy
			p1 = item.iridescence
			p2 = item.scale
		} else if (item.kind === 'sticker-diecut') {
			subMode =
				item.curlCorner === 'bl'
					? 1
					: item.curlCorner === 'tr'
						? 2
						: item.curlCorner === 'tl'
							? 3
							: 0
			colA = hexToRgb01(item.borderColor)
			p0 = item.borderWidth * fboScale
			p1 = item.sheen
			p2 = item.curlAmount
		} else if (item.kind === 'depth-ground-shadow') {
			colA = hexToRgb01(item.color)
			let effSkew = item.skew
			if (item.followRelight) {
				const primary = doc.relight.lights.find((l) => l.enabled)
				if (primary) {
					effSkew = Math.max(-1.2, Math.min(1.2, (0.5 - primary.x) * 2.1))
				}
			} else if (item.useGlobalLight) {
				effSkew = Math.cos((globalLight.angle * Math.PI) / 180) * -0.9
			}
			p0 = item.stretch
			p1 = effSkew
			p2 = item.softness * fboScale
			p3 = item.groundOffset * fboScale
		}

		gl.viewport(0, 0, fboW, fboH)
		gl.useProgram(prog)
		gl.bindVertexArray(emptyVao)
		gl.bindFramebuffer(gl.FRAMEBUFFER, writeBuf.fbo)
		bindTex(0, readBuf.tex)
		gl.uniform1i(loc('uBackdrop'), 0)
		gl.uniform1i(loc('uBlendMode'), BLEND_MODE_INDEX[item.blendMode] ?? 0)
		gl.uniform1f(loc('uFxOpacity'), Math.max(0, Math.min(1, item.opacity)))
		gl.uniform1f(loc('uLayerOpacity'), effOpacity)

		if (item.kind === 'liquid-glass') {
			bindTex(1, blurTex)
			gl.uniform1i(loc('uBlurBackdrop'), 1)
			bindTex(2, sdf?.tex ?? null)
			gl.uniform1i(loc('uSdfTex'), 2)
			gl.uniform1i(loc('uSdfIsFloat'), sdf?.isFloat ? 1 : 0)
			gl.uniform1i(loc('uHasSdf'), sdf ? 1 : 0)
			gl.uniform2f(loc('uTexelSize'), 1 / Math.max(1, fboW), 1 / Math.max(1, fboH))
			const bi = layer.blendOptions?.blendIf
			const hasBi = hasNonDefaultBlendIf(bi)
			const gPack = packBlendIfRangeVec4(bi?.gray)
			const rPack = packBlendIfRangeVec4(bi?.red)
			const grPack = packBlendIfRangeVec4(bi?.green)
			const bPack = packBlendIfRangeVec4(bi?.blue)
			gl.uniform1i(loc('uLayerBlendMode'), BLEND_MODE_INDEX[effBlend] ?? 0)
			gl.uniform1i(loc('uHasBlendIf'), hasBi ? 1 : 0)
			gl.uniform4f(loc('uBiSrcGray'), ...gPack.src)
			gl.uniform4f(loc('uBiDstGray'), ...gPack.dst)
			gl.uniform4f(loc('uBiSrcRed'), ...rPack.src)
			gl.uniform4f(loc('uBiDstRed'), ...rPack.dst)
			gl.uniform4f(loc('uBiSrcGreen'), ...grPack.src)
			gl.uniform4f(loc('uBiDstGreen'), ...grPack.dst)
			gl.uniform4f(loc('uBiSrcBlue'), ...bPack.src)
			gl.uniform4f(loc('uBiDstBlue'), ...bPack.dst)
			gl.uniform1f(loc('uAngleRad'), (angleDeg * Math.PI) / 180)
			gl.uniform3f(loc('uColorA'), colA[0], colA[1], colA[2])
			gl.uniform1f(loc('uParam0'), p0)
			gl.uniform1f(loc('uParam1'), p1)
			gl.uniform1f(loc('uParam2'), p2)
			gl.uniform1f(loc('uParam3'), p3)
			gl.uniform1f(loc('uParam4'), p4)
		} else if (item.kind === 'long-shadow') {
			bindTex(1, fxSrc.tex)
			gl.uniform1i(loc('uLayerTex'), 1)
			gl.uniform1i(loc('uSubMode'), subMode)
			gl.uniform2f(loc('uTexelSize'), 1 / Math.max(1, fboW), 1 / Math.max(1, fboH))
			gl.uniform1f(loc('uAngleRad'), (angleDeg * Math.PI) / 180)
			gl.uniform3f(loc('uColorA'), colA[0], colA[1], colA[2])
			gl.uniform3f(loc('uColorB'), colB[0], colB[1], colB[2])
			gl.uniform1f(loc('uParam0'), p0)
		} else if (item.kind === 'neon-tube') {
			bindTex(1, sdf?.tex ?? null)
			gl.uniform1i(loc('uSdfTex'), 1)
			gl.uniform1i(loc('uSdfIsFloat'), sdf?.isFloat ? 1 : 0)
			gl.uniform1i(loc('uHasSdf'), sdf ? 1 : 0)
			gl.uniform3f(loc('uColorA'), colA[0], colA[1], colA[2])
			gl.uniform3f(loc('uColorB'), colB[0], colB[1], colB[2])
			gl.uniform1f(loc('uParam0'), p0)
			gl.uniform1f(loc('uParam1'), p1)
			gl.uniform1f(loc('uParam2'), p2)
			gl.uniform1f(loc('uParam3'), p3)
		} else if (item.kind === 'foil-shimmer') {
			bindTex(1, fxSrc.tex)
			gl.uniform1i(loc('uLayerTex'), 1)
			bindTex(2, sdf?.tex ?? null)
			gl.uniform1i(loc('uSdfTex'), 2)
			bindTex(3, normalTex)
			gl.uniform1i(loc('uNormalTex'), 3)
			gl.uniform1i(loc('uSubMode'), subMode)
			gl.uniform1i(loc('uSdfIsFloat'), sdf?.isFloat ? 1 : 0)
			gl.uniform1i(loc('uHasSdf'), sdf ? 1 : 0)
			gl.uniform1i(loc('uHasNormal'), normalTex ? 1 : 0)
			gl.uniform2f(loc('uTexelSize'), 1 / Math.max(1, fboW), 1 / Math.max(1, fboH))
			gl.uniform1f(loc('uAngleRad'), (angleDeg * Math.PI) / 180)
			gl.uniform1f(loc('uParam0'), p0)
			gl.uniform1f(loc('uParam1'), p1)
			gl.uniform1f(loc('uParam2'), p2)
		} else if (item.kind === 'sticker-diecut') {
			bindTex(1, sdf?.tex ?? null)
			gl.uniform1i(loc('uSdfTex'), 1)
			gl.uniform1i(loc('uSubMode'), subMode)
			gl.uniform1i(loc('uSdfIsFloat'), sdf?.isFloat ? 1 : 0)
			gl.uniform1i(loc('uHasSdf'), sdf ? 1 : 0)
			gl.uniform2f(loc('uTexelSize'), 1 / Math.max(1, fboW), 1 / Math.max(1, fboH))
			gl.uniform4f(
				loc('uLayerBoxUv'),
				opaqueBoxUv[0],
				opaqueBoxUv[1],
				opaqueBoxUv[2],
				opaqueBoxUv[3]
			)
			gl.uniform3f(loc('uColorA'), colA[0], colA[1], colA[2])
			gl.uniform1f(loc('uParam0'), p0)
			gl.uniform1f(loc('uParam1'), p1)
			gl.uniform1f(loc('uParam2'), p2)
		} else {
			bindTex(1, fxSrc.tex)
			gl.uniform1i(loc('uLayerTex'), 1)
			gl.uniform2f(loc('uTexelSize'), 1 / Math.max(1, fboW), 1 / Math.max(1, fboH))
			gl.uniform4f(
				loc('uLayerBoxUv'),
				opaqueBoxUv[0],
				opaqueBoxUv[1],
				opaqueBoxUv[2],
				opaqueBoxUv[3]
			)
			gl.uniform3f(loc('uColorA'), colA[0], colA[1], colA[2])
			gl.uniform1f(loc('uParam0'), p0)
			gl.uniform1f(loc('uParam1'), p1)
			gl.uniform1f(loc('uParam2'), p2)
			gl.uniform1f(loc('uParam3'), p3)
		}
		gl.drawArrays(gl.TRIANGLES, 0, 6)
		swap()
	}

	// --- Canonical Back-to-Front Photoshop + Wave 3 Modern Layer Style Order ---
	// 1. Behind-layer FX
	for (const gs of buckets.depthGroundShadows) drawModern(gs)
	for (const ls of buckets.longShadows) drawModern(ls)
	for (const ds of buckets.dropShadows) drawShadowGlow(ds)
	for (const og of buckets.outerGlows) drawShadowGlow(og)
	for (const nt of buckets.neonTubes) drawModern(nt)
	for (const st of buckets.stickerDiecuts) drawModern(st)
	for (const bv of buckets.outerBevels) drawBevel(bv, 0)
	for (const st of buckets.outsideStrokes) drawOverlayOrStroke(st)

	// 2. Layer interior fill (or Liquid Glass backdrop refraction, optionally preserving foreground content)
	if (buckets.liquidGlass) {
		drawModern(buckets.liquidGlass)
	}
	if ((!buckets.liquidGlass || preserveGlassContent) && fillOpacity > 0.001) {
		const fProg = ensureFillComposite(state, linkProgram)
		if (fProg) {
			const fLoc = (n: string) => getUniformLoc(fProg, n)
			const bi = layer.blendOptions?.blendIf
			const hasBi = hasNonDefaultBlendIf(bi)
			const gPack = packBlendIfRangeVec4(bi?.gray)
			const rPack = packBlendIfRangeVec4(bi?.red)
			const grPack = packBlendIfRangeVec4(bi?.green)
			const bPack = packBlendIfRangeVec4(bi?.blue)
			gl.viewport(0, 0, fboW, fboH)
			gl.useProgram(fProg)
			gl.bindVertexArray(emptyVao)
			gl.bindFramebuffer(gl.FRAMEBUFFER, writeBuf.fbo)
			bindTex(0, readBuf.tex)
			gl.uniform1i(fLoc('uBackdrop'), 0)
			bindTex(1, fxSrc.tex)
			gl.uniform1i(fLoc('uSrcTex'), 1)
			gl.uniform1f(fLoc('uFillOpacity'), fillOpacity)
			gl.uniform1f(fLoc('uOpacity'), effOpacity)
			gl.uniform1i(fLoc('uBlendMode'), BLEND_MODE_INDEX[effBlend] ?? 0)
			gl.uniform1i(fLoc('uHasBlendIf'), hasBi ? 1 : 0)
			gl.uniform4f(fLoc('uBiSrcGray'), ...gPack.src)
			gl.uniform4f(fLoc('uBiDstGray'), ...gPack.dst)
			gl.uniform4f(fLoc('uBiSrcRed'), ...rPack.src)
			gl.uniform4f(fLoc('uBiDstRed'), ...rPack.dst)
			gl.uniform4f(fLoc('uBiSrcGreen'), ...grPack.src)
			gl.uniform4f(fLoc('uBiDstGreen'), ...grPack.dst)
			gl.uniform4f(fLoc('uBiSrcBlue'), ...bPack.src)
			gl.uniform4f(fLoc('uBiDstBlue'), ...bPack.dst)
			gl.drawArrays(gl.TRIANGLES, 0, 6)
			swap()
		}
	}

	// 3. Interior overlays (remain 100% visible even when fillOpacity === 0!)
	for (const po of buckets.patternOverlays) drawOverlayOrStroke(po)
	for (const go of buckets.gradientOverlays) drawOverlayOrStroke(go)
	for (const co of buckets.colorOverlays) drawOverlayOrStroke(co)
	for (const sa of buckets.satins) drawOverlayOrStroke(sa)
	for (const ig of buckets.innerGlows) drawShadowGlow(ig)
	for (const is of buckets.innerShadows) drawShadowGlow(is)
	for (const fl of buckets.foilShimmers) drawModern(fl)

	// 4. Surface relief bevel & center/inside strokes
	for (const bv of buckets.outerBevels) drawBevel(bv, 1)
	for (const bv of buckets.interiorBevels) drawBevel(bv, 1)
	for (const st of buckets.centerStrokes) drawOverlayOrStroke(st)
	for (const st of buckets.insideStrokes) drawOverlayOrStroke(st)

	return { readBuf, writeBuf }
}
