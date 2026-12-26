import { defaultRelight } from '../../lib/demoProjects'
import { makeId } from '../../lib/id'
import { isIdentityPerceptionTransform } from '../../lib/perceptionAlign'
import type { LayerRelightOverride, Light3D, RelightSettings } from '../../lib/types'
import { pushDocHistory, updateActiveDoc } from '../studioHelpers'
import type { StudioSliceCreator, StudioState } from '../studioTypes'

export type RelightSlice = Pick<
	StudioState,
	| 'clearPerceptionMap'
	| 'updatePerceptionTransform'
	| 'updateLayerRelight'
	| 'updateRelight'
	| 'addLight'
	| 'addLightAt'
	| 'updateLight'
	| 'removeLight'
	| 'duplicateLight'
	| 'applyLightingPreset'
	| 'applyCustomRelightSettings'
	| 'updateDepthFx'
>

export const createRelightSlice: StudioSliceCreator<RelightSlice> = (set) => ({
	clearPerceptionMap: (id, kind) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const nextDoc = {
					...doc,
					layers: doc.layers.map((l) => {
						if (l.id !== id) return l
						const nextPerc = { ...l.perception }
						if (kind === 'normals') {
							delete nextPerc.normalDataUrl
							delete nextPerc.normalTransform
						} else if (kind === 'depth') {
							delete nextPerc.depthDataUrl
							delete nextPerc.depthTransform
						} else if (kind === 'segmentation') {
							delete nextPerc.segmentationDataUrl
							delete nextPerc.segmentationTransform
						} else if (kind === 'albedo') {
							delete nextPerc.albedoDataUrl
							delete nextPerc.albedoTransform
						} else if (kind === 'roughness') {
							delete nextPerc.roughnessDataUrl
						} else if (kind === 'metallic') {
							delete nextPerc.metallicDataUrl
						} else if (kind === 'ao') {
							delete nextPerc.aoDataUrl
						} else if (kind === 'emissive') {
							delete nextPerc.emissiveDataUrl
						}
						return { ...l, perception: nextPerc }
					})
				}
				return pushDocHistory(nextDoc, `Clear ${kind}`, 'layer')
			})
		),

	updatePerceptionTransform: (id, kind, transform, recordHistory = false) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const clean = isIdentityPerceptionTransform(transform) ? undefined : transform
				const nextDoc = {
					...doc,
					layers: doc.layers.map((l) => {
						if (l.id !== id) return l
						const nextPerc = { ...l.perception }
						if (kind === 'normals') nextPerc.normalTransform = clean
						else if (kind === 'depth') nextPerc.depthTransform = clean
						else nextPerc.segmentationTransform = clean
						return { ...l, perception: nextPerc }
					}),
					modifiedAt: Date.now()
				}
				return recordHistory ? pushDocHistory(nextDoc, `Align ${kind}`, 'layer') : nextDoc
			})
		),

	updateLayerRelight: (id, patch, recordHistory = false) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const nextDoc = {
					...doc,
					layers: doc.layers.map((l) => {
						if (l.id !== id) return l
						if (patch === undefined) {
							const rest = { ...l }
							delete rest.relight
							return rest
						}
						const merged: LayerRelightOverride = { ...l.relight, ...patch }
						for (const key of Object.keys(merged) as Array<keyof LayerRelightOverride>) {
							if (merged[key] === undefined) delete merged[key]
						}
						if (Object.keys(merged).length === 0) {
							const rest = { ...l }
							delete rest.relight
							return rest
						}
						return { ...l, relight: merged }
					}),
					modifiedAt: Date.now()
				}
				return recordHistory ? pushDocHistory(nextDoc, 'Layer Relight', 'relight') : nextDoc
			})
		),

	updateRelight: (patch, recordHistory = false) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const nextDoc = {
					...doc,
					relight: { ...doc.relight, ...patch },
					modifiedAt: Date.now()
				}
				return recordHistory ? pushDocHistory(nextDoc, 'Relight 3D', 'relight') : nextDoc
			})
		),

	addLight: () =>
		set((s) => {
			const id = makeId('light')
			const res = updateActiveDoc(s, (doc) => {
				if (doc.relight.lights.length >= 6) return doc
				const light: Light3D = {
					id,
					name: `Light ${doc.relight.lights.length + 1}`,
					enabled: true,
					kind: 'point',
					x: 0.5,
					y: 0.32,
					z: 0.72,
					color: '#fff4e6',
					intensity: 1.15,
					radius: 1.75,
					specular: 0
				}
				return pushDocHistory(
					{
						...doc,
						relight: { ...doc.relight, enabled: true, lights: [...doc.relight.lights, light] }
					},
					'Add 3D Light',
					'relight'
				)
			})
			return { ...res, selectedLightId: id }
		}),

	addLightAt: (nx, ny) =>
		set((s) => {
			const id = makeId('light')
			const res = updateActiveDoc(s, (doc) => {
				if (doc.relight.lights.length >= 6) return doc
				const light: Light3D = {
					id,
					name: `Light ${doc.relight.lights.length + 1}`,
					enabled: true,
					kind: 'point',
					x: Number(Math.min(1.25, Math.max(-0.25, nx)).toFixed(3)),
					y: Number(Math.min(1.25, Math.max(-0.25, ny)).toFixed(3)),
					z: 0.72,
					color: '#fff4e6',
					intensity: 1.15,
					radius: 1.75,
					specular: 0
				}
				return pushDocHistory(
					{
						...doc,
						relight: { ...doc.relight, enabled: true, lights: [...doc.relight.lights, light] }
					},
					'Add 3D Light',
					'relight'
				)
			})
			return { ...res, selectedLightId: id }
		}),

	updateLight: (lightId, patch, recordHistory = false) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const nextDoc = {
					...doc,
					relight: {
						...doc.relight,
						lights: doc.relight.lights.map((l) => (l.id === lightId ? { ...l, ...patch } : l))
					},
					modifiedAt: Date.now()
				}
				return recordHistory ? pushDocHistory(nextDoc, 'Move 3D Light', 'relight') : nextDoc
			})
		),

	removeLight: (lightId) =>
		set((s) =>
			updateActiveDoc(s, (doc) =>
				pushDocHistory(
					{
						...doc,
						relight: {
							...doc.relight,
							lights: doc.relight.lights.filter((l) => l.id !== lightId)
						}
					},
					'Remove 3D Light',
					'relight'
				)
			)
		),

	duplicateLight: (lightId) =>
		set((s) => {
			let nextId: string | null = null
			const res = updateActiveDoc(s, (doc) => {
				if (doc.relight.lights.length >= 6) return doc
				const src = doc.relight.lights.find((l) => l.id === lightId)
				if (!src) return doc
				nextId = makeId('light')
				const copy = {
					...src,
					id: nextId,
					name: `${src.name} Copy`,
					x: Math.min(0.95, src.x + 0.06),
					y: Math.min(0.95, src.y + 0.06),
					affectedLayerIds: src.affectedLayerIds ? [...src.affectedLayerIds] : undefined
				}
				return pushDocHistory(
					{
						...doc,
						relight: {
							...doc.relight,
							lights: [...doc.relight.lights, copy]
						}
					},
					'Duplicate 3D Light',
					'relight'
				)
			})
			return nextId ? { ...res, selectedLightId: nextId } : res
		}),

	applyLightingPreset: (preset) =>
		set((s) => {
			let nextSelected: string | null = null
			const res = updateActiveDoc(s, (doc) => {
				let nextRelight: RelightSettings
				if (preset === 'studio') {
					nextRelight = defaultRelight(true)
				} else if (preset === 'golden') {
					nextRelight = {
						...defaultRelight(true),
						ambientIntensity: 0.38,
						ambientColor: '#665042',
						roughness: 0.74,
						normalStrength: 0.9,
						toneMapper: 'pbr-neutral',
						lights: [
							{
								id: 'light-sun',
								name: 'Golden Sun',
								enabled: true,
								kind: 'point',
								x: 0.18,
								y: 0.26,
								z: 0.72,
								color: '#ffc685',
								intensity: 1.45,
								radius: 1.85,
								specular: 0
							},
							{
								id: 'light-sky',
								name: 'Sky Fill',
								enabled: true,
								kind: 'directional',
								x: 0.85,
								y: 0.22,
								z: 0.82,
								color: '#aacbf2',
								intensity: 0.45,
								radius: 1.6,
								specular: 0
							}
						]
					}
				} else if (preset === 'cyber') {
					nextRelight = {
						...defaultRelight(true),
						ambientIntensity: 0.22,
						ambientColor: '#16242f',
						roughness: 0.44,
						normalStrength: 1.15,
						toneMapper: 'agx',
						lights: [
							{
								id: 'light-cyan',
								name: 'Teal Rim',
								enabled: true,
								kind: 'rim',
								x: 0.14,
								y: 0.32,
								z: 0.42,
								color: '#2dd4bf',
								intensity: 1.75,
								radius: 1.45,
								specular: 0.2
							},
							{
								id: 'light-amber',
								name: 'Amber Neon',
								enabled: true,
								kind: 'point',
								x: 0.84,
								y: 0.42,
								z: 0.5,
								color: '#f59e0b',
								intensity: 1.6,
								radius: 1.5,
								specular: 0.15
							}
						]
					}
				} else if (preset === 'noir') {
					nextRelight = {
						...defaultRelight(true),
						ambientIntensity: 0.14,
						ambientColor: '#1b1d22',
						roughness: 0.62,
						normalStrength: 1.2,
						toneMapper: 'agx',
						lights: [
							{
								id: 'light-noir',
								name: 'Hard Key',
								enabled: true,
								kind: 'point',
								x: 0.22,
								y: 0.16,
								z: 0.52,
								color: '#f5f2ed',
								intensity: 1.9,
								radius: 1.15,
								specular: 0
							}
						]
					}
				} else {
					nextRelight = { ...doc.relight, enabled: false }
				}
				nextSelected = nextRelight.lights[0]?.id ?? null
				return pushDocHistory({ ...doc, relight: nextRelight }, `Preset: ${preset}`, 'relight')
			})
			return { ...res, selectedLightId: nextSelected }
		}),

	applyCustomRelightSettings: (relight, label) =>
		set((s) => {
			let nextSelected: string | null = null
			const res = updateActiveDoc(s, (doc) => {
				const cloned: RelightSettings = {
					...relight,
					lights: relight.lights.map((l) => {
						const copy = { ...l }
						delete copy.affectedLayerIds
						return copy
					})
				}
				nextSelected = cloned.lights[0]?.id ?? null
				return pushDocHistory({ ...doc, relight: cloned }, `Preset: ${label}`, 'relight')
			})
			return { ...res, selectedLightId: nextSelected }
		}),

	updateDepthFx: (patch, commit = false) =>
		set((s) =>
			updateActiveDoc(s, (doc) => {
				const nextDoc = {
					...doc,
					depthFx: { ...doc.depthFx, ...patch },
					modifiedAt: Date.now()
				}
				return commit ? pushDocHistory(nextDoc, 'Depth FX', 'relight') : nextDoc
			})
		)
})
