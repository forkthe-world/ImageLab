// Curated Atelier Layer Style Presets & .ilfx JSON Serialization
// --------------------------------------------------------------
// Description: 10 built-in zero-purple presets (Sticker, Copper Foil, Warm Neon, Paper Cutout,
// Letterpress, Comic Ink, Gold Bevel, Double Border, Studio Lift, Frosted Satin) plus
// localStorage persistence and strict schema-validated .ilfx JSON import/export.

import { parseFlexibleHex } from '../colorMath'
import { makeId } from '../id'
import { createContourSpec } from './contourPresets'
import {
	createDefaultFxItem,
	type BevelFxItem,
	type ColorOverlayFxItem,
	type DropShadowFxItem,
	type GradientOverlayFxItem,
	type InnerGlowFxItem,
	type InnerShadowFxItem,
	type LayerBlendOptions,
	type LayerEffectsV2,
	type LayerFxItem,
	type LiquidGlassFxItem,
	type OuterGlowFxItem,
	type SatinFxItem,
	type StrokeFxItem
} from './fxSchema'

export interface LayerStylePreset {
	id: string
	name: string
	category: 'atelier' | 'user'
	swatch: string
	fillOpacity: number
	effects: LayerEffectsV2
	blendOptions?: LayerBlendOptions
}

const USER_PRESETS_KEY = 'imagelab.layerStylePresets.v1'

function makeDropShadow(id: string, patch: Partial<DropShadowFxItem>): DropShadowFxItem {
	return { ...(createDefaultFxItem('drop-shadow', id) as DropShadowFxItem), ...patch }
}

function makeStroke(id: string, patch: Partial<StrokeFxItem>): StrokeFxItem {
	return { ...(createDefaultFxItem('stroke', id) as StrokeFxItem), ...patch }
}

function makeBevel(id: string, patch: Partial<BevelFxItem>): BevelFxItem {
	return { ...(createDefaultFxItem('bevel', id) as BevelFxItem), ...patch }
}

function makeOuterGlow(id: string, patch: Partial<OuterGlowFxItem>): OuterGlowFxItem {
	return { ...(createDefaultFxItem('outer-glow', id) as OuterGlowFxItem), ...patch }
}

function makeInnerGlow(id: string, patch: Partial<InnerGlowFxItem>): InnerGlowFxItem {
	return { ...(createDefaultFxItem('inner-glow', id) as InnerGlowFxItem), ...patch }
}

function makeInnerShadow(id: string, patch: Partial<InnerShadowFxItem>): InnerShadowFxItem {
	return { ...(createDefaultFxItem('inner-shadow', id) as InnerShadowFxItem), ...patch }
}

function makeGradientOverlay(
	id: string,
	patch: Partial<GradientOverlayFxItem>
): GradientOverlayFxItem {
	return { ...(createDefaultFxItem('gradient-overlay', id) as GradientOverlayFxItem), ...patch }
}

function makeSatin(id: string, patch: Partial<SatinFxItem>): SatinFxItem {
	return { ...(createDefaultFxItem('satin', id) as SatinFxItem), ...patch }
}

function makeColorOverlay(id: string, patch: Partial<ColorOverlayFxItem>): ColorOverlayFxItem {
	return { ...(createDefaultFxItem('color-overlay', id) as ColorOverlayFxItem), ...patch }
}

function makeLiquidGlass(id: string, patch: Partial<LiquidGlassFxItem>): LiquidGlassFxItem {
	return { ...(createDefaultFxItem('liquid-glass', id) as LiquidGlassFxItem), ...patch }
}

export const ATELIER_STYLE_PRESETS: readonly LayerStylePreset[] = [
	{
		id: 'preset-diecut-sticker',
		name: 'Die-Cut Sticker',
		category: 'atelier',
		swatch: '#f8f4ed',
		fillOpacity: 1,
		effects: {
			enabled: true,
			items: [
				makeStroke('ps-st-1', { color: '#f8f4ed', size: 12, position: 'outside', opacity: 1 }),
				makeDropShadow('ps-ds-1', { distance: 12, size: 18, opacity: 0.35, color: '#1b1410' })
			]
		}
	},
	{
		id: 'preset-double-border',
		name: 'Double Sticker Border',
		category: 'atelier',
		swatch: '#c4681e',
		fillOpacity: 1,
		effects: {
			enabled: true,
			items: [
				makeStroke('pd-st-1', { color: '#f8f4ed', size: 8, position: 'outside', opacity: 1 }),
				makeStroke('pd-st-2', { color: '#c4681e', size: 16, position: 'outside', opacity: 1 }),
				makeDropShadow('pd-ds-1', { distance: 10, size: 16, opacity: 0.38, color: '#16100c' })
			]
		}
	},
	{
		id: 'preset-copper-foil',
		name: 'Burnished Copper Foil',
		category: 'atelier',
		swatch: '#c4681e',
		fillOpacity: 1,
		effects: {
			enabled: true,
			items: [
				makeGradientOverlay('pc-go-1', {
					opacity: 1,
					scale: 1,
					gradient: {
						kind: 'linear',
						angleDeg: 135,
						stops: [
							{ id: 'c0', pos: 0, color: '#f6d6aa', opacity: 1 },
							{ id: 'c1', pos: 0.45, color: '#c4681e', opacity: 1 },
							{ id: 'c2', pos: 1, color: '#5c2d13', opacity: 1 }
						]
					}
				}),
				makeBevel('pc-bv-1', {
					style: 'inner-bevel',
					technique: 'chisel-hard',
					depth: 1.6,
					size: 7,
					glossContour: createContourSpec('ring'),
					highlightOpacity: 0.85,
					shadowOpacity: 0.65
				}),
				makeDropShadow('pc-ds-1', { distance: 8, size: 14, opacity: 0.42, color: '#17100c' })
			]
		}
	},
	{
		id: 'preset-warm-neon',
		name: 'Warm Neon Tube',
		category: 'atelier',
		swatch: '#f59e0b',
		fillOpacity: 0,
		effects: {
			enabled: true,
			items: [
				makeStroke('pn-st-1', { color: '#fff3d6', size: 3.5, position: 'center', opacity: 1 }),
				makeOuterGlow('pn-og-1', {
					color: '#e58e45',
					opacity: 0.9,
					size: 28,
					spread: 0.14,
					technique: 'softer',
					blendMode: 'screen'
				}),
				makeInnerGlow('pn-ig-1', {
					color: '#ffd580',
					opacity: 0.75,
					size: 8,
					source: 'edge',
					blendMode: 'screen'
				})
			]
		}
	},
	{
		id: 'preset-paper-cutout',
		name: 'Paper Cutout',
		category: 'atelier',
		swatch: '#e8e0d4',
		fillOpacity: 1,
		effects: {
			enabled: true,
			items: [
				makeInnerShadow('pp-is-1', {
					distance: 2,
					size: 3,
					opacity: 0.25,
					color: '#ffffff',
					blendMode: 'screen',
					useGlobalLight: false,
					angle: 120
				}),
				makeDropShadow('pp-ds-1', { distance: 16, size: 22, opacity: 0.36, color: '#1b1410' })
			]
		}
	},
	{
		id: 'preset-letterpress',
		name: 'Letterpress Deboss',
		category: 'atelier',
		swatch: '#8c7a6b',
		fillOpacity: 1,
		effects: {
			enabled: true,
			items: [
				makeBevel('pl-bv-1', {
					style: 'inner-bevel',
					technique: 'smooth',
					direction: 'down',
					depth: 1.4,
					size: 5,
					highlightOpacity: 0.55,
					shadowOpacity: 0.65
				}),
				makeInnerShadow('pl-is-1', { distance: 3, size: 5, opacity: 0.45, color: '#1a120d' })
			]
		}
	},
	{
		id: 'preset-comic-ink',
		name: 'Comic Ink Outline',
		category: 'atelier',
		swatch: '#1a1410',
		fillOpacity: 1,
		effects: {
			enabled: true,
			items: [
				makeStroke('pk-st-1', { color: '#18120e', size: 6, position: 'outside', opacity: 1 }),
				makeDropShadow('pk-ds-1', {
					color: '#18120e',
					distance: 8,
					size: 0,
					spread: 0.9,
					opacity: 0.92,
					blendMode: 'normal',
					useGlobalLight: false,
					angle: 135
				})
			]
		}
	},
	{
		id: 'preset-gold-bevel',
		name: 'Brushed Gold Bevel',
		category: 'atelier',
		swatch: '#d9a441',
		fillOpacity: 1,
		effects: {
			enabled: true,
			items: [
				makeColorOverlay('pg-co-1', { color: '#d49d3b', opacity: 0.9, blendMode: 'normal' }),
				makeSatin('pg-sa-1', {
					color: '#5c3a12',
					opacity: 0.35,
					distance: 10,
					size: 14,
					contour: createContourSpec('ring'),
					invert: true
				}),
				makeBevel('pg-bv-1', {
					style: 'inner-bevel',
					technique: 'chisel-soft',
					depth: 1.8,
					size: 10,
					glossContour: createContourSpec('cone'),
					highlightColor: '#fff5d1',
					highlightOpacity: 0.85,
					shadowOpacity: 0.6
				})
			]
		}
	},
	{
		id: 'preset-frosted-satin',
		name: 'Frosted Satin Rim',
		category: 'atelier',
		swatch: '#c8d6d9',
		fillOpacity: 0.35,
		effects: {
			enabled: true,
			items: [
				makeStroke('pf-st-1', { color: '#f9f6f1', size: 2, position: 'inside', opacity: 0.65 }),
				makeInnerGlow('pf-ig-1', {
					color: '#f2f6f5',
					opacity: 0.45,
					size: 18,
					source: 'edge',
					blendMode: 'screen'
				}),
				makeDropShadow('pf-ds-1', { distance: 12, size: 24, opacity: 0.25, color: '#14100d' })
			]
		}
	},
	{
		id: 'preset-studio-lift',
		name: 'Soft Studio Lift',
		category: 'atelier',
		swatch: '#4a3d34',
		fillOpacity: 1,
		effects: {
			enabled: true,
			items: [
				makeDropShadow('psl-ds-1', {
					distance: 4,
					size: 6,
					opacity: 0.28,
					color: '#120d0a',
					useGlobalLight: true
				}),
				makeDropShadow('psl-ds-2', {
					distance: 18,
					size: 36,
					opacity: 0.24,
					color: '#120d0a',
					useGlobalLight: true
				})
			]
		}
	},
	// === Atelier Dark Glass (3 GPU Liquid Glass Variants) ===
	{
		id: 'preset-dark-glass-espresso',
		name: 'Dark Glass · Espresso',
		category: 'atelier',
		swatch: '#241c18',
		fillOpacity: 0.22,
		effects: {
			enabled: true,
			items: [
				makeLiquidGlass('pdge-lg-1', {
					frostBlur: 18,
					refraction: 14,
					bevelWidth: 26,
					dispersion: 0.14,
					tintColor: '#241c18',
					tintOpacity: 0.62,
					specular: 0.68
				}),
				makeStroke('pdge-st-1', {
					color: '#f0e7de',
					size: 1.5,
					position: 'inside',
					opacity: 0.34
				}),
				makeDropShadow('pdge-ds-1', {
					distance: 14,
					size: 28,
					opacity: 0.42,
					color: '#0e0a07',
					useGlobalLight: true
				})
			]
		}
	},
	{
		id: 'preset-dark-glass-copper',
		name: 'Dark Glass · Copper Bevel',
		category: 'atelier',
		swatch: '#c4681e',
		fillOpacity: 0.24,
		effects: {
			enabled: true,
			items: [
				makeLiquidGlass('pdgc-lg-1', {
					frostBlur: 16,
					refraction: 18,
					bevelWidth: 32,
					dispersion: 0.22,
					tintColor: '#211611',
					tintOpacity: 0.66,
					specular: 0.85
				}),
				makeInnerGlow('pdgc-ig-1', {
					color: '#e58e45',
					opacity: 0.42,
					size: 16,
					source: 'edge',
					blendMode: 'screen'
				}),
				makeStroke('pdgc-st-1', {
					color: '#c4681e',
					size: 2,
					position: 'inside',
					opacity: 0.88
				}),
				makeDropShadow('pdgc-ds-1', {
					distance: 14,
					size: 30,
					opacity: 0.45,
					color: '#0e0a07',
					useGlobalLight: true
				})
			]
		}
	},
	{
		id: 'preset-dark-glass-obsidian',
		name: 'Dark Glass · Obsidian',
		category: 'atelier',
		swatch: '#15110e',
		fillOpacity: 0.16,
		effects: {
			enabled: true,
			items: [
				makeLiquidGlass('pdgo-lg-1', {
					frostBlur: 24,
					refraction: 12,
					bevelWidth: 22,
					dispersion: 0.08,
					tintColor: '#14100d',
					tintOpacity: 0.56,
					specular: 0.76
				}),
				makeStroke('pdgo-st-1', {
					color: '#f5efe6',
					size: 1.5,
					position: 'inside',
					opacity: 0.48
				}),
				makeDropShadow('pdgo-ds-1', {
					distance: 16,
					size: 32,
					opacity: 0.48,
					color: '#0b0806',
					useGlobalLight: true
				})
			]
		}
	},
	// === Atelier Écru Glass (3 GPU Liquid Glass Variants) ===
	{
		id: 'preset-ecru-glass-satin',
		name: 'Écru Glass · Papier Satin',
		category: 'atelier',
		swatch: '#f5efe6',
		fillOpacity: 0.2,
		effects: {
			enabled: true,
			items: [
				makeLiquidGlass('pegs-lg-1', {
					frostBlur: 18,
					refraction: 14,
					bevelWidth: 24,
					dispersion: 0.12,
					tintColor: '#f8f4ed',
					tintOpacity: 0.58,
					specular: 0.72
				}),
				makeStroke('pegs-st-1', {
					color: '#fffdf9',
					size: 1.5,
					position: 'inside',
					opacity: 0.85
				}),
				makeDropShadow('pegs-ds-1', {
					distance: 10,
					size: 24,
					opacity: 0.18,
					color: '#2b221c',
					useGlobalLight: true
				})
			]
		}
	},
	{
		id: 'preset-ecru-glass-copper',
		name: 'Écru Glass · Copper Glaze',
		category: 'atelier',
		swatch: '#e58e45',
		fillOpacity: 0.22,
		effects: {
			enabled: true,
			items: [
				makeLiquidGlass('pegc-lg-1', {
					frostBlur: 16,
					refraction: 16,
					bevelWidth: 28,
					dispersion: 0.18,
					tintColor: '#f4e8d8',
					tintOpacity: 0.56,
					specular: 0.78
				}),
				makeInnerGlow('pegc-ig-1', {
					color: '#e58e45',
					opacity: 0.3,
					size: 14,
					source: 'edge',
					blendMode: 'normal'
				}),
				makeStroke('pegc-st-1', {
					color: '#c4681e',
					size: 1.8,
					position: 'inside',
					opacity: 0.82
				}),
				makeDropShadow('pegc-ds-1', {
					distance: 10,
					size: 24,
					opacity: 0.2,
					color: '#2b221c',
					useGlobalLight: true
				})
			]
		}
	},
	{
		id: 'preset-ecru-glass-linen',
		name: 'Écru Glass · Clear Linen',
		category: 'atelier',
		swatch: '#fdfbf7',
		fillOpacity: 0.12,
		effects: {
			enabled: true,
			items: [
				makeLiquidGlass('pegl-lg-1', {
					frostBlur: 12,
					refraction: 20,
					bevelWidth: 30,
					dispersion: 0.2,
					tintColor: '#fdfbf7',
					tintOpacity: 0.34,
					specular: 0.88
				}),
				makeStroke('pegl-st-1', {
					color: '#ffffff',
					size: 2,
					position: 'inside',
					opacity: 0.9
				}),
				makeDropShadow('pegl-ds-1', {
					distance: 10,
					size: 22,
					opacity: 0.16,
					color: '#251e18',
					useGlobalLight: true
				})
			]
		}
	}
]

function sanitizePresetColorsDeep(val: unknown): unknown {
	if (typeof val === 'string') {
		if (val.startsWith('#')) {
			return parseFlexibleHex(val) ?? '#c4681e'
		}
		return val.slice(0, 120)
	}
	if (Array.isArray(val)) return val.map(sanitizePresetColorsDeep)
	if (val && typeof val === 'object') {
		const out: Record<string, unknown> = {}
		for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
			if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue
			out[k] = sanitizePresetColorsDeep(v)
		}
		return out
	}
	return val
}

export function clonePresetEffects(preset: LayerStylePreset): LayerEffectsV2 {
	const cloned = structuredClone(preset.effects)
	cloned.items = (cloned.items ?? []).map((it) => ({ ...it, id: makeId('fx') }) as LayerFxItem)
	return cloned
}

export function serializeStylePresetIlfx(preset: LayerStylePreset): string {
	return JSON.stringify(
		{
			format: 'imagelab-layer-style',
			version: 1,
			name: preset.name,
			swatch: preset.swatch,
			fillOpacity: preset.fillOpacity,
			effects: preset.effects,
			...(preset.blendOptions ? { blendOptions: preset.blendOptions } : {})
		},
		null,
		2
	)
}

export function parseStylePresetIlfx(rawJson: string): LayerStylePreset | null {
	try {
		const parsed = JSON.parse(rawJson) as Record<string, unknown>
		if (!parsed || typeof parsed !== 'object') return null
		if (parsed.format !== 'imagelab-layer-style') return null
		if (typeof parsed.name !== 'string' || !parsed.name.trim()) return null
		const fx = parsed.effects as Record<string, unknown> | undefined
		if (!fx || !Array.isArray(fx.items)) return null
		const safeFill =
			typeof parsed.fillOpacity === 'number' ? Math.max(0, Math.min(1, parsed.fillOpacity)) : 1
		const swatch =
			typeof parsed.swatch === 'string' ? (parseFlexibleHex(parsed.swatch) ?? '#c4681e') : '#c4681e'
		return {
			id: makeId('style'),
			name: parsed.name.trim().slice(0, 48),
			category: 'user',
			swatch,
			fillOpacity: safeFill,
			effects: sanitizePresetColorsDeep(fx) as LayerEffectsV2,
			...(parsed.blendOptions && typeof parsed.blendOptions === 'object'
				? { blendOptions: sanitizePresetColorsDeep(parsed.blendOptions) as LayerBlendOptions }
				: {})
		}
	} catch {
		return null
	}
}

export function loadUserFxPresets(): LayerStylePreset[] {
	if (typeof localStorage === 'undefined') return []
	try {
		const raw = localStorage.getItem(USER_PRESETS_KEY)
		if (!raw) return []
		const list = JSON.parse(raw)
		if (!Array.isArray(list)) return []
		return list.filter((p): p is LayerStylePreset =>
			Boolean(p && typeof p.id === 'string' && typeof p.name === 'string' && p.effects?.items)
		)
	} catch {
		return []
	}
}

export function saveUserFxPresets(presets: LayerStylePreset[]): void {
	if (typeof localStorage === 'undefined') return
	try {
		localStorage.setItem(USER_PRESETS_KEY, JSON.stringify(presets.slice(0, 64)))
	} catch {
		// Ignore quota errors gracefully
	}
}
