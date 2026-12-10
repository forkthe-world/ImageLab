// Seamless Pattern & Tile Repeat Engine
// ---------------------------------------
// Description: Computes tile placement transforms across Grid, Brick Row/Col, Mirror, and Mandala modes.

export type PatternRepeatMode = 'grid' | 'brick-row' | 'brick-col' | 'mirror' | 'mandala'

export interface PatternTilePlacement {
	x: number
	y: number
	scaleX: number
	scaleY: number
	rotationDeg: number
}

export function computePatternTilePlacements(
	canvasW: number,
	canvasH: number,
	tileW: number,
	tileH: number,
	mode: PatternRepeatMode,
	spacingPx = 0
): PatternTilePlacement[] {
	const tw = Math.max(8, tileW)
	const th = Math.max(8, tileH)
	const stepX = Math.max(8, tw + spacingPx)
	const stepY = Math.max(8, th + spacingPx)
	const cols = Math.ceil(canvasW / stepX) + 1
	const rows = Math.ceil(canvasH / stepY) + 1
	const out: PatternTilePlacement[] = []

	if (mode === 'mandala') {
		const cx = canvasW * 0.5
		const cy = canvasH * 0.5
		const radius = Math.min(canvasW, canvasH) * 0.26
		const petals = 8
		for (let i = 0; i < petals; i++) {
			const deg = (i * 360) / petals
			const rad = (deg * Math.PI) / 180
			out.push({
				x: Math.round(cx + Math.cos(rad) * radius - tw * 0.5),
				y: Math.round(cy + Math.sin(rad) * radius - th * 0.5),
				scaleX: 1,
				scaleY: 1,
				rotationDeg: deg
			})
		}
		return out
	}

	for (let r = 0; r < rows; r++) {
		for (let c = 0; c < cols; c++) {
			let x = c * stepX
			let y = r * stepY
			if (mode === 'brick-row' && r % 2 === 1) {
				x -= stepX * 0.5
			} else if (mode === 'brick-col' && c % 2 === 1) {
				y -= stepY * 0.5
			}
			const mirrorX = mode === 'mirror' && c % 2 === 1 ? -1 : 1
			const mirrorY = mode === 'mirror' && r % 2 === 1 ? -1 : 1
			out.push({
				x: Math.round(x),
				y: Math.round(y),
				scaleX: mirrorX,
				scaleY: mirrorY,
				rotationDeg: 0
			})
		}
	}

	return out
}

