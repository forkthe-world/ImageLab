// Off-Main-Thread Inpainting Worker Client (Transferable ArrayBuffers + Abort + Node Fallback)
// --------------------------------------------------------------------------------------------
// Description: Promise client for `inpaintWorker.ts` supporting Esc cancellation, progress updates,
// zero-copy ArrayBuffer transfers, and automatic synchronous fallback in Node/unit tests.

import type { RetouchBlendMode } from '../types'
import type { InpaintWorkerMessage, InpaintWorkerRequest } from './inpaintWorker'
import {
	runGuidedPatchMatchInpaint,
	type PatchMatchOptions,
	type PatchMatchResult
} from './patchMatch'
import { solvePoissonPatch, type PoissonSolveOptions } from './poissonSolver'

let sharedWorker: Worker | null = null
let nextReqId = 1

interface PendingJob {
	resolve: (val: PatchMatchResult) => void
	reject: (err: Error) => void
	onProgress?: (progress: number, stage: string) => void
}

const pending = new Map<number, PendingJob>()

function canUseWorker(): boolean {
	return typeof Worker !== 'undefined' && typeof window !== 'undefined'
}

function getOrCreateWorker(): Worker | null {
	if (!canUseWorker()) return null
	if (sharedWorker) return sharedWorker
	try {
		const w = new Worker(new URL('./inpaintWorker.ts', import.meta.url), { type: 'module' })
		w.onmessage = (ev: MessageEvent<InpaintWorkerMessage>) => {
			const msg = ev.data
			const job = pending.get(msg.id)
			if (!job) return
			if (msg.type === 'progress') {
				job.onProgress?.(msg.progress, msg.stage)
				return
			}
			pending.delete(msg.id)
			if (msg.type === 'error') {
				job.reject(new Error(msg.message))
			} else {
				job.resolve({
					rgba: new Uint8ClampedArray(msg.rgbaBuffer),
					dirtyRect: msg.dirtyRect
				})
			}
		}
		w.onerror = (ev) => {
			const err = new Error(ev.message || 'Inpaint worker failed')
			for (const [, job] of pending) job.reject(err)
			pending.clear()
			sharedWorker?.terminate()
			sharedWorker = null
		}
		sharedWorker = w
		return w
	} catch {
		return null
	}
}

function cloneBuffer(view: Uint8ClampedArray | Uint8Array): ArrayBuffer {
	const copy = new Uint8Array(view.byteLength)
	copy.set(new Uint8Array(view.buffer, view.byteOffset, view.byteLength))
	return copy.buffer
}

export interface InpaintClientOptions extends PatchMatchOptions {
	signal?: AbortSignal
}

/** Runs Guided Multi-Scale PatchMatch + Multigrid Poisson off the main thread (or sync in Node). */
export async function runInpaintAsync(
	sourceRgba: Uint8ClampedArray,
	mask: Uint8Array,
	width: number,
	height: number,
	opts: InpaintClientOptions = {}
): Promise<PatchMatchResult> {
	if (opts.signal?.aborted) {
		throw new DOMException('Inpaint aborted', 'AbortError')
	}

	const worker = getOrCreateWorker()
	if (!worker) {
		return runGuidedPatchMatchInpaint(sourceRgba, mask, width, height, opts)
	}

	const id = nextReqId++
	const sourceBuffer = cloneBuffer(sourceRgba)
	const maskBuffer = cloneBuffer(mask)
	const targetBuffer = opts.targetRgba ? cloneBuffer(opts.targetRgba) : undefined
	const referenceBgBuffer = opts.referenceBgRgba ? cloneBuffer(opts.referenceBgRgba) : undefined

	const transfers: Transferable[] = [sourceBuffer, maskBuffer]
	if (targetBuffer) transfers.push(targetBuffer)
	if (referenceBgBuffer) transfers.push(referenceBgBuffer)

	const req: InpaintWorkerRequest = {
		id,
		op: 'patchmatch',
		width,
		height,
		sourceBuffer,
		maskBuffer,
		targetBuffer,
		referenceBgBuffer,
		diffusion: opts.diffusion,
		structureWeight: opts.structureWeight,
		quality: opts.quality,
		blendMode: opts.blendMode,
		seed: opts.seed
	}

	return new Promise<PatchMatchResult>((resolve, reject) => {
		const onAbort = () => {
			if (pending.delete(id)) {
				// Terminate busy worker on explicit Esc cancel so UI frees immediately
				sharedWorker?.terminate()
				sharedWorker = null
				reject(new DOMException('Inpaint aborted', 'AbortError'))
			}
		}
		if (opts.signal) {
			opts.signal.addEventListener('abort', onAbort, { once: true })
		}

		pending.set(id, {
			resolve: (val) => {
				opts.signal?.removeEventListener('abort', onAbort)
				resolve(val)
			},
			reject: (err) => {
				opts.signal?.removeEventListener('abort', onAbort)
				reject(err)
			},
			onProgress: opts.onProgress
		})
		worker.postMessage(req, transfers)
	})
}

export interface PoissonClientOptions extends PoissonSolveOptions {
	signal?: AbortSignal
	blendMode?: RetouchBlendMode
}

/** Runs Multigrid Screened-Poisson seamless clone (Patch Tool) off the main thread. */
export async function runPoissonPatchAsync(
	targetRgba: Uint8ClampedArray,
	donorRgba: Uint8ClampedArray,
	mask: Uint8Array,
	width: number,
	height: number,
	opts: PoissonClientOptions = {}
): Promise<Uint8ClampedArray> {
	if (opts.signal?.aborted) {
		throw new DOMException('Poisson solve aborted', 'AbortError')
	}

	const worker = getOrCreateWorker()
	if (!worker) {
		return solvePoissonPatch(targetRgba, donorRgba, mask, width, height, opts)
	}

	const id = nextReqId++
	const targetBuffer = cloneBuffer(targetRgba)
	const donorBuffer = cloneBuffer(donorRgba)
	const maskBuffer = cloneBuffer(mask)
	const referenceBgBuffer = opts.referenceBgRgba ? cloneBuffer(opts.referenceBgRgba) : undefined

	const transfers: Transferable[] = [targetBuffer, donorBuffer, maskBuffer]
	if (referenceBgBuffer) transfers.push(referenceBgBuffer)

	const req: InpaintWorkerRequest = {
		id,
		op: 'poisson',
		width,
		height,
		targetBuffer,
		donorBuffer,
		maskBuffer,
		referenceBgBuffer,
		diffusion: opts.diffusion,
		mixedGradients: opts.mixedGradients,
		blendMode: opts.blendMode
	}

	return new Promise<Uint8ClampedArray>((resolve, reject) => {
		pending.set(id, {
			resolve: (val) => resolve(val.rgba),
			reject
		})
		worker.postMessage(req, transfers)
	})
}
