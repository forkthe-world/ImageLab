// OpenRouter Live Model Catalog Cache & Curated Offline Registry
// ---------------------------------------------------------------
// Description: Pure client-side cache, filtering, and dynamic cost estimation for OpenRouter
// image-generation and multimodal vision models (network fetching lives in src/lib/aiClient.ts).

import type { OpenRouterModelInfo } from './types'

export interface OpenRouterModelCatalog {
	fetchedAt: number
	imageModels: OpenRouterModelInfo[]
	visionModels: OpenRouterModelInfo[]
}

export const CURATED_IMAGE_MODELS: readonly OpenRouterModelInfo[] = [
	{
		id: 'google/gemini-nano-banana-3',
		name: 'Google: Nano Banana 3 (Gemini Image)',
		contextLength: 131072,
		inputModalities: ['text', 'image'],
		outputModalities: ['image', 'text'],
		promptPricePer1M: 1.5,
		completionPricePer1M: 7.5,
		imageOutputPrice: 0.0336
	},
	{
		id: 'google/gemini-nano-banana-2.1',
		name: 'Google: Nano Banana 2.1 (Fast)',
		contextLength: 131072,
		inputModalities: ['text', 'image'],
		outputModalities: ['image', 'text'],
		promptPricePer1M: 0.5,
		completionPricePer1M: 2.5,
		imageOutputPrice: 0.019
	},
	{
		id: 'black-forest-labs/flux.2-pro',
		name: 'Black Forest Labs: FLUX.2 Pro',
		contextLength: 32768,
		inputModalities: ['text', 'image'],
		outputModalities: ['image'],
		promptPricePer1M: 0,
		completionPricePer1M: 0,
		imageOutputPrice: 0.04
	},
	{
		id: 'black-forest-labs/flux.2-flex',
		name: 'Black Forest Labs: FLUX.2 Flex',
		contextLength: 32768,
		inputModalities: ['text', 'image'],
		outputModalities: ['image'],
		promptPricePer1M: 0,
		completionPricePer1M: 0,
		imageOutputPrice: 0.025
	},
	{
		id: 'openai/gpt-5-image',
		name: 'OpenAI: GPT-5 Image',
		contextLength: 128000,
		inputModalities: ['text', 'image'],
		outputModalities: ['image', 'text'],
		promptPricePer1M: 2.5,
		completionPricePer1M: 10.0,
		imageOutputPrice: 0.04
	},
	{
		id: 'bytedance-seed/seedream-4.5',
		name: 'ByteDance: Seedream 4.5',
		contextLength: 32768,
		inputModalities: ['text', 'image'],
		outputModalities: ['image'],
		promptPricePer1M: 0,
		completionPricePer1M: 0,
		imageOutputPrice: 0.03
	}
]

export const DEFAULT_VISION_MODEL = 'google/gemini-3.8-flash'

export const CURATED_VISION_MODELS: readonly OpenRouterModelInfo[] = [
	{
		id: 'google/gemini-3.8-flash',
		name: 'Google: Gemini 3.8 Flash (Fast Vision)',
		contextLength: 1048576,
		inputModalities: ['text', 'image'],
		outputModalities: ['text'],
		promptPricePer1M: 0.825,
		completionPricePer1M: 4.125
	},
	{
		id: 'google/gemini-4-hydrogen',
		name: 'Google: Gemini 4 Hydrogen (Style Bible Vision)',
		contextLength: 1048576,
		inputModalities: ['text', 'image'],
		outputModalities: ['text'],
		promptPricePer1M: 1.5,
		completionPricePer1M: 7.5
	},
	{
		id: 'google/gemini-4-neon',
		name: 'Google: Gemini 4 Neon (Deep Vision)',
		contextLength: 1048576,
		inputModalities: ['text', 'image'],
		outputModalities: ['text'],
		promptPricePer1M: 3.0,
		completionPricePer1M: 15.0
	},
	{
		id: 'anthropic/claude-sonnet-5.5',
		name: 'Anthropic: Claude Sonnet 5.5 (Vision)',
		contextLength: 1000000,
		inputModalities: ['text', 'image'],
		outputModalities: ['text'],
		promptPricePer1M: 2.0,
		completionPricePer1M: 10.0
	}
]

/**
 * Picks the best currently available non-batch vision model from a live or curated catalog.
 */
export function pickBestAvailableVisionModel(catalog: OpenRouterModelCatalog): string {
	const preferred = [
		'google/gemini-3.8-flash',
		'google/gemini-4-hydrogen',
		'google/gemini-4-neon',
		'anthropic/claude-sonnet-5.5',
		'anthropic/claude-haiku-5.5'
	]
	const liveIds = new Set(
		catalog.visionModels.filter((m) => !m.id.includes(':batch')).map((m) => m.id)
	)
	for (const id of preferred) {
		if (liveIds.has(id)) return id
	}
	const firstLive = catalog.visionModels.find((m) => !m.id.includes(':batch'))
	return firstLive?.id ?? DEFAULT_VISION_MODEL
}

const CATALOG_TTL_MS = 15 * 60 * 1000

let cachedCatalog: OpenRouterModelCatalog = {
	fetchedAt: 0,
	imageModels: [...CURATED_IMAGE_MODELS],
	visionModels: [...CURATED_VISION_MODELS]
}

export function getCachedOpenRouterModels(): OpenRouterModelCatalog {
	return cachedCatalog
}

export function isOpenRouterCatalogFresh(now = Date.now()): boolean {
	return cachedCatalog.fetchedAt > 0 && now - cachedCatalog.fetchedAt < CATALOG_TTL_MS
}

export function setCachedOpenRouterModels(catalog: OpenRouterModelCatalog): void {
	// Always ensure Nano Banana 3 & 2.1 appear at the top of imageModels
	const seen = new Set<string>()
	const mergedImages: OpenRouterModelInfo[] = []
	for (const pinned of CURATED_IMAGE_MODELS.slice(0, 2)) {
		const live = catalog.imageModels.find((m) => m.id === pinned.id)
		mergedImages.push(live ?? pinned)
		seen.add(pinned.id)
	}
	for (const m of catalog.imageModels) {
		if (!seen.has(m.id)) {
			seen.add(m.id)
			mergedImages.push(m)
		}
	}
	cachedCatalog = {
		fetchedAt: catalog.fetchedAt,
		imageModels: mergedImages.length > 0 ? mergedImages : [...CURATED_IMAGE_MODELS],
		visionModels:
			catalog.visionModels.length > 0 ? catalog.visionModels : [...CURATED_VISION_MODELS]
	}
}

function safeNonNegFloat(raw: unknown): number | undefined {
	if (raw === null || raw === undefined || raw === '') return undefined
	const v = Number(raw)
	return Number.isFinite(v) && v >= 0 ? v : undefined
}

export function parseOpenRouterModelsPayload(rawList: unknown): {
	imageModels: OpenRouterModelInfo[]
	visionModels: OpenRouterModelInfo[]
} {
	if (!Array.isArray(rawList)) {
		return {
			imageModels: [...CURATED_IMAGE_MODELS],
			visionModels: [...CURATED_VISION_MODELS]
		}
	}

	const imageModels: OpenRouterModelInfo[] = []
	const visionModels: OpenRouterModelInfo[] = []

	for (const item of rawList) {
		if (!item || typeof item !== 'object') continue
		const rec = item as Record<string, unknown>
		const id = typeof rec.id === 'string' ? rec.id.trim() : ''
		if (!id || id.endsWith(':batch') || id.startsWith('openrouter/')) continue

		const arch =
			rec.architecture && typeof rec.architecture === 'object'
				? (rec.architecture as Record<string, unknown>)
				: {}
		const inMods = Array.isArray(arch.input_modalities)
			? arch.input_modalities.filter((x): x is string => typeof x === 'string')
			: []
		const outMods = Array.isArray(arch.output_modalities)
			? arch.output_modalities.filter((x): x is string => typeof x === 'string')
			: []
		const pricing =
			rec.pricing && typeof rec.pricing === 'object' ? (rec.pricing as Record<string, unknown>) : {}

		const promptPerToken = safeNonNegFloat(pricing.prompt) ?? 0
		const completionPerToken = safeNonNegFloat(pricing.completion) ?? 0
		const imagePrice = safeNonNegFloat(pricing.image)

		const info: OpenRouterModelInfo = {
			id,
			name: typeof rec.name === 'string' && rec.name.trim() ? rec.name.trim() : id,
			contextLength:
				typeof rec.context_length === 'number' && Number.isFinite(rec.context_length)
					? rec.context_length
					: 32768,
			inputModalities: inMods,
			outputModalities: outMods,
			promptPricePer1M: Number((promptPerToken * 1_000_000).toFixed(4)),
			completionPricePer1M: Number((completionPerToken * 1_000_000).toFixed(4)),
			...(imagePrice !== undefined && imagePrice > 0 ? { imageOutputPrice: imagePrice } : {})
		}

		if (outMods.includes('image')) {
			imageModels.push(info)
		} else if (inMods.includes('image') && outMods.includes('text')) {
			visionModels.push(info)
		}
	}

	return { imageModels, visionModels }
}

export function estimateModelImageCostUsd(modelId: string, imageCount = 1): number {
	const found =
		cachedCatalog.imageModels.find((m) => m.id === modelId) ??
		CURATED_IMAGE_MODELS.find((m) => m.id === modelId)
	if (!found) return 0.034 * imageCount
	if (found.imageOutputPrice && found.imageOutputPrice > 0) {
		return Number((found.imageOutputPrice * imageCount).toFixed(4))
	}
	return 0.034 * imageCount
}

export function formatShortModelLabel(modelId: string): string {
	if (modelId.includes('nano-banana-3')) return 'NB3'
	if (modelId.includes('nano-banana-2.1')) return 'NB2.1'
	const slug = modelId.includes('/') ? modelId.split('/')[1]! : modelId
	return slug.length > 18 ? `${slug.slice(0, 17)}…` : slug
}
