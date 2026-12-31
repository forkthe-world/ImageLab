// Dockable Panel Workspace Engine
// -------------------------------
// Description: Zero-dependency pure state model for ImageLab's Photoshop-style dockable panels,
// left/right resizable dock columns, vertical tab-group splits, 34px icon-rail collapse,
// floating windows, built-in workspace presets, and SSR-safe localStorage persistence.

export type DockPanelId =
	| 'color'
	| 'layers'
	| 'layer'
	| 'ai'
	| 'relight'
	| 'refs'
	| 'scopes'
	| 'history'
	| 'models'
	| 'shoot-session'
	| 'grading'
	| 'brushes'
	| 'pages'
	| 'text-styles'
	| 'preflight'

export type DockSide = 'left' | 'right'

export type DockColumnMode = 'expanded' | 'icons' | 'hidden'

export type DockWorkspacePresetId =
	| 'essentials'
	| 'painting'
	| 'classic'
	| 'relight'
	| 'focus'
	| 'editorial'
	| 'generate-lab'
	| 'shoot-darkroom'

export interface DockGroup {
	id: string
	tabs: DockPanelId[]
	activeTab: DockPanelId
	heightWeight: number
	collapsed?: boolean
}

export interface DockColumn {
	width: number
	mode: DockColumnMode
	groups: DockGroup[]
	/** Panel currently popped open in an anchored flyout when `mode === 'icons'`. */
	iconFlyoutPanelId?: DockPanelId | null
}

export interface FloatingDockGroup {
	id: string
	tabs: DockPanelId[]
	activeTab: DockPanelId
	x: number
	y: number
	width: number
	height: number
	collapsed?: boolean
	zIndex: number
}

export interface DockLayoutState {
	version: 1
	preset: DockWorkspacePresetId | 'custom'
	left: DockColumn
	right: DockColumn
	floating: FloatingDockGroup[]
	zenMode: boolean
	docksHidden: boolean
	timelineVisible: boolean
}

export type DockDropTarget =
	| { kind: 'group-tab'; side: DockSide; groupId: string; index?: number }
	| { kind: 'group-split'; side: DockSide; groupId: string; position: 'above' | 'below' }
	| { kind: 'column'; side: DockSide }
	| { kind: 'floating-tab'; floatingId: string; index?: number }
	| { kind: 'float'; x: number; y: number }

export type DockPanelLocation =
	| { where: DockSide; groupId: string; groupIndex: number; tabIndex: number }
	| { where: 'floating'; floatingId: string; tabIndex: number }

export interface DockPanelMeta {
	id: DockPanelId
	defaultSide: DockSide
	defaultFloatingWidth: number
	defaultFloatingHeight: number
}

export const ALL_DOCK_PANELS: readonly DockPanelId[] = [
	'color',
	'layers',
	'layer',
	'ai',
	'relight',
	'refs',
	'scopes',
	'history',
	'models',
	'shoot-session',
	'grading',
	'brushes',
	'pages',
	'text-styles',
	'preflight'
]

export const DOCK_WORKSPACE_PRESETS: readonly DockWorkspacePresetId[] = [
	'essentials',
	'painting',
	'classic',
	'relight',
	'focus',
	'editorial',
	'generate-lab',
	'shoot-darkroom'
]

export const DOCK_PANEL_META: Record<DockPanelId, DockPanelMeta> = {
	color: {
		id: 'color',
		defaultSide: 'right',
		defaultFloatingWidth: 280,
		defaultFloatingHeight: 372
	},
	layers: {
		id: 'layers',
		defaultSide: 'right',
		defaultFloatingWidth: 280,
		defaultFloatingHeight: 420
	},
	layer: {
		id: 'layer',
		defaultSide: 'right',
		defaultFloatingWidth: 304,
		defaultFloatingHeight: 460
	},
	ai: { id: 'ai', defaultSide: 'right', defaultFloatingWidth: 312, defaultFloatingHeight: 500 },
	relight: {
		id: 'relight',
		defaultSide: 'right',
		defaultFloatingWidth: 304,
		defaultFloatingHeight: 480
	},
	refs: { id: 'refs', defaultSide: 'right', defaultFloatingWidth: 296, defaultFloatingHeight: 420 },
	scopes: {
		id: 'scopes',
		defaultSide: 'right',
		defaultFloatingWidth: 276,
		defaultFloatingHeight: 204
	},
	history: {
		id: 'history',
		defaultSide: 'right',
		defaultFloatingWidth: 280,
		defaultFloatingHeight: 420
	},
	models: {
		id: 'models',
		defaultSide: 'left',
		defaultFloatingWidth: 288,
		defaultFloatingHeight: 520
	},
	'shoot-session': {
		id: 'shoot-session',
		defaultSide: 'left',
		defaultFloatingWidth: 268,
		defaultFloatingHeight: 480
	},
	grading: {
		id: 'grading',
		defaultSide: 'right',
		defaultFloatingWidth: 308,
		defaultFloatingHeight: 540
	},
	brushes: {
		id: 'brushes',
		defaultSide: 'left',
		defaultFloatingWidth: 288,
		defaultFloatingHeight: 520
	},
	pages: {
		id: 'pages',
		defaultSide: 'left',
		defaultFloatingWidth: 264,
		defaultFloatingHeight: 520
	},
	'text-styles': {
		id: 'text-styles',
		defaultSide: 'right',
		defaultFloatingWidth: 288,
		defaultFloatingHeight: 460
	},
	preflight: {
		id: 'preflight',
		defaultSide: 'right',
		defaultFloatingWidth: 292,
		defaultFloatingHeight: 440
	}
}

export const DOCK_LAYOUT_STORAGE_KEY = 'imagelab.dockLayout.v2'
export const DOCK_WORKFLOW_MAP_STORAGE_KEY = 'imagelab.dockLayoutsByWorkflow.v5'
export const DOCK_MIN_WIDTH = 220
export const DOCK_MAX_WIDTH = 420
export const DOCK_ICON_RAIL_WIDTH = 34
const MIN_GROUP_WEIGHT = 0.14

let groupSeq = 1
function nextGroupId(prefix: string): string {
	groupSeq += 1
	return `${prefix}-${groupSeq}-${Math.random().toString(36).slice(2, 6)}`
}

export function isDockPanelId(value: unknown): value is DockPanelId {
	return typeof value === 'string' && (ALL_DOCK_PANELS as readonly string[]).includes(value)
}

export function clampDockWidth(width: number): number {
	if (!Number.isFinite(width)) return 296
	return Math.max(DOCK_MIN_WIDTH, Math.min(DOCK_MAX_WIDTH, Math.round(width)))
}

function normalizeWeights(groups: DockGroup[]): DockGroup[] {
	if (groups.length === 0) return groups
	const safe = groups.map((g) => ({
		...g,
		heightWeight: Number.isFinite(g.heightWeight) && g.heightWeight > 0 ? g.heightWeight : 1
	}))
	const sum = safe.reduce((acc, g) => acc + g.heightWeight, 0)
	if (sum <= 0) {
		const eq = 1 / safe.length
		return safe.map((g) => ({ ...g, heightWeight: eq }))
	}
	return safe.map((g) => ({ ...g, heightWeight: g.heightWeight / sum }))
}

function cloneColumn(col: DockColumn): DockColumn {
	return {
		width: col.width,
		mode: col.mode,
		iconFlyoutPanelId: col.iconFlyoutPanelId ?? null,
		groups: col.groups.map((g) => ({ ...g, tabs: [...g.tabs] }))
	}
}

function cloneLayout(layout: DockLayoutState): DockLayoutState {
	return {
		version: 1,
		preset: layout.preset,
		left: cloneColumn(layout.left),
		right: cloneColumn(layout.right),
		floating: layout.floating.map((f) => ({ ...f, tabs: [...f.tabs] })),
		zenMode: layout.zenMode,
		docksHidden: layout.docksHidden,
		timelineVisible: layout.timelineVisible
	}
}

export function createDockPreset(preset: DockWorkspacePresetId): DockLayoutState {
	switch (preset) {
		case 'painting':
			return {
				version: 1,
				preset: 'painting',
				left: { width: 252, mode: 'hidden', groups: [], iconFlyoutPanelId: null },
				right: {
					width: 288,
					mode: 'expanded',
					iconFlyoutPanelId: null,
					groups: [
						{
							id: 'grp-paint-top',
							tabs: ['color', 'brushes', 'history'],
							activeTab: 'color',
							heightWeight: 0.44
						},
						{
							id: 'grp-paint-bot',
							tabs: ['layers', 'layer'],
							activeTab: 'layers',
							heightWeight: 0.62
						}
					]
				},
				floating: [],
				zenMode: false,
				docksHidden: false,
				timelineVisible: true
			}
		case 'classic':
			return {
				version: 1,
				preset: 'classic',
				left: {
					width: 256,
					mode: 'expanded',
					iconFlyoutPanelId: null,
					groups: [
						{ id: 'grp-classic-left', tabs: ['layers'], activeTab: 'layers', heightWeight: 1 }
					]
				},
				right: {
					width: 304,
					mode: 'expanded',
					iconFlyoutPanelId: null,
					groups: [
						{
							id: 'grp-classic-right',
							tabs: ['ai', 'layer', 'relight', 'color', 'history'],
							activeTab: 'ai',
							heightWeight: 1
						}
					]
				},
				floating: [],
				zenMode: false,
				docksHidden: false,
				timelineVisible: true
			}
		case 'relight':
			return {
				version: 1,
				preset: 'relight',
				left: {
					width: 248,
					mode: 'expanded',
					iconFlyoutPanelId: null,
					groups: [
						{ id: 'grp-relight-left', tabs: ['layers'], activeTab: 'layers', heightWeight: 1 }
					]
				},
				right: {
					width: 304,
					mode: 'expanded',
					iconFlyoutPanelId: null,
					groups: [
						{
							id: 'grp-relight-top',
							tabs: ['relight', 'layer', 'ai', 'history'],
							activeTab: 'relight',
							heightWeight: 0.66
						},
						{
							id: 'grp-relight-bot',
							tabs: ['scopes', 'color'],
							activeTab: 'scopes',
							heightWeight: 0.34
						}
					]
				},
				floating: [],
				zenMode: false,
				docksHidden: false,
				timelineVisible: true
			}
		case 'editorial':
			return {
				version: 1,
				preset: 'editorial',
				left: {
					width: 260,
					mode: 'expanded',
					iconFlyoutPanelId: null,
					groups: [
						{ id: 'grp-editorial-left', tabs: ['pages'], activeTab: 'pages', heightWeight: 1 }
					]
				},
				right: {
					width: 296,
					mode: 'expanded',
					iconFlyoutPanelId: null,
					groups: [
						{
							id: 'grp-editorial-top',
							tabs: ['layer', 'text-styles', 'preflight', 'color', 'history'],
							activeTab: 'layer',
							heightWeight: 0.48
						},
						{
							id: 'grp-editorial-bot',
							tabs: ['layers'],
							activeTab: 'layers',
							heightWeight: 0.52
						}
					]
				},
				floating: [],
				zenMode: false,
				docksHidden: false,
				timelineVisible: true
			}
		case 'focus':
			return {
				version: 1,
				preset: 'focus',
				left: { width: 252, mode: 'hidden', groups: [], iconFlyoutPanelId: null },
				right: {
					width: 296,
					mode: 'icons',
					iconFlyoutPanelId: null,
					groups: [
						{
							id: 'grp-focus-top',
							tabs: ['color', 'layer', 'ai', 'relight', 'history'],
							activeTab: 'color',
							heightWeight: 0.38
						},
						{ id: 'grp-focus-bot', tabs: ['layers'], activeTab: 'layers', heightWeight: 0.62 }
					]
				},
				floating: [],
				zenMode: false,
				docksHidden: false,
				timelineVisible: false
			}
		case 'generate-lab':
			return {
				version: 1,
				preset: 'generate-lab',
				left: {
					width: 268,
					mode: 'expanded',
					iconFlyoutPanelId: null,
					groups: [
						{
							id: 'grp-gen-left',
							tabs: ['models', 'refs'],
							activeTab: 'models',
							heightWeight: 1
						}
					]
				},
				right: {
					width: 308,
					mode: 'expanded',
					iconFlyoutPanelId: null,
					groups: [
						{
							id: 'grp-gen-top',
							tabs: ['ai', 'color', 'layer', 'history'],
							activeTab: 'ai',
							heightWeight: 0.4
						},
						{
							id: 'grp-gen-bot',
							tabs: ['layers'],
							activeTab: 'layers',
							heightWeight: 0.6
						}
					]
				},
				floating: [],
				zenMode: false,
				docksHidden: false,
				timelineVisible: true
			}
		case 'shoot-darkroom':
			return {
				version: 1,
				preset: 'shoot-darkroom',
				left: {
					width: 248,
					mode: 'expanded',
					iconFlyoutPanelId: null,
					groups: [
						{
							id: 'grp-shoot-left',
							tabs: ['shoot-session', 'layers'],
							activeTab: 'shoot-session',
							heightWeight: 1
						}
					]
				},
				right: {
					width: 304,
					mode: 'expanded',
					iconFlyoutPanelId: null,
					groups: [
						{
							id: 'grp-shoot-top',
							tabs: ['scopes', 'history'],
							activeTab: 'scopes',
							heightWeight: 0.28
						},
						{
							id: 'grp-shoot-bot',
							tabs: ['grading', 'layer', 'ai'],
							activeTab: 'grading',
							heightWeight: 0.72
						}
					]
				},
				floating: [],
				zenMode: false,
				docksHidden: false,
				timelineVisible: false
			}
		case 'essentials':
		default:
			return {
				version: 1,
				preset: 'essentials',
				left: { width: 252, mode: 'hidden', groups: [], iconFlyoutPanelId: null },
				right: {
					width: 296,
					mode: 'expanded',
					iconFlyoutPanelId: null,
					groups: [
						{
							id: 'grp-ess-top',
							tabs: ['color', 'layer', 'ai', 'relight', 'history'],
							activeTab: 'color',
							heightWeight: 0.38
						},
						{ id: 'grp-ess-bot', tabs: ['layers'], activeTab: 'layers', heightWeight: 0.62 }
					]
				},
				floating: [],
				zenMode: false,
				docksHidden: false,
				timelineVisible: true
			}
	}
}

export function findDockPanelLocation(
	layout: DockLayoutState,
	panelId: DockPanelId
): DockPanelLocation | null {
	for (const side of ['left', 'right'] as const) {
		const groups = layout[side].groups
		for (let gi = 0; gi < groups.length; gi++) {
			const ti = groups[gi]!.tabs.indexOf(panelId)
			if (ti !== -1) {
				return { where: side, groupId: groups[gi]!.id, groupIndex: gi, tabIndex: ti }
			}
		}
	}
	for (const fl of layout.floating) {
		const ti = fl.tabs.indexOf(panelId)
		if (ti !== -1) {
			return { where: 'floating', floatingId: fl.id, tabIndex: ti }
		}
	}
	return null
}

/** True if the panel is currently docked in a non-hidden column or open as a floating panel. */
export function isDockPanelOpen(layout: DockLayoutState, panelId: DockPanelId): boolean {
	if (layout.zenMode || layout.docksHidden) return false
	const loc = findDockPanelLocation(layout, panelId)
	if (!loc) return false
	if (loc.where === 'floating') return true
	return layout[loc.where].mode !== 'hidden'
}

/** True if the panel's body is currently visible on screen (active tab in an expanded group/flyout/float). */
export function isDockPanelVisible(layout: DockLayoutState, panelId: DockPanelId): boolean {
	if (layout.zenMode || layout.docksHidden) return false
	const loc = findDockPanelLocation(layout, panelId)
	if (!loc) return false
	if (loc.where === 'floating') {
		const fl = layout.floating.find((f) => f.id === loc.floatingId)
		return Boolean(fl && !fl.collapsed && fl.activeTab === panelId)
	}
	const col = layout[loc.where]
	if (col.mode === 'hidden') return false
	if (col.mode === 'icons') return col.iconFlyoutPanelId === panelId
	const grp = col.groups[loc.groupIndex]
	return Boolean(grp && !grp.collapsed && grp.activeTab === panelId)
}

export function getAllColumnPanels(col: DockColumn): DockPanelId[] {
	const out: DockPanelId[] = []
	for (const g of col.groups) {
		for (const t of g.tabs) out.push(t)
	}
	return out
}

export function removeDockPanel(layout: DockLayoutState, panelId: DockPanelId): DockLayoutState {
	const next = cloneLayout(layout)
	let changed = false

	for (const side of ['left', 'right'] as const) {
		const col = next[side]
		const nextGroups: DockGroup[] = []
		for (const grp of col.groups) {
			if (!grp.tabs.includes(panelId)) {
				nextGroups.push(grp)
				continue
			}
			changed = true
			const remaining = grp.tabs.filter((t) => t !== panelId)
			if (remaining.length > 0) {
				nextGroups.push({
					...grp,
					tabs: remaining,
					activeTab: grp.activeTab === panelId ? remaining[0]! : grp.activeTab
				})
			}
		}
		if (changed) {
			col.groups = normalizeWeights(nextGroups)
			if (col.iconFlyoutPanelId === panelId) col.iconFlyoutPanelId = null
			if (col.groups.length === 0) col.mode = 'hidden'
		}
	}

	const nextFloating: FloatingDockGroup[] = []
	for (const fl of next.floating) {
		if (!fl.tabs.includes(panelId)) {
			nextFloating.push(fl)
			continue
		}
		changed = true
		const remaining = fl.tabs.filter((t) => t !== panelId)
		if (remaining.length > 0) {
			nextFloating.push({
				...fl,
				tabs: remaining,
				activeTab: fl.activeTab === panelId ? remaining[0]! : fl.activeTab
			})
		}
	}
	next.floating = nextFloating

	if (!changed) return layout
	next.preset = 'custom'
	return next
}

function nextFloatingZIndex(floating: FloatingDockGroup[]): number {
	return floating.reduce((max, f) => Math.max(max, f.zIndex), 30) + 1
}

export function moveDockTab(
	layout: DockLayoutState,
	panelId: DockPanelId,
	target: DockDropTarget
): DockLayoutState {
	// Guard no-op: dropping the sole tab of a group back onto a split of that same group
	const currentLoc = findDockPanelLocation(layout, panelId)
	if (
		currentLoc &&
		currentLoc.where !== 'floating' &&
		target.kind === 'group-split' &&
		currentLoc.where === target.side &&
		currentLoc.groupId === target.groupId
	) {
		const srcGroup = layout[currentLoc.where].groups[currentLoc.groupIndex]
		if (srcGroup && srcGroup.tabs.length === 1) return layout
	}

	const next = removeDockPanel(layout, panelId)
	next.preset = 'custom'
	next.zenMode = false
	next.docksHidden = false

	if (target.kind === 'column') {
		const col = next[target.side]
		const grp: DockGroup = {
			id: nextGroupId(`grp-${target.side[0]}`),
			tabs: [panelId],
			activeTab: panelId,
			heightWeight: col.groups.length === 0 ? 1 : 0.45
		}
		col.groups = normalizeWeights([...col.groups, grp])
		col.mode = 'expanded'
		col.iconFlyoutPanelId = null
		return next
	}

	if (target.kind === 'group-tab') {
		const col = next[target.side]
		const grp = col.groups.find((g) => g.id === target.groupId)
		if (!grp) {
			return moveDockTab(next, panelId, { kind: 'column', side: target.side })
		}
		const idx =
			target.index !== undefined
				? Math.max(0, Math.min(grp.tabs.length, target.index))
				: grp.tabs.length
		grp.tabs.splice(idx, 0, panelId)
		grp.activeTab = panelId
		grp.collapsed = false
		col.mode = 'expanded'
		col.iconFlyoutPanelId = null
		return next
	}

	if (target.kind === 'group-split') {
		const col = next[target.side]
		const idx = col.groups.findIndex((g) => g.id === target.groupId)
		if (idx === -1) {
			return moveDockTab(next, panelId, { kind: 'column', side: target.side })
		}
		const targetGroup = col.groups[idx]!
		const half = Math.max(MIN_GROUP_WEIGHT, targetGroup.heightWeight * 0.5)
		targetGroup.heightWeight = half
		const created: DockGroup = {
			id: nextGroupId(`grp-${target.side[0]}`),
			tabs: [panelId],
			activeTab: panelId,
			heightWeight: half
		}
		const insertAt = target.position === 'above' ? idx : idx + 1
		col.groups.splice(insertAt, 0, created)
		col.groups = normalizeWeights(col.groups)
		col.mode = 'expanded'
		col.iconFlyoutPanelId = null
		return next
	}

	if (target.kind === 'floating-tab') {
		const fl = next.floating.find((f) => f.id === target.floatingId)
		if (!fl) {
			return moveDockTab(next, panelId, { kind: 'float', x: 180, y: 120 })
		}
		const idx =
			target.index !== undefined
				? Math.max(0, Math.min(fl.tabs.length, target.index))
				: fl.tabs.length
		fl.tabs.splice(idx, 0, panelId)
		fl.activeTab = panelId
		fl.collapsed = false
		fl.zIndex = nextFloatingZIndex(next.floating)
		return next
	}

	// Float at (x, y)
	const meta = DOCK_PANEL_META[panelId]
	next.floating.push({
		id: nextGroupId('flt'),
		tabs: [panelId],
		activeTab: panelId,
		x: Math.max(12, Math.round(target.x)),
		y: Math.max(48, Math.round(target.y)),
		width: meta.defaultFloatingWidth,
		height: meta.defaultFloatingHeight,
		collapsed: false,
		zIndex: nextFloatingZIndex(next.floating)
	})
	return next
}

export function activateDockPanel(
	layout: DockLayoutState,
	panelId: DockPanelId,
	opts?: { expandIfIcons?: boolean; unhideColumn?: boolean }
): DockLayoutState {
	const expandIfIcons = opts?.expandIfIcons ?? false
	const unhideColumn = opts?.unhideColumn ?? true
	const loc = findDockPanelLocation(layout, panelId)
	const next = cloneLayout(layout)

	if (loc) {
		if (loc.where === 'floating') {
			const fl = next.floating.find((f) => f.id === loc.floatingId)
			if (fl) {
				fl.activeTab = panelId
				fl.collapsed = false
				fl.zIndex = nextFloatingZIndex(next.floating)
			}
			if (unhideColumn) {
				next.zenMode = false
				next.docksHidden = false
			}
			return next
		}

		const col = next[loc.where]
		const grp = col.groups[loc.groupIndex]
		if (grp) {
			grp.activeTab = panelId
			grp.collapsed = false
		}
		if (col.mode === 'hidden' && unhideColumn) {
			col.mode = 'expanded'
		} else if (col.mode === 'icons') {
			if (expandIfIcons) {
				col.mode = 'expanded'
				col.iconFlyoutPanelId = null
			} else {
				col.iconFlyoutPanelId = panelId
			}
		}
		if (unhideColumn) {
			next.zenMode = false
			next.docksHidden = false
		}
		return next
	}

	// Panel is not currently in the layout — dock it intelligently on its default side
	const side: DockSide =
		panelId === 'layers' && next.left.groups.length > 0 && next.left.mode !== 'hidden'
			? 'left'
			: DOCK_PANEL_META[panelId].defaultSide
	const col = next[side]
	if (panelId === 'scopes' && col.groups.length > 0) {
		// Stack Scopes neatly at the bottom of the right dock (or add to bottom group if >=2 groups)
		if (col.groups.length >= 2) {
			const bot = col.groups[col.groups.length - 1]!
			bot.tabs.push('scopes')
			bot.activeTab = 'scopes'
			bot.collapsed = false
		} else {
			col.groups.push({
				id: nextGroupId('grp-r'),
				tabs: ['scopes'],
				activeTab: 'scopes',
				heightWeight: 0.32
			})
			col.groups = normalizeWeights(col.groups)
		}
	} else if (panelId === 'layers' && side === 'right' && col.groups.length >= 1) {
		col.groups.push({
			id: nextGroupId('grp-r'),
			tabs: ['layers'],
			activeTab: 'layers',
			heightWeight: 0.5
		})
		col.groups = normalizeWeights(col.groups)
	} else if (col.groups.length > 0) {
		const top = col.groups[0]!
		top.tabs.push(panelId)
		top.activeTab = panelId
		top.collapsed = false
	} else {
		col.groups.push({
			id: nextGroupId(`grp-${side[0]}`),
			tabs: [panelId],
			activeTab: panelId,
			heightWeight: 1
		})
	}
	if (col.mode === 'hidden') col.mode = 'expanded'
	else if (col.mode === 'icons') col.iconFlyoutPanelId = panelId
	next.zenMode = false
	next.docksHidden = false
	next.preset = 'custom'
	return next
}

export function toggleDockPanel(layout: DockLayoutState, panelId: DockPanelId): DockLayoutState {
	if (isDockPanelVisible(layout, panelId)) {
		const loc = findDockPanelLocation(layout, panelId)
		if (loc && loc.where !== 'floating' && layout[loc.where].mode === 'icons') {
			const next = cloneLayout(layout)
			next[loc.where].iconFlyoutPanelId = null
			return next
		}
		return removeDockPanel(layout, panelId)
	}
	return activateDockPanel(layout, panelId, { unhideColumn: true })
}

export function setDockColumnMode(
	layout: DockLayoutState,
	side: DockSide,
	mode: DockColumnMode
): DockLayoutState {
	const next = cloneLayout(layout)
	const col = next[side]
	if (mode !== 'hidden') {
		next.zenMode = false
		next.docksHidden = false
		if (col.groups.length === 0) {
			// Populate an empty dock cleanly when the user explicitly toggles it open
			const fallbackPanel: DockPanelId = side === 'left' ? 'layers' : 'color'
			return moveDockTab(next, fallbackPanel, { kind: 'column', side })
		}
	}
	col.mode = mode
	if (mode !== 'icons') col.iconFlyoutPanelId = null
	next.preset = 'custom'
	return next
}

export function toggleDockIconFlyout(
	layout: DockLayoutState,
	side: DockSide,
	panelId: DockPanelId
): DockLayoutState {
	const next = cloneLayout(layout)
	const col = next[side]
	if (col.mode !== 'icons') return activateDockPanel(next, panelId)
	col.iconFlyoutPanelId = col.iconFlyoutPanelId === panelId ? null : panelId
	// Sync activeTab on the owning group so expanding later preserves selection
	for (const grp of col.groups) {
		if (grp.tabs.includes(panelId)) {
			grp.activeTab = panelId
			grp.collapsed = false
		}
	}
	return next
}

export function setDockColumnWidth(
	layout: DockLayoutState,
	side: DockSide,
	width: number
): DockLayoutState {
	const clamped = clampDockWidth(width)
	if (layout[side].width === clamped) return layout
	const next = cloneLayout(layout)
	next[side].width = clamped
	return next
}

export function setDockGroupActiveTab(
	layout: DockLayoutState,
	side: DockSide,
	groupId: string,
	panelId: DockPanelId
): DockLayoutState {
	const next = cloneLayout(layout)
	const grp = next[side].groups.find((g) => g.id === groupId)
	if (!grp || !grp.tabs.includes(panelId)) return layout
	grp.activeTab = panelId
	grp.collapsed = false
	return next
}

export function setDockGroupCollapsed(
	layout: DockLayoutState,
	side: DockSide,
	groupId: string,
	collapsed: boolean
): DockLayoutState {
	const next = cloneLayout(layout)
	const grp = next[side].groups.find((g) => g.id === groupId)
	if (!grp) return layout
	grp.collapsed = collapsed
	return next
}

export function resizeDockGroupSplit(
	layout: DockLayoutState,
	side: DockSide,
	upperIndex: number,
	upperWeight: number,
	lowerWeight: number
): DockLayoutState {
	const col = layout[side]
	if (upperIndex < 0 || upperIndex >= col.groups.length - 1) return layout
	const next = cloneLayout(layout)
	const upper = next[side].groups[upperIndex]!
	const lower = next[side].groups[upperIndex + 1]!
	const pairTotal = upper.heightWeight + lower.heightWeight
	const minW = Math.min(MIN_GROUP_WEIGHT, pairTotal * 0.4)
	const clampedUpper = Math.max(minW, Math.min(pairTotal - minW, upperWeight))
	const clampedLower = Math.max(minW, pairTotal - clampedUpper)
	upper.heightWeight = clampedUpper
	lower.heightWeight = Number.isFinite(lowerWeight) ? clampedLower : pairTotal - clampedUpper
	next[side].groups = normalizeWeights(next[side].groups)
	return next
}

export function updateFloatingDock(
	layout: DockLayoutState,
	floatingId: string,
	patch: Partial<
		Pick<FloatingDockGroup, 'x' | 'y' | 'width' | 'height' | 'collapsed' | 'activeTab'>
	>
): DockLayoutState {
	const idx = layout.floating.findIndex((f) => f.id === floatingId)
	if (idx === -1) return layout
	const next = cloneLayout(layout)
	const fl = next.floating[idx]!
	if (patch.x !== undefined && Number.isFinite(patch.x)) fl.x = Math.round(patch.x)
	if (patch.y !== undefined && Number.isFinite(patch.y)) fl.y = Math.max(36, Math.round(patch.y))
	if (patch.width !== undefined && Number.isFinite(patch.width)) {
		fl.width = Math.max(220, Math.min(540, Math.round(patch.width)))
	}
	if (patch.height !== undefined && Number.isFinite(patch.height)) {
		fl.height = Math.max(160, Math.min(820, Math.round(patch.height)))
	}
	if (patch.collapsed !== undefined) fl.collapsed = patch.collapsed
	if (patch.activeTab !== undefined && fl.tabs.includes(patch.activeTab)) {
		fl.activeTab = patch.activeTab
	}
	return next
}

export function bringFloatingDockToFront(
	layout: DockLayoutState,
	floatingId: string
): DockLayoutState {
	const fl = layout.floating.find((f) => f.id === floatingId)
	if (!fl) return layout
	const maxZ = layout.floating.reduce((m, item) => Math.max(m, item.zIndex), 30)
	if (fl.zIndex === maxZ) return layout
	const next = cloneLayout(layout)
	const target = next.floating.find((f) => f.id === floatingId)
	if (target) target.zIndex = maxZ + 1
	return next
}

export function closeFloatingDock(layout: DockLayoutState, floatingId: string): DockLayoutState {
	if (!layout.floating.some((f) => f.id === floatingId)) return layout
	const next = cloneLayout(layout)
	next.floating = next.floating.filter((f) => f.id !== floatingId)
	next.preset = 'custom'
	return next
}

export function normalizeDockLayout(raw: unknown): DockLayoutState {
	const fallback = createDockPreset('essentials')
	if (!raw || typeof raw !== 'object') return fallback
	const obj = raw as Partial<DockLayoutState>
	if (obj.version !== 1) return fallback

	const seen = new Set<DockPanelId>()

	const sanitizeTabs = (tabs: unknown): DockPanelId[] => {
		if (!Array.isArray(tabs)) return []
		const clean: DockPanelId[] = []
		for (const item of tabs) {
			if (isDockPanelId(item) && !seen.has(item)) {
				seen.add(item)
				clean.push(item)
			}
		}
		return clean
	}

	const sanitizeColumn = (rawCol: unknown, defaultWidth: number): DockColumn => {
		if (!rawCol || typeof rawCol !== 'object') {
			return { width: defaultWidth, mode: 'hidden', groups: [], iconFlyoutPanelId: null }
		}
		const c = rawCol as Partial<DockColumn>
		const groups: DockGroup[] = []
		if (Array.isArray(c.groups)) {
			for (const g of c.groups) {
				if (!g || typeof g !== 'object') continue
				const tabs = sanitizeTabs((g as Partial<DockGroup>).tabs)
				if (tabs.length === 0) continue
				const active = (g as Partial<DockGroup>).activeTab
				groups.push({
					id:
						typeof (g as Partial<DockGroup>).id === 'string' && (g as Partial<DockGroup>).id
							? (g as Partial<DockGroup>).id!
							: nextGroupId('grp'),
					tabs,
					activeTab: active && tabs.includes(active) ? active : tabs[0]!,
					heightWeight:
						typeof (g as Partial<DockGroup>).heightWeight === 'number'
							? (g as Partial<DockGroup>).heightWeight!
							: 1,
					collapsed: Boolean((g as Partial<DockGroup>).collapsed)
				})
			}
		}
		const validMode: DockColumnMode =
			c.mode === 'expanded' || c.mode === 'icons' || c.mode === 'hidden'
				? c.mode
				: groups.length > 0
					? 'expanded'
					: 'hidden'
		return {
			width: clampDockWidth(typeof c.width === 'number' ? c.width : defaultWidth),
			mode: groups.length === 0 ? 'hidden' : validMode,
			groups: normalizeWeights(groups),
			iconFlyoutPanelId: null
		}
	}

	const left = sanitizeColumn(obj.left, 252)
	const right = sanitizeColumn(obj.right, 296)
	const floating: FloatingDockGroup[] = []
	if (Array.isArray(obj.floating)) {
		let z = 31
		for (const f of obj.floating) {
			if (!f || typeof f !== 'object') continue
			const tabs = sanitizeTabs((f as Partial<FloatingDockGroup>).tabs)
			if (tabs.length === 0) continue
			const meta = DOCK_PANEL_META[tabs[0]!]
			const active = (f as Partial<FloatingDockGroup>).activeTab
			floating.push({
				id:
					typeof (f as Partial<FloatingDockGroup>).id === 'string' &&
					(f as Partial<FloatingDockGroup>).id
						? (f as Partial<FloatingDockGroup>).id!
						: nextGroupId('flt'),
				tabs,
				activeTab: active && tabs.includes(active) ? active : tabs[0]!,
				x: typeof f.x === 'number' && Number.isFinite(f.x) ? Math.max(8, Math.round(f.x)) : 120,
				y: typeof f.y === 'number' && Number.isFinite(f.y) ? Math.max(40, Math.round(f.y)) : 100,
				width:
					typeof f.width === 'number' && Number.isFinite(f.width)
						? Math.max(220, Math.min(540, Math.round(f.width)))
						: meta.defaultFloatingWidth,
				height:
					typeof f.height === 'number' && Number.isFinite(f.height)
						? Math.max(160, Math.min(820, Math.round(f.height)))
						: meta.defaultFloatingHeight,
				collapsed: Boolean(f.collapsed),
				zIndex: typeof f.zIndex === 'number' && Number.isFinite(f.zIndex) ? f.zIndex : z++
			})
		}
	}

	// If corrupt layout ended up with zero panels anywhere, recover to Essentials
	if (left.groups.length === 0 && right.groups.length === 0 && floating.length === 0) {
		return fallback
	}

	const validPreset =
		obj.preset === 'custom' ||
		(typeof obj.preset === 'string' &&
			(DOCK_WORKSPACE_PRESETS as readonly string[]).includes(obj.preset))
			? obj.preset
			: 'custom'

	return {
		version: 1,
		preset: validPreset,
		left,
		right,
		floating,
		zenMode: false,
		docksHidden: Boolean(obj.docksHidden),
		timelineVisible: obj.timelineVisible !== false
	}
}

export function loadDockLayoutFromStorage(): DockLayoutState {
	if (typeof window === 'undefined') return createDockPreset('essentials')
	try {
		const raw = window.localStorage.getItem(DOCK_LAYOUT_STORAGE_KEY)
		if (!raw) return createDockPreset('essentials')
		return normalizeDockLayout(JSON.parse(raw))
	} catch {
		return createDockPreset('essentials')
	}
}

export function saveDockLayoutToStorage(layout: DockLayoutState): void {
	if (typeof window === 'undefined') return
	try {
		const persisted: DockLayoutState = {
			...layout,
			zenMode: false,
			left: { ...layout.left, iconFlyoutPanelId: null },
			right: { ...layout.right, iconFlyoutPanelId: null }
		}
		window.localStorage.setItem(DOCK_LAYOUT_STORAGE_KEY, JSON.stringify(persisted))
	} catch {
		// Ignore quota / privacy mode storage errors
	}
}

export function getDefaultDockPresetForWorkflow(
	workflow: 'compose' | 'generate' | 'shoot' | 'layout'
): DockWorkspacePresetId {
	if (workflow === 'generate') return 'generate-lab'
	if (workflow === 'shoot') return 'shoot-darkroom'
	if (workflow === 'layout') return 'classic'
	return 'essentials'
}

export function loadWorkflowDockLayouts(): Partial<
	Record<'compose' | 'generate' | 'shoot' | 'layout', DockLayoutState>
> {
	if (typeof window === 'undefined') return {}
	try {
		const raw = window.localStorage.getItem(DOCK_WORKFLOW_MAP_STORAGE_KEY)
		if (!raw) return {}
		const parsed = JSON.parse(raw) as Record<string, unknown>
		if (!parsed || typeof parsed !== 'object') return {}
		const out: Partial<Record<'compose' | 'generate' | 'shoot' | 'layout', DockLayoutState>> = {}
		for (const wf of ['compose', 'generate', 'shoot', 'layout'] as const) {
			if (parsed[wf]) {
				out[wf] = normalizeDockLayout(parsed[wf])
			}
		}
		return out
	} catch {
		return {}
	}
}

export function saveWorkflowDockLayouts(
	map: Partial<Record<'compose' | 'generate' | 'shoot' | 'layout', DockLayoutState>>
): void {
	if (typeof window === 'undefined') return
	try {
		const clean: Record<string, DockLayoutState> = {}
		for (const [wf, layout] of Object.entries(map)) {
			if (!layout) continue
			clean[wf] = {
				...layout,
				zenMode: false,
				left: { ...layout.left, iconFlyoutPanelId: null },
				right: { ...layout.right, iconFlyoutPanelId: null }
			}
		}
		window.localStorage.setItem(DOCK_WORKFLOW_MAP_STORAGE_KEY, JSON.stringify(clean))
	} catch {
		// Ignore quota / privacy mode storage errors
	}
}
