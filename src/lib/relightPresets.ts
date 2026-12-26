// Custom & Editable 3D Relight Presets Engine
// -------------------------------------------
// Description: Local-first persistence and cloning helpers for user-created and
// customized 3D lighting mood presets (zero remote storage, safe SSR fallback).

import type { RelightSettings } from './types'

export type BuiltInRelightPresetId = 'studio' | 'golden' | 'cyber' | 'noir' | 'flat'

export interface CustomLightingPreset {
	id: string
	name: string
	/** If set, overrides the matching built-in mood preset slot until restored. */
	builtInId?: BuiltInRelightPresetId
	relight: RelightSettings
	swatchPrimary: string
	swatchSecondary: string
	updatedAt: number
}

export const RELIGHT_PRESETS_STORAGE_KEY = 'imagelab.relightPresets.v1'

export function cloneRelightForPreset(src: RelightSettings): RelightSettings {
	return {
		...src,
		lights: src.lights.map((l) => {
			const copy = { ...l }
			// Strip document-specific layer links so presets transfer cleanly across projects
			delete copy.affectedLayerIds
			return copy
		})
	}
}

export function derivePresetSwatches(relight: RelightSettings): {
	primary: string
	secondary: string
} {
	const enabledLights = relight.lights.filter((l) => l.enabled)
	const primary = enabledLights[0]?.color ?? relight.lights[0]?.color ?? '#fff4e6'
	const secondary =
		enabledLights[1]?.color ?? relight.ambientColor ?? (relight.enabled ? '#2f241d' : '#d8cfc4')
	return { primary, secondary }
}

export function createCustomLightingPreset(
	name: string,
	relight: RelightSettings,
	options?: { id?: string; builtInId?: BuiltInRelightPresetId }
): CustomLightingPreset {
	const cleanName = name.trim().slice(0, 28) || 'Custom Look'
	const cloned = cloneRelightForPreset(relight)
	const { primary, secondary } = derivePresetSwatches(cloned)
	return {
		id:
			options?.id ?? `preset-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
		name: cleanName,
		builtInId: options?.builtInId,
		relight: cloned,
		swatchPrimary: primary,
		swatchSecondary: secondary,
		updatedAt: Date.now()
	}
}

export function upsertCustomLightingPreset(
	list: ReadonlyArray<CustomLightingPreset>,
	preset: CustomLightingPreset
): CustomLightingPreset[] {
	const matchIdx = list.findIndex(
		(item) =>
			item.id === preset.id ||
			(preset.builtInId !== undefined && item.builtInId === preset.builtInId)
	)
	if (matchIdx === -1) return [...list, preset]
	return list.map((item, idx) => (idx === matchIdx ? preset : item))
}

export function removeCustomLightingPreset(
	list: ReadonlyArray<CustomLightingPreset>,
	idOrBuiltIn: string
): CustomLightingPreset[] {
	return list.filter((item) => item.id !== idOrBuiltIn && item.builtInId !== idOrBuiltIn)
}

export function loadCustomLightingPresets(): CustomLightingPreset[] {
	if (typeof window === 'undefined') return []
	try {
		const raw = window.localStorage.getItem(RELIGHT_PRESETS_STORAGE_KEY)
		if (!raw) return []
		const parsed = JSON.parse(raw)
		if (!Array.isArray(parsed)) return []
		return parsed.filter(
			(item): item is CustomLightingPreset =>
				Boolean(item) &&
				typeof item.id === 'string' &&
				typeof item.name === 'string' &&
				Boolean(item.relight) &&
				Array.isArray(item.relight.lights)
		)
	} catch {
		return []
	}
}

export function saveCustomLightingPresets(list: ReadonlyArray<CustomLightingPreset>): void {
	if (typeof window === 'undefined') return
	try {
		window.localStorage.setItem(RELIGHT_PRESETS_STORAGE_KEY, JSON.stringify(list))
	} catch {
		// Ignore quota / privacy-mode storage errors
	}
}
