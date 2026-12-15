// Main-Thread Async Facade for the Local Neural Selection Worker
// --------------------------------------------------------------
// Description: Lazy-spawns neuralWorker.ts on first user invocation (0 KB startup overhead),
// tracks aggregated model download progress, handles clean cancellation & fatal WASM/WebGPU
// crash recovery (automatically restarting in clean WASM mode if WebGPU faults).

import type { NeuralModelRole } from './modelCache'
import type { NeuralWorkerRequest, NeuralWorkerResponse } from './neuralWorker'

export interface NeuralProgressEvent {
	role: NeuralModelRole
	modelId: string
	file: string
	progress: number
	status: string
	stageLabel?: string
}

export interface NeuralMaskOutput {
	width: number
	height: number
	alpha: Uint8Array
	iouScore: number
	backend: 'webgpu' | 'wasm'
	modelId: string
}

export class NeuralCancelledError extends Error {
	constructor() {
		super('Selection cancelled')
		this.name = 'NeuralCancelledError'
	}
}

type PendingResolver = {
	resolve: (res: NeuralWorkerResponse) => void
	reject: (err: Error) => void
	timer: ReturnType<typeof setTimeout>
}

let workerInstance: Worker | null = null
let nextReqId = 1
let forceWasmBackend = false
const pendingMap = new Map<number, PendingResolver>()
const progressListeners = new Set<(ev: NeuralProgressEvent) => void>()

export function subscribeNeuralProgress(fn: (ev: NeuralProgressEvent) => void): () => void {
	progressListeners.add(fn)
	return () => progressListeners.delete(fn)
}

function rejectAllPending(err: Error) {
	for (const p of pendingMap.values()) {
		clearTimeout(p.timer)
		p.reject(err)
	}
	pendingMap.clear()
}

function terminateWorker(reasonErr: Error) {
	if (workerInstance) {
		workerInstance.terminate()
		workerInstance = null
	}
	rejectAllPending(reasonErr)
}

function getWorker(): Worker {
	if (typeof Worker === 'undefined') {
		throw new Error('Web Workers are unavailable in this runtime')
	}
	if (!workerInstance) {
		workerInstance = new Worker(new URL('./neuralWorker.ts', import.meta.url), {
			type: 'module'
		})
		workerInstance.addEventListener('message', (ev: MessageEvent<NeuralWorkerResponse>) => {
			const msg = ev.data
			if (msg.type === 'progress') {
				for (const listener of progressListeners) {
					listener({
						role: msg.role,
						modelId: msg.modelId,
						file: msg.file,
						progress: msg.progress,
						status: msg.status,
						stageLabel: msg.stageLabel
					})
				}
				return
			}
			if (msg.type === 'fatal') {
				terminateWorker(new Error(msg.message || 'Local vision runtime crashed'))
				return
			}
			const pending = pendingMap.get(msg.id)
			if (!pending) return
			clearTimeout(pending.timer)
			pendingMap.delete(msg.id)
			if (msg.type === 'error') {
				pending.reject(new Error(msg.message))
			} else {
				pending.resolve(msg)
			}
		})
		workerInstance.addEventListener('error', (err) => {
			terminateWorker(new Error(err.message || 'Neural selection worker crashed'))
		})
	}
	return workerInstance
}

function callWorker(
	req: NeuralWorkerRequest,
	transfer: Transferable[] = [],
	timeoutMs = 120_000
): Promise<NeuralWorkerResponse> {
	const w = getWorker()
	return new Promise((resolve, reject) => {
		const timer = setTimeout(() => {
			pendingMap.delete(req.id)
			terminateWorker(new Error('Local vision model timed out'))
		}, timeoutMs)
		pendingMap.set(req.id, { resolve, reject, timer })
		w.postMessage(req, transfer)
	})
}

async function runWithBackendFallback<T>(
	fn: (preferredBackend: 'webgpu' | 'wasm' | undefined) => Promise<T>
): Promise<T> {
	if (forceWasmBackend) {
		return fn('wasm')
	}
	try {
		return await fn('webgpu')
	} catch (err) {
		if (err instanceof NeuralCancelledError) throw err
		// WebGPU or WASM heap faulted — tear down any poisoned worker and retry cleanly on single-threaded WASM
		forceWasmBackend = true
		terminateWorker(err instanceof Error ? err : new Error(String(err)))
		return fn('wasm')
	}
}

export async function encodeImageInWorker(
	imageKey: string,
	rgba: Uint8ClampedArray,
	width: number,
	height: number
): Promise<{ cached: boolean; backend: 'webgpu' | 'wasm'; modelId: string }> {
	return runWithBackendFallback(async (preferredBackend) => {
		const copy = new Uint8Array(rgba.byteLength)
		copy.set(rgba)
		const id = nextReqId++
		const res = await callWorker(
			{
				type: 'encode-image',
				id,
				imageKey,
				rgbaBuffer: copy.buffer,
				width,
				height,
				preferredBackend
			},
			[copy.buffer],
			120_000
		)
		if (res.type !== 'encoded') throw new Error('Unexpected worker response for encode-image')
		return { cached: res.cached, backend: res.backend, modelId: res.modelId }
	})
}

export async function decodeSmartObjectInWorker(
	imageKey: string,
	points: Array<[number, number]>,
	labels: Array<1 | 0>,
	box?: [number, number, number, number]
): Promise<NeuralMaskOutput> {
	const id = nextReqId++
	const res = await callWorker(
		{
			type: 'decode-prompts',
			id,
			imageKey,
			points,
			labels,
			...(box ? { box } : {}),
			preferredBackend: forceWasmBackend ? 'wasm' : undefined
		},
		[],
		30_000
	)
	if (res.type !== 'mask-result') throw new Error('Unexpected worker response for decode-prompts')
	return {
		width: res.width,
		height: res.height,
		alpha: new Uint8Array(res.alphaBuffer),
		iouScore: res.iouScore,
		backend: res.backend,
		modelId: res.modelId
	}
}

export async function runLocalSubjectMatte(
	rgba: Uint8ClampedArray,
	width: number,
	height: number
): Promise<NeuralMaskOutput> {
	return runWithBackendFallback(async (preferredBackend) => {
		const copy = new Uint8Array(rgba.byteLength)
		copy.set(rgba)
		const id = nextReqId++
		const res = await callWorker(
			{
				type: 'select-subject',
				id,
				rgbaBuffer: copy.buffer,
				width,
				height,
				preferredBackend
			},
			[copy.buffer],
			150_000
		)
		if (res.type !== 'mask-result') throw new Error('Unexpected worker response for select-subject')
		return {
			width: res.width,
			height: res.height,
			alpha: new Uint8Array(res.alphaBuffer),
			iouScore: res.iouScore,
			backend: res.backend,
			modelId: res.modelId
		}
	})
}

/** Immediately aborts any in-flight model download or inference and terminates the worker cleanly. */
export function cancelActiveNeuralRequests(): void {
	terminateWorker(new NeuralCancelledError())
}

export async function disposeNeuralWorker(): Promise<void> {
	forceWasmBackend = false
	if (!workerInstance) return
	try {
		const id = nextReqId++
		await callWorker({ type: 'dispose', id }, [], 3000)
	} catch {
		// Ignore shutdown timeout/error
	} finally {
		terminateWorker(new NeuralCancelledError())
	}
}
