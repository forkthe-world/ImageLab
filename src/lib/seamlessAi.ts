// AI Seamless Pattern & Seam-Heal Forge (Nano Banana 3)
// -----------------------------------------------------
// Description: Generates orthographic 1:1 repeating tiles via aiClient.ts and applies a
// mathematically guaranteed 50% toroidal cross-seam inpaint heal (byte-preserving outer quadrants).

import { runNanoBanana } from './aiClient'
import { compositeMaskedRgba } from './maskComposite'
import { offsetImageDataUrl50 } from './patternMaker'
import { loadImageElement } from './perceptionAlign'
import { buildSeamHealPrompt, buildSeamlessTilePrompt } from './prompts'
import type { ApiSettings, BrandKit, ProviderId, ResolutionTier } from './types'

export interface SeamlessForgeResult {
	tileDataUrl: string
	width: number
	height: number
	costUsd: number
	providerUsed: ProviderId
	modelUsed: string
	promptTokens: number
	reasoningTokens: number
	imageTokens: number
	durationMs: number
	healedSeams: boolean
}

/**
 * Generates a pure grayscale feathered center-cross mask (`+` shape across `x=W/2` & `y=H/2`).
 * Outer 4 quadrants remain exact `0` so `compositeMaskedRgba` byte-preserves untouched pixels!
 */
export function buildCenterCrossSeamMaskBuffer(
	width: number,
	height: number,
	bandFraction = 0.14
): Uint8Array {
	const w = Math.max(16, Math.round(width))
	const h = Math.max(16, Math.round(height))
	const mask = new Uint8Array(w * h)
	const halfBandX = Math.max(4, Math.round(w * bandFraction * 0.5))
	const halfBandY = Math.max(4, Math.round(h * bandFraction * 0.5))
	const featherX = Math.max(2, Math.round(halfBandX * 0.45))
	const featherY = Math.max(2, Math.round(halfBandY * 0.45))
	const cx = w * 0.5
	const cy = h * 0.5

	for (let y = 0; y < h; y++) {
		const dy = Math.abs(y + 0.5 - cy)
		let wy = 0
		if (dy <= halfBandY - featherY) wy = 1
		else if (dy < halfBandY) wy = (halfBandY - dy) / featherY

		for (let x = 0; x < w; x++) {
			const dx = Math.abs(x + 0.5 - cx)
			let wx = 0
			if (dx <= halfBandX - featherX) wx = 1
			else if (dx < halfBandX) wx = (halfBandX - dx) / featherX

			const weight = Math.max(wx, wy)
			mask[y * w + x] = Math.round(weight * 255)
		}
	}
	return mask
}

function maskBufferToPngDataUrl(mask: Uint8Array, width: number, height: number): string {
	const c = document.createElement('canvas')
	c.width = width
	c.height = height
	const ctx = c.getContext('2d')!
	const imgData = ctx.createImageData(width, height)
	const d = imgData.data
	for (let i = 0; i < mask.length; i++) {
		const v = mask[i]!
		d[i * 4] = v
		d[i * 4 + 1] = v
		d[i * 4 + 2] = v
		d[i * 4 + 3] = 255
	}
	ctx.putImageData(imgData, 0, 0)
	return c.toDataURL('image/png')
}

async function decodeToRgba(
	dataUrl: string,
	targetW?: number,
	targetH?: number
): Promise<{ rgba: Uint8ClampedArray; width: number; height: number }> {
	const img = await loadImageElement(dataUrl)
	const w = targetW ?? Math.max(1, img.naturalWidth)
	const h = targetH ?? Math.max(1, img.naturalHeight)
	const c = document.createElement('canvas')
	c.width = w
	c.height = h
	const ctx = c.getContext('2d')!
	ctx.drawImage(img, 0, 0, w, h)
	return { rgba: ctx.getImageData(0, 0, w, h).data, width: w, height: h }
}

/**
 * Heals all 4 edges of any square/rectangular tile into a mathematically guaranteed seamless repeat:
 * Shift (+50%, +50%) -> Mask center cross -> NB3 inpaint -> Byte-preserving mask composite -> Shift back (-50%, -50%).
 */
export async function healTileSeamsWithAi(
	tileDataUrl: string,
	settings: ApiSettings,
	options: {
		prompt?: string
		resolution?: ResolutionTier
		signal?: AbortSignal
	} = {}
): Promise<SeamlessForgeResult> {
	const shifted = await offsetImageDataUrl50(tileDataUrl, false)
	const maskBuf = buildCenterCrossSeamMaskBuffer(shifted.width, shifted.height, 0.14)
	const maskDataUrl = maskBufferToPngDataUrl(maskBuf, shifted.width, shifted.height)

	const res = await runNanoBanana(
		{
			action: 'edit',
			prompt: buildSeamHealPrompt(options.prompt),
			aspectRatio: '1:1',
			resolution: options.resolution ?? '1K',
			transparent: false,
			effort: 'minimal',
			webSearch: false,
			sourceImageDataUrl: shifted.dataUrl,
			maskImageDataUrl: maskDataUrl
		},
		settings,
		options.signal
	)
	const editedUrl = res.images[0]?.dataUrl
	if (!editedUrl) throw new Error('AI seam heal returned no image output')

	// Strictly byte-preserve the 4 unmasked outer quadrants so original interior detail stays untouched
	const origRgba = await decodeToRgba(shifted.dataUrl, shifted.width, shifted.height)
	const editRgba = await decodeToRgba(editedUrl, shifted.width, shifted.height)
	const blended = compositeMaskedRgba(
		origRgba.rgba,
		editRgba.rgba,
		new Uint8ClampedArray(maskBuf),
		shifted.width,
		shifted.height,
		{ featherPx: 0, invert: false }
	)

	const blendCanvas = document.createElement('canvas')
	blendCanvas.width = shifted.width
	blendCanvas.height = shifted.height
	blendCanvas
		.getContext('2d')!
		.putImageData(
			new ImageData(new Uint8ClampedArray(blended), shifted.width, shifted.height),
			0,
			0
		)

	// Shift back (-50%, -50%) to restore original tile framing with seamless edges
	const restored = await offsetImageDataUrl50(blendCanvas.toDataURL('image/png'), true)

	return {
		tileDataUrl: restored.dataUrl,
		width: restored.width,
		height: restored.height,
		costUsd: res.costUsd,
		providerUsed: res.providerUsed,
		modelUsed: res.modelUsed,
		promptTokens: res.promptTokens,
		reasoningTokens: res.reasoningTokens,
		imageTokens: res.imageTokens,
		durationMs: res.durationMs,
		healedSeams: true
	}
}

/**
 * Generates a fresh seamless tile from text (and optional reference artwork) with optional automatic
 * 50% cross-seam inpaint heal pass.
 */
export async function generateSeamlessAiTile(
	prompt: string,
	settings: ApiSettings,
	options: {
		resolution?: ResolutionTier
		transparent?: boolean
		healSeams?: boolean
		referenceDataUrl?: string
		brandKit?: BrandKit
		signal?: AbortSignal
	} = {}
): Promise<SeamlessForgeResult> {
	const resolution = options.resolution ?? settings.defaultResolution ?? '1K'
	const genPrompt = buildSeamlessTilePrompt(prompt, {
		hasReference: Boolean(options.referenceDataUrl),
		transparent: options.transparent,
		brand: options.brandKit
	})

	const genRes = await runNanoBanana(
		{
			action: options.referenceDataUrl ? 'edit' : 'generate',
			prompt: genPrompt,
			aspectRatio: '1:1',
			resolution,
			transparent: Boolean(options.transparent),
			effort: settings.defaultEffort ?? 'minimal',
			webSearch: false,
			...(options.referenceDataUrl ? { sourceImageDataUrl: options.referenceDataUrl } : {})
		},
		settings,
		options.signal
	)

	const firstUrl = genRes.images[0]?.dataUrl
	if (!firstUrl) throw new Error('Nano Banana 3 returned no tile output')

	if (options.healSeams && !options.transparent) {
		const healed = await healTileSeamsWithAi(firstUrl, settings, {
			prompt,
			resolution,
			signal: options.signal
		})
		return {
			tileDataUrl: healed.tileDataUrl,
			width: healed.width,
			height: healed.height,
			costUsd: genRes.costUsd + healed.costUsd,
			providerUsed: genRes.providerUsed,
			modelUsed: genRes.modelUsed,
			promptTokens: genRes.promptTokens + healed.promptTokens,
			reasoningTokens: genRes.reasoningTokens + healed.reasoningTokens,
			imageTokens: genRes.imageTokens + healed.imageTokens,
			durationMs: genRes.durationMs + healed.durationMs,
			healedSeams: true
		}
	}

	const img = await loadImageElement(firstUrl)
	return {
		tileDataUrl: firstUrl,
		width: Math.max(1, img.naturalWidth),
		height: Math.max(1, img.naturalHeight),
		costUsd: genRes.costUsd,
		providerUsed: genRes.providerUsed,
		modelUsed: genRes.modelUsed,
		promptTokens: genRes.promptTokens,
		reasoningTokens: genRes.reasoningTokens,
		imageTokens: genRes.imageTokens,
		durationMs: genRes.durationMs,
		healedSeams: false
	}
}
