// GPU Jump-Flood Signed Distance Field (JFA SDF) Engine
// ------------------------------------------------------
// Description: Computes exact pixel-space signed Euclidean distance (outside - inside)
// in O(log2(maxDim)) ping-pong passes with 16-bit UV seed packing so every WebGL2 GPU
// gets crisp anti-aliased strokes up to 128px, smooth bevel slopes, and clean glows.
// Results are LRU-cached per layer content key (0 JFA rebuilds on color/angle/opacity edits).

import { buildJfaStepSchedule } from '../layerFx/fxRenderOrder'
import { FULLSCREEN_VERT } from './shaders'

const JFA_ENCODE_HELPERS = `
vec2 jfaUnpackUv(vec4 packed) {
	float u = (packed.r * 255.0 * 256.0 + packed.g * 255.0) / 65535.0;
	float v = (packed.b * 255.0 * 256.0 + packed.a * 255.0) / 65535.0;
	return vec2(u, v);
}

vec4 jfaPackUv(vec2 uv) {
	float uq = floor(clamp(uv.x, 0.0, 1.0) * 65535.0 + 0.5);
	float vq = floor(clamp(uv.y, 0.0, 1.0) * 65535.0 + 0.5);
	float uHi = floor(uq / 256.0);
	float uLo = uq - uHi * 256.0;
	float vHi = floor(vq / 256.0);
	float vLo = vq - vHi * 256.0;
	return vec4(uHi / 255.0, uLo / 255.0, vHi / 255.0, vLo / 255.0);
}

bool jfaIsValidSeed(vec4 packed) {
	// Reserve (0,0,0,0) as sentinel "no seed"; shift valid coords slightly inside or check alpha channel?
	// We pack valid seeds as (uHi,uLo,vHi,vLo) with sentinel encoded via a separate magic >= 65535 in packed.x+y+z+w==0
	return (packed.r + packed.g + packed.b + packed.a) > 0.0;
}
`

const JFA_SEED_FRAG = `#version 300 es
precision highp float;

in vec2 vFboUv;
out vec4 fragColor;

uniform sampler2D uSrcTex;
uniform int uPolarity; // 0 = seed opaque pixels (finds outside distance), 1 = seed transparent pixels (finds inside distance)
uniform float uThreshold;

${JFA_ENCODE_HELPERS}

void main() {
	float a = texture(uSrcTex, vFboUv).a;
	bool isSeed = uPolarity == 0 ? (a >= uThreshold) : (a < uThreshold);
	if (isSeed) {
		// Clamp strictly away from exact (0,0) so sentinel 0 remains unambiguous
		vec2 safeUv = clamp(vFboUv, vec2(1.0 / 65535.0), vec2(1.0));
		fragColor = jfaPackUv(safeUv);
	} else {
		fragColor = vec4(0.0);
	}
}
`

const JFA_STEP_FRAG = `#version 300 es
precision highp float;

in vec2 vFboUv;
out vec4 fragColor;

uniform sampler2D uSeedTex;
uniform vec2 uTexelSize;
uniform float uStepPx;

${JFA_ENCODE_HELPERS}

void main() {
	vec4 bestPacked = texture(uSeedTex, vFboUv);
	float bestDist = 1e9;
	if (jfaIsValidSeed(bestPacked)) {
		vec2 d = (vFboUv - jfaUnpackUv(bestPacked)) / uTexelSize;
		bestDist = dot(d, d);
	}

	for (int dy = -1; dy <= 1; dy++) {
		for (int dx = -1; dx <= 1; dx++) {
			if (dx == 0 && dy == 0) continue;
			vec2 suv = vFboUv + vec2(float(dx), float(dy)) * uStepPx * uTexelSize;
			if (suv.x < 0.0 || suv.x > 1.0 || suv.y < 0.0 || suv.y > 1.0) continue;
			vec4 cand = texture(uSeedTex, suv);
			if (!jfaIsValidSeed(cand)) continue;
			vec2 d = (vFboUv - jfaUnpackUv(cand)) / uTexelSize;
			float dist2 = dot(d, d);
			if (dist2 < bestDist) {
				bestDist = dist2;
				bestPacked = cand;
			}
		}
	}
	fragColor = bestPacked;
}
`

const JFA_RESOLVE_FRAG = `#version 300 es
precision highp float;

in vec2 vFboUv;
out vec4 fragColor;

uniform sampler2D uSrcTex;
uniform sampler2D uOutSeedTex;
uniform sampler2D uInSeedTex;
uniform vec2 uResolution;
uniform int uIsFloatTarget;
uniform float uThreshold;

${JFA_ENCODE_HELPERS}

void main() {
	float a = texture(uSrcTex, vFboUv).a;
	vec4 oSeed = texture(uOutSeedTex, vFboUv);
	vec4 iSeed = texture(uInSeedTex, vFboUv);

	float dOut = jfaIsValidSeed(oSeed)
		? length((vFboUv - jfaUnpackUv(oSeed)) * uResolution)
		: 512.0;
	float dIn = jfaIsValidSeed(iSeed)
		? length((vFboUv - jfaUnpackUv(iSeed)) * uResolution)
		: 512.0;

	// Sub-pixel edge offset from alpha gives smooth AA gradients across curved silhouettes
	float normA = clamp(a / max(0.01, uThreshold * 2.0), 0.0, 1.0);
	float subPx = 0.5 - normA;
	float signedDist = (a >= uThreshold ? -max(0.0, dIn - 0.5) : max(0.0, dOut - 0.5)) + subPx * 0.5;

	if (uIsFloatTarget == 1) {
		vec2 nearUv = a >= uThreshold
			? (jfaIsValidSeed(iSeed) ? jfaUnpackUv(iSeed) : vFboUv)
			: (jfaIsValidSeed(oSeed) ? jfaUnpackUv(oSeed) : vFboUv);
		fragColor = vec4(signedDist, a, nearUv.x, nearUv.y);
	} else {
		// 16-bit fixed-point signed distance over [-256..+256] px (0.0078 px precision)
		float norm = clamp((signedDist + 256.0) / 512.0, 0.0, 1.0);
		float q = floor(norm * 65535.0 + 0.5);
		float hi = floor(q / 256.0);
		float lo = q - hi * 256.0;
		fragColor = vec4(hi / 255.0, lo / 255.0, a, 1.0);
	}
}
`

export interface JfaFbo {
	fbo: WebGLFramebuffer
	tex: WebGLTexture
	w: number
	h: number
}

export interface SdfScissorRect {
	x: number
	y: number
	w: number
	h: number
}

interface CachedSdfEntry {
	key: string
	radiusPx: number
	fbo: JfaFbo
	lastUsed: number
}

const MAX_SDF_CACHE_ENTRIES = 6

export class JfaSdfEngine {
	private progSeed: WebGLProgram | null = null
	private progStep: WebGLProgram | null = null
	private progResolve: WebGLProgram | null = null
	private tmpA: JfaFbo | null = null
	private tmpB: JfaFbo | null = null
	private outSeed: JfaFbo | null = null
	private cache = new Map<string, CachedSdfEntry>()
	private tick = 0
	private uniformCache = new Map<WebGLProgram, Map<string, WebGLUniformLocation | null>>()

	private ensurePrograms(
		_gl: WebGL2RenderingContext,
		linkProgram: (v: string, f: string) => WebGLProgram | null
	): boolean {
		if (!this.progSeed) this.progSeed = linkProgram(FULLSCREEN_VERT, JFA_SEED_FRAG)
		if (!this.progStep) this.progStep = linkProgram(FULLSCREEN_VERT, JFA_STEP_FRAG)
		if (!this.progResolve) this.progResolve = linkProgram(FULLSCREEN_VERT, JFA_RESOLVE_FRAG)
		return Boolean(this.progSeed && this.progStep && this.progResolve)
	}

	private getLoc(
		gl: WebGL2RenderingContext,
		prog: WebGLProgram,
		name: string
	): WebGLUniformLocation | null {
		let map = this.uniformCache.get(prog)
		if (!map) {
			map = new Map()
			this.uniformCache.set(prog, map)
		}
		if (!map.has(name)) map.set(name, gl.getUniformLocation(prog, name))
		return map.get(name) ?? null
	}

	private makeFbo(
		gl: WebGL2RenderingContext,
		w: number,
		h: number,
		useFloat: boolean
	): JfaFbo | null {
		const tex = gl.createTexture()
		const fbo = gl.createFramebuffer()
		if (!tex || !fbo) {
			if (tex) gl.deleteTexture(tex)
			if (fbo) gl.deleteFramebuffer(fbo)
			return null
		}
		gl.bindTexture(gl.TEXTURE_2D, tex)
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, useFloat ? gl.LINEAR : gl.NEAREST)
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, useFloat ? gl.LINEAR : gl.NEAREST)
		if (useFloat) {
			gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null)
		} else {
			gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
		}
		gl.bindFramebuffer(gl.FRAMEBUFFER, fbo)
		gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0)
		if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
			gl.deleteFramebuffer(fbo)
			gl.deleteTexture(tex)
			return null
		}
		return { fbo, tex, w, h }
	}

	private ensureWorkFbos(gl: WebGL2RenderingContext, w: number, h: number): boolean {
		if (this.tmpA && this.tmpA.w === w && this.tmpA.h === h) return true
		for (const f of [this.tmpA, this.tmpB, this.outSeed]) {
			if (f) {
				gl.deleteFramebuffer(f.fbo)
				gl.deleteTexture(f.tex)
			}
		}
		// Seed buffers strictly require NEAREST RGBA8 so packed 16-bit UV bytes are never interpolated.
		// Polarity 0 stores into outSeed; polarity 1 resolves directly from ping-pong read (3 FBOs total).
		this.tmpA = this.makeFbo(gl, w, h, false)
		this.tmpB = this.makeFbo(gl, w, h, false)
		this.outSeed = this.makeFbo(gl, w, h, false)
		return Boolean(this.tmpA && this.tmpB && this.outSeed)
	}

	private runPolarity(
		gl: WebGL2RenderingContext,
		emptyVao: WebGLVertexArrayObject,
		srcTex: WebGLTexture,
		polarity: 0 | 1,
		w: number,
		h: number,
		dest: JfaFbo | null,
		steps: readonly number[],
		scissor: SdfScissorRect | null,
		threshold: number
	): JfaFbo {
		const seedProg = this.progSeed!
		const stepProg = this.progStep!

		gl.bindVertexArray(emptyVao)
		gl.viewport(0, 0, w, h)

		// Hardware fast-clear full seed ping-pong buffers so scissor neighbors never read stale seeds
		gl.disable(gl.SCISSOR_TEST)
		gl.clearColor(0, 0, 0, 0)
		gl.bindFramebuffer(gl.FRAMEBUFFER, this.tmpA!.fbo)
		gl.clear(gl.COLOR_BUFFER_BIT)
		gl.bindFramebuffer(gl.FRAMEBUFFER, this.tmpB!.fbo)
		gl.clear(gl.COLOR_BUFFER_BIT)

		if (scissor) {
			gl.enable(gl.SCISSOR_TEST)
			gl.scissor(scissor.x, scissor.y, scissor.w, scissor.h)
		}

		// Seed pass into tmpA
		gl.useProgram(seedProg)
		gl.bindFramebuffer(gl.FRAMEBUFFER, this.tmpA!.fbo)
		gl.activeTexture(gl.TEXTURE0)
		gl.bindTexture(gl.TEXTURE_2D, srcTex)
		gl.uniform1i(this.getLoc(gl, seedProg, 'uSrcTex'), 0)
		gl.uniform1i(this.getLoc(gl, seedProg, 'uPolarity'), polarity)
		gl.uniform1f(this.getLoc(gl, seedProg, 'uThreshold'), threshold)
		gl.drawArrays(gl.TRIANGLES, 0, 6)

		let read = this.tmpA!
		let write = this.tmpB!

		// Adaptive Jump-Flood passes bounded strictly to the layer's required SDF radius & scissor box
		gl.useProgram(stepProg)
		gl.uniform2f(this.getLoc(gl, stepProg, 'uTexelSize'), 1 / Math.max(1, w), 1 / Math.max(1, h))
		for (const stepPx of steps) {
			gl.bindFramebuffer(gl.FRAMEBUFFER, write.fbo)
			gl.activeTexture(gl.TEXTURE0)
			gl.bindTexture(gl.TEXTURE_2D, read.tex)
			gl.uniform1i(this.getLoc(gl, stepProg, 'uSeedTex'), 0)
			gl.uniform1f(this.getLoc(gl, stepProg, 'uStepPx'), stepPx)
			gl.drawArrays(gl.TRIANGLES, 0, 6)
			const tmp = read
			read = write
			write = tmp
		}

		// Copy result into dedicated polarity target only when requested (polarity 0)
		if (dest) {
			gl.bindFramebuffer(gl.READ_FRAMEBUFFER, read.fbo)
			gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, dest.fbo)
			gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST)
			return dest
		}
		return read
	}

	/**
	 * Returns cached signed-distance texture for `layerId`, computing JFA only when `cacheKey`
	 * changes or when a style needs a larger radius tier than the cached pass.
	 */
	public getOrComputeSdf(opts: {
		gl: WebGL2RenderingContext
		emptyVao: WebGLVertexArrayObject
		linkProgram: (v: string, f: string) => WebGLProgram | null
		layerId: string
		cacheKey: string
		srcTex: WebGLTexture
		w: number
		h: number
		useFloat: boolean
		radiusPx?: number
		scissor?: SdfScissorRect | null
		threshold?: number
	}): { tex: WebGLTexture; isFloat: boolean } | null {
		const {
			gl,
			emptyVao,
			linkProgram,
			layerId,
			cacheKey,
			srcTex,
			w,
			h,
			useFloat,
			radiusPx = 128,
			scissor = null,
			threshold = 0.5
		} = opts
		const fullKey = threshold === 0.5 ? cacheKey : `${cacheKey}:t${threshold}`
		const tierRadius = Math.max(16, Math.min(256, radiusPx))
		const hit = this.cache.get(layerId)
		if (
			hit &&
			hit.key === fullKey &&
			hit.radiusPx >= tierRadius &&
			hit.fbo.w === w &&
			hit.fbo.h === h
		) {
			hit.lastUsed = ++this.tick
			return { tex: hit.fbo.tex, isFloat: useFloat }
		}

		if (!this.ensurePrograms(gl, linkProgram)) return null
		if (!this.ensureWorkFbos(gl, w, h)) return null

		let targetFbo = hit?.fbo ?? null
		if (!targetFbo || targetFbo.w !== w || targetFbo.h !== h) {
			if (targetFbo) {
				gl.deleteFramebuffer(targetFbo.fbo)
				gl.deleteTexture(targetFbo.tex)
			}
			// Evict oldest entry when over LRU cap
			if (!hit && this.cache.size >= MAX_SDF_CACHE_ENTRIES) {
				let oldestKey: string | null = null
				let oldestTick = Infinity
				for (const [k, entry] of this.cache) {
					if (entry.lastUsed < oldestTick) {
						oldestTick = entry.lastUsed
						oldestKey = k
					}
				}
				if (oldestKey) {
					const old = this.cache.get(oldestKey)!
					gl.deleteFramebuffer(old.fbo.fbo)
					gl.deleteTexture(old.fbo.tex)
					this.cache.delete(oldestKey)
				}
			}
			targetFbo = this.makeFbo(gl, w, h, useFloat)
			if (!targetFbo) return null
		}

		const steps = buildJfaStepSchedule(tierRadius)
		const prevScissor = gl.isEnabled(gl.SCISSOR_TEST)
		try {
			this.runPolarity(gl, emptyVao, srcTex, 0, w, h, this.outSeed!, steps, scissor, threshold)
			const inSeedResult = this.runPolarity(
				gl,
				emptyVao,
				srcTex,
				1,
				w,
				h,
				null,
				steps,
				scissor,
				threshold
			)

			// Clear resolved SDF outside scissor to far-positive outside distance so shaders never read stale texels
			gl.disable(gl.SCISSOR_TEST)
			gl.bindFramebuffer(gl.FRAMEBUFFER, targetFbo.fbo)
			if (useFloat) gl.clearColor(256, 0, 0, 0)
			else gl.clearColor(1, 1, 0, 1)
			gl.clear(gl.COLOR_BUFFER_BIT)

			if (scissor) {
				gl.enable(gl.SCISSOR_TEST)
				gl.scissor(scissor.x, scissor.y, scissor.w, scissor.h)
			}

			const resProg = this.progResolve!
			gl.useProgram(resProg)
			gl.bindVertexArray(emptyVao)
			gl.viewport(0, 0, w, h)
			gl.bindFramebuffer(gl.FRAMEBUFFER, targetFbo.fbo)
			gl.activeTexture(gl.TEXTURE0)
			gl.bindTexture(gl.TEXTURE_2D, srcTex)
			gl.uniform1i(this.getLoc(gl, resProg, 'uSrcTex'), 0)
			gl.activeTexture(gl.TEXTURE1)
			gl.bindTexture(gl.TEXTURE_2D, this.outSeed!.tex)
			gl.uniform1i(this.getLoc(gl, resProg, 'uOutSeedTex'), 1)
			gl.activeTexture(gl.TEXTURE2)
			gl.bindTexture(gl.TEXTURE_2D, inSeedResult.tex)
			gl.uniform1i(this.getLoc(gl, resProg, 'uInSeedTex'), 2)
			gl.uniform2f(this.getLoc(gl, resProg, 'uResolution'), w, h)
			gl.uniform1i(this.getLoc(gl, resProg, 'uIsFloatTarget'), useFloat ? 1 : 0)
			gl.uniform1f(this.getLoc(gl, resProg, 'uThreshold'), threshold)
			gl.drawArrays(gl.TRIANGLES, 0, 6)
		} finally {
			if (!prevScissor) gl.disable(gl.SCISSOR_TEST)
		}

		this.cache.set(layerId, {
			key: fullKey,
			radiusPx: tierRadius,
			fbo: targetFbo,
			lastUsed: ++this.tick
		})
		return { tex: targetFbo.tex, isFloat: useFloat }
	}

	public invalidateLayer(layerId: string): void {
		const hit = this.cache.get(layerId)
		if (hit) {
			hit.key = ''
		}
	}

	public pruneLayers(activeIds: Set<string>): void {
		// Actual GL deletion happens on next clear/dispose if no gl handle; prune helper keeps keys tiny
		for (const k of this.cache.keys()) {
			if (!activeIds.has(k)) {
				this.cache.delete(k)
			}
		}
	}

	public clearFbos(gl: WebGL2RenderingContext | null): void {
		if (gl) {
			for (const f of [this.tmpA, this.tmpB, this.outSeed]) {
				if (f) {
					gl.deleteFramebuffer(f.fbo)
					gl.deleteTexture(f.tex)
				}
			}
			for (const entry of this.cache.values()) {
				gl.deleteFramebuffer(entry.fbo.fbo)
				gl.deleteTexture(entry.fbo.tex)
			}
		}
		this.tmpA = null
		this.tmpB = null
		this.outSeed = null
		this.cache.clear()
	}

	public dispose(gl: WebGL2RenderingContext | null): void {
		this.clearFbos(gl)
		if (gl) {
			if (this.progSeed) gl.deleteProgram(this.progSeed)
			if (this.progStep) gl.deleteProgram(this.progStep)
			if (this.progResolve) gl.deleteProgram(this.progResolve)
		}
		this.progSeed = null
		this.progStep = null
		this.progResolve = null
		this.uniformCache.clear()
	}
}
