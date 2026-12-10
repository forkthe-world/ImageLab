// Dual-Provider Nano Banana 3 API Client
// ---------------------------------------
// Description: Single network facade (axios) for OpenRouter chat/completions and Gemini v1beta/interactions.

import axios from 'axios'
import { computeUsageCostUsd, IMAGE_TOKENS_BY_TIER } from './pricing'
import {
	buildCutoutPrompt,
	buildExplodePrompt,
	buildGeneratePrompt,
	buildInpaintPrompt,
	buildPerceptionPrompt,
	buildRelightPolishPrompt,
	buildUpscalePrompt
} from './prompts'
import type {
	AiOutputImage,
	AiRequest,
	AiResponse,
	ApiSettings,
	OpenRouterBudget,
	ProviderId
} from './types'

export type AiErrorKind =
	'missing_key' | 'auth' | 'rate_limit' | 'validation' | 'aborted' | 'network' | 'empty_output'

export class AiClientError extends Error {
	kind: AiErrorKind
	status?: number
	constructor(kind: AiErrorKind, message: string, status?: number) {
		super(message)
		this.name = 'AiClientError'
		this.kind = kind
		this.status = status
	}
}

export interface ProviderCapabilities {
	svgLayering: boolean
	customPixelSize: boolean
	nativeHardMask: boolean
	statefulInteractionId: boolean
	resolutions: ReadonlyArray<'0.5K' | '1K' | '2K' | '4K' | '8K'>
	maxReferences: number
}

export function getProviderCapabilities(provider: ProviderId): ProviderCapabilities {
	if (provider === 'gemini-direct') {
		return {
			svgLayering: true,
			customPixelSize: true,
			nativeHardMask: true,
			statefulInteractionId: true,
			resolutions: ['0.5K', '1K', '2K', '4K', '8K'],
			maxReferences: 14
		}
	}
	return {
		svgLayering: false,
		customPixelSize: false,
		nativeHardMask: false,
		statefulInteractionId: false,
		resolutions: ['0.5K', '1K', '2K', '4K', '8K'],
		maxReferences: 14
	}
}

export function getEffectiveKey(provider: ProviderId, settings: ApiSettings): string {
	if (provider === 'gemini-direct') {
		const envKey =
			typeof import.meta !== 'undefined' && import.meta.env
				? (import.meta.env.PUBLIC_GEMINI_API_KEY as string | undefined)
				: undefined
		return (settings.geminiKey || envKey || '').trim()
	}
	const envKey =
		typeof import.meta !== 'undefined' && import.meta.env
			? (import.meta.env.PUBLIC_OPENROUTER_API_KEY as string | undefined)
			: undefined
	return (settings.openRouterKey || envKey || '').trim()
}

export async function checkOpenRouterKey(apiKey: string): Promise<OpenRouterBudget> {
	const key = apiKey.trim()
	if (!key) throw new AiClientError('missing_key', 'Missing OpenRouter API key')
	try {
		const res = await axios.get('https://openrouter.ai/api/v1/key', {
			headers: { Authorization: `Bearer ${key}` },
			timeout: 12000
		})
		const d = res.data?.data ?? {}
		return {
			label: String(d.label ?? 'OpenRouter Key'),
			limitUsd: typeof d.limit === 'number' ? d.limit : null,
			remainingUsd: typeof d.limit_remaining === 'number' ? d.limit_remaining : null,
			spendUsd: Number(d.usage ?? 0),
			resetsAt: d.limit_reset ? String(d.limit_reset) : null
		}
	} catch (err) {
		if (axios.isAxiosError(err)) {
			const status = err.response?.status
			if (status === 401 || status === 403) {
				throw new AiClientError('auth', 'Invalid or unauthorized OpenRouter API key', status)
			}
			throw new AiClientError('network', err.message, status)
		}
		throw new AiClientError('network', 'Failed to reach OpenRouter')
	}
}

function resolvePrompt(req: AiRequest): string {
	switch (req.action) {
		case 'generate':
			return buildGeneratePrompt(req.prompt, {
				transparent: req.transparent,
				brandKit: req.brandKit,
				references: req.references
			})
		case 'explode':
			return buildExplodePrompt(req.prompt, {
				layerCount: req.layerCount,
				hasSourceImage: Boolean(req.sourceImageDataUrl),
				padded: req.sourcePadded,
				brandKit: req.brandKit,
				references: req.references
			})
		case 'cutout':
			return buildCutoutPrompt(req.prompt, { padded: req.sourcePadded })
		case 'edit':
			return buildInpaintPrompt(req.prompt, {
				hasMask: Boolean(req.maskImageDataUrl),
				hasDoodle: Boolean(req.doodleImageDataUrl),
				brandKit: req.brandKit,
				references: req.references
			})
		case 'upscale':
			return buildUpscalePrompt(req.resolution)
		case 'normals':
			return buildPerceptionPrompt('normals', undefined, {
				padded: req.sourcePadded,
				hasAlpha: req.transparent
			})
		case 'depth':
			return buildPerceptionPrompt('depth', undefined, {
				padded: req.sourcePadded,
				hasAlpha: false
			})
		case 'segmentation':
			return buildPerceptionPrompt('segmentation', req.prompt, {
				padded: req.sourcePadded,
				hasAlpha: req.transparent
			})
		case 'albedo':
		case 'roughness':
		case 'metallic':
		case 'ao':
		case 'emissive':
			return buildPerceptionPrompt(req.action, undefined, {
				padded: req.sourcePadded,
				hasAlpha: req.action === 'albedo' ? req.transparent : false
			})
		case 'relight-polish':
			return buildRelightPolishPrompt(req.prompt, {
				padded: req.sourcePadded,
				hasUnlitReference: Boolean(req.references && req.references.length > 0)
			})
		case 'svg_layering':
			return req.prompt
	}
}

function parseDataUrlParts(dataUrl: string): { mimeType: string; base64: string } {
	const m = /^data:([^;]+);base64,(.+)$/i.exec(dataUrl)
	if (m) return { mimeType: m[1], base64: m[2] }
	return { mimeType: 'image/png', base64: dataUrl }
}

async function runViaOpenRouter(
	req: AiRequest,
	settings: ApiSettings,
	apiKey: string,
	signal?: AbortSignal
): Promise<AiResponse> {
	const t0 = performance.now()
	const promptText = resolvePrompt(req)

	const userContent: Array<Record<string, unknown>> = []
	if (req.sourceImageDataUrl) {
		userContent.push({ type: 'image_url', image_url: { url: req.sourceImageDataUrl } })
	}
	if (req.maskImageDataUrl) {
		userContent.push({ type: 'image_url', image_url: { url: req.maskImageDataUrl } })
	}
	if (req.doodleImageDataUrl) {
		userContent.push({ type: 'image_url', image_url: { url: req.doodleImageDataUrl } })
	}
	for (const ref of (req.references ?? []).filter((r) => r.enabled).slice(0, 14)) {
		userContent.push({ type: 'image_url', image_url: { url: ref.dataUrl } })
	}
	userContent.push({ type: 'text', text: promptText })

	const messages: Array<Record<string, unknown>> = []
	if (req.continueConversation && req.conversation && req.conversation.length > 0) {
		const recent = req.conversation.slice(-4)
		for (const turn of recent) {
			if (turn.role === 'user') {
				messages.push({ role: 'user', content: turn.text })
			} else {
				const assistantMsg: Record<string, unknown> = {
					role: 'assistant',
					content: turn.text || ''
				}
				if (turn.reasoningDetails && turn.reasoningDetails.length > 0) {
					assistantMsg.reasoning_details = turn.reasoningDetails
				}
				messages.push(assistantMsg)
			}
		}
	}
	messages.push({ role: 'user', content: userContent })

	const imageConfig: Record<string, unknown> = {
		aspect_ratio: req.aspectRatio,
		image_size: req.resolution
	}
	if (req.transparent || req.action === 'cutout') {
		imageConfig.background = 'transparent'
	}

	const body: Record<string, unknown> = {
		model: settings.model,
		modalities: ['image', 'text'],
		messages,
		image_config: imageConfig,
		reasoning: { effort: req.effort }
	}
	if (typeof req.seed === 'number' && Number.isFinite(req.seed)) {
		body.seed = Math.round(req.seed)
	}
	if (req.webSearch) {
		body.plugins = [{ id: 'web' }]
	}

	const res = await axios.post('https://openrouter.ai/api/v1/chat/completions', body, {
		headers: {
			Authorization: `Bearer ${apiKey}`,
			'Content-Type': 'application/json',
			'HTTP-Referer':
				typeof window !== 'undefined' ? window.location.origin : 'https://imagelab.local',
			'X-Title': 'ImageLab Studio'
		},
		timeout: 180000,
		signal
	})

	const durationMs = Math.round(performance.now() - t0)
	const msg = res.data?.choices?.[0]?.message ?? {}
	const rawImages = (msg.images ?? []) as Array<{ image_url?: { url?: string }; url?: string }>
	const images: AiOutputImage[] = []
	for (const im of rawImages) {
		const url = im.image_url?.url ?? im.url
		if (!url) continue
		const mimeMatch = /^data:([^;]+);/i.exec(url)
		images.push({ dataUrl: url, mimeType: mimeMatch ? mimeMatch[1] : 'image/png' })
	}

	if (images.length === 0) {
		throw new AiClientError('empty_output', 'Model returned no images. Try adjusting the prompt.')
	}

	const usage = res.data?.usage ?? {}
	const promptTokens = Number(usage.prompt_tokens ?? 0)
	const reasoningTokens = Number(usage.completion_tokens_details?.reasoning_tokens ?? 0)
	const imageTokens = Number(
		usage.completion_tokens_details?.image_tokens ??
			IMAGE_TOKENS_BY_TIER[req.resolution] * images.length
	)
	const costUsd =
		typeof usage.cost === 'number'
			? usage.cost
			: computeUsageCostUsd({
					promptTokens,
					reasoningTokens,
					imageTokens,
					webSearch: req.webSearch
				})

	return {
		images,
		text: typeof msg.content === 'string' ? msg.content : undefined,
		reasoningText: typeof msg.reasoning === 'string' ? msg.reasoning : undefined,
		reasoningDetails: Array.isArray(msg.reasoning_details) ? msg.reasoning_details : undefined,
		providerUsed: 'openrouter',
		modelUsed: String(res.data?.model ?? settings.model),
		promptTokens,
		reasoningTokens,
		imageTokens,
		costUsd,
		durationMs
	}
}

async function runViaGeminiDirect(
	req: AiRequest,
	settings: ApiSettings,
	apiKey: string,
	signal?: AbortSignal
): Promise<AiResponse> {
	const t0 = performance.now()
	const promptText = resolvePrompt(req)
	const geminiModel = settings.model.replace(/^google\//, '')

	const inputBlocks: Array<Record<string, unknown>> = [{ type: 'text', text: promptText }]
	if (req.sourceImageDataUrl) {
		const p = parseDataUrlParts(req.sourceImageDataUrl)
		inputBlocks.push({
			type: 'image',
			mime_type: p.mimeType,
			data: p.base64,
			...(req.maskImageDataUrl ? { image_metadata: { reference_type: 'base_image' } } : {})
		})
	}
	if (req.maskImageDataUrl) {
		const p = parseDataUrlParts(req.maskImageDataUrl)
		inputBlocks.push({
			type: 'image',
			mime_type: p.mimeType,
			data: p.base64,
			image_metadata: { reference_type: 'mask' }
		})
	}
	if (req.doodleImageDataUrl) {
		const p = parseDataUrlParts(req.doodleImageDataUrl)
		inputBlocks.push({ type: 'image', mime_type: p.mimeType, data: p.base64 })
	}
	for (const ref of (req.references ?? []).filter((r) => r.enabled).slice(0, 14)) {
		const p = parseDataUrlParts(ref.dataUrl)
		inputBlocks.push({ type: 'image', mime_type: p.mimeType, data: p.base64 })
	}

	const responseFormat: Record<string, unknown> = {
		type: 'image',
		mime_type: req.action === 'svg_layering' ? 'image/svg+xml' : 'image/png'
	}
	if (req.customWidth && req.customHeight) {
		responseFormat.image_size = `${req.customWidth}x${req.customHeight}`
	} else {
		responseFormat.aspect_ratio = req.aspectRatio
		responseFormat.image_size = req.resolution
	}
	if (req.transparent || req.action === 'cutout') {
		responseFormat.background = 'transparent'
	}
	if (req.action === 'svg_layering') {
		responseFormat.task = 'svg_layering'
	}

	const payload: Record<string, unknown> = {
		model: geminiModel,
		input: inputBlocks,
		response_modalities: ['text', 'image'],
		response_format: responseFormat,
		generation_config: {
			thinking_level: req.effort === 'none' ? 'minimal' : req.effort
		}
	}

	if (req.continueConversation && req.conversation?.length) {
		const prev = [...req.conversation].reverse().find((t) => t.interactionId)
		if (prev?.interactionId) payload.previous_interaction_id = prev.interactionId
	}
	if (req.webSearch) {
		payload.tools = [{ type: 'google_search' }]
	}

	const res = await axios.post(
		'https://generativelanguage.googleapis.com/v1beta/interactions',
		payload,
		{
			headers: {
				'x-goog-api-key': apiKey,
				'Content-Type': 'application/json',
				'Api-Revision': '2026-05-20'
			},
			timeout: 180000,
			signal
		}
	)

	const durationMs = Math.round(performance.now() - t0)
	const steps = (res.data?.steps ?? []) as Array<{
		type?: string
		summary?: string
		content?: Array<{ type?: string; data?: string; mime_type?: string; text?: string }>
	}>

	const images: AiOutputImage[] = []
	let svgMarkup: string | undefined
	const texts: string[] = []
	const thoughts: string[] = []

	for (const step of steps) {
		if (step.type === 'thought' && step.summary) thoughts.push(step.summary)
		if (step.type === 'model_output' && Array.isArray(step.content)) {
			for (const block of step.content) {
				if (block.type === 'text' && block.text) texts.push(block.text)
				if (block.type === 'image' && block.data) {
					const mime = block.mime_type || 'image/png'
					if (mime === 'image/svg+xml') {
						svgMarkup = atob(block.data)
					} else {
						images.push({ dataUrl: `data:${mime};base64,${block.data}`, mimeType: mime })
					}
				}
			}
		}
	}

	if (images.length === 0 && !svgMarkup) {
		throw new AiClientError('empty_output', 'Gemini Interactions returned no image or SVG blocks.')
	}

	const imageTokens = IMAGE_TOKENS_BY_TIER[req.resolution] * Math.max(1, images.length)
	const costUsd = computeUsageCostUsd({
		promptTokens: 80,
		reasoningTokens: thoughts.length > 0 ? 350 : 0,
		imageTokens,
		webSearch: req.webSearch
	})

	return {
		images,
		svgMarkup,
		text: texts.join('\n') || undefined,
		reasoningText: thoughts.join('\n') || undefined,
		interactionId: res.data?.id ? String(res.data.id) : undefined,
		providerUsed: 'gemini-direct',
		modelUsed: geminiModel,
		promptTokens: 80,
		reasoningTokens: thoughts.length > 0 ? 350 : 0,
		imageTokens,
		costUsd,
		durationMs
	}
}

export async function runNanoBanana(
	req: AiRequest,
	settings: ApiSettings,
	signal?: AbortSignal
): Promise<AiResponse> {
	const apiKey = getEffectiveKey(settings.provider, settings)
	if (!apiKey) {
		throw new AiClientError(
			'missing_key',
			`No ${settings.provider === 'openrouter' ? 'OpenRouter' : 'Gemini'} API key configured. Open Settings to add one.`
		)
	}

	try {
		if (settings.provider === 'gemini-direct') {
			return await runViaGeminiDirect(req, settings, apiKey, signal)
		}
		return await runViaOpenRouter(req, settings, apiKey, signal)
	} catch (err) {
		if (err instanceof AiClientError) throw err
		if (axios.isCancel(err)) {
			throw new AiClientError('aborted', 'Request cancelled by user.')
		}
		if (axios.isAxiosError(err)) {
			const status = err.response?.status
			const msg =
				(err.response?.data as { error?: { message?: string } })?.error?.message ?? err.message
			if (status === 401 || status === 403) throw new AiClientError('auth', msg, status)
			if (status === 429) throw new AiClientError('rate_limit', msg, status)
			if (status === 400 || status === 422) throw new AiClientError('validation', msg, status)
			throw new AiClientError('network', msg, status)
		}
		throw new AiClientError('network', err instanceof Error ? err.message : 'Unknown API error')
	}
}
