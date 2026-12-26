// Dual-Provider Nano Banana 3 API Client
// ---------------------------------------
// Description: Single network facade (axios) for OpenRouter chat/completions and Gemini v1beta/interactions.

import axios from 'axios'
import { DEFAULT_COZY_16_STYLE_BIBLE, expandRampTo5HueShifted, normalizeHex } from './oklabPalette'
import {
	DEFAULT_VISION_MODEL,
	estimateModelImageCostUsd,
	getCachedOpenRouterModels,
	isOpenRouterCatalogFresh,
	type OpenRouterModelCatalog,
	parseOpenRouterModelsPayload,
	pickBestAvailableVisionModel,
	setCachedOpenRouterModels
} from './openRouterModels'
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
	DomainProfileId,
	OpenRouterBudget,
	PaletteRamp,
	ProviderId,
	ReferenceSlot,
	StyleBible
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
				hasUnlitReference: Boolean(req.references && req.references.length > 0),
				userPrompt: req.relightUserPrompt,
				lockBackground: req.relightLockBackground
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
	const enabledRefs = (req.references ?? []).filter((r) => r.enabled).slice(0, 14)
	for (let i = 0; i < enabledRefs.length; i++) {
		const ref = enabledRefs[i]!
		if (ref.label?.trim()) {
			userContent.push({
				type: 'text',
				text: `[Reference ${i + 1} (${ref.role}): ${ref.label.trim()}]`
			})
		}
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

	const activeModel = (req.modelOverride || settings.model).trim() || settings.model
	const isGeminiFamily = activeModel.includes('gemini') || activeModel.includes('nano-banana')

	const imageConfig: Record<string, unknown> = {
		aspect_ratio: req.aspectRatio,
		image_size: req.resolution
	}
	if ((req.transparent || req.action === 'cutout') && isGeminiFamily) {
		imageConfig.background = 'transparent'
	}

	const body: Record<string, unknown> = {
		model: activeModel,
		modalities: ['image', 'text'],
		messages,
		image_config: imageConfig
	}
	if (isGeminiFamily) {
		body.reasoning = { effort: req.effort }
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
	const rawImages = (msg.images ?? []) as Array<
		string | { image_url?: { url?: string }; url?: string; b64_json?: string; data?: string }
	>
	const images: AiOutputImage[] = []
	const pushDataOrUrl = (url?: string, b64?: string) => {
		if (b64) {
			images.push({ dataUrl: `data:image/png;base64,${b64}`, mimeType: 'image/png' })
			return
		}
		if (!url) return
		const mimeMatch = /^data:([^;]+);/i.exec(url)
		images.push({ dataUrl: url, mimeType: mimeMatch ? mimeMatch[1] : 'image/png' })
	}

	for (const im of rawImages) {
		if (typeof im === 'string') {
			pushDataOrUrl(im)
		} else if (im && typeof im === 'object') {
			pushDataOrUrl(im.image_url?.url ?? im.url, im.b64_json ?? im.data)
		}
	}

	// Fallback for OpenRouter models that emit image blocks inside `message.content`
	if (images.length === 0 && Array.isArray(msg.content)) {
		for (const part of msg.content as Array<Record<string, unknown>>) {
			if (!part || typeof part !== 'object') continue
			const pType = String(part.type ?? '')
			if (pType === 'image_url' || pType === 'output_image' || pType === 'image') {
				const nested =
					part.image_url && typeof part.image_url === 'object'
						? (part.image_url as Record<string, unknown>)
						: part
				const url =
					typeof nested.url === 'string'
						? nested.url
						: typeof part.image_url === 'string'
							? part.image_url
							: undefined
				const b64 =
					typeof nested.b64_json === 'string'
						? nested.b64_json
						: typeof nested.data === 'string'
							? nested.data
							: undefined
				pushDataOrUrl(url, b64)
			}
		}
	} else if (images.length === 0 && typeof msg.content === 'string') {
		const inlineMatch = /data:image\/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=]+/.exec(msg.content)
		if (inlineMatch) pushDataOrUrl(inlineMatch[0])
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
			: isGeminiFamily
				? computeUsageCostUsd({
						promptTokens,
						reasoningTokens,
						imageTokens,
						webSearch: req.webSearch
					})
				: estimateModelImageCostUsd(activeModel, images.length)

	return {
		images,
		text: typeof msg.content === 'string' ? msg.content : undefined,
		reasoningText: typeof msg.reasoning === 'string' ? msg.reasoning : undefined,
		reasoningDetails: Array.isArray(msg.reasoning_details) ? msg.reasoning_details : undefined,
		providerUsed: 'openrouter',
		modelUsed: String(res.data?.model ?? activeModel),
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
	const activeModel = (req.modelOverride || settings.model).trim() || settings.model
	const geminiModel = activeModel.replace(/^google\//, '')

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

export async function fetchOpenRouterModelCatalog(
	forceRefresh = false
): Promise<OpenRouterModelCatalog> {
	if (!forceRefresh && isOpenRouterCatalogFresh()) {
		return getCachedOpenRouterModels()
	}
	try {
		const res = await axios.get('https://openrouter.ai/api/v1/models', {
			timeout: 15000
		})
		const parsed = parseOpenRouterModelsPayload(res.data?.data)
		const next: OpenRouterModelCatalog = {
			fetchedAt: Date.now(),
			imageModels: parsed.imageModels,
			visionModels: parsed.visionModels
		}
		setCachedOpenRouterModels(next)
		return getCachedOpenRouterModels()
	} catch {
		return getCachedOpenRouterModels()
	}
}

const STYLE_BIBLE_SYSTEM_PROMPT = `You are a senior 2D game & digital art director (ported from sprite_creator's Style Bible pipeline).
Analyze the user's reference moodboard images and art-direction notes to produce a cohesive JSON StyleBible.
Rules:
1. Detect genuine visual contradictions across references (e.g. isometric vs 3/4 orthographic top-down, incompatible lighting or outline styles) and propose clear resolutions.
2. Build 8 to 12 named 5-tone hue-shifted color ramps ordered dark -> light (cool-shifted shadows -> midtone -> warm-shifted highlights), e.g. grass, dirt, wood, stone, foliage, water, skin, outfit, accent, outline.
3. Return ONLY valid JSON matching this schema:
{
  "name": "string",
  "summary": "string",
  "pixelScaleHint": "string",
  "perspectiveRule": "string",
  "outlineStyle": "tinted_dark" | "pure_black" | "none",
  "outlineColor": "#rrggbb",
  "lightDirection": "string",
  "shadingRampLength": 5,
  "ditheringPolicy": "string",
  "antiAliasingAllowed": false,
  "proportionNotes": "string",
  "simplificationRules": ["string"],
  "negativeRules": ["string"],
  "paletteRamps": [{"name": "string", "colors": ["#rrggbb", "#rrggbb", "#rrggbb", "#rrggbb", "#rrggbb"]}],
  "contradictions": [{"aspect": "string", "issue": "string", "suggestedResolution": "string"}]
}`

function extractJsonObject(rawText: string): Record<string, unknown> {
	let cleaned = rawText.trim()
	if (cleaned.startsWith('```')) {
		cleaned = cleaned.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '')
	}
	try {
		return JSON.parse(cleaned) as Record<string, unknown>
	} catch {
		const start = cleaned.indexOf('{')
		const end = cleaned.lastIndexOf('}')
		if (start !== -1 && end > start) {
			return JSON.parse(cleaned.slice(start, end + 1)) as Record<string, unknown>
		}
		throw new AiClientError('validation', 'Vision model returned invalid Style Bible JSON.')
	}
}

export async function analyzeStyleBibleViaAi(
	opts: {
		loreNotes: string
		domainProfile: DomainProfileId
		references: ReferenceSlot[]
		visionModel?: string
	},
	settings: ApiSettings,
	signal?: AbortSignal
): Promise<{ bible: StyleBible; costUsd: number; durationMs: number; modelUsed: string }> {
	const apiKey = getEffectiveKey('openrouter', settings)
	if (!apiKey) {
		throw new AiClientError(
			'missing_key',
			'Style Bible vision analysis uses OpenRouter. Add an OpenRouter API key in Settings.'
		)
	}

	const t0 = performance.now()
	let model = opts.visionModel?.trim() || pickBestAvailableVisionModel(getCachedOpenRouterModels())
	const content: Array<Record<string, unknown>> = [
		{
			type: 'text',
			text: `Target Domain Profile: ${opts.domainProfile}\nNotes / Lore:\n${opts.loreNotes.trim() || 'Derive cohesive visual rules and 5-tone OKLab ramps from the attached references.'}`
		}
	]
	for (const ref of opts.references.filter((r) => r.enabled).slice(0, 10)) {
		content.push({
			type: 'text',
			text: `Reference "${ref.label}" (role: ${ref.role})`
		})
		content.push({
			type: 'image_url',
			image_url: { url: ref.dataUrl }
		})
	}

	const postVision = (targetModel: string) =>
		axios.post(
			'https://openrouter.ai/api/v1/chat/completions',
			{
				model: targetModel,
				temperature: 0.35,
				response_format: { type: 'json_object' },
				messages: [
					{ role: 'system', content: STYLE_BIBLE_SYSTEM_PROMPT },
					{ role: 'user', content }
				]
			},
			{
				headers: {
					Authorization: `Bearer ${apiKey}`,
					'Content-Type': 'application/json',
					'HTTP-Referer':
						typeof window !== 'undefined' ? window.location.origin : 'https://imagelab.local',
					'X-Title': 'ImageLab Studio'
				},
				timeout: 120000,
				signal
			}
		)

	try {
		let res
		try {
			res = await postVision(model)
		} catch (firstErr) {
			// If a pinned/cached model was retired on OpenRouter (404 / no provider), refresh live catalog once & retry
			if (
				axios.isAxiosError(firstErr) &&
				(firstErr.response?.status === 404 || firstErr.response?.status === 400)
			) {
				const liveCatalog = await fetchOpenRouterModelCatalog(true)
				const fallbackModel = pickBestAvailableVisionModel(liveCatalog)
				if (fallbackModel && fallbackModel !== model) {
					model = fallbackModel
					res = await postVision(model)
				} else {
					throw firstErr
				}
			} else {
				throw firstErr
			}
		}

		const durationMs = Math.round(performance.now() - t0)
		const rawContent = res.data?.choices?.[0]?.message?.content
		const text = Array.isArray(rawContent)
			? rawContent
					.map((p: Record<string, unknown>) => (typeof p?.text === 'string' ? p.text : ''))
					.join('\n')
			: String(rawContent ?? '')
		const parsed = extractJsonObject(text)

		const rawRamps = Array.isArray(parsed.paletteRamps) ? parsed.paletteRamps : []
		const paletteRamps: PaletteRamp[] = []
		for (const item of rawRamps) {
			if (!item || typeof item !== 'object') continue
			const rec = item as Record<string, unknown>
			const name = typeof rec.name === 'string' && rec.name.trim() ? rec.name.trim() : 'ramp'
			const rawCols = Array.isArray(rec.colors)
				? rec.colors.filter((c): c is string => typeof c === 'string')
				: []
			const expanded = expandRampTo5HueShifted(rawCols)
			if (expanded.length > 0) {
				paletteRamps.push({ name, colors: expanded })
			}
		}
		const safeRamps =
			paletteRamps.length > 0 ? paletteRamps : DEFAULT_COZY_16_STYLE_BIBLE.paletteRamps
		const outlineStyle =
			parsed.outlineStyle === 'pure_black' || parsed.outlineStyle === 'none'
				? parsed.outlineStyle
				: 'tinted_dark'
		const outlineColor =
			typeof parsed.outlineColor === 'string' && normalizeHex(parsed.outlineColor)
				? normalizeHex(parsed.outlineColor)
				: '#1e191c'

		const contradictions = Array.isArray(parsed.contradictions)
			? parsed.contradictions
					.filter((c): c is Record<string, unknown> => Boolean(c && typeof c === 'object'))
					.map((c) => ({
						aspect: String(c.aspect ?? c.topic ?? 'Style'),
						issue: String(c.issue ?? c.description ?? ''),
						suggestedResolution: String(c.suggestedResolution ?? c.resolution ?? '')
					}))
			: []

		const bible: StyleBible = {
			name:
				typeof parsed.name === 'string' && parsed.name.trim()
					? parsed.name.trim()
					: 'Custom Style Bible',
			summary: typeof parsed.summary === 'string' ? parsed.summary : '',
			pixelScaleHint:
				typeof parsed.pixelScaleHint === 'string'
					? parsed.pixelScaleHint
					: DEFAULT_COZY_16_STYLE_BIBLE.pixelScaleHint,
			perspectiveRule:
				typeof parsed.perspectiveRule === 'string'
					? parsed.perspectiveRule
					: DEFAULT_COZY_16_STYLE_BIBLE.perspectiveRule,
			outlineStyle,
			outlineColor,
			lightDirection:
				typeof parsed.lightDirection === 'string'
					? parsed.lightDirection
					: DEFAULT_COZY_16_STYLE_BIBLE.lightDirection,
			shadingRampLength: 5,
			ditheringPolicy:
				typeof parsed.ditheringPolicy === 'string'
					? parsed.ditheringPolicy
					: DEFAULT_COZY_16_STYLE_BIBLE.ditheringPolicy,
			antiAliasingAllowed: Boolean(parsed.antiAliasingAllowed),
			proportionNotes: typeof parsed.proportionNotes === 'string' ? parsed.proportionNotes : '',
			simplificationRules: Array.isArray(parsed.simplificationRules)
				? parsed.simplificationRules.filter((s): s is string => typeof s === 'string')
				: DEFAULT_COZY_16_STYLE_BIBLE.simplificationRules,
			negativeRules: Array.isArray(parsed.negativeRules)
				? parsed.negativeRules.filter((s): s is string => typeof s === 'string')
				: DEFAULT_COZY_16_STYLE_BIBLE.negativeRules,
			paletteRamps: safeRamps,
			flatPalette: safeRamps.flatMap((r) => r.colors),
			contradictions
		}

		const usage = res.data?.usage ?? {}
		const costUsd = typeof usage.cost === 'number' ? usage.cost : 0.004
		return { bible, costUsd, durationMs, modelUsed: model || DEFAULT_VISION_MODEL }
	} catch (err) {
		if (err instanceof AiClientError) throw err
		if (axios.isCancel(err)) throw new AiClientError('aborted', 'Request cancelled by user.')
		if (axios.isAxiosError(err)) {
			const status = err.response?.status
			const msg =
				(err.response?.data as { error?: { message?: string } })?.error?.message ?? err.message
			throw new AiClientError('network', msg, status)
		}
		throw new AiClientError('network', err instanceof Error ? err.message : 'Vision API error')
	}
}
