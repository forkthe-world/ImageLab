// Imperative WebGL2 + Canvas2D Fallback Compositor
// --------------------------------------------------
// Description: Ping-pong FBO compositor supporting 35 blend modes, 3D normal relighting,
// Vogel DoF bokeh, depth fog, 2.5D parallax, live text rasterization, and clean export.

import { computeArtboardsUnionBounds } from '../artboards'
import { BLEND_MODE_INDEX } from '../blendModes'
import {
	buildCmykProofLut17,
	buildMergedRecordPreviewDoc,
	CMYK_LUT_SIZE,
	computeWrapObstaclesSignature,
	getCachedAlphaSilhouette,
	hasNonZeroInsets,
	mmToPx,
	registerAlphaSilhouetteFromSource,
	renderPictureFrameToCanvas,
	renderStoryFrameToCanvas,
	renderTableToCanvas,
	resolveAllDocumentMasterLayers,
	safeDocDpi
} from '../editorial'
import type { CmykProfileId } from '../editorial'
import { hasActiveLayerFilters } from '../filterCatalog'
import { buildGroupMap, resolveEffectiveLayerProps } from '../layerGroups'
import { layerNeedsFxPipeline } from '../layerModules'
import { LayerFxGpuState, runLayerFxStack } from './layerFxRunner'
import { clampMaskDensity, computeEffectiveMaskAlpha } from '../maskOps'
import { renderPatternSpecToCanvas } from '../patternMaker'
import { proceduralSvgToDataUrl, renderProceduralSvgMarkup } from '../proceduralSvg'
import { DEFAULT_RAW_DEVELOP } from '../raw/rawFormats'
import {
	computeRawCalibrationMatrix,
	computeRawWbGain,
	packRawHslUniformArray,
	RAW_PROFILE_INDEX
} from '../raw/rawMath'
import { getCachedRawBuffer, subscribeRawCacheChange } from '../raw/rawTextureCache'
import {
	computeRetouchPinsSignature,
	evaluateHalfFloatRawWithRetouchPins,
	evaluateRetouchPinsOnBuffer
} from '../retouchPinEvaluator'
import { sanitizeSvgMarkup } from '../svgParser'
import { buildCombinedRgbaCurveLut, isDefaultToneCurveSet } from '../toneCurve'
import {
	computeTextStyleGlyphBleed,
	computeVectorSceneBleed,
	isLayerCrispVectorOrText,
	renderVectorMaskToCanvas,
	renderVectorSceneToCanvas,
	resolveLayerVectorScene
} from '../vector'
import type {
	BlendMode,
	CanvasWrapMode,
	DepthColormap,
	DepthFxSettings,
	Layer,
	PerceptionUvTransform,
	RelightSettings,
	StudioDocument,
	ViewChannel,
	ViewportDisplayQuality
} from '../types'
import {
	hexToRgb01,
	invertAffine3x3,
	renderDocumentCanvas2D,
	renderExportCanvas2D,
	renderTextToCanvas,
	type Canvas2DFallbackHost
} from './compositorCanvas2d'
import {
	getDocumentPerceptionDimensions,
	hitTestDocumentLayerAt,
	inspectDocumentPixelAt,
	sampleCompositorCompositeRgba,
	sampleCompositorPixelHex,
	sampleDocumentWorldDepth,
	type CompositorInspectHost,
	type InspectPixelSample,
	type PerceptionDimInfo
} from './compositorInspect'
import {
	createEmptyFilterPrograms,
	disposeFilterPrograms,
	runSingleGpuFilter,
	type GpuFilterPrograms
} from './filterRunner'
import { computeNormalRotMat2 } from './normalMath'
import {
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

export { renderTextToCanvas }
export type { InspectPixelSample, PerceptionDimInfo }

const MAX_FILTER_CACHE_ENTRIES = 4
const objRefVersions = new WeakMap<object, number>()
let nextObjRefVersion = 1

function getObjectRefId(value: object | null | undefined): number {
	if (!value || typeof value !== 'object') return 0
	let id = objRefVersions.get(value)
	if (id === undefined) {
		id = nextObjRefVersion++
		objRefVersions.set(value, id)
	}
	return id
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
	liveRasterOverride?: {
		layerId: string
		canvas: HTMLCanvasElement
	} | null
	wrapMode?: CanvasWrapMode
	showZebras?: boolean
	visualizeSpots?: { enabled: boolean; threshold: number }
	rawCompareAsShot?: boolean
	blendPreview?: { layerId: string; mode: BlendMode } | null
	pixelArtMode?: boolean
	/** Illustrator-style Outline / Wireframe view (Ctrl+Y): hides vector fills so 1px skeletons show cleanly. */
	outlineView?: boolean
	/** Intentional 1x document pixel grid preview (Alt+Ctrl+Y) bypassing infinite-zoom vector crispness. */
	pixelPreview?: boolean
	/** Alt+W Clean Print Preview Mode (clips pasteboard & bleed strictly to trim boxes). */
	printPreviewMode?: boolean
	/** When non-null, isolates and renders that Master Page spread on the live canvas. */
	editingMasterPageId?: string | null
	/** InDesign-style viewport display quality (`fast` | `typical` | `high`), default `'high'`. */
	displayQuality?: ViewportDisplayQuality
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
	private filterProgs: GpuFilterPrograms = createEmptyFilterPrograms()
	private layerFxState = new LayerFxGpuState()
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
	private fboFxAlt: { fbo: WebGLFramebuffer; tex: WebGLTexture } | null = null
	private fboFxTmp: { fbo: WebGLFramebuffer; tex: WebGLTexture } | null = null
	private fboFxBlur: { fbo: WebGLFramebuffer; tex: WebGLTexture } | null = null
	private fboW = 0
	private fboH = 0
	private fboRect: [number, number, number, number] = [0, 0, 1, 1]
	private frustumActive = false
	private shadowW = 0
	private shadowH = 0

	private texCache = new Map<string, CachedTex>()
	private layerContentRev = new Map<string, number>()
	private rawTexCache = new Map<
		string,
		{ assetId: string; width: number; height: number; tex: WebGLTexture }
	>()
	private unsubscribeRawCache: (() => void) | null = null
	private curveLutCache = new Map<string, { key: string; tex: WebGLTexture }>()
	private cmykLutTexCache = new Map<string, WebGLTexture>()
	private dummyTex3D: WebGLTexture | null = null
	private mergePreviewCache: {
		sourceDoc: StudioDocument
		key: string
		resolved: StudioDocument
	} | null = null
	private masked2dCache = new Map<string, { key: string; canvas: HTMLCanvasElement }>()
	private filterCache = new Map<
		string,
		{
			key: string
			fbo: { fbo: WebGLFramebuffer; tex: WebGLTexture }
			w: number
			h: number
			tick: number
		}
	>()
	private filterCacheTick = 0
	private texLoadRevision = 0
	private sceneCacheKey = ''
	private postOutMipDirty = true
	private postOutHasMipmaps = false
	private scratchPosKind = new Float32Array(24)
	private scratchColInt = new Float32Array(24)
	private scratchSpecRad = new Float32Array(24)
	private scratchLightMask = new Float32Array(6)
	private scratchDepthMatInv = new Float32Array(9)
	private uniformCache = new Map<WebGLProgram, Map<string, WebGLUniformLocation | null>>()
	private liveMaskTex: WebGLTexture | null = null
	private liveRasterTex: WebGLTexture | null = null
	private liveRasterW = 0
	private liveRasterH = 0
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
			try {
				this.gl = gl
				this.isWebGL2 = true
				this.initGlResources()
				onBackendChange?.('webgl2')
				canvas.addEventListener('webglcontextlost', this.handleContextLost)
				canvas.addEventListener('webglcontextrestored', this.handleContextRestored)
			} catch (err) {
				console.warn('WebGL2 init failed, falling back to Canvas2D:', err)
				this.gl = null
				this.isWebGL2 = false
				this.ctx2d = canvas.getContext('2d')
				onBackendChange?.('canvas2d')
			}
		} else {
			this.ctx2d = canvas.getContext('2d')
			this.isWebGL2 = false
			onBackendChange?.('canvas2d')
		}

		this.unsubscribeRawCache = subscribeRawCacheChange((assetId) => {
			const glCtx = this.gl
			if (glCtx) {
				for (const [key, entry] of this.rawTexCache.entries()) {
					if (entry.assetId === assetId) {
						glCtx.deleteTexture(entry.tex)
						this.rawTexCache.delete(key)
					}
				}
			} else {
				this.rawTexCache.clear()
			}
			this.texLoadRevision++
			this.sceneCacheKey = ''
			this.requestRender()
		})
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
		this.filterProgs = createEmptyFilterPrograms()
		this.layerFxState = new LayerFxGpuState()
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
		this.fboFxAlt = null
		this.fboFxTmp = null
		this.fboFxBlur = null
		this.layerFxState.clearFbos(null)
		this.liveMaskTex = null
		this.liveRasterTex = null
		this.liveRasterW = 0
		this.liveRasterH = 0
		this.emptyVao = null
		this.texCache.clear()
		this.rawTexCache.clear()
		this.curveLutCache.clear()
		this.cmykLutTexCache.clear()
		this.dummyTex3D = null
		this.filterCache.clear()
		this.sceneCacheKey = ''
		this.postOutMipDirty = true
		this.postOutHasMipmaps = false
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
		this.rawTexCache.clear()
		this.curveLutCache.clear()
		this.cmykLutTexCache.clear()
		this.dummyTex3D = null
		this.filterCache.clear()
		this.sceneCacheKey = ''
		this.postOutMipDirty = true
		this.postOutHasMipmaps = false
		this.fboW = 0
		this.fboH = 0
		try {
			this.initGlResources()
			this.onContextStatus?.('restored')
		} catch (err) {
			console.warn('WebGL2 restore failed, falling back to Canvas2D:', err)
			this.gl = null
			this.isWebGL2 = false
			this.ctx2d = this.canvas.getContext('2d')
			this.onContextStatus?.('lost')
			return
		}
		this.unsubscribeRawCache = subscribeRawCacheChange((assetId) => {
			const glCtx = this.gl
			if (glCtx) {
				for (const [key, entry] of this.rawTexCache.entries()) {
					if (entry.assetId === assetId) {
						glCtx.deleteTexture(entry.tex)
						this.rawTexCache.delete(key)
					}
				}
			} else {
				this.rawTexCache.clear()
			}
			this.texLoadRevision++
			this.sceneCacheKey = ''
			this.requestRender()
		})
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
		// RGBA16F linear filtering is WebGL2 core; only float/half-float render-target capability is needed.
		const extFloat =
			gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float')
		this.useFloatFbo = Boolean(extFloat)
		this.progLayer = this.linkProgram(FULLSCREEN_VERT, LAYER_FRAG)
		this.progShadow = this.linkProgram(FULLSCREEN_VERT, SHADOW_FRAG)
		this.progWorldDepth = this.linkProgram(FULLSCREEN_VERT, WORLD_DEPTH_FRAG)
		this.progPost = this.linkProgram(FULLSCREEN_VERT, POST_FRAG)
		this.progPresent = this.linkProgram(FULLSCREEN_VERT, PRESENT_FRAG)
		this.progFxBlur = this.linkProgram(FULLSCREEN_VERT, FX_BLUR_FRAG)
		this.progFxStyle = this.linkProgram(FULLSCREEN_VERT, FX_STYLE_FRAG)
		this.emptyVao = gl.createVertexArray()
		// 1x1x1 fallback 3D texture so sampler3D uCmykLut is always bound cleanly when Soft-Proof is off
		const d3 = gl.createTexture()
		if (d3) {
			gl.bindTexture(gl.TEXTURE_3D, d3)
			gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0)
			gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0)
			gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
			gl.texImage3D(
				gl.TEXTURE_3D,
				0,
				gl.RGBA8,
				1,
				1,
				1,
				0,
				gl.RGBA,
				gl.UNSIGNED_BYTE,
				new Uint8Array([0, 0, 0, 0])
			)
			gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
			gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
			gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
			gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
			gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE)
			this.dummyTex3D = d3
		}
	}

	private getOrUploadCmykLutTex(
		profileId: Exclude<CmykProfileId, 'none'>,
		simulatePaperWhite: boolean
	): WebGLTexture | null {
		const gl = this.gl
		if (!gl) return null
		const key = `${profileId}:${simulatePaperWhite ? 1 : 0}`
		const hit = this.cmykLutTexCache.get(key)
		if (hit) return hit
		const lutBytes = buildCmykProofLut17(profileId, simulatePaperWhite)
		const tex = gl.createTexture()
		if (!tex) return null
		gl.bindTexture(gl.TEXTURE_3D, tex)
		gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0)
		gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0)
		gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
		gl.texImage3D(
			gl.TEXTURE_3D,
			0,
			gl.RGBA8,
			CMYK_LUT_SIZE,
			CMYK_LUT_SIZE,
			CMYK_LUT_SIZE,
			0,
			gl.RGBA,
			gl.UNSIGNED_BYTE,
			lutBytes
		)
		gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
		gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
		gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
		gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
		gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE)
		this.cmykLutTexCache.set(key, tex)
		return tex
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

	private ensureFbos(w: number, h: number, maxCapOverride?: number): void {
		const gl = this.gl!
		const hwMax = Math.min(8192, (gl.getParameter(gl.MAX_TEXTURE_SIZE) as number) || 4096)
		const maxTex =
			this.fboCapOverride !== null
				? Math.min(this.fboCapOverride, hwMax)
				: Math.min(maxCapOverride ?? 2048, hwMax)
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
			this.fboFxAlt,
			this.fboFxTmp,
			this.fboFxBlur
		]) {
			if (target) {
				gl.deleteFramebuffer(target.fbo)
				gl.deleteTexture(target.tex)
			}
		}
		this.fboFxSrc = null
		this.fboFxAlt = null
		this.fboFxTmp = null
		this.fboFxBlur = null
		this.clearFilterCache(gl)
		this.layerFxState.clearFbos(gl)
		this.sceneCacheKey = ''
		this.postOutMipDirty = true
		this.postOutHasMipmaps = false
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
		if (!this.fboFxAlt) this.fboFxAlt = this.makeFbo(this.fboW, this.fboH, true)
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
		const spanW = this.frustumActive ? Math.max(1, this.fboRect[2]) : Math.max(1, docW)
		const fboScale = this.fboW / spanW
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

	private bindExtendedAdjustmentUniforms(
		uLoc: (name: string) => WebGLUniformLocation | null,
		adj: Layer['adjustments']
	): void {
		const gl = this.gl!
		gl.uniform4f(
			uLoc('uAdjLevelsVib'),
			adj.levelsBlack ?? 0,
			adj.levelsGamma ?? 1,
			adj.levelsWhite ?? 1,
			adj.vibrance ?? 0
		)
		gl.uniform4f(
			uLoc('uAdjStylize'),
			adj.invert ? 1 : 0,
			adj.threshold ?? 0,
			adj.posterize ?? 0,
			adj.bwEnabled ? 1 : 0
		)
		gl.uniform4f(
			uLoc('uAdjPhotoBw'),
			adj.photoFilterDensity ?? 0,
			((adj.bwFilterDeg ?? 45) * Math.PI) / 180,
			adj.gradientMapEnabled ? 1 : 0,
			0
		)
		const [pfR, pfG, pfB] = hexToRgb01(adj.photoFilterColor ?? '#ec8a00')
		gl.uniform3f(uLoc('uAdjPhotoColor'), pfR, pfG, pfB)
		const [gsR, gsG, gsB] = hexToRgb01(adj.gradientMapShadow ?? '#1a120d')
		const [gmR, gmG, gmB] = hexToRgb01(adj.gradientMapMid ?? '#c4681e')
		const [ghR, ghG, ghB] = hexToRgb01(adj.gradientMapHighlight ?? '#f8f2e8')
		gl.uniform3f(uLoc('uAdjGradShadow'), gsR, gsG, gsB)
		gl.uniform3f(uLoc('uAdjGradMid'), gmR, gmG, gmB)
		gl.uniform3f(uLoc('uAdjGradHigh'), ghR, ghG, ghB)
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

		try {
			for (const [target, offset] of passes) {
				gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo)
				gl.clearColor(0, 0, 0, 0)
				gl.clear(gl.COLOR_BUFFER_BIT)
				gl.uniform1i(sLoc('uLightOffset'), offset)

				for (const occ of occluders) {
					const primary = this.getLayerPrimaryTex(occ, false)
					if (!primary.tex) continue
					const maskTex = this.resolveLayerMaskTex(occ, doc).tex
					gl.activeTexture(gl.TEXTURE0)
					gl.bindTexture(gl.TEXTURE_2D, primary.tex)
					gl.uniform1i(sLoc('uOccTex'), 0)
					gl.activeTexture(gl.TEXTURE1)
					gl.bindTexture(gl.TEXTURE_2D, maskTex ?? primary.tex)
					gl.uniform1i(sLoc('uOccMaskTex'), 1)
					gl.uniformMatrix3fv(
						sLoc('uOccMatInv'),
						false,
						invertAffine3x3(primary.paddedLayer ?? occ, doc.width, doc.height)
					)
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
		} finally {
			gl.disable(gl.BLEND)
		}
	}

	private clearFilterCache(gl: WebGL2RenderingContext | null): void {
		if (gl) {
			for (const entry of this.filterCache.values()) {
				gl.deleteFramebuffer(entry.fbo.fbo)
				gl.deleteTexture(entry.fbo.tex)
			}
		}
		this.filterCache.clear()
	}

	private pruneFilterCache(activeLayerIds: Set<string>): void {
		const gl = this.gl
		for (const [layerId, entry] of this.filterCache.entries()) {
			if (!activeLayerIds.has(layerId)) {
				if (gl) {
					gl.deleteFramebuffer(entry.fbo.fbo)
					gl.deleteTexture(entry.fbo.tex)
				}
				this.filterCache.delete(layerId)
			}
		}
	}

	private getOrAllocFilterCacheFbo(
		layerId: string,
		w: number,
		h: number
	): { fbo: WebGLFramebuffer; tex: WebGLTexture } | null {
		const gl = this.gl
		if (!gl) return null
		const existing = this.filterCache.get(layerId)
		if (existing && existing.w === w && existing.h === h) {
			return existing.fbo
		}
		if (existing) {
			gl.deleteFramebuffer(existing.fbo.fbo)
			gl.deleteTexture(existing.fbo.tex)
			this.filterCache.delete(layerId)
		}
		if (this.filterCache.size >= MAX_FILTER_CACHE_ENTRIES) {
			let oldestId: string | null = null
			let oldestTick = Infinity
			for (const [id, entry] of this.filterCache.entries()) {
				if (entry.tick < oldestTick) {
					oldestTick = entry.tick
					oldestId = id
				}
			}
			if (oldestId) {
				const old = this.filterCache.get(oldestId)!
				gl.deleteFramebuffer(old.fbo.fbo)
				gl.deleteTexture(old.fbo.tex)
				this.filterCache.delete(oldestId)
			}
		}
		return this.makeFbo(w, h, true)
	}

	private resolveLayerCurveLutTex(layer: Layer): WebGLTexture | null {
		const gl = this.gl
		if (!gl || isDefaultToneCurveSet(layer.adjustments.curves)) {
			const stale = this.curveLutCache.get(layer.id)
			if (stale && gl) gl.deleteTexture(stale.tex)
			if (stale) this.curveLutCache.delete(layer.id)
			return null
		}
		const key = String(getObjectRefId(layer.adjustments.curves))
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

	private buildCombinedVectorMaskCanvas(
		layer: Layer,
		subUv: [number, number, number, number],
		outW: number,
		outH: number
	): HTMLCanvasElement {
		const vecCanvas = renderVectorMaskToCanvas(
			layer.vectorMask!,
			layer.width,
			layer.height,
			outW,
			outH,
			{ u0: subUv[0], v0: subUv[1], uSpan: subUv[2], vSpan: subUv[3] },
			{
				inverted: layer.vectorMaskInverted,
				featherPx: layer.vectorMaskFeather
			}
		)
		// If layer ALSO carries an active opacity raster mask, multiply both masks cleanly!
		if (layer.maskMode !== 'ai-edit' && !layer.maskDisabled) {
			const live = this.latestOpts.liveMaskOverride
			const rasterSrc =
				live && live.layerId === layer.id
					? live.canvas
					: (this.getOrLoadUrlTex(`${layer.id}:mask`, layer.maskDataUrl)?.source ?? null)
			if (rasterSrc) {
				const vctx = vecCanvas.getContext('2d')
				const rCanvas = document.createElement('canvas')
				rCanvas.width = outW
				rCanvas.height = outH
				const rctx = rCanvas.getContext('2d')
				if (vctx && rctx) {
					const srcW =
						rasterSrc instanceof HTMLImageElement ? rasterSrc.naturalWidth : rasterSrc.width
					const srcH =
						rasterSrc instanceof HTMLImageElement ? rasterSrc.naturalHeight : rasterSrc.height
					const feather = Math.max(0, Number(layer.maskFeather) || 0)
					if (feather > 0.1) rctx.filter = `blur(${feather.toFixed(2)}px)`
					rctx.drawImage(
						rasterSrc,
						subUv[0] * srcW,
						subUv[1] * srcH,
						Math.max(1, subUv[2] * srcW),
						Math.max(1, subUv[3] * srcH),
						0,
						0,
						outW,
						outH
					)
					rctx.filter = 'none'
					const vImg = vctx.getImageData(0, 0, outW, outH)
					const rData = rctx.getImageData(0, 0, outW, outH).data
					const vd = vImg.data
					const density = clampMaskDensity(layer.maskDensity)
					const inv = Boolean(layer.maskInverted)
					for (let i = 0; i < vd.length; i += 4) {
						const rRaw = (rData[i]! / 255) * (rData[i + 3]! / 255)
						const rEff = computeEffectiveMaskAlpha(rRaw, {
							inverted: inv,
							density,
							disabled: false
						})
						const combined = Math.round(vd[i]! * rEff)
						vd[i] = combined
						vd[i + 1] = combined
						vd[i + 2] = combined
						vd[i + 3] = 255
					}
					vctx.putImageData(vImg, 0, 0)
				}
			}
		}
		return vecCanvas
	}

	private uploadMaskCanvasTex(
		cacheId: string,
		sourceKey: string,
		canvasEl: HTMLCanvasElement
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
		gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0)
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvasEl)
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
		this.texCache.set(cacheId, {
			key: sourceKey,
			tex,
			source: canvasEl,
			loading: false,
			hasMipmaps: false
		})
		return tex
	}

	private resolveLayerMaskTex(
		layer: Layer,
		doc?: StudioDocument
	): {
		tex: WebGLTexture | null
		subUv: [number, number, number, number]
		preBaked: boolean
	} {
		const gl = this.gl!
		if (layer.vectorMask && !layer.vectorMaskDisabled) {
			const subUv =
				doc && this.frustumActive && !this.exportStraightAlpha
					? (this.computeLayerFrustumSubUv(layer, doc) ?? [0, 0, 1, 1])
					: ([0, 0, 1, 1] as [number, number, number, number])
			const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1
			const effZoom = this.exportStraightAlpha ? 1 : this.latestCam.zoom * dpr
			const subW = Math.max(1, layer.width * Math.abs(layer.scaleX) * subUv[2])
			const subH = Math.max(1, layer.height * Math.abs(layer.scaleY) * subUv[3])
			const scale = Math.max(1, Math.min(8, effZoom))
			const maxDim = Math.max(subW * scale, subH * scale)
			const cap = maxDim > 2048 ? 2048 / maxDim : 1
			const outW = Math.max(16, Math.round(subW * scale * cap))
			const outH = Math.max(16, Math.round(subH * scale * cap))
			const hasLiveRasterMask = Boolean(
				this.latestOpts.liveMaskOverride && this.latestOpts.liveMaskOverride.layerId === layer.id
			)
			const cacheId = `${layer.id}:vmask`
			const sourceKey = [
				getObjectRefId(layer.vectorMask),
				layer.vectorMaskInverted ? 1 : 0,
				Math.round((layer.vectorMaskFeather ?? 0) * 10),
				layer.maskDataUrl?.length ?? 0,
				layer.maskDisabled ? 1 : 0,
				layer.maskInverted ? 1 : 0,
				layer.maskFeather ?? 0,
				layer.maskDensity ?? 1,
				layer.maskMode ?? '',
				subUv.map((n) => Math.round(n * 64)).join(','),
				`${outW}x${outH}`,
				hasLiveRasterMask ? Date.now() : 0
			].join('|')
			const existing = this.texCache.get(cacheId)
			if (existing && existing.key === sourceKey && existing.tex) {
				return { tex: existing.tex, subUv, preBaked: true }
			}
			const canvasEl = this.buildCombinedVectorMaskCanvas(layer, subUv, outW, outH)
			const tex = this.uploadMaskCanvasTex(cacheId, sourceKey, canvasEl)
			return { tex, subUv, preBaked: true }
		}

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
				return { tex: this.liveMaskTex, subUv: [0, 0, 1, 1], preBaked: false }
			}
		}
		const maskEntry = this.getOrLoadUrlTex(`${layer.id}:mask`, layer.maskDataUrl)
		return { tex: maskEntry?.tex ?? null, subUv: [0, 0, 1, 1], preBaked: false }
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
			if (cacheId.endsWith(':src') || cacheId.endsWith(':mask') || cacheId.endsWith(':svg')) {
				const layerId = cacheId.slice(0, cacheId.lastIndexOf(':'))
				this.invalidateLayerContentCaches(layerId)
			}
			this.texLoadRevision++
			this.sceneCacheKey = ''
			this.requestRender()
		}
		img.src = dataUrl
		return entry
	}

	private getOrUploadRawLinearTex(
		layerId: string,
		assetId: string
	): { tex: WebGLTexture; width: number; height: number } | null {
		const gl = this.gl
		if (!gl) return null
		const buf = getCachedRawBuffer(assetId)
		if (!buf) return null
		const cacheKey = `${layerId}:raw`
		const existing = this.rawTexCache.get(cacheKey)
		if (
			existing &&
			existing.assetId === assetId &&
			existing.width === buf.width &&
			existing.height === buf.height
		) {
			return existing
		}
		if (existing) {
			gl.deleteTexture(existing.tex)
			this.rawTexCache.delete(cacheKey)
		}
		const maxTex = (gl.getParameter(gl.MAX_TEXTURE_SIZE) as number) || 4096
		let uploadW = buf.width
		let uploadH = buf.height
		let uploadData = buf.halfFloatRgba
		if (uploadW > maxTex || uploadH > maxTex) {
			const scale = Math.min(maxTex / uploadW, maxTex / uploadH)
			const dstW = Math.max(1, Math.floor(uploadW * scale))
			const dstH = Math.max(1, Math.floor(uploadH * scale))
			const down = new Uint16Array(dstW * dstH * 4)
			for (let y = 0; y < dstH; y++) {
				const sy = Math.min(uploadH - 1, Math.floor((y * uploadH) / dstH))
				for (let x = 0; x < dstW; x++) {
					const sx = Math.min(uploadW - 1, Math.floor((x * uploadW) / dstW))
					const si = (sy * uploadW + sx) * 4
					const di = (y * dstW + x) * 4
					down[di] = uploadData[si]!
					down[di + 1] = uploadData[si + 1]!
					down[di + 2] = uploadData[si + 2]!
					down[di + 3] = uploadData[si + 3]!
				}
			}
			uploadW = dstW
			uploadH = dstH
			uploadData = down
		}

		const tex = gl.createTexture()
		if (!tex) return null
		gl.bindTexture(gl.TEXTURE_2D, tex)
		gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0)
		gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0)
		gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4)
		gl.texImage2D(
			gl.TEXTURE_2D,
			0,
			gl.RGBA16F,
			uploadW,
			uploadH,
			0,
			gl.RGBA,
			gl.HALF_FLOAT,
			uploadData
		)
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
		const entry = { assetId, width: uploadW, height: uploadH, tex }
		this.rawTexCache.set(cacheKey, entry)
		return entry
	}

	private invalidateLayerContentCaches(layerId: string): void {
		if (!layerId) return
		this.layerContentRev.set(layerId, (this.layerContentRev.get(layerId) ?? 0) + 1)
		const cachedFilter = this.filterCache.get(layerId)
		if (cachedFilter) {
			cachedFilter.key = ''
		}
		this.layerFxState.invalidateLayer(layerId)
		this.sceneCacheKey = ''
	}

	/**
	 * Synchronously commits an already-decoded clean layer canvas (e.g. from GpuBrushEngine on
	 * pen-up) straight into texCache so liveRasterOverride -> srcDataUrl handoff never flashes
	 * stale pre-stroke pixels while waiting for async Image() PNG decoding.
	 */
	public commitLayerSource(
		layerId: string,
		srcDataUrl: string,
		sourceCanvas: HTMLCanvasElement
	): void {
		if (!layerId || !srcDataUrl) return
		const cacheId = `${layerId}:src`
		if (this.gl) {
			const gl = this.gl
			const existing = this.texCache.get(cacheId)
			const tex = existing?.tex ?? gl.createTexture()
			if (!tex) return
			gl.bindTexture(gl.TEXTURE_2D, tex)
			gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
			gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 1)
			gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, sourceCanvas)
			gl.generateMipmap(gl.TEXTURE_2D)
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
			gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0)
			this.texCache.set(cacheId, {
				key: srcDataUrl,
				tex,
				source: sourceCanvas,
				loading: false,
				hasMipmaps: true
			})
		} else {
			this.texCache.set(cacheId, {
				key: srcDataUrl,
				tex: null,
				source: sourceCanvas,
				loading: false,
				hasMipmaps: false
			})
		}
		this.invalidateLayerContentCaches(layerId)
	}

	/**
	 * Synchronously commits an already-baked impasto normal + cavity AO canvas into texCache
	 * so oil impasto volume transitions seamlessly from live stroke sheen to persistent shader sheen.
	 */
	public commitLayerNormalSource(
		layerId: string,
		normalDataUrl: string,
		normalCanvas: HTMLCanvasElement
	): void {
		if (!layerId || !normalDataUrl) return
		const cacheId = `${layerId}:norm`
		if (this.gl) {
			const gl = this.gl
			const existing = this.texCache.get(cacheId)
			const tex = existing?.tex ?? gl.createTexture()
			if (!tex) return
			gl.bindTexture(gl.TEXTURE_2D, tex)
			gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
			// Normal maps are stored linear/straight (alpha holds cavity AO), matching getOrLoadUrlTex.
			gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0)
			gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, normalCanvas)
			gl.generateMipmap(gl.TEXTURE_2D)
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
			this.texCache.set(cacheId, {
				key: normalDataUrl,
				tex,
				source: normalCanvas,
				loading: false,
				hasMipmaps: true
			})
		} else {
			this.texCache.set(cacheId, {
				key: normalDataUrl,
				tex: null,
				source: normalCanvas,
				loading: false,
				hasMipmaps: false
			})
		}
	}

	private computeLayerFrustumSubUv(
		layer: Layer,
		doc: StudioDocument
	): [number, number, number, number] | null {
		if (!this.frustumActive) return [0, 0, 1, 1]
		const [rx, ry, rw, rh] = this.fboRect
		const m = invertAffine3x3(layer, doc.width, doc.height)
		const corners: [number, number][] = [
			[rx, ry],
			[rx + rw, ry],
			[rx + rw, ry + rh],
			[rx, ry + rh]
		]
		let minU = Infinity
		let maxU = -Infinity
		let minV = Infinity
		let maxV = -Infinity
		for (const [ax, ay] of corners) {
			const u = m[0] * ax + m[3] * ay + m[6]
			const v = m[1] * ax + m[4] * ay + m[7]
			if (u < minU) minU = u
			if (u > maxU) maxU = u
			if (v < minV) minV = v
			if (v > maxV) maxV = v
		}
		if (maxU <= 0 || minU >= 1 || maxV <= 0 || minV >= 1) return null
		// Quantize outward to 1/64 buckets so smooth panning reuses cached vector textures across frames
		const padU = 2 / Math.max(32, layer.width)
		const padV = 2 / Math.max(32, layer.height)
		const q0 = Math.max(0, Math.floor((minU - padU) * 64) / 64)
		const q1 = Math.min(1, Math.ceil((maxU + padU) * 64) / 64)
		const r0 = Math.max(0, Math.floor((minV - padV) * 64) / 64)
		const r1 = Math.min(1, Math.ceil((maxV + padV) * 64) / 64)
		const uSpan = q1 - q0
		const vSpan = r1 - r0
		if (uSpan <= 1e-4 || vSpan <= 1e-4) return null
		return [q0, r0, uSpan, vSpan]
	}

	private getLayerPrimaryTex(
		layer: Layer,
		allowFrustumSubUv = true
	): {
		tex: WebGLTexture | null
		source: HTMLImageElement | HTMLCanvasElement | null
		hasMipmaps?: boolean
		isRawLinear?: boolean
		rawWidth?: number
		rawHeight?: number
		subUv?: [number, number, number, number]
		paddedLayer?: Layer
	} {
		const liveRaster = this.latestOpts.liveRasterOverride
		if (liveRaster && liveRaster.layerId === layer.id) {
			if (this.gl) {
				if (!this.liveRasterTex) {
					this.liveRasterTex = this.gl.createTexture()
					this.liveRasterW = 0
					this.liveRasterH = 0
				}
				if (this.liveRasterTex) {
					const cw = liveRaster.canvas.width
					const ch = liveRaster.canvas.height
					this.gl.bindTexture(this.gl.TEXTURE_2D, this.liveRasterTex)
					this.gl.pixelStorei(this.gl.UNPACK_FLIP_Y_WEBGL, false)
					// Always upload with UNPACK_PREMULTIPLY_ALPHA_WEBGL = 1: WebGL2 transfers
					// premultipliedAlpha: true canvas sources directly as premultiplied (and
					// un-premultiplies them to straight alpha when set to 0!), matching LAYER_FRAG.
					this.gl.pixelStorei(this.gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 1)
					if (this.liveRasterW === cw && this.liveRasterH === ch) {
						this.gl.texSubImage2D(
							this.gl.TEXTURE_2D,
							0,
							0,
							0,
							this.gl.RGBA,
							this.gl.UNSIGNED_BYTE,
							liveRaster.canvas
						)
					} else {
						this.gl.texImage2D(
							this.gl.TEXTURE_2D,
							0,
							this.gl.RGBA,
							this.gl.RGBA,
							this.gl.UNSIGNED_BYTE,
							liveRaster.canvas
						)
						this.liveRasterW = cw
						this.liveRasterH = ch
					}
					const isLivePixelArt =
						layer.pixelSampling === 'nearest'
							? true
							: layer.pixelSampling === 'smooth'
								? false
								: Boolean(
										this.latestDoc?.pixelArtMode || this.latestOpts.pixelArtMode || layer.pixelSpec
									)
					// Match commitLayerSource() mipmap filtering so thin 3D bristles never pop between
					// aliased live textures and smooth mipmapped resting textures on pointerdown/pointerup.
					const useLiveMips = !isLivePixelArt
					if (useLiveMips) {
						this.gl.generateMipmap(this.gl.TEXTURE_2D)
					}
					this.gl.texParameteri(
						this.gl.TEXTURE_2D,
						this.gl.TEXTURE_MIN_FILTER,
						useLiveMips ? this.gl.LINEAR_MIPMAP_LINEAR : this.gl.LINEAR
					)
					this.gl.texParameteri(this.gl.TEXTURE_2D, this.gl.TEXTURE_MAG_FILTER, this.gl.LINEAR)
					this.gl.texParameteri(this.gl.TEXTURE_2D, this.gl.TEXTURE_WRAP_S, this.gl.CLAMP_TO_EDGE)
					this.gl.texParameteri(this.gl.TEXTURE_2D, this.gl.TEXTURE_WRAP_T, this.gl.CLAMP_TO_EDGE)
					return { tex: this.liveRasterTex, source: liveRaster.canvas, hasMipmaps: useLiveMips }
				}
			}
			return { tex: null, source: liveRaster.canvas, hasMipmaps: false }
		}
		const activeSpanW =
			this.frustumActive && this.fboRect[2] > 0 ? this.fboRect[2] : (this.latestDoc?.width ?? 1)
		const fboScale = this.fboW > 0 && this.latestDoc ? this.fboW / Math.max(1, activeSpanW) : 1

		// M2 Editorial: Threaded Rich Story Frame (multi-column, Style Sheets & Alpha-Silhouette Text Wrap)
		if (layer.storyFrame && this.latestDoc) {
			const doc = this.latestDoc
			const story = doc.stories?.find((st) => st.id === layer.storyFrame!.storyId)
			if (!story) return { tex: null, source: null, subUv: [0, 0, 1, 1] }
			const subUv = allowFrustumSubUv
				? this.computeLayerFrustumSubUv(layer, doc)
				: ([0, 0, 1, 1] as [number, number, number, number])
			if (!subUv) return { tex: null, source: null, subUv: [0, 0, 1, 1] }
			const effScale = Math.max(Math.abs(layer.scaleX || 1), Math.abs(layer.scaleY || 1)) * fboScale
			const subW = Math.max(16, layer.width * subUv[2])
			const subH = Math.max(16, layer.height * subUv[3])
			const maxAllowedSs = Math.min(8, Math.max(0.25, 2048 / Math.max(subW, subH)))
			const ss = Math.max(0.25, Math.min(maxAllowedSs, Math.round(effScale * 4) / 4))
			const subKey =
				subUv[0] === 0 && subUv[1] === 0 && subUv[2] === 1 && subUv[3] === 1
					? 'full'
					: `${subUv[0]}:${subUv[1]}:${subUv[2]}:${subUv[3]}`
			const chainGeo = story.frameLayerIds
				.map((fid) => {
					const fl = doc.layers.find((x) => x.id === fid)
					return fl
						? `${fl.id}@${Math.round(fl.x)},${Math.round(fl.y)},${Math.round(fl.width)}x${Math.round(fl.height)}:${fl.storyFrame?.columns ?? 1},${fl.storyFrame?.gutterPx ?? 24},${fl.storyFrame?.insetTopPx ?? 14},${fl.storyFrame?.verticalAlign ?? 'top'},${fl.storyFrame?.ignoreTextWrap ? 1 : 0}`
						: ''
				})
				.join(';')
			const wrapSig = layer.storyFrame.ignoreTextWrap ? '' : computeWrapObstaclesSignature(doc)
			const storyKey = `${getObjectRefId(story)}:${getObjectRefId(doc.paragraphStyles)}:${getObjectRefId(doc.characterStyles)}:${getObjectRefId(doc.printSettings)}:${chainGeo}:${wrapSig}@${ss}:${subKey}`
			const cacheId = allowFrustumSubUv ? `${layer.id}:story` : `${layer.id}:story-full`
			const existing = this.texCache.get(cacheId)
			if (existing && existing.key === storyKey) {
				return { tex: existing.tex, source: existing.source, subUv }
			}
			const c = renderStoryFrameToCanvas(doc, layer, ss, {
				u0: subUv[0],
				v0: subUv[1],
				uSpan: subUv[2],
				vSpan: subUv[3]
			})
			const tex = this.uploadCanvasTex(cacheId, storyKey, c, false)
			return { tex, source: c, subUv }
		}

		// M2 Editorial: Non-Destructive Picture Frame (clipped shape + inner pan/scale/rotate + X placeholder)
		if (layer.frameSpec) {
			const srcEntry = layer.srcDataUrl
				? this.getOrLoadUrlTex(`${layer.id}:frame-src`, layer.srcDataUrl)
				: null
			const readySrc = srcEntry && !srcEntry.loading ? srcEntry.source : null
			if (
				readySrc &&
				layer.srcDataUrl &&
				layer.textWrap?.mode === 'alpha-silhouette' &&
				!getCachedAlphaSilhouette(layer.srcDataUrl, layer.textWrap.alphaThreshold ?? 24)
			) {
				if (
					registerAlphaSilhouetteFromSource(
						layer.srcDataUrl,
						readySrc,
						layer.textWrap.alphaThreshold ?? 24
					)
				) {
					this.texLoadRevision++
					this.sceneCacheKey = ''
					this.requestRender()
				}
			}
			const effScale = Math.max(Math.abs(layer.scaleX || 1), Math.abs(layer.scaleY || 1)) * fboScale
			const maxAllowedSs = Math.min(
				4,
				Math.max(0.25, 2048 / Math.max(16, layer.width, layer.height))
			)
			const ss = Math.max(0.25, Math.min(maxAllowedSs, Math.round(effScale * 4) / 4))
			const frameKey = `${getObjectRefId(layer.frameSpec)}:${Math.round(layer.width)}x${Math.round(layer.height)}:${readySrc ? (srcEntry?.key ?? 'img') : 'empty'}:${this.latestOpts.printPreviewMode ? 1 : 0}:${this.exportStraightAlpha ? 1 : 0}@${ss}`
			const cacheId = `${layer.id}:frame`
			const existing = this.texCache.get(cacheId)
			if (existing && existing.key === frameKey) {
				return { tex: existing.tex, source: existing.source, hasMipmaps: existing.hasMipmaps }
			}
			const c = renderPictureFrameToCanvas(
				layer.frameSpec,
				layer.width,
				layer.height,
				readySrc,
				ss,
				{
					printPreviewMode: this.latestOpts.printPreviewMode,
					exportMode: this.exportStraightAlpha
				}
			)
			const tex = this.uploadCanvasTex(cacheId, frameKey, c, true)
			return { tex, source: c, hasMipmaps: true }
		}

		// M3 Editorial: Native Editorial Table (supersampled multi-line cells, glass sheen & Swiss rules)
		if (layer.tableSpec && !this.latestOpts.outlineView) {
			const effScale = Math.max(Math.abs(layer.scaleX || 1), Math.abs(layer.scaleY || 1)) * fboScale
			const maxAllowedSs = Math.min(
				4,
				Math.max(0.25, 2048 / Math.max(16, layer.width, layer.height))
			)
			const ss = Math.max(0.25, Math.min(maxAllowedSs, Math.round(effScale * 4) / 4))
			const tableKey = `${getObjectRefId(layer.tableSpec)}:${Math.round(layer.width)}x${Math.round(layer.height)}@${ss}`
			const cacheId = `${layer.id}:table`
			const existing = this.texCache.get(cacheId)
			if (existing && existing.key === tableKey) {
				return { tex: existing.tex, source: existing.source, hasMipmaps: existing.hasMipmaps }
			}
			const c = renderTableToCanvas(layer.tableSpec, ss)
			const tex = this.uploadCanvasTex(cacheId, tableKey, c, true)
			return { tex, source: c, hasMipmaps: true }
		}

		if (layer.kind === 'text' && layer.textStyle) {
			// Rasterize text directly to exact destination FBO pixel dimensions (1:1 crisp AA even at 1600%!)
			// Pad symmetrically whenever Touch Type / Type-on-Path glyphs overflow the nominal box!
			const bleed =
				!layer.maskDataUrl && !layer.vectorMask
					? computeTextStyleGlyphBleed(layer.textStyle, layer.width, layer.height)
					: 0
			let renderLayer = layer
			if (bleed > 0) {
				const absSx = Math.max(0.01, Math.abs(layer.scaleX || 1))
				const absSy = Math.max(0.01, Math.abs(layer.scaleY || 1))
				renderLayer = {
					...layer,
					x: layer.x - bleed * absSx,
					y: layer.y - bleed * absSy,
					width: layer.width + bleed * 2,
					height: layer.height + bleed * 2
				}
			}
			const subUv =
				allowFrustumSubUv && this.latestDoc
					? this.computeLayerFrustumSubUv(renderLayer, this.latestDoc)
					: ([0, 0, 1, 1] as [number, number, number, number])
			if (!subUv) return { tex: null, source: null, subUv: [0, 0, 1, 1] }
			const effScale = Math.max(Math.abs(layer.scaleX || 1), Math.abs(layer.scaleY || 1)) * fboScale
			const subW = Math.max(16, renderLayer.width * subUv[2])
			const subH = Math.max(16, renderLayer.height * subUv[3])
			const maxAllowedSs = Math.min(16, Math.max(0.25, 2048 / Math.max(subW, subH)))
			const ss = Math.max(0.25, Math.min(maxAllowedSs, Math.round(effScale * 4) / 4))
			const subKey =
				subUv[0] === 0 && subUv[1] === 0 && subUv[2] === 1 && subUv[3] === 1
					? 'full'
					: `${subUv[0]}:${subUv[1]}:${subUv[2]}:${subUv[3]}`
			const styleKey = `${getObjectRefId(layer.textStyle)}:${bleed}:${layer.width}x${layer.height}@${ss}:${subKey}`
			const cacheId = allowFrustumSubUv ? `${layer.id}:text` : `${layer.id}:text-full`
			const existing = this.texCache.get(cacheId)
			if (existing && existing.key === styleKey) {
				return {
					tex: existing.tex,
					source: existing.source,
					subUv,
					...(bleed > 0 ? { paddedLayer: renderLayer } : {})
				}
			}
			const c = renderTextToCanvas(
				layer.textStyle,
				layer.width,
				layer.height,
				ss,
				{
					u0: subUv[0],
					v0: subUv[1],
					uSpan: subUv[2],
					vSpan: subUv[3]
				},
				bleed
			)
			const tex = this.uploadCanvasTex(cacheId, styleKey, c, false)
			return { tex, source: c, subUv, ...(bleed > 0 ? { paddedLayer: renderLayer } : {}) }
		}
		// Direct Synchronous Core Vector Engine Renderer (zero XML rebuild, zero async Image lag, crisp at 6400%!)
		const vecScene = !layer.patternSpec
			? resolveLayerVectorScene(layer, this.latestDoc?.brandKit)
			: null
		if (vecScene) {
			const bleed = !layer.maskDataUrl && !layer.vectorMask ? computeVectorSceneBleed(vecScene) : 0
			let renderLayer = layer
			let renderScene = vecScene
			if (bleed > 0) {
				const vb = vecScene.viewBox
				const bx = bleed * (layer.width / Math.max(1, vb.width))
				const by = bleed * (layer.height / Math.max(1, vb.height))
				const absSx = Math.max(0.01, Math.abs(layer.scaleX || 1))
				const absSy = Math.max(0.01, Math.abs(layer.scaleY || 1))
				renderLayer = {
					...layer,
					x: layer.x - bx * absSx,
					y: layer.y - by * absSy,
					width: layer.width + bx * 2,
					height: layer.height + by * 2
				}
				renderScene = {
					...vecScene,
					viewBox: {
						x: vb.x - bleed,
						y: vb.y - bleed,
						width: vb.width + bleed * 2,
						height: vb.height + bleed * 2
					}
				}
			}
			const subUv =
				allowFrustumSubUv && this.latestDoc
					? this.computeLayerFrustumSubUv(renderLayer, this.latestDoc)
					: ([0, 0, 1, 1] as [number, number, number, number])
			if (!subUv) return { tex: null, source: null, subUv: [0, 0, 1, 1] }
			const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1
			const targetDensity = this.exportStraightAlpha
				? fboScale
				: Math.max(fboScale, Math.min(16, this.latestCam.zoom * dpr))
			const rawW = Math.max(
				8,
				Math.round(renderLayer.width * Math.abs(renderLayer.scaleX || 1) * subUv[2] * targetDensity)
			)
			const rawH = Math.max(
				8,
				Math.round(
					renderLayer.height * Math.abs(renderLayer.scaleY || 1) * subUv[3] * targetDensity
				)
			)
			const cap = Math.min(1, 2048 / Math.max(rawW, rawH))
			const outW = Math.max(8, Math.round(rawW * cap))
			const outH = Math.max(8, Math.round(rawH * cap))
			const subKey =
				subUv[0] === 0 && subUv[1] === 0 && subUv[2] === 1 && subUv[3] === 1
					? 'full'
					: `${subUv[0]}:${subUv[1]}:${subUv[2]}:${subUv[3]}`
			const vecKey = `${getObjectRefId(vecScene)}:${bleed}:${outW}x${outH}:${subKey}`
			const cacheId = allowFrustumSubUv ? `${layer.id}:vec` : `${layer.id}:vec-full`
			const existing = this.texCache.get(cacheId)
			if (existing && existing.key === vecKey) {
				return {
					tex: existing.tex,
					source: existing.source,
					hasMipmaps: existing.hasMipmaps,
					subUv,
					...(bleed > 0 ? { paddedLayer: renderLayer } : {})
				}
			}
			const c = renderVectorSceneToCanvas(renderScene, outW, outH, {
				u0: subUv[0],
				v0: subUv[1],
				uSpan: subUv[2],
				vSpan: subUv[3]
			})
			const useMips = !this.frustumActive
			const tex = this.uploadCanvasTex(cacheId, vecKey, c, useMips)
			return {
				tex,
				source: c,
				hasMipmaps: useMips,
				subUv,
				...(bleed > 0 ? { paddedLayer: renderLayer } : {})
			}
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
			const patKey = `${getObjectRefId(spec)}:${outW}x${outH}:${tileReady ? '1' : '0'}`
			const existing = this.texCache.get(`${layer.id}:pat`)
			if (existing && existing.key === patKey) {
				return { tex: existing.tex, source: existing.source }
			}
			const c = renderPatternSpecToCanvas(spec, tileReady ? tileEntry!.source : null, outW, outH)
			const tex = this.uploadCanvasTex(`${layer.id}:pat`, patKey, c)
			return { tex, source: c }
		}
		const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1
		const vecZoomScale = this.exportStraightAlpha
			? fboScale
			: Math.max(fboScale, Math.min(4, Math.ceil(this.latestCam.zoom * dpr * 2) / 2))
		if (layer.kind === 'svg' && layer.svgMarkup) {
			const safe = sanitizeSvgMarkup(layer.svgMarkup)
			const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(safe)}`
			const rawW = Math.max(
				16,
				Math.round(layer.width * Math.abs(layer.scaleX || 1) * vecZoomScale)
			)
			const rawH = Math.max(
				16,
				Math.round(layer.height * Math.abs(layer.scaleY || 1) * vecZoomScale)
			)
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
			const rawW = Math.max(
				16,
				Math.round(layer.width * Math.abs(layer.scaleX || 1) * vecZoomScale)
			)
			const rawH = Math.max(
				16,
				Math.round(layer.height * Math.abs(layer.scaleY || 1) * vecZoomScale)
			)
			const cap = Math.min(1, 2048 / Math.max(rawW, rawH))
			svgDims = {
				width: Math.max(16, Math.round(rawW * cap)),
				height: Math.max(16, Math.round(rawH * cap))
			}
		}
		const activePins = layer.retouchPins?.filter((p) => p.enabled)
		const hasActivePins = Boolean(activePins && activePins.length > 0)

		if (layer.rawSpec?.rawAssetId) {
			const rawBuf = hasActivePins ? getCachedRawBuffer(layer.rawSpec.rawAssetId) : null
			if (hasActivePins && rawBuf) {
				const dev = this.latestOpts.rawCompareAsShot
					? {
							...DEFAULT_RAW_DEVELOP,
							temperatureK: layer.rawSpec.asShotKelvin ?? 5500,
							tint: layer.rawSpec.asShotTint ?? 0
						}
					: { ...DEFAULT_RAW_DEVELOP, ...layer.rawSpec.develop }
				const pinsSig = computeRetouchPinsSignature(layer.retouchPins)
				const pinKey = `raw:${layer.rawSpec.rawAssetId}:${JSON.stringify(dev)}:${pinsSig}`
				const cacheId = `${layer.id}:pins`
				const cached = this.texCache.get(cacheId)
				if (cached && cached.key === pinKey) {
					return {
						tex: cached.tex,
						source: cached.source,
						hasMipmaps: cached.hasMipmaps,
						isRawLinear: false
					}
				}
				// Scale pins if working RAW buffer differs from layer display dimensions
				const sx = rawBuf.width / Math.max(1, layer.width)
				const sy = rawBuf.height / Math.max(1, layer.height)
				const scaledPins =
					Math.abs(sx - 1) > 0.01 || Math.abs(sy - 1) > 0.01
						? activePins!.map((p) => ({
								...p,
								radius: p.radius * ((sx + sy) * 0.5),
								points: p.points.map((pt) => ({ x: pt.x * sx, y: pt.y * sy })),
								sourceOffset: { dx: p.sourceOffset.dx * sx, dy: p.sourceOffset.dy * sy }
							}))
						: activePins!
				const evalBuf = evaluateHalfFloatRawWithRetouchPins(
					rawBuf.halfFloatRgba,
					rawBuf.width,
					rawBuf.height,
					dev,
					scaledPins,
					layer.rawSpec.asShotKelvin ?? 5500,
					layer.rawSpec.asShotTint ?? 0
				)
				const pinCanvas = document.createElement('canvas')
				pinCanvas.width = evalBuf.width
				pinCanvas.height = evalBuf.height
				const view = new Uint8ClampedArray(
					evalBuf.data.buffer as ArrayBuffer,
					evalBuf.data.byteOffset,
					evalBuf.data.byteLength
				)
				pinCanvas
					.getContext('2d')!
					.putImageData(new ImageData(view, evalBuf.width, evalBuf.height), 0, 0)
				const tex = this.uploadCanvasTex(cacheId, pinKey, pinCanvas, true)
				return { tex, source: pinCanvas, hasMipmaps: true, isRawLinear: false }
			}

			const rawTex = this.getOrUploadRawLinearTex(layer.id, layer.rawSpec.rawAssetId)
			if (rawTex) {
				const fallbackEntry = layer.srcDataUrl
					? this.getOrLoadUrlTex(`${layer.id}:src`, layer.srcDataUrl)
					: null
				return {
					tex: rawTex.tex,
					source: fallbackEntry?.source ?? null,
					hasMipmaps: false,
					isRawLinear: true,
					rawWidth: rawTex.width,
					rawHeight: rawTex.height
				}
			}
		}
		const entry = this.getOrLoadUrlTex(`${layer.id}:src`, layer.srcDataUrl, svgDims)
		if (hasActivePins && entry && !entry.loading && entry.source) {
			const pinsSig = computeRetouchPinsSignature(layer.retouchPins)
			const pinKey = `src:${entry.key.length}:${pinsSig}`
			const cacheId = `${layer.id}:pins`
			const cached = this.texCache.get(cacheId)
			if (cached && cached.key === pinKey) {
				return { tex: cached.tex, source: cached.source, hasMipmaps: cached.hasMipmaps }
			}
			const sw =
				entry.source instanceof HTMLImageElement
					? entry.source.naturalWidth || entry.source.width
					: entry.source.width
			const sh =
				entry.source instanceof HTMLImageElement
					? entry.source.naturalHeight || entry.source.height
					: entry.source.height
			if (sw > 0 && sh > 0) {
				const tmp = document.createElement('canvas')
				tmp.width = sw
				tmp.height = sh
				const tctx = tmp.getContext('2d', { willReadFrequently: true })!
				tctx.drawImage(entry.source, 0, 0, sw, sh)
				const img = tctx.getImageData(0, 0, sw, sh)
				const evalBuf = evaluateRetouchPinsOnBuffer(
					{ width: sw, height: sh, data: new Uint8ClampedArray(img.data) },
					activePins!
				)
				const view = new Uint8ClampedArray(
					evalBuf.data.buffer as ArrayBuffer,
					evalBuf.data.byteOffset,
					evalBuf.data.byteLength
				)
				tctx.putImageData(new ImageData(view, sw, sh), 0, 0)
				const tex = this.uploadCanvasTex(cacheId, pinKey, tmp, true)
				return { tex, source: tmp, hasMipmaps: true }
			}
		}
		// Lazily extract cached RGBA alpha-silhouette scanline contour when Alpha Text Wrap is enabled
		if (
			entry &&
			!entry.loading &&
			entry.source &&
			layer.srcDataUrl &&
			layer.textWrap?.mode === 'alpha-silhouette' &&
			!getCachedAlphaSilhouette(layer.srcDataUrl, layer.textWrap.alphaThreshold ?? 24)
		) {
			if (
				registerAlphaSilhouetteFromSource(
					layer.srcDataUrl,
					entry.source,
					layer.textWrap.alphaThreshold ?? 24
				)
			) {
				this.texLoadRevision++
				this.sceneCacheKey = ''
				this.requestRender()
			}
		}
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
				if (layerPrefix !== '__master__' && !activeLayerIds.has(layerPrefix)) {
					if (entry.tex && this.gl) this.gl.deleteTexture(entry.tex)
					this.texCache.delete(key)
				}
			}
			for (const [key, entry] of this.rawTexCache.entries()) {
				const layerPrefix = key.split(':')[0] ?? ''
				if (!activeLayerIds.has(layerPrefix)) {
					if (this.gl) this.gl.deleteTexture(entry.tex)
					this.rawTexCache.delete(key)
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
			this.pruneFilterCache(activeLayerIds)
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

	/** Synchronously flushes any pending frame immediately (prevents cleared-buffer flashes after canvas resize). */
	public flushRender(): void {
		if (this.destroyed || !this.latestDoc) return
		if (this.rafId !== 0 && typeof cancelAnimationFrame !== 'undefined') {
			cancelAnimationFrame(this.rafId)
			this.rafId = 0
		}
		this.dirty = false
		this.renderNow()
	}

	private resolveEditorialRenderDoc(rawDoc: StudioDocument): StudioDocument {
		const masterEditId = this.latestOpts.editingMasterPageId
		if (masterEditId && rawDoc.masterPages) {
			const master = rawDoc.masterPages.find((m) => m.id === masterEditId)
			if (master) {
				const halfW = master.facing ? Math.round(master.width * 0.5) : master.width
				const masterAbs = master.facing
					? [
							{
								id: `${master.id}-L`,
								name: `${master.name} (Left)`,
								x: 0,
								y: 0,
								width: halfW,
								height: master.height,
								spreadId: master.id,
								pageSide: 'left' as const
							},
							{
								id: `${master.id}-R`,
								name: `${master.name} (Right)`,
								x: halfW,
								y: 0,
								width: master.width - halfW,
								height: master.height,
								spreadId: master.id,
								pageSide: 'right' as const
							}
						]
					: [
							{
								id: master.id,
								name: master.name,
								x: 0,
								y: 0,
								width: master.width,
								height: master.height,
								spreadId: master.id,
								pageSide: 'single' as const
							}
						]
				return {
					...rawDoc,
					width: master.width,
					height: master.height,
					artboards: masterAbs,
					layers: master.layers
				}
			}
		}
		let baseDoc = rawDoc
		const dm = rawDoc.dataMerge
		if (dm && dm.previewEnabled && dm.records.length > 0 && !this.exportStraightAlpha) {
			const idx = Math.max(0, Math.min(dm.records.length - 1, dm.previewRecordIndex))
			const rec = dm.records[idx]
			if (rec) {
				const dmKey = `${getObjectRefId(dm)}:${idx}`
				if (
					this.mergePreviewCache &&
					this.mergePreviewCache.sourceDoc === rawDoc &&
					this.mergePreviewCache.key === dmKey
				) {
					baseDoc = this.mergePreviewCache.resolved
				} else {
					baseDoc = buildMergedRecordPreviewDoc(rawDoc, rec, dm.imageAssets)
					this.mergePreviewCache = { sourceDoc: rawDoc, key: dmKey, resolved: baseDoc }
				}
			}
		}
		if (!baseDoc.masterPages || baseDoc.masterPages.length === 0) return baseDoc
		const masters = resolveAllDocumentMasterLayers(baseDoc)
		if (masters.behind.length === 0 && masters.above.length === 0) return baseDoc
		return {
			...baseDoc,
			layers: [...masters.behind, ...baseDoc.layers, ...masters.above]
		}
	}

	private renderNow(): void {
		const rawDoc = this.latestDoc
		if (!rawDoc) return
		const doc = this.resolveEditorialRenderDoc(rawDoc)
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
		if (!this.fboA || !this.fboB) {
			this.ensureFbos(doc.width, doc.height)
		}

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

		// Pack lights once into pre-allocated scratch buffers
		const posKind = this.scratchPosKind
		const colInt = this.scratchColInt
		const specRad = this.scratchSpecRad
		posKind.fill(0)
		colInt.fill(0)
		specRad.fill(0)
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
		const resolveBlendMode = (l: Layer): BlendMode =>
			this.latestOpts.blendPreview?.layerId === l.id
				? this.latestOpts.blendPreview.mode
				: l.blendMode
		const needsSceneDepth =
			inspectChannelIdx === 0 &&
			layerList.some((l) => l.visible && resolveBlendMode(l) === 'depth-intersect')
		const sceneDepthTex = needsSceneDepth ? this.renderWorldDepthPass(doc, true) : null
		if (needsSceneDepth) {
			gl.viewport(0, 0, this.fboW, this.fboH)
			gl.useProgram(prog)
			gl.bindVertexArray(this.emptyVao)
		}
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
		let clipBaseSubUv: [number, number, number, number] = [0, 0, 1, 1]
		const groupMap = buildGroupMap(doc.groups)
		const fboRectKey = this.frustumActive
			? `${Math.round(this.fboRect[0] * 4)},${Math.round(this.fboRect[1] * 4)},${Math.round(this.fboRect[2] * 4)},${Math.round(this.fboRect[3] * 4)}`
			: 'full'

		for (let layerIdx = 0; layerIdx < layerList.length; layerIdx++) {
			const layer = layerList[layerIdx]
			const effProps = resolveEffectiveLayerProps(layer, groupMap)
			if (!effProps.visible) continue
			if (inspectChannelIdx !== 0 && inspectSolo && layer.id !== doc.selectedLayerId) continue

			// Fast conservative frustum culling on multi-page / zoomed-in canvases: skip completely off-screen
			// layers that have no adjustment scope, no clipping dependency, and no unbounded blur/shadow FX.
			if (
				this.frustumActive &&
				!this.exportStraightAlpha &&
				layer.kind !== 'adjustment' &&
				!layer.clippedToBelow &&
				!layerList[layerIdx + 1]?.clippedToBelow &&
				!layer.effects &&
				!layerNeedsFxPipeline(layer) &&
				!(layer.filters && layer.filters.length > 0)
			) {
				const lw = Math.abs(layer.width * layer.scaleX)
				const lh = Math.abs(layer.height * layer.scaleY)
				const halfDiag = Math.hypot(lw, lh) * 0.5 + 24
				const cx = layer.x + lw * 0.5
				const cy = layer.y + lh * 0.5
				const [rx, ry, rw, rh] = this.fboRect
				if (
					cx + halfDiag < rx ||
					cx - halfDiag > rx + rw ||
					cy + halfDiag < ry ||
					cy - halfDiag > ry + rh
				) {
					continue
				}
			}

			// Full-GPU Adjustment Layer Pass: grades accumulated backdrop without overwriting clipBaseLayer
			if (layer.kind === 'adjustment') {
				const maskRes = this.resolveLayerMaskTex(layer, doc)
				const maskTex = maskRes.tex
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
				gl.uniform4f(
					uLoc('uFboRect'),
					this.fboRect[0],
					this.fboRect[1],
					this.fboRect[2],
					this.fboRect[3]
				)
				gl.uniform4f(uLoc('uLayerSubUv'), 0, 0, 1, 1)
				gl.uniform4f(
					uLoc('uMaskSubUv'),
					maskRes.subUv[0],
					maskRes.subUv[1],
					maskRes.subUv[2],
					maskRes.subUv[3]
				)
				gl.uniform4f(
					uLoc('uClipBaseSubUv'),
					clipBaseSubUv[0],
					clipBaseSubUv[1],
					clipBaseSubUv[2],
					clipBaseSubUv[3]
				)
				gl.uniform1f(uLoc('uArtboardAspect'), artboardAspect)
				gl.uniform2f(
					uLoc('uLayerTexelSize'),
					1 / Math.max(1, this.fboW),
					1 / Math.max(1, this.fboH)
				)
				gl.uniform1i(uLoc('uIsAdjustment'), 1)
				gl.uniform1i(uLoc('uIsRawLinear'), 0)
				gl.uniform1f(uLoc('uOpacity'), effProps.opacity)
				gl.uniform1i(uLoc('uBlendMode'), BLEND_MODE_INDEX[resolveBlendMode(layer)] ?? 0)
				gl.uniform1i(uLoc('uHasSceneDepth'), 0)
				gl.uniform1i(uLoc('uHasMask'), maskTex ? 1 : 0)
				const isAiMask = !maskRes.preBaked && layer.maskMode === 'ai-edit'
				gl.uniform1i(uLoc('uMaskMode'), isAiMask ? 1 : 0)
				gl.uniform1i(uLoc('uMaskInverted'), maskRes.preBaked ? 0 : layer.maskInverted ? 1 : 0)
				gl.uniform1f(
					uLoc('uMaskFeather'),
					maskRes.preBaked ? 0 : Math.max(0, Number(layer.maskFeather) || 0)
				)
				gl.uniform1f(
					uLoc('uMaskDensity'),
					maskRes.preBaked ? 1 : clampMaskDensity(layer.maskDensity)
				)
				gl.uniform1i(uLoc('uMaskDisabled'), maskRes.preBaked ? 0 : layer.maskDisabled ? 1 : 0)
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
				this.bindExtendedAdjustmentUniforms(uLoc, layer.adjustments)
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

			// Outline View (Ctrl+Y): hide filled vector/SVG layers so 120 FPS overlay draws crisp 1px skeletons
			if (
				this.latestOpts.outlineView &&
				!this.exportStraightAlpha &&
				inspectChannelIdx === 0 &&
				resolveLayerVectorScene(layer, doc.brandKit)
			) {
				continue
			}

			const primary = this.getLayerPrimaryTex(layer)
			if (!primary.tex) continue
			const layerSubUv: [number, number, number, number] = primary.subUv ?? [0, 0, 1, 1]
			if (!layer.clippedToBelow) {
				clipBaseLayer = primary.paddedLayer ?? layer
				clipBaseTex = primary.tex
				clipBaseSubUv = layerSubUv
			}
			const useClipBase = Boolean(layer.clippedToBelow && clipBaseLayer && clipBaseTex)

			const maskRes = this.resolveLayerMaskTex(layer, doc)
			const maskTex = maskRes.tex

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
			const layerAcceptsShadows =
				castShadowsEnabled &&
				layer.relight?.enabled !== false &&
				layerRelightIntensity > 0.001 &&
				Boolean(this.progShadow)
			if (layerAcceptsShadows) {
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

			const layerFiltersActive = inspectChannelIdx === 0 && hasActiveLayerFilters(layer.filters)
			const layerFxActive =
				inspectChannelIdx === 0 &&
				(layerNeedsFxPipeline(layer) || layerFiltersActive) &&
				Boolean(this.progFxBlur && this.progFxStyle)
			const isLiveRasterHere = Boolean(
				this.latestOpts.liveRasterOverride &&
				this.latestOpts.liveRasterOverride.layerId === layer.id
			)
			const isLiveMaskHere = Boolean(
				this.latestOpts.liveMaskOverride && this.latestOpts.liveMaskOverride.layerId === layer.id
			)
			const contentRev = this.layerContentRev.get(layer.id) ?? 0
			const filterCacheKey =
				layerFxActive && layerFiltersActive && !isLiveRasterHere && !isLiveMaskHere
					? [
							layer.width,
							layer.height,
							layer.x,
							layer.y,
							layer.scaleX,
							layer.scaleY,
							layer.rotation,
							contentRev,
							layer.srcDataUrl?.length ?? 0,
							layer.maskDataUrl?.length ?? 0,
							layer.maskDisabled ? 1 : 0,
							layer.maskInverted ? 1 : 0,
							layer.maskFeather ?? 0,
							layer.maskDensity ?? 1,
							layer.maskMode ?? '',
							getObjectRefId(layer.vectorMask),
							layer.vectorMaskDisabled ? 1 : 0,
							layer.vectorMaskInverted ? 1 : 0,
							layer.vectorMaskFeather ?? 0,
							getObjectRefId(layer.textStyle),
							getObjectRefId(layer.shapeSpec),
							getObjectRefId(layer.vectorScene),
							getObjectRefId(layer.patternSpec),
							getObjectRefId(layer.adjustments),
							getObjectRefId(layer.filters),
							getObjectRefId(layer.perception),
							layer.rawSpec?.rawAssetId ?? '',
							getObjectRefId(layer.rawSpec?.develop),
							this.latestOpts.rawCompareAsShot ? 1 : 0,
							layerRelightActive ? getObjectRefId(relight) : 0,
							layerRelightActive ? getObjectRefId(layer.relight) : 0,
							dfx.parallaxEnabled ? `${dfx.parallaxX}:${dfx.parallaxY}:${dfx.parallaxStrength}` : 0,
							useClipBase ? (clipBaseLayer?.id ?? '') : '',
							hasShadowMap ? 1 : 0,
							!this.exportStraightAlpha &&
							!layer.maskDisabled &&
							(layer.maskMode === 'ai-edit' ||
								(Boolean(this.latestOpts.maskRubylithOverlay) && layer.id === doc.selectedLayerId))
								? 1
								: 0,
							this.texLoadRevision,
							this.fboW,
							this.fboH,
							fboRectKey
						].join('|')
					: ''
			const filterCacheEntry = filterCacheKey ? this.filterCache.get(layer.id) : undefined
			const filterCacheHit =
				Boolean(filterCacheEntry) &&
				filterCacheEntry!.key === filterCacheKey &&
				filterCacheEntry!.w === this.fboW &&
				filterCacheEntry!.h === this.fboH

			if (layerFxActive && filterCacheHit && this.fboFxSrc && this.fboFxAlt && this.fboFxBlur) {
				this.ensureFxFbos()
				filterCacheEntry!.tick = ++this.filterCacheTick
				gl.bindFramebuffer(gl.READ_FRAMEBUFFER, filterCacheEntry!.fbo.fbo)
				gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.fboFxSrc.fbo)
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
				const hasLiveEdit = isLiveRasterHere || isLiveMaskHere
				const sdfCacheKey = [
					layer.width,
					layer.height,
					layer.x,
					layer.y,
					layer.scaleX,
					layer.scaleY,
					layer.rotation,
					contentRev,
					layer.srcDataUrl?.length ?? 0,
					layer.maskDataUrl?.length ?? 0,
					layer.maskDisabled ? 1 : 0,
					getObjectRefId(layer.vectorMask),
					layer.vectorMaskDisabled ? 1 : 0,
					layer.vectorMaskInverted ? 1 : 0,
					layer.vectorMaskFeather ?? 0,
					getObjectRefId(layer.textStyle),
					getObjectRefId(layer.shapeSpec),
					getObjectRefId(layer.vectorScene),
					getObjectRefId(layer.tableSpec),
					getObjectRefId(layer.patternSpec),
					layer.effects?.blurRadius ?? 0,
					getObjectRefId(layer.filters),
					this.fboW,
					this.fboH,
					fboRectKey,
					hasLiveEdit ? this.layerFxState.bumpDirtyTick() : 0
				].join('|')
				const effBlend = resolveBlendMode(layer)
				const fxRes = runLayerFxStack({
					gl,
					state: this.layerFxState,
					emptyVao: this.emptyVao!,
					linkProgram: (v, f) => this.linkProgram(v, f),
					getUniformLoc: (p, n) => this.getUniformLoc(p, n),
					runBlur: (s, d, r) => this.runFxBlurPass(s, d, r, doc.width),
					doc,
					layer,
					effBlend,
					effOpacity: effProps.opacity,
					fboW: this.fboW,
					fboH: this.fboH,
					fboRect: this.fboRect,
					useFloatFbo: this.useFloatFbo,
					sdfCacheKey,
					normalTex: normEntry?.tex ?? null,
					fxSrc: this.fboFxSrc,
					fxBlur: this.fboFxBlur,
					readBuf,
					writeBuf
				})
				readBuf = fxRes.readBuf
				writeBuf = fxRes.writeBuf
				gl.useProgram(prog)
				gl.bindVertexArray(this.emptyVao)
				continue
			}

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
				primary.isRawLinear && primary.rawWidth
					? primary.rawWidth
					: primary.source instanceof HTMLImageElement
						? primary.source.naturalWidth || layer.width
						: primary.source?.width || layer.width
			const priH =
				primary.isRawLinear && primary.rawHeight
					? primary.rawHeight
					: primary.source instanceof HTMLImageElement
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
			const lightLayerMask = this.scratchLightMask
			for (let li = 0; li < 6; li++) {
				if (li < enabledLights.length) {
					const aff = enabledLights[li].affectedLayerIds
					lightLayerMask[li] = !aff || aff.length === 0 || aff.includes(layer.id) ? 1 : 0
				} else {
					lightLayerMask[li] = 0
				}
			}

			gl.uniform2f(uLoc('uArtboardSize'), doc.width, doc.height)
			gl.uniform4f(
				uLoc('uFboRect'),
				this.fboRect[0],
				this.fboRect[1],
				this.fboRect[2],
				this.fboRect[3]
			)
			gl.uniform4f(uLoc('uLayerSubUv'), layerSubUv[0], layerSubUv[1], layerSubUv[2], layerSubUv[3])
			gl.uniform4f(
				uLoc('uMaskSubUv'),
				maskRes.subUv[0],
				maskRes.subUv[1],
				maskRes.subUv[2],
				maskRes.subUv[3]
			)
			gl.uniform4f(
				uLoc('uClipBaseSubUv'),
				clipBaseSubUv[0],
				clipBaseSubUv[1],
				clipBaseSubUv[2],
				clipBaseSubUv[3]
			)
			gl.uniform1f(uLoc('uArtboardAspect'), artboardAspect)
			gl.uniformMatrix3fv(
				uLoc('uLayerMatInv'),
				false,
				invertAffine3x3(primary.paddedLayer ?? layer, doc.width, doc.height)
			)
			gl.uniformMatrix2fv(
				uLoc('uNormalRotMat'),
				false,
				computeNormalRotMat2(layer.scaleX, layer.scaleY, layer.rotation)
			)
			gl.uniform1i(uLoc('uIsAdjustment'), 0)
			if (primary.isRawLinear && layer.rawSpec) {
				const bypassCompare = Boolean(this.latestOpts.rawCompareAsShot) && !this.exportStraightAlpha
				const dev = bypassCompare
					? {
							...DEFAULT_RAW_DEVELOP,
							temperatureK: layer.rawSpec.asShotKelvin ?? 5500,
							tint: layer.rawSpec.asShotTint ?? 0,
							highlightRecovery: 0.25,
							highlightRolloff: 0.15,
							profile: 'camera-standard' as const
						}
					: { ...DEFAULT_RAW_DEVELOP, ...layer.rawSpec.develop }
				const [wbR, wbG, wbB] = computeRawWbGain(
					dev.temperatureK,
					dev.tint,
					layer.rawSpec.asShotKelvin ?? 5500,
					layer.rawSpec.asShotTint ?? 0
				)
				const cal = computeRawCalibrationMatrix(dev.calibration)
				const hsl = packRawHslUniformArray(dev.hsl)
				gl.uniform1i(uLoc('uIsRawLinear'), 1)
				gl.uniform3f(uLoc('uRawWbGain'), wbR, wbG, wbB)
				gl.uniform4f(
					uLoc('uRawToneA'),
					dev.exposureEv,
					dev.contrast,
					dev.highlights,
					dev.shadowLift
				)
				gl.uniform4f(
					uLoc('uRawToneB'),
					dev.whites,
					dev.blacks,
					dev.highlightRecovery,
					dev.highlightRolloff
				)
				gl.uniform4f(
					uLoc('uRawPresence'),
					dev.dehaze,
					dev.vibrance,
					dev.saturation,
					dev.profileStrength
				)
				gl.uniform1i(uLoc('uRawProfile'), RAW_PROFILE_INDEX[dev.profile] ?? 0)
				gl.uniform1f(uLoc('uRawMonoFilterRad'), ((dev.monoFilterHue ?? 40) * Math.PI) / 180)
				gl.uniform4f(
					uLoc('uRawOptics'),
					dev.lensDistortion,
					dev.caRedCyan,
					dev.caBlueYellow,
					dev.lensVignette
				)
				gl.uniform4f(
					uLoc('uRawDetail'),
					dev.chromaDenoise,
					dev.lumaDenoise,
					dev.sharpen,
					dev.sharpenMask
				)
				gl.uniformMatrix3fv(uLoc('uRawCalibMat'), false, cal.mat3)
				gl.uniform1i(uLoc('uRawHslActive'), hsl.active ? 1 : 0)
				if (hsl.active) {
					gl.uniform3fv(uLoc('uRawHsl'), hsl.data)
				}
			} else {
				gl.uniform1i(uLoc('uIsRawLinear'), 0)
			}
			const effBlend = resolveBlendMode(layer)
			gl.activeTexture(gl.TEXTURE15)
			gl.bindTexture(gl.TEXTURE_2D, sceneDepthTex ?? texToDraw)
			gl.uniform1i(uLoc('uSceneDepthTex'), 15)
			gl.uniform1i(uLoc('uHasSceneDepth'), sceneDepthTex && effBlend === 'depth-intersect' ? 1 : 0)
			gl.uniform1f(uLoc('uOpacity'), layerFxActive ? 1 : effProps.opacity)
			gl.uniform1i(uLoc('uBlendMode'), layerFxActive ? 0 : (BLEND_MODE_INDEX[effBlend] ?? 0))
			gl.uniform1i(uLoc('uHasMask'), maskTex ? 1 : 0)
			const isAiMask = !maskRes.preBaked && layer.maskMode === 'ai-edit'
			gl.uniform1i(uLoc('uMaskMode'), isAiMask ? 1 : 0)
			gl.uniform1i(uLoc('uMaskInverted'), maskRes.preBaked ? 0 : layer.maskInverted ? 1 : 0)
			gl.uniform1f(
				uLoc('uMaskFeather'),
				maskRes.preBaked ? 0 : Math.max(0, Number(layer.maskFeather) || 0)
			)
			gl.uniform1f(uLoc('uMaskDensity'), maskRes.preBaked ? 1 : clampMaskDensity(layer.maskDensity))
			gl.uniform1i(uLoc('uMaskDisabled'), maskRes.preBaked ? 0 : layer.maskDisabled ? 1 : 0)
			const showRubylith =
				inspectChannelIdx === 0 &&
				!this.exportStraightAlpha &&
				Boolean(maskTex) &&
				(maskRes.preBaked || !layer.maskDisabled) &&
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
			this.bindExtendedAdjustmentUniforms(uLoc, layer.adjustments)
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

			const isLiveRasterThisLayer = Boolean(
				this.latestOpts.liveRasterOverride &&
				this.latestOpts.liveRasterOverride.layerId === layer.id
			)
			const hasImpastoSheen =
				!layerRelightActive &&
				!isLiveRasterThisLayer &&
				Boolean(layer.impastoHeightDataUrl) &&
				Boolean(normEntry?.tex)
			gl.uniform1f(uLoc('uRelightEnabled'), layerRelightActive ? 1 : 0)
			gl.uniform1i(uLoc('uHasImpastoSheen'), hasImpastoSheen ? 1 : 0)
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

			if (layerFxActive && this.progFxStyle && this.fboFxSrc && this.fboFxAlt && this.fboFxBlur) {
				const fboScale = this.fboW / Math.max(1, this.frustumActive ? this.fboRect[2] : doc.width)

				// 0. Non-destructive GPU Filter Stack (ping-pong fboFxSrc <-> fboFxAlt)
				if (layerFiltersActive && layer.filters && layer.filters.length > 0) {
					let curSrc = this.fboFxSrc
					let curDst = this.fboFxAlt
					const layerMatInv = invertAffine3x3(layer, doc.width, doc.height)
					const parallaxShiftPx: [number, number] = dfx.parallaxEnabled
						? [
								dfx.parallaxX * dfx.parallaxStrength * (1 - layer.zDepth),
								dfx.parallaxY * dfx.parallaxStrength * (1 - layer.zDepth)
							]
						: [0, 0]
					const nt = layer.perception.normalTransform
					const dt = layer.perception.depthTransform
					const normalUvXform: [number, number, number, number] = [
						nt?.offsetX ?? 0,
						nt?.offsetY ?? 0,
						nt?.scaleX ?? 1,
						nt?.scaleY ?? 1
					]
					const depthUvXform: [number, number, number, number] = [
						dt?.offsetX ?? 0,
						dt?.offsetY ?? 0,
						dt?.scaleX ?? 1,
						dt?.scaleY ?? 1
					]
					for (const flt of layer.filters) {
						const ran = runSingleGpuFilter(
							{
								gl,
								emptyVao: this.emptyVao,
								programs: this.filterProgs,
								linkProgram: (v, f) => this.linkProgram(v, f),
								getUniformLoc: (p, n) => this.getUniformLoc(p, n),
								runBlur: (s, d, r) => this.runFxBlurPass(s, d, r, doc.width),
								width: this.fboW,
								height: this.fboH,
								fboScale,
								normalTex: normEntry?.tex ?? null,
								depthTex: depthEntry?.tex ?? null,
								artboardSize: [doc.width, doc.height],
								parallaxShiftPx,
								layerMatInv,
								normalUvXform,
								depthUvXform
							},
							flt,
							curSrc,
							curDst,
							this.fboFxBlur
						)
						if (ran) {
							const swap = curSrc
							curSrc = curDst
							curDst = swap
						}
					}
					if (curSrc !== this.fboFxSrc) {
						gl.bindFramebuffer(gl.READ_FRAMEBUFFER, curSrc.fbo)
						gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.fboFxSrc.fbo)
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
					if (filterCacheKey) {
						const cacheFbo = this.getOrAllocFilterCacheFbo(layer.id, this.fboW, this.fboH)
						if (cacheFbo) {
							gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.fboFxSrc.fbo)
							gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, cacheFbo.fbo)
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
							this.filterCache.set(layer.id, {
								key: filterCacheKey,
								fbo: cacheFbo,
								w: this.fboW,
								h: this.fboH,
								tick: ++this.filterCacheTick
							})
						}
					}
				}

				// 1–4. Execute complete Layer Styles Studio stack (JFA SDF + 10 PS styles + Fill Opacity)
				const hasLiveEdit = isLiveRasterHere || isLiveMaskHere
				const sdfCacheKey = [
					layer.width,
					layer.height,
					layer.x,
					layer.y,
					layer.scaleX,
					layer.scaleY,
					layer.rotation,
					contentRev,
					layer.srcDataUrl?.length ?? 0,
					layer.maskDataUrl?.length ?? 0,
					layer.maskDisabled ? 1 : 0,
					getObjectRefId(layer.vectorMask),
					layer.vectorMaskDisabled ? 1 : 0,
					layer.vectorMaskInverted ? 1 : 0,
					layer.vectorMaskFeather ?? 0,
					getObjectRefId(layer.textStyle),
					getObjectRefId(layer.shapeSpec),
					getObjectRefId(layer.vectorScene),
					getObjectRefId(layer.tableSpec),
					getObjectRefId(layer.patternSpec),
					layer.effects?.blurRadius ?? 0,
					layerFiltersActive ? getObjectRefId(layer.filters) : 0,
					this.fboW,
					this.fboH,
					fboRectKey,
					hasLiveEdit ? this.layerFxState.bumpDirtyTick() : 0
				].join('|')
				const fxRes = runLayerFxStack({
					gl,
					state: this.layerFxState,
					emptyVao: this.emptyVao!,
					linkProgram: (v, f) => this.linkProgram(v, f),
					getUniformLoc: (p, n) => this.getUniformLoc(p, n),
					runBlur: (s, d, r) => this.runFxBlurPass(s, d, r, doc.width),
					doc,
					layer,
					effBlend,
					effOpacity: effProps.opacity,
					fboW: this.fboW,
					fboH: this.fboH,
					fboRect: this.fboRect,
					useFloatFbo: this.useFloatFbo,
					sdfCacheKey,
					normalTex: normEntry?.tex ?? null,
					fxSrc: this.fboFxSrc,
					fxBlur: this.fboFxBlur,
					readBuf,
					writeBuf
				})
				readBuf = fxRes.readBuf
				writeBuf = fxRes.writeBuf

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

	private renderWorldDepthPass(
		doc: StudioDocument,
		excludeDepthIntersect = false
	): WebGLTexture | null {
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
			if (excludeDepthIntersect) {
				const effMode =
					this.latestOpts.blendPreview?.layerId === layer.id
						? this.latestOpts.blendPreview.mode
						: layer.blendMode
				if (effMode === 'depth-intersect') continue
			}
			const primary = this.getLayerPrimaryTex(layer)
			if (!primary.tex) continue
			const wdMaskRes = this.resolveLayerMaskTex(layer, doc)
			const maskTex = wdMaskRes.tex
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
			gl.uniform4f(
				wLoc('uFboRect'),
				this.fboRect[0],
				this.fboRect[1],
				this.fboRect[2],
				this.fboRect[3]
			)
			const wdSub = primary.subUv ?? [0, 0, 1, 1]
			gl.uniform4f(wLoc('uLayerSubUv'), wdSub[0], wdSub[1], wdSub[2], wdSub[3])
			gl.uniform4f(
				wLoc('uMaskSubUv'),
				wdMaskRes.subUv[0],
				wdMaskRes.subUv[1],
				wdMaskRes.subUv[2],
				wdMaskRes.subUv[3]
			)
			gl.uniformMatrix3fv(
				wLoc('uLayerMatInv'),
				false,
				invertAffine3x3(primary.paddedLayer ?? layer, doc.width, doc.height)
			)
			gl.uniform1f(wLoc('uOpacity'), layer.opacity)
			gl.uniform1i(wLoc('uHasMask'), maskTex ? 1 : 0)
			gl.uniform1i(wLoc('uMaskMode'), !wdMaskRes.preBaked && layer.maskMode === 'ai-edit' ? 1 : 0)
			gl.uniform1i(wLoc('uMaskInverted'), wdMaskRes.preBaked ? 0 : layer.maskInverted ? 1 : 0)
			gl.uniform1f(
				wLoc('uMaskDensity'),
				wdMaskRes.preBaked ? 1 : clampMaskDensity(layer.maskDensity)
			)
			gl.uniform1i(wLoc('uMaskDisabled'), wdMaskRes.preBaked ? 0 : layer.maskDisabled ? 1 : 0)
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

		const dprNow = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1
		const effZoomNow = this.latestCam.zoom * dprNow
		const isPixelPreview = Boolean(
			doc.pixelArtMode || this.latestOpts.pixelArtMode || this.latestOpts.pixelPreview
		)
		const wrapIdxNow =
			this.latestOpts.wrapMode === 'grid'
				? 1
				: this.latestOpts.wrapMode === 'brick-row'
					? 2
					: this.latestOpts.wrapMode === 'brick-col'
						? 3
						: 0
		const ps = doc.printSettings
		const maxBleedMm =
			ps && hasNonZeroInsets(ps.bleedMm)
				? Math.max(ps.bleedMm.top, ps.bleedMm.bottom, ps.bleedMm.inside, ps.bleedMm.outside)
				: 0
		const bleedPadPx =
			!this.exportStraightAlpha && maxBleedMm > 0
				? Math.ceil(mmToPx(maxBleedMm, safeDocDpi(doc.dpi)))
				: 0
		const hasExplicitArtboards =
			!this.exportStraightAlpha &&
			Boolean(
				doc.artboards &&
				(doc.artboards.length > 1 ||
					(doc.artboards.length === 1 &&
						(doc.artboards[0]!.x !== 0 || doc.artboards[0]!.y !== 0 || bleedPadPx > 0)))
			)
		const displayQuality = this.latestOpts.displayQuality ?? 'high'
		const qualityScale =
			displayQuality === 'fast' ? 0.55 : displayQuality === 'typical' ? 0.85 : 1.0
		const qualityCap = displayQuality === 'fast' ? 1024 : displayQuality === 'typical' ? 2048 : 4096
		const hwMaxNow = Math.min(8192, (gl.getParameter(gl.MAX_TEXTURE_SIZE) as number) || 4096)
		const unionBounds =
			hasExplicitArtboards && doc.artboards ? computeArtboardsUnionBounds(doc.artboards) : null
		const staticMaxDim = unionBounds
			? Math.max(unionBounds.width + bleedPadPx * 2, unionBounds.height + bleedPadPx * 2)
			: Math.max(doc.width + bleedPadPx * 2, doc.height + bleedPadPx * 2)
		const staticFboScale = Math.min(1, Math.min(qualityCap, hwMaxNow) / Math.max(1, staticMaxDim))

		const hasCrispLayer = doc.layers.some((l) => isLayerCrispVectorOrText(l))
		const needsFrustumForClarity =
			hasExplicitArtboards ||
			effZoomNow * qualityScale > staticFboScale * 1.02 ||
			(hasCrispLayer && effZoomNow > 1.05)
		const useFrustum =
			!this.exportStraightAlpha &&
			!isPixelPreview &&
			!this.latestOpts.outlineView &&
			channelIdx === 0 &&
			wrapIdxNow === 0 &&
			needsFrustumForClarity &&
			this.canvas.width > 32 &&
			this.canvas.height > 32

		if (useFrustum) {
			// Window FBO to visible screen frustum + 32px screen bleed so multi-page publications and
			// high-DPI artwork render at crisp 1:1 physical pixels without multi-page FBO downsampling.
			const padPx = 32
			const reqW = Math.max(32, Math.round((this.canvas.width + padPx * 2) * qualityScale))
			const reqH = Math.max(32, Math.round((this.canvas.height + padPx * 2) * qualityScale))
			this.ensureFbos(reqW, reqH, qualityCap)
			const panX = this.latestCam.panX * dprNow
			const panY = this.latestCam.panY * dprNow
			const minX = (-padPx - panX) / effZoomNow
			const minY = (-padPx - panY) / effZoomNow
			const spanW = (this.canvas.width + padPx * 2) / effZoomNow
			const spanH = (this.canvas.height + padPx * 2) / effZoomNow
			this.fboRect = [minX, minY, spanW, spanH]
			this.frustumActive = true
		} else if (hasExplicitArtboards && unionBounds) {
			const pad = bleedPadPx
			this.ensureFbos(unionBounds.width + pad * 2, unionBounds.height + pad * 2, qualityCap)
			this.fboRect = [
				unionBounds.minX - pad,
				unionBounds.minY - pad,
				unionBounds.width + pad * 2,
				unionBounds.height + pad * 2
			]
			this.frustumActive = true
		} else if (bleedPadPx > 0) {
			this.ensureFbos(doc.width + bleedPadPx * 2, doc.height + bleedPadPx * 2, qualityCap)
			this.fboRect = [
				-bleedPadPx,
				-bleedPadPx,
				doc.width + bleedPadPx * 2,
				doc.height + bleedPadPx * 2
			]
			this.frustumActive = true
		} else {
			this.ensureFbos(doc.width, doc.height, qualityCap)
			this.fboRect = [0, 0, doc.width, doc.height]
			this.frustumActive = false
		}

		const compareUnlit = Boolean(this.latestOpts.compareUnlit) && channelIdx === 0
		const wipeActive = !compareUnlit && this.latestOpts.wipeEnabled && channelIdx === 0
		const hasLiveOverride = Boolean(
			this.latestOpts.liveMaskOverride || this.latestOpts.liveRasterOverride
		)
		const hasSvgLayer = hasCrispLayer
		const vecZoomTier = hasSvgLayer ? Math.min(16, Math.ceil(effZoomNow * 2) / 2) : 0
		const fboRectKey = this.frustumActive
			? `${Math.round(this.fboRect[0] * 4)},${Math.round(this.fboRect[1] * 4)},${Math.round(this.fboRect[2] * 4)},${Math.round(this.fboRect[3] * 4)}`
			: 'full'
		const nextSceneKey =
			!this.exportStraightAlpha && !hasLiveOverride
				? [
						doc.id,
						doc.width,
						doc.height,
						doc.backgroundColor,
						doc.selectedLayerId ?? '',
						isPixelPreview ? 1 : 0,
						this.latestOpts.outlineView ? 1 : 0,
						vecZoomTier,
						fboRectKey,
						this.fboW,
						this.fboH,
						displayQuality,
						this.texLoadRevision,
						channelIdx,
						compareUnlit ? 1 : 0,
						wipeActive ? `${this.latestOpts.wipeX}:${this.latestOpts.wipeMode ?? ''}` : 0,
						getObjectRefId(doc.layers),
						getObjectRefId(doc.groups),
						getObjectRefId(doc.artboards),
						getObjectRefId(doc.masterPages),
						getObjectRefId(doc.printSettings),
						getObjectRefId(doc.stories),
						getObjectRefId(doc.paragraphStyles),
						getObjectRefId(doc.characterStyles),
						getObjectRefId(doc.relight),
						getObjectRefId(doc.depthFx),
						getObjectRefId(doc.postFx),
						getObjectRefId(doc.globalLight),
						getObjectRefId(this.latestOpts.historyPrevLayers),
						this.latestOpts.printPreviewMode ? 1 : 0,
						this.latestOpts.editingMasterPageId ?? '',
						(this.latestOpts.inspectSoloSelected ?? true) ? 1 : 0,
						this.latestOpts.depthColormap ?? '',
						this.latestOpts.normalDiagOverlay ? 1 : 0,
						this.latestOpts.inspectOverlayOpacity ?? 1,
						this.latestOpts.maskRubylithOverlay ? 1 : 0,
						this.latestOpts.showZebras ? 1 : 0,
						this.latestOpts.visualizeSpots?.enabled
							? `sv:${this.latestOpts.visualizeSpots.threshold.toFixed(3)}`
							: 'sv:0',
						this.latestOpts.rawCompareAsShot ? 1 : 0,
						this.latestOpts.pixelArtMode ? 1 : 0,
						this.latestOpts.blendPreview
							? `${this.latestOpts.blendPreview.layerId}:${this.latestOpts.blendPreview.mode}`
							: ''
					].join('|')
				: ''

		const sceneCacheHit = Boolean(nextSceneKey && nextSceneKey === this.sceneCacheKey)
		if (!sceneCacheHit) {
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
			gl.uniform4f(
				pLoc('uFboRect'),
				this.fboRect[0],
				this.fboRect[1],
				this.fboRect[2],
				this.fboRect[3]
			)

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
				const dm = this.scratchDepthMatInv
				dm[0] = 1 / Math.max(1, doc.width)
				dm[1] = 0
				dm[2] = 0
				dm[3] = 0
				dm[4] = 1 / Math.max(1, doc.height)
				dm[5] = 0
				dm[6] = 0
				dm[7] = 0
				dm[8] = 1
				gl.uniformMatrix3fv(pLoc('uDepthLayerMatInv'), false, dm)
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
			const spotViz = this.latestOpts.visualizeSpots
			gl.uniform2f(
				pLoc('uSpotViz'),
				Boolean(spotViz?.enabled) && channelIdx === 0 && !this.exportStraightAlpha ? 1 : 0,
				spotViz?.threshold ?? 0.35
			)

			const cmykCfg = doc.printSettings?.cmykSoftProof
			const cmykProfile =
				cmykCfg && cmykCfg.enabled && cmykCfg.profile !== 'none' ? cmykCfg.profile : null
			const cmykMode =
				!cmykProfile || this.exportStraightAlpha || channelIdx !== 0
					? 0
					: cmykCfg?.showTacHeatmap
						? 3
						: cmykCfg?.showGamutWarning
							? 2
							: 1
			const cmykLutTex =
				cmykProfile && cmykMode > 0
					? this.getOrUploadCmykLutTex(
							cmykProfile,
							cmykMode === 2 ? false : Boolean(cmykCfg?.simulatePaperWhite)
						)
					: this.dummyTex3D
			gl.activeTexture(gl.TEXTURE3)
			gl.bindTexture(gl.TEXTURE_3D, cmykLutTex)
			gl.uniform1i(pLoc('uCmykLut'), 3)
			gl.uniform1i(pLoc('uCmykMode'), cmykMode)
			gl.uniform1f(pLoc('uTacLimitPct'), cmykCfg?.tacLimitPct ?? 300)

			gl.drawArrays(gl.TRIANGLES, 0, 6)
			this.postOutMipDirty = true
			this.postOutHasMipmaps = false
			this.sceneCacheKey = this.exportStraightAlpha ? '' : nextSceneKey
		}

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
		const isDocPixelArt = Boolean(
			doc.pixelArtMode || this.latestOpts.pixelArtMode || this.latestOpts.pixelPreview
		)
		const needsMipMin =
			!isDocPixelArt &&
			!this.frustumActive &&
			effZoom * (doc.width / Math.max(1, this.fboW)) < 0.999 &&
			channelIdx !== 5
		if (needsMipMin) {
			if (this.postOutMipDirty || !this.postOutHasMipmaps) {
				gl.generateMipmap(gl.TEXTURE_2D)
				this.postOutMipDirty = false
				this.postOutHasMipmaps = true
			}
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
		gl.uniform4f(
			prLoc('uFboRect'),
			this.fboRect[0],
			this.fboRect[1],
			this.fboRect[2],
			this.fboRect[3]
		)
		gl.uniform2f(prLoc('uPanPx'), this.latestCam.panX * dpr, this.latestCam.panY * dpr)
		gl.uniform1f(prLoc('uZoom'), effZoom)
		gl.uniform1f(prLoc('uDpr'), dpr)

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
		const pickVisibleArtboards = (all: NonNullable<StudioDocument['artboards']>) => {
			if (all.length <= 32) return all
			const vpCx = (this.canvas.width * 0.5 - this.latestCam.panX * dpr) / Math.max(0.01, effZoom)
			const vpCy = (this.canvas.height * 0.5 - this.latestCam.panY * dpr) / Math.max(0.01, effZoom)
			return [...all]
				.sort((a, b) => {
					const da = Math.hypot(a.x + a.width * 0.5 - vpCx, a.y + a.height * 0.5 - vpCy)
					const db = Math.hypot(b.x + b.width * 0.5 - vpCx, b.y + b.height * 0.5 - vpCy)
					return da - db
				})
				.slice(0, 32)
		}
		const absList =
			doc.artboards && doc.artboards.length > 0
				? pickVisibleArtboards(doc.artboards)
				: bleedPadPx > 0
					? [{ id: 'ab-primary', name: doc.name, x: 0, y: 0, width: doc.width, height: doc.height }]
					: null
		const useRects = Boolean(
			absList &&
			(absList.length > 1 || absList[0]!.x !== 0 || absList[0]!.y !== 0 || bleedPadPx > 0)
		)
		gl.uniform1i(prLoc('uArtboardCount'), absList ? absList.length : 1)
		gl.uniform1i(prLoc('uUseArtboardRects'), useRects ? 1 : 0)
		gl.uniform1i(prLoc('uPrintPreviewMode'), this.latestOpts.printPreviewMode ? 1 : 0)
		gl.uniform1f(prLoc('uBleedPadPx'), bleedPadPx)
		if (absList && useRects) {
			const abData = new Float32Array(128)
			for (let i = 0; i < absList.length; i++) {
				const ab = absList[i]!
				abData[i * 4] = ab.x
				abData[i * 4 + 1] = ab.y
				abData[i * 4 + 2] = ab.width
				abData[i * 4 + 3] = ab.height
			}
			gl.uniform4fv(prLoc('uArtboards[0]'), abData)

			// Detect flush facing-page spines for tactile gutter crease shading
			const spines: Array<[number, number, number]> = []
			for (let i = 0; i < absList.length; i++) {
				const left = absList[i]!
				if (left.pageSide !== 'left') continue
				const right = absList.find(
					(r) =>
						r.pageSide === 'right' &&
						r.spreadId === left.spreadId &&
						Math.abs(left.x + left.width - r.x) <= 2
				)
				if (right && spines.length < 16) {
					spines.push([
						right.x,
						Math.min(left.y, right.y),
						Math.max(left.y + left.height, right.y + right.height)
					])
				}
			}
			gl.uniform1i(prLoc('uFacingSpineCount'), spines.length)
			if (spines.length > 0) {
				const spData = new Float32Array(64)
				for (let i = 0; i < spines.length; i++) {
					spData[i * 4] = spines[i]![0]
					spData[i * 4 + 1] = spines[i]![1]
					spData[i * 4 + 2] = spines[i]![2]
					spData[i * 4 + 3] = 0
				}
				gl.uniform4fv(prLoc('uFacingSpines[0]'), spData)
			}
		} else {
			gl.uniform1i(prLoc('uFacingSpineCount'), 0)
		}

		gl.drawArrays(gl.TRIANGLES, 0, 6)
	}

	private resolveLayerMaskSource(layer: Layer): HTMLImageElement | HTMLCanvasElement | null {
		if (layer.vectorMask && !layer.vectorMaskDisabled) {
			return this.buildCombinedVectorMaskCanvas(
				layer,
				[0, 0, 1, 1],
				Math.max(16, Math.min(2048, Math.round(layer.width))),
				Math.max(16, Math.min(2048, Math.round(layer.height)))
			)
		}
		const live = this.latestOpts.liveMaskOverride
		if (live && live.layerId === layer.id) return live.canvas
		return this.getOrLoadUrlTex(`${layer.id}:mask`, layer.maskDataUrl)?.source ?? null
	}

	private getCanvas2DHost(): Canvas2DFallbackHost {
		return {
			canvas: this.canvas,
			latestCam: this.latestCam,
			latestOpts: this.latestOpts,
			masked2dCache: this.masked2dCache,
			getLayerPrimarySource: (layer) => this.getLayerPrimaryTex(layer, false).source,
			getLayerPrimaryDrawInfo: (layer) => {
				const primary = this.getLayerPrimaryTex(layer, false)
				return { source: primary.source, drawLayer: primary.paddedLayer ?? layer }
			},
			getUrlSource: (cacheId, url) => this.getOrLoadUrlTex(cacheId, url)?.source ?? null,
			resolveLayerMaskSource: (layer) => this.resolveLayerMaskSource(layer)
		}
	}

	private getInspectHost(): CompositorInspectHost {
		return {
			canvas: this.canvas,
			gl: this.gl,
			ctx2d: this.ctx2d,
			fboPostOut: this.fboPostOut,
			fboW: this.fboW,
			fboH: this.fboH,
			liveMaskOverride: this.latestOpts.liveMaskOverride,
			getLayerPrimarySource: (layer) => this.getLayerPrimaryTex(layer, false).source,
			getLayerPrimaryDrawInfo: (layer) => {
				const primary = this.getLayerPrimaryTex(layer, false)
				return { source: primary.source, drawLayer: primary.paddedLayer ?? layer }
			},
			getUrlSource: (cacheId, url) => this.getOrLoadUrlTex(cacheId, url)?.source ?? null,
			resolveLayerMaskSource: (layer) => this.resolveLayerMaskSource(layer),
			renderNow: () => this.renderNow()
		}
	}

	private renderCanvas2D(doc: StudioDocument): void {
		if (!this.ctx2d) return
		renderDocumentCanvas2D(this.ctx2d, this.getCanvas2DHost(), doc)
	}

	public inspectPixelAt(
		doc: StudioDocument,
		channel: ViewChannel,
		artX: number,
		artY: number,
		soloSelected = true
	): InspectPixelSample | null {
		return inspectDocumentPixelAt(this.getInspectHost(), doc, channel, artX, artY, soloSelected)
	}

	public getPerceptionDimensions(
		doc: StudioDocument,
		layerId: string | null,
		channel: ViewChannel
	): PerceptionDimInfo | null {
		return getDocumentPerceptionDimensions(this.getInspectHost(), doc, layerId, channel)
	}

	public hitTestLayerAt(doc: StudioDocument, artX: number, artY: number): Layer | null {
		return hitTestDocumentLayerAt(this.getInspectHost(), doc, artX, artY)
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
		return sampleCompositorPixelHex(this.getInspectHost(), screenX, screenY)
	}

	public sampleWorldDepth(doc: StudioDocument, artX: number, artY: number): number | null {
		return sampleDocumentWorldDepth(this.getInspectHost(), doc, artX, artY)
	}

	public sampleCompositeRgba(maxDim = 160): Uint8ClampedArray | null {
		return sampleCompositorCompositeRgba(this.getInspectHost(), maxDim)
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
			renderExportCanvas2D(ctx, this.getCanvas2DHost(), doc, transparentBg)
		}

		return new Promise((resolve, reject) => {
			canvas.toBlob(
				(b) => (b ? resolve(b) : reject(new Error('Failed to encode exported image'))),
				format,
				quality
			)
		})
	}

	/**
	 * Renders a composite slice (`current-and-below` or `all` visible layers) directly into an
	 * offscreen Canvas at native document resolution without PNG blob encode/decode overhead.
	 * Powers zero-lag non-destructive blank-layer retouching and live Clone/Heal ghost cursor overlays.
	 */
	public async renderCompositeSliceToCanvas(
		rawDoc: StudioDocument,
		mode: 'current-and-below' | 'all',
		activeLayerId: string | null,
		opts?: { excludeActiveLayer?: boolean; maxEdge?: number }
	): Promise<HTMLCanvasElement> {
		let layers = rawDoc.layers.filter((l) => !l.isAiGuide)
		if (mode === 'current-and-below' && activeLayerId) {
			const idx = layers.findIndex((l) => l.id === activeLayerId)
			if (idx >= 0) {
				layers = layers.slice(0, opts?.excludeActiveLayer ? idx : idx + 1)
			}
		}
		const sliceDoc: StudioDocument = { ...rawDoc, layers }
		const outW = rawDoc.width
		const outH = rawDoc.height
		const scale =
			opts?.maxEdge && Math.max(outW, outH) > opts.maxEdge ? opts.maxEdge / Math.max(outW, outH) : 1
		const targetW = Math.max(1, Math.round(outW * scale))
		const targetH = Math.max(1, Math.round(outH * scale))

		const canvas = document.createElement('canvas')
		canvas.width = targetW
		canvas.height = targetH
		const ctx = canvas.getContext('2d')!

		if (this.gl && this.progLayer && this.progPost && this.progPresent) {
			const prevDoc = this.latestDoc
			const prevOpts = this.latestOpts
			this.latestDoc = sliceDoc
			this.latestOpts = {
				...prevOpts,
				channel: 'composite',
				wipeEnabled: false,
				maskRubylithOverlay: false,
				showZebras: false,
				visualizeSpots: undefined
			}
			this.fboCapOverride = Math.max(targetW, targetH)
			this.exportStraightAlpha = true
			let w = 0
			let h = 0
			let raw: Uint8Array | null = null
			try {
				await this.waitForPendingAssets(sliceDoc)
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
			if (raw && w > 0 && h > 0) {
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
				if (sliceDoc.backgroundColor !== 'transparent') {
					ctx.fillStyle = sliceDoc.backgroundColor
					ctx.fillRect(0, 0, targetW, targetH)
				}
				ctx.drawImage(tmp, 0, 0, targetW, targetH)
				return canvas
			}
		}

		await this.waitForPendingAssets(sliceDoc)
		if (scale < 1) {
			const full = document.createElement('canvas')
			full.width = outW
			full.height = outH
			renderExportCanvas2D(full.getContext('2d')!, this.getCanvas2DHost(), sliceDoc, false)
			ctx.drawImage(full, 0, 0, targetW, targetH)
		} else {
			renderExportCanvas2D(ctx, this.getCanvas2DHost(), sliceDoc, false)
		}
		return canvas
	}

	/** Renders a single layer (with its live GPU filter stack applied) to a PNG data URL for 1-click Bake. */
	public async renderSingleLayerWithFiltersDataUrl(
		doc: StudioDocument,
		layerId: string
	): Promise<string | null> {
		const target = doc.layers.find((l) => l.id === layerId)
		if (!target) return null
		const isolatedDoc: StudioDocument = {
			...doc,
			backgroundColor: 'transparent',
			relight: { ...doc.relight, enabled: false },
			depthFx: { ...doc.depthFx, dofEnabled: false, fogEnabled: false, parallaxEnabled: false },
			postFx: {
				filmGrain: 0,
				chromaticAberration: 0,
				halftone: 0,
				halftoneScale: 8,
				risograph: 0,
				paperEmboss: 0,
				bloom: 0
			},
			layers: [
				{
					...target,
					visible: true,
					opacity: 1,
					blendMode: 'normal',
					clippedToBelow: false,
					groupId: undefined
				}
			]
		}
		const blob = await this.exportCompositedBlob(isolatedDoc, 'image/png', 1, false)
		return new Promise((resolve, reject) => {
			const reader = new FileReader()
			reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null)
			reader.onerror = () => reject(new Error('Failed to encode baked layer'))
			reader.readAsDataURL(blob)
		})
	}

	public dispose(): void {
		this.destroyed = true
		this.unsubscribeRawCache?.()
		this.unsubscribeRawCache = null
		cancelAnimationFrame(this.rafId)
		this.canvas.removeEventListener('webglcontextlost', this.handleContextLost)
		this.canvas.removeEventListener('webglcontextrestored', this.handleContextRestored)
		if (this.gl) {
			const gl = this.gl
			for (const entry of this.texCache.values()) {
				if (entry.tex) gl.deleteTexture(entry.tex)
			}
			for (const entry of this.rawTexCache.values()) {
				gl.deleteTexture(entry.tex)
			}
			for (const entry of this.curveLutCache.values()) {
				gl.deleteTexture(entry.tex)
			}
			for (const tex of this.cmykLutTexCache.values()) {
				gl.deleteTexture(tex)
			}
			if (this.dummyTex3D) {
				gl.deleteTexture(this.dummyTex3D)
				this.dummyTex3D = null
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
				this.fboFxAlt,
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
			this.clearFilterCache(gl)
			disposeFilterPrograms(gl, this.filterProgs)
			this.layerFxState.dispose(gl)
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
		this.rawTexCache.clear()
		this.curveLutCache.clear()
		this.cmykLutTexCache.clear()
		this.filterCache.clear()
		this.masked2dCache.clear()
		this.uniformCache.clear()
	}
}
