// Canonical Photoshop Layer FX Render Stack Order
// -------------------------------------------------
// Description: Splits an ordered LayerFxItem[] stack into back-to-front GPU paint buckets
// while preserving relative user ordering among multiple instances of the same effect kind.

import type {
	BevelFxItem,
	ColorOverlayFxItem,
	DepthGroundShadowFxItem,
	DropShadowFxItem,
	FoilShimmerFxItem,
	GradientOverlayFxItem,
	InnerGlowFxItem,
	InnerShadowFxItem,
	LayerFxItem,
	LiquidGlassFxItem,
	LongShadowFxItem,
	NeonTubeFxItem,
	OuterGlowFxItem,
	PatternOverlayFxItem,
	SatinFxItem,
	StickerDiecutFxItem,
	StrokeFxItem
} from './fxSchema'

export interface OrderedFxBuckets {
	depthGroundShadows: DepthGroundShadowFxItem[]
	longShadows: LongShadowFxItem[]
	dropShadows: DropShadowFxItem[]
	outerGlows: OuterGlowFxItem[]
	neonTubes: NeonTubeFxItem[]
	stickerDiecuts: StickerDiecutFxItem[]
	outerBevels: BevelFxItem[]
	outsideStrokes: StrokeFxItem[]
	liquidGlass: LiquidGlassFxItem | null
	patternOverlays: PatternOverlayFxItem[]
	gradientOverlays: GradientOverlayFxItem[]
	colorOverlays: ColorOverlayFxItem[]
	satins: SatinFxItem[]
	innerGlows: InnerGlowFxItem[]
	innerShadows: InnerShadowFxItem[]
	foilShimmers: FoilShimmerFxItem[]
	interiorBevels: BevelFxItem[]
	centerStrokes: StrokeFxItem[]
	insideStrokes: StrokeFxItem[]
}

export function partitionOrderedFxBuckets(items: readonly LayerFxItem[]): OrderedFxBuckets {
	const buckets: OrderedFxBuckets = {
		depthGroundShadows: [],
		longShadows: [],
		dropShadows: [],
		outerGlows: [],
		neonTubes: [],
		stickerDiecuts: [],
		outerBevels: [],
		outsideStrokes: [],
		liquidGlass: null,
		patternOverlays: [],
		gradientOverlays: [],
		colorOverlays: [],
		satins: [],
		innerGlows: [],
		innerShadows: [],
		foilShimmers: [],
		interiorBevels: [],
		centerStrokes: [],
		insideStrokes: []
	}

	for (const item of items) {
		if (!item.enabled || item.opacity <= 0.001) continue
		switch (item.kind) {
			case 'depth-ground-shadow':
				buckets.depthGroundShadows.push(item)
				break
			case 'long-shadow':
				buckets.longShadows.push(item)
				break
			case 'drop-shadow':
				buckets.dropShadows.push(item)
				break
			case 'outer-glow':
				buckets.outerGlows.push(item)
				break
			case 'neon-tube':
				buckets.neonTubes.push(item)
				break
			case 'sticker-diecut':
				buckets.stickerDiecuts.push(item)
				break
			case 'liquid-glass':
				buckets.liquidGlass = item
				break
			case 'foil-shimmer':
				buckets.foilShimmers.push(item)
				break
			case 'stroke':
				if (item.position === 'outside') buckets.outsideStrokes.push(item)
				else if (item.position === 'center') buckets.centerStrokes.push(item)
				else buckets.insideStrokes.push(item)
				break
			case 'pattern-overlay':
				buckets.patternOverlays.push(item)
				break
			case 'gradient-overlay':
				buckets.gradientOverlays.push(item)
				break
			case 'color-overlay':
				buckets.colorOverlays.push(item)
				break
			case 'satin':
				buckets.satins.push(item)
				break
			case 'inner-glow':
				buckets.innerGlows.push(item)
				break
			case 'inner-shadow':
				buckets.innerShadows.push(item)
				break
			case 'bevel':
				if (
					item.style === 'outer-bevel' ||
					item.style === 'emboss' ||
					item.style === 'pillow-emboss'
				) {
					buckets.outerBevels.push(item)
				} else {
					buckets.interiorBevels.push(item)
				}
				break
		}
	}

	return buckets
}

export function needsJumpFloodSdf(items: readonly LayerFxItem[]): boolean {
	for (const item of items) {
		if (!item.enabled || item.opacity <= 0.001) continue
		if (
			item.kind === 'stroke' ||
			item.kind === 'bevel' ||
			item.kind === 'inner-glow' ||
			item.kind === 'satin' ||
			item.kind === 'liquid-glass' ||
			item.kind === 'neon-tube' ||
			item.kind === 'foil-shimmer' ||
			item.kind === 'sticker-diecut'
		) {
			return true
		}
		if (item.kind === 'outer-glow' && item.technique === 'precise') {
			return true
		}
	}
	return false
}

/**
 * Returns the maximum signed-distance radius (in FBO pixels) needed by active SDF effects.
 * Quantized into power-of-two tiers so small tweaks skip JFA rebuilds while tight bounds cut GPU work.
 */
export function computeRequiredSdfRadiusPx(items: readonly LayerFxItem[], fboScale = 1): number {
	let maxR = 0
	for (const item of items) {
		if (!item.enabled || item.opacity <= 0.001) continue
		let r = 0
		switch (item.kind) {
			case 'stroke':
				r = item.size * fboScale + 6
				break
			case 'bevel':
				r = (item.size + item.soften) * fboScale + 8
				break
			case 'inner-glow':
				r = item.size * fboScale + 8
				break
			case 'outer-glow':
				if (item.technique === 'precise') r = item.size * fboScale + 8
				break
			case 'satin':
				r = (item.distance + item.size) * fboScale + 8
				break
			case 'liquid-glass':
				r = item.bevelWidth * fboScale + 12
				break
			case 'neon-tube':
				r = item.haloSize * fboScale * 1.45 + 8
				break
			case 'foil-shimmer':
				r = 16
				break
			case 'sticker-diecut':
				r = (item.borderWidth + 18 * Math.max(0.2, item.curlAmount) + 22) * fboScale
				break
		}
		if (r > maxR) maxR = r
	}
	if (maxR <= 0) return 0
	if (maxR <= 16) return 16
	if (maxR <= 32) return 32
	if (maxR <= 64) return 64
	if (maxR <= 128) return 128
	return 256
}

/** Returns power-of-two Jump-Flood step schedule capped strictly to `radiusPx`. */
export function buildJfaStepSchedule(radiusPx: number): number[] {
	const cap = Math.max(1, Math.min(256, Math.round(radiusPx)))
	let cur = 1
	while (cur * 2 <= cap) cur *= 2
	const steps: number[] = []
	while (cur >= 1) {
		steps.push(cur)
		if (cur === 1) break
		cur = Math.max(1, Math.floor(cur / 2))
	}
	steps.push(1)
	return steps
}
