// Canvas2D Fallback Renderer, Text Rasterizer & Shared Geometry Helpers
// ---------------------------------------------------------------------
// Extracted from compositor.ts to isolate CPU/Canvas2D rendering, mask baking,
// 1x1 pixel readback, and text rasterization from the WebGL2 GPU pipeline.

import { CANVAS2D_BLEND_OP } from '../blendModes'
import { evaluateDarkroomRgb } from '../darkroomMath'
import { softProofRgb } from '../editorial/cmykProfiles'
import { buildGroupMap, resolveEffectiveLayerProps } from '../layerGroups'
import { clampMaskDensity, computeEffectiveMaskAlpha } from '../maskOps'
import type { Layer, StudioDocument, TextLayerStyle } from '../types'
import { hasCustomTypography, renderProTextToCanvas } from '../vector/touchType'
import type { CompositorCamera, CompositorViewOptions } from './compositor'

const CANVAS2D_BLEND = CANVAS2D_BLEND_OP

let sharedHitCanvas: HTMLCanvasElement | null = null
let sharedHitCtx: CanvasRenderingContext2D | null = null

export function hexToRgb01(hex: string): [number, number, number] {
	const clean = hex.replace('#', '')
	if (clean.length === 3) {
		const r = parseInt(clean[0] + clean[0], 16) / 255
		const g = parseInt(clean[1] + clean[1], 16) / 255
		const b = parseInt(clean[2] + clean[2], 16) / 255
		return [r, g, b]
	}
	if (clean.length >= 6) {
		const r = parseInt(clean.slice(0, 2), 16) / 255
		const g = parseInt(clean.slice(2, 4), 16) / 255
		const b = parseInt(clean.slice(4, 6), 16) / 255
		return [Number.isFinite(r) ? r : 1, Number.isFinite(g) ? g : 1, Number.isFinite(b) ? b : 1]
	}
	return [1, 1, 1]
}

export function invertAffine3x3(layer: Layer, docW: number, docH: number): Float32Array {
	const absSx = Math.max(0.01, Math.abs(layer.scaleX))
	const absSy = Math.max(0.01, Math.abs(layer.scaleY))
	const cx = layer.x + layer.width * absSx * 0.5
	const cy = layer.y + layer.height * absSy * 0.5
	const rad = (layer.rotation * Math.PI) / 180
	const cos = Math.cos(rad)
	const sin = Math.sin(rad)
	const sx = (layer.scaleX < 0 ? -1 : 1) * absSx * layer.width
	const sy = (layer.scaleY < 0 ? -1 : 1) * absSy * layer.height

	// Forward maps layerUv (0..1) -> artPx (0..docW, 0..docH):
	// First center UV at (-0.5..0.5), scale by (sx, sy), rotate by (cos, sin), translate by (cx, cy).
	// Inverse maps artPx -> layerUv:
	// dx = artPx.x - cx, dy = artPx.y - cy
	// rx = (dx * cos + dy * sin) / sx + 0.5
	// ry = (-dx * sin + dy * cos) / sy + 0.5
	const a00 = cos / sx
	const a01 = sin / sx
	const a02 = 0.5 - (cx * cos + cy * sin) / sx

	const a10 = -sin / sy
	const a11 = cos / sy
	const a12 = 0.5 - (-cx * sin + cy * cos) / sy

	void docW
	void docH
	// Column-major 3x3 for GLSL mat3
	return new Float32Array([a00, a10, 0, a01, a11, 0, a02, a12, 1])
}

export function renderTextToCanvas(
	style: TextLayerStyle,
	width: number,
	height: number,
	supersample = 1,
	subUv?: { u0: number; v0: number; uSpan: number; vSpan: number },
	bleedPx = 0
): HTMLCanvasElement {
	const pad = Math.max(0, Math.round(bleedPx))
	const logicalW = Math.max(16, Math.round(width))
	const logicalH = Math.max(16, Math.round(height))
	const totalW = logicalW + pad * 2
	const totalH = logicalH + pad * 2
	const u0 = subUv ? subUv.u0 : 0
	const v0 = subUv ? subUv.v0 : 0
	const uSpan = subUv ? Math.max(1e-4, subUv.uSpan) : 1
	const vSpan = subUv ? Math.max(1e-4, subUv.vSpan) : 1
	const subW = totalW * uSpan
	const subH = totalH * vSpan
	const maxSs = Math.min(16, 2048 / Math.max(1, subW, subH))
	const ss = Math.max(0.25, Math.min(maxSs, supersample))
	const canvas = document.createElement('canvas')
	canvas.width = Math.max(4, Math.round(subW * ss))
	canvas.height = Math.max(4, Math.round(subH * ss))
	const ctx = canvas.getContext('2d')
	if (!ctx) return canvas

	ctx.clearRect(0, 0, canvas.width, canvas.height)
	ctx.save()
	ctx.scale(ss, ss)
	if (u0 !== 0 || v0 !== 0) {
		ctx.translate(-u0 * totalW, -v0 * totalH)
	}
	if (pad > 0) {
		ctx.translate(pad, pad)
	}
	const italic = style.italic ? 'italic ' : ''
	ctx.font = `${italic}${style.fontWeight} ${style.fontSize}px "${style.fontFamily}", sans-serif`
	ctx.fillStyle = style.color
	ctx.textBaseline = 'top'
	ctx.textAlign = style.align

	if (style.shadowBlur > 0 || style.shadowOffsetX !== 0 || style.shadowOffsetY !== 0) {
		ctx.shadowBlur = style.shadowBlur * ss
		ctx.shadowColor = style.shadowColor
		ctx.shadowOffsetX = style.shadowOffsetX * ss
		ctx.shadowOffsetY = style.shadowOffsetY * ss
	}

	if (hasCustomTypography(style)) {
		renderProTextToCanvas(ctx, style, logicalW, logicalH)
		ctx.restore()
		return canvas
	}

	const lines = style.text.split('\n')
	const linePx = style.fontSize * style.lineHeight
	const anchorX =
		style.align === 'center' ? logicalW * 0.5 : style.align === 'right' ? logicalW - 8 : 8
	let y = 8

	for (const line of lines) {
		if (style.letterSpacing !== 0 && 'letterSpacing' in ctx) {
			;(ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing =
				`${style.letterSpacing}px`
		}
		ctx.fillText(line, anchorX, y)
		y += linePx
	}
	ctx.restore()
	return canvas
}

export function readSourceRgbaAt(
	source: HTMLImageElement | HTMLCanvasElement,
	u: number,
	v: number
): [number, number, number, number] | null {
	const srcW = source instanceof HTMLImageElement ? source.naturalWidth : source.width
	const srcH = source instanceof HTMLImageElement ? source.naturalHeight : source.height
	if (srcW <= 0 || srcH <= 0) return null
	try {
		if (!sharedHitCanvas) {
			sharedHitCanvas = document.createElement('canvas')
			sharedHitCanvas.width = 1
			sharedHitCanvas.height = 1
			sharedHitCtx = sharedHitCanvas.getContext('2d', { willReadFrequently: true })
		}
		if (!sharedHitCtx) return null
		sharedHitCtx.clearRect(0, 0, 1, 1)
		const sx = Math.min(srcW - 1, Math.max(0, Math.floor(u * srcW)))
		const sy = Math.min(srcH - 1, Math.max(0, Math.floor(v * srcH)))
		sharedHitCtx.drawImage(source, sx, sy, 1, 1, 0, 0, 1, 1)
		const d = sharedHitCtx.getImageData(0, 0, 1, 1).data
		return [d[0], d[1], d[2], d[3]]
	} catch {
		return null
	}
}

export interface Canvas2DFallbackHost {
	readonly canvas: HTMLCanvasElement
	readonly latestCam: CompositorCamera
	readonly latestOpts: CompositorViewOptions
	readonly masked2dCache: Map<string, { key: string; canvas: HTMLCanvasElement }>
	getLayerPrimarySource: (layer: Layer) => HTMLImageElement | HTMLCanvasElement | null
	getLayerPrimaryDrawInfo?: (layer: Layer) => {
		source: HTMLImageElement | HTMLCanvasElement | null
		drawLayer: Layer
	}
	getUrlSource: (cacheId: string, url?: string) => HTMLImageElement | HTMLCanvasElement | null
	resolveLayerMaskSource: (layer: Layer) => HTMLImageElement | HTMLCanvasElement | null
}

export function buildMaskedCanvas2DSource(
	host: Canvas2DFallbackHost,
	layer: Layer,
	source: HTMLImageElement | HTMLCanvasElement
): HTMLImageElement | HTMLCanvasElement {
	const hasVectorMask = Boolean(layer.vectorMask && !layer.vectorMaskDisabled)
	if (!hasVectorMask && (layer.maskMode === 'ai-edit' || layer.maskDisabled)) return source
	const maskSrc = host.resolveLayerMaskSource(layer)
	if (!maskSrc) return source
	const isLiveMask = host.latestOpts.liveMaskOverride?.layerId === layer.id
	const isLiveRaster = host.latestOpts.liveRasterOverride?.layerId === layer.id
	const cacheKey =
		!isLiveMask && !isLiveRaster
			? `${layer.srcDataUrl?.length ?? 0}:${layer.maskDataUrl?.length ?? 0}:${layer.maskInverted ? 1 : 0}:${layer.maskFeather}:${clampMaskDensity(layer.maskDensity)}:${hasVectorMask ? 1 : 0}:${layer.vectorMaskInverted ? 1 : 0}:${layer.vectorMaskFeather ?? 0}:${layer.width}x${layer.height}`
			: null
	if (cacheKey) {
		const hit = host.masked2dCache.get(layer.id)
		if (hit && hit.key === cacheKey) return hit.canvas
	}
	const w = Math.max(
		1,
		Math.round(
			source instanceof HTMLImageElement
				? source.naturalWidth || layer.width
				: source.width || layer.width
		)
	)
	const h = Math.max(
		1,
		Math.round(
			source instanceof HTMLImageElement
				? source.naturalHeight || layer.height
				: source.height || layer.height
		)
	)
	const out = document.createElement('canvas')
	out.width = w
	out.height = h
	const octx = out.getContext('2d')
	if (!octx) return source
	octx.drawImage(source, 0, 0, w, h)
	const srcData = octx.getImageData(0, 0, w, h)

	const mCanvas = document.createElement('canvas')
	mCanvas.width = w
	mCanvas.height = h
	const mctx = mCanvas.getContext('2d')
	if (!mctx) return source
	const feather = hasVectorMask ? 0 : Math.max(0, Number(layer.maskFeather) || 0)
	if (feather > 0.1) mctx.filter = `blur(${feather.toFixed(2)}px)`
	mctx.drawImage(maskSrc, 0, 0, w, h)
	mctx.filter = 'none'
	const mData = mctx.getImageData(0, 0, w, h).data
	const sp = srcData.data
	const density = hasVectorMask ? 1 : clampMaskDensity(layer.maskDensity)
	const inverted = hasVectorMask ? false : Boolean(layer.maskInverted)
	for (let i = 0; i < sp.length; i += 4) {
		const raw = (mData[i]! / 255) * (mData[i + 3]! / 255)
		const eff = computeEffectiveMaskAlpha(raw, { inverted, density, disabled: false })
		sp[i + 3] = Math.round(sp[i + 3]! * eff)
	}
	octx.putImageData(srcData, 0, 0)
	if (cacheKey) host.masked2dCache.set(layer.id, { key: cacheKey, canvas: out })
	return out
}

export function renderDocumentCanvas2D(
	ctx: CanvasRenderingContext2D,
	host: Canvas2DFallbackHost,
	doc: StudioDocument
): void {
	const dpr = window.devicePixelRatio || 1
	const channel = host.latestOpts.channel
	const solo = host.latestOpts.inspectSoloSelected ?? true
	const groupMap = buildGroupMap(doc.groups)
	ctx.save()
	ctx.fillStyle = host.latestOpts.workspaceBgHex
	ctx.fillRect(0, 0, host.canvas.width, host.canvas.height)

	const [wsR, wsG, wsB] = hexToRgb01(host.latestOpts.workspaceBgHex)
	const isLightWell = wsR * 0.2126 + wsG * 0.7152 + wsB * 0.0722 > 0.5
	const artXCss = host.latestCam.panX * dpr
	const artYCss = host.latestCam.panY * dpr
	const artWCss = doc.width * host.latestCam.zoom * dpr
	const artHCss = doc.height * host.latestCam.zoom * dpr
	ctx.save()
	ctx.shadowColor = isLightWell ? 'rgba(34, 27, 22, 0.11)' : 'rgba(6, 4, 3, 0.44)'
	ctx.shadowBlur = (isLightWell ? 18 : 26) * dpr
	ctx.shadowOffsetX = 0
	ctx.shadowOffsetY = (isLightWell ? 5 : 7) * dpr
	ctx.fillStyle =
		doc.backgroundColor === 'transparent' || channel !== 'composite'
			? '#e5e5e5'
			: doc.backgroundColor
	ctx.fillRect(artXCss, artYCss, artWCss, artHCss)
	ctx.restore()

	ctx.strokeStyle = isLightWell ? 'rgba(41, 31, 23, 0.14)' : 'rgba(240, 231, 222, 0.08)'
	ctx.lineWidth = Math.max(1, dpr)
	ctx.strokeRect(artXCss - 0.5 * dpr, artYCss - 0.5 * dpr, artWCss + dpr, artHCss + dpr)

	ctx.translate(artXCss, artYCss)
	ctx.scale(host.latestCam.zoom * dpr, host.latestCam.zoom * dpr)

	ctx.fillStyle =
		doc.backgroundColor === 'transparent' || channel !== 'composite'
			? '#e5e5e5'
			: doc.backgroundColor
	ctx.fillRect(0, 0, doc.width, doc.height)

	let baseLayer: Layer | null = null
	let baseSource: HTMLImageElement | HTMLCanvasElement | null = null

	for (const layer of doc.layers) {
		const eff = resolveEffectiveLayerProps(layer, groupMap)
		if (!eff.visible) continue
		if (channel !== 'composite' && solo && layer.id !== doc.selectedLayerId) continue

		// Canvas2D fallback for Adjustment Layers
		if (layer.kind === 'adjustment') {
			if (channel !== 'composite' || eff.opacity <= 0.001) continue
			const artX = Math.max(0, Math.round(host.latestCam.panX * dpr))
			const artY = Math.max(0, Math.round(host.latestCam.panY * dpr))
			const artW = Math.min(
				host.canvas.width - artX,
				Math.max(1, Math.round(doc.width * host.latestCam.zoom * dpr))
			)
			const artH = Math.min(
				host.canvas.height - artY,
				Math.max(1, Math.round(doc.height * host.latestCam.zoom * dpr))
			)
			if (artW > 0 && artH > 0) {
				const imgData = ctx.getImageData(artX, artY, artW, artH)
				const d = imgData.data
				const op = eff.opacity
				for (let i = 0; i < d.length; i += 4) {
					if (d[i + 3]! === 0) continue
					const r0 = d[i]! / 255
					const g0 = d[i + 1]! / 255
					const b0 = d[i + 2]! / 255
					const [gr, gg, gb] = evaluateDarkroomRgb([r0, g0, b0], layer.adjustments)
					d[i] = Math.round((r0 + (gr - r0) * op) * 255)
					d[i + 1] = Math.round((g0 + (gg - g0) * op) * 255)
					d[i + 2] = Math.round((b0 + (gb - b0) * op) * 255)
				}
				ctx.putImageData(imgData, artX, artY)
			}
			continue
		}

		const primaryInfo = host.getLayerPrimaryDrawInfo
			? host.getLayerPrimaryDrawInfo(layer)
			: { source: host.getLayerPrimarySource(layer), drawLayer: layer }
		let drawSource = primaryInfo.source
		let drawLayer = primaryInfo.drawLayer
		if (channel === 'normals') {
			drawSource = host.getUrlSource(`${layer.id}:norm`, layer.perception.normalDataUrl)
			drawLayer = layer
		} else if (channel === 'depth') {
			drawSource = host.getUrlSource(`${layer.id}:depth`, layer.perception.depthDataUrl)
			drawLayer = layer
		} else if (channel === 'albedo') {
			drawSource = host.getUrlSource(`${layer.id}:albedo`, layer.perception.albedoDataUrl)
			drawLayer = layer
		} else if (channel === 'segmentation') {
			drawSource = host.getUrlSource(`${layer.id}:seg`, layer.perception.segmentationDataUrl)
			drawLayer = layer
		} else if (channel === 'mask') {
			drawSource = host.resolveLayerMaskSource(layer)
			drawLayer = layer
		} else if (drawSource) {
			drawSource = buildMaskedCanvas2DSource(host, layer, drawSource)
		}
		if (!drawSource) continue
		if (!layer.clippedToBelow) {
			baseLayer = drawLayer
			baseSource = drawSource
		}

		const absW = drawLayer.width * Math.abs(drawLayer.scaleX)
		const absH = drawLayer.height * Math.abs(drawLayer.scaleY)
		const cx = drawLayer.x + absW * 0.5
		const cy = drawLayer.y + absH * 0.5

		if (channel === 'composite' && layer.clippedToBelow && baseLayer && baseSource) {
			const tmpClip = document.createElement('canvas')
			tmpClip.width = doc.width
			tmpClip.height = doc.height
			const tctx = tmpClip.getContext('2d')
			if (tctx) {
				tctx.save()
				tctx.translate(cx, cy)
				tctx.rotate((layer.rotation * Math.PI) / 180)
				tctx.scale(layer.scaleX < 0 ? -1 : 1, layer.scaleY < 0 ? -1 : 1)
				tctx.drawImage(drawSource, -absW * 0.5, -absH * 0.5, absW, absH)
				tctx.restore()
				tctx.globalCompositeOperation = 'destination-in'
				const bw = baseLayer.width * Math.abs(baseLayer.scaleX)
				const bh = baseLayer.height * Math.abs(baseLayer.scaleY)
				tctx.save()
				tctx.translate(baseLayer.x + bw * 0.5, baseLayer.y + bh * 0.5)
				tctx.rotate((baseLayer.rotation * Math.PI) / 180)
				tctx.scale(baseLayer.scaleX < 0 ? -1 : 1, baseLayer.scaleY < 0 ? -1 : 1)
				tctx.drawImage(baseSource, -bw * 0.5, -bh * 0.5, bw, bh)
				tctx.restore()
				ctx.save()
				ctx.globalAlpha = eff.opacity
				ctx.globalCompositeOperation = CANVAS2D_BLEND[layer.blendMode] ?? 'source-over'
				ctx.drawImage(tmpClip, 0, 0)
				ctx.restore()
				continue
			}
		}

		ctx.save()
		ctx.globalAlpha = channel === 'composite' ? eff.opacity : 1
		ctx.globalCompositeOperation =
			channel === 'composite' ? (CANVAS2D_BLEND[layer.blendMode] ?? 'source-over') : 'source-over'
		ctx.imageSmoothingEnabled =
			channel !== 'segmentation' &&
			!doc.pixelArtMode &&
			!host.latestOpts.pixelArtMode &&
			!layer.pixelSpec
		const fx = channel === 'composite' ? layer.effects : undefined
		if (fx) {
			if ((fx.blurRadius ?? 0) > 0.15) {
				ctx.filter = `blur(${(fx.blurRadius! * host.latestCam.zoom * dpr).toFixed(1)}px)`
			}
			if (fx.dropShadow?.enabled && fx.dropShadow.opacity > 0.01) {
				const [sr, sg, sb] = hexToRgb01(fx.dropShadow.color)
				ctx.shadowColor = `rgba(${Math.round(sr * 255)},${Math.round(sg * 255)},${Math.round(sb * 255)},${fx.dropShadow.opacity.toFixed(2)})`
				ctx.shadowBlur = fx.dropShadow.blur * host.latestCam.zoom * dpr
				ctx.shadowOffsetX = fx.dropShadow.offsetX * host.latestCam.zoom * dpr
				ctx.shadowOffsetY = fx.dropShadow.offsetY * host.latestCam.zoom * dpr
			} else if (fx.outerGlow?.enabled && fx.outerGlow.opacity > 0.01) {
				const [gr, gg, gb] = hexToRgb01(fx.outerGlow.color)
				ctx.shadowColor = `rgba(${Math.round(gr * 255)},${Math.round(gg * 255)},${Math.round(gb * 255)},${fx.outerGlow.opacity.toFixed(2)})`
				ctx.shadowBlur = fx.outerGlow.blur * host.latestCam.zoom * dpr
				ctx.shadowOffsetX = 0
				ctx.shadowOffsetY = 0
			}
		}
		ctx.translate(cx, cy)
		ctx.rotate((layer.rotation * Math.PI) / 180)
		ctx.scale(layer.scaleX < 0 ? -1 : 1, layer.scaleY < 0 ? -1 : 1)
		ctx.drawImage(drawSource, -absW * 0.5, -absH * 0.5, absW, absH)
		ctx.restore()
	}

	// M3 Canvas2D Fallback: CMYK Soft-Proof, Gamut Warning & TAC Heatmap
	const cmykCfg = doc.printSettings?.cmykSoftProof
	if (channel === 'composite' && cmykCfg?.enabled && cmykCfg.profile !== 'none') {
		const rx = Math.max(0, Math.round(artXCss))
		const ry = Math.max(0, Math.round(artYCss))
		const rw = Math.min(host.canvas.width - rx, Math.max(0, Math.round(artWCss)))
		const rh = Math.min(host.canvas.height - ry, Math.max(0, Math.round(artHCss)))
		if (rw > 0 && rh > 0) {
			const img = ctx.getImageData(rx, ry, rw, rh)
			const d = img.data
			const tacLimit = cmykCfg.tacLimitPct ?? 300
			const mode = cmykCfg.showTacHeatmap ? 3 : cmykCfg.showGamutWarning ? 2 : 1
			const paperWhite = mode === 2 ? false : Boolean(cmykCfg.simulatePaperWhite)
			for (let py = 0; py < rh; py++) {
				for (let px = 0; px < rw; px++) {
					const idx = (py * rw + px) * 4
					if (d[idx + 3]! < 3) continue
					const sp = softProofRgb(
						d[idx]! / 255,
						d[idx + 1]! / 255,
						d[idx + 2]! / 255,
						cmykCfg.profile,
						paperWhite
					)
					let or = sp.r
					let og = sp.g
					let ob = sp.b
					if (mode === 2 && sp.outOfGamut) {
						const stripe = Math.floor((px + py) / 6) % 2
						const hr = stripe === 0 ? 0.851 : 0.184
						const hg = stripe === 0 ? 0.608 : 0.424
						const hb = stripe === 0 ? 0.322 : 0.412
						const w = Math.max(0.45, Math.min(0.88, 0.45 + (sp.gamutDelta - 0.145) * 1.4))
						or = or + (hr - or) * w
						og = og + (hg - og) * w
						ob = ob + (hb - ob) * w
					} else if (mode === 3) {
						const luma = 0.2126 * or + 0.7152 * og + 0.0722 * ob
						const mr = luma + (or - luma) * 0.32
						const mg = luma + (og - luma) * 0.32
						const mb = luma + (ob - luma) * 0.32
						if (sp.rawTacPct > tacLimit) {
							const over = Math.min(1, (sp.rawTacPct - tacLimit) / 65)
							const hr = 0.9 + (0.85 - 0.9) * over
							const hg = 0.61 + (0.22 - 0.61) * over
							const hb = 0.2 + (0.16 - 0.2) * over
							const mixW = 0.78 + over * 0.18
							or = mr + (hr - mr) * mixW
							og = mg + (hg - mg) * mixW
							ob = mb + (hb - mb) * mixW
						} else {
							or = mr
							og = mg
							ob = mb
						}
					}
					d[idx] = Math.round(or * 255)
					d[idx + 1] = Math.round(og * 255)
					d[idx + 2] = Math.round(ob * 255)
				}
			}
			ctx.putImageData(img, rx, ry)
		}
	}

	// Canvas2D Fallback: Visualize Spots High-Contrast Dust Map
	const spotViz = host.latestOpts.visualizeSpots
	if (channel === 'composite' && spotViz?.enabled) {
		const rx = Math.max(0, Math.round(artXCss))
		const ry = Math.max(0, Math.round(artYCss))
		const rw = Math.min(host.canvas.width - rx, Math.max(0, Math.round(artWCss)))
		const rh = Math.min(host.canvas.height - ry, Math.max(0, Math.round(artHCss)))
		if (rw > 4 && rh > 4) {
			const img = ctx.getImageData(rx, ry, rw, rh)
			const d = img.data
			const luma = new Float32Array(rw * rh)
			for (let i = 0; i < rw * rh; i++) {
				const p = i * 4
				luma[i] = (0.2126 * d[p]! + 0.7152 * d[p + 1]! + 0.0722 * d[p + 2]!) / 255
			}
			const thresh = 0.015 + Math.max(0, Math.min(1, spotViz.threshold)) * 0.225
			const lo = thresh * 0.45
			const hi = Math.max(lo + 1e-4, thresh * 1.4)
			for (let y = 0; y < rh; y++) {
				const ym1 = Math.max(0, y - 1)
				const yp1 = Math.min(rh - 1, y + 1)
				const ym2 = Math.max(0, y - 2)
				const yp2 = Math.min(rh - 1, y + 2)
				for (let x = 0; x < rw; x++) {
					const xm1 = Math.max(0, x - 1)
					const xp1 = Math.min(rw - 1, x + 1)
					const xm2 = Math.max(0, x - 2)
					const xp2 = Math.min(rw - 1, x + 2)
					const idx = y * rw + x
					const p = idx * 4
					if (d[p + 3]! < 12) continue
					const lC = luma[idx]!
					const lL = luma[y * rw + xm1]!
					const lR = luma[y * rw + xp1]!
					const lT = luma[ym1 * rw + x]!
					const lB = luma[yp1 * rw + x]!
					const avg1 = (lL + lR + lT + lB) * 0.25
					const avg2 =
						(luma[ym2 * rw + xm2]! +
							luma[ym2 * rw + xp2]! +
							luma[yp2 * rw + xm2]! +
							luma[yp2 * rw + xp2]!) *
						0.25
					const maxJump = Math.max(
						Math.abs(lC - lL),
						Math.abs(lC - lR),
						Math.abs(lC - lT),
						Math.abs(lC - lB)
					)
					const mag = Math.abs(lC - avg1) * 1.45 + Math.abs(lC - avg2) * 1.15 + maxJump * 0.55
					const t = Math.max(0, Math.min(1, (mag - lo) / (hi - lo)))
					const s = t * t * (3 - 2 * t)
					d[p] = Math.round((0.04 + s * 0.945) * 255)
					d[p + 1] = Math.round((0.035 + s * 0.933) * 255)
					d[p + 2] = Math.round((0.032 + s * 0.91) * 255)
				}
			}
			ctx.putImageData(img, rx, ry)
		}
	}

	ctx.restore()
}

export function renderExportCanvas2D(
	ctx: CanvasRenderingContext2D,
	host: Canvas2DFallbackHost,
	doc: StudioDocument,
	transparentBg: boolean
): void {
	if (!transparentBg && doc.backgroundColor !== 'transparent') {
		ctx.fillStyle = doc.backgroundColor
		ctx.fillRect(0, 0, doc.width, doc.height)
	}
	let baseLayer2d: Layer | null = null
	let baseSource2d: HTMLImageElement | HTMLCanvasElement | null = null
	const groupMap2d = buildGroupMap(doc.groups)
	for (const layer of doc.layers) {
		const eff2d = resolveEffectiveLayerProps(layer, groupMap2d)
		if (!eff2d.visible) continue
		const primaryInfo = host.getLayerPrimaryDrawInfo
			? host.getLayerPrimaryDrawInfo(layer)
			: { source: host.getLayerPrimarySource(layer), drawLayer: layer }
		const primarySrc = primaryInfo.source
		const drawLayer = primaryInfo.drawLayer
		if (!primarySrc) continue
		const maskedSource = buildMaskedCanvas2DSource(host, layer, primarySrc)
		if (!layer.clippedToBelow) {
			baseLayer2d = drawLayer
			baseSource2d = maskedSource
		}
		const absW = drawLayer.width * Math.abs(drawLayer.scaleX)
		const absH = drawLayer.height * Math.abs(drawLayer.scaleY)
		const cx = drawLayer.x + absW * 0.5
		const cy = drawLayer.y + absH * 0.5
		if (layer.clippedToBelow && baseLayer2d && baseSource2d) {
			const tmpClip = document.createElement('canvas')
			tmpClip.width = doc.width
			tmpClip.height = doc.height
			const tctx = tmpClip.getContext('2d')!
			tctx.save()
			tctx.translate(cx, cy)
			tctx.rotate((layer.rotation * Math.PI) / 180)
			tctx.scale(layer.scaleX < 0 ? -1 : 1, layer.scaleY < 0 ? -1 : 1)
			tctx.drawImage(maskedSource, -absW * 0.5, -absH * 0.5, absW, absH)
			tctx.restore()
			tctx.globalCompositeOperation = 'destination-in'
			const bw = baseLayer2d.width * Math.abs(baseLayer2d.scaleX)
			const bh = baseLayer2d.height * Math.abs(baseLayer2d.scaleY)
			tctx.save()
			tctx.translate(baseLayer2d.x + bw * 0.5, baseLayer2d.y + bh * 0.5)
			tctx.rotate((baseLayer2d.rotation * Math.PI) / 180)
			tctx.scale(baseLayer2d.scaleX < 0 ? -1 : 1, baseLayer2d.scaleY < 0 ? -1 : 1)
			tctx.drawImage(baseSource2d, -bw * 0.5, -bh * 0.5, bw, bh)
			tctx.restore()
			ctx.save()
			ctx.globalAlpha = eff2d.opacity
			ctx.globalCompositeOperation = CANVAS2D_BLEND[layer.blendMode] ?? 'source-over'
			ctx.drawImage(tmpClip, 0, 0)
			ctx.restore()
		} else {
			ctx.save()
			ctx.globalAlpha = eff2d.opacity
			ctx.globalCompositeOperation = CANVAS2D_BLEND[layer.blendMode] ?? 'source-over'
			ctx.translate(cx, cy)
			ctx.rotate((layer.rotation * Math.PI) / 180)
			ctx.scale(layer.scaleX < 0 ? -1 : 1, layer.scaleY < 0 ? -1 : 1)
			ctx.drawImage(maskedSource, -absW * 0.5, -absH * 0.5, absW, absH)
			ctx.restore()
		}
	}
}
