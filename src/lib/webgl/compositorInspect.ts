// Compositor Inspection, Hit-Testing & Pixel Readback Helpers
// -----------------------------------------------------------
// Extracted from compositor.ts so pixel inspection, perception dimension queries,
// alpha-aware layer hit-testing, eyedropper readback, world-depth sampling, and
// histogram composite sampling live independently of WebGL2 draw orchestration.

import { buildGroupMap, resolveEffectiveLayerProps } from '../layerGroups'
import { computeEffectiveMaskAlpha } from '../maskOps'
import { applyPerceptionUv } from '../perceptionAlign'
import type { Layer, StudioDocument, ViewChannel } from '../types'
import { invertAffine3x3, readSourceRgbaAt } from './compositorCanvas2d'
import { computeNormalRotMat2, decodeNormalSample } from './normalMath'
import { computeCalibratedWorldDepth } from './pbrMath'

export interface InspectPixelSample {
	layerId: string
	layerName: string
	channel: ViewChannel
	hasMap: boolean
	inBounds: boolean
	artX: number
	artY: number
	alpha: number
	nx?: number
	ny?: number
	nz?: number
	rawLen?: number
	validity?: number
	depth?: number
	hex?: string
	maskPct?: number
	maskMode?: 'ai-edit' | 'opacity'
}

export interface PerceptionDimInfo {
	srcW: number
	srcH: number
	mapW: number
	mapH: number
	ratioMismatch: boolean
}

export interface CompositorInspectHost {
	readonly canvas: HTMLCanvasElement
	readonly gl: WebGL2RenderingContext | null
	readonly ctx2d: CanvasRenderingContext2D | null
	readonly fboPostOut: { fbo: WebGLFramebuffer; tex: WebGLTexture } | null
	readonly fboW: number
	readonly fboH: number
	readonly liveMaskOverride: { layerId: string; canvas: HTMLCanvasElement } | null | undefined
	getLayerPrimarySource: (layer: Layer) => HTMLImageElement | HTMLCanvasElement | null
	getLayerPrimaryDrawInfo?: (layer: Layer) => {
		source: HTMLImageElement | HTMLCanvasElement | null
		drawLayer: Layer
	}
	getUrlSource: (cacheId: string, url?: string) => HTMLImageElement | HTMLCanvasElement | null
	resolveLayerMaskSource: (layer: Layer) => HTMLImageElement | HTMLCanvasElement | null
	renderNow: () => void
}

export function inspectDocumentPixelAt(
	host: CompositorInspectHost,
	doc: StudioDocument,
	channel: ViewChannel,
	artX: number,
	artY: number,
	soloSelected = true
): InspectPixelSample | null {
	if (channel === 'composite') return null
	const hasMapFor = (l: Layer): boolean => {
		if (channel === 'alpha') return true
		if (channel === 'albedo') return Boolean(l.perception.albedoDataUrl || l.srcDataUrl)
		if (channel === 'normals') return Boolean(l.perception.normalDataUrl)
		if (channel === 'depth') return Boolean(l.perception.depthDataUrl)
		if (channel === 'segmentation') return Boolean(l.perception.segmentationDataUrl)
		if (channel === 'mask') {
			const live = host.liveMaskOverride
			return Boolean(l.maskDataUrl || (live && live.layerId === l.id))
		}
		return false
	}

	let target: Layer | null = null
	if (soloSelected) {
		target = doc.layers.find((l) => l.id === doc.selectedLayerId) ?? null
	} else {
		for (let i = doc.layers.length - 1; i >= 0; i--) {
			const l = doc.layers[i]
			if (!l.visible || !hasMapFor(l)) continue
			const m = invertAffine3x3(l, doc.width, doc.height)
			const u = m[0] * artX + m[3] * artY + m[6]
			const v = m[1] * artX + m[4] * artY + m[7]
			if (u >= 0 && u <= 1 && v >= 0 && v <= 1) {
				target = l
				break
			}
		}
		if (!target) {
			target = doc.layers.find((l) => l.id === doc.selectedLayerId) ?? null
		}
	}
	if (!target) return null

	const hasMap = hasMapFor(target)
	const m = invertAffine3x3(target, doc.width, doc.height)
	const u = m[0] * artX + m[3] * artY + m[6]
	const v = m[1] * artX + m[4] * artY + m[7]
	if (u < 0 || u > 1 || v < 0 || v > 1) {
		return {
			layerId: target.id,
			layerName: target.name,
			channel,
			hasMap,
			inBounds: false,
			artX: Math.round(artX),
			artY: Math.round(artY),
			alpha: 0
		}
	}

	const primarySrc = host.getLayerPrimarySource(target)
	const rgba = primarySrc ? readSourceRgbaAt(primarySrc, u, v) : null
	const alpha = rgba ? rgba[3] / 255 : 0
	const base: InspectPixelSample = {
		layerId: target.id,
		layerName: target.name,
		channel,
		hasMap,
		inBounds: true,
		artX: Math.round(artX),
		artY: Math.round(artY),
		alpha
	}
	if (!hasMap) return base

	if (channel === 'normals') {
		const [mu, mv] = applyPerceptionUv(u, v, target.perception.normalTransform)
		if (mu < 0 || mu > 1 || mv < 0 || mv > 1) return { ...base, inBounds: false }
		const normSrc = host.getUrlSource(`${target.id}:norm`, target.perception.normalDataUrl)
		const nRgba = normSrc ? readSourceRgbaAt(normSrc, mu, mv) : null
		if (nRgba) {
			const decoded = decodeNormalSample(nRgba[0], nRgba[1], nRgba[2], nRgba[3], {
				flipX: doc.relight.flipNormalX,
				flipY: doc.relight.flipNormalY,
				strength: doc.relight.normalStrength,
				rotMat: computeNormalRotMat2(target.scaleX, target.scaleY, target.rotation)
			})
			base.nx = decoded.nx
			base.ny = decoded.ny
			base.nz = decoded.nz
			base.rawLen = decoded.rawLen
			base.validity = decoded.validity
		}
	} else if (channel === 'depth') {
		const [mu, mv] = applyPerceptionUv(u, v, target.perception.depthTransform)
		if (mu < 0 || mu > 1 || mv < 0 || mv > 1) return { ...base, inBounds: false }
		const depthSrc = host.getUrlSource(`${target.id}:depth`, target.perception.depthDataUrl)
		const dRgba = depthSrc ? readSourceRgbaAt(depthSrc, mu, mv) : null
		if (dRgba) base.depth = dRgba[0] / 255
	} else if (channel === 'segmentation') {
		const [mu, mv] = applyPerceptionUv(u, v, target.perception.segmentationTransform)
		if (mu < 0 || mu > 1 || mv < 0 || mv > 1) return { ...base, inBounds: false }
		const segSrc = host.getUrlSource(`${target.id}:seg`, target.perception.segmentationDataUrl)
		const sRgba = segSrc ? readSourceRgbaAt(segSrc, mu, mv) : null
		if (sRgba) {
			const toHex = (n: number) => n.toString(16).padStart(2, '0')
			base.hex = `#${toHex(sRgba[0])}${toHex(sRgba[1])}${toHex(sRgba[2])}`.toUpperCase()
		}
	} else if (channel === 'mask') {
		const maskSrc = host.resolveLayerMaskSource(target)
		const mRgba = maskSrc ? readSourceRgbaAt(maskSrc, u, v) : null
		if (mRgba) {
			const raw = (mRgba[0] / 255) * (mRgba[3] / 255)
			const mv = computeEffectiveMaskAlpha(raw, {
				inverted: target.maskInverted,
				density: target.maskDensity,
				disabled: false
			})
			base.maskPct = Math.round(mv * 100)
			base.maskMode = target.maskMode ?? 'opacity'
		}
	}

	return base
}

export function getDocumentPerceptionDimensions(
	host: CompositorInspectHost,
	doc: StudioDocument,
	layerId: string | null,
	channel: ViewChannel
): PerceptionDimInfo | null {
	if (
		channel !== 'normals' &&
		channel !== 'depth' &&
		channel !== 'segmentation' &&
		channel !== 'albedo'
	)
		return null
	const layer = doc.layers.find((l) => l.id === layerId)
	if (!layer) return null
	const mapUrl =
		channel === 'normals'
			? layer.perception.normalDataUrl
			: channel === 'depth'
				? layer.perception.depthDataUrl
				: channel === 'albedo'
					? layer.perception.albedoDataUrl
					: layer.perception.segmentationDataUrl
	if (!mapUrl) return null

	const primary = host.getLayerPrimarySource(layer)
	const mapCacheId =
		channel === 'normals'
			? `${layer.id}:norm`
			: channel === 'depth'
				? `${layer.id}:depth`
				: channel === 'albedo'
					? `${layer.id}:albedo`
					: `${layer.id}:seg`
	const mapSrc = host.getUrlSource(mapCacheId, mapUrl)
	if (!primary || !mapSrc) return null

	const srcW = primary instanceof HTMLImageElement ? primary.naturalWidth : primary.width
	const srcH = primary instanceof HTMLImageElement ? primary.naturalHeight : primary.height
	const mapW = mapSrc instanceof HTMLImageElement ? mapSrc.naturalWidth : mapSrc.width
	const mapH = mapSrc instanceof HTMLImageElement ? mapSrc.naturalHeight : mapSrc.height
	if (srcW <= 0 || srcH <= 0 || mapW <= 0 || mapH <= 0) return null

	const ratioMismatch = Math.abs(srcW / srcH / (mapW / mapH) - 1) > 0.025
	return { srcW, srcH, mapW, mapH, ratioMismatch }
}

export function hitTestDocumentLayerAt(
	host: CompositorInspectHost,
	doc: StudioDocument,
	artX: number,
	artY: number
): Layer | null {
	const groupMap = buildGroupMap(doc.groups)
	for (let i = doc.layers.length - 1; i >= 0; i--) {
		const layer = doc.layers[i]
		if (layer.kind === 'adjustment') continue
		const effProps = resolveEffectiveLayerProps(layer, groupMap)
		if (!effProps.visible) continue
		const primaryInfo = host.getLayerPrimaryDrawInfo
			? host.getLayerPrimaryDrawInfo(layer)
			: { source: host.getLayerPrimarySource(layer), drawLayer: layer }
		const m = invertAffine3x3(primaryInfo.drawLayer, doc.width, doc.height)
		const u = m[0] * artX + m[3] * artY + m[6]
		const v = m[1] * artX + m[4] * artY + m[7]
		if (u < 0 || u > 1 || v < 0 || v > 1) continue

		if (layer.kind === 'text') return layer

		const src = primaryInfo.source
		if (!src) return layer
		const rgba = readSourceRgbaAt(src, u, v)
		if (!rgba) return layer

		let effAlpha = rgba[3]
		if (effAlpha > 16 && layer.maskMode !== 'ai-edit' && !layer.maskDisabled) {
			const maskSrc = host.resolveLayerMaskSource(layer)
			const mRgba = maskSrc ? readSourceRgbaAt(maskSrc, u, v) : null
			if (mRgba) {
				const raw = (mRgba[0] / 255) * (mRgba[3] / 255)
				effAlpha *= computeEffectiveMaskAlpha(raw, {
					inverted: layer.maskInverted,
					density: layer.maskDensity,
					disabled: false
				})
			}
		}
		if (effAlpha > 16) return layer
	}
	return null
}

export function sampleCompositorPixelHex(
	host: CompositorInspectHost,
	screenX: number,
	screenY: number
): string | null {
	const dpr = window.devicePixelRatio || 1
	const px = Math.round(screenX * dpr)
	const toHex = (n: number) => n.toString(16).padStart(2, '0')
	if (!host.gl) {
		if (!host.ctx2d) return null
		const py2d = Math.round(screenY * dpr)
		if (px < 0 || py2d < 0 || px >= host.canvas.width || py2d >= host.canvas.height) return null
		host.renderNow()
		const d = host.ctx2d.getImageData(px, py2d, 1, 1).data
		return `#${toHex(d[0]!)}${toHex(d[1]!)}${toHex(d[2]!)}`
	}
	const py = Math.round(host.canvas.height - screenY * dpr)
	if (px < 0 || py < 0 || px >= host.canvas.width || py >= host.canvas.height) return null
	host.renderNow()
	const buf = new Uint8Array(4)
	host.gl.bindFramebuffer(host.gl.FRAMEBUFFER, null)
	host.gl.readPixels(px, py, 1, 1, host.gl.RGBA, host.gl.UNSIGNED_BYTE, buf)
	return `#${toHex(buf[0]!)}${toHex(buf[1]!)}${toHex(buf[2]!)}`
}

export function sampleDocumentWorldDepth(
	host: CompositorInspectHost,
	doc: StudioDocument,
	artX: number,
	artY: number
): number | null {
	for (let i = doc.layers.length - 1; i >= 0; i--) {
		const layer = doc.layers[i]
		if (!layer.visible || layer.opacity <= 0.02) continue
		const primarySrc = host.getLayerPrimarySource(layer)
		if (!primarySrc) continue
		const matInv = invertAffine3x3(layer, doc.width, doc.height)
		const u = matInv[0] * artX + matInv[3] * artY + matInv[6]
		const v = matInv[1] * artX + matInv[4] * artY + matInv[7]
		if (u < 0 || u > 1 || v < 0 || v > 1) continue
		const rgba = readSourceRgbaAt(primarySrc, u, v)
		if (!rgba || rgba[3] <= 25) continue

		const depthSrc = host.getUrlSource(`${layer.id}:depth`, layer.perception.depthDataUrl)
		let dVal: number | null = null
		if (depthSrc) {
			const [du, dv] = applyPerceptionUv(u, v, layer.perception.depthTransform)
			if (du >= 0 && du <= 1 && dv >= 0 && dv <= 1) {
				const dRgba = readSourceRgbaAt(depthSrc, du, dv)
				if (dRgba) dVal = dRgba[0] / 255
			}
		}
		return computeCalibratedWorldDepth(layer.zDepth, dVal, dVal !== null)
	}
	return null
}

export function sampleCompositorCompositeRgba(
	host: CompositorInspectHost,
	maxDim = 160
): Uint8ClampedArray | null {
	if (!host.gl) {
		if (!host.ctx2d || host.canvas.width <= 0 || host.canvas.height <= 0) return null
		host.renderNow()
		const cw = host.canvas.width
		const ch = host.canvas.height
		const step = Math.max(1, Math.floor(Math.max(cw, ch) / Math.max(16, maxDim)))
		const sw = Math.max(1, Math.floor(cw / step))
		const sh = Math.max(1, Math.floor(ch / step))
		const tmp = document.createElement('canvas')
		tmp.width = sw
		tmp.height = sh
		const tctx = tmp.getContext('2d')
		if (!tctx) return null
		tctx.drawImage(host.canvas, 0, 0, sw, sh)
		return tctx.getImageData(0, 0, sw, sh).data
	}
	if (!host.fboPostOut || host.fboW <= 0 || host.fboH <= 0) return null
	host.renderNow()
	const w = host.fboW
	const h = host.fboH
	const raw = new Uint8Array(w * h * 4)
	host.gl.bindFramebuffer(host.gl.FRAMEBUFFER, host.fboPostOut.fbo)
	host.gl.readPixels(0, 0, w, h, host.gl.RGBA, host.gl.UNSIGNED_BYTE, raw)
	const step = Math.max(1, Math.floor(Math.max(w, h) / Math.max(16, maxDim)))
	if (step === 1) return new Uint8ClampedArray(raw)
	const sw = Math.max(1, Math.floor(w / step))
	const sh = Math.max(1, Math.floor(h / step))
	const out = new Uint8ClampedArray(sw * sh * 4)
	for (let sy = 0; sy < sh; sy++) {
		const srcY = sy * step
		for (let sx = 0; sx < sw; sx++) {
			const srcOff = (srcY * w + sx * step) * 4
			const dstOff = (sy * sw + sx) * 4
			out[dstOff] = raw[srcOff]
			out[dstOff + 1] = raw[srcOff + 1]
			out[dstOff + 2] = raw[srcOff + 2]
			out[dstOff + 3] = raw[srcOff + 3]
		}
	}
	return out
}
