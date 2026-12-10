// Pricing & Dimensions
// --------------------
// Description: Verified Nano Banana 3 token pricing, aspect ratios, resolution tiers, and cost estimates.

import type { AspectRatio, ReasoningEffort, ResolutionTier } from './types'

export const PROMPT_COST_PER_TOKEN = 1.5 / 1_000_000
export const TEXT_OUTPUT_COST_PER_TOKEN = 7.5 / 1_000_000
export const IMAGE_OUTPUT_COST_PER_TOKEN = 30.0 / 1_000_000
export const WEB_SEARCH_SURCHARGE_USD = 0.014

export const RESOLUTION_TIERS: ResolutionTier[] = ['0.5K', '1K', '2K', '4K', '8K']

export const ASPECT_RATIOS: AspectRatio[] = [
	'1:1',
	'16:9',
	'9:16',
	'4:3',
	'3:4',
	'3:2',
	'2:3',
	'4:5',
	'5:4',
	'21:9',
	'4:1',
	'1:4',
	'8:1',
	'1:8'
]

export const IMAGE_TOKENS_BY_TIER: Record<ResolutionTier, number> = {
	'0.5K': 560,
	'1K': 1120,
	'2K': 2240,
	'4K': 3760,
	'8K': 11340
}

const LONG_EDGE_BY_TIER: Record<ResolutionTier, number> = {
	'0.5K': 512,
	'1K': 1024,
	'2K': 2048,
	'4K': 4096,
	'8K': 8192
}

const REASONING_TOKENS_BY_EFFORT: Record<ReasoningEffort, number> = {
	none: 0,
	minimal: 220,
	high: 1800
}

export function computeCanvasDims(
	aspectRatio: AspectRatio,
	tier: ResolutionTier
): { width: number; height: number } {
	const [rwStr, rhStr] = aspectRatio.split(':')
	const rw = Math.max(1, Number(rwStr) || 1)
	const rh = Math.max(1, Number(rhStr) || 1)
	const base = LONG_EDGE_BY_TIER[tier]

	if (rw === rh) return { width: base, height: base }
	if (rw > rh) {
		const w = Math.round((base * Math.sqrt(rw / rh)) / 16) * 16
		const h = Math.round((w * rh) / rw / 16) * 16
		return { width: Math.max(128, w), height: Math.max(128, h) }
	}
	const h = Math.round((base * Math.sqrt(rh / rw)) / 16) * 16
	const w = Math.round((h * rw) / rh / 16) * 16
	return { width: Math.max(128, w), height: Math.max(128, h) }
}

export function computeUsageCostUsd(params: {
	promptTokens: number
	reasoningTokens: number
	imageTokens: number
	webSearch?: boolean
}): number {
	const prompt = params.promptTokens * PROMPT_COST_PER_TOKEN
	const reasoning = params.reasoningTokens * TEXT_OUTPUT_COST_PER_TOKEN
	const images = params.imageTokens * IMAGE_OUTPUT_COST_PER_TOKEN
	const search = params.webSearch ? WEB_SEARCH_SURCHARGE_USD : 0
	return Number((prompt + reasoning + images + search).toFixed(6))
}

export function estimateRequestCost(params: {
	resolution: ResolutionTier
	layerCount?: number
	effort: ReasoningEffort
	webSearch: boolean
	promptChars?: number
}): number {
	const count = Math.max(1, params.layerCount ?? 1)
	const promptTokens = Math.max(30, Math.ceil((params.promptChars ?? 160) / 4))
	const reasoningTokens =
		REASONING_TOKENS_BY_EFFORT[params.effort] * (count > 1 ? 2 : 1)
	const imageTokens = IMAGE_TOKENS_BY_TIER[params.resolution] * count
	return computeUsageCostUsd({
		promptTokens,
		reasoningTokens,
		imageTokens,
		webSearch: params.webSearch
	})
}

export function formatUsd(amount: number): string {
	if (!Number.isFinite(amount) || amount <= 0) return '$0.000'
	if (amount < 0.01) return `$${amount.toFixed(4)}`
	return `$${amount.toFixed(3)}`
}

