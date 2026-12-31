// Half-Resolution WebGL2 Live Wet-Paper Fluid Diffusion Solver (Tier-2 120 FPS)
// -----------------------------------------------------------------------------
// Description: Lazy-allocated ½-res RGBA16F (RGBA8 fallback) ping-pong GPU fluid
// simulator for real-time wet-into-wet watercolor blooms, paper-valley capillary
// spread, gravity drift, Clear-Water cauliflower backruns, Smart Auto-Settle
// drying, Re-Wet mist, Pause Flow, Keep Wet lock, and 1-frame Dry Now bake.

import {
	BRUSH_QUAD_VERT,
	WET_SIM_COMPOSITE_FRAG,
	WET_SIM_INJECT_FRAG,
	WET_SIM_MASK_RESTORE_FRAG,
	WET_SIM_MIST_FRAG,
	WET_SIM_STEP_FRAG
} from './brushShaders'

export interface WetPaperStepParams {
	paperTex: WebGLTexture
	canvasW: number
	canvasH: number
	paperScale: number
	paperTooth: number
	paperAbsorbency: number
	bleedSpeed: number
	dryingSpeed: number
	backrunBloom: number
	edgePool: number
	granulation: number
	glazeTransparency: number
	gravityVec: [number, number]
}

export interface WetPaperStatus {
	active: boolean
	wetnessPct: number
	paused: boolean
	keepWet: boolean
	showWaterSheen: boolean
}

function compile(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader {
	const sh = gl.createShader(type)
	if (!sh) throw new Error('Unable to create wet-paper shader')
	gl.shaderSource(sh, src)
	gl.compileShader(sh)
	if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
		const info = gl.getShaderInfoLog(sh) || 'Wet-paper shader compile error'
		gl.deleteShader(sh)
		throw new Error(info)
	}
	return sh
}

function link(gl: WebGL2RenderingContext, vsSrc: string, fsSrc: string): WebGLProgram {
	const vs = compile(gl, gl.VERTEX_SHADER, vsSrc)
	const fs = compile(gl, gl.FRAGMENT_SHADER, fsSrc)
	const prog = gl.createProgram()
	if (!prog) throw new Error('Unable to link wet-paper program')
	gl.attachShader(prog, vs)
	gl.attachShader(prog, fs)
	gl.linkProgram(prog)
	gl.deleteShader(vs)
	gl.deleteShader(fs)
	if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
		const info = gl.getProgramInfoLog(prog) || 'Wet-paper program link error'
		gl.deleteProgram(prog)
		throw new Error(info)
	}
	return prog
}

export class WetPaperSim {
	private gl: WebGL2RenderingContext
	private vao: WebGLVertexArrayObject
	private simW = 64
	private simH = 64
	private useFloat = false

	private progInject: WebGLProgram
	private progMaskRestore: WebGLProgram
	private progMist: WebGLProgram
	private progStep: WebGLProgram
	private progComposite: WebGLProgram
	private dummyZeroTex: WebGLTexture
	private uCache = new Map<WebGLProgram, Map<string, WebGLUniformLocation | null>>()

	// Ping-pong ½-res buffers: 0 = read, 1 = write (swapped every step)
	private pigTex: [WebGLTexture | null, WebGLTexture | null] = [null, null]
	private watTex: [WebGLTexture | null, WebGLTexture | null] = [null, null]
	private mrtFbo: [WebGLFramebuffer | null, WebGLFramebuffer | null] = [null, null]
	private watOnlyFbo: [WebGLFramebuffer | null, WebGLFramebuffer | null] = [null, null]
	private readIdx: 0 | 1 = 0

	private active = false
	private paused = false
	private keepWet = false
	private showWaterSheen = true
	/** Estimated normalized wetness energy (0..1) so idle simulation shuts off cleanly with zero readPixels! */
	private wetnessEnergy = 0
	private lastParams: WetPaperStepParams | null = null

	constructor(
		gl: WebGL2RenderingContext,
		vao: WebGLVertexArrayObject,
		canvasW: number,
		canvasH: number
	) {
		this.gl = gl
		this.vao = vao
		const extFloat =
			gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float')
		this.useFloat = Boolean(extFloat)

		this.progInject = link(gl, BRUSH_QUAD_VERT, WET_SIM_INJECT_FRAG)
		this.progMaskRestore = link(gl, BRUSH_QUAD_VERT, WET_SIM_MASK_RESTORE_FRAG)
		this.progMist = link(gl, BRUSH_QUAD_VERT, WET_SIM_MIST_FRAG)
		this.progStep = link(gl, BRUSH_QUAD_VERT, WET_SIM_STEP_FRAG)
		this.progComposite = link(gl, BRUSH_QUAD_VERT, WET_SIM_COMPOSITE_FRAG)
		this.dummyZeroTex = gl.createTexture()!
		gl.bindTexture(gl.TEXTURE_2D, this.dummyZeroTex)
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
		gl.texImage2D(
			gl.TEXTURE_2D,
			0,
			gl.RGBA8,
			1,
			1,
			0,
			gl.RGBA,
			gl.UNSIGNED_BYTE,
			new Uint8Array([0, 0, 0, 0])
		)
		this.resize(canvasW, canvasH)
	}

	private getLoc(prog: WebGLProgram, name: string): WebGLUniformLocation | null {
		let m = this.uCache.get(prog)
		if (!m) {
			m = new Map()
			this.uCache.set(prog, m)
		}
		if (m.has(name)) return m.get(name)!
		const loc = this.gl.getUniformLocation(prog, name)
		m.set(name, loc)
		return loc
	}

	private makeSimTex(w: number, h: number): WebGLTexture {
		const gl = this.gl
		const tex = gl.createTexture()!
		gl.bindTexture(gl.TEXTURE_2D, tex)
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
		if (this.useFloat) {
			gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null)
		} else {
			gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
		}
		return tex
	}

	public resize(canvasW: number, canvasH: number): void {
		const maxEdge = 1024
		const halfW = Math.max(64, Math.ceil(canvasW * 0.5))
		const halfH = Math.max(64, Math.ceil(canvasH * 0.5))
		const scale = Math.min(1, maxEdge / Math.max(1, halfW, halfH))
		const nextW = Math.max(64, Math.round(halfW * scale))
		const nextH = Math.max(64, Math.round(halfH * scale))
		if (nextW === this.simW && nextH === this.simH && this.pigTex[0]) return

		const gl = this.gl
		for (let i = 0; i < 2; i++) {
			if (this.mrtFbo[i]) gl.deleteFramebuffer(this.mrtFbo[i])
			if (this.watOnlyFbo[i]) gl.deleteFramebuffer(this.watOnlyFbo[i])
			if (this.pigTex[i]) gl.deleteTexture(this.pigTex[i])
			if (this.watTex[i]) gl.deleteTexture(this.watTex[i])
		}

		this.simW = nextW
		this.simH = nextH
		for (let i = 0; i < 2; i++) {
			let pt = this.makeSimTex(nextW, nextH)
			let wt = this.makeSimTex(nextW, nextH)
			const mfbo = gl.createFramebuffer()!
			gl.bindFramebuffer(gl.FRAMEBUFFER, mfbo)
			gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, pt, 0)
			gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, wt, 0)
			gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1])

			if (this.useFloat && gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
				this.useFloat = false
				gl.deleteTexture(pt)
				gl.deleteTexture(wt)
				pt = this.makeSimTex(nextW, nextH)
				wt = this.makeSimTex(nextW, nextH)
				gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, pt, 0)
				gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, wt, 0)
				gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1])
			}

			const wfbo = gl.createFramebuffer()!
			gl.bindFramebuffer(gl.FRAMEBUFFER, wfbo)
			gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, wt, 0)

			this.pigTex[i] = pt
			this.watTex[i] = wt
			this.mrtFbo[i] = mfbo
			this.watOnlyFbo[i] = wfbo
		}
		this.clear()
	}

	public clear(): void {
		const gl = this.gl
		for (let i = 0; i < 2; i++) {
			if (!this.mrtFbo[i]) continue
			gl.bindFramebuffer(gl.FRAMEBUFFER, this.mrtFbo[i])
			gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1])
			gl.clearBufferfv(gl.COLOR, 0, new Float32Array([0, 0, 0, 0]))
			gl.clearBufferfv(gl.COLOR, 1, new Float32Array([0, 0.5, 0.5, 0]))
		}
		gl.bindFramebuffer(gl.FRAMEBUFFER, null)
		this.readIdx = 0
		this.active = false
		this.wetnessEnergy = 0
	}

	public getStatus(): WetPaperStatus {
		return {
			active: this.active,
			wetnessPct: Math.round(Math.max(0, Math.min(1, this.wetnessEnergy)) * 100),
			paused: this.paused,
			keepWet: this.keepWet,
			showWaterSheen: this.showWaterSheen
		}
	}

	public isActive(): boolean {
		return this.active
	}

	public setPaused(paused: boolean): void {
		this.paused = paused
	}

	public setKeepWet(keepWet: boolean): void {
		this.keepWet = keepWet
		if (keepWet && this.active) {
			this.wetnessEnergy = Math.max(this.wetnessEnergy, 0.55)
		}
	}

	public setShowWaterSheen(show: boolean): void {
		this.showWaterSheen = show
	}

	public getPigmentTexture(): WebGLTexture | null {
		return this.pigTex[this.readIdx]
	}

	public getWaterTexture(): WebGLTexture | null {
		return this.watTex[this.readIdx]
	}

	public getLastParams(): WetPaperStepParams | null {
		return this.lastParams
	}

	public injectStroke(opts: {
		strokeTex: WebGLTexture
		strokePhysTex: WebGLTexture
		strokeFlowTex: WebGLTexture
		workTex?: WebGLTexture | null
		injectWeight: number
		waterBoost: number
		waterMode: 0 | 1 | 2
		wetRegionOnly?: boolean
		redissolveStrength?: number
		params: WetPaperStepParams
	}): WebGLTexture | null {
		const gl = this.gl
		const prevReadIdx = this.readIdx
		const writeIdx: 0 | 1 = prevReadIdx === 0 ? 1 : 0
		gl.disable(gl.BLEND)
		gl.bindVertexArray(this.vao)
		gl.bindFramebuffer(gl.FRAMEBUFFER, this.mrtFbo[writeIdx])
		gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1])
		gl.viewport(0, 0, this.simW, this.simH)
		gl.useProgram(this.progInject)

		gl.activeTexture(gl.TEXTURE0)
		gl.bindTexture(gl.TEXTURE_2D, this.pigTex[prevReadIdx])
		gl.activeTexture(gl.TEXTURE1)
		gl.bindTexture(gl.TEXTURE_2D, this.watTex[prevReadIdx])
		gl.activeTexture(gl.TEXTURE2)
		gl.bindTexture(gl.TEXTURE_2D, opts.strokeTex)
		gl.activeTexture(gl.TEXTURE3)
		gl.bindTexture(gl.TEXTURE_2D, opts.strokePhysTex)
		gl.activeTexture(gl.TEXTURE4)
		gl.bindTexture(gl.TEXTURE_2D, opts.strokeFlowTex)
		gl.activeTexture(gl.TEXTURE5)
		gl.bindTexture(gl.TEXTURE_2D, opts.workTex ?? this.dummyZeroTex)

		gl.uniform1i(this.getLoc(this.progInject, 'uPrevPigmentTex'), 0)
		gl.uniform1i(this.getLoc(this.progInject, 'uPrevWaterTex'), 1)
		gl.uniform1i(this.getLoc(this.progInject, 'uStrokeTex'), 2)
		gl.uniform1i(this.getLoc(this.progInject, 'uStrokePhysTex'), 3)
		gl.uniform1i(this.getLoc(this.progInject, 'uStrokeFlowTex'), 4)
		gl.uniform1i(this.getLoc(this.progInject, 'uWorkTex'), 5)
		gl.uniform1f(this.getLoc(this.progInject, 'uInjectWeight'), opts.injectWeight)
		gl.uniform1f(this.getLoc(this.progInject, 'uWaterBoost'), opts.waterBoost)
		gl.uniform1i(this.getLoc(this.progInject, 'uWaterMode'), opts.waterMode)
		gl.uniform1i(this.getLoc(this.progInject, 'uWetRegionOnly'), opts.wetRegionOnly ? 1 : 0)
		gl.uniform1f(this.getLoc(this.progInject, 'uRedissolveStrength'), opts.redissolveStrength ?? 0)

		gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
		gl.bindFramebuffer(gl.FRAMEBUFFER, null)

		this.readIdx = writeIdx
		this.active = true
		if (opts.waterMode === 2) {
			// Clean Water Brush leaves a full relaxed wet-paper basin ready for pigment diffusion
			this.wetnessEnergy = Math.max(this.wetnessEnergy, 0.94)
		} else {
			this.wetnessEnergy = Math.min(1, Math.max(this.wetnessEnergy, 0.58) + opts.waterBoost * 0.32)
		}
		this.lastParams = opts.params
		return this.watTex[prevReadIdx]
	}

	/**
	 * Applies 1:1 pigment-conserving restoration onto `workFbo` when either:
	 * - `restoreMode === 0`: dry-mode watercolor pixels inside a wet puddle transferred into WetPaperSim
	 * - `restoreMode === 1`: Clean Water Brush re-dissolved a fraction of dried paint into WetPaperSim
	 */
	public applyMaskRestore(opts: {
		targetFbo: WebGLFramebuffer
		canvasW: number
		canvasH: number
		restoreMode: 0 | 1
		baseTex: WebGLTexture
		newWorkTex: WebGLTexture
		maskTex: WebGLTexture
		physTex: WebGLTexture
		waterBoost: number
		redissolveStrength: number
	}): void {
		const gl = this.gl
		gl.disable(gl.BLEND)
		gl.bindVertexArray(this.vao)
		gl.bindFramebuffer(gl.FRAMEBUFFER, opts.targetFbo)
		gl.viewport(0, 0, opts.canvasW, opts.canvasH)
		gl.useProgram(this.progMaskRestore)

		gl.activeTexture(gl.TEXTURE0)
		gl.bindTexture(gl.TEXTURE_2D, opts.baseTex)
		gl.activeTexture(gl.TEXTURE1)
		gl.bindTexture(gl.TEXTURE_2D, opts.newWorkTex)
		gl.activeTexture(gl.TEXTURE2)
		gl.bindTexture(gl.TEXTURE_2D, opts.maskTex)
		gl.activeTexture(gl.TEXTURE3)
		gl.bindTexture(gl.TEXTURE_2D, opts.physTex)

		gl.uniform1i(this.getLoc(this.progMaskRestore, 'uBaseTex'), 0)
		gl.uniform1i(this.getLoc(this.progMaskRestore, 'uNewWorkTex'), 1)
		gl.uniform1i(this.getLoc(this.progMaskRestore, 'uMaskTex'), 2)
		gl.uniform1i(this.getLoc(this.progMaskRestore, 'uPhysTex'), 3)
		gl.uniform1i(this.getLoc(this.progMaskRestore, 'uRestoreMode'), opts.restoreMode)
		gl.uniform1f(this.getLoc(this.progMaskRestore, 'uWaterBoost'), opts.waterBoost)
		gl.uniform1f(this.getLoc(this.progMaskRestore, 'uRedissolveStrength'), opts.redissolveStrength)

		gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
		gl.bindFramebuffer(gl.FRAMEBUFFER, null)
	}

	public reWetMist(amount = 0.42, params?: WetPaperStepParams): void {
		const gl = this.gl
		const writeIdx: 0 | 1 = this.readIdx === 0 ? 1 : 0
		gl.disable(gl.BLEND)
		gl.bindVertexArray(this.vao)
		gl.bindFramebuffer(gl.FRAMEBUFFER, this.watOnlyFbo[writeIdx])
		gl.viewport(0, 0, this.simW, this.simH)
		gl.useProgram(this.progMist)
		gl.activeTexture(gl.TEXTURE0)
		gl.bindTexture(gl.TEXTURE_2D, this.watTex[this.readIdx])
		gl.uniform1i(this.getLoc(this.progMist, 'uPrevWaterTex'), 0)
		gl.uniform1f(this.getLoc(this.progMist, 'uMistAmount'), amount)
		gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
		// Copy pigment texture straight across to keep readIdx synced
		gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.mrtFbo[this.readIdx])
		gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.mrtFbo[writeIdx])
		gl.readBuffer(gl.COLOR_ATTACHMENT0)
		gl.drawBuffers([gl.COLOR_ATTACHMENT0])
		gl.blitFramebuffer(
			0,
			0,
			this.simW,
			this.simH,
			0,
			0,
			this.simW,
			this.simH,
			gl.COLOR_BUFFER_BIT,
			gl.NEAREST
		)
		gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1])
		gl.bindFramebuffer(gl.FRAMEBUFFER, null)
		this.readIdx = writeIdx
		this.active = true
		this.wetnessEnergy = Math.max(this.wetnessEnergy, amount)
		if (params) this.lastParams = params
	}

	/**
	 * Advances live wet-paper diffusion by one display frame (~0.35 ms on half-res FBO).
	 * Returns `'still-wet'` while fluid is moving, or `'settled'` when Smart Auto-Settle
	 * finishes drying and is ready to bake cleanly into `workFbo`.
	 */
	public step(
		dtSec: number,
		overrideParams?: WetPaperStepParams
	): 'idle' | 'still-wet' | 'settled' {
		if (!this.active) return 'idle'
		if (this.paused) return 'still-wet'
		const p = overrideParams ?? this.lastParams
		if (!p) return 'idle'
		this.lastParams = p

		const clampedDt = Math.max(0.004, Math.min(0.05, dtSec))
		// Non-linear drying curve: dryingSpeed 0.06 (Water Brush) -> ~25s relaxed pre-wet window,
		// dryingSpeed 0.48 (Soft Wet Blush) -> ~3.1s natural settle, 0.85 -> ~1.4s fast settle.
		const evapPerSec = 0.024 + Math.pow(Math.max(0, Math.min(1, p.dryingSpeed)), 1.45) * 0.85
		const evapStep = evapPerSec * clampedDt

		const gl = this.gl
		const writeIdx: 0 | 1 = this.readIdx === 0 ? 1 : 0
		gl.disable(gl.BLEND)
		gl.bindVertexArray(this.vao)
		gl.bindFramebuffer(gl.FRAMEBUFFER, this.mrtFbo[writeIdx])
		gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1])
		gl.viewport(0, 0, this.simW, this.simH)
		gl.useProgram(this.progStep)

		gl.activeTexture(gl.TEXTURE0)
		gl.bindTexture(gl.TEXTURE_2D, this.pigTex[this.readIdx])
		gl.activeTexture(gl.TEXTURE1)
		gl.bindTexture(gl.TEXTURE_2D, this.watTex[this.readIdx])
		gl.activeTexture(gl.TEXTURE2)
		gl.bindTexture(gl.TEXTURE_2D, p.paperTex)

		gl.uniform1i(this.getLoc(this.progStep, 'uPigmentTex'), 0)
		gl.uniform1i(this.getLoc(this.progStep, 'uWaterTex'), 1)
		gl.uniform1i(this.getLoc(this.progStep, 'uPaperTex'), 2)
		gl.uniform2f(this.getLoc(this.progStep, 'uSimTexel'), 1 / this.simW, 1 / this.simH)
		gl.uniform2f(this.getLoc(this.progStep, 'uCanvasSize'), p.canvasW, p.canvasH)
		gl.uniform1f(this.getLoc(this.progStep, 'uPaperScale'), p.paperScale)
		gl.uniform1f(this.getLoc(this.progStep, 'uPaperTooth'), p.paperTooth)
		gl.uniform1f(this.getLoc(this.progStep, 'uPaperAbsorbency'), p.paperAbsorbency)
		gl.uniform1f(this.getLoc(this.progStep, 'uBleedSpeed'), p.bleedSpeed)
		gl.uniform1f(this.getLoc(this.progStep, 'uBackrunBloom'), p.backrunBloom)
		gl.uniform2f(this.getLoc(this.progStep, 'uGravityVec'), p.gravityVec[0], p.gravityVec[1])
		gl.uniform1f(this.getLoc(this.progStep, 'uEvapRate'), evapStep)
		gl.uniform1i(this.getLoc(this.progStep, 'uKeepWet'), this.keepWet ? 1 : 0)

		gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
		gl.bindFramebuffer(gl.FRAMEBUFFER, null)
		this.readIdx = writeIdx

		if (!this.keepWet) {
			this.wetnessEnergy = Math.max(0, this.wetnessEnergy - evapStep * 0.92)
			if (this.wetnessEnergy <= 0.015) {
				return 'settled'
			}
		}
		return 'still-wet'
	}

	/**
	 * Composites dried `workTex` + live wet `pigmentTex` into `targetFbo` (either `null` for
	 * flipped canvas presentation or `baseFbo`/`workFbo` for baking on `Dry Now` / Auto-Settle).
	 */
	public compositeWithWork(opts: {
		targetFbo: WebGLFramebuffer | null
		workTex: WebGLTexture
		canvasW: number
		canvasH: number
		flipY: boolean
		depositFactor?: number
		previewWaterTex?: WebGLTexture | null
		previewWaterAmt?: number
		params?: WetPaperStepParams
	}): void {
		const p = opts.params ?? this.lastParams
		if (!p || !this.pigTex[this.readIdx] || !this.watTex[this.readIdx]) return
		const gl = this.gl
		gl.disable(gl.BLEND)
		gl.bindVertexArray(this.vao)
		gl.bindFramebuffer(gl.FRAMEBUFFER, opts.targetFbo)
		gl.viewport(0, 0, opts.canvasW, opts.canvasH)
		gl.useProgram(this.progComposite)

		gl.activeTexture(gl.TEXTURE0)
		gl.bindTexture(gl.TEXTURE_2D, opts.workTex)
		gl.activeTexture(gl.TEXTURE1)
		gl.bindTexture(gl.TEXTURE_2D, this.pigTex[this.readIdx])
		gl.activeTexture(gl.TEXTURE2)
		gl.bindTexture(gl.TEXTURE_2D, this.watTex[this.readIdx])
		gl.activeTexture(gl.TEXTURE3)
		gl.bindTexture(gl.TEXTURE_2D, p.paperTex)
		gl.activeTexture(gl.TEXTURE4)
		gl.bindTexture(gl.TEXTURE_2D, opts.previewWaterTex ?? this.dummyZeroTex)

		gl.uniform1i(this.getLoc(this.progComposite, 'uWorkTex'), 0)
		gl.uniform1i(this.getLoc(this.progComposite, 'uWetPigmentTex'), 1)
		gl.uniform1i(this.getLoc(this.progComposite, 'uWetWaterTex'), 2)
		gl.uniform1i(this.getLoc(this.progComposite, 'uPaperTex'), 3)
		gl.uniform1i(this.getLoc(this.progComposite, 'uPreviewWaterTex'), 4)
		gl.uniform2f(this.getLoc(this.progComposite, 'uCanvasSize'), opts.canvasW, opts.canvasH)
		gl.uniform1f(this.getLoc(this.progComposite, 'uPaperScale'), p.paperScale)
		gl.uniform1f(this.getLoc(this.progComposite, 'uPaperTooth'), p.paperTooth)
		gl.uniform1f(this.getLoc(this.progComposite, 'uEdgePool'), p.edgePool)
		gl.uniform1f(this.getLoc(this.progComposite, 'uGranulation'), p.granulation)
		gl.uniform1f(this.getLoc(this.progComposite, 'uGlazeTransparency'), p.glazeTransparency)
		gl.uniform1f(this.getLoc(this.progComposite, 'uDepositFactor'), opts.depositFactor ?? 1)
		gl.uniform1f(this.getLoc(this.progComposite, 'uPreviewWaterAmt'), opts.previewWaterAmt ?? 0)
		gl.uniform1i(this.getLoc(this.progComposite, 'uShowWaterSheen'), this.showWaterSheen ? 1 : 0)
		gl.uniform1i(this.getLoc(this.progComposite, 'uFlipY'), opts.flipY ? 1 : 0)

		gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
		gl.bindFramebuffer(gl.FRAMEBUFFER, null)
	}

	public dispose(): void {
		const gl = this.gl
		for (let i = 0; i < 2; i++) {
			if (this.mrtFbo[i]) gl.deleteFramebuffer(this.mrtFbo[i])
			if (this.watOnlyFbo[i]) gl.deleteFramebuffer(this.watOnlyFbo[i])
			if (this.pigTex[i]) gl.deleteTexture(this.pigTex[i])
			if (this.watTex[i]) gl.deleteTexture(this.watTex[i])
		}
		gl.deleteTexture(this.dummyZeroTex)
		gl.deleteProgram(this.progInject)
		gl.deleteProgram(this.progMaskRestore)
		gl.deleteProgram(this.progMist)
		gl.deleteProgram(this.progStep)
		gl.deleteProgram(this.progComposite)
		this.uCache.clear()
	}
}
