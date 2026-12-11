import type { BlendMode, LayerColorTag } from '../../../lib/types'

export const TAG_SWATCH_HEX: Record<LayerColorTag, string> = {
	none: 'transparent',
	copper: '#c4681e',
	amber: '#d97706',
	sage: '#3f7d58',
	slate: '#5c6b7a',
	crimson: '#b42318'
}

export const BLEND_MODES: BlendMode[] = [
	'normal',
	'multiply',
	'screen',
	'overlay',
	'darken',
	'lighten',
	'color-dodge',
	'color-burn',
	'hard-light',
	'soft-light',
	'difference',
	'exclusion'
]

export const LAYER_PANEL_MIN_WIDTH = 220
export const LAYER_PANEL_MAX_WIDTH = 360
export const LAYER_PANEL_DEFAULT_WIDTH = 256
export const LAYER_PANEL_WIDTH_KEY = 'imagelab_layers_width_v1'

export function clampLayerPanelWidth(width: number): number {
	if (!Number.isFinite(width)) return LAYER_PANEL_DEFAULT_WIDTH
	return Math.min(LAYER_PANEL_MAX_WIDTH, Math.max(LAYER_PANEL_MIN_WIDTH, Math.round(width)))
}

export function clampContextMenuPos(
	x: number,
	y: number,
	menuW: number,
	menuH: number,
	containerW: number,
	containerH: number,
	pad = 6
): { x: number; y: number } {
	const maxX = Math.max(pad, containerW - menuW - pad)
	const maxY = Math.max(pad, containerH - menuH - pad)
	return {
		x: Math.round(Math.min(maxX, Math.max(pad, x))),
		y: Math.round(Math.min(maxY, Math.max(pad, y)))
	}
}

