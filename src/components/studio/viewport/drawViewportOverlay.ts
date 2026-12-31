// Imperative HiDPI Overlay Canvas Renderer
// ------------------------------------------
// Description: Draws doodle ink, pixel grid, user & snap guides, selection boxes/handles,
// 3D light gizmos, split wipe divider, symmetry axes, live brush ring, eyedropper loupe,
// drag HUD pill, and pixel rulers onto the viewport overlay canvas.

import { getActiveBrushTether } from '../../../lib/brush/viewportBrushSession'
import type { CropRect } from '../../../lib/canvasCrop'
import { getLayerContentArtboardAabb } from '../../../lib/contentBounds'
import {
	computePhysicalRulerStep,
	isEditorialDocument,
	pixelsPerRulerUnit,
	safeDocDpi
} from '../../../lib/editorial'
import { normalizeSelectedIds } from '../../../lib/layerSelection'
import { mirrorCoordX } from '../../../lib/pixelPipeline'
import { traceCanvasSelectionPath } from '../../../lib/selectionOps'
import { getLoadedToolIconImage, TOOL_CURSOR_SPEC } from '../../../lib/toolCursors'
import type {
	StudioDocument,
	SymmetryMode,
	ToolId,
	WipeMode,
	WorkspaceMode
} from '../../../lib/types'
import { collectVisibleHandleNodeIds, isCurvedSegment } from '../../../lib/vectorPath'
import {
	arrangementCellToPath2D,
	computeCornerWidgets,
	drawVectorSceneOutline,
	getEditableTargetLocalBounds,
	multiplyMatrix,
	resolveActiveEditableVectorTarget,
	resolveLayerVectorScene,
	rotateMatrix,
	sampleSpineAtT,
	sampleSubPathWithArcLength,
	scaleMatrix,
	targetLocalToArt,
	translateMatrix,
	type Matrix2D
} from '../../../lib/vector'
import {
	buildEffectiveDoc,
	getLayerContentFrame,
	getLayerGeometry,
	getLayerHandles,
	getRulerThemePalette,
	isLightsVisible,
	layerPxToArt,
	resolveShapeBuilderSession,
	RULER_PX,
	type ViewportCam,
	type ViewportDraft
} from './viewportGeometry'
import { drawEditorialM2Overlay, drawEditorialPageGuidesOverlay } from './editorialOverlay'
import {
	drawArtboardsOverlay,
	drawBlendPickOverlay,
	drawBlendSpineOverlay,
	drawFreeformAnnotator,
	drawGradientMeshAnnotator,
	drawIntertwineOverlay,
	drawLivePaintOverlay,
	drawPerspectiveDraftQuad,
	drawPerspectiveGridOverlay,
	drawSymbolSprayerOverlay,
	drawTouchTypeOverlay,
	drawVectorGradientAnnotator,
	drawVectorRepeatGizmo,
	getLayerActiveRepeat,
	resolveLivePaintSession
} from './vectorAnnotators'

export interface OverlayStoreSnapshot {
	activeTool: ToolId
	workspaceMode: WorkspaceMode
	inspectorTab: string
	selectedLayerIds: string[]
	selectedNodeIds: string[]
	selectedLightId: string | null
	wipeEnabled: boolean
	wipeX: number
	wipeMode: WipeMode
	symmetryMode: SymmetryMode
	brushSize: number
	brushColor: string
	maskBrushColor: string
	brushTargetMode: 'auto' | 'ai-mask'
	eraserMode: 'pixel' | 'mask'
	layerEditTarget: 'content' | 'mask' | 'vector-mask'
	shapeBuilderActive?: boolean
	widthToolActive?: boolean
	vectorMeshMode?: boolean
	selectedMeshVertexId?: string | null
	selectedFreeformStopId?: string | null
	selectedGradientStopIndex?: number | null
	livePaintActive?: boolean
	livePaintGapPx?: number
	blendPickFirstLayerId?: string | null
	scrubJoinRadius?: number
	selectedGlyphIndex?: number | null
	symbolSprayerRadius?: number
	symbolSprayerMode?: import('../../../lib/types').SymbolSprayerMode
	fillToolMode?: import('../../../lib/types').FillToolMode
	activeSelection: import('../../../lib/types').CanvasSelection | null
	marqueeShape: import('../../../lib/types').SelectionShape
	selectionOverlayTint: boolean
	smartBrushSize: number
	smartObjectPins: import('../../../lib/types').SmartObjectPin[]
	smartSelectBusy: { label: string; progress?: number } | null
	canvasWrapMode: import('../../../lib/types').CanvasWrapMode
	cropRect: CropRect | null
	generateStageMode?: import('../../../lib/types').GenerateStageMode
	pixelPencilSize?: 1 | 2
	pixelMirrorX?: boolean
	pixelGridVisible?: boolean
	rulersVisible?: boolean
	extrasVisible?: boolean
	guidesVisible?: boolean
	outlineView?: boolean
	pixelPreview?: boolean
	printPreviewMode?: boolean
	editingMasterPageId?: string | null
	editingStoryState?: {
		storyId: string
		frameLayerId: string
		caretOffset: number
		anchorOffset: number
	} | null
	threadingStoryState?: { sourceLayerId: string; storyId: string } | null
	editingPictureFrameLayerId?: string | null
	vectorIsolation?: import('../../../lib/vector/vectorTypes').VectorIsolationState | null
	selectedVectorTargets?: import('../../../lib/vector/vectorSelection').VectorTargetRef[]
	healMode?: import('../../../lib/types').HealToolMode
	cloneSourcePt?: { x: number; y: number } | null
	cloneAligned?: boolean
	cloneLockedOffset?: { dx: number; dy: number } | null
	cloneTransform?: import('../../../lib/types').CloneSourceTransform
	retouchPinsMode?: boolean
	selectedRetouchPinId?: string | null
	patchMode?: import('../../../lib/types').PatchToolMode
}

// Lightweight cache for Burnished Copper tinted selection previews (zero per-frame Image decoding)
let cachedTintSrc: string | null = null
let cachedTintCanvas: HTMLCanvasElement | null = null

function getOrBuildSelectionTintCanvas(
	maskDataUrl: string,
	onReady: () => void
): HTMLCanvasElement | null {
	if (cachedTintSrc === maskDataUrl && cachedTintCanvas) return cachedTintCanvas
	if (cachedTintSrc !== maskDataUrl) {
		cachedTintSrc = maskDataUrl
		cachedTintCanvas = null
		const img = new Image()
		img.onload = () => {
			if (cachedTintSrc !== maskDataUrl) return
			const w = Math.max(1, img.naturalWidth || img.width)
			const h = Math.max(1, img.naturalHeight || img.height)
			const c = document.createElement('canvas')
			c.width = w
			c.height = h
			const tctx = c.getContext('2d')
			if (!tctx) return
			tctx.drawImage(img, 0, 0, w, h)
			const id = tctx.getImageData(0, 0, w, h)
			const d = id.data
			for (let i = 0; i < d.length; i += 4) {
				const a = Math.round((d[i]! / 255) * 105)
				d[i] = 196
				d[i + 1] = 104
				d[i + 2] = 30
				d[i + 3] = a
			}
			tctx.putImageData(id, 0, 0)
			cachedTintCanvas = c
			onReady()
		}
		img.src = maskDataUrl
	}
	return cachedTintCanvas
}

export interface DrawViewportOverlayParams {
	overlay: HTMLCanvasElement
	container: HTMLDivElement
	cam: ViewportCam
	draft: ViewportDraft
	pointerArt: { x: number; y: number; sx: number; sy: number } | null
	isDragging: boolean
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
	state: st,
	baseDoc,
	colorScheme = 'light',
	onCursorIconReady
}: DrawViewportOverlayParams): void {
	const ctx = overlay.getContext('2d')
	if (!ctx) return

	const dpr = window.devicePixelRatio || 1
	const rect = container.getBoundingClientRect()
	const w = Math.max(1, rect.width || container.clientWidth)
	const h = Math.max(1, rect.height || container.clientHeight)
	const physW = Math.max(1, Math.round(w * dpr))
	const physH = Math.max(1, Math.round(h * dpr))
	if (overlay.width !== physW || overlay.height !== physH) {
		overlay.width = physW
		overlay.height = physH
	}

	const scaleX = physW / w
	const scaleY = physH / h
	ctx.save()
	ctx.setTransform(scaleX, 0, 0, scaleY, 0, 0)
	ctx.clearRect(0, 0, w, h)

	const doc = buildEffectiveDoc(baseDoc, d)
	const printPreview = Boolean(st.printPreviewMode)
	const showRulers = !printPreview && st.rulersVisible !== false
	const showExtras = !printPreview && st.extrasVisible !== false
	const showGuides = showExtras && st.guidesVisible !== false
	const rulerPx = showRulers ? RULER_PX : 0

	// Seamless Tile Wrap-Around primary tile frame + subtle label
	if (st.canvasWrapMode !== 'off') {
		const ax0 = cam.panX
		const ay0 = cam.panY
		const aw = doc.width * cam.zoom
		const ah = doc.height * cam.zoom
		ctx.save()
		ctx.strokeStyle = 'rgba(196, 104, 30, 0.9)'
		ctx.lineWidth = 1.5
		ctx.setLineDash([6, 4])
		ctx.strokeRect(ax0, ay0, aw, ah)
		ctx.setLineDash([])
		const badge =
			st.canvasWrapMode === 'brick-row'
				? 'WRAP · HALF-BRICK'
				: st.canvasWrapMode === 'brick-col'
					? 'WRAP · HALF-DROP'
					: 'WRAP · SEAMLESS GRID'
		ctx.font = '600 9.5px "Source Code Pro", monospace'
		const bw = ctx.measureText(badge).width + 12
		const bx = Math.max(rulerPx + 4, ax0 + 6)
		const by = Math.max(rulerPx + 4, ay0 + 6)
		ctx.fillStyle = 'rgba(19, 15, 12, 0.84)'
		ctx.beginPath()
		ctx.roundRect(bx, by, bw, 18, 4)
		ctx.fill()
		ctx.fillStyle = '#e58e45'
		ctx.fillText(badge, bx + 6, by + 12.5)
		ctx.restore()
	}

	// Vector Outline / Wireframe View (Ctrl+Y) — crisp 1px vector skeletons across all visible vector layers
	if (st.outlineView) {
		const isDark =
			colorScheme === 'dark' ||
			(colorScheme === 'system' &&
				typeof window !== 'undefined' &&
				window.matchMedia('(prefers-color-scheme: dark)').matches)
		const wireStroke = isDark ? 'rgba(244, 239, 232, 0.85)' : 'rgba(32, 24, 21, 0.82)'
		const selectedLayerSet = new Set(
			normalizeSelectedIds(
				doc.layers.map((l) => l.id),
				st.selectedLayerIds,
				doc.selectedLayerId
			)
		)
		const buildLayerSceneMat = (
			layer: StudioDocument['layers'][number],
			vb: { x: number; y: number; width: number; height: number }
		): Matrix2D => {
			const absSx = Math.max(0.01, Math.abs(layer.scaleX || 1))
			const absSy = Math.max(0.01, Math.abs(layer.scaleY || 1))
			const cx = layer.x + layer.width * absSx * 0.5
			const cy = layer.y + layer.height * absSy * 0.5
			const sx = (layer.scaleX < 0 ? -1 : 1) * absSx
			const sy = (layer.scaleY < 0 ? -1 : 1) * absSy
			let m: Matrix2D = scaleMatrix(dpr, dpr)
			m = multiplyMatrix(m, translateMatrix(cam.panX, cam.panY))
			m = multiplyMatrix(m, scaleMatrix(cam.zoom, cam.zoom))
			m = multiplyMatrix(m, translateMatrix(cx, cy))
			if (layer.rotation) m = multiplyMatrix(m, rotateMatrix(layer.rotation))
			m = multiplyMatrix(m, scaleMatrix(sx, sy))
			m = multiplyMatrix(m, translateMatrix(-layer.width * 0.5, -layer.height * 0.5))
			m = multiplyMatrix(
				m,
				scaleMatrix(
					layer.width / Math.max(1e-4, vb.width),
					layer.height / Math.max(1e-4, vb.height)
				)
			)
			if (vb.x !== 0 || vb.y !== 0) m = multiplyMatrix(m, translateMatrix(-vb.x, -vb.y))
			return m
		}
		ctx.save()
		for (const layer of doc.layers) {
			if (!layer.visible) continue
			const scene = resolveLayerVectorScene(layer, doc.brandKit)
			if (!scene) continue
			const mat = buildLayerSceneMat(layer, scene.viewBox)
			const isSelLayer = selectedLayerSet.has(layer.id)
			drawVectorSceneOutline(ctx, scene, mat, {
				strokeColor: isSelLayer ? '#c4681e' : wireStroke,
				selectedStrokeColor: '#c4681e',
				lineWidth: (isSelLayer ? 1.25 : 1) * dpr
			})
		}
		ctx.restore()
		ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
	}

	// Vector Isolation Mode: soft non-isolated dim + crisp Burnished Copper highlight on selected isolated child
	if (st.vectorIsolation) {
		const isoLayer = doc.layers.find((l) => l.id === st.vectorIsolation!.layerId)
		const isoScene = isoLayer ? resolveLayerVectorScene(isoLayer, doc.brandKit) : null
		if (isoLayer && isoScene) {
			const { w: lw, h: lh, cx, cy, rad } = getLayerGeometry(isoLayer)
			ctx.save()
			ctx.fillStyle = 'rgba(19, 15, 12, 0.22)'
			ctx.beginPath()
			ctx.rect(rulerPx, rulerPx, w - rulerPx, h - rulerPx)
			// Punch out the isolated layer's frame so the isolated artwork pops clearly
			ctx.translate(cam.panX + cx * cam.zoom, cam.panY + cy * cam.zoom)
			ctx.rotate(rad)
			ctx.rect((-lw * cam.zoom) / 2, (-lh * cam.zoom) / 2, lw * cam.zoom, lh * cam.zoom)
			ctx.fill('evenodd')
			ctx.restore()

			if (st.vectorIsolation.selectedNodeIds.length > 0) {
				const absSx = Math.max(0.01, Math.abs(isoLayer.scaleX || 1))
				const absSy = Math.max(0.01, Math.abs(isoLayer.scaleY || 1))
				const lcx = isoLayer.x + isoLayer.width * absSx * 0.5
				const lcy = isoLayer.y + isoLayer.height * absSy * 0.5
				const lsx = (isoLayer.scaleX < 0 ? -1 : 1) * absSx
				const lsy = (isoLayer.scaleY < 0 ? -1 : 1) * absSy
				const vb = isoScene.viewBox
				let m: Matrix2D = scaleMatrix(dpr, dpr)
				m = multiplyMatrix(m, translateMatrix(cam.panX, cam.panY))
				m = multiplyMatrix(m, scaleMatrix(cam.zoom, cam.zoom))
				m = multiplyMatrix(m, translateMatrix(lcx, lcy))
				if (isoLayer.rotation) m = multiplyMatrix(m, rotateMatrix(isoLayer.rotation))
				m = multiplyMatrix(m, scaleMatrix(lsx, lsy))
				m = multiplyMatrix(m, translateMatrix(-isoLayer.width * 0.5, -isoLayer.height * 0.5))
				m = multiplyMatrix(
					m,
					scaleMatrix(
						isoLayer.width / Math.max(1e-4, vb.width),
						isoLayer.height / Math.max(1e-4, vb.height)
					)
				)
				if (vb.x !== 0 || vb.y !== 0) m = multiplyMatrix(m, translateMatrix(-vb.x, -vb.y))
				const selSet = new Set(st.vectorIsolation.selectedNodeIds)
				ctx.save()
				drawVectorSceneOutline(ctx, isoScene, m, {
					strokeColor: '#c4681e',
					selectedStrokeColor: '#c4681e',
					selectedNodeIds: selSet,
					onlyNodeIds: selSet,
					lineWidth: 2 * dpr
				})
				ctx.restore()
				ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
			}
		}
	}

	// Direct Pierce / Inline Tree Selected Vector Targets: crisp dual-contrast outline (only in Select mode so Shape drawing strokes stay 100% clear!)
	const validDocLayerIds = new Set(doc.layers.map((l) => l.id))
	const validVectorTargets = (st.selectedVectorTargets ?? []).filter((t) =>
		validDocLayerIds.has(t.layerId)
	)
	const hasNodeVectorTargets = Boolean(
		showExtras &&
		!st.vectorIsolation &&
		st.activeTool === 'select' &&
		validVectorTargets.some((t) => t.kind === 'node')
	)
	if (hasNodeVectorTargets) {
		const nodesByLayer = new Map<string, Set<string>>()
		const wholeLayers = new Set<string>()
		for (const ref of validVectorTargets) {
			if (ref.kind === 'node') {
				const s = nodesByLayer.get(ref.layerId) ?? new Set<string>()
				s.add(ref.nodeId)
				nodesByLayer.set(ref.layerId, s)
			} else {
				wholeLayers.add(ref.layerId)
			}
		}
		const buildTargetSceneMat = (
			layer: StudioDocument['layers'][number],
			vb: { x: number; y: number; width: number; height: number }
		): Matrix2D => {
			const absSx = Math.max(0.01, Math.abs(layer.scaleX || 1))
			const absSy = Math.max(0.01, Math.abs(layer.scaleY || 1))
			const lcx = layer.x + layer.width * absSx * 0.5
			const lcy = layer.y + layer.height * absSy * 0.5
			const lsx = (layer.scaleX < 0 ? -1 : 1) * absSx
			const lsy = (layer.scaleY < 0 ? -1 : 1) * absSy
			let m: Matrix2D = scaleMatrix(dpr, dpr)
			m = multiplyMatrix(m, translateMatrix(cam.panX, cam.panY))
			m = multiplyMatrix(m, scaleMatrix(cam.zoom, cam.zoom))
			m = multiplyMatrix(m, translateMatrix(lcx, lcy))
			if (layer.rotation) m = multiplyMatrix(m, rotateMatrix(layer.rotation))
			m = multiplyMatrix(m, scaleMatrix(lsx, lsy))
			m = multiplyMatrix(m, translateMatrix(-layer.width * 0.5, -layer.height * 0.5))
			m = multiplyMatrix(
				m,
				scaleMatrix(
					layer.width / Math.max(1e-4, vb.width),
					layer.height / Math.max(1e-4, vb.height)
				)
			)
			if (vb.x !== 0 || vb.y !== 0) m = multiplyMatrix(m, translateMatrix(-vb.x, -vb.y))
			return m
		}

		for (const [layerId, nodeSet] of nodesByLayer.entries()) {
			const grpLayer = doc.layers.find((l) => l.id === layerId)
			const grpScene = grpLayer ? resolveLayerVectorScene(grpLayer, doc.brandKit) : null
			if (!grpLayer || !grpScene) continue
			// Subtle dashed parent group frame so group boundaries remain legible without modal dimming
			const { w: lw, h: lh, cx, cy, rad } = getLayerGeometry(grpLayer)
			ctx.save()
			ctx.translate(cam.panX + cx * cam.zoom, cam.panY + cy * cam.zoom)
			ctx.rotate(rad)
			ctx.strokeStyle = 'rgba(196, 104, 30, 0.36)'
			ctx.lineWidth = 1
			ctx.setLineDash([4, 3])
			ctx.strokeRect((-lw * cam.zoom) / 2, (-lh * cam.zoom) / 2, lw * cam.zoom, lh * cam.zoom)
			ctx.restore()

			const sceneMat = buildTargetSceneMat(grpLayer, grpScene.viewBox)
			ctx.save()
			// High-contrast light halo underneath so pierced Burnished Copper shapes never camouflage their own stroke
			drawVectorSceneOutline(ctx, grpScene, sceneMat, {
				strokeColor: 'rgba(249, 246, 241, 0.88)',
				selectedStrokeColor: 'rgba(249, 246, 241, 0.88)',
				selectedNodeIds: nodeSet,
				onlyNodeIds: nodeSet,
				lineWidth: 2.5 * dpr
			})
			drawVectorSceneOutline(ctx, grpScene, sceneMat, {
				strokeColor: '#c4681e',
				selectedStrokeColor: '#c4681e',
				selectedNodeIds: nodeSet,
				onlyNodeIds: nodeSet,
				lineWidth: 1.25 * dpr
			})
			ctx.restore()
			ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
		}

		for (const layerId of wholeLayers) {
			const l = doc.layers.find((it) => it.id === layerId)
			const sc = l ? resolveLayerVectorScene(l, doc.brandKit) : null
			if (!l || !sc) continue
			const sceneMat = buildTargetSceneMat(l, sc.viewBox)
			ctx.save()
			drawVectorSceneOutline(ctx, sc, sceneMat, {
				strokeColor: 'rgba(249, 246, 241, 0.88)',
				selectedStrokeColor: 'rgba(249, 246, 241, 0.88)',
				lineWidth: 2.5 * dpr
			})
			drawVectorSceneOutline(ctx, sc, sceneMat, {
				strokeColor: '#c4681e',
				selectedStrokeColor: '#c4681e',
				lineWidth: 1.25 * dpr
			})
			ctx.restore()
			ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
		}
	}

	// Pixel grid (at >= 500% zoom in Pixel Art Mode, or >= 800% zoom on any document)
	const inPixelStudio =
		Boolean(doc.pixelArtMode) ||
		(st.workspaceMode === 'generate' && st.generateStageMode === 'pixel') ||
		st.activeTool === 'pixel-pencil'
	const showGrid =
		showExtras && (inPixelStudio && (st.pixelGridVisible ?? true) ? cam.zoom >= 5 : cam.zoom >= 8)
	if (showGrid) {
		const minPx = Math.max(0, Math.floor((rulerPx - cam.panX) / cam.zoom))
		const maxPx = Math.min(doc.width, Math.ceil((w - cam.panX) / cam.zoom))
		const minPy = Math.max(0, Math.floor((rulerPx - cam.panY) / cam.zoom))
		const maxPy = Math.min(doc.height, Math.ceil((h - cam.panY) / cam.zoom))
		if (maxPx - minPx <= 420 && maxPy - minPy <= 420) {
			ctx.save()
			ctx.strokeStyle = inPixelStudio ? 'rgba(138, 122, 108, 0.28)' : 'rgba(128, 118, 108, 0.22)'
			ctx.lineWidth = 1
			ctx.beginPath()
			const topY = Math.max(rulerPx, cam.panY + minPy * cam.zoom)
			const botY = Math.min(h, cam.panY + maxPy * cam.zoom)
			const leftX = Math.max(rulerPx, cam.panX + minPx * cam.zoom)
			const rightX = Math.min(w, cam.panX + maxPx * cam.zoom)
			for (let px = minPx; px <= maxPx; px++) {
				const sxLine = Math.round(cam.panX + px * cam.zoom) + 0.5
				if (sxLine < rulerPx || sxLine > w) continue
				ctx.moveTo(sxLine, topY)
				ctx.lineTo(sxLine, botY)
			}
			for (let py = minPy; py <= maxPy; py++) {
				const syLine = Math.round(cam.panY + py * cam.zoom) + 0.5
				if (syLine < rulerPx || syLine > h) continue
				ctx.moveTo(leftX, syLine)
				ctx.lineTo(rightX, syLine)
			}
			ctx.stroke()
			ctx.restore()
		}
	}

	// Sprite Strip Frame Dividers, Foot Anchors & Frame-Aware Mirror-X Axis
	if (inPixelStudio && (st.pixelGridVisible ?? true)) {
		const selSprite = doc.layers.find((l) => l.id === doc.selectedLayerId)
		const pSpec = selSprite?.pixelSpec
		const pCols = pSpec?.params.cols ?? 1
		const pRows = pSpec?.params.rows ?? 1
		if (selSprite && pSpec && (pCols > 1 || pRows > 1)) {
			const { w: lw, h: lh } = getLayerGeometry(selSprite)
			const lx0 = cam.panX + selSprite.x * cam.zoom
			const ly0 = cam.panY + selSprite.y * cam.zoom
			const sw = lw * cam.zoom
			const sh = lh * cam.zoom
			ctx.save()
			ctx.strokeStyle = 'rgba(196, 104, 30, 0.72)'
			ctx.lineWidth = 1.2
			ctx.setLineDash([4, 3])
			ctx.beginPath()
			for (let c = 1; c < pCols; c++) {
				const fx = Math.round(lx0 + (sw * c) / pCols) + 0.5
				ctx.moveTo(fx, ly0)
				ctx.lineTo(fx, ly0 + sh)
			}
			for (let r = 1; r < pRows; r++) {
				const fy = Math.round(ly0 + (sh * r) / pRows) + 0.5
				ctx.moveTo(lx0, fy)
				ctx.lineTo(lx0 + sw, fy)
			}
			ctx.stroke()
			ctx.setLineDash([])
			if (pSpec.anchorX !== undefined && pSpec.anchorY !== undefined && cam.zoom >= 4) {
				const cellW = sw / pCols
				const cellH = sh / pRows
				const axNorm = pSpec.anchorX / Math.max(1, pSpec.frameW)
				const ayNorm = pSpec.anchorY / Math.max(1, pSpec.frameH)
				ctx.strokeStyle = 'rgba(229, 142, 69, 0.85)'
				ctx.lineWidth = 1
				for (let r = 0; r < pRows; r++) {
					for (let c = 0; c < pCols; c++) {
						const acx = lx0 + c * cellW + axNorm * cellW
						const acy = ly0 + r * cellH + ayNorm * cellH
						ctx.beginPath()
						ctx.moveTo(acx - 3.5, acy)
						ctx.lineTo(acx + 3.5, acy)
						ctx.moveTo(acx, acy - 3.5)
						ctx.lineTo(acx, acy + 3.5)
						ctx.stroke()
					}
				}
			}
			ctx.restore()
		}

		if (st.pixelMirrorX) {
			ctx.save()
			ctx.strokeStyle = 'rgba(196, 104, 30, 0.75)'
			ctx.lineWidth = 1.25
			ctx.setLineDash([5, 3])
			ctx.beginPath()
			if (selSprite && pSpec && pCols > 1) {
				const { w: lw, h: lh } = getLayerGeometry(selSprite)
				const lx0 = cam.panX + selSprite.x * cam.zoom
				const ly0 = cam.panY + selSprite.y * cam.zoom
				const cellW = (lw * cam.zoom) / pCols
				for (let c = 0; c < pCols; c++) {
					const mx = Math.round(lx0 + (c + 0.5) * cellW) + 0.5
					ctx.moveTo(mx, ly0)
					ctx.lineTo(mx, ly0 + lh * cam.zoom)
				}
			} else {
				const mx = Math.round(cam.panX + doc.width * 0.5 * cam.zoom) + 0.5
				ctx.moveTo(mx, cam.panY)
				ctx.lineTo(mx, cam.panY + doc.height * cam.zoom)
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
	if (showGuides && guidesToDraw.length > 0) {
		ctx.save()
		ctx.strokeStyle = 'rgba(196, 104, 30, 0.85)'
		ctx.lineWidth = 1
		for (const g of guidesToDraw) {
			if (g.axis === 'x') {
				const gx = cam.panX + g.pos * cam.zoom
				if (gx >= rulerPx && gx <= w) {
					ctx.beginPath()
					ctx.moveTo(gx, rulerPx)
					ctx.lineTo(gx, h)
					ctx.stroke()
				}
			} else {
				const gy = cam.panY + g.pos * cam.zoom
				if (gy >= rulerPx && gy <= h) {
					ctx.beginPath()
					ctx.moveTo(rulerPx, gy)
					ctx.lineTo(w, gy)
					ctx.stroke()
				}
			}
		}
		ctx.restore()
	}

	// Smart snap alignment guides (artboard, ruler guides, and sibling layer edges/centers)
	if (showExtras && d.smartGuides.length > 0) {
		ctx.save()
		ctx.strokeStyle = '#c4681e'
		ctx.lineWidth = 1
		for (const g of d.smartGuides) {
			if (g.kind === 'layer') {
				ctx.setLineDash([])
			} else {
				ctx.setLineDash([4, 4])
			}
			if (g.axis === 'x') {
				const sx = Math.round(cam.panX + g.pos * cam.zoom) + 0.5
				const sy0 = Math.max(RULER_PX, cam.panY + g.start * cam.zoom)
				const sy1 = Math.min(h, cam.panY + g.end * cam.zoom)
				ctx.beginPath()
				ctx.moveTo(sx, sy0)
				ctx.lineTo(sx, sy1)
				ctx.stroke()
				if (g.kind === 'layer') {
					ctx.setLineDash([])
					for (const ty of [sy0, sy1]) {
						ctx.beginPath()
						ctx.moveTo(sx - 3, ty - 3)
						ctx.lineTo(sx + 3, ty + 3)
						ctx.moveTo(sx + 3, ty - 3)
						ctx.lineTo(sx - 3, ty + 3)
						ctx.stroke()
					}
				}
			} else {
				const sy = Math.round(cam.panY + g.pos * cam.zoom) + 0.5
				const sx0 = Math.max(RULER_PX, cam.panX + g.start * cam.zoom)
				const sx1 = Math.min(w, cam.panX + g.end * cam.zoom)
				ctx.beginPath()
				ctx.moveTo(sx0, sy)
				ctx.lineTo(sx1, sy)
				ctx.stroke()
				if (g.kind === 'layer') {
					ctx.setLineDash([])
					for (const tx of [sx0, sx1]) {
						ctx.beginPath()
						ctx.moveTo(tx - 3, sy - 3)
						ctx.lineTo(tx + 3, sy + 3)
						ctx.moveTo(tx + 3, sy - 3)
						ctx.lineTo(tx - 3, sy + 3)
						ctx.stroke()
					}
				}
			}
		}
		ctx.restore()
	} else if (d.snapX !== null || d.snapY !== null) {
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

	// Smart equal-spacing distance bars + Burnished Copper px pills
	if (d.spacingGuides.length > 0) {
		ctx.save()
		ctx.font = '600 9.5px "Source Code Pro", monospace'
		ctx.textAlign = 'center'
		ctx.textBaseline = 'middle'
		for (const sg of d.spacingGuides) {
			ctx.strokeStyle = '#c4681e'
			ctx.lineWidth = 1
			const label = `${sg.gapPx}px`
			const pillW = Math.max(28, ctx.measureText(label).width + 8)
			const pillH = 15

			if (sg.axis === 'x') {
				const sx0 = cam.panX + sg.start * cam.zoom
				const sx1 = cam.panX + sg.end * cam.zoom
				const sy = Math.round(cam.panY + sg.crossPos * cam.zoom) + 0.5
				const mx = (sx0 + sx1) * 0.5
				ctx.beginPath()
				ctx.moveTo(sx0, sy)
				ctx.lineTo(sx1, sy)
				ctx.moveTo(sx0, sy - 4)
				ctx.lineTo(sx0, sy + 4)
				ctx.moveTo(sx1, sy - 4)
				ctx.lineTo(sx1, sy + 4)
				ctx.stroke()

				ctx.fillStyle = '#c4681e'
				ctx.beginPath()
				ctx.roundRect(mx - pillW * 0.5, sy - pillH * 0.5, pillW, pillH, 3)
				ctx.fill()
				ctx.fillStyle = '#f9f6f1'
				ctx.fillText(label, mx, sy + 0.5)
			} else {
				const sy0 = cam.panY + sg.start * cam.zoom
				const sy1 = cam.panY + sg.end * cam.zoom
				const sx = Math.round(cam.panX + sg.crossPos * cam.zoom) + 0.5
				const my = (sy0 + sy1) * 0.5
				ctx.beginPath()
				ctx.moveTo(sx, sy0)
				ctx.lineTo(sx, sy1)
				ctx.moveTo(sx - 4, sy0)
				ctx.lineTo(sx + 4, sy0)
				ctx.moveTo(sx - 4, sy1)
				ctx.lineTo(sx + 4, sy1)
				ctx.stroke()

				ctx.fillStyle = '#c4681e'
				ctx.beginPath()
				ctx.roundRect(sx - pillW * 0.5, my - pillH * 0.5, pillW, pillH, 3)
				ctx.fill()
				ctx.fillStyle = '#f9f6f1'
				ctx.fillText(label, sx, my + 0.5)
			}
		}
		ctx.restore()
	}

	// Interactive 1/2/3-Point Perspective Grid (Phase 5B)
	if (showExtras && doc.perspectiveGrid?.visible) {
		drawPerspectiveGridOverlay(ctx, doc, st.activeTool, cam, w, d.hoverPerspectiveHandle)
	}

	// Hover highlight over unselected layer (progressive discovery — hidden during Vector Isolation)
	if (
		showExtras &&
		!st.vectorIsolation &&
		st.activeTool === 'select' &&
		!isDragging &&
		d.hoverLayer &&
		d.hoverLayer.id !== doc.selectedLayerId
	) {
		const hl = d.hoverLayer
		const frame = getLayerContentFrame(hl)
		if (frame) {
			const { w: lw, h: lh, cx, cy, rad } = frame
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
	}

	// Selected layer(s) bounding box + 8 resize handles + rotation knob (single) or group box (multi)
	const selIds = normalizeSelectedIds(
		doc.layers.map((l) => l.id),
		st.selectedLayerIds,
		doc.selectedLayerId
	)
	if (showExtras && !hasNodeVectorTargets && st.activeTool === 'select' && selIds.length === 1) {
		const selLayer = doc.layers.find((l) => l.id === selIds[0])
		const frame = selLayer ? getLayerContentFrame(selLayer) : null
		if (selLayer && frame) {
			const { w: lw, h: lh, cx, cy, rad } = frame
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
	} else if (
		showExtras &&
		!hasNodeVectorTargets &&
		st.activeTool === 'select' &&
		selIds.length > 1
	) {
		let gMinX = Infinity
		let gMinY = Infinity
		let gMaxX = -Infinity
		let gMaxY = -Infinity
		for (const id of selIds) {
			const sl = doc.layers.find((l) => l.id === id)
			if (!sl) continue
			const frame = getLayerContentFrame(sl)
			const aabb = getLayerContentArtboardAabb(sl)
			if (!frame || !aabb) continue
			const { w: lw, h: lh, cx, cy, rad } = frame
			gMinX = Math.min(gMinX, aabb.x)
			gMinY = Math.min(gMinY, aabb.y)
			gMaxX = Math.max(gMaxX, aabb.x + aabb.width)
			gMaxY = Math.max(gMaxY, aabb.y + aabb.height)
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

	// Marquee selection rectangle (Select tool layer-box)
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

	// Zoom tool marquee rectangle (click zooms at cursor; drag fits the selected region)
	if (d.zoomBox) {
		const zx0 = cam.panX + Math.min(d.zoomBox.x0, d.zoomBox.x1) * cam.zoom
		const zy0 = cam.panY + Math.min(d.zoomBox.y0, d.zoomBox.y1) * cam.zoom
		const zw = Math.abs(d.zoomBox.x1 - d.zoomBox.x0) * cam.zoom
		const zh = Math.abs(d.zoomBox.y1 - d.zoomBox.y0) * cam.zoom
		ctx.save()
		ctx.fillStyle = 'rgba(196, 104, 30, 0.1)'
		ctx.fillRect(zx0, zy0, zw, zh)
		ctx.strokeStyle = '#c4681e'
		ctx.lineWidth = 1.25
		ctx.setLineDash([5, 3])
		ctx.strokeRect(zx0, zy0, zw, zh)
		ctx.restore()
	}

	// Live Smart Object Hover Preview (translucent Burnished Copper glow)
	if (
		d.smartHoverSelection &&
		d.smartHoverSelection.width > 0 &&
		d.smartHoverSelection.height > 0
	) {
		const mapArt = (ax: number, ay: number) => ({
			x: cam.panX + ax * cam.zoom,
			y: cam.panY + ay * cam.zoom
		})
		ctx.save()
		ctx.fillStyle = 'rgba(196, 104, 30, 0.22)'
		ctx.strokeStyle = '#e58e45'
		ctx.lineWidth = 1.5
		traceCanvasSelectionPath(ctx, d.smartHoverSelection, mapArt)
		ctx.fill('evenodd')
		ctx.stroke()
		ctx.restore()
	}

	// Live Smart Object Box Drag Preview
	if (d.smartObjectBox) {
		const bx0 = cam.panX + Math.min(d.smartObjectBox.x0, d.smartObjectBox.x1) * cam.zoom
		const by0 = cam.panY + Math.min(d.smartObjectBox.y0, d.smartObjectBox.y1) * cam.zoom
		const bw = Math.abs(d.smartObjectBox.x1 - d.smartObjectBox.x0) * cam.zoom
		const bh = Math.abs(d.smartObjectBox.y1 - d.smartObjectBox.y0) * cam.zoom
		ctx.save()
		ctx.fillStyle = 'rgba(196, 104, 30, 0.14)'
		ctx.fillRect(bx0, by0, bw, bh)
		ctx.strokeStyle = '#c4681e'
		ctx.lineWidth = 1.5
		ctx.setLineDash([5, 3])
		ctx.strokeRect(bx0, by0, bw, bh)
		ctx.restore()
	}

	// Active Smart Object +/- Prompt Pins (with pulsing halo while local model encodes)
	if (
		(st.activeTool === 'marquee' || st.activeTool === 'smart-select') &&
		st.marqueeShape === 'smart-object' &&
		st.smartObjectPins.length > 0
	) {
		ctx.save()
		const pulsePhase = st.smartSelectBusy ? (performance.now() % 1100) / 1100 : 0
		for (const pin of st.smartObjectPins) {
			const px = cam.panX + pin.x * cam.zoom
			const py = cam.panY + pin.y * cam.zoom
			const isPos = pin.label === 1
			if (st.smartSelectBusy) {
				const haloR = 7 + pulsePhase * 15
				ctx.beginPath()
				ctx.arc(px, py, haloR, 0, Math.PI * 2)
				ctx.strokeStyle = isPos
					? `rgba(196, 104, 30, ${(1 - pulsePhase) * 0.85})`
					: `rgba(180, 35, 24, ${(1 - pulsePhase) * 0.85})`
				ctx.lineWidth = 2
				ctx.stroke()
			}
			ctx.beginPath()
			ctx.arc(px, py, 6, 0, Math.PI * 2)
			ctx.fillStyle = isPos ? '#c4681e' : '#b42318'
			ctx.fill()
			ctx.strokeStyle = '#ffffff'
			ctx.lineWidth = 1.6
			ctx.stroke()
			ctx.beginPath()
			ctx.moveTo(px - 3, py)
			ctx.lineTo(px + 3, py)
			if (isPos) {
				ctx.moveTo(px, py - 3)
				ctx.lineTo(px, py + 3)
			}
			ctx.strokeStyle = '#ffffff'
			ctx.lineWidth = 1.4
			ctx.stroke()
		}
		ctx.restore()
	}

	// Live Quick Select Smart Brush Stroke Trail
	if (d.smartBrushPts && d.smartBrushPts.length > 0) {
		ctx.save()
		ctx.lineCap = 'round'
		ctx.lineJoin = 'round'
		ctx.lineWidth = Math.max(4, st.smartBrushSize * cam.zoom)
		ctx.strokeStyle = 'rgba(196, 104, 30, 0.28)'
		ctx.beginPath()
		const p0 = d.smartBrushPts[0]!
		ctx.moveTo(cam.panX + p0.x * cam.zoom, cam.panY + p0.y * cam.zoom)
		for (let i = 1; i < d.smartBrushPts.length; i++) {
			const p = d.smartBrushPts[i]!
			ctx.lineTo(cam.panX + p.x * cam.zoom, cam.panY + p.y * cam.zoom)
		}
		ctx.stroke()
		ctx.restore()
	}

	// In-progress Polygonal Lasso draft (placed segments + live rubber-band preview + close ring)
	if (d.polyDraft && d.polyDraft.points.length > 0) {
		const pts = d.polyDraft.points
		const firstS = {
			x: cam.panX + pts[0]!.x * cam.zoom,
			y: cam.panY + pts[0]!.y * cam.zoom
		}
		const lastPt = pts[pts.length - 1]!
		const lastS = {
			x: cam.panX + lastPt.x * cam.zoom,
			y: cam.panY + lastPt.y * cam.zoom
		}
		const targetS = d.polyDraft.nearStart
			? firstS
			: {
					x: cam.panX + d.polyDraft.cursor.x * cam.zoom,
					y: cam.panY + d.polyDraft.cursor.y * cam.zoom
				}

		ctx.save()
		ctx.lineJoin = 'round'
		ctx.lineCap = 'round'

		if (pts.length >= 2) {
			const tracePoly = () => {
				ctx.beginPath()
				ctx.moveTo(firstS.x, firstS.y)
				for (let i = 1; i < pts.length; i++) {
					ctx.lineTo(cam.panX + pts[i]!.x * cam.zoom, cam.panY + pts[i]!.y * cam.zoom)
				}
			}
			ctx.strokeStyle = 'rgba(0, 0, 0, 0.85)'
			ctx.lineWidth = 1.5
			ctx.setLineDash([])
			tracePoly()
			ctx.stroke()

			ctx.strokeStyle = '#ffffff'
			ctx.lineWidth = 1
			ctx.setLineDash([5, 4])
			tracePoly()
			ctx.stroke()
		}

		// Live rubber-band preview segment
		ctx.beginPath()
		ctx.moveTo(lastS.x, lastS.y)
		ctx.lineTo(targetS.x, targetS.y)
		ctx.strokeStyle = 'rgba(0, 0, 0, 0.7)'
		ctx.lineWidth = 2
		ctx.setLineDash([])
		ctx.stroke()
		ctx.strokeStyle = '#c4681e'
		ctx.lineWidth = 1.25
		ctx.setLineDash([4, 3])
		ctx.stroke()

		// Sparse vertex handles (avoid visual clutter on hybrid freehand spans)
		ctx.setLineDash([])
		let prevDotX = -Infinity
		let prevDotY = -Infinity
		for (let i = 0; i < pts.length; i++) {
			const sx = cam.panX + pts[i]!.x * cam.zoom
			const sy = cam.panY + pts[i]!.y * cam.zoom
			if (i > 0 && i < pts.length - 1 && Math.hypot(sx - prevDotX, sy - prevDotY) < 12) continue
			prevDotX = sx
			prevDotY = sy
			ctx.beginPath()
			ctx.arc(sx, sy, i === 0 ? 3.5 : 2.5, 0, Math.PI * 2)
			ctx.fillStyle = i === 0 ? '#c4681e' : '#ffffff'
			ctx.fill()
			ctx.strokeStyle = i === 0 ? '#ffffff' : '#c4681e'
			ctx.lineWidth = 1.25
			ctx.stroke()
		}

		// Close-loop target indicator around vertex 0
		if (d.polyDraft.nearStart && pts.length >= 3) {
			ctx.beginPath()
			ctx.arc(firstS.x, firstS.y, 7.5, 0, Math.PI * 2)
			ctx.fillStyle = 'rgba(196, 104, 30, 0.22)'
			ctx.fill()
			ctx.strokeStyle = '#c4681e'
			ctx.lineWidth = 1.5
			ctx.stroke()
		}

		ctx.restore()
	}

	// 3D Light Gizmos
	if (showExtras && st.activeTool !== 'crop' && isLightsVisible(st, doc)) {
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

			const lightLabel = `${light.name} · Z:${light.z.toFixed(2)}`
			ctx.font = '600 10px "Source Code Pro", monospace'
			const lw = ctx.measureText(lightLabel).width + 10
			ctx.fillStyle = 'rgba(19, 15, 12, 0.82)'
			ctx.beginPath()
			ctx.roundRect(gx + 14, gy - 8, lw, 16, 4)
			ctx.fill()
			ctx.fillStyle = '#f9f6f1'
			ctx.fillText(lightLabel, gx + 19, gy + 3.5)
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
		ctx.strokeStyle = '#c4681e'
		ctx.lineWidth = d.hoverWipe ? 3 : 2
		ctx.beginPath()
		ctx.moveTo(wx, topY)
		ctx.lineTo(wx, botY)
		ctx.stroke()
		ctx.fillStyle = '#c4681e'
		ctx.beginPath()
		ctx.arc(wx, (topY + botY) * 0.5, 9, 0, Math.PI * 2)
		ctx.fill()
		ctx.strokeStyle = '#f9f6f1'
		ctx.lineWidth = 1.4
		ctx.stroke()
		const leftTag = st.wipeMode === 'history' ? 'PREV' : 'RAW'
		const rightTag = st.wipeMode === 'history' ? 'NOW' : 'LIT'
		ctx.font = '700 9.5px "Source Code Pro", monospace'
		const ltw = ctx.measureText(leftTag).width + 10
		const rtw = ctx.measureText(rightTag).width + 10
		ctx.fillStyle = 'rgba(19, 15, 12, 0.84)'
		ctx.beginPath()
		ctx.roundRect(wx - ltw - 6, topY + 7, ltw, 16, 4)
		ctx.roundRect(wx + 6, topY + 7, rtw, 16, 4)
		ctx.fill()
		ctx.fillStyle = '#f9f6f1'
		ctx.fillText(leftTag, wx - ltw - 1, topY + 18.5)
		ctx.fillText(rightTag, wx + 11, topY + 18.5)
		ctx.restore()
	}

	// Symmetry guide axes for Brush & Eraser tools
	if (
		showExtras &&
		(st.activeTool === 'paint' || st.activeTool === 'eraser') &&
		st.symmetryMode !== 'none'
	) {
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

	// Live interactive Gradient drag vector & radial preview ring
	if (d.draftGradient) {
		const sx0 = cam.panX + d.draftGradient.x0 * cam.zoom
		const sy0 = cam.panY + d.draftGradient.y0 * cam.zoom
		const sx1 = cam.panX + d.draftGradient.x1 * cam.zoom
		const sy1 = cam.panY + d.draftGradient.y1 * cam.zoom
		ctx.save()
		if (d.draftGradient.kind === 'radial') {
			const radPx = Math.hypot(sx1 - sx0, sy1 - sy0)
			ctx.strokeStyle = 'rgba(196, 104, 30, 0.55)'
			ctx.lineWidth = 1.2
			ctx.setLineDash([4, 4])
			ctx.beginPath()
			ctx.arc(sx0, sy0, radPx, 0, Math.PI * 2)
			ctx.stroke()
			ctx.setLineDash([])
		}
		// High-contrast backing + Burnished Copper line
		ctx.strokeStyle = 'rgba(19, 15, 12, 0.72)'
		ctx.lineWidth = 3
		ctx.beginPath()
		ctx.moveTo(sx0, sy0)
		ctx.lineTo(sx1, sy1)
		ctx.stroke()
		ctx.strokeStyle = '#c4681e'
		ctx.lineWidth = 1.5
		ctx.beginPath()
		ctx.moveTo(sx0, sy0)
		ctx.lineTo(sx1, sy1)
		ctx.stroke()
		// Start circle
		ctx.fillStyle = '#c4681e'
		ctx.strokeStyle = '#f9f6f1'
		ctx.lineWidth = 1.6
		ctx.beginPath()
		ctx.arc(sx0, sy0, 5, 0, Math.PI * 2)
		ctx.fill()
		ctx.stroke()
		// End diamond
		ctx.save()
		ctx.translate(sx1, sy1)
		ctx.rotate(Math.PI / 4)
		ctx.fillStyle = '#f9f6f1'
		ctx.strokeStyle = '#c4681e'
		ctx.lineWidth = 1.6
		ctx.fillRect(-4, -4, 8, 8)
		ctx.strokeRect(-4, -4, 8, 8)
		ctx.restore()
		ctx.restore()
	}

	// Live vector shape drag-creation preview (projects live onto active Perspective Grid plane!)
	if (d.draftShape) {
		const drewPersp =
			doc.perspectiveGrid?.visible && doc.perspectiveGrid.activePlane !== 'none'
				? drawPerspectiveDraftQuad(
						ctx,
						doc.perspectiveGrid,
						d.draftShape.x0,
						d.draftShape.y0,
						d.draftShape.x1,
						d.draftShape.y1,
						cam
					)
				: false
		if (!drewPersp) {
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
	}

	// Live Vector Graph frame drag-creation preview (Phase 5B)
	if (d.draftGraphFrame) {
		const gx0 = cam.panX + Math.min(d.draftGraphFrame.x0, d.draftGraphFrame.x1) * cam.zoom
		const gy0 = cam.panY + Math.min(d.draftGraphFrame.y0, d.draftGraphFrame.y1) * cam.zoom
		const gw = Math.abs(d.draftGraphFrame.x1 - d.draftGraphFrame.x0) * cam.zoom
		const gh = Math.abs(d.draftGraphFrame.y1 - d.draftGraphFrame.y0) * cam.zoom
		ctx.save()
		ctx.fillStyle = 'rgba(196, 104, 30, 0.08)'
		ctx.strokeStyle = '#c4681e'
		ctx.lineWidth = 1.6
		ctx.setLineDash([6, 3])
		ctx.fillRect(gx0, gy0, gw, gh)
		ctx.strokeRect(gx0, gy0, gw, gh)
		ctx.setLineDash([])
		if (gw > 70 && gh > 50) {
			ctx.fillStyle = 'rgba(196, 104, 30, 0.28)'
			const bw = Math.min(18, gw * 0.12)
			const base = gy0 + gh - 14
			ctx.fillRect(gx0 + gw * 0.25, base - gh * 0.28, bw, gh * 0.28)
			ctx.fillRect(gx0 + gw * 0.44, base - gh * 0.48, bw, gh * 0.48)
			ctx.fillRect(gx0 + gw * 0.63, base - gh * 0.36, bw, gh * 0.36)
		}
		ctx.restore()
	}

	// Keep Path-only (Tracé) wireframes subtly visible whenever selected outside Pen/Direct Select
	if (showExtras && st.activeTool !== 'direct-select' && st.activeTool !== 'pen') {
		const selPathLayer = doc.layers.find((l) => l.id === doc.selectedLayerId)
		const sp = selPathLayer?.shapeSpec
		const isPathOnly = Boolean(
			selPathLayer &&
			selPathLayer.visible &&
			sp &&
			sp.kind === 'path' &&
			sp.path &&
			((sp.fillOpacity ?? 1) <= 0.001 || sp.fillColor === 'none') &&
			sp.strokeWidth <= 0
		)
		if (isPathOnly && selPathLayer && sp?.path) {
			const mapLocal = (lx: number, ly: number) => {
				const art = layerPxToArt(selPathLayer, lx, ly)
				return { sx: cam.panX + art.ax * cam.zoom, sy: cam.panY + art.ay * cam.zoom }
			}
			ctx.save()
			ctx.strokeStyle = 'rgba(196, 104, 30, 0.85)'
			ctx.lineWidth = 1.25
			ctx.setLineDash([5, 3])
			for (const sub of sp.path.subPaths) {
				if (sub.nodes.length < 2) continue
				ctx.beginPath()
				const p0 = mapLocal(sub.nodes[0]!.x, sub.nodes[0]!.y)
				ctx.moveTo(p0.sx, p0.sy)
				const segCount = sub.closed ? sub.nodes.length : sub.nodes.length - 1
				for (let i = 0; i < segCount; i++) {
					const a = sub.nodes[i]!
					const b = sub.nodes[(i + 1) % sub.nodes.length]!
					const pb = mapLocal(b.x, b.y)
					if (isCurvedSegment(a, b)) {
						const c1 = mapLocal(a.x + a.outX, a.y + a.outY)
						const c2 = mapLocal(b.x + b.inX, b.y + b.inY)
						ctx.bezierCurveTo(c1.sx, c1.sy, c2.sx, c2.sy, pb.sx, pb.sy)
					} else {
						ctx.lineTo(pb.sx, pb.sy)
					}
				}
				if (sub.closed) ctx.closePath()
				ctx.stroke()
			}
			ctx.restore()
		}
	}

	// Interactive Shape Builder (Shift+M) live planar cell hover, merge/erase preview & drag trail
	if (st.activeTool === 'shape-builder' || (st.activeTool === 'select' && st.shapeBuilderActive)) {
		const session = resolveShapeBuilderSession(
			doc,
			st.selectedLayerIds,
			st.selectedVectorTargets ?? [],
			d
		)
		if (session) {
			const dragSet = new Set(d.shapeBuilderDragCellIds)
			const eraseMode = d.shapeBuilderEraseMode
			ctx.save()
			ctx.translate(cam.panX, cam.panY)
			ctx.scale(cam.zoom, cam.zoom)
			for (const cell of session.arr.cells) {
				const p2d = arrangementCellToPath2D(cell)
				const isActive = dragSet.has(cell.id) || d.shapeBuilderHoverCellId === cell.id
				if (isActive) {
					ctx.fillStyle = eraseMode ? 'rgba(220, 38, 38, 0.28)' : 'rgba(196, 104, 30, 0.30)'
					ctx.fill(p2d, 'evenodd')
					ctx.strokeStyle = eraseMode ? '#dc2626' : '#c4681e'
					ctx.lineWidth = 2 / Math.max(0.25, cam.zoom)
					ctx.stroke(p2d)
				} else {
					ctx.strokeStyle = 'rgba(196, 104, 30, 0.42)'
					ctx.lineWidth = 1 / Math.max(0.25, cam.zoom)
					ctx.setLineDash([4 / Math.max(0.25, cam.zoom), 3 / Math.max(0.25, cam.zoom)])
					ctx.stroke(p2d)
					ctx.setLineDash([])
				}
			}
			if (d.shapeBuilderTrail.length >= 2) {
				ctx.beginPath()
				ctx.moveTo(d.shapeBuilderTrail[0]!.x, d.shapeBuilderTrail[0]!.y)
				for (let i = 1; i < d.shapeBuilderTrail.length; i++) {
					ctx.lineTo(d.shapeBuilderTrail[i]!.x, d.shapeBuilderTrail[i]!.y)
				}
				ctx.strokeStyle = eraseMode ? '#dc2626' : '#c4681e'
				ctx.lineWidth = 2.4 / Math.max(0.25, cam.zoom)
				ctx.lineCap = 'round'
				ctx.lineJoin = 'round'
				ctx.stroke()
			}
			ctx.restore()
		}
	}

	// Phase 4 / M1: On-Canvas Vector Gradient Annotator, Freeform Gradient, Gradient Mesh & Live Paint
	if (st.activeTool === 'fill' || st.activeTool === 'mesh' || st.activeTool === 'live-paint') {
		if (st.activeTool === 'live-paint' || (st.livePaintActive && st.fillToolMode === 'bucket')) {
			const lpArr = resolveLivePaintSession(doc, st.selectedLayerIds, st.livePaintGapPx ?? 6, d)
			if (lpArr) {
				drawLivePaintOverlay(ctx, lpArr, d.livePaintHoverFaceId, cam, st.brushColor)
			}
		} else {
			const editFillTarget = resolveActiveEditableVectorTarget(
				doc,
				st.selectedVectorTargets ?? [],
				st.vectorIsolation ?? null
			)
			if (editFillTarget && !editFillTarget.layer.locked) {
				const fillLayer = editFillTarget.layer
				const lToA = editFillTarget.localToArt
				if ((st.activeTool === 'mesh' || st.vectorMeshMode) && editFillTarget.mesh) {
					drawGradientMeshAnnotator(
						ctx,
						fillLayer,
						editFillTarget.mesh,
						cam,
						st.selectedMeshVertexId ?? null,
						lToA
					)
				} else if (st.activeTool === 'fill' && st.fillToolMode !== 'bucket') {
					const paint = editFillTarget.appearance.fills[0]?.paint ?? null
					const bounds = getEditableTargetLocalBounds(editFillTarget)
					if (paint?.kind === 'freeform-gradient') {
						drawFreeformAnnotator(
							ctx,
							fillLayer,
							paint,
							bounds,
							cam,
							st.selectedFreeformStopId ?? null,
							lToA
						)
					} else if (
						paint &&
						(paint.kind === 'linear-gradient' ||
							paint.kind === 'radial-gradient' ||
							paint.kind === 'conic-gradient')
					) {
						drawVectorGradientAnnotator(
							ctx,
							fillLayer,
							paint,
							bounds,
							cam,
							st.selectedGradientStopIndex ?? null,
							lToA
						)
					}
				}
			}
		}
	}

	// Phase 4 / M1: Editable Blend Spine (Direct Select OR Blend Tool) + Click A -> Click B Pick Overlay
	if (st.activeTool === 'direct-select' || st.activeTool === 'blend') {
		const blendSel = doc.layers.find((l) => l.id === doc.selectedLayerId)
		if (blendSel?.vectorScene?.root.blendSpec && !blendSel.locked) {
			drawBlendSpineOverlay(ctx, blendSel, cam, st.selectedNodeIds)
		}
		if (st.activeTool === 'blend' && st.blendPickFirstLayerId) {
			const first = doc.layers.find((l) => l.id === st.blendPickFirstLayerId)
			if (first) {
				const hov = d.blendHoverLayerId
					? (doc.layers.find((l) => l.id === d.blendHoverLayerId) ?? null)
					: null
				drawBlendPickOverlay(ctx, first, hov, pointerArt, cam)
			}
		}
	}

	// M1: Non-Destructive Intertwine Crossings & Lasso Overlay
	if (st.activeTool === 'intertwine') {
		const iwSel = doc.layers.find((l) => l.id === doc.selectedLayerId)
		if (iwSel?.vectorScene && iwSel.vectorScene.root.children.length >= 2 && !iwSel.locked) {
			drawIntertwineOverlay(ctx, iwSel, cam, d.intertwineHoverCrossingId, d.intertwineLassoPts)
		}
	}

	// M1 Editorial: Bleed, Slug, Mirrored Margins, Columns & Baseline Grid (Zero-Purple; hidden in Alt+W Print Preview)
	drawEditorialPageGuidesOverlay(ctx, doc, cam, {
		showGuides,
		printPreviewMode: printPreview,
		editingMasterPageId: st.editingMasterPageId
	})

	// M2 Editorial: Story Threading Ports/Links, IME Caret/Selection, Picture Frame Donut & Text Wrap Contour
	drawEditorialM2Overlay(ctx, doc, cam, {
		printPreviewMode: printPreview,
		showExtras,
		selectedLayerId: doc.selectedLayerId,
		hoverLayerId: d.hoverLayer?.id ?? null,
		editingStoryState: st.editingStoryState ?? null,
		threadingStoryState: st.threadingStoryState ?? null,
		editingPictureFrameLayerId: st.editingPictureFrameLayerId ?? null,
		draftStoryFrameBox: d.draftStoryFrameBox ?? null,
		hoverTableDivider: d.hoverTableDivider ?? null,
		pointerArt
	})

	// M2: Multi-Artboard Desk Headers & Active Artboard Resize Handles (editorial mode uses crisp outer-aligned P01/A badges unless Artboard tool is active)
	if (
		!printPreview &&
		!st.editingMasterPageId &&
		(!isEditorialDocument(doc) || st.activeTool === 'artboard')
	) {
		drawArtboardsOverlay(ctx, doc, st.activeTool, d.draftArtboardRect, cam)
	}

	// M2: Universal Touch Type Per-Glyph Overlay (Shift+T) + Path Text Curve Guide
	{
		const tSel = doc.layers.find((l) => l.id === doc.selectedLayerId)
		if (tSel && tSel.kind === 'text' && tSel.textStyle && !tSel.locked) {
			if (st.activeTool === 'touch-type') {
				drawTouchTypeOverlay(ctx, tSel, st.selectedGlyphIndex ?? null, cam)
			} else if (st.activeTool === 'text' && tSel.textStyle.textMode === 'path') {
				drawTouchTypeOverlay(ctx, tSel, null, cam)
			}
		}
	}

	// M2: 6-Mode Symbol Sprayer Brush Circle (Shift+S)
	if (st.activeTool === 'symbol-sprayer' && pointerArt) {
		drawSymbolSprayerOverlay(
			ctx,
			pointerArt,
			st.symbolSprayerRadius ?? 90,
			st.symbolSprayerMode ?? 'spray',
			d.shapeBuilderEraseMode,
			cam
		)
	}

	// M1: On-Canvas Live Repeat Gizmo (Radial / Grid / Mirror) when selected in Select tool
	if (st.activeTool === 'select' && !st.shapeBuilderActive) {
		const repSel = doc.layers.find((l) => l.id === doc.selectedLayerId)
		const repSpec = repSel && !repSel.locked ? getLayerActiveRepeat(repSel) : null
		if (repSel && repSpec) {
			drawVectorRepeatGizmo(ctx, repSel, repSpec, cam)
		}
	}

	// Freehand Vector Pencil / Smooth / Scrub Join / Path Eraser / Knife live stroke preview
	if (d.freehandVectorPts && d.freehandVectorPts.length >= 2) {
		const isCut = d.freehandVectorMode === 'knife' || d.freehandVectorMode === 'path-eraser'
		const isJoin = d.freehandVectorMode === 'join'
		ctx.save()
		ctx.beginPath()
		ctx.moveTo(
			cam.panX + d.freehandVectorPts[0]!.x * cam.zoom,
			cam.panY + d.freehandVectorPts[0]!.y * cam.zoom
		)
		for (let i = 1; i < d.freehandVectorPts.length; i++) {
			ctx.lineTo(
				cam.panX + d.freehandVectorPts[i]!.x * cam.zoom,
				cam.panY + d.freehandVectorPts[i]!.y * cam.zoom
			)
		}
		if (isJoin) {
			ctx.strokeStyle = 'rgba(196, 104, 30, 0.24)'
			ctx.lineWidth = Math.max(8, (st.scrubJoinRadius ?? 18) * cam.zoom * 0.9)
			ctx.lineCap = 'round'
			ctx.lineJoin = 'round'
			ctx.stroke()
		}
		ctx.strokeStyle = isCut ? '#dc2626' : '#c4681e'
		ctx.lineWidth = isCut ? 1.8 : 2
		if (isCut) ctx.setLineDash([5, 3])
		ctx.lineCap = 'round'
		ctx.lineJoin = 'round'
		ctx.stroke()
		ctx.restore()
	}

	// Smart Vector Snapping Guides & Badge (Anchor / Intersect / Midpoint / Align)
	if (d.vectorSnap) {
		const snap = d.vectorSnap
		const ssx = cam.panX + snap.x * cam.zoom
		const ssy = cam.panY + snap.y * cam.zoom
		ctx.save()
		ctx.strokeStyle = 'rgba(196, 104, 30, 0.85)'
		ctx.lineWidth = 1
		ctx.setLineDash([3, 3])
		for (const g of snap.guides) {
			ctx.beginPath()
			ctx.moveTo(cam.panX + g.x1 * cam.zoom, cam.panY + g.y1 * cam.zoom)
			ctx.lineTo(cam.panX + g.x2 * cam.zoom, cam.panY + g.y2 * cam.zoom)
			ctx.stroke()
		}
		ctx.setLineDash([])
		ctx.translate(ssx, ssy)
		ctx.rotate(Math.PI / 4)
		ctx.fillStyle = '#c4681e'
		ctx.strokeStyle = '#ffffff'
		ctx.lineWidth = 1.4
		ctx.fillRect(-3.6, -3.6, 7.2, 7.2)
		ctx.strokeRect(-3.6, -3.6, 7.2, 7.2)
		ctx.restore()

		ctx.save()
		ctx.font = '600 9.5px "Source Code Pro", monospace'
		const tw = ctx.measureText(snap.label).width + 10
		ctx.fillStyle = 'rgba(19, 15, 12, 0.86)'
		ctx.beginPath()
		ctx.roundRect(ssx + 8, ssy - 18, tw, 15, 3)
		ctx.fill()
		ctx.fillStyle = '#f9f6f1'
		ctx.fillText(snap.label, ssx + 13, ssy - 7.5)
		ctx.restore()
	}

	// Illustrator Vector Path Wireframe, Bezier Anchor Nodes, Live Corners & Tangent Handles (Direct Select / Width / Pen / Vector Mask)
	if (st.activeTool === 'direct-select' || st.activeTool === 'width' || st.activeTool === 'pen') {
		const selLayer = doc.layers.find((l) => l.id === doc.selectedLayerId)
		const editingVectorMask = Boolean(
			st.activeTool === 'direct-select' &&
			st.layerEditTarget === 'vector-mask' &&
			selLayer?.vectorMask
		)
		const activeEditableTarget =
			!editingVectorMask && !d.penDraft
				? resolveActiveEditableVectorTarget(
						doc,
						st.selectedVectorTargets ?? [],
						st.vectorIsolation ?? null,
						{ allowLocked: true }
					)
				: null
		const activeVectorPathSpec = editingVectorMask
			? selLayer!.vectorMask!
			: activeEditableTarget
				? activeEditableTarget.path
				: null
		const targetLayer = editingVectorMask ? selLayer : activeEditableTarget?.layer
		if (targetLayer && activeVectorPathSpec) {
			const pathSpec = activeVectorPathSpec
			const selNodeSet = new Set(st.selectedNodeIds)
			const mapLocal = (lx: number, ly: number) => {
				const art =
					!editingVectorMask && activeEditableTarget
						? targetLocalToArt(activeEditableTarget, lx, ly)
						: layerPxToArt(targetLayer, lx, ly)
				return {
					sx: cam.panX + art.ax * cam.zoom,
					sy: cam.panY + art.ay * cam.zoom
				}
			}

			// Subtle dashed parent group outline when editing a child node inside a VectorGroup
			if (!editingVectorMask && activeEditableTarget?.kind === 'scene-node' && showExtras) {
				const { w: lw, h: lh, cx, cy, rad } = getLayerGeometry(targetLayer)
				ctx.save()
				ctx.translate(cam.panX + cx * cam.zoom, cam.panY + cy * cam.zoom)
				ctx.rotate(rad)
				ctx.strokeStyle = 'rgba(196, 104, 30, 0.30)'
				ctx.lineWidth = 1
				ctx.setLineDash([4, 3])
				ctx.strokeRect((-lw * cam.zoom) / 2, (-lh * cam.zoom) / 2, lw * cam.zoom, lh * cam.zoom)
				ctx.restore()
			}

			ctx.save()
			// 1. Subpath curves outline
			ctx.strokeStyle = editingVectorMask ? '#e58e45' : '#c4681e'
			ctx.lineWidth = editingVectorMask ? 1.6 : 1.35
			if (editingVectorMask) ctx.setLineDash([5, 3])
			for (const sub of pathSpec.subPaths) {
				if (sub.nodes.length === 0) continue
				ctx.beginPath()
				const p0 = mapLocal(sub.nodes[0]!.x, sub.nodes[0]!.y)
				ctx.moveTo(p0.sx, p0.sy)
				const segCount = sub.closed ? sub.nodes.length : sub.nodes.length - 1
				for (let i = 0; i < segCount; i++) {
					const a = sub.nodes[i]!
					const b = sub.nodes[(i + 1) % sub.nodes.length]!
					const pb = mapLocal(b.x, b.y)
					if (isCurvedSegment(a, b)) {
						const c1 = mapLocal(a.x + a.outX, a.y + a.outY)
						const c2 = mapLocal(b.x + b.inX, b.y + b.inY)
						ctx.bezierCurveTo(c1.sx, c1.sy, c2.sx, c2.sy, pb.sx, pb.sy)
					} else {
						ctx.lineTo(pb.sx, pb.sy)
					}
				}
				if (sub.closed) ctx.closePath()
				ctx.stroke()
			}
			ctx.setLineDash([])

			// 1B. Variable-Width Stroke Tool (Shift+W) caliper handles & existing width stops
			const isWidthOverlay =
				st.activeTool === 'width' || (st.activeTool === 'direct-select' && st.widthToolActive)
			if (!isWidthOverlay && d.hudText?.startsWith('Width')) {
				d.hudText = null
				d.widthToolHover = null
			}
			if (isWidthOverlay && activeEditableTarget) {
				const st0 = activeEditableTarget.appearance.strokes[0]
				if (st0?.widthProfile?.length && pathSpec.subPaths[0]) {
					const sampled = sampleSubPathWithArcLength(pathSpec.subPaths[0], 3.0)
					for (const stop of st0.widthProfile) {
						const sp = sampleSpineAtT(sampled, stop.t)
						if (!sp) continue
						const cS = mapLocal(sp.x, sp.y)
						const lS = mapLocal(sp.x + sp.nx * stop.left, sp.y + sp.ny * stop.left)
						const rS = mapLocal(sp.x - sp.nx * stop.right, sp.y - sp.ny * stop.right)
						ctx.save()
						ctx.strokeStyle = 'rgba(196, 104, 30, 0.85)'
						ctx.lineWidth = 1.25
						ctx.beginPath()
						ctx.moveTo(lS.sx, lS.sy)
						ctx.lineTo(rS.sx, rS.sy)
						ctx.stroke()
						for (const pt of [lS, rS]) {
							ctx.beginPath()
							ctx.arc(pt.sx, pt.sy, 3.2, 0, Math.PI * 2)
							ctx.fillStyle = '#ffffff'
							ctx.fill()
							ctx.strokeStyle = '#c4681e'
							ctx.stroke()
						}
						ctx.beginPath()
						ctx.moveTo(cS.sx, cS.sy - 4.2)
						ctx.lineTo(cS.sx + 4.2, cS.sy)
						ctx.lineTo(cS.sx, cS.sy + 4.2)
						ctx.lineTo(cS.sx - 4.2, cS.sy)
						ctx.closePath()
						ctx.fillStyle = '#c4681e'
						ctx.fill()
						ctx.strokeStyle = '#ffffff'
						ctx.lineWidth = 1
						ctx.stroke()
						ctx.restore()
					}
				}
				if (d.widthToolHover && d.widthToolHover.layerId === targetLayer.id) {
					const h = d.widthToolHover
					const cSx = cam.panX + h.ax * cam.zoom
					const cSy = cam.panY + h.ay * cam.zoom
					const lSx = cam.panX + h.leftAx * cam.zoom
					const lSy = cam.panY + h.leftAy * cam.zoom
					const rSx = cam.panX + h.rightAx * cam.zoom
					const rSy = cam.panY + h.rightAy * cam.zoom
					ctx.save()
					ctx.strokeStyle = '#c4681e'
					ctx.lineWidth = 1.6
					ctx.setLineDash([3, 2])
					ctx.beginPath()
					ctx.moveTo(lSx, lSy)
					ctx.lineTo(rSx, rSy)
					ctx.stroke()
					ctx.setLineDash([])
					for (const pt of [
						{ sx: lSx, sy: lSy },
						{ sx: rSx, sy: rSy }
					]) {
						ctx.beginPath()
						ctx.arc(pt.sx, pt.sy, 4.2, 0, Math.PI * 2)
						ctx.fillStyle = '#ffffff'
						ctx.fill()
						ctx.strokeStyle = '#c4681e'
						ctx.lineWidth = 1.6
						ctx.stroke()
					}
					ctx.beginPath()
					ctx.arc(cSx, cSy, 3.8, 0, Math.PI * 2)
					ctx.fillStyle = '#c4681e'
					ctx.fill()
					ctx.restore()
				}
			}

			// 1C. Live Corner bullseye widgets (Direct Select on sharp polygon/path corners!)
			if (
				st.activeTool === 'direct-select' &&
				!st.widthToolActive &&
				!editingVectorMask &&
				activeEditableTarget
			) {
				const cornerBase = activeEditableTarget.cornerBasePath ?? activeEditableTarget.path
				const widgetInsetLocal =
					(16 / Math.max(0.25, cam.zoom)) * activeEditableTarget.localUnitsPerArtPx
				const widgets = computeCornerWidgets(
					cornerBase,
					activeEditableTarget.cornerRadii,
					st.selectedNodeIds,
					widgetInsetLocal
				)
				for (const wgt of widgets) {
					const ws = mapLocal(wgt.widgetX, wgt.widgetY)
					const hovered =
						d.hoverCornerWidget?.layerId === targetLayer.id &&
						d.hoverCornerWidget?.nodeId === wgt.nodeId
					ctx.beginPath()
					ctx.arc(ws.sx, ws.sy, hovered ? 5.8 : 4.8, 0, Math.PI * 2)
					ctx.fillStyle = '#ffffff'
					ctx.fill()
					ctx.strokeStyle = '#c4681e'
					ctx.lineWidth = hovered ? 1.8 : 1.35
					ctx.stroke()
					ctx.beginPath()
					ctx.arc(ws.sx, ws.sy, hovered ? 2.1 : 1.6, 0, Math.PI * 2)
					ctx.fillStyle = '#c4681e'
					ctx.fill()
				}
			}

			// 2. Tangent handle stems + circular knobs for selected nodes & adjacent segment neighbors
			const visibleHandleIds = collectVisibleHandleNodeIds(pathSpec, st.selectedNodeIds)
			for (const sub of pathSpec.subPaths) {
				for (const node of sub.nodes) {
					if (!visibleHandleIds.has(node.id)) continue
					const isNodeSel = selNodeSet.has(node.id)
					const isPrimary = isNodeSel || selNodeSet.size === 0
					const anchorS = mapLocal(node.x, node.y)
					const drawHandle = (hx: number, hy: number) => {
						if (Math.hypot(hx, hy) <= 0.5) return
						const hS = mapLocal(node.x + hx, node.y + hy)
						ctx.strokeStyle = isPrimary ? 'rgba(196, 104, 30, 0.92)' : 'rgba(196, 104, 30, 0.56)'
						ctx.lineWidth = isPrimary ? 1.25 : 1
						ctx.beginPath()
						ctx.moveTo(anchorS.sx, anchorS.sy)
						ctx.lineTo(hS.sx, hS.sy)
						ctx.stroke()
						ctx.fillStyle = isPrimary ? '#f9f6f1' : 'rgba(249, 246, 241, 0.85)'
						ctx.strokeStyle = isPrimary ? '#c4681e' : 'rgba(196, 104, 30, 0.72)'
						ctx.lineWidth = 1.4
						ctx.beginPath()
						ctx.arc(hS.sx, hS.sy, isPrimary ? 3.5 : 2.9, 0, Math.PI * 2)
						ctx.fill()
						ctx.stroke()
					}
					drawHandle(node.inX, node.inY)
					drawHandle(node.outX, node.outY)
				}
			}

			// 3. Anchor nodes distinguished by kind: Corner (square), Smooth (circle), Symmetric (diamond)
			for (const sub of pathSpec.subPaths) {
				const nCount = sub.nodes.length
				for (let i = 0; i < nCount; i++) {
					const node = sub.nodes[i]!
					const isNodeSel = selNodeSet.has(node.id)
					const isOpenEnd = !sub.closed && nCount >= 2 && (i === 0 || i === nCount - 1)
					const ptS = mapLocal(node.x, node.y)
					const r = isNodeSel ? 4.4 : 3.6
					ctx.fillStyle = isNodeSel ? '#c4681e' : '#ffffff'
					ctx.strokeStyle = isNodeSel ? '#ffffff' : '#c4681e'
					ctx.lineWidth = 1.45

					if (isOpenEnd && st.activeTool === 'pen' && !isNodeSel) {
						ctx.save()
						ctx.beginPath()
						ctx.arc(ptS.sx, ptS.sy, r + 2.6, 0, Math.PI * 2)
						ctx.strokeStyle = 'rgba(196, 104, 30, 0.45)'
						ctx.lineWidth = 1
						ctx.stroke()
						ctx.restore()
					}

					if (node.kind === 'smooth') {
						ctx.beginPath()
						ctx.arc(ptS.sx, ptS.sy, r, 0, Math.PI * 2)
						ctx.fill()
						ctx.stroke()
					} else if (node.kind === 'symmetric') {
						ctx.save()
						ctx.translate(ptS.sx, ptS.sy)
						ctx.rotate(Math.PI / 4)
						const dHalf = r * 0.92
						ctx.fillRect(-dHalf, -dHalf, dHalf * 2, dHalf * 2)
						ctx.strokeRect(-dHalf, -dHalf, dHalf * 2, dHalf * 2)
						ctx.restore()
					} else {
						ctx.fillRect(ptS.sx - r, ptS.sy - r, r * 2, r * 2)
						ctx.strokeRect(ptS.sx - r, ptS.sy - r, r * 2, r * 2)
					}
				}
			}
			ctx.restore()
		}

		// Node marquee box in Direct Select
		if (d.nodeMarquee) {
			const mx0 = cam.panX + Math.min(d.nodeMarquee.x0, d.nodeMarquee.x1) * cam.zoom
			const my0 = cam.panY + Math.min(d.nodeMarquee.y0, d.nodeMarquee.y1) * cam.zoom
			const mw = Math.abs(d.nodeMarquee.x1 - d.nodeMarquee.x0) * cam.zoom
			const mh = Math.abs(d.nodeMarquee.y1 - d.nodeMarquee.y0) * cam.zoom
			ctx.save()
			ctx.fillStyle = 'rgba(196, 104, 30, 0.12)'
			ctx.strokeStyle = '#c4681e'
			ctx.lineWidth = 1
			ctx.setLineDash([3, 3])
			ctx.fillRect(mx0, my0, mw, mh)
			ctx.strokeRect(mx0, my0, mw, mh)
			ctx.restore()
		}

		// Segment / anchor / handle action hover indicator
		if (d.vectorSegmentHover) {
			const hsx = cam.panX + d.vectorSegmentHover.ax * cam.zoom
			const hsy = cam.panY + d.vectorSegmentHover.ay * cam.zoom
			const hk = d.vectorSegmentHover.kind
			ctx.save()
			if (hk === 'anchor' || hk === 'handle') {
				ctx.beginPath()
				ctx.arc(hsx, hsy, hk === 'handle' ? 6.5 : 7.5, 0, Math.PI * 2)
				ctx.fillStyle = 'rgba(196, 104, 30, 0.18)'
				ctx.fill()
				ctx.strokeStyle = '#c4681e'
				ctx.lineWidth = 1.4
				ctx.stroke()
			} else if (hk === 'segment') {
				ctx.translate(hsx, hsy)
				ctx.rotate(Math.PI / 4)
				ctx.fillStyle = '#c4681e'
				ctx.strokeStyle = '#ffffff'
				ctx.lineWidth = 1.25
				ctx.fillRect(-3.2, -3.2, 6.4, 6.4)
				ctx.strokeRect(-3.2, -3.2, 6.4, 6.4)
			} else {
				ctx.beginPath()
				ctx.arc(hsx, hsy, 5.5, 0, Math.PI * 2)
				ctx.fillStyle = hk === 'delete' ? '#b42318' : '#c4681e'
				ctx.fill()
				ctx.strokeStyle = '#ffffff'
				ctx.lineWidth = 1.4
				ctx.stroke()
				if (hk === 'add' || hk === 'delete') {
					ctx.beginPath()
					ctx.moveTo(hsx - 2.5, hsy)
					ctx.lineTo(hsx + 2.5, hsy)
					if (hk === 'add') {
						ctx.moveTo(hsx, hsy - 2.5)
						ctx.lineTo(hsx, hsy + 2.5)
					}
					ctx.strokeStyle = '#ffffff'
					ctx.lineWidth = 1.4
					ctx.stroke()
				}
			}
			ctx.restore()
		}

		// In-progress open Bezier Pen draft (artboard space)
		if (d.penDraft && d.penDraft.nodes.length > 0) {
			const nodes = d.penDraft.nodes
			const mapArt = (ax: number, ay: number) => ({
				sx: cam.panX + ax * cam.zoom,
				sy: cam.panY + ay * cam.zoom
			})

			ctx.save()
			// Placed segments
			if (nodes.length >= 2) {
				const traceDraft = () => {
					ctx.beginPath()
					const first = mapArt(nodes[0]!.x, nodes[0]!.y)
					ctx.moveTo(first.sx, first.sy)
					for (let i = 0; i < nodes.length - 1; i++) {
						const a = nodes[i]!
						const b = nodes[i + 1]!
						const pb = mapArt(b.x, b.y)
						if (isCurvedSegment(a, b)) {
							const c1 = mapArt(a.x + a.outX, a.y + a.outY)
							const c2 = mapArt(b.x + b.inX, b.y + b.inY)
							ctx.bezierCurveTo(c1.sx, c1.sy, c2.sx, c2.sy, pb.sx, pb.sy)
						} else {
							ctx.lineTo(pb.sx, pb.sy)
						}
					}
				}
				ctx.strokeStyle = 'rgba(19, 15, 12, 0.72)'
				ctx.lineWidth = 3
				traceDraft()
				ctx.stroke()
				ctx.strokeStyle = '#c4681e'
				ctx.lineWidth = 1.6
				traceDraft()
				ctx.stroke()
			}

			// Live rubber-band preview curve from last anchor to cursor / start node
			if (!isDragging) {
				const last = nodes[nodes.length - 1]!
				const lastS = mapArt(last.x, last.y)
				const targetPt = d.penDraft.nearStart ? nodes[0]! : d.penDraft.cursor
				const targetS = mapArt(targetPt.x, targetPt.y)
				ctx.beginPath()
				ctx.moveTo(lastS.sx, lastS.sy)
				if (Math.hypot(last.outX, last.outY) > 0.5) {
					const c1 = mapArt(last.x + last.outX, last.y + last.outY)
					ctx.bezierCurveTo(c1.sx, c1.sy, targetS.sx, targetS.sy, targetS.sx, targetS.sy)
				} else {
					ctx.lineTo(targetS.sx, targetS.sy)
				}
				ctx.strokeStyle = 'rgba(196, 104, 30, 0.85)'
				ctx.lineWidth = 1.3
				ctx.setLineDash([4, 3])
				ctx.stroke()
				ctx.setLineDash([])
			}

			// Active tangent handles on last node (and first node)
			for (let i = 0; i < nodes.length; i++) {
				const node = nodes[i]!
				const ptS = mapArt(node.x, node.y)
				if (i === nodes.length - 1 || i === 0) {
					for (const [hx, hy] of [
						[node.inX, node.inY],
						[node.outX, node.outY]
					] as const) {
						if (Math.hypot(hx, hy) > 0.5) {
							const hS = mapArt(node.x + hx, node.y + hy)
							ctx.strokeStyle = '#c4681e'
							ctx.lineWidth = 1.15
							ctx.beginPath()
							ctx.moveTo(ptS.sx, ptS.sy)
							ctx.lineTo(hS.sx, hS.sy)
							ctx.stroke()
							ctx.fillStyle = '#f9f6f1'
							ctx.strokeStyle = '#c4681e'
							ctx.lineWidth = 1.4
							ctx.beginPath()
							ctx.arc(hS.sx, hS.sy, 3.3, 0, Math.PI * 2)
							ctx.fill()
							ctx.stroke()
						}
					}
				}
				const isFirst = i === 0
				const isLast = i === nodes.length - 1
				const half = isLast ? 4.2 : 3.6
				ctx.fillStyle = isLast || isFirst ? '#c4681e' : '#ffffff'
				ctx.strokeStyle = isLast || isFirst ? '#ffffff' : '#c4681e'
				ctx.lineWidth = 1.4
				ctx.fillRect(ptS.sx - half, ptS.sy - half, half * 2, half * 2)
				ctx.strokeRect(ptS.sx - half, ptS.sy - half, half * 2, half * 2)
			}

			if (d.penDraft.nearStart && nodes.length >= 2) {
				const firstS = mapArt(nodes[0]!.x, nodes[0]!.y)
				ctx.beginPath()
				ctx.arc(firstS.sx, firstS.sy, 8, 0, Math.PI * 2)
				ctx.fillStyle = 'rgba(196, 104, 30, 0.22)'
				ctx.fill()
				ctx.strokeStyle = '#c4681e'
				ctx.lineWidth = 1.5
				ctx.stroke()
			}
			ctx.restore()
		}
	}

	// Pixel Marquee / Smooth Lasso / Smart Selection (rendered ON TOP of vector tool paths!)
	const activeSel = d.draftSelection ?? (showExtras ? st.activeSelection : null)
	if (activeSel && activeSel.width > 0 && activeSel.height > 0) {
		const dashOffset = -((performance.now() / 60) % 10)
		const mapArtToScreen = (ax: number, ay: number) => ({
			x: cam.panX + ax * cam.zoom,
			y: cam.panY + ay * cam.zoom
		})
		const openDraft = Boolean(d.draftSelection)

		if (st.selectionOverlayTint && !openDraft) {
			ctx.save()
			if (activeSel.maskDataUrl) {
				const tintCanvas = getOrBuildSelectionTintCanvas(
					activeSel.maskDataUrl,
					onCursorIconReady ?? (() => {})
				)
				if (tintCanvas) {
					ctx.drawImage(
						tintCanvas,
						cam.panX + activeSel.x * cam.zoom,
						cam.panY + activeSel.y * cam.zoom,
						activeSel.width * cam.zoom,
						activeSel.height * cam.zoom
					)
				}
			} else {
				ctx.fillStyle = 'rgba(196, 104, 30, 0.26)'
				traceCanvasSelectionPath(ctx, activeSel, mapArtToScreen)
				ctx.fill('evenodd')
			}
			ctx.restore()
		}

		ctx.save()
		ctx.lineWidth = 1.25
		ctx.lineJoin = 'round'
		ctx.lineCap = 'round'
		ctx.strokeStyle = 'rgba(0, 0, 0, 0.9)'
		ctx.setLineDash([])
		traceCanvasSelectionPath(ctx, activeSel, mapArtToScreen, { openDraft })
		ctx.stroke()
		ctx.strokeStyle = '#ffffff'
		ctx.setLineDash([5, 5])
		ctx.lineDashOffset = dashOffset
		traceCanvasSelectionPath(ctx, activeSel, mapArtToScreen, { openDraft })
		ctx.stroke()
		ctx.restore()
	}

	// Live Alt+Right-Drag brush size & hardness falloff preview disc
	if (d.brushResizePreview) {
		const bp = d.brushResizePreview
		const r = Math.max(2, bp.size * 0.5 * cam.zoom)
		ctx.save()
		if (r >= 3) {
			const h = bp.isSmartBrush ? 0.85 : Math.max(0, Math.min(1, bp.hardness))
			const innerRatio = h * 0.92
			const grad = ctx.createRadialGradient(bp.sx, bp.sy, 0, bp.sx, bp.sy, r)
			grad.addColorStop(0, 'rgba(196, 104, 30, 0.42)')
			if (innerRatio > 0.01) {
				grad.addColorStop(innerRatio, 'rgba(196, 104, 30, 0.36)')
			}
			const midStop = innerRatio + (1 - innerRatio) * 0.5
			grad.addColorStop(Math.min(0.99, midStop), 'rgba(196, 104, 30, 0.18)')
			grad.addColorStop(1, 'rgba(196, 104, 30, 0)')
			ctx.fillStyle = grad
			ctx.beginPath()
			ctx.arc(bp.sx, bp.sy, r, 0, Math.PI * 2)
			ctx.fill()
		}

		// Crisp outer diameter ring
		ctx.strokeStyle = 'rgba(0,0,0,0.75)'
		ctx.lineWidth = 2.4
		ctx.beginPath()
		ctx.arc(bp.sx, bp.sy, r, 0, Math.PI * 2)
		ctx.stroke()

		ctx.strokeStyle = '#f5efe6'
		ctx.lineWidth = 1.25
		ctx.beginPath()
		ctx.arc(bp.sx, bp.sy, r, 0, Math.PI * 2)
		ctx.stroke()

		// Center crosshair
		ctx.strokeStyle = 'rgba(0,0,0,0.7)'
		ctx.lineWidth = 2
		ctx.beginPath()
		ctx.moveTo(bp.sx - 4, bp.sy)
		ctx.lineTo(bp.sx + 4, bp.sy)
		ctx.moveTo(bp.sx, bp.sy - 4)
		ctx.lineTo(bp.sx, bp.sy + 4)
		ctx.stroke()
		ctx.strokeStyle = '#f5efe6'
		ctx.lineWidth = 1
		ctx.stroke()
		ctx.restore()
	}

	// Quick Select Smart Brush cursor ring
	if (
		!d.brushResizePreview &&
		pointerArt &&
		(st.activeTool === 'marquee' || st.activeTool === 'smart-select') &&
		st.marqueeShape === 'smart-brush'
	) {
		const px = cam.panX + pointerArt.x * cam.zoom
		const py = cam.panY + pointerArt.y * cam.zoom
		const r = Math.max(3, st.smartBrushSize * 0.5 * cam.zoom)
		ctx.save()
		ctx.strokeStyle = 'rgba(0,0,0,0.75)'
		ctx.lineWidth = 2
		ctx.beginPath()
		ctx.arc(px, py, r, 0, Math.PI * 2)
		ctx.stroke()
		ctx.strokeStyle = '#e58e45'
		ctx.lineWidth = 1.25
		ctx.setLineDash([4, 3])
		ctx.beginPath()
		ctx.arc(px, py, r, 0, Math.PI * 2)
		ctx.stroke()
		ctx.setLineDash([])
		ctx.beginPath()
		ctx.moveTo(px - 3.5, py)
		ctx.lineTo(px + 3.5, py)
		ctx.moveTo(px, py - 3.5)
		ctx.lineTo(px, py + 3.5)
		ctx.strokeStyle = '#ffffff'
		ctx.lineWidth = 1.2
		ctx.stroke()
		ctx.restore()
	}

	// Snapped Integer Pixel Pencil Reticle (+ Mirror-X Twin)
	if (st.activeTool === 'pixel-pencil' && pointerArt) {
		const selLayer = doc.layers.find((l) => l.id === doc.selectedLayerId)
		const nib = st.pixelPencilSize ?? 1
		ctx.save()
		if (selLayer && selLayer.kind === 'raster') {
			const { lx, ly } = {
				lx: Math.floor((pointerArt.x - selLayer.x) / Math.max(0.01, Math.abs(selLayer.scaleX))),
				ly: Math.floor((pointerArt.y - selLayer.y) / Math.max(0.01, Math.abs(selLayer.scaleY)))
			}
			const stepW = Math.abs(selLayer.scaleX) * cam.zoom
			const stepH = Math.abs(selLayer.scaleY) * cam.zoom
			const rx = cam.panX + (selLayer.x + lx * Math.abs(selLayer.scaleX)) * cam.zoom
			const ry = cam.panY + (selLayer.y + ly * Math.abs(selLayer.scaleY)) * cam.zoom
			ctx.strokeStyle = '#c4681e'
			ctx.lineWidth = 1.5
			ctx.strokeRect(rx, ry, Math.max(2, nib * stepW), Math.max(2, nib * stepH))
			if (st.pixelMirrorX) {
				const mlx = mirrorCoordX(lx, selLayer.width, selLayer.pixelSpec?.frameW)
				const mrx = cam.panX + (selLayer.x + mlx * Math.abs(selLayer.scaleX)) * cam.zoom
				ctx.strokeStyle = 'rgba(229, 142, 69, 0.78)'
				ctx.strokeRect(mrx, ry, Math.max(2, nib * stepW), Math.max(2, nib * stepH))
			}
		} else {
			const ix = Math.floor(pointerArt.x)
			const iy = Math.floor(pointerArt.y)
			const rx = cam.panX + ix * cam.zoom
			const ry = cam.panY + iy * cam.zoom
			ctx.strokeStyle = '#c4681e'
			ctx.lineWidth = 1.5
			ctx.strokeRect(rx, ry, Math.max(2, nib * cam.zoom), Math.max(2, nib * cam.zoom))
		}
		ctx.restore()
	}

	// Clone / Classic Healing Brush Source Anchor Crosshair + Tracking Live Source Point
	const isCloneOrHealBrush =
		st.activeTool === 'clone' || (st.activeTool === 'heal' && st.healMode === 'heal-brush')
	if (isCloneOrHealBrush && st.cloneSourcePt) {
		const trackPt =
			d.cloneActiveSrcArt ??
			(st.cloneAligned && st.cloneLockedOffset && pointerArt
				? { x: pointerArt.x + st.cloneLockedOffset.dx, y: pointerArt.y + st.cloneLockedOffset.dy }
				: st.cloneSourcePt)
		const csx = cam.panX + trackPt.x * cam.zoom
		const csy = cam.panY + trackPt.y * cam.zoom
		ctx.save()
		ctx.strokeStyle = 'rgba(0, 0, 0, 0.78)'
		ctx.lineWidth = 2.4
		ctx.beginPath()
		ctx.moveTo(csx - 7, csy)
		ctx.lineTo(csx + 7, csy)
		ctx.moveTo(csx, csy - 7)
		ctx.lineTo(csx, csy + 7)
		ctx.stroke()
		ctx.strokeStyle = '#e58e45'
		ctx.lineWidth = 1.3
		ctx.beginPath()
		ctx.moveTo(csx - 7, csy)
		ctx.lineTo(csx + 7, csy)
		ctx.moveTo(csx, csy - 7)
		ctx.lineTo(csx, csy + 7)
		ctx.stroke()
		ctx.restore()
	}

	// Live Retouch Stroke Mask Preview (Spot Heal & Remove Brush M2)
	if (d.retouchMaskStrokes.length > 0) {
		ctx.save()
		ctx.lineCap = 'round'
		ctx.lineJoin = 'round'
		for (const stroke of d.retouchMaskStrokes) {
			if (stroke.points.length === 0) continue
			ctx.strokeStyle = stroke.erase ? 'rgba(240, 231, 222, 0.55)' : 'rgba(196, 104, 30, 0.42)'
			ctx.fillStyle = stroke.erase ? 'rgba(240, 231, 222, 0.55)' : 'rgba(196, 104, 30, 0.42)'
			const wScreen = Math.max(2, stroke.radiusArt * 2 * cam.zoom)
			if (stroke.points.length === 1) {
				const p0 = stroke.points[0]!
				ctx.beginPath()
				ctx.arc(
					cam.panX + p0.x * cam.zoom,
					cam.panY + p0.y * cam.zoom,
					wScreen * 0.5,
					0,
					Math.PI * 2
				)
				ctx.fill()
			} else {
				ctx.lineWidth = wScreen
				ctx.beginPath()
				for (let i = 0; i < stroke.points.length; i++) {
					const pt = stroke.points[i]!
					const sxPt = cam.panX + pt.x * cam.zoom
					const syPt = cam.panY + pt.y * cam.zoom
					if (i === 0) ctx.moveTo(sxPt, syPt)
					else ctx.lineTo(sxPt, syPt)
				}
				ctx.stroke()
			}
		}
		ctx.restore()
	}

	// Live Interactive Patch Tool Lasso + Translated Live Preview (M2)
	if (d.patchDraft && d.patchDraft.points.length >= 2) {
		const pd = d.patchDraft
		ctx.save()
		ctx.beginPath()
		for (let i = 0; i < pd.points.length; i++) {
			const pt = pd.points[i]!
			const sxPt = cam.panX + pt.x * cam.zoom
			const syPt = cam.panY + pt.y * cam.zoom
			if (i === 0) ctx.moveTo(sxPt, syPt)
			else ctx.lineTo(sxPt, syPt)
		}
		if (pd.phase === 'drag') ctx.closePath()
		if (pd.phase === 'drag' && pd.previewCanvas) {
			ctx.save()
			ctx.clip()
			const isDest = st.patchMode === 'destination'
			const drawOffX = isDest ? pd.offsetX : -pd.offsetX
			const drawOffY = isDest ? pd.offsetY : -pd.offsetY
			ctx.drawImage(
				pd.previewCanvas,
				cam.panX + drawOffX * cam.zoom,
				cam.panY + drawOffY * cam.zoom,
				doc.width * cam.zoom,
				doc.height * cam.zoom
			)
			ctx.restore()
		}
		ctx.strokeStyle = 'rgba(0,0,0,0.7)'
		ctx.lineWidth = 2.2
		ctx.stroke()
		ctx.strokeStyle = '#e58e45'
		ctx.lineWidth = 1.2
		ctx.setLineDash([5, 4])
		ctx.stroke()
		ctx.setLineDash([])
		if (pd.phase === 'drag' && (pd.offsetX !== 0 || pd.offsetY !== 0)) {
			// Show translated outline at drag destination/source
			ctx.beginPath()
			for (let i = 0; i < pd.points.length; i++) {
				const pt = pd.points[i]!
				const sxPt = cam.panX + (pt.x + pd.offsetX) * cam.zoom
				const syPt = cam.panY + (pt.y + pd.offsetY) * cam.zoom
				if (i === 0) ctx.moveTo(sxPt, syPt)
				else ctx.lineTo(sxPt, syPt)
			}
			ctx.closePath()
			ctx.strokeStyle = 'rgba(229, 142, 69, 0.85)'
			ctx.lineWidth = 1.25
			ctx.stroke()
		}
		ctx.restore()
	}

	// Parametric Non-Destructive Retouch Pins Overlay (M4)
	const selLayerForPins = doc.layers.find((l) => l.id === doc.selectedLayerId)
	if (
		selLayerForPins?.retouchPins &&
		selLayerForPins.retouchPins.length > 0 &&
		(st.activeTool === 'heal' || st.activeTool === 'clone' || st.retouchPinsMode)
	) {
		ctx.save()
		for (const pin of selLayerForPins.retouchPins) {
			if (pin.points.length === 0) continue
			const p0 = pin.points[0]!
			const tgtArt = layerPxToArt(selLayerForPins, p0.x, p0.y)
			const srcArt = layerPxToArt(
				selLayerForPins,
				p0.x + pin.sourceOffset.dx,
				p0.y + pin.sourceOffset.dy
			)
			const tx = cam.panX + tgtArt.ax * cam.zoom
			const ty = cam.panY + tgtArt.ay * cam.zoom
			const sxPt = cam.panX + srcArt.ax * cam.zoom
			const syPt = cam.panY + srcArt.ay * cam.zoom
			const rPx = Math.max(5, pin.radius * Math.abs(selLayerForPins.scaleX) * cam.zoom)
			const isSelected = st.selectedRetouchPinId === pin.id

			// Connector line + arrow from source -> target
			ctx.strokeStyle = pin.enabled
				? isSelected
					? '#e58e45'
					: 'rgba(229, 142, 69, 0.65)'
				: 'rgba(140, 130, 120, 0.45)'
			ctx.lineWidth = isSelected ? 1.6 : 1.1
			ctx.setLineDash([4, 3])
			ctx.beginPath()
			ctx.moveTo(sxPt, syPt)
			ctx.lineTo(tx, ty)
			ctx.stroke()
			ctx.setLineDash([])

			// Source circle (dashed)
			ctx.beginPath()
			ctx.arc(sxPt, syPt, rPx, 0, Math.PI * 2)
			ctx.strokeStyle = 'rgba(0,0,0,0.65)'
			ctx.lineWidth = 2
			ctx.stroke()
			ctx.strokeStyle = isSelected ? '#f0e7de' : 'rgba(240, 231, 222, 0.7)'
			ctx.lineWidth = 1.1
			ctx.setLineDash([3, 3])
			ctx.stroke()
			ctx.setLineDash([])

			// Target circle (solid copper)
			ctx.beginPath()
			ctx.arc(tx, ty, rPx, 0, Math.PI * 2)
			ctx.strokeStyle = 'rgba(0,0,0,0.7)'
			ctx.lineWidth = 2.2
			ctx.stroke()
			ctx.strokeStyle = pin.enabled
				? isSelected
					? '#c4681e'
					: '#e58e45'
				: 'rgba(160, 150, 140, 0.6)'
			ctx.lineWidth = isSelected ? 1.7 : 1.2
			ctx.stroke()
		}
		ctx.restore()
	}

	// Live circular brush cursor preview (dual-contrast ring + center crosshair/dot + Clone Ghost Overlay)
	if (
		!d.brushResizePreview &&
		pointerArt &&
		(st.activeTool === 'paint' ||
			st.activeTool === 'eraser' ||
			(st.activeTool === 'heal' && st.healMode !== 'patch') ||
			st.activeTool === 'clone' ||
			st.activeTool === 'tone-brush')
	) {
		const px = cam.panX + pointerArt.x * cam.zoom
		const py = cam.panY + pointerArt.y * cam.zoom
		const r = Math.max(1.5, st.brushSize * 0.5 * cam.zoom)
		const selLayer = doc.layers.find((l) => l.id === doc.selectedLayerId)
		const editingMask = st.layerEditTarget === 'mask' && Boolean(selLayer?.maskDataUrl)

		// Live Ghosted Transformed Source Preview Clipped Inside Brush Cursor!
		if (
			isCloneOrHealBrush &&
			st.cloneSourcePt &&
			st.cloneTransform?.showOverlay &&
			d.clonePreviewCanvas &&
			!isDragging &&
			r >= 4
		) {
			const srcArt =
				st.cloneAligned && st.cloneLockedOffset
					? { x: pointerArt.x + st.cloneLockedOffset.dx, y: pointerArt.y + st.cloneLockedOffset.dy }
					: st.cloneSourcePt
			const xf = st.cloneTransform
			const rad = (xf.rotationDeg * Math.PI) / 180
			const sxScale = (xf.flipX ? -1 : 1) * xf.scale
			const syScale = (xf.flipY ? -1 : 1) * xf.scale
			ctx.save()
			ctx.beginPath()
			ctx.arc(px, py, r, 0, Math.PI * 2)
			ctx.clip()
			ctx.globalAlpha = Math.max(0.1, Math.min(0.85, xf.overlayOpacity))
			ctx.translate(px, py)
			ctx.rotate(rad)
			ctx.scale(sxScale, syScale)
			ctx.drawImage(
				d.clonePreviewCanvas,
				-srcArt.x * cam.zoom,
				-srcArt.y * cam.zoom,
				doc.width * cam.zoom,
				doc.height * cam.zoom
			)
			ctx.restore()
		}

		const ringColor =
			st.activeTool === 'heal' || st.activeTool === 'clone' || st.activeTool === 'tone-brush'
				? '#e58e45'
				: st.activeTool === 'eraser'
					? '#f5efe6'
					: st.brushTargetMode === 'ai-mask'
						? '#e0292e'
						: editingMask
							? st.maskBrushColor
							: st.brushColor
		const contrastStroke =
			ringColor.toLowerCase() === '#000000' ? 'rgba(255,255,255,0.85)' : 'rgba(0,0,0,0.68)'
		ctx.save()
		ctx.strokeStyle = contrastStroke
		ctx.lineWidth = 2.4
		ctx.beginPath()
		ctx.arc(px, py, r, 0, Math.PI * 2)
		ctx.stroke()

		ctx.strokeStyle = ringColor
		ctx.lineWidth = 1.2
		ctx.beginPath()
		ctx.arc(px, py, r, 0, Math.PI * 2)
		ctx.stroke()

		// For larger brush rings, show a crisp precision crosshair at center instead of a large dot
		if (r >= 24) {
			ctx.strokeStyle = contrastStroke
			ctx.lineWidth = 2
			ctx.beginPath()
			ctx.moveTo(px - 4.5, py)
			ctx.lineTo(px + 4.5, py)
			ctx.moveTo(px, py - 4.5)
			ctx.lineTo(px, py + 4.5)
			ctx.stroke()
			ctx.strokeStyle = ringColor
			ctx.lineWidth = 1
			ctx.stroke()
		} else {
			ctx.fillStyle = ringColor
			ctx.beginPath()
			ctx.arc(px, py, 1.5, 0, Math.PI * 2)
			ctx.fill()
		}

		const tether = getActiveBrushTether()
		if (tether) {
			const tLayer = doc.layers.find((l) => l.id === tether.layerId)
			if (tLayer) {
				const aFrom = layerPxToArt(tLayer, tether.fromX, tether.fromY)
				const aTo = layerPxToArt(tLayer, tether.toX, tether.toY)
				const sx0 = cam.panX + aFrom.ax * cam.zoom
				const sy0 = cam.panY + aFrom.ay * cam.zoom
				const sx1 = cam.panX + aTo.ax * cam.zoom
				const sy1 = cam.panY + aTo.ay * cam.zoom
				ctx.save()
				ctx.strokeStyle = 'rgba(0,0,0,0.45)'
				ctx.lineWidth = 2.6
				ctx.setLineDash([4, 3])
				ctx.beginPath()
				ctx.moveTo(sx0, sy0)
				ctx.lineTo(sx1, sy1)
				ctx.stroke()
				ctx.strokeStyle = '#c4681e'
				ctx.lineWidth = 1.4
				ctx.stroke()
				ctx.setLineDash([])
				ctx.fillStyle = '#c4681e'
				ctx.beginPath()
				ctx.arc(sx0, sy0, 3, 0, Math.PI * 2)
				ctx.fill()
				ctx.strokeStyle = 'rgba(255,255,255,0.85)'
				ctx.lineWidth = 1
				ctx.stroke()
				ctx.restore()
			}
		}

		const toolImg = getLoadedToolIconImage(st.activeTool, onCursorIconReady)
		if (toolImg) {
			const iconSize = 16
			const spec = TOOL_CURSOR_SPEC[st.activeTool]
			let drawX: number
			let drawY: number
			if (r <= 12) {
				drawX = px - spec.hxRatio * iconSize
				drawY = py - spec.hyRatio * iconSize
			} else if (r <= 36) {
				const offset = r * 0.72 + 2
				drawX = px + offset - spec.hxRatio * iconSize
				drawY = py - offset - spec.hyRatio * iconSize
			} else {
				// For huge rings, dock the subtle tool icon cleanly near center-offset so it stays visible even when ring exceeds viewport
				drawX = px + 10
				drawY = py - 24
			}
			ctx.imageSmoothingEnabled = true
			ctx.imageSmoothingQuality = 'high'
			ctx.shadowColor = 'rgba(15, 11, 8, 0.25)'
			ctx.shadowBlur = 1
			ctx.shadowOffsetX = 0
			ctx.shadowOffsetY = 0.5
			ctx.drawImage(
				toolImg,
				Math.round(drawX * scaleX) / scaleX,
				Math.round(drawY * scaleY) / scaleY,
				iconSize,
				iconSize
			)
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

	// Interactive Crop Canvas Frame (warm darkroom scrim + thirds + copper brackets)
	const activeCrop = st.activeTool === 'crop' ? (d.draftCrop ?? st.cropRect) : null
	if (activeCrop && activeCrop.width > 0 && activeCrop.height > 0) {
		const cx0 = cam.panX + activeCrop.x * cam.zoom
		const cy0 = cam.panY + activeCrop.y * cam.zoom
		const cw = activeCrop.width * cam.zoom
		const ch = activeCrop.height * cam.zoom
		const cx1 = cx0 + cw
		const cy1 = cy0 + ch
		const hot = d.hoverCropHandle

		ctx.save()
		ctx.beginPath()
		ctx.rect(rulerPx, rulerPx, Math.max(0, w - rulerPx), Math.max(0, h - rulerPx))
		ctx.clip()

		// Exterior dim scrim with cutout
		ctx.fillStyle = 'rgba(14, 10, 7, 0.58)'
		ctx.beginPath()
		ctx.rect(rulerPx, rulerPx, Math.max(0, w - rulerPx), Math.max(0, h - rulerPx))
		ctx.rect(cx0, cy0, cw, ch)
		ctx.fill('evenodd')

		// Rule-of-thirds guides
		if (cw >= 36 && ch >= 36) {
			const traceThirds = () => {
				ctx.beginPath()
				ctx.moveTo(cx0 + cw / 3, cy0)
				ctx.lineTo(cx0 + cw / 3, cy1)
				ctx.moveTo(cx0 + (cw * 2) / 3, cy0)
				ctx.lineTo(cx0 + (cw * 2) / 3, cy1)
				ctx.moveTo(cx0, cy0 + ch / 3)
				ctx.lineTo(cx1, cy0 + ch / 3)
				ctx.moveTo(cx0, cy0 + (ch * 2) / 3)
				ctx.lineTo(cx1, cy0 + (ch * 2) / 3)
			}
			ctx.strokeStyle = 'rgba(14, 10, 7, 0.28)'
			ctx.lineWidth = 2
			traceThirds()
			ctx.stroke()
			ctx.strokeStyle = 'rgba(255, 255, 255, 0.34)'
			ctx.lineWidth = 1
			traceThirds()
			ctx.stroke()
		}

		// Burnished Copper border frame
		ctx.strokeStyle = 'rgba(255, 255, 255, 0.65)'
		ctx.lineWidth = 2.5
		ctx.strokeRect(cx0, cy0, cw, ch)
		ctx.strokeStyle = '#c4681e'
		ctx.lineWidth = 1.5
		ctx.strokeRect(cx0, cy0, cw, ch)

		// Corner L-brackets
		const leg = Math.max(4, Math.min(12, cw * 0.28, ch * 0.28))
		const corners: Array<{
			kind: 'nw' | 'ne' | 'se' | 'sw'
			x: number
			y: number
			sx: number
			sy: number
		}> = [
			{ kind: 'nw', x: cx0, y: cy0, sx: 1, sy: 1 },
			{ kind: 'ne', x: cx1, y: cy0, sx: -1, sy: 1 },
			{ kind: 'se', x: cx1, y: cy1, sx: -1, sy: -1 },
			{ kind: 'sw', x: cx0, y: cy1, sx: 1, sy: -1 }
		]
		ctx.lineCap = 'square'
		for (const c of corners) {
			ctx.beginPath()
			ctx.moveTo(c.x, c.y + c.sy * leg)
			ctx.lineTo(c.x, c.y)
			ctx.lineTo(c.x + c.sx * leg, c.y)
			ctx.strokeStyle = '#ffffff'
			ctx.lineWidth = 5
			ctx.stroke()
			ctx.strokeStyle = hot === c.kind ? '#e58e45' : '#c4681e'
			ctx.lineWidth = 3
			ctx.stroke()
		}

		// Centered edge grab bars
		const edgeH = Math.max(0, Math.min(16, cw - leg * 2 - 8))
		const edgeV = Math.max(0, Math.min(16, ch - leg * 2 - 8))
		const midX = (cx0 + cx1) * 0.5
		const midY = (cy0 + cy1) * 0.5
		const drawEdgeBar = (active: boolean, x0: number, y0: number, x1: number, y1: number) => {
			ctx.beginPath()
			ctx.moveTo(x0, y0)
			ctx.lineTo(x1, y1)
			ctx.strokeStyle = '#ffffff'
			ctx.lineWidth = 5
			ctx.stroke()
			ctx.strokeStyle = active ? '#e58e45' : '#c4681e'
			ctx.lineWidth = 3
			ctx.stroke()
		}
		if (edgeH >= 6) {
			drawEdgeBar(hot === 'n', midX - edgeH * 0.5, cy0, midX + edgeH * 0.5, cy0)
			drawEdgeBar(hot === 's', midX - edgeH * 0.5, cy1, midX + edgeH * 0.5, cy1)
		}
		if (edgeV >= 6) {
			drawEdgeBar(hot === 'w', cx0, midY - edgeV * 0.5, cx0, midY + edgeV * 0.5)
			drawEdgeBar(hot === 'e', cx1, midY - edgeV * 0.5, cx1, midY + edgeV * 0.5)
		}

		// Compact dimension readout pill (hidden while live drag HUD follows cursor)
		if (!d.draftCrop) {
			const label = `${Math.round(activeCrop.width)} × ${Math.round(activeCrop.height)} px`
			ctx.font = '600 10px "Source Code Pro", monospace'
			const pillW = ctx.measureText(label).width + 16
			const pillH = 22
			const pillX = Math.max(RULER_PX + 8, Math.min(w - pillW - 8, midX - pillW * 0.5))
			const belowY = cy1 + 10
			const pillY =
				belowY + pillH <= h - 54
					? belowY
					: Math.max(RULER_PX + 8, Math.min(h - 54 - pillH, cy1 - pillH - 8))
			ctx.fillStyle = 'rgba(20, 15, 12, 0.86)'
			ctx.strokeStyle = 'rgba(196, 104, 30, 0.72)'
			ctx.lineWidth = 1
			ctx.beginPath()
			ctx.roundRect(pillX, pillY, pillW, pillH, 4)
			ctx.fill()
			ctx.stroke()
			ctx.fillStyle = '#f0e7de'
			ctx.fillText(label, pillX + 8, pillY + 14.5)
		}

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

	// Theme-aware Atelier Top & Left Physical Rulers (px / mm / cm / in / pt, snapped strictly to device pixels)
	if (!showRulers) {
		ctx.restore()
		return
	}
	const ruler = getRulerThemePalette(colorScheme)
	const rulerUnit = doc.printSettings?.rulerUnit ?? 'px'
	const docDpi = safeDocDpi(doc.dpi)
	const pxPerUnit = pixelsPerRulerUnit(rulerUnit, docDpi)
	const stepInfo = computePhysicalRulerStep(cam.zoom, rulerUnit, docDpi, 72)
	const major = stepInfo.majorPx
	const subdivisions = stepInfo.subdivisions
	const minorStep = major / subdivisions
	const showMinor = minorStep * cam.zoom >= 7
	const formatTickLabel = (artPx: number) => {
		const u = artPx / pxPerUnit
		if (Math.abs(u) < 1e-6) return '0'
		return stepInfo.decimals > 0
			? Number(u.toFixed(stepInfo.decimals)).toString()
			: String(Math.round(u))
	}
	const snapX = (v: number) => Math.round(v * scaleX) / scaleX
	const snapY = (v: number) => Math.round(v * scaleY) / scaleY
	const tickW1 = Math.max(1, Math.round(scaleX)) / scaleX
	const tickH1 = Math.max(1, Math.round(scaleY)) / scaleY
	const rulerX = snapX(RULER_PX)
	const rulerY = snapY(RULER_PX)

	// Top Ruler
	ctx.save()
	ctx.beginPath()
	ctx.rect(rulerX, 0, Math.max(0, w - rulerX), rulerY)
	ctx.clip()
	ctx.fillStyle = ruler.bg
	ctx.fillRect(rulerX, 0, Math.max(0, w - rulerX), rulerY)

	const spanX0 = snapX(Math.max(rulerX, cam.panX))
	const spanX1 = snapX(Math.min(w, cam.panX + doc.width * cam.zoom))
	if (spanX1 > spanX0) {
		ctx.fillStyle = ruler.artSpanBg
		ctx.fillRect(spanX0, 0, spanX1 - spanX0, rulerY)
	}

	ctx.font = '9px "Source Code Pro", monospace'
	ctx.textBaseline = 'alphabetic'
	const startIdxX = Math.floor((RULER_PX - cam.panX) / cam.zoom / major)
	const endIdxX = Math.ceil((w - cam.panX) / cam.zoom / major)
	const majorTickH = snapY(5)
	const topLabelY = snapY(9)
	for (let idx = startIdxX; idx <= endIdxX; idx++) {
		const ax = idx * major
		const sx = snapX(cam.panX + ax * cam.zoom)
		if (sx >= rulerX && sx <= w) {
			ctx.fillStyle = ruler.majorTick
			ctx.fillRect(sx, rulerY - majorTickH, tickW1, majorTickH)
			ctx.fillStyle = ax >= -0.5 && ax <= doc.width + 0.5 ? ruler.label : ruler.outsideLabel
			ctx.fillText(formatTickLabel(ax), snapX(sx + 2.5), topLabelY)
		}
		if (showMinor) {
			ctx.fillStyle = ruler.minorTick
			for (let m = 1; m < subdivisions; m++) {
				const mx = snapX(cam.panX + (ax + m * minorStep) * cam.zoom)
				if (mx < rulerX || mx > w) continue
				const tickH = snapY(subdivisions % 2 === 0 && m === subdivisions / 2 ? 4 : 2)
				ctx.fillRect(mx, rulerY - tickH, tickW1, tickH)
			}
		}
	}

	if (pointerArt && pointerArt.sx >= rulerX && pointerArt.sx <= w) {
		ctx.fillStyle = ruler.cursorTick
		ctx.fillRect(snapX(pointerArt.sx), 0, tickW1, rulerY)
	}
	ctx.restore()

	// Left Ruler
	ctx.save()
	ctx.beginPath()
	ctx.rect(0, rulerY, rulerX, Math.max(0, h - rulerY))
	ctx.clip()
	ctx.fillStyle = ruler.bg
	ctx.fillRect(0, rulerY, rulerX, Math.max(0, h - rulerY))

	const spanY0 = snapY(Math.max(rulerY, cam.panY))
	const spanY1 = snapY(Math.min(h, cam.panY + doc.height * cam.zoom))
	if (spanY1 > spanY0) {
		ctx.fillStyle = ruler.artSpanBg
		ctx.fillRect(0, spanY0, rulerX, spanY1 - spanY0)
	}

	ctx.font = '9px "Source Code Pro", monospace'
	ctx.textBaseline = 'alphabetic'
	const startIdxY = Math.floor((RULER_PX - cam.panY) / cam.zoom / major)
	const endIdxY = Math.ceil((h - cam.panY) / cam.zoom / major)
	const majorTickW = snapX(5)
	const leftLabelX = snapX(9)
	for (let idx = startIdxY; idx <= endIdxY; idx++) {
		const ay = idx * major
		const sy = snapY(cam.panY + ay * cam.zoom)
		if (sy >= rulerY && sy <= h) {
			ctx.fillStyle = ruler.majorTick
			ctx.fillRect(rulerX - majorTickW, sy, majorTickW, tickH1)
			ctx.save()
			ctx.fillStyle = ay >= -0.5 && ay <= doc.height + 0.5 ? ruler.label : ruler.outsideLabel
			ctx.translate(leftLabelX, snapY(sy + 2.5))
			ctx.rotate(-Math.PI / 2)
			ctx.textAlign = 'right'
			ctx.fillText(formatTickLabel(ay), 0, 0)
			ctx.restore()
		}
		if (showMinor) {
			ctx.fillStyle = ruler.minorTick
			for (let m = 1; m < subdivisions; m++) {
				const my = snapY(cam.panY + (ay + m * minorStep) * cam.zoom)
				if (my < rulerY || my > h) continue
				const tickW = snapX(subdivisions % 2 === 0 && m === subdivisions / 2 ? 4 : 2)
				ctx.fillRect(rulerX - tickW, my, tickW, tickH1)
			}
		}
	}

	if (pointerArt && pointerArt.sy >= rulerY && pointerArt.sy <= h) {
		ctx.fillStyle = ruler.cursorTick
		ctx.fillRect(0, snapY(pointerArt.sy), rulerX, tickH1)
	}
	ctx.restore()

	// Corner Origin Cap & Crisp Physical-Pixel Borders (unit label rendered by accessible DOM button in Viewport.tsx)
	ctx.fillStyle = ruler.cornerBg
	ctx.fillRect(0, 0, rulerX, rulerY)
	ctx.fillStyle = ruler.border
	ctx.fillRect(0, rulerY - tickH1, w, tickH1)
	ctx.fillRect(rulerX - tickW1, 0, tickW1, h)

	ctx.restore()
}
