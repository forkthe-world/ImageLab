// Imperative HiDPI Overlay Canvas Renderer
// ------------------------------------------
// Description: Draws doodle ink, pixel grid, user & snap guides, selection boxes/handles,
// 3D light gizmos, split wipe divider, symmetry axes, live brush ring, eyedropper loupe,
// drag HUD pill, and pixel rulers onto the viewport overlay canvas.

import { normalizeSelectedIds } from '../../../lib/layerSelection'
import { getLoadedToolIconImage, TOOL_CURSOR_SPEC } from '../../../lib/toolCursors'
import type {
	StudioDocument,
	SymmetryMode,
	ToolId,
	WipeMode,
	WorkspaceMode
} from '../../../lib/types'
import {
	buildEffectiveDoc,
	computeRulerStep,
	getLayerGeometry,
	getLayerHandles,
	getRulerThemePalette,
	isLightsVisible,
	RULER_PX,
	type ViewportCam,
	type ViewportDraft
} from './viewportGeometry'

export interface OverlayStoreSnapshot {
	activeTool: ToolId
	workspaceMode: WorkspaceMode
	inspectorTab: string
	hasDoodleOverlay: boolean
	selectedLayerIds: string[]
	selectedLightId: string | null
	wipeEnabled: boolean
	wipeX: number
	wipeMode: WipeMode
	symmetryMode: SymmetryMode
	brushSize: number
	brushColor: string
	doodleColor: string
}

export interface DrawViewportOverlayParams {
	overlay: HTMLCanvasElement
	container: HTMLDivElement
	cam: ViewportCam
	draft: ViewportDraft
	pointerArt: { x: number; y: number; sx: number; sy: number } | null
	isDragging: boolean
	doodleCanvas: HTMLCanvasElement | null
	state: OverlayStoreSnapshot
	baseDoc: StudioDocument
	colorScheme?: 'light' | 'dark' | 'system'
	onCursorIconReady?: () => void
}

export function drawViewportOverlay({
	overlay,
	container,
	cam,
	draft: d,
	pointerArt,
	isDragging,
	doodleCanvas,
	state: st,
	baseDoc,
	colorScheme = 'light',
	onCursorIconReady
}: DrawViewportOverlayParams): void {
	const ctx = overlay.getContext('2d')
	if (!ctx) return

	const dpr = window.devicePixelRatio || 1
	const w = container.clientWidth
	const h = container.clientHeight
	if (overlay.width !== Math.round(w * dpr) || overlay.height !== Math.round(h * dpr)) {
		overlay.width = Math.round(w * dpr)
		overlay.height = Math.round(h * dpr)
	}

	ctx.save()
	ctx.scale(dpr, dpr)
	ctx.clearRect(0, 0, w, h)

	const doc = buildEffectiveDoc(baseDoc, d)

	// Doodle overlay in artboard space
	if (doodleCanvas && st.hasDoodleOverlay) {
		ctx.save()
		ctx.translate(cam.panX, cam.panY)
		ctx.scale(cam.zoom, cam.zoom)
		ctx.drawImage(doodleCanvas, 0, 0, doc.width, doc.height)
		ctx.restore()
	}

	// Pixel grid at >= 800% zoom
	if (cam.zoom >= 8) {
		const minPx = Math.max(0, Math.floor((RULER_PX - cam.panX) / cam.zoom))
		const maxPx = Math.min(doc.width, Math.ceil((w - cam.panX) / cam.zoom))
		const minPy = Math.max(0, Math.floor((RULER_PX - cam.panY) / cam.zoom))
		const maxPy = Math.min(doc.height, Math.ceil((h - cam.panY) / cam.zoom))
		if (maxPx - minPx <= 420 && maxPy - minPy <= 420) {
			ctx.save()
			ctx.strokeStyle = 'rgba(128, 118, 108, 0.22)'
			ctx.lineWidth = 1
			ctx.beginPath()
			const topY = Math.max(RULER_PX, cam.panY + minPy * cam.zoom)
			const botY = Math.min(h, cam.panY + maxPy * cam.zoom)
			const leftX = Math.max(RULER_PX, cam.panX + minPx * cam.zoom)
			const rightX = Math.min(w, cam.panX + maxPx * cam.zoom)
			for (let px = minPx; px <= maxPx; px++) {
				const sxLine = Math.round(cam.panX + px * cam.zoom) + 0.5
				if (sxLine < RULER_PX || sxLine > w) continue
				ctx.moveTo(sxLine, topY)
				ctx.lineTo(sxLine, botY)
			}
			for (let py = minPy; py <= maxPy; py++) {
				const syLine = Math.round(cam.panY + py * cam.zoom) + 0.5
				if (syLine < RULER_PX || syLine > h) continue
				ctx.moveTo(leftX, syLine)
				ctx.lineTo(rightX, syLine)
			}
			ctx.stroke()
			ctx.restore()
		}
	}

	// User ruler guides + active drag draft guide
	const guidesToDraw = [
		...(doc.guides ?? []).filter((g) => d.draftGuide?.guideId !== g.id),
		...(d.draftGuide ? [d.draftGuide] : [])
	]
	if (guidesToDraw.length > 0) {
		ctx.save()
		ctx.strokeStyle = 'rgba(196, 104, 30, 0.85)'
		ctx.lineWidth = 1
		for (const g of guidesToDraw) {
			if (g.axis === 'x') {
				const gx = cam.panX + g.pos * cam.zoom
				if (gx >= RULER_PX && gx <= w) {
					ctx.beginPath()
					ctx.moveTo(gx, RULER_PX)
					ctx.lineTo(gx, h)
					ctx.stroke()
				}
			} else {
				const gy = cam.panY + g.pos * cam.zoom
				if (gy >= RULER_PX && gy <= h) {
					ctx.beginPath()
					ctx.moveTo(RULER_PX, gy)
					ctx.lineTo(w, gy)
					ctx.stroke()
				}
			}
		}
		ctx.restore()
	}

	// Smart snap alignment guides
	if (d.snapX !== null || d.snapY !== null) {
		ctx.save()
		ctx.strokeStyle = '#c4681e'
		ctx.lineWidth = 1
		ctx.setLineDash([4, 4])
		if (d.snapX !== null) {
			const sx = cam.panX + d.snapX * cam.zoom
			ctx.beginPath()
			ctx.moveTo(sx, RULER_PX)
			ctx.lineTo(sx, h)
			ctx.stroke()
		}
		if (d.snapY !== null) {
			const sy = cam.panY + d.snapY * cam.zoom
			ctx.beginPath()
			ctx.moveTo(RULER_PX, sy)
			ctx.lineTo(w, sy)
			ctx.stroke()
		}
		ctx.restore()
	}

	// Hover highlight over unselected layer (progressive discovery)
	if (
		st.activeTool === 'select' &&
		!isDragging &&
		d.hoverLayer &&
		d.hoverLayer.id !== doc.selectedLayerId
	) {
		const hl = d.hoverLayer
		const { w: lw, h: lh, cx, cy, rad } = getLayerGeometry(hl)
		ctx.save()
		ctx.translate(cam.panX + cx * cam.zoom, cam.panY + cy * cam.zoom)
		ctx.rotate(rad)
		ctx.strokeStyle = 'rgba(196, 104, 30, 0.78)'
		ctx.lineWidth = 1
		ctx.setLineDash([4, 3])
		ctx.strokeRect((-lw * cam.zoom) / 2, (-lh * cam.zoom) / 2, lw * cam.zoom, lh * cam.zoom)
		ctx.setLineDash([])
		ctx.fillStyle = 'rgba(17, 19, 22, 0.85)'
		const tagW = Math.min(180, ctx.measureText(hl.name).width + 14)
		ctx.fillRect((-lw * cam.zoom) / 2, (-lh * cam.zoom) / 2 - 18, tagW, 16)
		ctx.fillStyle = '#eaecef'
		ctx.font = '500 10px "Raleway", sans-serif'
		ctx.fillText(hl.name, (-lw * cam.zoom) / 2 + 6, (-lh * cam.zoom) / 2 - 6)
		ctx.restore()
	}

	// Selected layer(s) bounding box + 8 resize handles + rotation knob (single) or group box (multi)
	const selIds = normalizeSelectedIds(
		doc.layers.map((l) => l.id),
		st.selectedLayerIds,
		doc.selectedLayerId
	)
	if (st.activeTool === 'select' && selIds.length === 1) {
		const selLayer = doc.layers.find((l) => l.id === selIds[0])
		if (selLayer) {
			const { w: lw, h: lh, cx, cy, rad } = getLayerGeometry(selLayer)
			ctx.save()
			ctx.translate(cam.panX + cx * cam.zoom, cam.panY + cy * cam.zoom)
			ctx.rotate(rad)
			ctx.strokeStyle = selLayer.locked ? '#e58e45' : '#c4681e'
			ctx.lineWidth = 1.25
			ctx.strokeRect((-lw * cam.zoom) / 2, (-lh * cam.zoom) / 2, lw * cam.zoom, lh * cam.zoom)
			if (!selLayer.locked) {
				ctx.beginPath()
				ctx.moveTo(0, (-lh * cam.zoom) / 2)
				ctx.lineTo(0, (-lh * cam.zoom) / 2 - 24)
				ctx.stroke()
			}
			ctx.restore()

			if (!selLayer.locked) {
				const handles = getLayerHandles(selLayer, cam.zoom)
				for (const hp of handles) {
					const sx = cam.panX + hp.ax * cam.zoom
					const sy = cam.panY + hp.ay * cam.zoom
					ctx.save()
					if (hp.kind === 'rot') {
						ctx.beginPath()
						ctx.arc(sx, sy, 5, 0, Math.PI * 2)
						ctx.fillStyle = d.hoverHandle === 'rot' ? '#c4681e' : '#ffffff'
						ctx.fill()
						ctx.strokeStyle = '#c4681e'
						ctx.lineWidth = 1.5
						ctx.stroke()
					} else {
						ctx.fillStyle = d.hoverHandle === hp.kind ? '#c4681e' : '#ffffff'
						ctx.strokeStyle = '#c4681e'
						ctx.lineWidth = 1.25
						ctx.fillRect(sx - 4, sy - 4, 8, 8)
						ctx.strokeRect(sx - 4, sy - 4, 8, 8)
					}
					ctx.restore()
				}
			}
		}
	} else if (st.activeTool === 'select' && selIds.length > 1) {
		let gMinX = Infinity
		let gMinY = Infinity
		let gMaxX = -Infinity
		let gMaxY = -Infinity
		for (const id of selIds) {
			const sl = doc.layers.find((l) => l.id === id)
			if (!sl) continue
			const { w: lw, h: lh, cx, cy, rad } = getLayerGeometry(sl)
			gMinX = Math.min(gMinX, sl.x)
			gMinY = Math.min(gMinY, sl.y)
			gMaxX = Math.max(gMaxX, sl.x + lw)
			gMaxY = Math.max(gMaxY, sl.y + lh)
			ctx.save()
			ctx.translate(cam.panX + cx * cam.zoom, cam.panY + cy * cam.zoom)
			ctx.rotate(rad)
			ctx.strokeStyle = sl.locked ? '#f59e0b' : 'rgba(196, 104, 30, 0.78)'
			ctx.lineWidth = 1
			ctx.strokeRect((-lw * cam.zoom) / 2, (-lh * cam.zoom) / 2, lw * cam.zoom, lh * cam.zoom)
			ctx.restore()
		}
		if (Number.isFinite(gMinX)) {
			ctx.save()
			ctx.strokeStyle = '#c4681e'
			ctx.lineWidth = 1.25
			ctx.setLineDash([5, 4])
			ctx.strokeRect(
				cam.panX + gMinX * cam.zoom,
				cam.panY + gMinY * cam.zoom,
				(gMaxX - gMinX) * cam.zoom,
				(gMaxY - gMinY) * cam.zoom
			)
			ctx.restore()
		}
	}

	// Marquee selection rectangle
	if (d.marquee) {
		const mx0 = cam.panX + Math.min(d.marquee.x0, d.marquee.x1) * cam.zoom
		const my0 = cam.panY + Math.min(d.marquee.y0, d.marquee.y1) * cam.zoom
		const mw = Math.abs(d.marquee.x1 - d.marquee.x0) * cam.zoom
		const mh = Math.abs(d.marquee.y1 - d.marquee.y0) * cam.zoom
		ctx.save()
		ctx.fillStyle = 'rgba(196, 104, 30, 0.14)'
		ctx.fillRect(mx0, my0, mw, mh)
		ctx.strokeStyle = '#c4681e'
		ctx.lineWidth = 1
		ctx.setLineDash([4, 3])
		ctx.strokeRect(mx0, my0, mw, mh)
		ctx.restore()
	}

	// 3D Light Gizmos
	if (isLightsVisible(st, doc)) {
		for (const light of doc.relight.lights) {
			if (!light.enabled) continue
			const gx = cam.panX + light.x * doc.width * cam.zoom
			const gy = cam.panY + light.y * doc.height * cam.zoom
			const isSel = light.id === st.selectedLightId || light.id === d.hoverLightId
			const zRadius = 11 + light.z * 14

			ctx.save()
			ctx.strokeStyle = light.color
			ctx.globalAlpha = isSel ? 0.55 : 0.24
			ctx.setLineDash([4, 4])
			ctx.beginPath()
			ctx.moveTo(gx, gy)
			ctx.lineTo(cam.panX + doc.width * 0.5 * cam.zoom, cam.panY + doc.height * 0.5 * cam.zoom)
			ctx.stroke()
			ctx.restore()

			ctx.save()
			ctx.beginPath()
			ctx.arc(gx, gy, zRadius, 0, Math.PI * 2)
			ctx.strokeStyle = light.color
			ctx.globalAlpha = isSel ? 0.5 : 0.22
			ctx.lineWidth = 1
			ctx.stroke()

			ctx.globalAlpha = 1
			ctx.beginPath()
			ctx.arc(gx, gy, isSel ? 13 : 10, 0, Math.PI * 2)
			ctx.fillStyle = 'rgba(13, 15, 18, 0.78)'
			ctx.fill()
			ctx.lineWidth = isSel ? 2.5 : 1.5
			ctx.strokeStyle = light.color
			ctx.stroke()

			ctx.beginPath()
			ctx.arc(gx, gy, 4.5, 0, Math.PI * 2)
			ctx.fillStyle = light.color
			ctx.fill()

			ctx.font = '600 10px "Source Code Pro", monospace'
			ctx.fillStyle = '#eaecef'
			ctx.fillText(`${light.name} · Z:${light.z.toFixed(2)}`, gx + 16, gy + 3)
			ctx.restore()
		}
	}

	// Split Wipe Divider
	const curWipeX = d.wipeX ?? st.wipeX
	if (st.wipeEnabled) {
		const wx = cam.panX + curWipeX * doc.width * cam.zoom
		const topY = Math.max(RULER_PX, cam.panY)
		const botY = Math.min(h, cam.panY + doc.height * cam.zoom)
		ctx.save()
		ctx.strokeStyle = '#f59e0b'
		ctx.lineWidth = d.hoverWipe ? 3 : 2
		ctx.beginPath()
		ctx.moveTo(wx, topY)
		ctx.lineTo(wx, botY)
		ctx.stroke()
		ctx.fillStyle = '#f59e0b'
		ctx.beginPath()
		ctx.arc(wx, (topY + botY) * 0.5, 10, 0, Math.PI * 2)
		ctx.fill()
		ctx.fillStyle = '#111316'
		ctx.font = '700 10px "Source Code Pro", monospace'
		ctx.fillText(st.wipeMode === 'history' ? 'PREV' : 'RAW', wx - 36, topY + 18)
		ctx.fillText(st.wipeMode === 'history' ? 'NOW' : 'LIT', wx + 8, topY + 18)
		ctx.restore()
	}

	// Symmetry guide axes for Paint tool
	if (st.activeTool === 'paint' && st.symmetryMode !== 'none') {
		const cx = cam.panX + doc.width * 0.5 * cam.zoom
		const cy = cam.panY + doc.height * 0.5 * cam.zoom
		const left = cam.panX
		const right = cam.panX + doc.width * cam.zoom
		const top = cam.panY
		const bottom = cam.panY + doc.height * cam.zoom
		ctx.save()
		ctx.strokeStyle = 'rgba(196, 104, 30, 0.55)'
		ctx.lineWidth = 1
		ctx.setLineDash([5, 4])
		if (st.symmetryMode === 'vertical' || st.symmetryMode === 'quad') {
			ctx.beginPath()
			ctx.moveTo(cx, top)
			ctx.lineTo(cx, bottom)
			ctx.stroke()
		}
		if (st.symmetryMode === 'horizontal' || st.symmetryMode === 'quad') {
			ctx.beginPath()
			ctx.moveTo(left, cy)
			ctx.lineTo(right, cy)
			ctx.stroke()
		}
		if (st.symmetryMode === 'radial-6') {
			const span = Math.max(doc.width, doc.height) * 0.65 * cam.zoom
			for (let i = 0; i < 3; i++) {
				const ang = (i * Math.PI) / 3
				const dx = Math.cos(ang) * span
				const dy = Math.sin(ang) * span
				ctx.beginPath()
				ctx.moveTo(cx - dx, cy - dy)
				ctx.lineTo(cx + dx, cy + dy)
				ctx.stroke()
			}
		}
		ctx.restore()
	}

	// Live vector shape drag-creation preview
	if (d.draftShape) {
		const sx0 = cam.panX + Math.min(d.draftShape.x0, d.draftShape.x1) * cam.zoom
		const sy0 = cam.panY + Math.min(d.draftShape.y0, d.draftShape.y1) * cam.zoom
		const sw = Math.abs(d.draftShape.x1 - d.draftShape.x0) * cam.zoom
		const sh = Math.abs(d.draftShape.y1 - d.draftShape.y0) * cam.zoom
		ctx.save()
		ctx.strokeStyle = '#c4681e'
		ctx.fillStyle = 'rgba(196, 104, 30, 0.10)'
		ctx.lineWidth = 1.5
		ctx.setLineDash([4, 3])
		ctx.fillRect(sx0, sy0, sw, sh)
		ctx.strokeRect(sx0, sy0, sw, sh)
		ctx.restore()
	}

	// Live circular brush cursor preview (dual-contrast ring + center dot)
	if (
		pointerArt &&
		(st.activeTool === 'mask-brush' ||
			st.activeTool === 'mask-eraser' ||
			st.activeTool === 'paint' ||
			st.activeTool === 'doodle')
	) {
		const px = cam.panX + pointerArt.x * cam.zoom
		const py = cam.panY + pointerArt.y * cam.zoom
		const r = Math.max(2, st.brushSize * 0.5 * cam.zoom)
		const ringColor =
			st.activeTool === 'paint'
				? st.brushColor
				: st.activeTool === 'doodle'
					? st.doodleColor
					: '#ffffff'
		ctx.save()
		ctx.strokeStyle = 'rgba(0,0,0,0.65)'
		ctx.lineWidth = 2.5
		ctx.beginPath()
		ctx.arc(px, py, r, 0, Math.PI * 2)
		ctx.stroke()

		ctx.strokeStyle = ringColor
		ctx.lineWidth = 1.25
		ctx.beginPath()
		ctx.arc(px, py, r, 0, Math.PI * 2)
		ctx.stroke()

		ctx.fillStyle = ringColor
		ctx.beginPath()
		ctx.arc(px, py, 1.8, 0, Math.PI * 2)
		ctx.fill()

		const toolImg = getLoadedToolIconImage(st.activeTool, onCursorIconReady)
		if (toolImg) {
			const iconSize = 22
			const spec = TOOL_CURSOR_SPEC[st.activeTool]
			let drawX: number
			let drawY: number
			if (r <= 12) {
				drawX = px - spec.hxRatio * iconSize
				drawY = py - spec.hyRatio * iconSize
			} else {
				const offset = Math.min(r * 0.65, 18)
				drawX = px + offset - spec.hxRatio * iconSize
				drawY = py - offset - spec.hyRatio * iconSize
			}
			ctx.shadowColor = 'rgba(15, 11, 8, 0.55)'
			ctx.shadowBlur = 3
			ctx.shadowOffsetX = 0
			ctx.shadowOffsetY = 1
			ctx.drawImage(toolImg, drawX, drawY, iconSize, iconSize)
		}
		ctx.restore()
	}

	// Eyedropper floating color loupe
	if (st.activeTool === 'eyedropper' && pointerArt && d.loupeHex) {
		const lx = pointerArt.sx + 18
		const ly = pointerArt.sy - 28
		ctx.save()
		ctx.fillStyle = 'rgba(17, 19, 22, 0.92)'
		ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)'
		ctx.lineWidth = 1
		ctx.beginPath()
		ctx.roundRect(lx, ly, 86, 24, 5)
		ctx.fill()
		ctx.stroke()
		ctx.fillStyle = d.loupeHex
		ctx.beginPath()
		ctx.arc(lx + 12, ly + 12, 6, 0, Math.PI * 2)
		ctx.fill()
		ctx.strokeStyle = '#ffffff'
		ctx.stroke()
		ctx.fillStyle = '#eaecef'
		ctx.font = '600 10px "Source Code Pro", monospace'
		ctx.fillText(d.loupeHex.toUpperCase(), lx + 23, ly + 15.5)
		ctx.restore()
	}

	// On-canvas floating HUD pill during active drag
	if (d.hudText && pointerArt) {
		const hx = Math.min(w - 130, pointerArt.sx + 16)
		const hy = Math.max(RULER_PX + 8, pointerArt.sy + 18)
		ctx.save()
		ctx.font = '600 10px "Source Code Pro", monospace'
		const tw = ctx.measureText(d.hudText).width + 16
		ctx.fillStyle = 'rgba(17, 19, 22, 0.92)'
		ctx.strokeStyle = '#c4681e'
		ctx.lineWidth = 1
		ctx.beginPath()
		ctx.roundRect(hx, hy, tw, 22, 4)
		ctx.fill()
		ctx.stroke()
		ctx.fillStyle = '#eaecef'
		ctx.fillText(d.hudText, hx + 8, hy + 14.5)
		ctx.restore()
	}

	// Theme-aware Atelier Top & Left Pixel Rulers
	const ruler = getRulerThemePalette(colorScheme)
	const { major, subdivisions } = computeRulerStep(cam.zoom, 72)
	const minorStep = major / subdivisions
	const showMinor = minorStep * cam.zoom >= 7

	// Top Ruler
	ctx.save()
	ctx.beginPath()
	ctx.rect(RULER_PX, 0, Math.max(0, w - RULER_PX), RULER_PX)
	ctx.clip()
	ctx.fillStyle = ruler.bg
	ctx.fillRect(RULER_PX, 0, Math.max(0, w - RULER_PX), RULER_PX)

	const spanX0 = Math.max(RULER_PX, cam.panX)
	const spanX1 = Math.min(w, cam.panX + doc.width * cam.zoom)
	if (spanX1 > spanX0) {
		ctx.fillStyle = ruler.artSpanBg
		ctx.fillRect(spanX0, 0, spanX1 - spanX0, RULER_PX)
	}

	ctx.font = '9.5px "Source Code Pro", monospace'
	const startX = Math.floor((RULER_PX - cam.panX) / cam.zoom / major) * major
	const endX = Math.ceil((w - cam.panX) / cam.zoom / major) * major
	for (let ax = startX; ax <= endX; ax += major) {
		const sx = Math.round(cam.panX + ax * cam.zoom) + 0.5
		if (sx >= RULER_PX && sx <= w) {
			ctx.fillStyle = ruler.majorTick
			ctx.fillRect(sx, RULER_PX - 6, 1, 6)
			ctx.fillStyle = ax >= 0 && ax <= doc.width ? ruler.label : ruler.outsideLabel
			ctx.fillText(String(ax), sx + 3, 10)
		}
		if (showMinor) {
			ctx.fillStyle = ruler.minorTick
			for (let m = 1; m < subdivisions; m++) {
				const mx = Math.round(cam.panX + (ax + m * minorStep) * cam.zoom) + 0.5
				if (mx < RULER_PX || mx > w) continue
				const tickH = subdivisions % 2 === 0 && m === subdivisions / 2 ? 4.5 : 3
				ctx.fillRect(mx, RULER_PX - tickH, 1, tickH)
			}
		}
	}

	if (pointerArt && pointerArt.sx >= RULER_PX && pointerArt.sx <= w) {
		ctx.fillStyle = ruler.cursorTick
		ctx.fillRect(Math.round(pointerArt.sx) - 0.5, 0, 1.5, RULER_PX)
	}
	ctx.restore()

	// Left Ruler
	ctx.save()
	ctx.beginPath()
	ctx.rect(0, RULER_PX, RULER_PX, Math.max(0, h - RULER_PX))
	ctx.clip()
	ctx.fillStyle = ruler.bg
	ctx.fillRect(0, RULER_PX, RULER_PX, Math.max(0, h - RULER_PX))

	const spanY0 = Math.max(RULER_PX, cam.panY)
	const spanY1 = Math.min(h, cam.panY + doc.height * cam.zoom)
	if (spanY1 > spanY0) {
		ctx.fillStyle = ruler.artSpanBg
		ctx.fillRect(0, spanY0, RULER_PX, spanY1 - spanY0)
	}

	ctx.font = '9.5px "Source Code Pro", monospace'
	const startY = Math.floor((RULER_PX - cam.panY) / cam.zoom / major) * major
	const endY = Math.ceil((h - cam.panY) / cam.zoom / major) * major
	for (let ay = startY; ay <= endY; ay += major) {
		const sy = Math.round(cam.panY + ay * cam.zoom) + 0.5
		if (sy >= RULER_PX && sy <= h) {
			ctx.fillStyle = ruler.majorTick
			ctx.fillRect(RULER_PX - 6, sy, 6, 1)
			ctx.save()
			ctx.fillStyle = ay >= 0 && ay <= doc.height ? ruler.label : ruler.outsideLabel
			ctx.translate(10, sy + 3)
			ctx.rotate(-Math.PI / 2)
			ctx.textAlign = 'right'
			ctx.fillText(String(ay), 0, 0)
			ctx.restore()
		}
		if (showMinor) {
			ctx.fillStyle = ruler.minorTick
			for (let m = 1; m < subdivisions; m++) {
				const my = Math.round(cam.panY + (ay + m * minorStep) * cam.zoom) + 0.5
				if (my < RULER_PX || my > h) continue
				const tickW = subdivisions % 2 === 0 && m === subdivisions / 2 ? 4.5 : 3
				ctx.fillRect(RULER_PX - tickW, my, tickW, 1)
			}
		}
	}

	if (pointerArt && pointerArt.sy >= RULER_PX && pointerArt.sy <= h) {
		ctx.fillStyle = ruler.cursorTick
		ctx.fillRect(0, Math.round(pointerArt.sy) - 0.5, RULER_PX, 1.5)
	}
	ctx.restore()

	// Corner Origin Cap & Hairline Borders
	ctx.fillStyle = ruler.cornerBg
	ctx.fillRect(0, 0, RULER_PX, RULER_PX)
	ctx.fillStyle = ruler.outsideLabel
	ctx.font = '600 8px "Source Code Pro", monospace'
	ctx.fillText('px', 3, 12.5)
	ctx.strokeStyle = ruler.border
	ctx.lineWidth = 1
	ctx.beginPath()
	ctx.moveTo(0, RULER_PX - 0.5)
	ctx.lineTo(w, RULER_PX - 0.5)
	ctx.moveTo(RULER_PX - 0.5, 0)
	ctx.lineTo(RULER_PX - 0.5, h)
	ctx.stroke()

	ctx.restore()
}
