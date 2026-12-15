// WebGPU / WASM Smart Selection Inference Worker
// ----------------------------------------------
// Description: Dedicated ES module Web Worker running local MIT/Apache-2.0 Transformers.js v4
// models (EdgeTAM / SlimSAM interactive object encoder-decoder + BiRefNet-Lite subject matting)
// on a strict serial execution queue with safe single-threaded WASM guards and fatal-crash reporting.

import { AutoModel, AutoProcessor, RawImage, env } from '@huggingface/transformers'
import { computeValidMaskFraction, decodeSamPredMaskToAlpha } from './maskDecode'
import { NEURAL_MODEL_SPECS, type NeuralModelRole } from './modelCache'

env.allowLocalModels = false
env.useBrowserCache = true

// Prevent threaded SharedArrayBuffer / nested proxy-worker Asyncify crashes in browsers without COOP/COEP
const onnxEnv = (
	env as unknown as {
		backends?: {
			onnx?: {
				wasm?: {
					numThreads?: number
					proxy?: boolean
				}
			}
		}
	}
).backends?.onnx
if (onnxEnv?.wasm) {
	onnxEnv.wasm.numThreads = 1
	onnxEnv.wasm.proxy = false
}

function postWorkerMessage(msg: NeuralWorkerResponse, transfer?: Transferable[]): void {
	const scope = globalThis as unknown as {
		postMessage: (data: unknown, transferList?: Transferable[]) => void
	}
	if (transfer) scope.postMessage(msg, transfer)
	else scope.postMessage(msg)
}

// Surface uncaught Emscripten Asyncify / WASM RuntimeErrors back to main thread immediately
// so the client can tear down the poisoned worker cleanly instead of hanging in limbo.
self.addEventListener('unhandledrejection', (ev) => {
	const reason = ev.reason instanceof Error ? ev.reason.message : String(ev.reason)
	ev.preventDefault()
	postWorkerMessage({
		type: 'fatal',
		message: reason || 'Unhandled WASM/WebGPU worker error'
	})
})

self.addEventListener('error', (ev) => {
	postWorkerMessage({
		type: 'fatal',
		message: ev.message || 'Unhandled worker runtime error'
	})
})

export type NeuralWorkerRequest =
	| {
			type: 'encode-image'
			id: number
			imageKey: string
			rgbaBuffer: ArrayBuffer
			width: number
			height: number
			preferredBackend?: 'webgpu' | 'wasm'
	  }
	| {
			type: 'decode-prompts'
			id: number
			imageKey: string
			points: Array<[number, number]>
			labels: Array<1 | 0>
			box?: [number, number, number, number]
			preferredBackend?: 'webgpu' | 'wasm'
	  }
	| {
			type: 'select-subject'
			id: number
			rgbaBuffer: ArrayBuffer
			width: number
			height: number
			preferredBackend?: 'webgpu' | 'wasm'
	  }
	| {
			type: 'dispose'
			id: number
	  }

export type NeuralWorkerResponse =
	| {
			type: 'progress'
			role: NeuralModelRole
			modelId: string
			file: string
			progress: number
			status: string
			stageLabel?: string
	  }
	| {
			type: 'encoded'
			id: number
			imageKey: string
			cached: boolean
			backend: 'webgpu' | 'wasm'
			modelId: string
	  }
	| {
			type: 'mask-result'
			id: number
			width: number
			height: number
			alphaBuffer: ArrayBuffer
			iouScore: number
			backend: 'webgpu' | 'wasm'
			modelId: string
	  }
	| {
			type: 'disposed'
			id: number
	  }
	| {
			type: 'error'
			id: number
			message: string
	  }
	| {
			type: 'fatal'
			message: string
	  }

type AnyModel = {
	get_image_embeddings?: (inputs: Record<string, unknown>) => Promise<Record<string, unknown>>
	(inputs: Record<string, unknown>): Promise<Record<string, unknown>>
	dispose?: () => Promise<void>
}

type AnyProcessor = {
	(image: RawImage, options?: Record<string, unknown>): Promise<Record<string, unknown>>
	image_processor?: {
		pad_size?: { width?: number; height?: number } | null
		size?: { width?: number; height?: number; longest_edge?: number } | null
	}
}

let detectedBackendInfo: { backend: 'webgpu' | 'wasm'; hasShaderF16: boolean } | null = null

let samModel: AnyModel | null = null
let samProcessor: AnyProcessor | null = null
let samModelId = ''
let samBackend: 'webgpu' | 'wasm' = 'wasm'

let subjectModel: AnyModel | null = null
let subjectProcessor: AnyProcessor | null = null
let subjectModelId = ''
let subjectBackend: 'webgpu' | 'wasm' = 'wasm'

interface CachedEncoding {
	imageKey: string
	width: number
	height: number
	rawImage: RawImage
	originalSizes: unknown
	reshapedInputSizes: unknown
	padW: number
	padH: number
	embeddings: Record<string, unknown>
}

let cachedEncoding: CachedEncoding | null = null

// Strict serial execution chain: Emscripten Asyncify / ORT WASM cannot handle concurrent calls
let workerQueue: Promise<void> = Promise.resolve()

async function resolveBackend(
	preferred?: 'webgpu' | 'wasm'
): Promise<{ backend: 'webgpu' | 'wasm'; hasShaderF16: boolean }> {
	if (preferred === 'wasm') return { backend: 'wasm', hasShaderF16: false }
	if (detectedBackendInfo) return detectedBackendInfo
	try {
		const nav = globalThis.navigator as Navigator & {
			gpu?: {
				requestAdapter: () => Promise<{ features?: { has: (f: string) => boolean } } | null>
			}
		}
		if (nav?.gpu && typeof nav.gpu.requestAdapter === 'function') {
			const adapter = await nav.gpu.requestAdapter()
			if (adapter) {
				const hasShaderF16 = Boolean(adapter.features?.has('shader-f16'))
				detectedBackendInfo = { backend: 'webgpu', hasShaderF16 }
				return detectedBackendInfo
			}
		}
	} catch {
		// Fall back cleanly to WASM
	}
	detectedBackendInfo = { backend: 'wasm', hasShaderF16: false }
	return detectedBackendInfo
}

function createAggregateProgressReporter(
	role: NeuralModelRole,
	modelId: string,
	modelTitle: string
) {
	const files = new Map<string, { loaded: number; total: number }>()
	let lastEmitMs = 0

	return (info: Record<string, unknown>) => {
		const status = typeof info.status === 'string' ? info.status : 'loading'
		const file = typeof info.file === 'string' ? info.file : ''
		const loaded = typeof info.loaded === 'number' ? info.loaded : 0
		const total = typeof info.total === 'number' ? info.total : 0

		if (file && total > 0) {
			files.set(file, { loaded, total })
		}

		let sumLoaded = 0
		let sumTotal = 0
		for (const f of files.values()) {
			sumLoaded += f.loaded
			sumTotal += f.total
		}

		const pct =
			sumTotal > 0
				? Math.min(99, Math.round((sumLoaded / sumTotal) * 100))
				: typeof info.progress === 'number'
					? Math.min(99, Math.round(info.progress))
					: 0

		const now = performance.now()
		if (status === 'progress' && now - lastEmitMs < 80 && pct < 99) return
		lastEmitMs = now

		const mbInfo =
			sumTotal > 1_000_000
				? ` · ${(sumLoaded / 1048576).toFixed(1)}/${(sumTotal / 1048576).toFixed(0)} MB`
				: ''
		const stageLabel =
			status === 'ready'
				? `Initializing ${modelTitle}…`
				: status === 'download' || status === 'progress' || status === 'initiate'
					? `Downloading ${modelTitle} (${pct}%${mbInfo})…`
					: `Loading ${modelTitle}…`

		postWorkerMessage({
			type: 'progress',
			role,
			modelId,
			file,
			progress: pct,
			status,
			stageLabel
		})
	}
}

function emitStage(role: NeuralModelRole, modelId: string, stageLabel: string, progress = 0) {
	postWorkerMessage({
		type: 'progress',
		role,
		modelId,
		file: '',
		progress,
		status: 'stage',
		stageLabel
	})
}

async function ensureSamModel(preferredBackend?: 'webgpu' | 'wasm'): Promise<{
	model: AnyModel
	processor: AnyProcessor
	modelId: string
	backend: 'webgpu' | 'wasm'
}> {
	if (samModel && samProcessor) {
		return { model: samModel, processor: samProcessor, modelId: samModelId, backend: samBackend }
	}
	const { backend } = await resolveBackend(preferredBackend)
	const spec = NEURAL_MODEL_SPECS['smart-object']
	const fallbackId = spec.fallbackId ?? 'Xenova/slimsam-77-uniform'

	// EdgeTAM-ONNX officially targets fp32 (38.6 MB total) across all WebGPU GPUs without shader-f16 issues;
	// on WASM CPU, SlimSAM q8 (13.2 MB) is 3x lighter and far safer inside browser WASM linear memory.
	const target =
		backend === 'webgpu'
			? { id: spec.id, title: 'EdgeTAM WebGPU', device: 'webgpu' as const, dtype: 'fp32' }
			: { id: fallbackId, title: 'SlimSAM WASM', device: 'wasm' as const, dtype: 'q8' }

	const progressCb = createAggregateProgressReporter('smart-object', target.id, target.title)
	emitStage('smart-object', target.id, `Loading ${target.title}…`, 0)
	const processor = (await AutoProcessor.from_pretrained(target.id, {
		progress_callback: progressCb
	})) as unknown as AnyProcessor
	const model = (await AutoModel.from_pretrained(target.id, {
		device: target.device,
		dtype: target.dtype as never,
		progress_callback: progressCb
	})) as unknown as AnyModel

	samModel = model
	samProcessor = processor
	samModelId = target.id
	samBackend = target.device
	return { model, processor, modelId: target.id, backend: target.device }
}

async function ensureSubjectModel(preferredBackend?: 'webgpu' | 'wasm'): Promise<{
	model: AnyModel
	processor: AnyProcessor
	modelId: string
	backend: 'webgpu' | 'wasm'
}> {
	if (subjectModel && subjectProcessor) {
		return {
			model: subjectModel,
			processor: subjectProcessor,
			modelId: subjectModelId,
			backend: subjectBackend
		}
	}
	const { backend, hasShaderF16 } = await resolveBackend(preferredBackend)
	const spec = NEURAL_MODEL_SPECS['select-subject']
	const target =
		backend === 'webgpu'
			? {
					id: spec.id,
					title: 'BiRefNet-Lite WebGPU',
					device: 'webgpu' as const,
					dtype: hasShaderF16 ? 'fp16' : 'fp32'
				}
			: {
					id: spec.id,
					title: 'BiRefNet-Lite WASM',
					device: 'wasm' as const,
					dtype: 'fp32'
				}

	const progressCb = createAggregateProgressReporter('select-subject', target.id, target.title)
	emitStage('select-subject', target.id, `Loading ${target.title}…`, 0)
	const processor = (await AutoProcessor.from_pretrained(target.id, {
		progress_callback: progressCb
	})) as unknown as AnyProcessor
	const model = (await AutoModel.from_pretrained(target.id, {
		device: target.device,
		dtype: target.dtype as never,
		progress_callback: progressCb
	})) as unknown as AnyModel

	subjectModel = model
	subjectProcessor = processor
	subjectModelId = target.id
	subjectBackend = target.device
	return { model, processor, modelId: target.id, backend: target.device }
}

function bilinearResizeAlpha(
	src: Float32Array,
	srcW: number,
	srcH: number,
	dstW: number,
	dstH: number
): Uint8Array {
	const out = new Uint8Array(dstW * dstH)
	if (srcW === dstW && srcH === dstH) {
		for (let i = 0; i < out.length; i++) {
			out[i] = Math.max(0, Math.min(255, Math.round(src[i]! * 255)))
		}
		return out
	}
	const scaleX = srcW / dstW
	const scaleY = srcH / dstH
	for (let y = 0; y < dstH; y++) {
		const fy = Math.max(0, Math.min(srcH - 1, (y + 0.5) * scaleY - 0.5))
		const y0 = Math.floor(fy)
		const y1 = Math.min(srcH - 1, y0 + 1)
		const wy = fy - y0
		for (let x = 0; x < dstW; x++) {
			const fx = Math.max(0, Math.min(srcW - 1, (x + 0.5) * scaleX - 0.5))
			const x0 = Math.floor(fx)
			const x1 = Math.min(srcW - 1, x0 + 1)
			const wx = fx - x0
			const v00 = src[y0 * srcW + x0]!
			const v10 = src[y0 * srcW + x1]!
			const v01 = src[y1 * srcW + x0]!
			const v11 = src[y1 * srcW + x1]!
			const v = (v00 * (1 - wx) + v10 * wx) * (1 - wy) + (v01 * (1 - wx) + v11 * wx) * wy
			out[y * dstW + x] = Math.max(0, Math.min(255, Math.round(v * 255)))
		}
	}
	return out
}

function extractFloatMaskFromTensor(tensor: {
	dims: number[]
	data: ArrayLike<number | boolean>
}): { data: Float32Array; width: number; height: number } {
	const dims = tensor.dims
	const h = dims[dims.length - 2] ?? 1
	const w = dims[dims.length - 1] ?? 1
	const raw = tensor.data
	const count = w * h
	const out = new Float32Array(count)
	let minV = Infinity
	let maxV = -Infinity
	for (let i = 0; i < count; i++) {
		const v = Number(raw[i] ?? 0)
		out[i] = v
		if (v < minV) minV = v
		if (v > maxV) maxV = v
	}
	if (minV < -0.05 || maxV > 1.05) {
		for (let i = 0; i < count; i++) {
			out[i] = 1 / (1 + Math.exp(-out[i]!))
		}
	}
	return { data: out, width: w, height: h }
}

async function handleRequest(msg: NeuralWorkerRequest): Promise<void> {
	if (msg.type === 'dispose') {
		cachedEncoding = null
		if (samModel?.dispose) await samModel.dispose()
		if (subjectModel?.dispose) await subjectModel.dispose()
		samModel = null
		samProcessor = null
		subjectModel = null
		subjectProcessor = null
		postWorkerMessage({ type: 'disposed', id: msg.id })
		return
	}

	if (msg.type === 'encode-image') {
		if (cachedEncoding && cachedEncoding.imageKey === msg.imageKey) {
			postWorkerMessage({
				type: 'encoded',
				id: msg.id,
				imageKey: msg.imageKey,
				cached: true,
				backend: samBackend,
				modelId: samModelId
			})
			return
		}
		const { model, processor, modelId, backend } = await ensureSamModel(msg.preferredBackend)
		emitStage('smart-object', modelId, `Encoding image (${backend.toUpperCase()})…`, 100)
		const rawRgba = new RawImage(new Uint8ClampedArray(msg.rgbaBuffer), msg.width, msg.height, 4)
		const rawRgb = rawRgba.rgb()
		const inputs = await processor(rawRgb)
		const embeddings = model.get_image_embeddings
			? await model.get_image_embeddings({ pixel_values: inputs.pixel_values })
			: { pixel_values: inputs.pixel_values }

		const ip = processor.image_processor
		const padW = ip?.pad_size?.width ?? ip?.size?.width ?? ip?.size?.longest_edge ?? 1024
		const padH = ip?.pad_size?.height ?? ip?.size?.height ?? ip?.size?.longest_edge ?? 1024

		cachedEncoding = {
			imageKey: msg.imageKey,
			width: msg.width,
			height: msg.height,
			rawImage: rawRgb,
			originalSizes: inputs.original_sizes,
			reshapedInputSizes: inputs.reshaped_input_sizes,
			padW,
			padH,
			embeddings
		}
		postWorkerMessage({
			type: 'encoded',
			id: msg.id,
			imageKey: msg.imageKey,
			cached: false,
			backend,
			modelId
		})
		return
	}

	if (msg.type === 'decode-prompts') {
		if (!cachedEncoding || cachedEncoding.imageKey !== msg.imageKey) {
			throw new Error('Image embeddings not cached; encode image first.')
		}
		const { model, processor, modelId, backend } = await ensureSamModel(msg.preferredBackend)
		const promptOpts: Record<string, unknown> = {}
		if (msg.points.length > 0) {
			promptOpts.input_points = [[msg.points]]
			promptOpts.input_labels = [[msg.labels]]
		}
		if (msg.box) {
			// SamImageProcessor expects 3D [batch=1, num_boxes=1, 4]
			promptOpts.input_boxes = [[msg.box]]
		}
		const promptInputs = await processor(cachedEncoding.rawImage, promptOpts)
		const outputs = await model({
			...cachedEncoding.embeddings,
			...(promptInputs.input_points ? { input_points: promptInputs.input_points } : {}),
			...(promptInputs.input_labels ? { input_labels: promptInputs.input_labels } : {}),
			...(promptInputs.input_boxes ? { input_boxes: promptInputs.input_boxes } : {})
		})

		const iouTensor = outputs.iou_scores as { data?: ArrayLike<number> } | undefined
		let bestIdx = 0
		let bestScore = -Infinity
		if (iouTensor?.data) {
			for (let i = 0; i < iouTensor.data.length; i++) {
				const s = Number(iouTensor.data[i] ?? 0)
				if (s > bestScore) {
					bestScore = s
					bestIdx = i
				}
			}
		} else {
			bestScore = 1
		}

		// Decode directly in pure JS from 256x256 pred_masks logits (skips heavy ONNX WASM interpolate_4d op!)
		const rawTensor = (outputs.pred_masks ?? Object.values(outputs)[0]) as {
			dims: number[]
			data: ArrayLike<number | boolean>
		}
		const { fracW, fracH } = computeValidMaskFraction(
			cachedEncoding.reshapedInputSizes,
			cachedEncoding.padW,
			cachedEncoding.padH
		)
		const alphaOut = decodeSamPredMaskToAlpha(
			rawTensor.data,
			rawTensor.dims,
			bestIdx,
			cachedEncoding.width,
			cachedEncoding.height,
			fracW,
			fracH
		)

		const buf = alphaOut.buffer as ArrayBuffer
		postWorkerMessage(
			{
				type: 'mask-result',
				id: msg.id,
				width: cachedEncoding.width,
				height: cachedEncoding.height,
				alphaBuffer: buf,
				iouScore: Number.isFinite(bestScore) ? bestScore : 0.9,
				backend,
				modelId
			},
			[buf]
		)
		return
	}

	if (msg.type === 'select-subject') {
		const { model, processor, modelId, backend } = await ensureSubjectModel(msg.preferredBackend)
		emitStage('select-subject', modelId, `Matting subject (${backend.toUpperCase()})…`, 100)
		const rawRgba = new RawImage(new Uint8ClampedArray(msg.rgbaBuffer), msg.width, msg.height, 4)
		const rawRgb = rawRgba.rgb()
		const inputs = await processor(rawRgb)
		const feedKey = 'input_image' in inputs ? 'input_image' : 'pixel_values'
		const outputs = await model({
			input_image: inputs[feedKey],
			pixel_values: inputs[feedKey]
		})
		const outTensor = (outputs.output_image ??
			outputs.logits ??
			outputs.alphas ??
			Object.values(outputs)[0]) as {
			dims: number[]
			data: ArrayLike<number | boolean>
		}
		const parsed = extractFloatMaskFromTensor(outTensor)
		const alphaOut = bilinearResizeAlpha(
			parsed.data,
			parsed.width,
			parsed.height,
			msg.width,
			msg.height
		)
		const buf = alphaOut.buffer as ArrayBuffer
		postWorkerMessage(
			{
				type: 'mask-result',
				id: msg.id,
				width: msg.width,
				height: msg.height,
				alphaBuffer: buf,
				iouScore: 1,
				backend,
				modelId
			},
			[buf]
		)
	}
}

self.addEventListener('message', (ev: MessageEvent<NeuralWorkerRequest>) => {
	const msg = ev.data
	workerQueue = workerQueue
		.then(() => handleRequest(msg))
		.catch((err) => {
			postWorkerMessage({
				type: 'error',
				id: msg.id,
				message: err instanceof Error ? err.message : String(err)
			})
		})
})
