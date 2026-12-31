// Deterministic Pixel-Art QA Engine (Faithful port of sprite_creator/backend/app/qa.py)
// -------------------------------------------------------------------------------------
// Pure RGBA quality checks: seamless edge score, footprint coverage, off-palette ratio,
// edge clipping, windmill/VFX overlay isolation, animation temporal drift & frame churn,
// front-view character eye symmetry, and auto-retry ranking.

import {
	flattenStyleBiblePalette,
	hexToRgb,
	normalizeHex,
	oklabDistance,
	srgbPixelToOklab
} from './oklabPalette'
import { computeBodySpineAndFoot, type RgbaBuffer } from './pixelPipeline'
import { resizeNearestRgba } from './spriteBlueprint'
import type { WorldQAReport } from './spriteCatalog'
import type { StyleBible } from './types'

export type QaFinding = readonly ['warn' | 'fail', string]

function percentileSorted(sorted: number[], pct: number): number {
	if (sorted.length === 0) return 0
	const pos = ((sorted.length - 1) * pct) / 100
	const lo = Math.floor(pos)
	const hi = Math.min(sorted.length - 1, Math.ceil(pos))
	const frac = pos - lo
	return sorted[lo]! * (1 - frac) + sorted[hi]! * frac
}

function medianSorted(sorted: number[]): number {
	return percentileSorted(sorted, 50)
}

/** 0..100 OKLab continuity score between opposite edges of a seamless tile (100 = perfect). */
export function computeSeamScoreRgba(tile: RgbaBuffer): number {
	const { width: w, height: h, data } = tile
	if (w < 2 || h < 2) return 100
	let lrSum = 0
	for (let y = 0; y < h; y++) {
		const o0 = (y * w + 0) * 4
		const o1 = (y * w + (w - 1)) * 4
		const [L0, a0, b0] = srgbPixelToOklab(data[o0]!, data[o0 + 1]!, data[o0 + 2]!)
		const [L1, a1, b1] = srgbPixelToOklab(data[o1]!, data[o1 + 1]!, data[o1 + 2]!)
		lrSum += oklabDistance(L0, a0, b0, L1, a1, b1)
	}
	let tbSum = 0
	for (let x = 0; x < w; x++) {
		const o0 = x * 4
		const o1 = ((h - 1) * w + x) * 4
		const [L0, a0, b0] = srgbPixelToOklab(data[o0]!, data[o0 + 1]!, data[o0 + 2]!)
		const [L1, a1, b1] = srgbPixelToOklab(data[o1]!, data[o1 + 1]!, data[o1 + 2]!)
		tbSum += oklabDistance(L0, a0, b0, L1, a1, b1)
	}
	const avgDiff = (lrSum / h + tbSum / w) * 0.5
	const score = Math.max(0, Math.min(100, (1 - avgDiff / 0.25) * 100))
	return Number(score.toFixed(1))
}

function maxBorderRun(mask: Uint8Array): number {
	let best = 0
	let cur = 0
	for (let i = 0; i < mask.length; i++) {
		if (mask[i]) {
			cur++
			if (cur > best) best = cur
		} else {
			cur = 0
		}
	}
	return best
}

export function evaluateSpriteQaRgba(
	processed: RgbaBuffer,
	source: RgbaBuffer | null,
	bible: StyleBible | undefined | null,
	opts: {
		alphaMode?: 'binary' | 'soft'
		hasProceduralShadow?: boolean
		checkSeam?: boolean
		anchorDriftPx?: [number, number] | null
		checkEdgeClip?: boolean
	} = {}
): WorldQAReport {
	const alphaMode = opts.alphaMode ?? 'binary'
	const hasShadow = Boolean(opts.hasProceduralShadow)
	const checkSeam = Boolean(opts.checkSeam)
	const checkEdgeClip = Boolean(opts.checkEdgeClip)
	const { width: w, height: h, data } = processed
	const n = w * h

	const fgMask = new Uint8Array(n)
	let fgCount = 0
	let semiCount = 0

	if (alphaMode === 'soft') {
		for (let i = 0; i < n; i++) {
			if (data[i * 4 + 3]! >= 48) {
				fgMask[i] = 1
				fgCount++
			}
		}
		if (fgCount === 0) {
			for (let i = 0; i < n; i++) {
				if (data[i * 4 + 3]! > 0) {
					fgMask[i] = 1
					fgCount++
				}
			}
		}
	} else {
		const thresh = hasShadow ? 200 : 1
		for (let i = 0; i < n; i++) {
			const a = data[i * 4 + 3]!
			if (a >= thresh) {
				fgMask[i] = 1
				fgCount++
			}
			if (!hasShadow && a > 0 && a < 255) semiCount++
		}
	}

	const notes: string[] = []
	let status: 'ok' | 'warn' | 'fail' = 'ok'
	const bump = (level: 'warn' | 'fail', msg: string) => {
		notes.push(msg)
		if (level === 'fail' || (level === 'warn' && status === 'ok')) {
			status = level
		}
	}

	if (fgCount === 0) {
		bump('fail', 'Image is completely transparent (check chroma-key tolerance).')
	}

	let seamScore: number | null = null
	if (checkSeam) {
		seamScore = computeSeamScoreRgba(processed)
		if (seamScore < 62) {
			bump('warn', `Fragile seamless wrap (${seamScore}/100).`)
		}
	}

	let footprintCoverage: number | null = null
	if (source && !checkSeam) {
		const resizedSrc =
			source.width === w && source.height === h ? source : resizeNearestRgba(source, w, h)
		let srcFg = 0
		const srcThresh = alphaMode === 'soft' ? 48 : 200
		for (let i = 0; i < n; i++) {
			if (resizedSrc.data[i * 4 + 3]! >= srcThresh) srcFg++
		}
		if (srcFg === 0 && alphaMode === 'soft') {
			for (let i = 0; i < n; i++) {
				if (resizedSrc.data[i * 4 + 3]! > 0) srcFg++
			}
		}
		if (srcFg > 0) {
			footprintCoverage = Number((fgCount / srcFg).toFixed(2))
			const minCov = alphaMode === 'soft' ? 0.25 : 0.35
			const maxCov = alphaMode === 'soft' ? 2.65 : 1.95
			if (footprintCoverage < minCov) {
				bump('warn', `Silhouette much smaller than template footprint (${footprintCoverage}×).`)
			} else if (footprintCoverage > maxCov) {
				bump('warn', `Silhouette much larger than template footprint (${footprintCoverage}×).`)
			}
		}
	}

	let offPaletteRatio = 0
	const palette = bible ? flattenStyleBiblePalette(bible) : []
	if (palette.length > 0 && fgCount > 0) {
		const palLabs: Array<[number, number, number]> = []
		for (const hex of palette) {
			const norm = normalizeHex(hex)
			if (!norm) continue
			const [r, g, b] = hexToRgb(norm)
			palLabs.push(srgbPixelToOklab(r, g, b))
		}
		if (palLabs.length > 0) {
			const step = Math.max(1, Math.floor(fgCount / 4000))
			let sampled = 0
			let offCount = 0
			let seen = 0
			for (let i = 0; i < n; i++) {
				if (!fgMask[i]) continue
				if (seen++ % step !== 0) continue
				const [L, a, b] = srgbPixelToOklab(data[i * 4]!, data[i * 4 + 1]!, data[i * 4 + 2]!)
				let best = Number.POSITIVE_INFINITY
				for (const pl of palLabs) {
					const d = oklabDistance(L, a, b, pl[0], pl[1], pl[2])
					if (d < best) best = d
				}
				sampled++
				if (best > 0.045) offCount++
			}
			if (sampled > 0) {
				offPaletteRatio = Number((offCount / sampled).toFixed(3))
				if (alphaMode !== 'soft' && offPaletteRatio > 0.18) {
					bump('warn', `${Math.round(offPaletteRatio * 100)}% pixels outside Style Bible palette.`)
				}
			}
		}
	}

	if (semiCount > 0) {
		bump('warn', `${semiCount} residual semi-transparent pixels.`)
	}

	if (opts.anchorDriftPx) {
		const [dx, dy] = opts.anchorDriftPx
		if (Math.abs(dx) > 4.5 || Math.abs(dy) > 4.5) {
			bump(
				'warn',
				`Large raw anchor drift (${dx >= 0 ? '+' : ''}${dx.toFixed(1)}, ${dy >= 0 ? '+' : ''}${dy.toFixed(1)} px).`
			)
		}
	}

	if (checkEdgeClip && !checkSeam && fgCount > 0) {
		const isSmall = Math.min(w, h) <= 28
		const topThresh = isSmall ? Math.max(6, Math.floor(0.45 * w)) : 6
		const sideThresh = isSmall ? Math.max(6, Math.floor(0.45 * h)) : 6
		const topLine = fgMask.subarray(0, w)
		const leftLine = new Uint8Array(h)
		const rightLine = new Uint8Array(h)
		for (let y = 0; y < h; y++) {
			leftLine[y] = fgMask[y * w]!
			rightLine[y] = fgMask[y * w + (w - 1)]!
		}
		const clipped: string[] = []
		if (maxBorderRun(topLine) >= topThresh) clipped.push('top')
		if (maxBorderRun(leftLine) >= sideThresh) clipped.push('left')
		if (maxBorderRun(rightLine) >= sideThresh) clipped.push('right')
		if (clipped.length > 0) {
			bump('warn', `Edge clipping detected (${clipped.join(', ')}) — check framing/scale.`)
		}
	}

	return {
		status,
		seamScore,
		anchorDriftPx: opts.anchorDriftPx ?? null,
		footprintCoverage,
		offPaletteRatio,
		semiTransparentPixels: semiCount,
		notes
	}
}

export function evaluateOverlayQaRgba(processed: RgbaBuffer, itemId: string): QaFinding[] {
	const { width: w, height: h, data } = processed
	if (w === 0 || h === 0) return []

	if (itemId === 'village--mill-sails') {
		let total = 0
		let orthoOut = 0
		let diagOut = 0
		const cx = (w - 1) * 0.5
		const cy = (h - 1) * 0.5
		const halfFrac = 0.17
		const diagLim = halfFrac * Math.SQRT2 * Math.max(w, h)
		for (let y = 0; y < h; y++) {
			for (let x = 0; x < w; x++) {
				if (data[(y * w + x) * 4 + 3]! < 128) continue
				total++
				const dx = x - cx
				const dy = y - cy
				const orthoIn = Math.abs(dx) <= halfFrac * w || Math.abs(dy) <= halfFrac * h
				const diagIn = Math.abs(dx - dy) <= diagLim || Math.abs(dx + dy) <= diagLim
				if (!orthoIn) orthoOut++
				if (!diagIn) diagOut++
			}
		}
		if (total === 0) return []
		const leak = Math.min(orthoOut / total, diagOut / total)
		if (leak > 0.16) {
			return [
				[
					'fail',
					`Background clutter leaked into empty sail quadrants (${Math.round(leak * 100)}%).`
				]
			]
		}
		return []
	}

	if (itemId === 'props--fire' || itemId === 'props--smoke' || itemId === 'village--smoke') {
		const nFrames = itemId === 'props--fire' ? 5 : 8
		const fw = Math.max(1, Math.floor(w / nFrames))
		const bandH = Math.max(1, Math.round(h * 0.22))
		const y0 = h - bandH
		let badFrames = 0
		for (let idx = 0; idx < nFrames; idx++) {
			const x0 = idx * fw
			const x1 = Math.min(w, x0 + fw)
			const area = Math.max(1, (x1 - x0) * bandH)
			let darkOpaque = 0
			for (let y = y0; y < h; y++) {
				for (let x = x0; x < x1; x++) {
					const off = (y * w + x) * 4
					if (data[off + 3]! >= 210) {
						const [L] = srgbPixelToOklab(data[off]!, data[off + 1]!, data[off + 2]!)
						if (L < 0.36) darkOpaque++
					}
				}
			}
			if (darkOpaque / area >= 0.18) badFrames++
		}
		if (badFrames >= 2) {
			return [
				['warn', 'Solid dark base detected beneath VFX strip — regenerate as isolated effect.']
			]
		}
	}

	return []
}

function sampleOklabCloud(buf: RgbaBuffer, maxPoints = 320): Array<[number, number, number]> {
	const lit: Array<[number, number, number]> = []
	const all: Array<[number, number, number]> = []
	for (let i = 0; i < buf.width * buf.height; i++) {
		const off = i * 4
		if (buf.data[off + 3]! < 128) continue
		const lab = srgbPixelToOklab(buf.data[off]!, buf.data[off + 1]!, buf.data[off + 2]!)
		all.push(lab)
		if (lab[0] >= 0.2) lit.push(lab)
	}
	const cloud = lit.length >= 6 ? lit : all
	if (cloud.length <= maxPoints) return cloud
	const step = Math.max(1, Math.floor(cloud.length / maxPoints))
	const out: Array<[number, number, number]> = []
	for (let i = 0; i < cloud.length && out.length < maxPoints; i += step) {
		out.push(cloud[i]!)
	}
	return out
}

export function evaluateAnimationTemporalQaRgba(
	gridRows: ReadonlyArray<ReadonlyArray<RgbaBuffer>>,
	opts: {
		rowAnchors?: ReadonlyArray<RgbaBuffer | null> | null
		isAction?: boolean
		checkChurn?: boolean
		skipRows?: readonly number[]
	} = {}
): {
	findings: QaFinding[]
	metrics: {
		temporalDriftPx: number | null
		turnaroundColorDelta: number | null
		frameChurnMax: number | null
	}
} {
	const skip = new Set(opts.skipRows ?? [])
	let worstDx = 0
	let worstDy = 0
	let hasDrift = false
	let worstColorDelta: number | null = null
	let worstChurn: number | null = null
	let hasFrozen = false
	let worstFrameScaleJump = 1
	let worstTurnInflate = 1
	let worstTurnShrink = 1
	let turnScalePair: [number, number] | null = null
	let hasFloorLine = false

	const hasStrayBottomBar = (buf: RgbaBuffer): boolean => {
		const { width: w, height: h, data } = buf
		if (w < 24 || h < 8) return false
		let y1 = -1
		for (let y = h - 1; y >= 0; y--) {
			for (let x = 0; x < w; x++) {
				if (data[(y * w + x) * 4 + 3]! >= 128) {
					y1 = y
					break
				}
			}
			if (y1 >= 0) break
		}
		if (y1 < 3) return false
		const minBar = Math.max(22, Math.round(w * 0.68))
		const scanRow = (y: number) => {
			let count = 0
			let cur = 0
			let maxRun = 0
			for (let x = 0; x < w; x++) {
				if (data[(y * w + x) * 4 + 3]! >= 128) {
					count++
					cur++
					if (cur > maxRun) maxRun = cur
				} else {
					cur = 0
				}
			}
			return { count, maxRun }
		}
		for (let y = y1; y >= Math.max(2, y1 - 1); y--) {
			const cur = scanRow(y)
			if (cur.maxRun >= minBar && scanRow(y - 2).count <= cur.maxRun * 0.5) return true
		}
		return false
	}

	for (let r = 0; r < gridRows.length; r++) {
		if (skip.has(r)) continue
		const rowImgs = gridRows[r]!
		const validBufs: RgbaBuffer[] = []
		const masks: Uint8Array[] = []
		for (const im of rowImgs) {
			const mask = new Uint8Array(im.width * im.height)
			let any = false
			for (let i = 0; i < mask.length; i++) {
				if (im.data[i * 4 + 3]! >= 128) {
					mask[i] = 1
					any = true
				}
			}
			if (any) {
				validBufs.push(im)
				masks.push(mask)
			}
		}
		if (validBufs.length < 2) continue

		const spines = validBufs.map((b) => computeBodySpineAndFoot(b))
		const xs = spines.map((s) => s.spineX)
		const ys = spines.map((s) => s.footY)
		const hs = spines.map((s) => s.coreHeight)
		worstDx = Math.max(worstDx, Math.max(...xs) - Math.min(...xs))
		worstDy = Math.max(worstDy, Math.max(...ys) - Math.min(...ys))
		hasDrift = true

		const sortedHs = hs.slice().sort((a, b) => a - b)
		const minH = sortedHs[0]!
		const maxH = sortedHs[sortedHs.length - 1]!
		const medH = medianSorted(sortedHs)
		if (minH >= 6) {
			worstFrameScaleJump = Math.max(worstFrameScaleJump, maxH / minH)
		}
		for (const fb of validBufs) {
			if (hasStrayBottomBar(fb)) {
				hasFloorLine = true
				break
			}
		}

		const anchor = opts.rowAnchors?.[r] ?? null
		if (anchor) {
			const anchorH = computeBodySpineAndFoot(anchor).coreHeight
			if (anchorH >= 8) {
				const scaleRatio = medH / anchorH
				if (scaleRatio > worstTurnInflate) {
					worstTurnInflate = scaleRatio
					turnScalePair = [medH, anchorH]
				}
				if (scaleRatio < worstTurnShrink) {
					worstTurnShrink = scaleRatio
					if (!turnScalePair) turnScalePair = [medH, anchorH]
				}
			}
			const aCloud = sampleOklabCloud(anchor)
			if (aCloud.length > 0) {
				for (const fb of validBufs) {
					const fCloud = sampleOklabCloud(fb)
					if (fCloud.length === 0) continue
					let dSum = 0
					for (const p of fCloud) {
						let best = Number.POSITIVE_INFINITY
						for (const q of aCloud) {
							const d = oklabDistance(p[0], p[1], p[2], q[0], q[1], q[2])
							if (d < best) best = d
						}
						dSum += best
					}
					const meanD = dSum / fCloud.length
					worstColorDelta = worstColorDelta === null ? meanD : Math.max(worstColorDelta, meanD)
				}
			}
		}

		if (opts.checkChurn !== false) {
			let rmax = 0
			for (let c = 0; c < masks.length; c++) {
				const m1 = masks[c]!
				const m2 = masks[(c + 1) % masks.length]!
				const len = Math.min(m1.length, m2.length)
				let union = 0
				let inter = 0
				for (let i = 0; i < len; i++) {
					if (m1[i] || m2[i]) union++
					if (m1[i] && m2[i]) inter++
				}
				const churn = 1 - inter / Math.max(1, union)
				if (churn > rmax) rmax = churn
			}
			if (rmax < 0.01) hasFrozen = true
			worstChurn = worstChurn === null ? rmax : Math.max(worstChurn, rmax)
		}
	}

	const findings: QaFinding[] = []
	if (worstFrameScaleJump > 1.34) {
		findings.push([
			'fail',
			`Severe inter-frame character scale jump (${Math.round((worstFrameScaleJump - 1) * 100)}% height swing).`
		])
	} else if (worstFrameScaleJump > 1.22) {
		findings.push([
			'warn',
			`Inter-frame character scale drift (${Math.round((worstFrameScaleJump - 1) * 100)}% height variance).`
		])
	}
	if (worstTurnInflate > 1.24 && turnScalePair) {
		findings.push([
			'fail',
			`Animation body scale inflated vs turnaround (${Math.round(turnScalePair[0])}px vs ${Math.round(turnScalePair[1])}px).`
		])
	} else if (worstTurnInflate > 1.16 && turnScalePair) {
		findings.push([
			'warn',
			`Animation body taller than turnaround (${Math.round(turnScalePair[0])}px vs ${Math.round(turnScalePair[1])}px).`
		])
	} else if (worstTurnShrink < 0.72 && turnScalePair) {
		findings.push([
			'fail',
			`Animation body shrunk vs turnaround (${Math.round(turnScalePair[0])}px vs ${Math.round(turnScalePair[1])}px).`
		])
	}
	if (hasFloorLine) {
		findings.push(['warn', 'Stray horizontal floor-line artifact detected beneath animation feet.'])
	}
	if (hasDrift && (worstDx > 2.2 || worstDy > (opts.isAction ? 3.5 : 2.5))) {
		findings.push([
			'warn',
			`Inter-frame drift detected (dx=${worstDx.toFixed(1)}, dy=${worstDy.toFixed(1)} px).`
		])
	}
	if (worstColorDelta !== null && worstColorDelta > 0.11) {
		findings.push(['warn', `Outfit/palette drift vs turnaround (Δ=${worstColorDelta.toFixed(3)}).`])
	}
	if (hasFrozen) {
		findings.push(['warn', 'Frozen/identical animation frames detected.'])
	}
	if (worstChurn !== null && !opts.isAction && worstChurn > 0.55) {
		findings.push([
			'warn',
			`High silhouette churn between frames (${Math.round(worstChurn * 100)}%).`
		])
	}

	return {
		findings,
		metrics: {
			temporalDriftPx: hasDrift ? Number(Math.max(worstDx, worstDy).toFixed(2)) : null,
			turnaroundColorDelta: worstColorDelta !== null ? Number(worstColorDelta.toFixed(3)) : null,
			frameChurnMax: worstChurn !== null ? Number(worstChurn.toFixed(3)) : null
		}
	}
}

function connectedComponents4(
	mask: Uint8Array,
	w: number,
	h: number
): Array<Array<[number, number]>> {
	const visited = new Uint8Array(w * h)
	const comps: Array<Array<[number, number]>> = []
	for (let y = 0; y < h; y++) {
		for (let x = 0; x < w; x++) {
			const idx = y * w + x
			if (!mask[idx] || visited[idx]) continue
			visited[idx] = 1
			const stack: Array<[number, number]> = [[y, x]]
			const pts: Array<[number, number]> = []
			while (stack.length > 0) {
				const [cy, cx] = stack.pop()!
				pts.push([cy, cx])
				const neighs: Array<[number, number]> = [
					[cy - 1, cx],
					[cy + 1, cx],
					[cy, cx - 1],
					[cy, cx + 1]
				]
				for (const [ny, nx] of neighs) {
					if (ny >= 0 && ny < h && nx >= 0 && nx < w) {
						const ni = ny * w + nx
						if (mask[ni] && !visited[ni]) {
							visited[ni] = 1
							stack.push([ny, nx])
						}
					}
				}
			}
			comps.push(pts)
		}
	}
	return comps
}

/** Deterministic (<1ms) front-view eye presence, symmetry & contrast check. */
export function evaluateCharacterEyesQaRgba(frontView: RgbaBuffer): QaFinding[] {
	const { width: w, height: h, data } = frontView
	const fg = new Uint8Array(w * h)
	let x0 = w
	let x1 = -1
	let y0 = h
	let y1 = -1
	for (let y = 0; y < h; y++) {
		for (let x = 0; x < w; x++) {
			if (data[(y * w + x) * 4 + 3]! >= 128) {
				fg[y * w + x] = 1
				if (x < x0) x0 = x
				if (x > x1) x1 = x
				if (y < y0) y0 = y
				if (y > y1) y1 = y
			}
		}
	}
	if (x1 < x0) return []
	const bh = y1 - y0 + 1
	const bw = x1 - x0 + 1
	if (bh < 12 || bw < 8) return []

	const by0 = y0 + Math.max(2, Math.round(bh * 0.22))
	const by1 = Math.min(h, y0 + Math.max(5, Math.round(bh * 0.6)))
	const interior = new Uint8Array(w * h)
	let intCount = 0
	for (let y = by0; y < by1; y++) {
		let rMin = w
		let rMax = -1
		let rCnt = 0
		for (let x = 0; x < w; x++) {
			if (fg[y * w + x]) {
				if (x < rMin) rMin = x
				if (x > rMax) rMax = x
				rCnt++
			}
		}
		if (rCnt >= 5) {
			for (let x = rMin + 2; x <= rMax - 2; x++) {
				if (fg[y * w + x]) {
					interior[y * w + x] = 1
					intCount++
				}
			}
		}
	}
	if (intCount < 16) return []

	const labs = new Float32Array(w * h * 3)
	const intLs: number[] = []
	for (let i = 0; i < w * h; i++) {
		const [L, a, b] = srgbPixelToOklab(data[i * 4]!, data[i * 4 + 1]!, data[i * 4 + 2]!)
		labs[i * 3] = L
		labs[i * 3 + 1] = a
		labs[i * 3 + 2] = b
		if (interior[i]) intLs.push(L)
	}
	const sortedLs = intLs.slice().sort((a, b) => a - b)
	const seedL = percentileSorted(sortedLs, 85)
	if (seedL < 0.45) return [] // Dark closed hood/helmet

	const p75 = percentileSorted(sortedLs, 75)
	const topL: number[] = []
	const topA: number[] = []
	const topB: number[] = []
	for (let i = 0; i < w * h; i++) {
		if (!interior[i]) continue
		if (labs[i * 3]! >= p75) {
			topL.push(labs[i * 3]!)
			topA.push(labs[i * 3 + 1]!)
			topB.push(labs[i * 3 + 2]!)
		}
	}
	const refL = medianSorted(topL.sort((a, b) => a - b))
	const refA = medianSorted(topA.sort((a, b) => a - b))
	const refB = medianSorted(topB.sort((a, b) => a - b))

	const skinCand = new Uint8Array(w * h)
	for (let i = 0; i < w * h; i++) {
		if (!interior[i]) continue
		const L = labs[i * 3]!
		const d = oklabDistance(L, labs[i * 3 + 1]!, labs[i * 3 + 2]!, refL, refA, refB)
		if (L >= seedL - 0.15 && d <= 0.16) skinCand[i] = 1
	}

	const skinComps = connectedComponents4(skinCand, w, h)
	if (skinComps.length === 0) return []
	let facePts = skinComps[0]!
	for (const c of skinComps) {
		if (c.length > facePts.length) facePts = c
	}
	if (facePts.length < 12) return []

	const faceSkin = new Uint8Array(w * h)
	let fy0 = h
	let fy1 = -1
	let fx0 = w
	let fx1 = -1
	const faceLs: number[] = []
	for (const [py, px] of facePts) {
		faceSkin[py * w + px] = 1
		if (py < fy0) fy0 = py
		if (py > fy1) fy1 = py
		if (px < fx0) fx0 = px
		if (px > fx1) fx1 = px
		faceLs.push(labs[(py * w + px) * 3]!)
	}
	if (fx1 - fx0 + 1 < 5 || fy1 - fy0 + 1 < 3) return []

	const skinL = medianSorted(faceLs.sort((a, b) => a - b))
	const dropThresh = Math.max(0.18, 0.36 * (skinL - 0.18))
	const darkFull = new Uint8Array(w * h)
	for (let i = 0; i < w * h; i++) {
		if (fg[i] && skinL - labs[i * 3]! >= dropThresh) darkFull[i] = 1
	}

	const darkBox = new Uint8Array(w * h)
	for (let y = fy0; y < fy1; y++) {
		for (let x = fx0; x <= fx1; x++) {
			if (!darkFull[y * w + x]) continue
			let hasSkinBelow = false
			for (let yy = y + 1; yy <= fy1; yy++) {
				if (faceSkin[yy * w + x]) {
					hasSkinBelow = true
					break
				}
			}
			if (hasSkinBelow) darkBox[y * w + x] = 1
		}
	}

	const rawComps = connectedComponents4(darkBox, w, h)
	const eyeComps: Array<Array<[number, number]>> = []
	for (const pts of rawComps) {
		let cyMin = h
		let cyMax = -1
		let cxMin = w
		let cxMax = -1
		for (const [py, px] of pts) {
			if (py < cyMin) cyMin = py
			if (py > cyMax) cyMax = py
			if (px < cxMin) cxMin = px
			if (px > cxMax) cxMax = px
		}
		const cw = cxMax - cxMin + 1
		const ch = cyMax - cyMin + 1
		const touchesTop =
			(cyMin === fy0 && cw >= 3) ||
			(cyMax === fy0 && pts.some(([py, px]) => py === 0 || Boolean(darkFull[(py - 1) * w + px])))
		const touchesSide = pts.some(
			([py, px]) =>
				(px === fx0 && (px === 0 || Boolean(darkFull[py * w + (px - 1)]))) ||
				(px === fx1 && (px + 1 >= w || Boolean(darkFull[py * w + (px + 1)])))
		)
		if (touchesTop || touchesSide) continue
		if (cw <= 2 && ch <= 3) {
			eyeComps.push(pts)
		} else {
			return [['fail', `Asymmetric or obstructed front eyes (dark blotch ${cw}×${ch} px).`]]
		}
	}

	const faceCx = 0.5 * (fx0 + fx1)
	const meanX = (pts: Array<[number, number]>) =>
		pts.reduce((s, p) => s + p[1], 0) / Math.max(1, pts.length)
	const leftComps = eyeComps.filter((c) => meanX(c) < faceCx - 0.35)
	const rightComps = eyeComps.filter((c) => meanX(c) > faceCx + 0.35)

	if (leftComps.length === 0 && rightComps.length === 0) {
		return facePts.length >= 16 ? [['fail', 'No eyes detected on front view.']] : []
	}
	if (leftComps.length === 0 || rightComps.length === 0) {
		return [['fail', 'Incomplete front eyes (only one eye detected).']]
	}
	if (leftComps.length !== rightComps.length) {
		return [['fail', 'Asymmetric front eyes (extra dark dot on one side).']]
	}

	const stats = (pts: Array<[number, number]>) => {
		let yMin = h
		let yMax = -1
		let xMin = w
		let xMax = -1
		let minL = 1
		for (const [py, px] of pts) {
			if (py < yMin) yMin = py
			if (py > yMax) yMax = py
			if (px < xMin) xMin = px
			if (px > xMax) xMax = px
			const l = labs[(py * w + px) * 3]!
			if (l < minL) minL = l
		}
		return {
			yMin,
			yMax,
			cw: xMax - xMin + 1,
			ch: yMax - yMin + 1,
			cx: meanX(pts),
			cnt: pts.length,
			minL
		}
	}

	const pickDarkest = (list: Array<Array<[number, number]>>) =>
		list.reduce((best, cur) => (stats(cur).minL < stats(best).minL ? cur : best))

	const ls = stats(pickDarkest(leftComps))
	const rs = stats(pickDarkest(rightComps))

	const findings: QaFinding[] = []
	if (ls.yMin !== rs.yMin || ls.yMax !== rs.yMax) {
		findings.push(['fail', `Asymmetric front eyes (height ${ls.ch}px vs ${rs.ch}px).`])
	} else if (ls.cw !== rs.cw || ls.cnt !== rs.cnt) {
		findings.push(['fail', `Asymmetric front eyes (area ${ls.cnt}px vs ${rs.cnt}px).`])
	} else if (Math.abs(ls.minL - rs.minL) > 0.14) {
		findings.push(['warn', 'Asymmetric contrast between left and right eye.'])
	}

	if (Math.abs(faceCx - ls.cx - (rs.cx - faceCx)) > 1.25) {
		findings.push(['warn', 'Eyes slightly off-center horizontally.'])
	}
	const paleThresh = Math.max(0.22, 0.42 * (skinL - 0.18))
	if (skinL - Math.max(ls.minL, rs.minL) < paleThresh) {
		findings.push(['warn', 'Eyes too pale or faded on front view — check grid phase.'])
	}
	return findings
}

export function mergeQaFindings(
	base: WorldQAReport,
	findings: readonly QaFinding[],
	metrics?: {
		temporalDriftPx?: number | null
		turnaroundColorDelta?: number | null
		frameChurnMax?: number | null
	}
): WorldQAReport {
	let status = base.status
	const notes = [...base.notes]
	for (const [level, msg] of findings) {
		if (!notes.includes(msg)) notes.push(msg)
		if (level === 'fail' || (level === 'warn' && status === 'ok')) {
			status = level
		}
	}
	return {
		...base,
		status,
		notes,
		temporalDriftPx:
			metrics?.temporalDriftPx !== undefined ? metrics.temporalDriftPx : base.temporalDriftPx,
		turnaroundColorDelta:
			metrics?.turnaroundColorDelta !== undefined
				? metrics.turnaroundColorDelta
				: base.turnaroundColorDelta,
		frameChurnMax: metrics?.frameChurnMax !== undefined ? metrics.frameChurnMax : base.frameChurnMax
	}
}

export function qaNeedsRetry(qa: WorldQAReport | null | undefined): string | null {
	if (!qa) return null
	const reasons: string[] = []
	if (qa.status === 'fail') {
		reasons.push(qa.notes.join('; ') || 'critical QA failure')
	}
	if (qa.footprintCoverage !== null && qa.footprintCoverage !== undefined) {
		if (qa.footprintCoverage < 0.35) {
			reasons.push('previous sprite was too tiny — fill the target dashed box cleanly')
		} else if (qa.footprintCoverage > 1.95) {
			reasons.push('previous sprite overflowed the target box — leave clean chroma margin')
		}
	}
	if (qa.temporalDriftPx !== null && qa.temporalDriftPx !== undefined && qa.temporalDriftPx > 2.6) {
		reasons.push(
			'previous animation drifted between frames — lock torso spine & foot baseline identically'
		)
	}
	if (
		qa.turnaroundColorDelta !== null &&
		qa.turnaroundColorDelta !== undefined &&
		qa.turnaroundColorDelta > 0.13
	) {
		reasons.push(
			'previous animation drifted in outfit colors — copy colors strictly from turnaround'
		)
	}
	if (qa.seamScore !== null && qa.seamScore !== undefined && qa.seamScore < 58) {
		reasons.push('previous tile had visible edge seams — wrap left/right and top/bottom seamlessly')
	}
	return reasons.length > 0 ? reasons.join('; ') : null
}

export function qaRank(qa: WorldQAReport | null | undefined): [number, number, number] {
	if (!qa) return [1, 0, 0]
	const stScore = qa.status === 'ok' ? 2 : qa.status === 'warn' ? 1 : 0
	return [stScore, -qa.notes.length, -qa.offPaletteRatio]
}

export function isQaBetter(
	a: WorldQAReport | null | undefined,
	b: WorldQAReport | null | undefined
): boolean {
	const ra = qaRank(a)
	const rb = qaRank(b)
	if (ra[0] !== rb[0]) return ra[0] > rb[0]
	if (ra[1] !== rb[1]) return ra[1] > rb[1]
	return ra[2] > rb[2]
}
