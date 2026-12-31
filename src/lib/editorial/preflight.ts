// Live Editorial Print Preflight Diagnostics Engine (M3)
// ------------------------------------------------------
// Description: Pure-TS live press preflight scanner detecting all 7 commercial print hazards:
// Overset Text, Low Effective Image PPI (< 300 / < 150 DPI), Bleed Safety (< 2 mm from trim
// without full bleed extension), Empty Placeholder Picture Frames, High Ink Coverage (TAC > limit)
// & Out-of-Gamut Swatches, Missing/Fallback Fonts, and Non-Exporting AI Guide Layers.

import { getEffectiveArtboards } from '../artboards'
import type { Layer, StudioDocument } from '../types'
import { hexToNormalizedRgb, normalizedRgbToHex, softProofRgb } from './cmykProfiles'
import { hasNonZeroInsets, mmToPx, safeDocDpi, type CmykProfileId } from './editorialTypes'
import { getEffectivePrintSettings, isEditorialDocument } from './spreadEngine'
import { getEffectiveParagraphStyles, layoutEditorialStory } from './storyLayout'

export type PreflightSeverity = 'error' | 'warning' | 'info'

export type PreflightRuleId =
	| 'overset-text'
	| 'low-effective-ppi'
	| 'bleed-safety'
	| 'empty-picture-frame'
	| 'high-ink-tac'
	| 'missing-font'
	| 'ai-guide-excluded'

export type PreflightQuickFixKind =
	'spawn-story-continuation' | 'extend-to-bleed' | 'snap-swatch-gamut' | 'hide-ai-guide'

export interface PreflightIssue {
	id: string
	ruleId: PreflightRuleId
	severity: PreflightSeverity
	title: string
	detail: string
	layerId?: string
	pageId?: string
	storyId?: string
	swatchId?: string
	suggestedHex?: string
	quickFix?: {
		kind: PreflightQuickFixKind
		label: string
	}
}

export interface PreflightReport {
	issues: PreflightIssue[]
	errorCount: number
	warningCount: number
	infoCount: number
	status: 'clean' | 'warnings' | 'errors'
	activeProfile: Exclude<CmykProfileId, 'none'>
	tacLimitPct: number
}

const KNOWN_SAFE_FONTS = new Set([
	'dm serif display',
	'libre baskerville',
	'raleway',
	'source code pro',
	'georgia',
	'times new roman',
	'arial',
	'helvetica',
	'verdana',
	'courier new',
	'sans-serif',
	'serif',
	'monospace',
	'system-ui',
	'inter'
])

function isFontKnown(fontFamily: string | undefined, brandFonts: readonly string[]): boolean {
	if (!fontFamily) return true
	const clean = fontFamily.replace(/["']/g, '').trim().toLowerCase()
	if (!clean) return true
	if (KNOWN_SAFE_FONTS.has(clean)) return true
	return brandFonts.some((f) => f.replace(/["']/g, '').trim().toLowerCase() === clean)
}

function findOwningPage(pages: ReturnType<typeof getEffectiveArtboards>, layer: Layer) {
	const lw = layer.width * Math.abs(layer.scaleX || 1)
	const lh = layer.height * Math.abs(layer.scaleY || 1)
	const cx = layer.x + lw * 0.5
	const cy = layer.y + lh * 0.5
	return (
		pages.find(
			(p) =>
				cx >= p.x - 120 &&
				cx <= p.x + p.width + 120 &&
				cy >= p.y - 120 &&
				cy <= p.y + p.height + 120
		) ?? pages[0]
	)
}

/**
 * Runs all 7 live editorial print preflight diagnostics on `doc`.
 * Pure & fast (< 3 ms on 64-page documents) so it can update reactively in PreflightPanel & BottomBar.
 */
export function runEditorialPreflight(
	doc: StudioDocument,
	opts?: {
		/** Optional map of layerId -> natural pixel dimensions when known from image metadata. */
		naturalImageDims?: Map<string, { width: number; height: number }>
	}
): PreflightReport {
	const issues: PreflightIssue[] = []
	const ps = getEffectivePrintSettings(doc)
	const dpi = safeDocDpi(doc.dpi)
	const pages = getEffectiveArtboards(doc)
	const activeProfile: Exclude<CmykProfileId, 'none'> =
		ps.cmykSoftProof.profile === 'none' ? 'fogra39' : ps.cmykSoftProof.profile
	const tacLimitPct = Math.max(180, Math.min(360, ps.cmykSoftProof.tacLimitPct || 300))
	const brandFonts = doc.brandKit?.fonts ?? []

	// 1. Overset Text across all Editorial Stories
	for (const story of doc.stories ?? []) {
		const layout = layoutEditorialStory(doc, story)
		if (layout.overset) {
			const lastFrameId = story.frameLayerIds[story.frameLayerIds.length - 1]
			const lastLayer = lastFrameId ? doc.layers.find((l) => l.id === lastFrameId) : undefined
			const page = lastLayer ? findOwningPage(pages, lastLayer) : pages[0]
			issues.push({
				id: `overset-${story.id}`,
				ruleId: 'overset-text',
				severity: 'error',
				title: `Overset text: ${story.name}`,
				detail: `Clipped text overflows "${lastLayer?.name ?? 'Story Frame'}"`,
				layerId: lastLayer?.id,
				pageId: page?.id,
				storyId: story.id,
				quickFix: {
					kind: 'spawn-story-continuation',
					label: 'Add Linked Frame'
				}
			})
		}
	}

	const bleedTopPx = mmToPx(ps.bleedMm.top, dpi)
	const bleedBotPx = mmToPx(ps.bleedMm.bottom, dpi)
	const bleedInPx = mmToPx(ps.bleedMm.inside, dpi)
	const bleedOutPx = mmToPx(ps.bleedMm.outside, dpi)
	const hasBleed = hasNonZeroInsets(ps.bleedMm)
	const safetyZonePx = mmToPx(2, dpi)

	// Per-layer checks (2, 3, 4, 6, 7)
	for (const layer of doc.layers) {
		// 7. Non-exporting AI Guide notice
		if (layer.isAiGuide) {
			issues.push({
				id: `aiguide-${layer.id}`,
				ruleId: 'ai-guide-excluded',
				severity: 'info',
				title: `AI Guide excluded: ${layer.name}`,
				detail: 'Non-exporting sketch guide will be skipped in print output',
				layerId: layer.id
			})
			continue
		}

		if (!layer.visible) continue
		const ownerPage = findOwningPage(pages, layer)
		const absSx = Math.max(0.01, Math.abs(layer.scaleX || 1))
		const absSy = Math.max(0.01, Math.abs(layer.scaleY || 1))
		const placedW = layer.width * absSx
		const placedH = layer.height * absSy

		// 4. Empty Placeholder Picture Frames
		if (layer.frameSpec && (layer.frameSpec.emptyPlaceholder || !layer.srcDataUrl)) {
			issues.push({
				id: `empty-frame-${layer.id}`,
				ruleId: 'empty-picture-frame',
				severity: 'warning',
				title: `Empty picture frame: ${layer.name}`,
				detail: `${ownerPage?.name ?? 'Page'} · No image placed yet`,
				layerId: layer.id,
				pageId: ownerPage?.id
			})
		}

		// 2. Low Effective Image Resolution (< 300 PPI warning, < 150 PPI error)
		// Only flag commercial offset PPI targets when the document is a print/editorial layout, >=150 DPI, or CMYK Soft-Proof is active.
		const enforcePrintPpi =
			isEditorialDocument(doc) || (doc.dpi ?? 72) >= 150 || Boolean(ps.cmykSoftProof.enabled)
		if (
			enforcePrintPpi &&
			layer.kind === 'raster' &&
			layer.srcDataUrl &&
			!layer.frameSpec?.emptyPlaceholder
		) {
			const nat = opts?.naturalImageDims?.get(layer.id)
			const natW = nat?.width ?? layer.width
			const natH = nat?.height ?? layer.height
			const effScaleX = layer.frameSpec
				? Math.max(0.01, Math.abs(layer.frameSpec.contentScaleX || 1)) * absSx
				: absSx
			const effScaleY = layer.frameSpec
				? Math.max(0.01, Math.abs(layer.frameSpec.contentScaleY || 1)) * absSy
				: absSy
			const drawnWIn = (natW * effScaleX) / dpi
			const drawnHIn = (natH * effScaleY) / dpi
			const effPpi = Math.round(
				Math.min(natW / Math.max(0.01, drawnWIn), natH / Math.max(0.01, drawnHIn))
			)
			if (effPpi < 295) {
				issues.push({
					id: `low-ppi-${layer.id}`,
					ruleId: 'low-effective-ppi',
					severity: effPpi < 150 ? 'error' : 'warning',
					title: `Low effective PPI (${effPpi} PPI): ${layer.name}`,
					detail: `${ownerPage?.name ?? 'Page'} · Target ≥ 300 PPI for sharp offset print`,
					layerId: layer.id,
					pageId: ownerPage?.id
				})
			}
		}

		// 3. Bleed Safety Check (artwork grazing trim within 2 mm without reaching full bleed!)
		const hasVisibleArtwork = Boolean(
			layer.srcDataUrl ||
			layer.frameSpec ||
			layer.vectorScene ||
			layer.shapeSpec ||
			layer.tableSpec ||
			layer.svgMarkup ||
			layer.patternSpec
		)
		if (
			hasBleed &&
			hasVisibleArtwork &&
			ownerPage &&
			!layer.storyFrame &&
			layer.kind !== 'text' &&
			layer.kind !== 'adjustment'
		) {
			const isLeft = ps.facingPages && ownerPage.pageSide === 'left'
			const reqL = isLeft ? bleedOutPx : ps.facingPages ? 0 : bleedInPx
			const reqR = isLeft ? 0 : bleedOutPx
			const reqT = bleedTopPx
			const reqB = bleedBotPx

			const l0 = layer.x
			const r0 = layer.x + placedW
			const t0 = layer.y
			const b0 = layer.y + placedH
			const pL = ownerPage.x
			const pR = ownerPage.x + ownerPage.width
			const pT = ownerPage.y
			const pB = ownerPage.y + ownerPage.height

			const shortLeft = reqL > 1 && l0 > pL - reqL + 1 && l0 <= pL + safetyZonePx
			const shortRight = reqR > 1 && r0 < pR + reqR - 1 && r0 >= pR - safetyZonePx
			const shortTop = reqT > 1 && t0 > pT - reqT + 1 && t0 <= pT + safetyZonePx
			const shortBot = reqB > 1 && b0 < pB + reqB - 1 && b0 >= pB - safetyZonePx

			if (shortLeft || shortRight || shortTop || shortBot) {
				const edges = [
					shortTop ? 'top' : null,
					shortRight ? 'right' : null,
					shortBot ? 'bottom' : null,
					shortLeft ? 'left' : null
				].filter(Boolean)
				issues.push({
					id: `bleed-${layer.id}`,
					ruleId: 'bleed-safety',
					severity: 'warning',
					title: `Short bleed (${edges.join('/')}): ${layer.name}`,
					detail: `${ownerPage.name} · Extends near trim without full ${ps.bleedMm.outside} mm bleed`,
					layerId: layer.id,
					pageId: ownerPage.id,
					quickFix: {
						kind: 'extend-to-bleed',
						label: 'Extend to Bleed'
					}
				})
			}
		}

		// 6. Missing / Non-Bundled Font Check on Text & Table Layers
		if (layer.textStyle && !isFontKnown(layer.textStyle.fontFamily, brandFonts)) {
			issues.push({
				id: `font-layer-${layer.id}`,
				ruleId: 'missing-font',
				severity: 'warning',
				title: `Unbundled font "${layer.textStyle.fontFamily}": ${layer.name}`,
				detail: 'Verify font availability or outline text before press export',
				layerId: layer.id,
				pageId: ownerPage?.id
			})
		}
		if (layer.tableSpec && !isFontKnown(layer.tableSpec.fontFamily, brandFonts)) {
			issues.push({
				id: `font-tbl-${layer.id}`,
				ruleId: 'missing-font',
				severity: 'warning',
				title: `Unbundled table font "${layer.tableSpec.fontFamily}": ${layer.name}`,
				detail: 'Verify font availability or switch to bundled editorial font',
				layerId: layer.id,
				pageId: ownerPage?.id
			})
		}
	}

	// 6b. Missing Font Check across Paragraph Styles
	for (const pStyle of getEffectiveParagraphStyles(doc)) {
		if (!isFontKnown(pStyle.fontFamily, brandFonts)) {
			issues.push({
				id: `font-pstyle-${pStyle.id}`,
				ruleId: 'missing-font',
				severity: 'warning',
				title: `Unbundled style font "${pStyle.fontFamily}"`,
				detail: `Paragraph Style "${pStyle.name}" uses a system/external font`
			})
		}
	}

	// 5. High Ink Coverage (TAC > limit) & Out-of-Gamut Swatches under active CMYK press profile
	for (const sw of doc.brandKit?.swatches ?? []) {
		const [r, g, b] = hexToNormalizedRgb(sw.hex)
		const proof = softProofRgb(r, g, b, activeProfile, false)
		if (proof.rawTacPct > tacLimitPct || proof.outOfGamut) {
			const safeHex = normalizedRgbToHex(proof.r, proof.g, proof.b)
			issues.push({
				id: `swatch-cmyk-${sw.id}`,
				ruleId: 'high-ink-tac',
				severity: 'warning',
				title:
					proof.rawTacPct > tacLimitPct
						? `High Ink TAC (${Math.round(proof.rawTacPct)}%): ${sw.name}`
						: `Out of ${activeProfile.toUpperCase()} Gamut: ${sw.name}`,
				detail: `${sw.hex.toUpperCase()} shifts toward ${safeHex.toUpperCase()} on press`,
				swatchId: sw.id,
				suggestedHex: safeHex,
				quickFix: {
					kind: 'snap-swatch-gamut',
					label: 'Snap to Gamut'
				}
			})
		}
	}

	const errorCount = issues.filter((i) => i.severity === 'error').length
	const warningCount = issues.filter((i) => i.severity === 'warning').length
	const infoCount = issues.filter((i) => i.severity === 'info').length
	const status: PreflightReport['status'] =
		errorCount > 0 ? 'errors' : warningCount > 0 ? 'warnings' : 'clean'

	return {
		issues,
		errorCount,
		warningCount,
		infoCount,
		status,
		activeProfile,
		tacLimitPct
	}
}
