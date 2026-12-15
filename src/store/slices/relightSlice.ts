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
					y: 0.35,
					z: 0.5,
					color: '#ffffff',
					intensity: 1.4,
					radius: 1.2,
					specular: 1.0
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
					z: 0.5,
					color: '#ffffff',
					intensity: 1.5,
					radius: 1.25,
					specular: 1.0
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
						enabled: true,
						ambientIntensity: 0.32,
						ambientColor: '#4c382c',
						roughness: 0.32,
						normalStrength: 1.1,
						bumpFromDepth: false,
						lights: [
							{
								id: 'light-sun',
								name: 'Golden Sun',
								enabled: true,
								kind: 'point',
								x: 0.16,
								y: 0.28,
								z: 0.55,
								color: '#ffb454',
								intensity: 2.1,
								radius: 1.5,
								specular: 1.2
							},
							{
								id: 'light-sky',
								name: 'Sky Fill',
								enabled: true,
								kind: 'rim',
								x: 0.85,
								y: 0.2,
								z: 0.45,
								color: '#80bfff',
								intensity: 0.9,
								radius: 1.4,
								specular: 0.5
							}
						]
					}
				} else if (preset === 'cyber') {
					nextRelight = {
						enabled: true,
						ambientIntensity: 0.18,
						ambientColor: '#12202c',
						roughness: 0.2,
						normalStrength: 1.25,
						bumpFromDepth: false,
						lights: [
							{
								id: 'light-cyan',
								name: 'Cyan Rim',
								enabled: true,
								kind: 'rim',
								x: 0.14,
								y: 0.32,
								z: 0.35,
								color: '#22d3ee',
								intensity: 2.2,
								radius: 1.35,
								specular: 1.4
							},
							{
								id: 'light-amber',
								name: 'Amber Neon',
								enabled: true,
								kind: 'point',
								x: 0.84,
								y: 0.42,
								z: 0.42,
								color: '#f59e0b',
								intensity: 2.0,
								radius: 1.35,
								specular: 1.3
							}
						]
					}
				} else if (preset === 'noir') {
					nextRelight = {
						enabled: true,
						ambientIntensity: 0.12,
						ambientColor: '#1b1d22',
						roughness: 0.25,
						normalStrength: 1.35,
						bumpFromDepth: false,
						lights: [
							{
								id: 'light-noir',
								name: 'Hard Key',
								enabled: true,
								kind: 'point',
								x: 0.22,
								y: 0.15,
								z: 0.42,
								color: '#f5f5f5',
								intensity: 2.4,
								radius: 1.0,
								specular: 1.5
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
