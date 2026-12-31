// Declarative Tool & Multi-Workflow Persona Registry
// --------------------------------------------------
// Description: Single source of truth for ImageLab's canonical tools, Photoshop/Illustrator
// single-letter shortcuts, Affinity StudioLink–style Workflow Personas, and legacy state migration.

import type { DockWorkspacePresetId } from './dockLayout'
import type { KeymapMode, Layer, RailCraftMode, ToolId, WorkspaceMode } from './types'

export interface ToolDefinition {
	id: ToolId
	labelKey:
		| 'toolSelect'
		| 'toolDirectSelect'
		| 'toolMarquee'
		| 'toolLasso'
		| 'toolSmartSelect'
		| 'cropTab'
		| 'toolPixelPencil'
		| 'toolHeal'
		| 'toolClone'
		| 'toolToneBrush'
		| 'toolPaint'
		| 'toolEraser'
		| 'toolFill'
		| 'toolPen'
		| 'toolShape'
		| 'toolShapeBuilder'
		| 'toolWidth'
		| 'toolBlend'
		| 'toolMesh'
		| 'toolLivePaint'
		| 'toolIntertwine'
		| 'toolText'
		| 'toolTouchType'
		| 'toolSymbolSprayer'
		| 'toolArtboard'
		| 'toolPerspectiveGrid'
		| 'toolGraph'
		| 'toolLight'
		| 'toolEyedropper'
		| 'toolHand'
		| 'toolZoom'
	hotkey: string
	/** Whether Shift+<hotkey> cycles sub-variants of this tool. */
	supportsShiftCycle?: boolean
	hasSubMenu: boolean
}

export interface PairedToolSlot {
	photo: ToolId
	vector: ToolId
	hotkey: string
}

/** Fixed spatial rail slots in Compose whose visible face adapts cleanly to the selected layer's craft. */
export const PAIRED_TOOL_SLOTS: Readonly<Partial<Record<ToolId, PairedToolSlot>>> = {
	marquee: { photo: 'marquee', vector: 'shape-builder', hotkey: 'M' },
	'smart-select': { photo: 'smart-select', vector: 'blend', hotkey: 'W' },
	heal: { photo: 'heal', vector: 'graph', hotkey: 'J' },
	clone: { photo: 'clone', vector: 'symbol-sprayer', hotkey: 'S' },
	'tone-brush': { photo: 'tone-brush', vector: 'width', hotkey: 'O' },
	light: { photo: 'light', vector: 'live-paint', hotkey: 'K' }
}

/** Secondary first-class vector tools hosted inside an existing rail stack (never cause rail jumping). */
export const STACKED_VECTOR_TOOLS: Readonly<Partial<Record<ToolId, ToolId>>> = {
	mesh: 'fill',
	intertwine: 'shape',
	'touch-type': 'text',
	'perspective-grid': 'crop'
}

export interface WorkflowPersonaConfig {
	id: WorkspaceMode
	labelKey: 'modeCompose' | 'modeGenerate' | 'modeShoot' | 'modeLayout'
	defaultDockPreset: DockWorkspacePresetId
	toolGroups: ReadonlyArray<ReadonlyArray<ToolId>>
}

export const ALL_TOOL_IDS: readonly ToolId[] = [
	'select',
	'direct-select',
	'marquee',
	'lasso',
	'smart-select',
	'crop',
	'pixel-pencil',
	'heal',
	'clone',
	'tone-brush',
	'paint',
	'eraser',
	'fill',
	'pen',
	'shape',
	'shape-builder',
	'width',
	'blend',
	'mesh',
	'live-paint',
	'intertwine',
	'text',
	'touch-type',
	'symbol-sprayer',
	'artboard',
	'perspective-grid',
	'graph',
	'light',
	'eyedropper',
	'hand',
	'zoom'
]

export const TOOL_DEFINITIONS: Record<ToolId, ToolDefinition> = {
	select: {
		id: 'select',
		labelKey: 'toolSelect',
		hotkey: 'V',
		hasSubMenu: true
	},
	'direct-select': {
		id: 'direct-select',
		labelKey: 'toolDirectSelect',
		hotkey: 'A',
		hasSubMenu: true
	},
	marquee: {
		id: 'marquee',
		labelKey: 'toolMarquee',
		hotkey: 'M',
		hasSubMenu: true
	},
	lasso: {
		id: 'lasso',
		labelKey: 'toolLasso',
		hotkey: 'L',
		supportsShiftCycle: true,
		hasSubMenu: true
	},
	'smart-select': {
		id: 'smart-select',
		labelKey: 'toolSmartSelect',
		hotkey: 'W',
		hasSubMenu: true
	},
	crop: {
		id: 'crop',
		labelKey: 'cropTab',
		hotkey: 'C',
		hasSubMenu: true
	},
	'pixel-pencil': {
		id: 'pixel-pencil',
		labelKey: 'toolPixelPencil',
		hotkey: 'N',
		supportsShiftCycle: true,
		hasSubMenu: true
	},
	heal: {
		id: 'heal',
		labelKey: 'toolHeal',
		hotkey: 'J',
		supportsShiftCycle: true,
		hasSubMenu: true
	},
	clone: {
		id: 'clone',
		labelKey: 'toolClone',
		hotkey: 'S',
		hasSubMenu: true
	},
	'tone-brush': {
		id: 'tone-brush',
		labelKey: 'toolToneBrush',
		hotkey: 'O',
		hasSubMenu: true
	},
	paint: {
		id: 'paint',
		labelKey: 'toolPaint',
		hotkey: 'B',
		hasSubMenu: true
	},
	eraser: {
		id: 'eraser',
		labelKey: 'toolEraser',
		hotkey: 'E',
		supportsShiftCycle: true,
		hasSubMenu: true
	},
	fill: {
		id: 'fill',
		labelKey: 'toolFill',
		hotkey: 'G',
		supportsShiftCycle: true,
		hasSubMenu: true
	},
	pen: {
		id: 'pen',
		labelKey: 'toolPen',
		hotkey: 'P',
		hasSubMenu: true
	},
	shape: {
		id: 'shape',
		labelKey: 'toolShape',
		hotkey: 'U',
		hasSubMenu: true
	},
	'shape-builder': {
		id: 'shape-builder',
		labelKey: 'toolShapeBuilder',
		hotkey: 'M',
		hasSubMenu: true
	},
	width: {
		id: 'width',
		labelKey: 'toolWidth',
		hotkey: 'O',
		hasSubMenu: true
	},
	blend: {
		id: 'blend',
		labelKey: 'toolBlend',
		hotkey: 'W',
		hasSubMenu: true
	},
	mesh: {
		id: 'mesh',
		labelKey: 'toolMesh',
		hotkey: 'U',
		hasSubMenu: true
	},
	'live-paint': {
		id: 'live-paint',
		labelKey: 'toolLivePaint',
		hotkey: 'K',
		hasSubMenu: true
	},
	intertwine: {
		id: 'intertwine',
		labelKey: 'toolIntertwine',
		hotkey: '',
		hasSubMenu: true
	},
	text: {
		id: 'text',
		labelKey: 'toolText',
		hotkey: 'T',
		hasSubMenu: true
	},
	'touch-type': {
		id: 'touch-type',
		labelKey: 'toolTouchType',
		hotkey: 'T',
		hasSubMenu: true
	},
	'symbol-sprayer': {
		id: 'symbol-sprayer',
		labelKey: 'toolSymbolSprayer',
		hotkey: 'S',
		hasSubMenu: true
	},
	artboard: {
		id: 'artboard',
		labelKey: 'toolArtboard',
		hotkey: 'Shift+O',
		hasSubMenu: true
	},
	'perspective-grid': {
		id: 'perspective-grid',
		labelKey: 'toolPerspectiveGrid',
		hotkey: 'Shift+P',
		hasSubMenu: true
	},
	graph: {
		id: 'graph',
		labelKey: 'toolGraph',
		hotkey: 'J',
		hasSubMenu: true
	},
	light: {
		id: 'light',
		labelKey: 'toolLight',
		hotkey: 'K',
		hasSubMenu: true
	},
	eyedropper: {
		id: 'eyedropper',
		labelKey: 'toolEyedropper',
		hotkey: 'I',
		hasSubMenu: true
	},
	hand: {
		id: 'hand',
		labelKey: 'toolHand',
		hotkey: 'H',
		hasSubMenu: true
	},
	zoom: {
		id: 'zoom',
		labelKey: 'toolZoom',
		hotkey: 'Z',
		hasSubMenu: true
	}
}

export const WORKFLOW_CONFIGS: Record<WorkspaceMode, WorkflowPersonaConfig> = {
	compose: {
		id: 'compose',
		labelKey: 'modeCompose',
		defaultDockPreset: 'essentials',
		toolGroups: [
			['select', 'direct-select', 'marquee', 'lasso', 'smart-select', 'crop'],
			['heal', 'clone', 'tone-brush', 'paint', 'eraser', 'fill'],
			['pen', 'shape', 'text', 'artboard', 'light', 'eyedropper'],
			['hand', 'zoom']
		]
	},
	generate: {
		id: 'generate',
		labelKey: 'modeGenerate',
		defaultDockPreset: 'generate-lab',
		toolGroups: [
			['select', 'marquee', 'lasso', 'smart-select', 'crop'],
			['pixel-pencil', 'paint', 'eraser', 'fill'],
			['pen', 'shape', 'text'],
			['eyedropper', 'hand', 'zoom']
		]
	},
	shoot: {
		id: 'shoot',
		labelKey: 'modeShoot',
		defaultDockPreset: 'shoot-darkroom',
		toolGroups: [
			['select', 'crop'],
			['heal', 'clone', 'tone-brush', 'paint', 'eraser', 'fill'],
			['smart-select', 'eyedropper', 'hand', 'zoom']
		]
	},
	layout: {
		id: 'layout',
		labelKey: 'modeLayout',
		defaultDockPreset: 'classic',
		toolGroups: [
			['select', 'direct-select', 'crop'],
			['pen', 'shape', 'text', 'fill'],
			['eyedropper', 'hand', 'zoom']
		]
	}
}

/** Workflows live in the StudioLink Switcher (`Compose · Generate · Shoot`). */
export const ACTIVE_WORKFLOW_PERSONAS: readonly WorkspaceMode[] = ['compose', 'generate', 'shoot']

export function getToolGroupsForWorkflow(
	mode: WorkspaceMode
): ReadonlyArray<ReadonlyArray<ToolDefinition>> {
	const cfg = WORKFLOW_CONFIGS[mode] ?? WORKFLOW_CONFIGS.compose
	return cfg.toolGroups.map((grp) => grp.map((id) => TOOL_DEFINITIONS[id]))
}

export function isToolAvailableInWorkflow(tool: ToolId, mode: WorkspaceMode): boolean {
	const cfg = WORKFLOW_CONFIGS[mode] ?? WORKFLOW_CONFIGS.compose
	if (cfg.toolGroups.some((grp) => grp.includes(tool))) return true
	// Paired and stacked first-class vector tools are available whenever their host slot is in the workflow
	for (const [baseId, pair] of Object.entries(PAIRED_TOOL_SLOTS)) {
		if (
			pair &&
			pair.vector === tool &&
			cfg.toolGroups.some((grp) => grp.includes(baseId as ToolId))
		) {
			return true
		}
	}
	const hostSlot = STACKED_VECTOR_TOOLS[tool]
	if (hostSlot && cfg.toolGroups.some((grp) => grp.includes(hostSlot))) return true
	return false
}

/** Resolves whether the Compose rail & adaptive shortcuts currently emphasize Photo or Vector tools. */
export function resolveEffectiveCraft(
	layers: ReadonlyArray<Layer>,
	selectedIds: ReadonlyArray<string>,
	override: RailCraftMode
): 'photo' | 'vector' {
	if (override === 'photo' || override === 'vector') return override
	if (selectedIds.length === 0) return 'photo'
	let vectorVotes = 0
	let photoVotes = 0
	for (const id of selectedIds) {
		const l = layers.find((it) => it.id === id)
		if (!l) continue
		const isVec = Boolean(
			l.shapeSpec ||
			l.vectorScene ||
			l.proceduralSpec ||
			l.kind === 'svg' ||
			l.kind === 'text' ||
			(l.vectorBrushStrokes && l.vectorBrushStrokes.length > 0)
		)
		if (isVec) vectorVotes++
		else photoVotes++
	}
	return vectorVotes > 0 && vectorVotes >= photoVotes ? 'vector' : 'photo'
}

/**
 * Resolves which ToolId face should render in a fixed ToolRail slot so the rail never shifts vertically.
 * If the user explicitly activated either member of a pair (or a stacked vector tool like Mesh/Intertwine),
 * that active tool stays visibly represented on its host slot regardless of layer selection.
 */
export function resolveRailSlotTool(
	baseSlotId: ToolId,
	effectiveCraft: 'photo' | 'vector',
	activeTool: ToolId,
	workspaceMode: WorkspaceMode
): ToolId {
	if (workspaceMode !== 'compose') return baseSlotId
	const pair = PAIRED_TOOL_SLOTS[baseSlotId]
	if (pair) {
		if (activeTool === pair.photo || activeTool === pair.vector) return activeTool
		return effectiveCraft === 'vector' ? pair.vector : pair.photo
	}
	if (baseSlotId === 'fill' && activeTool === 'mesh') return 'mesh'
	if (baseSlotId === 'shape' && activeTool === 'intertwine') return 'intertwine'
	if (baseSlotId === 'text' && activeTool === 'touch-type') return 'touch-type'
	if (baseSlotId === 'crop' && activeTool === 'perspective-grid') {
		return activeTool
	}
	return baseSlotId
}

export interface AdaptiveHotkeyResolution {
	tool: ToolId
	cycleVariant?: boolean
}

/**
 * Single source of truth for Photoshop + Illustrator selection-adaptive keyboard shortcuts:
 * - Unconditional Shift+ vector shortcuts (Shift+M Shape Builder, Shift+W Width, Shift+U Mesh,
 *   Shift+K Live Paint, Shift+B Blend) work anywhere in Auto/Illustrator keymap modes.
 * - Single-letter paired slot keys (M, W, O, K) always match the currently visible rail icon.
 * - `U` always stays Shape Tool so users can draw new shapes anytime (`Shift+U` opens Gradient Mesh).
 */
export function resolveAdaptiveHotkeyTool(
	rawKey: string,
	shiftKey: boolean,
	effectiveCraft: 'photo' | 'vector',
	keymapMode: KeymapMode,
	activeTool: ToolId,
	workspaceMode: WorkspaceMode
): AdaptiveHotkeyResolution | null {
	const k = rawKey.trim().toLowerCase()
	if (k.length !== 1) return null

	const keyCraft: 'photo' | 'vector' =
		keymapMode === 'photoshop' ? 'photo' : keymapMode === 'illustrator' ? 'vector' : effectiveCraft

	if (workspaceMode === 'compose' && shiftKey && keymapMode !== 'photoshop') {
		if (k === 'm') return { tool: 'shape-builder' }
		if (k === 'w') return { tool: 'width' }
		if (k === 'u') return { tool: 'mesh' }
		if (k === 'k') return { tool: 'live-paint' }
		if (k === 'b') return { tool: 'blend' }
		if (k === 't') return { tool: 'touch-type' }
		if (k === 's') return { tool: 'symbol-sprayer' }
		if (k === 'o') return { tool: 'artboard' }
		if (k === 'p') return { tool: 'perspective-grid' }
	}

	if (workspaceMode === 'compose' && !shiftKey) {
		if (k === 'm') return { tool: keyCraft === 'vector' ? 'shape-builder' : 'marquee' }
		if (k === 'w') return { tool: keyCraft === 'vector' ? 'blend' : 'smart-select' }
		if (k === 'j') return { tool: keyCraft === 'vector' ? 'graph' : 'heal' }
		if (k === 's') return { tool: keyCraft === 'vector' ? 'symbol-sprayer' : 'clone' }
		if (k === 'o') return { tool: keyCraft === 'vector' ? 'width' : 'tone-brush' }
		if (k === 'k') return { tool: keyCraft === 'vector' ? 'live-paint' : 'light' }
	}

	// Standard single-key & Shift-variant cycling resolution
	if (k === 'm') return { tool: 'marquee', cycleVariant: shiftKey && activeTool === 'marquee' }
	if (k === 'l') return { tool: 'lasso', cycleVariant: shiftKey && activeTool === 'lasso' }
	if (k === 'w')
		return { tool: 'smart-select', cycleVariant: shiftKey && activeTool === 'smart-select' }
	if (k === 'e') return { tool: 'eraser', cycleVariant: shiftKey && activeTool === 'eraser' }
	if (k === 'g') return { tool: 'fill', cycleVariant: shiftKey && activeTool === 'fill' }
	if (k === 'p') return { tool: 'pen', cycleVariant: shiftKey && activeTool === 'pen' }
	if (k === 'u') return { tool: 'shape', cycleVariant: shiftKey && activeTool === 'shape' }
	if (k === 'n')
		return { tool: 'pixel-pencil', cycleVariant: shiftKey && activeTool === 'pixel-pencil' }
	if (k === 'j') return { tool: 'heal', cycleVariant: shiftKey && activeTool === 'heal' }
	if (k === 'o')
		return { tool: 'tone-brush', cycleVariant: shiftKey && activeTool === 'tone-brush' }

	const directMap: Record<string, ToolId> = {
		v: 'select',
		a: 'direct-select',
		c: 'crop',
		b: 'paint',
		s: 'clone',
		t: 'text',
		k: 'light',
		i: 'eyedropper',
		h: 'hand',
		z: 'zoom'
	}
	const direct = directMap[k]
	return direct ? { tool: direct } : null
}

export function resolveToolByHotkey(
	rawKey: string,
	mode?: WorkspaceMode
): ToolDefinition | undefined {
	const upper = rawKey.trim().toUpperCase()
	if (upper.length !== 1) return undefined
	if (mode) {
		const groups = getToolGroupsForWorkflow(mode)
		for (const grp of groups) {
			for (const def of grp) {
				if (def.hotkey === upper) return def
			}
		}
	}
	// Prefer canonical base rail tools before paired/stacked vector partners
	const pairedPartners = new Set<ToolId>([
		'shape-builder',
		'width',
		'blend',
		'mesh',
		'live-paint',
		'intertwine',
		'touch-type',
		'symbol-sprayer',
		'perspective-grid',
		'graph'
	])
	return (
		Object.values(TOOL_DEFINITIONS).find((d) => !pairedPartners.has(d.id) && d.hotkey === upper) ??
		Object.values(TOOL_DEFINITIONS).find((d) => d.hotkey === upper)
	)
}

export function isCanonicalToolId(raw: unknown): raw is ToolId {
	return typeof raw === 'string' && (ALL_TOOL_IDS as readonly string[]).includes(raw)
}

export function normalizeLegacyToolId(raw: unknown): ToolId {
	if (isCanonicalToolId(raw)) return raw
	if (raw === 'mask-brush' || raw === 'doodle') return 'paint'
	if (raw === 'mask-eraser') return 'eraser'
	if (raw === 'cutout' || raw === 'wipe') return 'select'
	return 'select'
}

export function normalizeLegacyWorkspaceMode(raw: unknown): WorkspaceMode {
	if (raw === 'compose' || raw === 'generate' || raw === 'shoot' || raw === 'layout') {
		return raw
	}
	// Legacy 'relight', 'inspect', and 'vector' modes fold cleanly into unified 'compose'
	return 'compose'
}
