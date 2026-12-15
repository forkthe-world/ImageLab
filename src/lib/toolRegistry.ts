// Declarative Tool & Multi-Workflow Persona Registry
// --------------------------------------------------
// Description: Single source of truth for ImageLab's canonical tools, Photoshop/Illustrator
// single-letter shortcuts, Affinity StudioLink–style Workflow Personas, and legacy state migration.

import type { DockWorkspacePresetId } from './dockLayout'
import type { ToolId, WorkspaceMode } from './types'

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
		| 'toolToneBrush'
		| 'toolPaint'
		| 'toolEraser'
		| 'toolFill'
		| 'toolPen'
		| 'toolShape'
		| 'toolText'
		| 'toolLight'
		| 'toolEyedropper'
		| 'toolHand'
		| 'toolZoom'
	hotkey: string
	/** Whether Shift+<hotkey> cycles sub-variants of this tool. */
	supportsShiftCycle?: boolean
	hasSubMenu: boolean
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
	'tone-brush',
	'paint',
	'eraser',
	'fill',
	'pen',
	'shape',
	'text',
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
		supportsShiftCycle: true,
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
		supportsShiftCycle: true,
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
	'tone-brush': {
		id: 'tone-brush',
		labelKey: 'toolToneBrush',
		hotkey: 'O',
		supportsShiftCycle: true,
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
		supportsShiftCycle: true,
		hasSubMenu: true
	},
	shape: {
		id: 'shape',
		labelKey: 'toolShape',
		hotkey: 'U',
		supportsShiftCycle: true,
		hasSubMenu: true
	},
	text: {
		id: 'text',
		labelKey: 'toolText',
		hotkey: 'T',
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
			['paint', 'eraser', 'fill'],
			['pen', 'shape', 'text', 'light'],
			['eyedropper', 'hand', 'zoom']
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
			['heal', 'tone-brush', 'paint', 'eraser', 'fill', 'smart-select'],
			['eyedropper', 'hand', 'zoom']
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

/** Workflows live in the StudioLink Persona Switcher (`Compose · Generate · Shoot`; `Layout` unlocks in Wave 3). */
export const ACTIVE_WORKFLOW_PERSONAS: readonly WorkspaceMode[] = ['compose', 'generate', 'shoot']

export function getToolGroupsForWorkflow(
	mode: WorkspaceMode
): ReadonlyArray<ReadonlyArray<ToolDefinition>> {
	const cfg = WORKFLOW_CONFIGS[mode] ?? WORKFLOW_CONFIGS.compose
	return cfg.toolGroups.map((grp) => grp.map((id) => TOOL_DEFINITIONS[id]))
}

export function isToolAvailableInWorkflow(tool: ToolId, mode: WorkspaceMode): boolean {
	const cfg = WORKFLOW_CONFIGS[mode] ?? WORKFLOW_CONFIGS.compose
	return cfg.toolGroups.some((grp) => grp.includes(tool))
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
	return Object.values(TOOL_DEFINITIONS).find((d) => d.hotkey === upper)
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
	// Legacy 'relight' and 'inspect' modes fold cleanly into unified 'compose'
	return 'compose'
}
