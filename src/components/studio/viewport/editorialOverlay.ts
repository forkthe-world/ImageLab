// Imperative Editorial Guides Overlay (Bleed, Slug, Margins, Columns & Baseline Grid)
// -----------------------------------------------------------------------------------
// Description: Draws Zero-Purple Atelier drafting guides for pages and facing spreads on the
// HiDPI viewport overlay canvas: Warm Vermilion Bleed (#c84a32), Slate Slug (#5a7284),
// Burnished Copper Margins (#c4681e), Drafting Sage Columns (#4c7c68), and Warm Bronze Baseline
// Grid (#9c7b5a). Automatically suppressed in Alt+W Print Preview Mode.

import { getEffectiveArtboards } from '../../../lib/artboards'
import {
	computeBlockArtRect,
	computePageGridGeometry,
	computePageNumberForIndex,
	computeTableDimensions,
	FLATPLAN_BLOCK_STYLE,
	getEffectiveFlatplanSections,
	getEffectivePrintSettings,
	getStoryCaretRect,
	getStorySelectionRects,
	isEditorialDocument,
	layoutEditorialStory,
	resolvePictureFrameContentPlacement,
	safeDocDpi
} from '../../../lib/editorial'
import type { Layer, StudioDocument } from '../../../lib/types'
import type { ViewportCam } from './viewportGeometry'

export function drawEditorialPageGuidesOverlay(
	ctx: CanvasRenderingContext2D,
	doc: StudioDocument,
	cam: ViewportCam,
	opts: {
		showGuides: boolean
		printPreviewMode: boolean
		editingMasterPageId?: string | null
	}
): void {
	if (opts.printPreviewMode) return

	const ps = getEffectivePrintSettings(doc)
	const dpi = safeDocDpi(doc.dpi)
	const isEditorial = isEditorialDocument(doc)

	// Master Page isolation view
	if (opts.editingMasterPageId && doc.masterPages) {
		if (!opts.showGuides) return
		const master = doc.masterPages.find((m) => m.id === opts.editingMasterPageId)
		if (!master) return
		const halfW = master.facing ? Math.round(master.width * 0.5) : master.width
		const pseudoPages = master.facing
			? [
					{
						id: `${master.id}-L`,
						name: `${master.name} · Left`,
						x: 0,
						y: 0,
						width: halfW,
						height: master.height,
						spreadId: master.id,
						pageSide: 'left' as const,
						marginsMm: master.marginsMm,
						columns: master.columns,
						columnGutterMm: master.columnGutterMm
					},
					{
						id: `${master.id}-R`,
						name: `${master.name} · Right`,
						x: halfW,
						y: 0,
						width: master.width - halfW,
						height: master.height,
						spreadId: master.id,
						pageSide: 'right' as const,
						marginsMm: master.marginsMm,
						columns: master.columns,
						columnGutterMm: master.columnGutterMm
					}
				]
			: [
					{
						id: master.id,
						name: master.name,
						x: 0,
						y: 0,
						width: master.width,
						height: master.height,
						spreadId: master.id,
						pageSide: 'single' as const,
						marginsMm: master.marginsMm,
						columns: master.columns,
						columnGutterMm: master.columnGutterMm
					}
				]
		ctx.save()
		for (const mp of pseudoPages) {
			const g = computePageGridGeometry(mp, { ...ps, facingPages: master.facing }, dpi, master)
			drawSinglePageGuides(ctx, g, cam, {
				showBleed: ps.showBleed !== false,
				showMargins: ps.showMargins !== false,
				showBaseline: Boolean(ps.baselineGrid.enabled || ps.showBaselineGrid),
				badgeText: `${master.prefix}-MASTER${mp.pageSide === 'left' ? ' · L' : mp.pageSide === 'right' ? ' · R' : ''}`,
				isActive: true
			})
		}
		ctx.restore()
		return
	}

	if (!isEditorial) return

	const pages = getEffectiveArtboards(doc)
	const mastersById = new Map((doc.masterPages ?? []).map((m) => [m.id, m]))
	const sectionsById = new Map(getEffectiveFlatplanSections(doc).map((s) => [s.id, s]))
	const showBleed = ps.showBleed !== false
	const showMargins = ps.showMargins !== false
	const showBaseline = Boolean(ps.baselineGrid.enabled || ps.showBaselineGrid)
	const showFlatplanGhost = Boolean(ps.showFlatplanOverlay)
	const ghostOpacity = Math.max(0.05, Math.min(0.85, ps.flatplanOverlayOpacity ?? 0.28))

	ctx.save()
	if (opts.showGuides) {
		for (let i = 0; i < pages.length; i++) {
			const page = pages[i]!
			const master = page.masterPageId ? (mastersById.get(page.masterPageId) ?? null) : null
			const g = computePageGridGeometry(page, ps, dpi, master)
			const numInfo = computePageNumberForIndex(doc, i)
			const masterTag = master ? ` · ${master.prefix}` : ''
			const badgeText = pages.length > 1 || master ? `P${numInfo.padded2}${masterTag}` : null
			drawSinglePageGuides(ctx, g, cam, {
				showBleed,
				showMargins,
				showBaseline,
				badgeText,
				isActive: doc.activeArtboardId === page.id
			})
		}
	}

	// Live Translucent Chemin de Fer Blueprint Ghost Overlay right over real canvas pages (non-exporting!)
	if (showFlatplanGhost) {
		drawFlatplanCanvasGhostOverlay(ctx, pages, sectionsById, cam, ghostOpacity)
	}
	ctx.restore()
}

function drawFlatplanCanvasGhostOverlay(
	ctx: CanvasRenderingContext2D,
	pages: ReturnType<typeof getEffectiveArtboards>,
	sectionsById: Map<string, { id: string; name: string; color: string }>,
	cam: ViewportCam,
	opacity: number
): void {
	const toSx = (ax: number) => cam.panX + ax * cam.zoom
	const toSy = (ay: number) => cam.panY + ay * cam.zoom

	ctx.save()
	for (const page of pages) {
		const fp = page.flatplan
		if (!fp) continue
		const sec = fp.sectionId ? sectionsById.get(fp.sectionId) : null
		const px = toSx(page.x)
		const py = toSy(page.y)
		const pw = page.width * cam.zoom
		const ph = page.height * cam.zoom

		// Subtle section top ribbon inside page trim
		if (sec && pw >= 24) {
			ctx.save()
			ctx.globalAlpha = Math.min(0.85, opacity * 1.45)
			ctx.fillStyle = sec.color
			ctx.fillRect(px, py, pw, Math.max(3, Math.min(8, ph * 0.014)))
			ctx.restore()
		}

		// Render each schematic wireframe block (supports spine-spanning blocks where x + w > 1!)
		for (const blk of fp.blocks ?? []) {
			const rect = computeBlockArtRect(page, blk)
			const bx = toSx(rect.x)
			const by = toSy(rect.y)
			const bw = rect.width * cam.zoom
			const bh = rect.height * cam.zoom
			if (bw < 3 || bh < 3) continue
			const sty = FLATPLAN_BLOCK_STYLE[blk.kind]

			ctx.save()
			ctx.globalAlpha = opacity
			ctx.fillStyle = sty.fill
			ctx.fillRect(bx, by, bw, bh)

			// Tactile editorial cues inside schematic blocks
			if (blk.kind === 'image' || blk.kind === 'ad') {
				ctx.beginPath()
				ctx.moveTo(bx, by)
				ctx.lineTo(bx + bw, by + bh)
				ctx.moveTo(bx + bw, by)
				ctx.lineTo(bx, by + bh)
				ctx.strokeStyle = sty.stroke
				ctx.globalAlpha = opacity * 0.55
				ctx.lineWidth = 1
				ctx.stroke()
			} else if (blk.kind === 'text' && bh >= 24 && bw >= 24) {
				const lineGap = Math.max(5, Math.min(11, bh * 0.09))
				ctx.strokeStyle = sty.stroke
				ctx.globalAlpha = opacity * 0.45
				ctx.lineWidth = 1
				ctx.beginPath()
				for (let ly = by + lineGap; ly < by + bh - lineGap * 0.6; ly += lineGap) {
					ctx.moveTo(bx + 6, ly)
					ctx.lineTo(bx + bw - 6, ly)
				}
				ctx.stroke()
			}

			// Crisp dashed blueprint outline
			ctx.globalAlpha = Math.min(0.95, opacity * 1.75)
			ctx.strokeStyle = sty.stroke
			ctx.lineWidth = 1.25
			ctx.setLineDash([5, 3])
			ctx.strokeRect(bx + 0.5, by + 0.5, bw - 1, bh - 1)
			ctx.setLineDash([])

			// Legible centered ghost label pill
			const label = blk.label?.trim() || sty.label
			if (label && bw >= 42 && bh >= 16) {
				const fontSize = Math.max(9, Math.min(13, Math.round(Math.min(bw * 0.11, bh * 0.28))))
				ctx.font = `600 ${fontSize}px "Raleway", sans-serif`
				const tw = Math.min(bw - 10, ctx.measureText(label).width)
				const pillW = tw + 10
				const pillH = fontSize + 6
				const cx = bx + bw * 0.5
				const cy = by + bh * 0.5
				ctx.globalAlpha = Math.min(0.9, opacity * 1.65)
				ctx.fillStyle = 'rgba(249, 246, 241, 0.92)'
				ctx.beginPath()
				ctx.roundRect(cx - pillW * 0.5, cy - pillH * 0.5, pillW, pillH, 3)
				ctx.fill()
				ctx.fillStyle = '#221b16'
				ctx.textAlign = 'center'
				ctx.textBaseline = 'middle'
				ctx.fillText(label, cx, cy + 0.5, bw - 12)
			}
			ctx.restore()
		}
	}
	ctx.restore()
}

function drawSinglePageGuides(
	ctx: CanvasRenderingContext2D,
	g: ReturnType<typeof computePageGridGeometry>,
	cam: ViewportCam,
	opts: {
		showBleed: boolean
		showMargins: boolean
		showBaseline: boolean
		badgeText: string | null
		isActive: boolean
	}
): void {
	const toSx = (ax: number) => cam.panX + ax * cam.zoom
	const toSy = (ay: number) => cam.panY + ay * cam.zoom

	// 1. Slug Box (Cool Drafting Slate #5a7284)
	if (opts.showBleed && g.hasSlug) {
		const sx = toSx(g.slugRect.x)
		const sy = toSy(g.slugRect.y)
		const sw = g.slugRect.width * cam.zoom
		const sh = g.slugRect.height * cam.zoom
		ctx.strokeStyle = 'rgba(90, 114, 132, 0.58)'
		ctx.lineWidth = 1
		ctx.setLineDash([4, 3])
		ctx.strokeRect(sx + 0.5, sy + 0.5, sw, sh)
		ctx.setLineDash([])
	}

	// 2. Bleed Box (Warm Vermilion #c84a32 — Zero Purple!)
	if (opts.showBleed && g.hasBleed) {
		const bx = toSx(g.bleedRect.x)
		const by = toSy(g.bleedRect.y)
		const bw = g.bleedRect.width * cam.zoom
		const bh = g.bleedRect.height * cam.zoom
		ctx.strokeStyle = 'rgba(200, 74, 50, 0.72)'
		ctx.lineWidth = 1
		ctx.strokeRect(bx + 0.5, by + 0.5, bw, bh)
	}

	// 3. Baseline Grid (Warm Bronze hairlines #9c7b5a — only when zoomed enough to stay airy)
	if (opts.showBaseline && g.baselineYs.length >= 2) {
		const screenStep = (g.baselineYs[1]! - g.baselineYs[0]!) * cam.zoom
		if (screenStep >= 4.5) {
			const x0 = toSx(g.marginRect.x)
			const x1 = toSx(g.marginRect.x + g.marginRect.width)
			ctx.beginPath()
			for (const by of g.baselineYs) {
				const sy = Math.round(toSy(by)) + 0.5
				ctx.moveTo(x0, sy)
				ctx.lineTo(x1, sy)
			}
			ctx.strokeStyle = 'rgba(156, 123, 90, 0.24)'
			ctx.lineWidth = 1
			ctx.stroke()
		}
	}

	// 4. Margins (Burnished Copper #c4681e) & Column Gutters (Drafting Sage #4c7c68)
	if (opts.showMargins) {
		const mx = toSx(g.marginRect.x)
		const my = toSy(g.marginRect.y)
		const mw = g.marginRect.width * cam.zoom
		const mh = g.marginRect.height * cam.zoom
		if (mw > 12 && mh > 12) {
			ctx.strokeStyle = 'rgba(196, 104, 30, 0.42)'
			ctx.lineWidth = 1
			ctx.strokeRect(mx + 0.5, my + 0.5, mw, mh)

			if (g.columnRects.length > 1) {
				ctx.strokeStyle = 'rgba(76, 124, 104, 0.34)'
				ctx.lineWidth = 1
				ctx.beginPath()
				for (let i = 0; i < g.columnRects.length; i++) {
					const c = g.columnRects[i]!
					if (i > 0) {
						const lx = Math.round(toSx(c.x)) + 0.5
						ctx.moveTo(lx, my)
						ctx.lineTo(lx, my + mh)
					}
					if (i < g.columnRects.length - 1) {
						const rx = Math.round(toSx(c.x + c.width)) + 0.5
						ctx.moveTo(rx, my)
						ctx.lineTo(rx, my + mh)
					}
				}
				ctx.stroke()
			}
		}
	}

	// 5. Compact Page Folio Pill above Trim Top-Left (or Top-Right on right-hand facing page)
	if (opts.badgeText) {
		const tx = toSx(g.trimRect.x)
		const ty = toSy(g.trimRect.y)
		const tw = g.trimRect.width * cam.zoom
		if (tw >= 44) {
			ctx.font = '600 9.5px "Source Code Pro", monospace'
			const textW = ctx.measureText(opts.badgeText).width
			const pillW = textW + 10
			const pillH = 15
			const px = g.pageSide === 'right' ? tx + tw - pillW : tx
			const py = ty - pillH - 5
			ctx.fillStyle = opts.isActive ? 'rgba(196, 104, 30, 0.92)' : 'rgba(32, 24, 21, 0.72)'
			ctx.beginPath()
			ctx.roundRect(px, py, pillW, pillH, 3.5)
			ctx.fill()
			ctx.fillStyle = '#f9f6f1'
			ctx.textBaseline = 'middle'
			ctx.fillText(opts.badgeText, px + 5, py + pillH * 0.5 + 0.5)
		}
	}
}

// --- M2 Editorial Interactive Gizmos: Story Threading Ports, Caret, Wrap Outline & Picture Frame Donut ---

export function getStoryFramePortPositions(layer: Layer): {
	inPort: { x: number; y: number }
	outPort: { x: number; y: number }
} {
	const lw = layer.width * Math.abs(layer.scaleX || 1)
	const lh = layer.height * Math.abs(layer.scaleY || 1)
	const insetY = Math.min(20, Math.max(8, lh * 0.14))
	return {
		inPort: { x: layer.x, y: layer.y + insetY },
		outPort: { x: layer.x + lw, y: layer.y + lh - insetY }
	}
}

export function hitTestStoryPort(
	doc: StudioDocument,
	sx: number,
	sy: number,
	cam: ViewportCam
): { layerId: string; storyId: string; kind: 'in' | 'out' } | null {
	const tol = 11
	for (let i = doc.layers.length - 1; i >= 0; i--) {
		const l = doc.layers[i]!
		if (!l.visible || l.locked || !l.storyFrame) continue
		const ports = getStoryFramePortPositions(l)
		const ox = cam.panX + ports.outPort.x * cam.zoom
		const oy = cam.panY + ports.outPort.y * cam.zoom
		if (Math.hypot(sx - ox, sy - oy) <= tol) {
			return { layerId: l.id, storyId: l.storyFrame.storyId, kind: 'out' }
		}
		const ix = cam.panX + ports.inPort.x * cam.zoom
		const iy = cam.panY + ports.inPort.y * cam.zoom
		if (Math.hypot(sx - ix, sy - iy) <= tol) {
			return { layerId: l.id, storyId: l.storyFrame.storyId, kind: 'in' }
		}
	}
	return null
}

export function hitTestPictureFrameDonut(
	layer: Layer,
	sx: number,
	sy: number,
	cam: ViewportCam
): boolean {
	if (!layer.frameSpec || layer.frameSpec.emptyPlaceholder || !layer.srcDataUrl) return false
	const lw = layer.width * Math.abs(layer.scaleX || 1) * cam.zoom
	const lh = layer.height * Math.abs(layer.scaleY || 1) * cam.zoom
	if (lw < 44 || lh < 44) return false
	const cx = cam.panX + (layer.x + layer.width * Math.abs(layer.scaleX || 1) * 0.5) * cam.zoom
	const cy = cam.panY + (layer.y + layer.height * Math.abs(layer.scaleY || 1) * 0.5) * cam.zoom
	return Math.hypot(sx - cx, sy - cy) <= 16
}

export function hitTestTableDivider(
	layer: Layer,
	sx: number,
	sy: number,
	cam: ViewportCam
): { axis: 'col' | 'row'; index: number } | null {
	const spec = layer.tableSpec
	if (!spec || layer.locked || Math.abs(layer.rotation) > 0.01) return null
	const absSx = Math.max(0.01, Math.abs(layer.scaleX || 1))
	const absSy = Math.max(0.01, Math.abs(layer.scaleY || 1))
	const dims = computeTableDimensions(spec)
	const x0 = cam.panX + layer.x * cam.zoom
	const y0 = cam.panY + layer.y * cam.zoom
	const x1 = x0 + dims.width * absSx * cam.zoom
	const y1 = y0 + dims.height * absSy * cam.zoom
	const tol = 6
	if (sx < x0 - tol || sx > x1 + tol || sy < y0 - tol || sy > y1 + tol) return null

	// Internal column boundaries (index i resizes colWidths[i])
	for (let c = 0; c < spec.cols - 1; c++) {
		const dx = x0 + dims.colOffsets[c + 1]! * absSx * cam.zoom
		if (Math.abs(sx - dx) <= tol && sy >= y0 + 2 && sy <= y1 - 2) {
			return { axis: 'col', index: c }
		}
	}
	// Internal row boundaries (index r resizes rowHeights[r])
	for (let r = 0; r < spec.rows - 1; r++) {
		const dy = y0 + dims.rowOffsets[r + 1]! * absSy * cam.zoom
		if (Math.abs(sy - dy) <= tol && sx >= x0 + 2 && sx <= x1 - 2) {
			return { axis: 'row', index: r }
		}
	}
	return null
}

export function drawEditorialM2Overlay(
	ctx: CanvasRenderingContext2D,
	doc: StudioDocument,
	cam: ViewportCam,
	opts: {
		printPreviewMode: boolean
		showExtras: boolean
		selectedLayerId: string | null
		hoverLayerId: string | null
		editingStoryState: {
			storyId: string
			frameLayerId: string
			caretOffset: number
			anchorOffset: number
		} | null
		threadingStoryState: { sourceLayerId: string; storyId: string } | null
		editingPictureFrameLayerId: string | null
		draftStoryFrameBox: { x0: number; y0: number; x1: number; y1: number } | null
		hoverTableDivider: { layerId: string; axis: 'col' | 'row'; index: number } | null
		pointerArt: { x: number; y: number; sx: number; sy: number } | null
	}
): void {
	if (opts.printPreviewMode) return

	const toSx = (ax: number) => cam.panX + ax * cam.zoom
	const toSy = (ay: number) => cam.panY + ay * cam.zoom
	const showThreads = doc.printSettings?.showTextThreads !== false
	const layersById = new Map(doc.layers.map((l) => [l.id, l]))

	// 1. Story Frame Outlines, Columns, Ports, Thread Connector Lines & IME Caret/Selection
	const stories = doc.stories ?? []
	for (const story of stories) {
		const validFrames = story.frameLayerIds
			.map((id) => layersById.get(id))
			.filter((l): l is Layer => Boolean(l && l.visible && l.storyFrame))
		if (validFrames.length === 0) continue

		const layout = layoutEditorialStory(doc, story)
		const storyIsFocused =
			validFrames.some((f) => f.id === opts.selectedLayerId || f.id === opts.hoverLayerId) ||
			opts.editingStoryState?.storyId === story.id ||
			opts.threadingStoryState?.storyId === story.id

		// Draw subtle teal/copper thread lines between linked frames
		if (showThreads && validFrames.length > 1 && (opts.showExtras || storyIsFocused)) {
			ctx.save()
			ctx.strokeStyle = storyIsFocused ? 'rgba(196, 104, 30, 0.78)' : 'rgba(47, 108, 105, 0.52)'
			ctx.lineWidth = storyIsFocused ? 1.5 : 1.15
			ctx.setLineDash([5, 3])
			for (let i = 0; i < validFrames.length - 1; i++) {
				const a = getStoryFramePortPositions(validFrames[i]!).outPort
				const b = getStoryFramePortPositions(validFrames[i + 1]!).inPort
				const ax = toSx(a.x)
				const ay = toSy(a.y)
				const bx = toSx(b.x)
				const by = toSy(b.y)
				ctx.beginPath()
				ctx.moveTo(ax, ay)
				ctx.lineTo(bx, by)
				ctx.stroke()
				// Directional arrow head at midpoint
				const mx = (ax + bx) * 0.5
				const my = (ay + by) * 0.5
				const ang = Math.atan2(by - ay, bx - ax)
				ctx.save()
				ctx.setLineDash([])
				ctx.translate(mx, my)
				ctx.rotate(ang)
				ctx.fillStyle = storyIsFocused ? '#c4681e' : '#2f6c69'
				ctx.beginPath()
				ctx.moveTo(5, 0)
				ctx.lineTo(-4, -3.5)
				ctx.lineTo(-4, 3.5)
				ctx.closePath()
				ctx.fill()
				ctx.restore()
			}
			ctx.restore()
		}

		for (let i = 0; i < validFrames.length; i++) {
			const frame = validFrames[i]!
			const spec = frame.storyFrame!
			const fLayout = layout.framesById.get(frame.id)
			const isSelected = frame.id === opts.selectedLayerId
			const isEditing = opts.editingStoryState?.frameLayerId === frame.id
			const fx = toSx(frame.x)
			const fy = toSy(frame.y)
			const fw = frame.width * Math.abs(frame.scaleX || 1) * cam.zoom
			const fh = frame.height * Math.abs(frame.scaleY || 1) * cam.zoom

			if (opts.showExtras || storyIsFocused || fLayout?.overset) {
				ctx.save()
				ctx.strokeStyle = isEditing
					? '#c4681e'
					: isSelected
						? 'rgba(196, 104, 30, 0.72)'
						: 'rgba(47, 108, 105, 0.42)'
				ctx.lineWidth = isEditing ? 1.5 : 1
				ctx.strokeRect(fx + 0.5, fy + 0.5, fw, fh)

				// Subtle internal column guides when focused
				if ((isSelected || isEditing) && spec.columns > 1 && fw > 60) {
					const innerW = Math.max(12, frame.width - spec.insetLeftPx - spec.insetRightPx)
					const colW = (innerW - spec.gutterPx * (spec.columns - 1)) / spec.columns
					ctx.strokeStyle = 'rgba(76, 124, 104, 0.34)'
					ctx.setLineDash([3, 3])
					ctx.beginPath()
					for (let c = 0; c < spec.columns - 1; c++) {
						const gx0 = toSx(frame.x + spec.insetLeftPx + (c + 1) * colW + c * spec.gutterPx)
						const gx1 = toSx(frame.x + spec.insetLeftPx + (c + 1) * colW + (c + 1) * spec.gutterPx)
						ctx.moveTo(gx0, fy + spec.insetTopPx * cam.zoom)
						ctx.lineTo(gx0, fy + fh - spec.insetBottomPx * cam.zoom)
						ctx.moveTo(gx1, fy + spec.insetTopPx * cam.zoom)
						ctx.lineTo(gx1, fy + fh - spec.insetBottomPx * cam.zoom)
					}
					ctx.stroke()
					ctx.setLineDash([])
				}

				// Draw In-Port & Out-Port squares when focused or overset
				if (storyIsFocused || fLayout?.overset) {
					const ports = getStoryFramePortPositions(frame)
					const drawPort = (ax: number, ay: number, kind: 'linked' | 'empty' | 'overset') => {
						const px = toSx(ax)
						const py = toSy(ay)
						const sz = 10
						ctx.fillStyle = kind === 'overset' ? '#c83e2b' : '#f9f6f1'
						ctx.strokeStyle = kind === 'overset' ? '#ffffff' : '#c4681e'
						ctx.lineWidth = 1.4
						ctx.fillRect(px - sz * 0.5, py - sz * 0.5, sz, sz)
						ctx.strokeRect(px - sz * 0.5, py - sz * 0.5, sz, sz)
						if (kind === 'overset') {
							ctx.strokeStyle = '#ffffff'
							ctx.lineWidth = 1.6
							ctx.beginPath()
							ctx.moveTo(px - 2.8, py)
							ctx.lineTo(px + 2.8, py)
							ctx.moveTo(px, py - 2.8)
							ctx.lineTo(px, py + 2.8)
							ctx.stroke()
						} else if (kind === 'linked') {
							ctx.fillStyle = '#c4681e'
							ctx.beginPath()
							ctx.moveTo(px - 2, py - 2.8)
							ctx.lineTo(px + 2.8, py)
							ctx.lineTo(px - 2, py + 2.8)
							ctx.closePath()
							ctx.fill()
						}
					}

					drawPort(ports.inPort.x, ports.inPort.y, i > 0 ? 'linked' : 'empty')
					drawPort(
						ports.outPort.x,
						ports.outPort.y,
						fLayout?.overset ? 'overset' : i < validFrames.length - 1 ? 'linked' : 'empty'
					)
				}
				ctx.restore()
			}

			// IME Caret & Selection Highlights inside actively edited Story Frame
			if (isEditing && opts.editingStoryState && fLayout) {
				const st = opts.editingStoryState
				const absSx = Math.max(0.01, Math.abs(frame.scaleX || 1))
				const absSy = Math.max(0.01, Math.abs(frame.scaleY || 1))
				const selRects = getStorySelectionRects(fLayout, st.anchorOffset, st.caretOffset)
				if (selRects.length > 0) {
					ctx.save()
					ctx.fillStyle = 'rgba(196, 104, 30, 0.24)'
					for (const r of selRects) {
						ctx.fillRect(
							toSx(frame.x + r.x * absSx),
							toSy(frame.y + r.y * absSy),
							r.width * absSx * cam.zoom,
							r.height * absSy * cam.zoom
						)
					}
					ctx.restore()
				}
				const caret = getStoryCaretRect(fLayout, st.caretOffset)
				if (caret) {
					const cx = toSx(frame.x + caret.x * absSx)
					const cy = toSy(frame.y + caret.y * absSy)
					const ch = Math.max(10, caret.height * absSy * cam.zoom)
					ctx.save()
					ctx.strokeStyle = '#c4681e'
					ctx.lineWidth = 2
					ctx.beginPath()
					ctx.moveTo(cx, cy)
					ctx.lineTo(cx, cy + ch)
					ctx.stroke()
					ctx.restore()
				}
			}
		}
	}

	// Active Threading Preview Line / New Linked Frame Box
	if (opts.threadingStoryState) {
		const src = layersById.get(opts.threadingStoryState.sourceLayerId)
		if (src) {
			const outPt = getStoryFramePortPositions(src).outPort
			if (opts.draftStoryFrameBox) {
				const b = opts.draftStoryFrameBox
				const bx = toSx(Math.min(b.x0, b.x1))
				const by = toSy(Math.min(b.y0, b.y1))
				const bw = Math.abs(b.x1 - b.x0) * cam.zoom
				const bh = Math.abs(b.y1 - b.y0) * cam.zoom
				ctx.save()
				ctx.fillStyle = 'rgba(196, 104, 30, 0.08)'
				ctx.strokeStyle = '#c4681e'
				ctx.lineWidth = 1.5
				ctx.setLineDash([5, 3])
				ctx.fillRect(bx, by, bw, bh)
				ctx.strokeRect(bx, by, bw, bh)
				ctx.restore()
			} else if (opts.pointerArt) {
				ctx.save()
				ctx.strokeStyle = '#c4681e'
				ctx.lineWidth = 1.5
				ctx.setLineDash([5, 4])
				ctx.beginPath()
				ctx.moveTo(toSx(outPt.x), toSy(outPt.y))
				ctx.lineTo(opts.pointerArt.sx, opts.pointerArt.sy)
				ctx.stroke()
				ctx.restore()
			}
		}
	}

	// 2. Picture Frame Content Grabber Donut & Ghosted Overflow Outline
	const targetFrameId = opts.editingPictureFrameLayerId ?? opts.selectedLayerId ?? opts.hoverLayerId
	if (targetFrameId) {
		const fl = layersById.get(targetFrameId)
		if (fl && fl.visible && fl.frameSpec && !fl.frameSpec.emptyPlaceholder && fl.srcDataUrl) {
			const lw = fl.width * Math.abs(fl.scaleX || 1)
			const lh = fl.height * Math.abs(fl.scaleY || 1)
			const sw = lw * cam.zoom
			const sh = lh * cam.zoom
			if (sw >= 44 && sh >= 44) {
				const cx = toSx(fl.x + lw * 0.5)
				const cy = toSy(fl.y + lh * 0.5)
				const isEditingContent = opts.editingPictureFrameLayerId === fl.id
				const hoveredDonut = opts.pointerArt
					? Math.hypot(opts.pointerArt.sx - cx, opts.pointerArt.sy - cy) <= 16
					: false

				// Ghosted outer uncropped content rectangle when panning or in inner-content mode
				if (isEditingContent) {
					const placed = resolvePictureFrameContentPlacement(
						fl.frameSpec,
						lw,
						lh,
						fl.width,
						fl.height
					)
					ctx.save()
					ctx.strokeStyle = 'rgba(196, 104, 30, 0.85)'
					ctx.lineWidth = 1.25
					ctx.setLineDash([4, 3])
					ctx.strokeRect(
						toSx(fl.x + placed.offsetX),
						toSy(fl.y + placed.offsetY),
						placed.drawnW * cam.zoom,
						placed.drawnH * cam.zoom
					)
					ctx.restore()
				}

				// Frosted Content Grabber Donut Ring
				ctx.save()
				ctx.beginPath()
				ctx.arc(cx, cy, 13, 0, Math.PI * 2)
				ctx.fillStyle = isEditingContent
					? 'rgba(196, 104, 30, 0.24)'
					: hoveredDonut
						? 'rgba(249, 246, 241, 0.85)'
						: 'rgba(249, 246, 241, 0.62)'
				ctx.fill()
				ctx.lineWidth = 2
				ctx.strokeStyle = isEditingContent || hoveredDonut ? '#c4681e' : 'rgba(34, 27, 22, 0.65)'
				ctx.stroke()

				ctx.beginPath()
				ctx.arc(cx, cy, 6.5, 0, Math.PI * 2)
				ctx.lineWidth = 1.4
				ctx.strokeStyle = isEditingContent || hoveredDonut ? '#c4681e' : 'rgba(34, 27, 22, 0.52)'
				ctx.stroke()
				ctx.restore()
			}
		}
	}

	// 3. Text Wrap Stand-Off Contour Guide (Drafting Sage dashed outline when selected obstacle wraps text)
	if (opts.showExtras && opts.selectedLayerId) {
		const sel = layersById.get(opts.selectedLayerId)
		if (sel && sel.visible && sel.textWrap && sel.textWrap.mode !== 'none') {
			const w = sel.textWrap
			const lw = sel.width * Math.abs(sel.scaleX || 1)
			const lh = sel.height * Math.abs(sel.scaleY || 1)
			const x0 = toSx(sel.x - w.offsetLeftPx)
			const y0 = toSy(sel.y - w.offsetTopPx)
			const rw = (lw + w.offsetLeftPx + w.offsetRightPx) * cam.zoom
			const rh = (lh + w.offsetTopPx + w.offsetBottomPx) * cam.zoom
			ctx.save()
			ctx.strokeStyle = 'rgba(76, 124, 104, 0.78)'
			ctx.lineWidth = 1.2
			ctx.setLineDash([4, 3])
			ctx.strokeRect(x0, y0, rw, rh)
			ctx.restore()
		}
	}

	// 4. M3 Interactive Editorial Table Column/Row Divider Hover Highlight
	if (opts.hoverTableDivider) {
		const tl = layersById.get(opts.hoverTableDivider.layerId)
		if (tl?.tableSpec && tl.visible && !tl.locked && Math.abs(tl.rotation) <= 0.01) {
			const dims = computeTableDimensions(tl.tableSpec)
			const absSx = Math.max(0.01, Math.abs(tl.scaleX || 1))
			const absSy = Math.max(0.01, Math.abs(tl.scaleY || 1))
			const x0 = toSx(tl.x)
			const y0 = toSy(tl.y)
			const wPx = dims.width * absSx * cam.zoom
			const hPx = dims.height * absSy * cam.zoom
			ctx.save()
			ctx.strokeStyle = '#c4681e'
			ctx.fillStyle = '#c4681e'
			ctx.lineWidth = 2
			if (opts.hoverTableDivider.axis === 'col') {
				const dx = x0 + (dims.colOffsets[opts.hoverTableDivider.index + 1] ?? 0) * absSx * cam.zoom
				ctx.beginPath()
				ctx.moveTo(dx, y0)
				ctx.lineTo(dx, y0 + hPx)
				ctx.stroke()
				ctx.beginPath()
				ctx.roundRect(dx - 3, y0 + hPx * 0.5 - 10, 6, 20, 3)
				ctx.fill()
			} else {
				const dy = y0 + (dims.rowOffsets[opts.hoverTableDivider.index + 1] ?? 0) * absSy * cam.zoom
				ctx.beginPath()
				ctx.moveTo(x0, dy)
				ctx.lineTo(x0 + wPx, dy)
				ctx.stroke()
				ctx.beginPath()
				ctx.roundRect(x0 + wPx * 0.5 - 10, dy - 3, 20, 6, 3)
				ctx.fill()
			}
			ctx.restore()
		}
	}
}
