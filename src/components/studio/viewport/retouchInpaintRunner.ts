// Off-Main-Thread Retouch Inpaint & Patch Tool Commit Runner
// ----------------------------------------------------------
// Description: Orchestrates Stroke-Mask Spot Heal, Local/AI Remove Brush, and Interactive Patch Tool
// against the shared Guided Multi-Scale PatchMatch + Multigrid Poisson Web Worker.

import { updateCachedContentBoundsFromCanvas } from '../../../lib/contentBounds'
import { runInpaintAsync, runPoissonPatchAsync } from '../../../lib/inpaint/inpaintClient'
import {
	buildShiftedDonorBuffer,
	mapArtPointToLayerPx,
	rasterizePolygonToMask,
	rasterizeRetouchStrokesToMask,
	type RetouchMaskStroke
} from '../../../lib/inpaint/retouchMaskOps'
import { alphaBufferToMaskPngDataUrl } from '../../../lib/magicOps'
import { decodeDataUrlToRgba } from '../../../lib/pixelPipeline'
import { expandRasterLayerForPainting } from '../../../lib/rasterBounds'
import type { Layer, StudioDocument } from '../../../lib/types'
import type { ImageLabCompositor } from '../../../lib/webgl/compositor'
import { useStudioStore } from '../../../store/studioStore'
import { buildRetouchSamplingBuffers } from './retouchSampling'

function rgbaToCanvas(rgba: Uint8ClampedArray, w: number, h: number): HTMLCanvasElement {
	const canvas = document.createElement('canvas')
	canvas.width = w
	canvas.height = h
	const ctx = canvas.getContext('2d')!
	const view = new Uint8ClampedArray(rgba.buffer as ArrayBuffer, rgba.byteOffset, rgba.byteLength)
	ctx.putImageData(new ImageData(view, w, h), 0, 0)
	return canvas
}

async function ensureWritableRasterLayer(
	layer: Layer,
	doc: StudioDocument,
	compositor: ImageLabCompositor | null,
	centerArt?: { ax: number; ay: number; marginPx: number }
): Promise<Layer | null> {
	const st = useStudioStore.getState()
	let target: Layer | null = layer
	if (target.kind !== 'raster') {
		const origName = target.name
		target = await st.rasterizeLayer(target.id, false)
		if (target) st.showToast(`Rasterized "${origName}" · Ctrl+Z to undo`, 'info')
	}
	if (!target) return null
	if (!target.srcDataUrl) {
		const blank = document.createElement('canvas')
		blank.width = Math.max(1, Math.round(target.width || doc.width))
		blank.height = Math.max(1, Math.round(target.height || doc.height))
		const blankUrl = blank.toDataURL('image/png')
		st.updateLayer(target.id, { srcDataUrl: blankUrl }, false)
		target = { ...target, srcDataUrl: blankUrl }
	}
	if (centerArt && !target.frameSpec) {
		const expanded = await expandRasterLayerForPainting(target, doc.width, doc.height, centerArt)
		if (expanded) {
			if (expanded.expandedCanvas && expanded.patch.srcDataUrl) {
				compositor?.commitLayerSource(target.id, expanded.patch.srcDataUrl, expanded.expandedCanvas)
			}
			st.updateLayer(target.id, expanded.patch, false)
			const refreshed = useStudioStore
				.getState()
				.documents.find((d) => d.id === doc.id)
				?.layers.find((l) => l.id === target!.id)
			if (refreshed) target = refreshed
		}
	}
	return target.srcDataUrl ? target : null
}

/**
 * Commits painted Stroke-Mask Spot Heal or Remove Brush strokes in a single Web Worker pass
 * (or escalates to High-Res ROI AI Magic Remove when `removeEngine === 'ai'`).
 */
export async function commitRetouchMaskStrokes(
	strokes: ReadonlyArray<RetouchMaskStroke>,
	mode: 'spot-heal' | 'remove',
	layerId: string,
	doc: StudioDocument,
	compositor: ImageLabCompositor | null,
	onDone?: () => void
): Promise<void> {
	if (strokes.length === 0) return
	const st = useStudioStore.getState()
	const rawLayer = doc.layers.find((l) => l.id === layerId)
	if (!rawLayer || rawLayer.locked) return

	// AI ROI escalation when Remove Tool is switched to AI mode
	if (mode === 'remove' && st.removeEngine === 'ai') {
		const docLayerProxy: Layer = {
			...rawLayer,
			x: 0,
			y: 0,
			width: doc.width,
			height: doc.height,
			scaleX: 1,
			scaleY: 1,
			rotation: 0
		}
		const { mask, hasPixels } = rasterizeRetouchStrokesToMask(
			strokes,
			docLayerProxy,
			doc.width,
			doc.height,
			st.brushHardness
		)
		if (!hasPixels) return
		let mx0 = doc.width
		let my0 = doc.height
		let mx1 = 0
		let my1 = 0
		for (let y = 0; y < doc.height; y++) {
			for (let x = 0; x < doc.width; x++) {
				if (mask[y * doc.width + x]! > 0) {
					if (x < mx0) mx0 = x
					if (x > mx1) mx1 = x
					if (y < my0) my0 = y
					if (y > my1) my1 = y
				}
			}
		}
		const maskUrl = alphaBufferToMaskPngDataUrl(mask, doc.width, doc.height)
		st.commitCanvasSelection({
			shape: 'mask',
			x: mx0,
			y: my0,
			width: Math.max(1, mx1 - mx0 + 1),
			height: Math.max(1, my1 - my0 + 1),
			maskDataUrl: maskUrl
		})
		await st.runMagicObjectRemoval(compositor)
		onDone?.()
		return
	}

	const firstPt = strokes[0]?.points[0]
	const targetLayer = await ensureWritableRasterLayer(
		rawLayer,
		doc,
		compositor,
		firstPt ? { ax: firstPt.x, ay: firstPt.y, marginPx: st.brushSize } : undefined
	)
	if (!targetLayer?.srcDataUrl) return

	const dstBuf = await decodeDataUrlToRgba(targetLayer.srcDataUrl)
	const { mask, hasPixels } = rasterizeRetouchStrokesToMask(
		strokes,
		targetLayer,
		dstBuf.width,
		dstBuf.height,
		st.brushHardness
	)
	if (!hasPixels) return

	const sampling = await buildRetouchSamplingBuffers(
		compositor,
		doc,
		targetLayer,
		dstBuf,
		st.retouchSampleMode
	)

	const res = await runInpaintAsync(
		sampling.sourceSnapshot.data,
		mask,
		dstBuf.width,
		dstBuf.height,
		{
			targetRgba: dstBuf.data,
			referenceBgRgba: sampling.referenceBg.data,
			diffusion: st.healDiffusion,
			blendMode: st.retouchBlendMode,
			quality: mode === 'remove' ? 'high' : 'fast',
			structureWeight: mode === 'remove' ? 0.78 : 0.55
		}
	)

	const outCanvas = rgbaToCanvas(res.rgba, dstBuf.width, dstBuf.height)
	const outUrl = outCanvas.toDataURL('image/png')
	compositor?.commitLayerSource(targetLayer.id, outUrl, outCanvas)
	updateCachedContentBoundsFromCanvas(
		targetLayer.id,
		outUrl,
		outCanvas,
		targetLayer.width,
		targetLayer.height
	)
	st.updateLayer(
		targetLayer.id,
		{ srcDataUrl: outUrl },
		true,
		mode === 'remove' ? 'Remove Brush ($0)' : 'Spot Heal ($0)'
	)
	onDone?.()
}

/**
 * Commits an Interactive Patch Tool drag (Source or Destination) using the shared
 * Multigrid Screened-Poisson solver in the Web Worker.
 */
export async function commitPatchToolTransfer(
	lassoPointsArt: ReadonlyArray<{ x: number; y: number }>,
	offsetArtX: number,
	offsetArtY: number,
	layerId: string,
	doc: StudioDocument,
	compositor: ImageLabCompositor | null,
	onDone?: () => void
): Promise<void> {
	if (lassoPointsArt.length < 3) return
	const st = useStudioStore.getState()
	const rawLayer = doc.layers.find((l) => l.id === layerId)
	if (!rawLayer || rawLayer.locked) return

	const targetLayer = await ensureWritableRasterLayer(rawLayer, doc, compositor)
	if (!targetLayer?.srcDataUrl) return

	const dstBuf = await decodeDataUrlToRgba(targetLayer.srcDataUrl)
	const sampling = await buildRetouchSamplingBuffers(
		compositor,
		doc,
		targetLayer,
		dstBuf,
		st.retouchSampleMode
	)

	const isDest = st.patchMode === 'destination'
	// Map target polygon & donor shift into layer-local pixels
	const targetPolyArt = isDest
		? lassoPointsArt.map((p) => ({ x: p.x + offsetArtX, y: p.y + offsetArtY }))
		: lassoPointsArt
	const targetPolyLocal = targetPolyArt.map((p) =>
		mapArtPointToLayerPx(targetLayer, p.x, p.y, dstBuf.width, dstBuf.height)
	)
	const p0 = mapArtPointToLayerPx(targetLayer, 0, 0, dstBuf.width, dstBuf.height)
	const pOff = mapArtPointToLayerPx(
		targetLayer,
		offsetArtX,
		offsetArtY,
		dstBuf.width,
		dstBuf.height
	)
	const dLocalX = isDest ? -(pOff.lx - p0.lx) : pOff.lx - p0.lx
	const dLocalY = isDest ? -(pOff.ly - p0.ly) : pOff.ly - p0.ly

	const { mask, hasPixels } = rasterizePolygonToMask(
		targetPolyLocal.map((p) => ({ x: p.lx, y: p.ly })),
		dstBuf.width,
		dstBuf.height,
		3
	)
	if (!hasPixels) return

	const donorRgba = buildShiftedDonorBuffer(
		sampling.sourceSnapshot.data,
		dstBuf.width,
		dstBuf.height,
		dLocalX,
		dLocalY
	)

	const solved = await runPoissonPatchAsync(
		dstBuf.data,
		donorRgba,
		mask,
		dstBuf.width,
		dstBuf.height,
		{
			diffusion: st.healDiffusion,
			blendMode: st.retouchBlendMode,
			referenceBgRgba: sampling.referenceBg.data
		}
	)

	const outCanvas = rgbaToCanvas(solved, dstBuf.width, dstBuf.height)
	const outUrl = outCanvas.toDataURL('image/png')
	compositor?.commitLayerSource(targetLayer.id, outUrl, outCanvas)
	updateCachedContentBoundsFromCanvas(
		targetLayer.id,
		outUrl,
		outCanvas,
		targetLayer.width,
		targetLayer.height
	)
	st.updateLayer(targetLayer.id, { srcDataUrl: outUrl }, true, 'Patch Tool')
	onDone?.()
}
