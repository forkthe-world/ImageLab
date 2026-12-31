// Lazy Local-First PDF.js Runtime Engine
// --------------------------------------
// Client-only module dynamically loading `pdfjs-dist` (Apache-2.0) and its local offline worker
// on demand — zero initial bundle overhead, zero external CDN requests, Browser + Tauri CSP safe.

import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist'
import { sniffAiFormat } from './vector/aiLegacyParser'
import {
	extractVectorLayersFromPdfOpList,
	type PdfOcgInfo,
	type PdfOpsTable
} from './vector/pdfVectorExtractor'
import type { Matrix2D } from './vector/vectorTypes'
import {
	computePdfBleedMm,
	computePdfPagePixelSize,
	extractPdfBoxesByPageFromBytes,
	groupPdfTextItemsIntoLines,
	resolvePdfBoxForKind,
	type PdfBackdropMode,
	type PdfBoxRectPt,
	type PdfContentMode,
	type PdfCropBoxKind,
	type PdfEmbeddedImageAsset,
	type PdfExtractedTextLine,
	type PdfPageMeta,
	type PdfParsedBoxes,
	type PdfRawTextRun,
	type PdfRenderedPagePayload
} from './pdfImportMath'

type PdfJsModule = typeof import('pdfjs-dist')

let pdfJsPromise: Promise<PdfJsModule> | null = null

export class PdfPasswordRequiredError extends Error {
	readonly incorrect: boolean
	constructor(incorrect: boolean) {
		super(incorrect ? 'Incorrect PDF password' : 'This PDF is password-protected')
		this.name = 'PdfPasswordRequiredError'
		this.incorrect = incorrect
	}
}

async function loadPdfJs(): Promise<PdfJsModule> {
	if (!pdfJsPromise) {
		pdfJsPromise = import('pdfjs-dist').then((mod) => {
			if (!mod.GlobalWorkerOptions.workerSrc) {
				mod.GlobalWorkerOptions.workerSrc = new URL(
					'pdfjs-dist/build/pdf.worker.min.mjs',
					import.meta.url
				).href
			}
			return mod
		})
	}
	return pdfJsPromise
}

export interface PdfRenderPageOptions {
	dpi: number
	cropBox: PdfCropBoxKind
	backdrop: PdfBackdropMode
	contentMode: PdfContentMode
}

export interface PdfSessionHandle {
	readonly numPages: number
	readonly title: string | null
	readonly isIllustratorStub: boolean
	readonly ocgLayerNames: string[]
	getPageMeta: (pageNum: number) => Promise<PdfPageMeta>
	renderPageThumbnail: (pageNum: number, maxEdgePx?: number) => Promise<string>
	renderPageForImport: (
		pageNum: number,
		opts: PdfRenderPageOptions
	) => Promise<PdfRenderedPagePayload>
	extractEmbeddedImages: (
		pageNums: readonly number[],
		onProgress?: (done: number, total: number) => void,
		signal?: AbortSignal
	) => Promise<PdfEmbeddedImageAsset[]>
	destroy: () => Promise<void>
}

interface RawPdfImageObj {
	width?: number
	height?: number
	bitmap?: ImageBitmap
	data?: Uint8ClampedArray | Uint8Array
	kind?: number
}

function pdfImageObjToDataUrl(obj: RawPdfImageObj): {
	width: number
	height: number
	dataUrl: string
} | null {
	const w = Math.round(obj.width ?? obj.bitmap?.width ?? 0)
	const h = Math.round(obj.height ?? obj.bitmap?.height ?? 0)
	if (w < 16 || h < 16 || w > 12000 || h > 12000) return null

	const canvas = document.createElement('canvas')
	canvas.width = w
	canvas.height = h
	const ctx = canvas.getContext('2d')
	if (!ctx) return null

	if (obj.bitmap) {
		ctx.drawImage(obj.bitmap, 0, 0, w, h)
		return { width: w, height: h, dataUrl: canvas.toDataURL('image/png') }
	}

	if (obj.data && obj.data.length > 0) {
		const rgba = new Uint8ClampedArray(w * h * 4)
		const pxCount = w * h
		if (obj.data.length === pxCount * 4) {
			rgba.set(obj.data)
		} else if (obj.data.length === pxCount * 3) {
			for (let i = 0, j = 0; i < pxCount; i++, j += 3) {
				const o = i * 4
				rgba[o] = obj.data[j]!
				rgba[o + 1] = obj.data[j + 1]!
				rgba[o + 2] = obj.data[j + 2]!
				rgba[o + 3] = 255
			}
		} else if (obj.data.length === pxCount) {
			for (let i = 0; i < pxCount; i++) {
				const o = i * 4
				const g = obj.data[i]!
				rgba[o] = g
				rgba[o + 1] = g
				rgba[o + 2] = g
				rgba[o + 3] = 255
			}
		} else if (obj.kind === 1) {
			// 1bpp monochrome mask
			const rowBytes = Math.ceil(w / 8)
			for (let y = 0; y < h; y++) {
				for (let x = 0; x < w; x++) {
					const bit = (obj.data[y * rowBytes + (x >> 3)]! >> (7 - (x & 7))) & 1
					const v = bit ? 255 : 0
					const o = (y * w + x) * 4
					rgba[o] = v
					rgba[o + 1] = v
					rgba[o + 2] = v
					rgba[o + 3] = 255
				}
			}
		} else {
			return null
		}
		ctx.putImageData(new ImageData(rgba, w, h), 0, 0)
		return { width: w, height: h, dataUrl: canvas.toDataURL('image/png') }
	}
	return null
}

function resolvePageObj(page: PDFPageProxy, key: string): Promise<RawPdfImageObj | null> {
	return new Promise((resolve) => {
		const isCommon = key.startsWith('g_')
		const store = isCommon ? page.commonObjs : page.objs
		try {
			if (store.has(key)) {
				resolve((store.get(key) as RawPdfImageObj) ?? null)
				return
			}
		} catch {
			// fall through to callback API
		}
		let settled = false
		const timer = setTimeout(() => {
			if (!settled) {
				settled = true
				resolve(null)
			}
		}, 1200)
		try {
			store.get(key, (val: unknown) => {
				if (!settled) {
					settled = true
					clearTimeout(timer)
					resolve((val as RawPdfImageObj) ?? null)
				}
			})
		} catch {
			if (!settled) {
				settled = true
				clearTimeout(timer)
				resolve(null)
			}
		}
	})
}

async function extractPageTextLines(
	pdfjs: PdfJsModule,
	page: PDFPageProxy,
	viewport: ReturnType<PDFPageProxy['getViewport']>,
	cropOriginX: number,
	cropOriginY: number
): Promise<PdfExtractedTextLine[]> {
	const tc = await page.getTextContent()
	const runs: PdfRawTextRun[] = []
	for (const item of tc.items) {
		if (!('str' in item) || typeof item.str !== 'string') continue
		if (!item.str.trim()) continue
		const tx = pdfjs.Util.transform(viewport.transform, item.transform)
		const fontSize = Math.max(4, Math.hypot(tx[2]!, tx[3]!))
		const x = tx[4]! - cropOriginX
		const baselineY = tx[5]! - cropOriginY
		const topY = baselineY - fontSize * 0.85
		const width = Math.max(1, item.width * viewport.scale)
		const height = Math.max(fontSize, item.height * viewport.scale)
		const styleMeta = tc.styles?.[item.fontName]
		runs.push({
			str: item.str,
			x,
			y: topY,
			width,
			height,
			fontSize,
			fontName: `${item.fontName ?? ''} ${styleMeta?.fontFamily ?? ''}`.trim()
		})
	}
	return groupPdfTextItemsIntoLines(runs)
}

export async function openPdfSession(
	rawBytes: Uint8Array,
	password?: string
): Promise<PdfSessionHandle> {
	const pdfjs = await loadPdfJs()
	const isIllustratorStub = sniffAiFormat(rawBytes) === 'cc-no-pdf-stub'
	const parsedBoxes = extractPdfBoxesByPageFromBytes(rawBytes)
	const loadingTask = pdfjs.getDocument({
		data: rawBytes.slice(),
		password: password || undefined,
		useSystemFonts: true
	})

	let doc: PDFDocumentProxy
	try {
		doc = await loadingTask.promise
	} catch (err: unknown) {
		const e = err as { name?: string; code?: number }
		if (e?.name === 'PasswordException') {
			const incorrect = e.code === pdfjs.PasswordResponses.INCORRECT_PASSWORD
			throw new PdfPasswordRequiredError(incorrect)
		}
		throw err instanceof Error ? err : new Error('Failed to open PDF document')
	}

	let title: string | null = null
	try {
		const meta = await doc.getMetadata()
		const info = meta?.info as { Title?: unknown } | undefined
		if (typeof info?.Title === 'string' && info.Title.trim()) {
			title = info.Title.trim()
		}
	} catch {
		title = null
	}

	// Read Optional Content Groups (Illustrator top-level named layers)
	const ocgMap = new Map<string, PdfOcgInfo>()
	const ocgLayerNames: string[] = []
	try {
		const ocConfig = await doc.getOptionalContentConfig()
		const entries: Array<[string, { name?: string | null; visible?: boolean }]> = []
		if (ocConfig && typeof (ocConfig as Iterable<unknown>)[Symbol.iterator] === 'function') {
			for (const [id, grp] of ocConfig as unknown as Iterable<
				[string, { name?: string | null; visible?: boolean }]
			>) {
				entries.push([String(id), grp])
			}
		} else {
			const legacyGroups = (
				ocConfig as unknown as {
					getGroups?: () => Record<string, { name?: string | null; visible?: boolean }> | null
				}
			)?.getGroups?.()
			if (legacyGroups) {
				for (const [id, grp] of Object.entries(legacyGroups)) {
					entries.push([id, grp])
				}
			}
		}
		for (const [id, grp] of entries) {
			const name = typeof grp?.name === 'string' && grp.name.trim() ? grp.name.trim() : id
			const visible = grp?.visible !== false
			ocgMap.set(id, { id, name, visible })
			if (!ocgLayerNames.includes(name)) ocgLayerNames.push(name)
		}
	} catch {
		// Optional Content Groups absent or unsupported on this PDF
	}

	const metaCache = new Map<number, PdfPageMeta>()

	const getPageMeta = async (pageNum: number): Promise<PdfPageMeta> => {
		const cached = metaCache.get(pageNum)
		if (cached) return cached
		const page = await doc.getPage(pageNum)
		const vp1 = page.getViewport({ scale: 1 })
		const rawView = page.view
		const viewBox: PdfBoxRectPt = [
			rawView[0] ?? 0,
			rawView[1] ?? 0,
			rawView[2] ?? vp1.width,
			rawView[3] ?? vp1.height
		]
		const boxes: PdfParsedBoxes = parsedBoxes[pageNum - 1] ?? {}
		const bleedMm = computePdfBleedMm(boxes.trimBox, boxes.bleedBox)
		const meta: PdfPageMeta = {
			pageNumber: pageNum,
			widthPt: Number(vp1.width.toFixed(2)),
			heightPt: Number(vp1.height.toFixed(2)),
			rotation: page.rotate ?? 0,
			viewBox,
			boxes,
			hasTrimBox: Boolean(boxes.trimBox),
			hasBleedBox: Boolean(boxes.bleedBox),
			bleedMm
		}
		metaCache.set(pageNum, meta)
		return meta
	}

	const renderPageThumbnail = async (pageNum: number, maxEdgePx = 220): Promise<string> => {
		const page = await doc.getPage(pageNum)
		const vp1 = page.getViewport({ scale: 1 })
		const scale = Math.min(2, maxEdgePx / Math.max(1, vp1.width, vp1.height))
		const viewport = page.getViewport({ scale })
		const canvas = document.createElement('canvas')
		canvas.width = Math.max(1, Math.round(viewport.width))
		canvas.height = Math.max(1, Math.round(viewport.height))
		await page.render({
			canvas,
			viewport,
			background: '#ffffff'
		}).promise
		return canvas.toDataURL('image/jpeg', 0.82)
	}

	const renderPageForImport = async (
		pageNum: number,
		opts: PdfRenderPageOptions
	): Promise<PdfRenderedPagePayload> => {
		const meta = await getPageMeta(pageNum)
		const page = await doc.getPage(pageNum)
		const targetBox = resolvePdfBoxForKind(meta, opts.cropBox)
		const isRotated90 = ((meta.rotation % 180) + 180) % 180 === 90
		const boxW = Math.max(1, targetBox[2] - targetBox[0])
		const boxH = Math.max(1, targetBox[3] - targetBox[1])
		const targetWPt = isRotated90 ? boxH : boxW
		const targetHPt = isRotated90 ? boxW : boxH
		const sized = computePdfPagePixelSize(targetWPt, targetHPt, opts.dpi)

		// Render the page's visible viewport at target scale, then crop to requested PDF box if narrower
		const viewport = page.getViewport({ scale: sized.scale })
		const fullW = Math.max(1, Math.round(viewport.width))
		const fullH = Math.max(1, Math.round(viewport.height))
		const [p1x, p1y] = viewport.convertToViewportPoint(targetBox[0], targetBox[1])
		const [p2x, p2y] = viewport.convertToViewportPoint(targetBox[2], targetBox[3])
		const cx0 = Math.max(0, Math.min(fullW - 1, Math.round(Math.min(p1x, p2x))))
		const cy0 = Math.max(0, Math.min(fullH - 1, Math.round(Math.min(p1y, p2y))))
		const cx1 = Math.max(cx0 + 1, Math.min(fullW, Math.round(Math.max(p1x, p2x))))
		const cy1 = Math.max(cy0 + 1, Math.min(fullH, Math.round(Math.max(p1y, p2y))))
		const cropW = cx1 - cx0
		const cropH = cy1 - cy0
		const needsCrop =
			Math.abs(cropW - fullW) > 1 || Math.abs(cropH - fullH) > 1 || cx0 > 0 || cy0 > 0
		const cropOriginX = needsCrop ? cx0 : 0
		const cropOriginY = needsCrop ? cy0 : 0
		const outW = needsCrop ? cropW : fullW
		const outH = needsCrop ? cropH : fullH

		const renderRasterBackdrop = async (): Promise<string> => {
			const fullCanvas = document.createElement('canvas')
			fullCanvas.width = fullW
			fullCanvas.height = fullH
			await page.render({
				canvas: fullCanvas,
				viewport,
				background: opts.backdrop === 'transparent' ? 'rgba(0,0,0,0)' : '#ffffff'
			}).promise

			let finalCanvas = fullCanvas
			if (needsCrop) {
				const cropped = document.createElement('canvas')
				cropped.width = cropW
				cropped.height = cropH
				const cctx = cropped.getContext('2d')
				if (cctx) {
					if (opts.backdrop === 'white') {
						cctx.fillStyle = '#ffffff'
						cctx.fillRect(0, 0, cropW, cropH)
					}
					cctx.drawImage(fullCanvas, cx0, cy0, cropW, cropH, 0, 0, cropW, cropH)
					finalCanvas = cropped
				}
			}
			return finalCanvas.toDataURL('image/png')
		}

		const bleedMm = opts.cropBox === 'bleed' || opts.cropBox === 'media' ? meta.bleedMm : null

		if (opts.contentMode === 'vectors') {
			const [opList, textLines] = await Promise.all([
				page.getOperatorList(),
				extractPageTextLines(pdfjs, page, viewport, cropOriginX, cropOriginY)
			])
			const vpTx = viewport.transform as unknown as Matrix2D
			const vecRes = extractVectorLayersFromPdfOpList({
				fnArray: opList.fnArray,
				argsArray: opList.argsArray as unknown[][],
				ops: pdfjs.OPS as unknown as PdfOpsTable,
				viewportTransform: vpTx,
				pageWidthPx: outW,
				pageHeightPx: outH,
				pageNumber: pageNum,
				cropOriginX,
				cropOriginY,
				ocgMap,
				defaultLayerName: `Artboard ${pageNum}`
			})
			const needsFallbackRaster = vecRes.layers.length === 0 || vecRes.stats.hadComplexShading
			const srcDataUrl = needsFallbackRaster ? await renderRasterBackdrop() : ''
			return {
				pageNumber: pageNum,
				widthPx: outW,
				heightPx: outH,
				widthPt: targetWPt,
				heightPt: targetHPt,
				dpi: sized.effectiveDpi,
				bleedMm,
				srcDataUrl,
				textLines,
				vectorLayers: vecRes.layers,
				vectorStats: vecRes.stats
			}
		}

		const srcDataUrl = await renderRasterBackdrop()
		const textLines =
			opts.contentMode === 'raster-and-text'
				? await extractPageTextLines(pdfjs, page, viewport, cropOriginX, cropOriginY)
				: []

		return {
			pageNumber: pageNum,
			widthPx: outW,
			heightPx: outH,
			widthPt: targetWPt,
			heightPt: targetHPt,
			dpi: sized.effectiveDpi,
			bleedMm,
			srcDataUrl,
			textLines
		}
	}

	const extractEmbeddedImages = async (
		pageNums: readonly number[],
		onProgress?: (done: number, total: number) => void,
		signal?: AbortSignal
	): Promise<PdfEmbeddedImageAsset[]> => {
		const seenKeys = new Set<string>()
		const out: PdfEmbeddedImageAsset[] = []
		const ops = pdfjs.OPS
		let inlineIdx = 0

		for (let i = 0; i < pageNums.length; i++) {
			if (signal?.aborted) break
			const pNum = pageNums[i]!
			const page = await doc.getPage(pNum)
			const opList = await page.getOperatorList()

			for (let k = 0; k < opList.fnArray.length; k++) {
				if (signal?.aborted) break
				const fn = opList.fnArray[k]
				const args = opList.argsArray[k] as unknown[] | undefined
				if (!args) continue

				if (fn === ops.paintImageXObject || fn === ops.paintImageXObjectRepeat) {
					const objKey = typeof args[0] === 'string' ? args[0] : null
					if (!objKey || seenKeys.has(objKey)) continue
					seenKeys.add(objKey)
					const imgObj = await resolvePageObj(page, objKey)
					if (!imgObj) continue
					const encoded = pdfImageObjToDataUrl(imgObj)
					if (!encoded) continue
					out.push({
						id: `pdfimg-${objKey}`,
						pageNumber: pNum,
						width: encoded.width,
						height: encoded.height,
						srcDataUrl: encoded.dataUrl,
						label: `Image ${out.length + 1} (p.${pNum})`
					})
				} else if (fn === ops.paintInlineImageXObject) {
					const imgObj = args[0] as RawPdfImageObj | undefined
					if (!imgObj) continue
					const encoded = pdfImageObjToDataUrl(imgObj)
					if (!encoded) continue
					inlineIdx++
					out.push({
						id: `pdfimg-inline-${pNum}-${inlineIdx}`,
						pageNumber: pNum,
						width: encoded.width,
						height: encoded.height,
						srcDataUrl: encoded.dataUrl,
						label: `Image ${out.length + 1} (p.${pNum})`
					})
				}
			}

			onProgress?.(i + 1, pageNums.length)
		}

		return out
	}

	return {
		numPages: doc.numPages,
		title,
		isIllustratorStub,
		ocgLayerNames,
		getPageMeta,
		renderPageThumbnail,
		renderPageForImport,
		extractEmbeddedImages,
		destroy: async () => {
			try {
				await loadingTask.destroy()
			} catch {
				// ignore worker teardown errors
			}
		}
	}
}
