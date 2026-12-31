// Non-Destructive Editorial Picture Frame Geometry & Renderer (M2)
// ----------------------------------------------------------------
// Description: Pure-TS InDesign-style Picture Frame engine supporting rect / rounded-rect /
// ellipse / polygon / custom-path clipping, independent inner content pan/scale/rotation,
// fill-proportional / fit-content / fit-frame-to-content math, non-destructive outer-frame
// cropping on resize, and Atelier empty placeholder X-frame rendering.

import type { Layer } from '../types'
import type { PictureFrameShape, PictureFrameSpec } from './editorialTypes'

export function createDefaultPictureFrameSpec(
	overrides?: Partial<PictureFrameSpec>
): PictureFrameSpec {
	return {
		shape: 'rect',
		cornerRadius: 0,
		sides: 6,
		contentOffsetX: 0,
		contentOffsetY: 0,
		contentScaleX: 1,
		contentScaleY: 1,
		contentRotation: 0,
		fitMode: 'fill-proportional',
		emptyPlaceholder: false,
		...overrides
	}
}

export interface ComputedContentPlacement {
	offsetX: number
	offsetY: number
	scaleX: number
	scaleY: number
	rotation: number
	drawnW: number
	drawnH: number
}

/**
 * Computes exact inner image transform inside a `frameW × frameH` Picture Frame for a source image
 * of natural dimensions `contentW × contentH`.
 */
export function computeFrameFitTransform(
	frameW: number,
	frameH: number,
	contentW: number,
	contentH: number,
	mode: 'fill-proportional' | 'fit-content' | 'center'
): ComputedContentPlacement {
	const fw = Math.max(1, frameW)
	const fh = Math.max(1, frameH)
	const cw = Math.max(1, contentW)
	const ch = Math.max(1, contentH)

	let scale = 1
	if (mode === 'fill-proportional') {
		scale = Math.max(fw / cw, fh / ch)
	} else if (mode === 'fit-content') {
		scale = Math.min(fw / cw, fh / ch)
	}
	const drawnW = cw * scale
	const drawnH = ch * scale
	return {
		offsetX: (fw - drawnW) * 0.5,
		offsetY: (fh - drawnH) * 0.5,
		scaleX: scale,
		scaleY: scale,
		rotation: 0,
		drawnW,
		drawnH
	}
}

/** Resolves effective content placement from a `PictureFrameSpec` (auto-fitting when not in `'manual'` mode). */
export function resolvePictureFrameContentPlacement(
	spec: PictureFrameSpec,
	frameW: number,
	frameH: number,
	contentW: number,
	contentH: number
): ComputedContentPlacement {
	if (spec.fitMode === 'fill-proportional' || spec.fitMode === 'fit-content') {
		const base = computeFrameFitTransform(frameW, frameH, contentW, contentH, spec.fitMode)
		return {
			...base,
			rotation: spec.contentRotation || 0
		}
	}
	const sx = Math.max(0.01, Math.abs(spec.contentScaleX || 1))
	const sy = Math.max(0.01, Math.abs(spec.contentScaleY || 1))
	return {
		offsetX: spec.contentOffsetX || 0,
		offsetY: spec.contentOffsetY || 0,
		scaleX: sx,
		scaleY: sy,
		rotation: spec.contentRotation || 0,
		drawnW: Math.max(1, contentW) * sx,
		drawnH: Math.max(1, contentH) * sy
	}
}

/**
 * Resizes the outer frame bounds `(x, y, width, height)` non-destructively while keeping the inner
 * photo locked in world space (exact InDesign frame-crop behavior instead of squishing the photo!).
 */
export function resizeFramePreservingContent(
	layer: Layer,
	nextRect: { x: number; y: number; width: number; height: number },
	contentNaturalSize?: { width: number; height: number }
): {
	x: number
	y: number
	width: number
	height: number
	scaleX: number
	scaleY: number
	frameSpec: PictureFrameSpec
} {
	const prev = layer.frameSpec ?? createDefaultPictureFrameSpec()
	const natW = contentNaturalSize?.width ?? layer.width
	const natH = contentNaturalSize?.height ?? layer.height
	const prevPlaced = resolvePictureFrameContentPlacement(
		prev,
		layer.width * Math.abs(layer.scaleX || 1),
		layer.height * Math.abs(layer.scaleY || 1),
		natW,
		natH
	)
	const dx = layer.x - nextRect.x
	const dy = layer.y - nextRect.y
	return {
		x: nextRect.x,
		y: nextRect.y,
		width: Math.max(16, Math.round(nextRect.width)),
		height: Math.max(16, Math.round(nextRect.height)),
		scaleX: layer.scaleX < 0 ? -1 : 1,
		scaleY: layer.scaleY < 0 ? -1 : 1,
		frameSpec: {
			...prev,
			fitMode: 'manual',
			contentOffsetX: prevPlaced.offsetX + dx,
			contentOffsetY: prevPlaced.offsetY + dy,
			contentScaleX: prevPlaced.scaleX,
			contentScaleY: prevPlaced.scaleY
		}
	}
}

/** Traces the Picture Frame clipping silhouette onto a Canvas2D context in `[0..width, 0..height]`. */
export function tracePictureFrameClipPath(
	ctx: CanvasRenderingContext2D,
	spec: PictureFrameSpec,
	width: number,
	height: number
): void {
	const w = Math.max(1, width)
	const h = Math.max(1, height)
	const shape: PictureFrameShape = spec.shape ?? 'rect'

	ctx.beginPath()
	if (shape === 'ellipse') {
		ctx.ellipse(w * 0.5, h * 0.5, w * 0.5, h * 0.5, 0, 0, Math.PI * 2)
		ctx.closePath()
		return
	}
	if (shape === 'rounded-rect') {
		const r = Math.max(0, Math.min(Math.min(w, h) * 0.5, spec.cornerRadius ?? 18))
		ctx.roundRect(0, 0, w, h, r)
		ctx.closePath()
		return
	}
	if (shape === 'polygon') {
		const sides = Math.max(3, Math.min(24, Math.round(spec.sides ?? 6)))
		for (let i = 0; i < sides; i++) {
			const a = -Math.PI / 2 + (i / sides) * Math.PI * 2
			const px = w * (0.5 + 0.5 * Math.cos(a))
			const py = h * (0.5 + 0.5 * Math.sin(a))
			if (i === 0) ctx.moveTo(px, py)
			else ctx.lineTo(px, py)
		}
		ctx.closePath()
		return
	}
	if (shape === 'custom-path' && spec.customPath && spec.customPath.subPaths.length > 0) {
		const path = spec.customPath
		let maxX = 0
		let maxY = 0
		for (const sub of path.subPaths) {
			for (const nd of sub.nodes) {
				if (nd.x > maxX) maxX = nd.x
				if (nd.y > maxY) maxY = nd.y
			}
		}
		const sx = maxX > 1e-4 ? w / maxX : 1
		const sy = maxY > 1e-4 ? h / maxY : 1
		for (const sub of path.subPaths) {
			if (sub.nodes.length < 2) continue
			const first = sub.nodes[0]!
			ctx.moveTo(first.x * sx, first.y * sy)
			const segs = sub.closed ? sub.nodes.length : sub.nodes.length - 1
			for (let i = 0; i < segs; i++) {
				const a = sub.nodes[i]!
				const b = sub.nodes[(i + 1) % sub.nodes.length]!
				const curved = Math.hypot(a.outX, a.outY) > 1e-3 || Math.hypot(b.inX, b.inY) > 1e-3
				if (curved) {
					ctx.bezierCurveTo(
						(a.x + a.outX) * sx,
						(a.y + a.outY) * sy,
						(b.x + b.inX) * sx,
						(b.y + b.inY) * sy,
						b.x * sx,
						b.y * sy
					)
				} else {
					ctx.lineTo(b.x * sx, b.y * sy)
				}
			}
			if (sub.closed) ctx.closePath()
		}
		return
	}

	ctx.rect(0, 0, w, h)
	ctx.closePath()
}

/**
 * Renders a `frameSpec` layer to a supersampled Canvas2D surface for WebGL2 / Canvas2D compositing.
 * Empty placeholder frames draw a crisp Atelier hairline diagonal `X` box (hidden in Print Preview!).
 */
export function renderPictureFrameToCanvas(
	spec: PictureFrameSpec,
	frameW: number,
	frameH: number,
	contentSource: HTMLImageElement | HTMLCanvasElement | null,
	supersample = 1,
	opts?: { printPreviewMode?: boolean; exportMode?: boolean }
): HTMLCanvasElement {
	const logicalW = Math.max(16, Math.round(frameW))
	const logicalH = Math.max(16, Math.round(frameH))
	const maxSs = Math.min(8, 2048 / Math.max(logicalW, logicalH))
	const ss = Math.max(0.25, Math.min(maxSs, supersample))

	const canvas = document.createElement('canvas')
	canvas.width = Math.max(4, Math.round(logicalW * ss))
	canvas.height = Math.max(4, Math.round(logicalH * ss))
	const ctx = canvas.getContext('2d')
	if (!ctx) return canvas

	ctx.clearRect(0, 0, canvas.width, canvas.height)
	ctx.save()
	ctx.scale(ss, ss)

	const isEmpty = !contentSource || Boolean(spec.emptyPlaceholder)
	if (isEmpty) {
		if (!opts?.printPreviewMode && !opts?.exportMode) {
			ctx.save()
			tracePictureFrameClipPath(ctx, spec, logicalW, logicalH)
			ctx.fillStyle = 'rgba(229, 164, 84, 0.14)'
			ctx.fill()
			ctx.clip()
			ctx.strokeStyle = 'rgba(140, 75, 20, 0.45)'
			ctx.lineWidth = Math.max(1, 1.25 / ss)
			ctx.beginPath()
			ctx.moveTo(0, 0)
			ctx.lineTo(logicalW, logicalH)
			ctx.moveTo(logicalW, 0)
			ctx.lineTo(0, logicalH)
			ctx.stroke()
			ctx.restore()

			ctx.save()
			tracePictureFrameClipPath(ctx, spec, logicalW, logicalH)
			ctx.strokeStyle = 'rgba(140, 75, 20, 0.7)'
			ctx.lineWidth = Math.max(1, 1.4 / ss)
			ctx.stroke()
			ctx.restore()
		}
		ctx.restore()
		return canvas
	}

	const natW =
		contentSource instanceof HTMLImageElement
			? contentSource.naturalWidth || contentSource.width || logicalW
			: contentSource.width || logicalW
	const natH =
		contentSource instanceof HTMLImageElement
			? contentSource.naturalHeight || contentSource.height || logicalH
			: contentSource.height || logicalH

	const placed = resolvePictureFrameContentPlacement(spec, logicalW, logicalH, natW, natH)

	ctx.save()
	tracePictureFrameClipPath(ctx, spec, logicalW, logicalH)
	ctx.clip()

	const cx = placed.offsetX + placed.drawnW * 0.5
	const cy = placed.offsetY + placed.drawnH * 0.5
	ctx.translate(cx, cy)
	if (placed.rotation) ctx.rotate((placed.rotation * Math.PI) / 180)
	ctx.imageSmoothingEnabled = true
	ctx.imageSmoothingQuality = 'high'
	ctx.drawImage(
		contentSource,
		-placed.drawnW * 0.5,
		-placed.drawnH * 0.5,
		placed.drawnW,
		placed.drawnH
	)
	ctx.restore()

	if (spec.strokeColor && (spec.strokeWidth ?? 0) > 0) {
		ctx.save()
		tracePictureFrameClipPath(ctx, spec, logicalW, logicalH)
		ctx.strokeStyle = spec.strokeColor
		ctx.lineWidth = spec.strokeWidth!
		ctx.stroke()
		ctx.restore()
	}

	ctx.restore()
	return canvas
}
