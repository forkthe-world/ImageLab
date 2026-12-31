// Shared WebGL2 Filter Stack Executor & Live Gallery Preview Engine
// -----------------------------------------------------------------
// Description: Lazily compiles and dispatches all 45 GPU filters in ping-pong FBO passes.
// Shared 1:1 by ImageLabCompositor (main viewport + export) and FilterGalleryDialog (live preview).

import { BLEND_MODE_INDEX } from '../blendModes'
import { readFilterColor, readFilterNum } from '../filterCatalog'
import type { LayerFilterNode } from '../types'
import {
	FILTER_DISTORT_FRAG,
	FILTER_GEO3D_FRAG,
	FILTER_OPTICS_FRAG,
	FILTER_STYLIZE_FRAG
} from './filterShaders'
import { FULLSCREEN_VERT, FX_BLUR_FRAG } from './shaders'

export interface GpuFbo {
	fbo: WebGLFramebuffer
	tex: WebGLTexture
}

export interface GpuFilterPrograms {
	optics: WebGLProgram | null
	distort: WebGLProgram | null
	stylize: WebGLProgram | null
	geo3d: WebGLProgram | null
	blur: WebGLProgram | null
}

const FILTER_BLEND_INDEX = BLEND_MODE_INDEX

function hexToRgb01(hex: string): [number, number, number] {
	const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim())
	if (!m) return [0.77, 0.41, 0.12]
	const v = parseInt(m[1]!, 16)
	return [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255]
}

export function createEmptyFilterPrograms(): GpuFilterPrograms {
	return { optics: null, distort: null, stylize: null, geo3d: null, blur: null }
}

export function disposeFilterPrograms(
	gl: WebGL2RenderingContext | null,
	progs: GpuFilterPrograms
): void {
	if (!gl) return
	if (progs.optics) gl.deleteProgram(progs.optics)
	if (progs.distort) gl.deleteProgram(progs.distort)
	if (progs.stylize) gl.deleteProgram(progs.stylize)
	if (progs.geo3d) gl.deleteProgram(progs.geo3d)
	if (progs.blur) gl.deleteProgram(progs.blur)
	progs.optics = null
	progs.distort = null
	progs.stylize = null
	progs.geo3d = null
	progs.blur = null
}

export interface GpuFilterDispatchCtx {
	gl: WebGL2RenderingContext
	emptyVao: WebGLVertexArrayObject | null
	programs: GpuFilterPrograms
	linkProgram: (vertSrc: string, fragSrc: string) => WebGLProgram | null
	getUniformLoc: (prog: WebGLProgram, name: string) => WebGLUniformLocation | null
	runBlur: (src: GpuFbo, dst: GpuFbo, radiusPx: number) => void
	width: number
	height: number
	fboScale: number
	normalTex?: WebGLTexture | null
	depthTex?: WebGLTexture | null
	artboardSize?: [number, number]
	parallaxShiftPx?: [number, number]
	layerMatInv?: Float32Array
	normalUvXform?: [number, number, number, number]
	depthUvXform?: [number, number, number, number]
}

const IDENTITY_MAT3 = new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1])

function ensureProg(
	ctx: GpuFilterDispatchCtx,
	kind: 'optics' | 'distort' | 'stylize' | 'geo3d'
): WebGLProgram | null {
	if (ctx.programs[kind]) return ctx.programs[kind]
	const frag =
		kind === 'optics'
			? FILTER_OPTICS_FRAG
			: kind === 'distort'
				? FILTER_DISTORT_FRAG
				: kind === 'stylize'
					? FILTER_STYLIZE_FRAG
					: FILTER_GEO3D_FRAG
	const compiled = ctx.linkProgram(FULLSCREEN_VERT, frag)
	ctx.programs[kind] = compiled
	return compiled
}

/**
 * Executes one LayerFilterNode from `src` into `dst` using `aux` for optional Gaussian pre-blur.
 * Returns `true` if `dst` was written with the filtered result (false if bypassed).
 */
export function runSingleGpuFilter(
	ctx: GpuFilterDispatchCtx,
	filter: LayerFilterNode,
	src: GpuFbo,
	dst: GpuFbo,
	aux: GpuFbo
): boolean {
	if (!filter.enabled || filter.opacity <= 0.001) return false
	const { gl, width, height, fboScale } = ctx
	const blendIdx = FILTER_BLEND_INDEX[filter.blendMode] ?? 0
	const opacity = Math.max(0, Math.min(1, filter.opacity))
	const deg2rad = Math.PI / 180

	const bindCommon = (prog: WebGLProgram, mode: number, auxTex?: WebGLTexture) => {
		gl.viewport(0, 0, width, height)
		gl.useProgram(prog)
		gl.bindVertexArray(ctx.emptyVao)
		gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fbo)
		gl.activeTexture(gl.TEXTURE0)
		gl.bindTexture(gl.TEXTURE_2D, src.tex)
		const loc = (n: string) => ctx.getUniformLoc(prog, n)
		gl.uniform1i(loc('uSrcTex'), 0)
		if (auxTex) {
			gl.activeTexture(gl.TEXTURE1)
			gl.bindTexture(gl.TEXTURE_2D, auxTex)
			gl.uniform1i(loc('uAuxTex'), 1)
		}
		gl.uniform2f(loc('uResolution'), width, height)
		gl.uniform1i(loc('uMode'), mode)
		gl.uniform1f(loc('uOpacity'), opacity)
		gl.uniform1i(loc('uBlendMode'), blendIdx)
		return loc
	}

	switch (filter.type) {
		// --- 1. BLUR & OPTICS ---
		case 'gaussian-blur': {
			const radius = readFilterNum(filter, 'radius', 12)
			if (radius <= 0.1) return false
			ctx.runBlur(src, aux, radius)
			const prog = ensureProg(ctx, 'optics')
			if (!prog) return false
			bindCommon(prog, 8, aux.tex)
			gl.drawArrays(gl.TRIANGLES, 0, 6)
			return true
		}
		case 'motion-blur': {
			const prog = ensureProg(ctx, 'optics')
			if (!prog) return false
			const loc = bindCommon(prog, 0, src.tex)
			gl.uniform4f(
				loc('uP0'),
				readFilterNum(filter, 'distance', 22) * fboScale,
				readFilterNum(filter, 'angle', 0) * deg2rad,
				0,
				0
			)
			gl.uniform4f(loc('uP1'), 0, 0, 0, 0)
			gl.drawArrays(gl.TRIANGLES, 0, 6)
			return true
		}
		case 'radial-blur': {
			const prog = ensureProg(ctx, 'optics')
			if (!prog) return false
			const loc = bindCommon(prog, 1, src.tex)
			gl.uniform4f(
				loc('uP0'),
				readFilterNum(filter, 'mode', 0),
				readFilterNum(filter, 'amount', 0.28),
				readFilterNum(filter, 'centerX', 0.5),
				readFilterNum(filter, 'centerY', 0.5)
			)
			gl.uniform4f(loc('uP1'), 0, 0, 0, 0)
			gl.drawArrays(gl.TRIANGLES, 0, 6)
			return true
		}
		case 'tilt-shift': {
			const blurPx = readFilterNum(filter, 'blur', 16) * fboScale
			if (blurPx > 2.0) {
				ctx.runBlur(src, aux, Math.max(1.5, blurPx * 0.2))
			}
			const prog = ensureProg(ctx, 'optics')
			if (!prog) return false
			const loc = bindCommon(prog, 2, blurPx > 2.0 ? aux.tex : src.tex)
			gl.uniform4f(
				loc('uP0'),
				blurPx,
				readFilterNum(filter, 'focusY', 0.5),
				readFilterNum(filter, 'band', 0.22),
				readFilterNum(filter, 'angle', 0) * deg2rad
			)
			gl.uniform4f(loc('uP1'), readFilterNum(filter, 'bokehBoost', 0.3), 0, 0, 0)
			gl.drawArrays(gl.TRIANGLES, 0, 6)
			return true
		}
		case 'bilateral-blur': {
			const prog = ensureProg(ctx, 'optics')
			if (!prog) return false
			const loc = bindCommon(prog, 3, src.tex)
			gl.uniform4f(
				loc('uP0'),
				readFilterNum(filter, 'radius', 7) * fboScale,
				readFilterNum(filter, 'threshold', 0.14),
				0,
				0
			)
			gl.uniform4f(loc('uP1'), 0, 0, 0, 0)
			gl.drawArrays(gl.TRIANGLES, 0, 6)
			return true
		}
		case 'halation': {
			const spread = readFilterNum(filter, 'spread', 18)
			ctx.runBlur(src, aux, spread)
			const prog = ensureProg(ctx, 'optics')
			if (!prog) return false
			const loc = bindCommon(prog, 7, aux.tex)
			const [cr, cg, cb] = hexToRgb01(readFilterColor(filter, 'color', '#e85d22'))
			gl.uniform4f(
				loc('uP0'),
				readFilterNum(filter, 'intensity', 0.72),
				readFilterNum(filter, 'threshold', 0.72),
				spread * fboScale,
				readFilterNum(filter, 'streak', 0.45)
			)
			gl.uniform4f(loc('uP1'), 0, 0, 0, 0)
			gl.uniform3f(loc('uColor0'), cr, cg, cb)
			gl.drawArrays(gl.TRIANGLES, 0, 6)
			return true
		}
		case 'orton-glow': {
			const radius = readFilterNum(filter, 'radius', 18)
			ctx.runBlur(src, aux, radius)
			const prog = ensureProg(ctx, 'optics')
			if (!prog) return false
			const loc = bindCommon(prog, 9, aux.tex)
			gl.uniform4f(
				loc('uP0'),
				readFilterNum(filter, 'amount', 0.58),
				readFilterNum(filter, 'contrast', 0.35),
				readFilterNum(filter, 'warmth', 0.15),
				0
			)
			gl.uniform4f(loc('uP1'), 0, 0, 0, 0)
			gl.drawArrays(gl.TRIANGLES, 0, 6)
			return true
		}
		case 'starburst': {
			// Scaled highlight pre-blur keeps long diffraction spikes continuous without dotted beading
			const lenPx = readFilterNum(filter, 'length', 64) * fboScale
			ctx.runBlur(src, aux, Math.max(3.2, lenPx * 0.065))
			const prog = ensureProg(ctx, 'optics')
			if (!prog) return false
			const loc = bindCommon(prog, 10, aux.tex)
			gl.uniform4f(
				loc('uP0'),
				readFilterNum(filter, 'points', 6),
				readFilterNum(filter, 'threshold', 0.65),
				readFilterNum(filter, 'intensity', 1.15),
				lenPx
			)
			gl.uniform4f(
				loc('uP1'),
				readFilterNum(filter, 'angle', 18) * deg2rad,
				readFilterNum(filter, 'dispersion', 0.45),
				0,
				0
			)
			gl.drawArrays(gl.TRIANGLES, 0, 6)
			return true
		}
		case 'spectral-smear': {
			const glow = readFilterNum(filter, 'glow', 0.42)
			if (glow > 0.01) {
				ctx.runBlur(src, aux, Math.max(4, 18 * fboScale))
			}
			const prog = ensureProg(ctx, 'optics')
			if (!prog) return false
			const loc = bindCommon(prog, 12, glow > 0.01 ? aux.tex : src.tex)
			gl.uniform4f(
				loc('uP0'),
				readFilterNum(filter, 'mode', 1),
				readFilterNum(filter, 'amount', 0.58),
				readFilterNum(filter, 'dispersion', 0.78),
				readFilterNum(filter, 'echoes', 0.35)
			)
			gl.uniform4f(
				loc('uP1'),
				glow,
				readFilterNum(filter, 'angle', -32) * deg2rad,
				readFilterNum(filter, 'threshold', 0.38),
				0
			)
			gl.uniform4f(
				loc('uP2'),
				readFilterNum(filter, 'centerX', 0.5),
				readFilterNum(filter, 'centerY', 0.5),
				0,
				0
			)
			gl.drawArrays(gl.TRIANGLES, 0, 6)
			return true
		}
		case 'polygon-bokeh': {
			const radius = readFilterNum(filter, 'radius', 16) * fboScale
			if (radius > 0.35) {
				ctx.runBlur(src, aux, Math.max(2.0, radius * 0.24))
			}
			const prog = ensureProg(ctx, 'optics')
			if (!prog) return false
			const loc = bindCommon(prog, 13, radius > 0.35 ? aux.tex : src.tex)
			gl.uniform4f(
				loc('uP0'),
				radius,
				readFilterNum(filter, 'blades', 6),
				readFilterNum(filter, 'highlightBoost', 1.25),
				readFilterNum(filter, 'threshold', 0.58)
			)
			gl.uniform4f(
				loc('uP1'),
				readFilterNum(filter, 'dispersion', 0.38),
				readFilterNum(filter, 'rotation', 0) * deg2rad,
				0,
				0
			)
			gl.uniform4f(loc('uP2'), 0, 0, 0, 0)
			gl.drawArrays(gl.TRIANGLES, 0, 6)
			return true
		}

		// --- 2. SHARPEN & DETAIL ---
		case 'unsharp-mask': {
			ctx.runBlur(src, aux, readFilterNum(filter, 'radius', 2.5))
			const prog = ensureProg(ctx, 'optics')
			if (!prog) return false
			const loc = bindCommon(prog, 4, aux.tex)
			gl.uniform4f(
				loc('uP0'),
				readFilterNum(filter, 'amount', 1.15),
				readFilterNum(filter, 'threshold', 0.02),
				0,
				0
			)
			gl.uniform4f(loc('uP1'), 0, 0, 0, 0)
			gl.drawArrays(gl.TRIANGLES, 0, 6)
			return true
		}
		case 'high-pass': {
			ctx.runBlur(src, aux, readFilterNum(filter, 'radius', 4.5))
			const prog = ensureProg(ctx, 'optics')
			if (!prog) return false
			const loc = bindCommon(prog, 5, aux.tex)
			gl.uniform4f(loc('uP0'), readFilterNum(filter, 'contrast', 1.2), 0, 0, 0)
			gl.uniform4f(loc('uP1'), 0, 0, 0, 0)
			gl.drawArrays(gl.TRIANGLES, 0, 6)
			return true
		}
		case 'clarity': {
			ctx.runBlur(src, aux, readFilterNum(filter, 'radius', 16))
			const prog = ensureProg(ctx, 'optics')
			if (!prog) return false
			const loc = bindCommon(prog, 6, aux.tex)
			gl.uniform4f(loc('uP0'), readFilterNum(filter, 'strength', 0.65), 0, 0, 0)
			gl.uniform4f(loc('uP1'), 0, 0, 0, 0)
			gl.drawArrays(gl.TRIANGLES, 0, 6)
			return true
		}
		case 'detail-enhance': {
			const scale = readFilterNum(filter, 'scale', 1)
			ctx.runBlur(src, aux, 10 * scale * fboScale)
			const prog = ensureProg(ctx, 'optics')
			if (!prog) return false
			const loc = bindCommon(prog, 11, aux.tex)
			gl.uniform4f(
				loc('uP0'),
				readFilterNum(filter, 'fine', 0.65),
				readFilterNum(filter, 'medium', 0.45),
				readFilterNum(filter, 'haloGuard', 0.5),
				scale * Math.max(0.5, fboScale)
			)
			gl.uniform4f(loc('uP1'), 0, 0, 0, 0)
			gl.drawArrays(gl.TRIANGLES, 0, 6)
			return true
		}

		// --- 3. DISTORT & REFRACT ---
		case 'fluted-glass': {
			const prog = ensureProg(ctx, 'distort')
			if (!prog) return false
			const loc = bindCommon(prog, 0)
			gl.uniform4f(
				loc('uP0'),
				readFilterNum(filter, 'style', 0),
				readFilterNum(filter, 'scale', 26),
				readFilterNum(filter, 'refraction', 0.45),
				readFilterNum(filter, 'dispersion', 0.35)
			)
			gl.uniform4f(
				loc('uP1'),
				readFilterNum(filter, 'angle', 0) * deg2rad,
				readFilterNum(filter, 'frost', 0),
				0,
				0
			)
			gl.drawArrays(gl.TRIANGLES, 0, 6)
			return true
		}
		case 'twirl': {
			const prog = ensureProg(ctx, 'distort')
			if (!prog) return false
			const loc = bindCommon(prog, 1)
			gl.uniform4f(
				loc('uP0'),
				readFilterNum(filter, 'angle', 120) * deg2rad,
				readFilterNum(filter, 'radius', 0.55),
				readFilterNum(filter, 'centerX', 0.5),
				readFilterNum(filter, 'centerY', 0.5)
			)
			gl.uniform4f(loc('uP1'), 0, 0, 0, 0)
			gl.drawArrays(gl.TRIANGLES, 0, 6)
			return true
		}
		case 'pinch': {
			const prog = ensureProg(ctx, 'distort')
			if (!prog) return false
			const loc = bindCommon(prog, 2)
			gl.uniform4f(
				loc('uP0'),
				readFilterNum(filter, 'amount', 0.42),
				readFilterNum(filter, 'radius', 0.55),
				readFilterNum(filter, 'centerX', 0.5),
				readFilterNum(filter, 'centerY', 0.5)
			)
			gl.uniform4f(loc('uP1'), 0, 0, 0, 0)
			gl.drawArrays(gl.TRIANGLES, 0, 6)
			return true
		}
		case 'ripple': {
			const prog = ensureProg(ctx, 'distort')
			if (!prog) return false
			const loc = bindCommon(prog, 3)
			gl.uniform4f(
				loc('uP0'),
				readFilterNum(filter, 'amplitude', 10) * fboScale,
				readFilterNum(filter, 'frequency', 8),
				readFilterNum(filter, 'phase', 0) * deg2rad,
				readFilterNum(filter, 'angle', 25) * deg2rad
			)
			gl.uniform4f(loc('uP1'), 0, 0, 0, 0)
			gl.drawArrays(gl.TRIANGLES, 0, 6)
			return true
		}
		case 'kaleidoscope': {
			const prog = ensureProg(ctx, 'distort')
			if (!prog) return false
			const loc = bindCommon(prog, 4)
			gl.uniform4f(
				loc('uP0'),
				readFilterNum(filter, 'segments', 6),
				readFilterNum(filter, 'rotation', 0) * deg2rad,
				readFilterNum(filter, 'zoom', 1),
				readFilterNum(filter, 'centerX', 0.5)
			)
			gl.uniform4f(loc('uP1'), readFilterNum(filter, 'centerY', 0.5), 0, 0, 0)
			gl.drawArrays(gl.TRIANGLES, 0, 6)
			return true
		}
		case 'polar': {
			const prog = ensureProg(ctx, 'distort')
			if (!prog) return false
			const loc = bindCommon(prog, 5)
			gl.uniform4f(
				loc('uP0'),
				readFilterNum(filter, 'mode', 0),
				readFilterNum(filter, 'rotation', 0) * deg2rad,
				0,
				0
			)
			gl.uniform4f(loc('uP1'), 0, 0, 0, 0)
			gl.drawArrays(gl.TRIANGLES, 0, 6)
			return true
		}
		case 'glitch': {
			const prog = ensureProg(ctx, 'distort')
			if (!prog) return false
			const loc = bindCommon(prog, 6)
			gl.uniform4f(
				loc('uP0'),
				readFilterNum(filter, 'amount', 0.42),
				readFilterNum(filter, 'rgbSplit', 8) * fboScale,
				readFilterNum(filter, 'slices', 18),
				readFilterNum(filter, 'scanlines', 0.25)
			)
			gl.uniform4f(
				loc('uP1'),
				readFilterNum(filter, 'seed', 17),
				readFilterNum(filter, 'curvature', 0.08),
				readFilterNum(filter, 'scale', 2) * Math.max(0.5, fboScale),
				0
			)
			gl.drawArrays(gl.TRIANGLES, 0, 6)
			return true
		}
		case 'fisheye': {
			const prog = ensureProg(ctx, 'distort')
			if (!prog) return false
			const loc = bindCommon(prog, 7)
			gl.uniform4f(
				loc('uP0'),
				readFilterNum(filter, 'strength', 0.55),
				readFilterNum(filter, 'zoom', 1),
				readFilterNum(filter, 'caShift', 0.15),
				0
			)
			gl.uniform4f(loc('uP1'), 0, 0, 0, 0)
			gl.drawArrays(gl.TRIANGLES, 0, 6)
			return true
		}
		case 'crt-monitor': {
			const prog = ensureProg(ctx, 'distort')
			if (!prog) return false
			const loc = bindCommon(prog, 8)
			gl.uniform4f(
				loc('uP0'),
				readFilterNum(filter, 'scanlines', 0.55),
				readFilterNum(filter, 'maskStyle', 0),
				readFilterNum(filter, 'curvature', 0.16),
				readFilterNum(filter, 'bloom', 0.32)
			)
			gl.uniform4f(
				loc('uP1'),
				readFilterNum(filter, 'maskStrength', 0.4),
				readFilterNum(filter, 'vignette', 0.38),
				readFilterNum(filter, 'scale', 2.5) * Math.max(0.5, fboScale),
				0
			)
			gl.drawArrays(gl.TRIANGLES, 0, 6)
			return true
		}
		case 'prism-glass': {
			const prog = ensureProg(ctx, 'distort')
			if (!prog) return false
			const loc = bindCommon(prog, 9)
			gl.uniform4f(
				loc('uP0'),
				readFilterNum(filter, 'mode', 2),
				readFilterNum(filter, 'scale', 6),
				readFilterNum(filter, 'refraction', 0.62),
				readFilterNum(filter, 'dispersion', 0.55)
			)
			gl.uniform4f(
				loc('uP1'),
				readFilterNum(filter, 'ghosts', 0.38),
				readFilterNum(filter, 'edgeGlint', 0.55),
				readFilterNum(filter, 'angle', 0) * deg2rad,
				readFilterNum(filter, 'twist', 0.45)
			)
			gl.uniform4f(
				loc('uP2'),
				readFilterNum(filter, 'centerX', 0.5),
				readFilterNum(filter, 'centerY', 0.5),
				0,
				0
			)
			gl.drawArrays(gl.TRIANGLES, 0, 6)
			return true
		}

		// --- 4. STYLIZE & ARTISTIC + 5. FILM ---
		case 'kuwahara': {
			const prog = ensureProg(ctx, 'stylize')
			if (!prog) return false
			const loc = bindCommon(prog, 0, src.tex)
			gl.uniform4f(
				loc('uP0'),
				readFilterNum(filter, 'radius', 5),
				readFilterNum(filter, 'sharpness', 6),
				readFilterNum(filter, 'saturation', 1.15),
				readFilterNum(filter, 'impasto', 0.2)
			)
			gl.uniform4f(
				loc('uP1'),
				readFilterNum(filter, 'canvasTooth', 0.12),
				readFilterNum(filter, 'scale', 1.2) * Math.max(0.5, fboScale),
				0,
				0
			)
			gl.drawArrays(gl.TRIANGLES, 0, 6)
			return true
		}
		case 'halftone': {
			const prog = ensureProg(ctx, 'stylize')
			if (!prog) return false
			const loc = bindCommon(prog, 1, src.tex)
			const [pR, pG, pB] = hexToRgb01(readFilterColor(filter, 'paperColor', '#f6f2ea'))
			gl.uniform4f(
				loc('uP0'),
				readFilterNum(filter, 'mode', 0),
				readFilterNum(filter, 'dotSize', 8) * fboScale,
				readFilterNum(filter, 'angle', 15) * deg2rad,
				readFilterNum(filter, 'contrast', 1.1)
			)
			gl.uniform4f(loc('uP1'), readFilterNum(filter, 'dotShape', 0), 0, 0, 0)
			gl.uniform3f(loc('uColor0'), pR, pG, pB)
			gl.drawArrays(gl.TRIANGLES, 0, 6)
			return true
		}
		case 'risograph': {
			const prog = ensureProg(ctx, 'stylize')
			if (!prog) return false
			const loc = bindCommon(prog, 2, src.tex)
			const [aR, aG, aB] = hexToRgb01(readFilterColor(filter, 'inkA', '#221b16'))
			const [bR, bG, bB] = hexToRgb01(readFilterColor(filter, 'inkB', '#c4681e'))
			const [pR, pG, pB] = hexToRgb01(readFilterColor(filter, 'paper', '#f4efe6'))
			gl.uniform4f(
				loc('uP0'),
				readFilterNum(filter, 'misalign', 3.5) * fboScale,
				readFilterNum(filter, 'grain', 0.45),
				readFilterNum(filter, 'scale', 1.8) * Math.max(0.5, fboScale),
				0
			)
			gl.uniform4f(loc('uP1'), 0, 0, 0, 0)
			gl.uniform3f(loc('uColor0'), aR, aG, aB)
			gl.uniform3f(loc('uColor1'), bR, bG, bB)
			gl.uniform3f(loc('uColor2'), pR, pG, pB)
			gl.drawArrays(gl.TRIANGLES, 0, 6)
			return true
		}
		case 'mosaic': {
			const prog = ensureProg(ctx, 'stylize')
			if (!prog) return false
			const loc = bindCommon(prog, 3, src.tex)
			gl.uniform4f(
				loc('uP0'),
				readFilterNum(filter, 'style', 0),
				readFilterNum(filter, 'cellSize', 8) * fboScale,
				readFilterNum(filter, 'edgeDarken', 0),
				readFilterNum(filter, 'palette', 0)
			)
			gl.uniform4f(
				loc('uP1'),
				readFilterNum(filter, 'colorSteps', 8),
				readFilterNum(filter, 'dither', 0.35),
				readFilterNum(filter, 'sampling', 0),
				readFilterNum(filter, 'crispness', 0.15)
			)
			gl.drawArrays(gl.TRIANGLES, 0, 6)
			return true
		}
		case 'ink-sketch': {
			ctx.runBlur(src, aux, readFilterNum(filter, 'radius', 2.2) * 1.8)
			const prog = ensureProg(ctx, 'stylize')
			if (!prog) return false
			const loc = bindCommon(prog, 4, aux.tex)
			const [iR, iG, iB] = hexToRgb01(readFilterColor(filter, 'inkColor', '#221b16'))
			const [pR, pG, pB] = hexToRgb01(readFilterColor(filter, 'paperColor', '#f7f2e8'))
			gl.uniform4f(
				loc('uP0'),
				readFilterNum(filter, 'threshold', 0.12),
				readFilterNum(filter, 'detail', 2.2),
				readFilterNum(filter, 'paperMix', 0.18),
				readFilterNum(filter, 'hatching', 0.35)
			)
			gl.uniform4f(
				loc('uP1'),
				readFilterNum(filter, 'hatchAngle', 45) * deg2rad,
				readFilterNum(filter, 'hatchScale', 1.5) * Math.max(0.5, fboScale),
				0,
				0
			)
			gl.uniform3f(loc('uColor0'), iR, iG, iB)
			gl.uniform3f(loc('uColor1'), pR, pG, pB)
			gl.drawArrays(gl.TRIANGLES, 0, 6)
			return true
		}
		case 'dither': {
			const prog = ensureProg(ctx, 'stylize')
			if (!prog) return false
			const loc = bindCommon(prog, 5, src.tex)
			gl.uniform4f(
				loc('uP0'),
				readFilterNum(filter, 'palette', 0),
				readFilterNum(filter, 'levels', 4),
				readFilterNum(filter, 'scale', 2) * Math.max(0.5, fboScale),
				0
			)
			gl.uniform4f(loc('uP1'), 0, 0, 0, 0)
			gl.drawArrays(gl.TRIANGLES, 0, 6)
			return true
		}
		case 'emboss': {
			const prog = ensureProg(ctx, 'stylize')
			if (!prog) return false
			const loc = bindCommon(prog, 6, src.tex)
			gl.uniform4f(
				loc('uP0'),
				readFilterNum(filter, 'depth', 1.8),
				readFilterNum(filter, 'angle', 135) * deg2rad,
				readFilterNum(filter, 'blendOriginal', 0.35),
				readFilterNum(filter, 'scale', 2.5) * Math.max(0.5, fboScale)
			)
			gl.uniform4f(loc('uP1'), 0, 0, 0, 0)
			gl.drawArrays(gl.TRIANGLES, 0, 6)
			return true
		}
		case 'watercolor': {
			const bleed = readFilterNum(filter, 'bleed', 0.55)
			const scale = readFilterNum(filter, 'scale', 1.2)
			ctx.runBlur(src, aux, (3.5 + bleed * 6) * scale)
			const prog = ensureProg(ctx, 'stylize')
			if (!prog) return false
			const loc = bindCommon(prog, 10, aux.tex)
			const [pR, pG, pB] = hexToRgb01(readFilterColor(filter, 'paperColor', '#f6f1e6'))
			gl.uniform4f(
				loc('uP0'),
				bleed,
				readFilterNum(filter, 'edgeDarken', 0.58),
				readFilterNum(filter, 'paperGrain', 0.42),
				readFilterNum(filter, 'granulation', 0.35)
			)
			gl.uniform4f(loc('uP1'), scale * Math.max(0.5, fboScale), 0, 0, 0)
			gl.uniform3f(loc('uColor0'), pR, pG, pB)
			gl.drawArrays(gl.TRIANGLES, 0, 6)
			return true
		}
		case 'stained-glass': {
			const prog = ensureProg(ctx, 'stylize')
			if (!prog) return false
			const loc = bindCommon(prog, 11, src.tex)
			const [lR, lG, lB] = hexToRgb01(readFilterColor(filter, 'leadColor', '#1a1512'))
			gl.uniform4f(
				loc('uP0'),
				readFilterNum(filter, 'cellSize', 26) * fboScale,
				readFilterNum(filter, 'leadWidth', 0.08),
				readFilterNum(filter, 'glow', 0.45),
				readFilterNum(filter, 'bevel', 0.35)
			)
			gl.uniform4f(loc('uP1'), 0, 0, 0, 0)
			gl.uniform3f(loc('uColor0'), lR, lG, lB)
			gl.drawArrays(gl.TRIANGLES, 0, 6)
			return true
		}
		case 'ascii-art': {
			const prog = ensureProg(ctx, 'stylize')
			if (!prog) return false
			const loc = bindCommon(prog, 12, src.tex)
			const [iR, iG, iB] = hexToRgb01(readFilterColor(filter, 'inkColor', '#f3e7d3'))
			const [bR, bG, bB] = hexToRgb01(readFilterColor(filter, 'bgColor', '#17120e'))
			gl.uniform4f(
				loc('uP0'),
				readFilterNum(filter, 'style', 0),
				readFilterNum(filter, 'cellSize', 10) * fboScale,
				readFilterNum(filter, 'colorMix', 0.65),
				0
			)
			gl.uniform4f(loc('uP1'), 0, 0, 0, 0)
			gl.uniform3f(loc('uColor0'), iR, iG, iB)
			gl.uniform3f(loc('uColor1'), bR, bG, bB)
			gl.drawArrays(gl.TRIANGLES, 0, 6)
			return true
		}
		case 'solarize': {
			const prog = ensureProg(ctx, 'stylize')
			if (!prog) return false
			const loc = bindCommon(prog, 13, src.tex)
			const [tR, tG, tB] = hexToRgb01(readFilterColor(filter, 'tintColor', '#c4681e'))
			gl.uniform4f(
				loc('uP0'),
				readFilterNum(filter, 'threshold', 0.5),
				readFilterNum(filter, 'contrast', 1.25),
				readFilterNum(filter, 'colorKeep', 0.55),
				0
			)
			gl.uniform4f(loc('uP1'), 0, 0, 0, 0)
			gl.uniform3f(loc('uColor0'), tR, tG, tB)
			gl.drawArrays(gl.TRIANGLES, 0, 6)
			return true
		}
		case 'film-grain': {
			const prog = ensureProg(ctx, 'stylize')
			if (!prog) return false
			const loc = bindCommon(prog, 7, src.tex)
			gl.uniform4f(
				loc('uP0'),
				readFilterNum(filter, 'amount', 0.32),
				readFilterNum(filter, 'size', 1.5) * Math.max(0.5, fboScale),
				readFilterNum(filter, 'chroma', 0.2),
				0
			)
			gl.uniform4f(loc('uP1'), 0, 0, 0, 0)
			gl.drawArrays(gl.TRIANGLES, 0, 6)
			return true
		}
		case 'chromatic-aberration': {
			const prog = ensureProg(ctx, 'stylize')
			if (!prog) return false
			const loc = bindCommon(prog, 8, src.tex)
			gl.uniform4f(
				loc('uP0'),
				readFilterNum(filter, 'amount', 6) * fboScale,
				readFilterNum(filter, 'radial', 0.85),
				readFilterNum(filter, 'angle', 0) * deg2rad,
				0
			)
			gl.uniform4f(loc('uP1'), 0, 0, 0, 0)
			gl.drawArrays(gl.TRIANGLES, 0, 6)
			return true
		}
		case 'lens-vignette': {
			const prog = ensureProg(ctx, 'stylize')
			if (!prog) return false
			const loc = bindCommon(prog, 9, src.tex)
			gl.uniform4f(
				loc('uP0'),
				readFilterNum(filter, 'amount', 0.45),
				readFilterNum(filter, 'midpoint', 0.52),
				readFilterNum(filter, 'feather', 0.55),
				readFilterNum(filter, 'roundness', 0.65)
			)
			gl.uniform4f(loc('uP1'), 0, 0, 0, 0)
			gl.drawArrays(gl.TRIANGLES, 0, 6)
			return true
		}
		case 'infrared-aero': {
			ctx.runBlur(src, aux, 9)
			const prog = ensureProg(ctx, 'stylize')
			if (!prog) return false
			const loc = bindCommon(prog, 14, aux.tex)
			gl.uniform4f(
				loc('uP0'),
				readFilterNum(filter, 'mode', 0),
				readFilterNum(filter, 'foliageShift', 0.85),
				readFilterNum(filter, 'skyDarken', 0.55),
				readFilterNum(filter, 'woodGlow', 0.3)
			)
			gl.uniform4f(loc('uP1'), 0, 0, 0, 0)
			gl.drawArrays(gl.TRIANGLES, 0, 6)
			return true
		}
		case 'light-leak': {
			const prog = ensureProg(ctx, 'stylize')
			if (!prog) return false
			const loc = bindCommon(prog, 15, src.tex)
			const [aR, aG, aB] = hexToRgb01(readFilterColor(filter, 'colorA', '#f26a21'))
			const [bR, bG, bB] = hexToRgb01(readFilterColor(filter, 'colorB', '#ffd07a'))
			gl.uniform4f(
				loc('uP0'),
				readFilterNum(filter, 'intensity', 0.65),
				readFilterNum(filter, 'angle', 25) * deg2rad,
				readFilterNum(filter, 'spread', 0.55),
				readFilterNum(filter, 'seed', 7)
			)
			gl.uniform4f(loc('uP1'), 0, 0, 0, 0)
			gl.uniform3f(loc('uColor0'), aR, aG, aB)
			gl.uniform3f(loc('uColor1'), bR, bG, bB)
			gl.drawArrays(gl.TRIANGLES, 0, 6)
			return true
		}

		// --- 6. 3D GEOMETRY-AWARE ---
		case 'toon-3d':
		case 'iridescence-3d':
		case 'depth-haze':
		case 'depth-bokeh':
		case 'fresnel-rim-3d': {
			const prog = ensureProg(ctx, 'geo3d')
			if (!prog) return false
			const mode =
				filter.type === 'toon-3d'
					? 0
					: filter.type === 'iridescence-3d'
						? 1
						: filter.type === 'depth-haze'
							? 2
							: filter.type === 'depth-bokeh'
								? 3
								: 4
			const loc = bindCommon(prog, mode)
			gl.activeTexture(gl.TEXTURE1)
			gl.bindTexture(gl.TEXTURE_2D, ctx.normalTex ?? src.tex)
			gl.uniform1i(loc('uNormalTex'), 1)
			gl.uniform1i(loc('uHasNormal'), ctx.normalTex ? 1 : 0)
			gl.activeTexture(gl.TEXTURE2)
			gl.bindTexture(gl.TEXTURE_2D, ctx.depthTex ?? src.tex)
			gl.uniform1i(loc('uDepthTex'), 2)
			gl.uniform1i(loc('uHasDepth'), ctx.depthTex ? 1 : 0)
			const artW = ctx.artboardSize?.[0] ?? 1
			const artH = ctx.artboardSize?.[1] ?? 1
			gl.uniform2f(loc('uArtboardSize'), artW, artH)
			gl.uniform2f(
				loc('uParallaxShiftPx'),
				ctx.parallaxShiftPx?.[0] ?? 0,
				ctx.parallaxShiftPx?.[1] ?? 0
			)
			gl.uniformMatrix3fv(loc('uLayerMatInv'), false, ctx.layerMatInv ?? IDENTITY_MAT3)
			const nxf = ctx.normalUvXform ?? [0, 0, 1, 1]
			const dxf = ctx.depthUvXform ?? [0, 0, 1, 1]
			gl.uniform4f(loc('uNormalUvXform'), nxf[0], nxf[1], nxf[2], nxf[3])
			gl.uniform4f(loc('uDepthUvXform'), dxf[0], dxf[1], dxf[2], dxf[3])

			if (mode === 0) {
				const [r, g, b] = hexToRgb01(readFilterColor(filter, 'inkColor', '#1b1410'))
				const [sr, sg, sb] = hexToRgb01(readFilterColor(filter, 'shadowTint', '#352720'))
				gl.uniform4f(
					loc('uP0'),
					readFilterNum(filter, 'bands', 4),
					readFilterNum(filter, 'edgeStrength', 1.05),
					readFilterNum(filter, 'edgeThreshold', 0.22),
					readFilterNum(filter, 'shadeMode', 0)
				)
				gl.uniform4f(
					loc('uP1'),
					readFilterNum(filter, 'rimLight', 0.35),
					readFilterNum(filter, 'lineScale', 1.25) * Math.max(0.5, fboScale),
					0,
					0
				)
				gl.uniform3f(loc('uColor0'), r, g, b)
				gl.uniform3f(loc('uColor1'), sr, sg, sb)
			} else if (mode === 1) {
				gl.uniform4f(
					loc('uP0'),
					readFilterNum(filter, 'strength', 0.72),
					readFilterNum(filter, 'thickness', 1.4),
					readFilterNum(filter, 'phase', 0.15),
					readFilterNum(filter, 'fresnelPower', 2.2)
				)
				gl.uniform4f(loc('uP1'), 0, 0, 0, 0)
			} else if (mode === 2) {
				const [r, g, b] = hexToRgb01(readFilterColor(filter, 'hazeColor', '#e6d8c3'))
				gl.uniform4f(
					loc('uP0'),
					readFilterNum(filter, 'density', 0.58),
					readFilterNum(filter, 'start', 0.25),
					readFilterNum(filter, 'falloff', 1.25),
					0
				)
				gl.uniform4f(loc('uP1'), 0, 0, 0, 0)
				gl.uniform3f(loc('uColor0'), r, g, b)
			} else if (mode === 3) {
				// Real photographic f-stop (f/0.95 -> f/22): lower f-number = wider aperture = stronger CoC blur
				const fStop = Math.max(0.95, Math.min(22, readFilterNum(filter, 'aperture', 2.0)))
				const apertureGain = 3.2 / fStop
				gl.uniform4f(
					loc('uP0'),
					readFilterNum(filter, 'focusDepth', 0.72),
					apertureGain,
					readFilterNum(filter, 'maxBlur', 20) * fboScale,
					readFilterNum(filter, 'highlightPop', 0.35)
				)
				gl.uniform4f(
					loc('uP1'),
					readFilterNum(filter, 'bokehShape', 0),
					readFilterNum(filter, 'focusRange', 0.04),
					0,
					0
				)
			} else {
				const [r, g, b] = hexToRgb01(readFilterColor(filter, 'rimColor', '#f5a65b'))
				gl.uniform4f(
					loc('uP0'),
					readFilterNum(filter, 'intensity', 0.85),
					readFilterNum(filter, 'power', 2.4),
					readFilterNum(filter, 'angle', 35) * deg2rad,
					readFilterNum(filter, 'wrap', 0.55)
				)
				gl.uniform4f(loc('uP1'), 0, 0, 0, 0)
				gl.uniform3f(loc('uColor0'), r, g, b)
			}
			gl.drawArrays(gl.TRIANGLES, 0, 6)
			return true
		}
	}
}

const PREVIEW_BLIT_FRAG = `#version 300 es
precision highp float;
in vec2 vFboUv;
out vec4 fragColor;
uniform sampler2D uOrigTex;
uniform sampler2D uFxTex;
uniform float uSplitX;
uniform int uFlipOrigY;
void main() {
	vec2 origUv = uFlipOrigY == 1 ? vec2(vFboUv.x, 1.0 - vFboUv.y) : vFboUv;
	vec4 c = vFboUv.x < uSplitX ? texture(uOrigTex, origUv) : texture(uFxTex, vFboUv);
	vec2 cell = floor(gl_FragCoord.xy / 8.0);
	float chk = mod(cell.x + cell.y, 2.0);
	vec3 bg = mix(vec3(0.84), vec3(0.93), chk);
	fragColor = vec4(mix(bg, c.rgb, c.a), 1.0);
}
`

const UPLOAD_FLIP_FRAG = `#version 300 es
precision highp float;
in vec2 vFboUv;
out vec4 fragColor;
uniform sampler2D uTex;
void main() {
	fragColor = texture(uTex, vec2(vFboUv.x, 1.0 - vFboUv.y));
}
`

/**
 * Lightweight standalone WebGL2 preview renderer for FilterGalleryDialog.
 * Renders real GPU filters at 60 FPS with Before/After split wipe on an active layer snapshot.
 */
export class FilterPreviewEngine {
	private gl: WebGL2RenderingContext | null = null
	private emptyVao: WebGLVertexArrayObject | null = null
	private programs: GpuFilterPrograms = createEmptyFilterPrograms()
	private progBlit: WebGLProgram | null = null
	private progFlip: WebGLProgram | null = null
	private uniformCache = new Map<WebGLProgram, Map<string, WebGLUniformLocation | null>>()
	private srcFbo: GpuFbo | null = null
	private dstFbo: GpuFbo | null = null
	private auxFbo: GpuFbo | null = null
	private blurTmpFbo: GpuFbo | null = null
	private srcImgTex: WebGLTexture | null = null
	private normalTex: WebGLTexture | null = null
	private depthTex: WebGLTexture | null = null
	private w = 0
	private h = 0

	constructor(private canvas: HTMLCanvasElement) {
		const gl = canvas.getContext('webgl2', {
			alpha: false,
			antialias: false,
			preserveDrawingBuffer: true
		})
		if (!gl) return
		this.gl = gl
		this.emptyVao = gl.createVertexArray()
		this.programs.blur = this.linkProgram(FULLSCREEN_VERT, FX_BLUR_FRAG)
		this.progBlit = this.linkProgram(FULLSCREEN_VERT, PREVIEW_BLIT_FRAG)
		this.progFlip = this.linkProgram(FULLSCREEN_VERT, UPLOAD_FLIP_FRAG)
	}

	public get isReady(): boolean {
		return Boolean(this.gl && this.progBlit && this.progFlip)
	}

	private linkProgram = (vertSrc: string, fragSrc: string): WebGLProgram | null => {
		const gl = this.gl
		if (!gl) return null
		const compile = (type: number, src: string) => {
			const s = gl.createShader(type)!
			gl.shaderSource(s, src)
			gl.compileShader(s)
			if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
				gl.deleteShader(s)
				return null
			}
			return s
		}
		const vs = compile(gl.VERTEX_SHADER, vertSrc)
		const fs = compile(gl.FRAGMENT_SHADER, fragSrc)
		if (!vs || !fs) {
			if (vs) gl.deleteShader(vs)
			if (fs) gl.deleteShader(fs)
			return null
		}
		const prog = gl.createProgram()!
		gl.attachShader(prog, vs)
		gl.attachShader(prog, fs)
		gl.linkProgram(prog)
		gl.deleteShader(vs)
		gl.deleteShader(fs)
		if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
			gl.deleteProgram(prog)
			return null
		}
		return prog
	}

	private getUniformLoc = (prog: WebGLProgram, name: string): WebGLUniformLocation | null => {
		let m = this.uniformCache.get(prog)
		if (!m) {
			m = new Map()
			this.uniformCache.set(prog, m)
		}
		if (!m.has(name)) {
			m.set(name, this.gl!.getUniformLocation(prog, name))
		}
		return m.get(name) ?? null
	}

	private makeFbo(w: number, h: number): GpuFbo {
		const gl = this.gl!
		const tex = gl.createTexture()!
		gl.bindTexture(gl.TEXTURE_2D, tex)
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
		const fbo = gl.createFramebuffer()!
		gl.bindFramebuffer(gl.FRAMEBUFFER, fbo)
		gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0)
		gl.bindFramebuffer(gl.FRAMEBUFFER, null)
		return { fbo, tex }
	}

	private deleteFbo(entry: GpuFbo | null): void {
		if (!entry || !this.gl) return
		this.gl.deleteFramebuffer(entry.fbo)
		this.gl.deleteTexture(entry.tex)
	}

	public setSource(
		source: HTMLCanvasElement | HTMLImageElement,
		normalImg?: HTMLImageElement | null,
		depthImg?: HTMLImageElement | null
	): void {
		const gl = this.gl
		if (!gl || !this.progFlip) return
		const sw =
			source instanceof HTMLImageElement ? source.naturalWidth || source.width : source.width
		const sh =
			source instanceof HTMLImageElement ? source.naturalHeight || source.height : source.height
		const maxDim = 900
		const scale = Math.min(1, maxDim / Math.max(1, sw, sh))
		const w = Math.max(16, Math.round(sw * scale))
		const h = Math.max(16, Math.round(sh * scale))

		if (w !== this.w || h !== this.h) {
			this.deleteFbo(this.srcFbo)
			this.deleteFbo(this.dstFbo)
			this.deleteFbo(this.auxFbo)
			this.deleteFbo(this.blurTmpFbo)
			this.w = w
			this.h = h
			this.canvas.width = w
			this.canvas.height = h
			this.srcFbo = this.makeFbo(w, h)
			this.dstFbo = this.makeFbo(w, h)
			this.auxFbo = this.makeFbo(w, h)
			this.blurTmpFbo = this.makeFbo(w, h)
		}

		const uploadTex = (prev: WebGLTexture | null, img: HTMLCanvasElement | HTMLImageElement) => {
			const tex = prev ?? gl.createTexture()!
			gl.bindTexture(gl.TEXTURE_2D, tex)
			gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0)
			gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img)
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
			return tex
		}

		this.srcImgTex = uploadTex(this.srcImgTex, source)
		if (normalImg) {
			this.normalTex = uploadTex(this.normalTex, normalImg)
		} else if (this.normalTex) {
			gl.deleteTexture(this.normalTex)
			this.normalTex = null
		}
		if (depthImg) {
			this.depthTex = uploadTex(this.depthTex, depthImg)
		} else if (this.depthTex) {
			gl.deleteTexture(this.depthTex)
			this.depthTex = null
		}

		// Flip-copy uploaded HTML image into FBO orientation (srcFbo)
		gl.viewport(0, 0, w, h)
		gl.bindFramebuffer(gl.FRAMEBUFFER, this.srcFbo!.fbo)
		gl.useProgram(this.progFlip)
		gl.bindVertexArray(this.emptyVao)
		gl.activeTexture(gl.TEXTURE0)
		gl.bindTexture(gl.TEXTURE_2D, this.srcImgTex)
		gl.uniform1i(this.getUniformLoc(this.progFlip, 'uTex'), 0)
		gl.drawArrays(gl.TRIANGLES, 0, 6)
		gl.bindFramebuffer(gl.FRAMEBUFFER, null)
	}

	private runBlur = (src: GpuFbo, dst: GpuFbo, radiusPx: number): void => {
		const gl = this.gl
		const prog = this.programs.blur
		if (!gl || !prog || !this.blurTmpFbo) return
		gl.viewport(0, 0, this.w, this.h)
		gl.useProgram(prog)
		gl.bindVertexArray(this.emptyVao)
		gl.uniform1f(this.getUniformLoc(prog, 'uRadiusPx'), Math.max(0, radiusPx))
		gl.bindFramebuffer(gl.FRAMEBUFFER, this.blurTmpFbo.fbo)
		gl.activeTexture(gl.TEXTURE0)
		gl.bindTexture(gl.TEXTURE_2D, src.tex)
		gl.uniform1i(this.getUniformLoc(prog, 'uSrcTex'), 0)
		gl.uniform2f(this.getUniformLoc(prog, 'uTexelDir'), 1 / Math.max(1, this.w), 0)
		gl.drawArrays(gl.TRIANGLES, 0, 6)

		gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fbo)
		gl.bindTexture(gl.TEXTURE_2D, this.blurTmpFbo.tex)
		gl.uniform2f(this.getUniformLoc(prog, 'uTexelDir'), 0, 1 / Math.max(1, this.h))
		gl.drawArrays(gl.TRIANGLES, 0, 6)
	}

	public renderFilter(filter: LayerFilterNode, splitX = 0): void {
		const gl = this.gl
		if (!gl || !this.srcFbo || !this.dstFbo || !this.auxFbo || !this.progBlit) return
		const applied = runSingleGpuFilter(
			{
				gl,
				emptyVao: this.emptyVao,
				programs: this.programs,
				linkProgram: this.linkProgram,
				getUniformLoc: this.getUniformLoc,
				runBlur: this.runBlur,
				width: this.w,
				height: this.h,
				fboScale: 1,
				normalTex: this.normalTex,
				depthTex: this.depthTex
			},
			filter,
			this.srcFbo,
			this.dstFbo,
			this.auxFbo
		)

		gl.viewport(0, 0, this.w, this.h)
		gl.bindFramebuffer(gl.FRAMEBUFFER, null)
		gl.useProgram(this.progBlit)
		gl.bindVertexArray(this.emptyVao)
		gl.activeTexture(gl.TEXTURE0)
		gl.bindTexture(gl.TEXTURE_2D, this.srcFbo.tex)
		gl.uniform1i(this.getUniformLoc(this.progBlit, 'uOrigTex'), 0)
		gl.activeTexture(gl.TEXTURE1)
		gl.bindTexture(gl.TEXTURE_2D, applied ? this.dstFbo.tex : this.srcFbo.tex)
		gl.uniform1i(this.getUniformLoc(this.progBlit, 'uFxTex'), 1)
		gl.uniform1f(this.getUniformLoc(this.progBlit, 'uSplitX'), Math.max(0, Math.min(1, splitX)))
		gl.uniform1i(this.getUniformLoc(this.progBlit, 'uFlipOrigY'), 0)
		gl.drawArrays(gl.TRIANGLES, 0, 6)
	}

	public dispose(): void {
		const gl = this.gl
		if (!gl) return
		disposeFilterPrograms(gl, this.programs)
		if (this.progBlit) gl.deleteProgram(this.progBlit)
		if (this.progFlip) gl.deleteProgram(this.progFlip)
		this.deleteFbo(this.srcFbo)
		this.deleteFbo(this.dstFbo)
		this.deleteFbo(this.auxFbo)
		this.deleteFbo(this.blurTmpFbo)
		if (this.srcImgTex) gl.deleteTexture(this.srcImgTex)
		if (this.normalTex) gl.deleteTexture(this.normalTex)
		if (this.depthTex) gl.deleteTexture(this.depthTex)
		if (this.emptyVao) gl.deleteVertexArray(this.emptyVao)
		this.gl = null
	}
}
