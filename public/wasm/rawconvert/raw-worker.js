/* ImageLab Camera RAW Web Worker (LibRaw 0.22 WASM via rawconvert-core)
 * Runs off-main-thread: fast embedded JPEG preview + EXIF extraction, and
 * true 16-bit -> linear scene-referred RGBA16F half-float decoding.
 */
'use strict'

var coreModulePromise = null

function getCoreModule() {
	if (!coreModulePromise) {
		importScripts('/wasm/rawconvert/rawconvert-core.js')
		coreModulePromise = self.createRawConvertCore({
			locateFile: function (p) {
				return p.endsWith('.wasm') ? '/wasm/rawconvert/rawconvert-core.wasm' : p
			}
		})
	}
	return coreModulePromise
}

function formatShutter(shutter) {
	if (!shutter || !isFinite(shutter) || shutter <= 0) return undefined
	if (shutter >= 0.5) return shutter.toFixed(1).replace(/\.0$/, '') + 's'
	return '1/' + Math.max(1, Math.round(1 / shutter)) + 's'
}

var f32Buf = new Float32Array(1)
var u32Buf = new Uint32Array(f32Buf.buffer)

function float32ToFloat16(val) {
	if (!isFinite(val)) return 0
	f32Buf[0] = val
	var bits = u32Buf[0]
	var sign = (bits >>> 16) & 0x8000
	var exp = ((bits >>> 23) & 0xff) - 127 + 15
	var mant = bits & 0x007fffff
	if (exp <= 0) {
		if (exp < -10) return sign
		mant = (mant | 0x00800000) >>> (1 - exp)
		return sign | ((mant + 0x00001000) >>> 13)
	}
	if (exp >= 31) return sign | 0x7bff
	return sign | (exp << 10) | ((mant + 0x00001000) >>> 13)
}

// Precompute 16-bit sRGB -> linear float32 LUT (exact IEC 61966-2-1, 65536 entries)
var SRGB16_TO_LINEAR = null
function getSrgb16Lut() {
	if (SRGB16_TO_LINEAR) return SRGB16_TO_LINEAR
	var lut = new Float32Array(65536)
	for (var i = 0; i < 65536; i++) {
		var s = i / 65535
		lut[i] = s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4)
	}
	SRGB16_TO_LINEAR = lut
	return lut
}

function mapExif(info, filename) {
	var ext = (filename || '').split('.').pop()
	var fmt = info.rawFormat || (ext ? ext.toUpperCase() : 'RAW')
	return {
		format: fmt,
		make: info.cameraMake || undefined,
		model: info.cameraModel || undefined,
		lens: info.lens || undefined,
		iso: info.isoSpeed > 0 ? Math.round(info.isoSpeed) : undefined,
		shutterSpeed: formatShutter(info.shutter),
		aperture: info.aperture > 0 ? Number(info.aperture.toFixed(1)) : undefined,
		focalLengthMm: info.focalLength > 0 ? Math.round(info.focalLength) : undefined,
		dateTaken: info.timestamp || undefined,
		orientation: info.orientation || 1,
		rawWidth: info.width || info.rawWidth || 0,
		rawHeight: info.height || info.rawHeight || 0,
		bitDepth: info.bitsPerSample || 14
	}
}

function resizeLinearRgbToHalfRgba(src16, srcW, srcH, colors, maxEdge) {
	var lut = getSrgb16Lut()
	var dstW = srcW
	var dstH = srcH
	if (maxEdge > 0 && Math.max(srcW, srcH) > maxEdge) {
		var scale = maxEdge / Math.max(srcW, srcH)
		dstW = Math.max(1, Math.round(srcW * scale))
		dstH = Math.max(1, Math.round(srcH * scale))
	}

	var out = new Uint16Array(dstW * dstH * 4)
	var oneHalf = float32ToFloat16(1.0)
	var stride = Math.max(3, colors)

	if (dstW === srcW && dstH === srcH) {
		var total = srcW * srcH
		for (var p = 0; p < total; p++) {
			var si = p * stride
			var di = p * 4
			out[di] = float32ToFloat16(lut[src16[si]])
			out[di + 1] = float32ToFloat16(lut[src16[si + 1]])
			out[di + 2] = float32ToFloat16(lut[src16[si + 2]])
			out[di + 3] = oneHalf
		}
		return { width: dstW, height: dstH, halfFloatRgba: out }
	}

	// Area box downscale in linear light (zero aliasing, zero dark gamma fringes)
	var scaleX = srcW / dstW
	var scaleY = srcH / dstH
	for (var y = 0; y < dstH; y++) {
		var y0 = Math.floor(y * scaleY)
		var y1 = Math.min(srcH, Math.max(y0 + 1, Math.ceil((y + 1) * scaleY)))
		for (var x = 0; x < dstW; x++) {
			var x0 = Math.floor(x * scaleX)
			var x1 = Math.min(srcW, Math.max(x0 + 1, Math.ceil((x + 1) * scaleX)))
			var rSum = 0
			var gSum = 0
			var bSum = 0
			var cnt = 0
			for (var sy = y0; sy < y1; sy++) {
				var rowOff = sy * srcW
				for (var sx = x0; sx < x1; sx++) {
					var idx = (rowOff + sx) * stride
					rSum += lut[src16[idx]]
					gSum += lut[src16[idx + 1]]
					bSum += lut[src16[idx + 2]]
					cnt++
				}
			}
			var inv = cnt > 0 ? 1 / cnt : 1
			var di2 = (y * dstW + x) * 4
			out[di2] = float32ToFloat16(rSum * inv)
			out[di2 + 1] = float32ToFloat16(gSum * inv)
			out[di2 + 2] = float32ToFloat16(bSum * inv)
			out[di2 + 3] = oneHalf
		}
	}
	return { width: dstW, height: dstH, halfFloatRgba: out }
}

self.onmessage = async function (ev) {
	var msg = ev.data
	var id = msg.id
	try {
		var mod = await getCoreModule()
		var proc = new mod.RawProcessor()
		var ext = (msg.filename || 'raw').split('.').pop().toLowerCase() || 'raw'
		var inPath = '/tmp/in_' + id + '.' + ext
		var bytes = new Uint8Array(msg.buffer)
		mod.FS.writeFile(inPath, bytes)

		try {
			if (!proc.loadFromFile(inPath)) {
				throw new Error(proc.getLastError() || 'Unsupported or corrupt RAW file')
			}
			var info = proc.getMetadata()
			var exif = mapExif(info, msg.filename)

			if (msg.op === 'preview') {
				var thumbPath = '/tmp/th_' + id + '.jpg'
				var thumbBytes = null
				var thumbMime = 'image/jpeg'
				if (proc.extractThumbnail(thumbPath)) {
					try {
						var tInfo = proc.getThumbnailInfo()
						var rawThumb = mod.FS.readFile(thumbPath)
						if (tInfo.format === 1 && rawThumb.length > 64) {
							thumbBytes = new Uint8Array(rawThumb)
						}
					} finally {
						try {
							mod.FS.unlink(thumbPath)
						} catch (_e) {}
					}
				}
				var transfers = thumbBytes ? [thumbBytes.buffer] : []
				self.postMessage(
					{ id: id, ok: true, exif: exif, thumbBytes: thumbBytes, thumbMime: thumbMime },
					transfers
				)
				return
			}

			// Full or Working-Proxy 16-bit Linear Decode
			var maxEdge = msg.maxEdge || 0
			var useHalf = maxEdge > 0 && Math.max(info.width || 0, info.height || 0) > maxEdge * 1.8
			var opts = {
				colorSpace: 1, // sRGB primaries
				interpolation: 3, // AHD demosaic
				outputBps: 16,
				halfSize: useHalf,
				autoWhiteBalance: false,
				cameraWhiteBalance: true,
				brightness: 1.0,
				highlightMode: 2, // Blend highlight recovery (preserves highlight rolloff)
				noiseReduction: 0,
				medianPasses: 0
			}
			if (!proc.process(opts)) {
				throw new Error(proc.getLastError() || 'RAW develop failed')
			}
			var pInfo = proc.getProcessedImageInfo()
			var outPath = '/tmp/out_' + id + '.raw'
			if (!proc.exportProcessed(outPath)) {
				throw new Error(proc.getLastError() || 'RAW export buffer failed')
			}
			var rawOut
			try {
				rawOut = mod.FS.readFile(outPath)
			} finally {
				try {
					mod.FS.unlink(outPath)
				} catch (_e) {}
			}

			var aligned = new Uint8Array(rawOut.length)
			aligned.set(rawOut)
			var src16 = new Uint16Array(aligned.buffer)
			var packed = resizeLinearRgbToHalfRgba(
				src16,
				pInfo.width,
				pInfo.height,
				pInfo.colors || 3,
				maxEdge
			)

			// Also extract fast embedded JPEG preview bytes if available (for lightweight layer thumb)
			var thumbPath2 = '/tmp/th2_' + id + '.jpg'
			var previewJpeg = null
			if (proc.extractThumbnail(thumbPath2)) {
				try {
					var ti2 = proc.getThumbnailInfo()
					var tb2 = mod.FS.readFile(thumbPath2)
					if (ti2.format === 1 && tb2.length > 64) {
						previewJpeg = new Uint8Array(tb2)
					}
				} finally {
					try {
						mod.FS.unlink(thumbPath2)
					} catch (_e) {}
				}
			}

			var xfer = [packed.halfFloatRgba.buffer]
			if (previewJpeg) xfer.push(previewJpeg.buffer)
			self.postMessage(
				{
					id: id,
					ok: true,
					exif: exif,
					fullWidth: info.width || pInfo.width,
					fullHeight: info.height || pInfo.height,
					width: packed.width,
					height: packed.height,
					halfFloatRgba: packed.halfFloatRgba,
					previewJpeg: previewJpeg
				},
				xfer
			)
		} finally {
			try {
				mod.FS.unlink(inPath)
			} catch (_e) {}
			proc.reset()
			proc.delete()
		}
	} catch (err) {
		self.postMessage({
			id: id,
			ok: false,
			error: err && err.message ? err.message : String(err)
		})
	}
}

