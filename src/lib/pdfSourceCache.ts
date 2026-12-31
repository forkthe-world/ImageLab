// In-Memory PDF Source Session Cache & Non-Destructive DPI Re-Render Math
// ------------------------------------------------------------------------
// Retains raw bytes of recently imported PDFs strictly in browser RAM (never serialized
// into .ilb archives) so artists can upgrade or downgrade any imported PDF page—or every
// page in a multi-page publication—between 72 / 150 / 300 / 600 DPI in one click without
// shifting artboards, guides, text, or overlay layers.

import type { Layer, PdfLayerSourceMeta } from './types'

export interface CachedPdfSourceEntry {
	sourceId: string
	fileName: string
	bytes: Uint8Array
	password?: string
}

const MAX_CACHED_PDF_SOURCES = 12
const pdfSourceMap = new Map<string, CachedPdfSourceEntry>()

export function registerPdfSourceBytes(
	fileName: string,
	bytes: Uint8Array,
	password?: string
): string {
	const sourceId = `pdfsrc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
	// Copy to protect against detached worker ArrayBuffers
	const safeCopy = bytes.slice()
	pdfSourceMap.set(sourceId, { sourceId, fileName, bytes: safeCopy, password })
	while (pdfSourceMap.size > MAX_CACHED_PDF_SOURCES) {
		const oldestKey = pdfSourceMap.keys().next().value
		if (oldestKey) pdfSourceMap.delete(oldestKey)
		else break
	}
	return sourceId
}

export function getPdfSourceEntry(sourceId: string): CachedPdfSourceEntry | null {
	return pdfSourceMap.get(sourceId) ?? null
}

export function clearPdfSourceCache(): void {
	pdfSourceMap.clear()
}

/**
 * Computes an in-place layer patch when re-rendering a PDF page layer to a new DPI,
 * preserving its exact visual artboard footprint `(width * scaleX, height * scaleY)`
 * so overlaid typography, frames, and page geometry never shift by a single pixel.
 */
export function computePdfRerenderLayerPatch(
	layer: Pick<Layer, 'width' | 'height' | 'scaleX' | 'scaleY' | 'pdfSource'>,
	rendered: { widthPx: number; heightPx: number; dpi: number; srcDataUrl: string }
): Partial<Layer> {
	const drawnW = layer.width * layer.scaleX
	const drawnH = layer.height * layer.scaleY
	const nextW = Math.max(1, rendered.widthPx)
	const nextH = Math.max(1, rendered.heightPx)
	const nextScaleX = Number((drawnW / nextW).toFixed(6))
	const nextScaleY = Number((drawnH / nextH).toFixed(6))
	const nextPdfSource: PdfLayerSourceMeta | undefined = layer.pdfSource
		? { ...layer.pdfSource, dpi: rendered.dpi }
		: undefined

	return {
		srcDataUrl: rendered.srcDataUrl,
		width: nextW,
		height: nextH,
		scaleX: nextScaleX,
		scaleY: nextScaleY,
		...(nextPdfSource ? { pdfSource: nextPdfSource } : {})
	}
}
