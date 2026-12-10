// Byte-Preserving Mask Composite
// ------------------------------
// Description: Strictly preserves original (R, G, B, A) bytes wherever effective mask weight is 0.

export interface MaskCompositeOptions {
	invert?: boolean
	featherPx?: number
}

function boxBlurAlpha(
	alpha: Uint8ClampedArray,
	width: number,
	height: number,
	radius: number
): Uint8ClampedArray {
	const r = Math.max(1, Math.min(32, Math.round(radius)))
	const tmp = new Float32Array(width * height)
	const out = new Uint8ClampedArray(width * height)
	const win = r * 2 + 1

	for (let y = 0; y < height; y++) {
		const row = y * width
		let sum = 0
		for (let dx = -r; dx <= r; dx++) {
			const cx = Math.min(width - 1, Math.max(0, dx))
			sum += alpha[row + cx]
		}
		for (let x = 0; x < width; x++) {
			tmp[row + x] = sum / win
			const prevX = Math.max(0, x - r)
			const nextX = Math.min(width - 1, x + r + 1)
			sum += alpha[row + nextX] - alpha[row + prevX]
		}
	}

	for (let x = 0; x < width; x++) {
		let sum = 0
		for (let dy = -r; dy <= r; dy++) {
			const cy = Math.min(height - 1, Math.max(0, dy))
			sum += tmp[cy * width + x]
		}
		for (let y = 0; y < height; y++) {
			out[y * width + x] = Math.min(255, Math.max(0, Math.round(sum / win)))
			const prevY = Math.max(0, y - r)
			const nextY = Math.min(height - 1, y + r + 1)
			sum += tmp[nextY * width + x] - tmp[prevY * width + x]
		}
	}

	return out
}

export function compositeMaskedRgba(
	original: Uint8ClampedArray,
	edited: Uint8ClampedArray,
	maskAlpha: Uint8ClampedArray,
	width: number,
	height: number,
	options: MaskCompositeOptions = {}
): Uint8ClampedArray {
	const pixelCount = width * height
	const expectedBytes = pixelCount * 4
	if (original.length !== expectedBytes || edited.length !== expectedBytes) {
		throw new Error('Original and edited RGBA buffers must match width * height * 4')
	}
	if (maskAlpha.length !== pixelCount && maskAlpha.length !== expectedBytes) {
		throw new Error('Mask buffer must be width * height or width * height * 4')
	}

	const rawAlpha = new Uint8ClampedArray(pixelCount)
	const isRgbaMask = maskAlpha.length === expectedBytes
	for (let i = 0; i < pixelCount; i++) {
		let v = isRgbaMask ? Math.round((maskAlpha[i * 4] * maskAlpha[i * 4 + 3]) / 255) : maskAlpha[i]
		if (options.invert) v = 255 - v
		rawAlpha[i] = v
	}

	const weights =
		options.featherPx && options.featherPx > 0
			? boxBlurAlpha(rawAlpha, width, height, options.featherPx)
			: rawAlpha

	const result = new Uint8ClampedArray(expectedBytes)
	for (let i = 0; i < pixelCount; i++) {
		const wByte = weights[i]
		const off = i * 4
		if (wByte === 0) {
			// Strict byte-preservation invariant for unmasked pixels
			result[off] = original[off]
			result[off + 1] = original[off + 1]
			result[off + 2] = original[off + 2]
			result[off + 3] = original[off + 3]
		} else if (wByte === 255) {
			result[off] = edited[off]
			result[off + 1] = edited[off + 1]
			result[off + 2] = edited[off + 2]
			result[off + 3] = edited[off + 3]
		} else {
			const t = wByte / 255
			const invT = 1 - t
			result[off] = Math.round(original[off] * invT + edited[off] * t)
			result[off + 1] = Math.round(original[off + 1] * invT + edited[off + 1] * t)
			result[off + 2] = Math.round(original[off + 2] * invT + edited[off + 2] * t)
			result[off + 3] = Math.round(original[off + 3] * invT + edited[off + 3] * t)
		}
	}

	return result
}

export function preserveAlphaChannelRgba(
	originalRgba: Uint8ClampedArray,
	editedRgba: Uint8ClampedArray
): Uint8ClampedArray {
	if (originalRgba.length !== editedRgba.length) {
		throw new Error('Original and edited RGBA buffers must match in length')
	}
	const out = new Uint8ClampedArray(editedRgba.length)
	for (let i = 0; i < editedRgba.length; i += 4) {
		out[i] = editedRgba[i]
		out[i + 1] = editedRgba[i + 1]
		out[i + 2] = editedRgba[i + 2]
		out[i + 3] = originalRgba[i + 3]
	}
	return out
}

async function loadUrlPixels(
	url: string,
	width: number,
	height: number
): Promise<Uint8ClampedArray> {
	const img = new Image()
	img.crossOrigin = 'anonymous'
	await new Promise<void>((resolve, reject) => {
		img.onload = () => resolve()
		img.onerror = () => reject(new Error('Failed to load image for mask composite'))
		img.src = url
	})
	const canvas = document.createElement('canvas')
	canvas.width = width
	canvas.height = height
	const ctx = canvas.getContext('2d')
	if (!ctx) throw new Error('Canvas2D unavailable')
	ctx.drawImage(img, 0, 0, width, height)
	return ctx.getImageData(0, 0, width, height).data
}

export async function applyBytePreservingMask(
	originalUrl: string,
	editedUrl: string,
	maskUrl: string,
	width: number,
	height: number,
	options: MaskCompositeOptions = {}
): Promise<string> {
	const [orig, edit, mask] = await Promise.all([
		loadUrlPixels(originalUrl, width, height),
		loadUrlPixels(editedUrl, width, height),
		loadUrlPixels(maskUrl, width, height)
	])
	const merged = compositeMaskedRgba(orig, edit, mask, width, height, options)
	const canvas = document.createElement('canvas')
	canvas.width = width
	canvas.height = height
	const ctx = canvas.getContext('2d')
	if (!ctx) throw new Error('Canvas2D unavailable')
	const imgData = new ImageData(new Uint8ClampedArray(merged), width, height)
	ctx.putImageData(imgData, 0, 0)
	return canvas.toDataURL('image/png')
}

export async function applyAlphaLockPreserve(
	originalUrl: string,
	editedUrl: string,
	width: number,
	height: number
): Promise<string> {
	const [orig, edit] = await Promise.all([
		loadUrlPixels(originalUrl, width, height),
		loadUrlPixels(editedUrl, width, height)
	])
	const merged = preserveAlphaChannelRgba(orig, edit)
	const canvas = document.createElement('canvas')
	canvas.width = width
	canvas.height = height
	const ctx = canvas.getContext('2d')
	if (!ctx) throw new Error('Canvas2D unavailable')
	const imgData = new ImageData(new Uint8ClampedArray(merged), width, height)
	ctx.putImageData(imgData, 0, 0)
	return canvas.toDataURL('image/png')
}
