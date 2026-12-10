// Export Dimension & Preview Helpers
// ----------------------------------
// Description: Pure byte formatting, export scale dimensions, and high-quality canvas resampling.

export type ExportScale = 0.5 | 1 | 2

export function formatByteSize(bytes: number): string {
	if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
	if (bytes < 1024) return `${Math.round(bytes)} B`
	if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
	return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

export function computeScaledExportDims(
	width: number,
	height: number,
	scale: ExportScale
): { width: number; height: number } {
	return {
		width: Math.max(1, Math.round(width * scale)),
		height: Math.max(1, Math.round(height * scale))
	}
}

export async function resampleBlobToScale(
	blob: Blob,
	targetW: number,
	targetH: number,
	mime: 'image/png' | 'image/jpeg' | 'image/webp',
	quality: number
): Promise<Blob> {
	if (typeof document === 'undefined' || typeof createImageBitmap !== 'function') {
		return blob
	}
	const bmp = await createImageBitmap(blob)
	try {
		const canvas = document.createElement('canvas')
		canvas.width = Math.max(1, Math.round(targetW))
		canvas.height = Math.max(1, Math.round(targetH))
		const ctx = canvas.getContext('2d')
		if (!ctx) return blob
		ctx.imageSmoothingEnabled = true
		ctx.imageSmoothingQuality = 'high'
		ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height)
		const out = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, mime, quality))
		return out ?? blob
	} finally {
		bmp.close()
	}
}

