// Local Neural Model Registry & Browser Cache Manager
// ---------------------------------------------------
// Description: MIT/Apache-2.0 local WebGPU/WASM model registry, WebGPU capability probe,
// and Transformers.js CacheStorage inspection/cleanup (0 KB app startup cost).

export type NeuralModelRole = 'smart-object' | 'select-subject'

export interface NeuralModelSpec {
	role: NeuralModelRole
	id: string
	fallbackId?: string
	label: string
	license: 'Apache-2.0' | 'MIT'
	approxSizeMb: number
	description: string
}

export const NEURAL_MODEL_SPECS: Record<NeuralModelRole, NeuralModelSpec> = {
	'smart-object': {
		role: 'smart-object',
		id: 'onnx-community/EdgeTAM-ONNX',
		fallbackId: 'Xenova/slimsam-77-uniform',
		label: 'EdgeTAM / SlimSAM (Interactive Object)',
		license: 'Apache-2.0',
		approxSizeMb: 48,
		description: 'Encodes layer once on WebGPU; < 15 ms hover & +/- pin mask decoding.'
	},
	'select-subject': {
		role: 'select-subject',
		id: 'wonfy/BiRefNet_lite-ONNX-webgpu',
		label: 'BiRefNet-Lite WebGPU (Subject & Hair)',
		license: 'MIT',
		approxSizeMb: 102,
		description: 'High-resolution 8-bit alpha matting for subjects, hair strands, and glass.'
	}
}

export const TRANSFORMERS_CACHE_NAME = 'transformers-cache'

export interface NeuralCacheSummary {
	supported: boolean
	totalBytes: number
	entryCount: number
	models: Record<NeuralModelRole, { cached: boolean; bytes: number }>
}

export async function detectWebGpuSupport(): Promise<boolean> {
	if (typeof navigator === 'undefined') return false
	const nav = navigator as Navigator & {
		gpu?: { requestAdapter: () => Promise<unknown | null> }
	}
	if (!nav.gpu || typeof nav.gpu.requestAdapter !== 'function') return false
	try {
		const adapter = await nav.gpu.requestAdapter()
		return Boolean(adapter)
	} catch {
		return false
	}
}

export async function getNeuralCacheSummary(): Promise<NeuralCacheSummary> {
	const empty: NeuralCacheSummary = {
		supported: false,
		totalBytes: 0,
		entryCount: 0,
		models: {
			'smart-object': { cached: false, bytes: 0 },
			'select-subject': { cached: false, bytes: 0 }
		}
	}
	if (typeof caches === 'undefined') return empty
	try {
		const hasCache = await caches.has(TRANSFORMERS_CACHE_NAME)
		if (!hasCache) return { ...empty, supported: true }
		const cache = await caches.open(TRANSFORMERS_CACHE_NAME)
		const keys = await cache.keys()
		let totalBytes = 0
		const perRole: Record<NeuralModelRole, { cached: boolean; bytes: number }> = {
			'smart-object': { cached: false, bytes: 0 },
			'select-subject': { cached: false, bytes: 0 }
		}

		for (const req of keys) {
			const url = req.url.toLowerCase()
			let size = 0
			try {
				const res = await cache.match(req)
				const cl = res?.headers.get('content-length')
				if (cl) size = Number.parseInt(cl, 10) || 0
			} catch {
				// Ignore unreadable entry headers
			}
			totalBytes += size
			if (url.includes('edgetam') || url.includes('slimsam')) {
				perRole['smart-object'].cached = true
				perRole['smart-object'].bytes += size
			}
			if (url.includes('birefnet')) {
				perRole['select-subject'].cached = true
				perRole['select-subject'].bytes += size
			}
		}

		return {
			supported: true,
			totalBytes,
			entryCount: keys.length,
			models: perRole
		}
	} catch {
		return empty
	}
}

export async function clearNeuralModelCache(): Promise<boolean> {
	if (typeof caches === 'undefined') return false
	try {
		return await caches.delete(TRANSFORMERS_CACHE_NAME)
	} catch {
		return false
	}
}
