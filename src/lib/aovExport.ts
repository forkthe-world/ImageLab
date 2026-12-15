// AOV / 3D Render-Pass Pack Exporter
// ------------------------------------
// Description: Packages beauty, unlit, per-layer RGBA/perception/intrinsic PBR passes, and manifest.json into a ZIP.

import { strToU8, zipSync } from 'fflate'
import { dataUrlToBytes } from './container'
import type { Layer, StudioDocument } from './types'

export interface AovManifestEntry {
	layerId: string
	name: string
	kind: Layer['kind']
	visible: boolean
	opacity: number
	blendMode: Layer['blendMode']
	zDepth: number
	clippedToBelow: boolean
	files: Record<string, string>
}

export function buildAovPackZip(
	doc: StudioDocument,
	beautyPng: Uint8Array | null,
	unlitPng: Uint8Array | null
): Uint8Array {
	const files: Record<string, Uint8Array> = {}
	if (beautyPng && beautyPng.byteLength > 0) {
		files['00-beauty.png'] = beautyPng
	}
	if (unlitPng && unlitPng.byteLength > 0) {
		files['01-unlit.png'] = unlitPng
	}

	const manifestLayers: AovManifestEntry[] = []

	doc.layers.forEach((layer, idx) => {
		if (layer.isAiGuide) return
		const slug = layer.name.replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '') || 'layer'
		const folder = `layers/${String(idx + 1).padStart(2, '0')}-${slug}`
		const layerFiles: Record<string, string> = {}

		const addMap = (key: string, dataUrl?: string) => {
			if (!dataUrl) return
			const decoded = dataUrlToBytes(dataUrl)
			const filePath = `${folder}/${key}.${decoded.ext}`
			files[filePath] = decoded.bytes
			layerFiles[key] = filePath
		}

		addMap('rgb', layer.srcDataUrl)
		if (!layer.srcDataUrl && layer.svgMarkup) {
			const svgPath = `${folder}/rgb.svg`
			files[svgPath] = strToU8(layer.svgMarkup)
			layerFiles.rgb = svgPath
		}
		addMap('mask', layer.maskDataUrl)
		addMap('normals', layer.perception.normalDataUrl)
		addMap('depth', layer.perception.depthDataUrl)
		addMap('segmentation', layer.perception.segmentationDataUrl)
		addMap('albedo', layer.perception.albedoDataUrl)
		addMap('roughness', layer.perception.roughnessDataUrl)
		addMap('metallic', layer.perception.metallicDataUrl)
		addMap('ao', layer.perception.aoDataUrl)
		addMap('emissive', layer.perception.emissiveDataUrl)

		manifestLayers.push({
			layerId: layer.id,
			name: layer.name,
			kind: layer.kind,
			visible: layer.visible,
			opacity: layer.opacity,
			blendMode: layer.blendMode,
			zDepth: layer.zDepth,
			clippedToBelow: Boolean(layer.clippedToBelow),
			files: layerFiles
		})
	})

	const manifest = {
		format: 'imagelab-aov-pack-v1',
		exportedAt: new Date().toISOString(),
		document: {
			id: doc.id,
			name: doc.name,
			width: doc.width,
			height: doc.height,
			toneMapper: doc.relight.toneMapper ?? 'aces',
			relightEnabled: doc.relight.enabled
		},
		beauty: beautyPng ? '00-beauty.png' : null,
		unlit: unlitPng ? '01-unlit.png' : null,
		lights: doc.relight.lights,
		depthFx: doc.depthFx,
		layers: manifestLayers
	}

	files['manifest.json'] = strToU8(JSON.stringify(manifest, null, 2))
	return zipSync(files, { level: 0 })
}
