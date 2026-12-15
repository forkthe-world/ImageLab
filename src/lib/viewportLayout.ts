// Document Viewport Split-Tree & Arrange Layout Engine
// ----------------------------------------------------
// Description: Zero-dependency binary split tree, floating document windows, Photoshop-style
// Arrange presets (Consolidate / 2-Up / 3-Up / 2x2 Grid / Float), live same-doc mirror views,
// hybrid AppBar/per-pane tab switching, and detached OS window manifest.

import type { DockPanelId } from './dockLayout'
import type { ViewChannel } from './types'

export interface DocViewTab {
	viewId: string
	docId: string
	channelOverride?: ViewChannel | null
}

export interface ViewportPaneNode {
	kind: 'pane'
	id: string
	tabs: DocViewTab[]
	activeViewId: string
}

export interface ViewportSplitNode {
	kind: 'split'
	id: string
	direction: 'row' | 'col'
	ratio: number
	first: ViewportNode
	second: ViewportNode
}

export type ViewportNode = ViewportPaneNode | ViewportSplitNode

export interface FloatingDocWindow {
	id: string
	tabs: DocViewTab[]
	activeViewId: string
	x: number
	y: number
	width: number
	height: number
	zIndex: number
}

export interface DetachedWindowRecord {
	label: string
	kind: 'view' | 'panel'
	docId?: string
	viewId?: string
	panels?: DockPanelId[]
	activePanel?: DockPanelId
	x?: number
	y?: number
	width: number
	height: number
}

export interface ViewportLayoutState {
	version: 1
	root: ViewportNode
	activePaneId: string
	floating: FloatingDocWindow[]
	detached: DetachedWindowRecord[]
}

export type ArrangePresetId =
	| 'consolidate'
	| '2up-vertical'
	| '2up-horizontal'
	| '3up'
	| 'grid-2x2'
	| 'float-active'
	| 'float-all'

export type DocDropTarget =
	| { kind: 'pane-tab'; paneId: string; index?: number }
	| { kind: 'pane-split'; paneId: string; edge: 'left' | 'right' | 'top' | 'bottom' }
	| { kind: 'floating-tab'; floatingId: string; index?: number }
	| { kind: 'float'; x: number; y: number }

export type DocViewLocation =
	| { where: 'pane'; paneId: string; tabIndex: number; tab: DocViewTab }
	| { where: 'floating'; floatingId: string; tabIndex: number; tab: DocViewTab }
	| { where: 'detached'; label: string; record: DetachedWindowRecord }

export const DETACHED_PANELS_STORAGE_KEY = 'imagelab.detachedPanels.v1'
const MIN_SPLIT_RATIO = 0.18
const MAX_SPLIT_RATIO = 0.82
export const MAX_LIVE_WEBGL_PANES = 6

let seq = 1
export function makeViewId(prefix = 'view'): string {
	seq += 1
	return `${prefix}-${seq}-${Math.random().toString(36).slice(2, 6)}`
}

export function clampSplitRatio(ratio: number): number {
	if (!Number.isFinite(ratio)) return 0.5
	return Math.max(MIN_SPLIT_RATIO, Math.min(MAX_SPLIT_RATIO, ratio))
}

function cloneNode(node: ViewportNode): ViewportNode {
	if (node.kind === 'pane') {
		return {
			kind: 'pane',
			id: node.id,
			activeViewId: node.activeViewId,
			tabs: node.tabs.map((t) => ({ ...t }))
		}
	}
	return {
		kind: 'split',
		id: node.id,
		direction: node.direction,
		ratio: node.ratio,
		first: cloneNode(node.first),
		second: cloneNode(node.second)
	}
}

function cloneLayout(layout: ViewportLayoutState): ViewportLayoutState {
	return {
		version: 1,
		root: cloneNode(layout.root),
		activePaneId: layout.activePaneId,
		floating: layout.floating.map((f) => ({ ...f, tabs: f.tabs.map((t) => ({ ...t })) })),
		detached: layout.detached.map((d) => ({
			...d,
			panels: d.panels ? [...d.panels] : undefined
		}))
	}
}

export function createInitialViewportLayout(
	docIds: string[],
	activeDocId: string
): ViewportLayoutState {
	const paneId = 'pane-main'
	const tabs: DocViewTab[] = docIds.map((docId) => ({
		viewId: makeViewId('view'),
		docId
	}))
	const activeTab = tabs.find((t) => t.docId === activeDocId) ?? tabs[0]
	return {
		version: 1,
		root: {
			kind: 'pane',
			id: paneId,
			tabs,
			activeViewId: activeTab?.viewId ?? ''
		},
		activePaneId: paneId,
		floating: [],
		detached: []
	}
}

/**
 * Hybrid document tab bar rule:
 * When Main has a single pane and no in-app floating document windows, tabs stay inside AppBar
 * (zero wasted 26px header height); switching to >=2 panes or floating automatically activates
 * slim per-pane document tab strips.
 */
export function isSinglePaneMode(layout: ViewportLayoutState): boolean {
	return layout.root.kind === 'pane' && layout.floating.length === 0
}

export function collectAllPanes(node: ViewportNode): ViewportPaneNode[] {
	if (node.kind === 'pane') return [node]
	return [...collectAllPanes(node.first), ...collectAllPanes(node.second)]
}

export function findPaneById(node: ViewportNode, paneId: string): ViewportPaneNode | null {
	if (node.kind === 'pane') return node.id === paneId ? node : null
	return findPaneById(node.first, paneId) ?? findPaneById(node.second, paneId)
}

export function findViewLocation(
	layout: ViewportLayoutState,
	viewId: string
): DocViewLocation | null {
	for (const pane of collectAllPanes(layout.root)) {
		const idx = pane.tabs.findIndex((t) => t.viewId === viewId)
		if (idx !== -1) {
			return { where: 'pane', paneId: pane.id, tabIndex: idx, tab: pane.tabs[idx]! }
		}
	}
	for (const fl of layout.floating) {
		const idx = fl.tabs.findIndex((t) => t.viewId === viewId)
		if (idx !== -1) {
			return { where: 'floating', floatingId: fl.id, tabIndex: idx, tab: fl.tabs[idx]! }
		}
	}
	for (const det of layout.detached) {
		if (det.kind === 'view' && det.viewId === viewId) {
			return { where: 'detached', label: det.label, record: det }
		}
	}
	return null
}

export function getPaneActiveTab(layout: ViewportLayoutState, paneId: string): DocViewTab | null {
	const pane = findPaneById(layout.root, paneId)
	if (pane) {
		return pane.tabs.find((t) => t.viewId === pane.activeViewId) ?? pane.tabs[0] ?? null
	}
	const fl = layout.floating.find((f) => f.id === paneId)
	if (fl) {
		return fl.tabs.find((t) => t.viewId === fl.activeViewId) ?? fl.tabs[0] ?? null
	}
	return null
}

/** Counts total open views (in-app panes, floating windows, and detached OS windows) for a docId. */
export function getDocViewCount(layout: ViewportLayoutState, docId: string): number {
	let count = 0
	for (const pane of collectAllPanes(layout.root)) {
		for (const t of pane.tabs) {
			if (t.docId === docId) count++
		}
	}
	for (const fl of layout.floating) {
		for (const t of fl.tabs) {
			if (t.docId === docId) count++
		}
	}
	for (const det of layout.detached) {
		if (det.kind === 'view' && det.docId === docId) count++
	}
	return count
}

/** Returns 1-based mirror index (`#1`, `#2`, ...) for a viewId among all views of the same docId. */
export function getDocViewOrdinal(layout: ViewportLayoutState, viewId: string): number {
	const loc = findViewLocation(layout, viewId)
	if (!loc) return 1
	const docId = loc.where === 'detached' ? loc.record.docId : loc.tab.docId
	if (!docId) return 1
	const allViewIds: string[] = []
	for (const pane of collectAllPanes(layout.root)) {
		for (const t of pane.tabs) {
			if (t.docId === docId) allViewIds.push(t.viewId)
		}
	}
	for (const fl of layout.floating) {
		for (const t of fl.tabs) {
			if (t.docId === docId) allViewIds.push(t.viewId)
		}
	}
	for (const det of layout.detached) {
		if (det.kind === 'view' && det.docId === docId && det.viewId) allViewIds.push(det.viewId)
	}
	const idx = allViewIds.indexOf(viewId)
	return idx === -1 ? 1 : idx + 1
}

function pruneEmptySplits(node: ViewportNode): ViewportNode | null {
	if (node.kind === 'pane') {
		return node.tabs.length > 0 ? node : null
	}
	const first = pruneEmptySplits(node.first)
	const second = pruneEmptySplits(node.second)
	if (!first && !second) return null
	if (!first) return second
	if (!second) return first
	return { ...node, first, second }
}

function removeViewFromTree(
	node: ViewportNode,
	viewId: string
): { node: ViewportNode; removed: DocViewTab | null } {
	if (node.kind === 'pane') {
		const idx = node.tabs.findIndex((t) => t.viewId === viewId)
		if (idx === -1) return { node, removed: null }
		const removed = node.tabs[idx]!
		const remaining = node.tabs.filter((t) => t.viewId !== viewId)
		const nextActive =
			node.activeViewId === viewId
				? (remaining[Math.min(idx, remaining.length - 1)]?.viewId ?? '')
				: node.activeViewId
		return {
			node: { ...node, tabs: remaining, activeViewId: nextActive },
			removed
		}
	}
	const left = removeViewFromTree(node.first, viewId)
	if (left.removed) {
		return { node: { ...node, first: left.node }, removed: left.removed }
	}
	const right = removeViewFromTree(node.second, viewId)
	if (right.removed) {
		return { node: { ...node, second: right.node }, removed: right.removed }
	}
	return { node, removed: null }
}

function nextFloatingDocZ(floating: FloatingDocWindow[]): number {
	return floating.reduce((m, f) => Math.max(m, f.zIndex), 24) + 1
}

function ensureValidActivePane(layout: ViewportLayoutState): ViewportLayoutState {
	const panes = collectAllPanes(layout.root)
	const validInRoot = panes.some((p) => p.id === layout.activePaneId)
	const validInFloat = layout.floating.some((f) => f.id === layout.activePaneId)
	if (validInRoot || validInFloat) return layout
	const firstNonEmpty = panes.find((p) => p.tabs.length > 0) ?? panes[0]
	return {
		...layout,
		activePaneId: firstNonEmpty?.id ?? layout.floating[0]?.id ?? 'pane-main'
	}
}

export function syncLayoutWithDocuments(
	layout: ViewportLayoutState,
	docIds: string[],
	activeDocId: string
): ViewportLayoutState {
	const validSet = new Set(docIds)
	const next = cloneLayout(layout)

	// 1. Strip views referencing closed documents
	const filterNode = (node: ViewportNode): ViewportNode => {
		if (node.kind === 'pane') {
			const tabs = node.tabs.filter((t) => validSet.has(t.docId))
			const activeViewId = tabs.some((t) => t.viewId === node.activeViewId)
				? node.activeViewId
				: (tabs[0]?.viewId ?? '')
			return { ...node, tabs, activeViewId }
		}
		return { ...node, first: filterNode(node.first), second: filterNode(node.second) }
	}

	const filteredRoot = filterNode(next.root)
	next.root = pruneEmptySplits(filteredRoot) ?? {
		kind: 'pane',
		id: 'pane-main',
		tabs: [],
		activeViewId: ''
	}

	next.floating = next.floating
		.map((f) => {
			const tabs = f.tabs.filter((t) => validSet.has(t.docId))
			const activeViewId = tabs.some((t) => t.viewId === f.activeViewId)
				? f.activeViewId
				: (tabs[0]?.viewId ?? '')
			return { ...f, tabs, activeViewId }
		})
		.filter((f) => f.tabs.length > 0)

	next.detached = next.detached.filter(
		(d) => d.kind === 'panel' || (d.docId && validSet.has(d.docId))
	)

	// 2. Ensure every open document exists in at least one view (pane, floating, or detached)
	const represented = new Set<string>()
	for (const p of collectAllPanes(next.root)) {
		for (const t of p.tabs) represented.add(t.docId)
	}
	for (const f of next.floating) {
		for (const t of f.tabs) represented.add(t.docId)
	}
	for (const d of next.detached) {
		if (d.kind === 'view' && d.docId) represented.add(d.docId)
	}

	const targetPane = findPaneById(next.root, next.activePaneId) ?? collectAllPanes(next.root)[0]!
	for (const docId of docIds) {
		if (!represented.has(docId)) {
			const created: DocViewTab = { viewId: makeViewId('view'), docId }
			targetPane.tabs.push(created)
			if (docId === activeDocId || !targetPane.activeViewId) {
				targetPane.activeViewId = created.viewId
			}
		}
	}

	// 3. Focus a pane showing activeDocId if the currently active pane no longer shows it
	const currentActiveTab = getPaneActiveTab(next, next.activePaneId)
	if (currentActiveTab?.docId !== activeDocId) {
		let matched = false
		for (const pane of collectAllPanes(next.root)) {
			const hit = pane.tabs.find((t) => t.docId === activeDocId)
			if (hit) {
				pane.activeViewId = hit.viewId
				next.activePaneId = pane.id
				matched = true
				break
			}
		}
		if (!matched) {
			for (const fl of next.floating) {
				const hit = fl.tabs.find((t) => t.docId === activeDocId)
				if (hit) {
					fl.activeViewId = hit.viewId
					next.activePaneId = fl.id
					break
				}
			}
		}
	}

	return ensureValidActivePane(next)
}

export function focusPaneOrView(
	layout: ViewportLayoutState,
	paneId: string,
	viewId?: string
): { layout: ViewportLayoutState; activeDocId: string | null } {
	const next = cloneLayout(layout)
	const pane = findPaneById(next.root, paneId)
	if (pane) {
		if (viewId && pane.tabs.some((t) => t.viewId === viewId)) {
			pane.activeViewId = viewId
		}
		next.activePaneId = pane.id
		const tab = pane.tabs.find((t) => t.viewId === pane.activeViewId) ?? pane.tabs[0]
		return { layout: next, activeDocId: tab?.docId ?? null }
	}
	const fl = next.floating.find((f) => f.id === paneId)
	if (fl) {
		if (viewId && fl.tabs.some((t) => t.viewId === viewId)) {
			fl.activeViewId = viewId
		}
		fl.zIndex = nextFloatingDocZ(next.floating)
		next.activePaneId = fl.id
		const tab = fl.tabs.find((t) => t.viewId === fl.activeViewId) ?? fl.tabs[0]
		return { layout: next, activeDocId: tab?.docId ?? null }
	}
	return { layout, activeDocId: null }
}

export function setDocViewChannelOverride(
	layout: ViewportLayoutState,
	viewId: string,
	channel: ViewChannel | null
): ViewportLayoutState {
	const next = cloneLayout(layout)
	for (const pane of collectAllPanes(next.root)) {
		const tab = pane.tabs.find((t) => t.viewId === viewId)
		if (tab) {
			tab.channelOverride = channel
			return next
		}
	}
	for (const fl of next.floating) {
		const tab = fl.tabs.find((t) => t.viewId === viewId)
		if (tab) {
			tab.channelOverride = channel
			return next
		}
	}
	return layout
}

function splitPaneInTree(
	node: ViewportNode,
	targetPaneId: string,
	edge: 'left' | 'right' | 'top' | 'bottom',
	tab: DocViewTab,
	newPaneId: string
): ViewportNode {
	if (node.kind === 'pane') {
		if (node.id !== targetPaneId) return node
		const created: ViewportPaneNode = {
			kind: 'pane',
			id: newPaneId,
			tabs: [tab],
			activeViewId: tab.viewId
		}
		const direction: 'row' | 'col' = edge === 'left' || edge === 'right' ? 'row' : 'col'
		const first = edge === 'left' || edge === 'top' ? created : node
		const second = edge === 'left' || edge === 'top' ? node : created
		return {
			kind: 'split',
			id: makeViewId('split'),
			direction,
			ratio: 0.5,
			first,
			second
		}
	}
	return {
		...node,
		first: splitPaneInTree(node.first, targetPaneId, edge, tab, newPaneId),
		second: splitPaneInTree(node.second, targetPaneId, edge, tab, newPaneId)
	}
}

export function moveDocViewTab(
	layout: ViewportLayoutState,
	viewId: string,
	target: DocDropTarget
): ViewportLayoutState {
	const currentLoc = findViewLocation(layout, viewId)
	if (!currentLoc || currentLoc.where === 'detached') return layout

	// Guard no-op: splitting the sole tab of a pane onto that exact same pane
	if (
		currentLoc.where === 'pane' &&
		target.kind === 'pane-split' &&
		currentLoc.paneId === target.paneId
	) {
		const srcPane = findPaneById(layout.root, currentLoc.paneId)
		if (srcPane && srcPane.tabs.length <= 1) return layout
	}

	const next = cloneLayout(layout)
	let movedTab: DocViewTab | null = null

	if (currentLoc.where === 'pane') {
		const res = removeViewFromTree(next.root, viewId)
		movedTab = res.removed
		next.root = pruneEmptySplits(res.node) ?? {
			kind: 'pane',
			id: 'pane-main',
			tabs: [],
			activeViewId: ''
		}
	} else {
		const fl = next.floating.find((f) => f.id === currentLoc.floatingId)
		if (fl) {
			const idx = fl.tabs.findIndex((t) => t.viewId === viewId)
			if (idx !== -1) {
				movedTab = fl.tabs[idx]!
				fl.tabs.splice(idx, 1)
				if (fl.activeViewId === viewId) {
					fl.activeViewId = fl.tabs[Math.min(idx, fl.tabs.length - 1)]?.viewId ?? ''
				}
			}
			next.floating = next.floating.filter((f) => f.tabs.length > 0)
		}
	}

	if (!movedTab) return layout

	if (target.kind === 'pane-tab') {
		const dst = findPaneById(next.root, target.paneId) ?? collectAllPanes(next.root)[0]!
		const idx =
			target.index !== undefined
				? Math.max(0, Math.min(dst.tabs.length, target.index))
				: dst.tabs.length
		dst.tabs.splice(idx, 0, movedTab)
		dst.activeViewId = movedTab.viewId
		next.activePaneId = dst.id
		return ensureValidActivePane(next)
	}

	if (target.kind === 'pane-split') {
		const existing = findPaneById(next.root, target.paneId)
		if (!existing) {
			// Target pane collapsed when we removed the tab — fall back to merging into first pane
			const first = collectAllPanes(next.root)[0]!
			first.tabs.push(movedTab)
			first.activeViewId = movedTab.viewId
			next.activePaneId = first.id
			return ensureValidActivePane(next)
		}
		if (existing.tabs.length === 0) {
			existing.tabs.push(movedTab)
			existing.activeViewId = movedTab.viewId
			next.activePaneId = existing.id
			return ensureValidActivePane(next)
		}
		const newPaneId = makeViewId('pane')
		next.root = splitPaneInTree(next.root, target.paneId, target.edge, movedTab, newPaneId)
		next.activePaneId = newPaneId
		return ensureValidActivePane(next)
	}

	if (target.kind === 'floating-tab') {
		const fl = next.floating.find((f) => f.id === target.floatingId)
		if (fl) {
			const idx =
				target.index !== undefined
					? Math.max(0, Math.min(fl.tabs.length, target.index))
					: fl.tabs.length
			fl.tabs.splice(idx, 0, movedTab)
			fl.activeViewId = movedTab.viewId
			fl.zIndex = nextFloatingDocZ(next.floating)
			next.activePaneId = fl.id
			return ensureValidActivePane(next)
		}
	}

	// Float into a new in-app floating document window
	const fx = target.kind === 'float' ? target.x : 120
	const fy = target.kind === 'float' ? target.y : 110
	const floatId = makeViewId('docflt')
	next.floating.push({
		id: floatId,
		tabs: [movedTab],
		activeViewId: movedTab.viewId,
		x: Math.max(16, Math.round(fx)),
		y: Math.max(64, Math.round(fy)),
		width: 560,
		height: 440,
		zIndex: nextFloatingDocZ(next.floating)
	})
	next.activePaneId = floatId
	return ensureValidActivePane(next)
}

export function closeDocView(layout: ViewportLayoutState, viewId: string): ViewportLayoutState {
	const loc = findViewLocation(layout, viewId)
	if (!loc) return layout
	const next = cloneLayout(layout)
	if (loc.where === 'detached') {
		next.detached = next.detached.filter((d) => d.label !== loc.label)
		return next
	}
	if (loc.where === 'pane') {
		const res = removeViewFromTree(next.root, viewId)
		next.root = pruneEmptySplits(res.node) ?? {
			kind: 'pane',
			id: 'pane-main',
			tabs: [],
			activeViewId: ''
		}
	} else {
		const fl = next.floating.find((f) => f.id === loc.floatingId)
		if (fl) {
			const idx = fl.tabs.findIndex((t) => t.viewId === viewId)
			if (idx !== -1) {
				fl.tabs.splice(idx, 1)
				if (fl.activeViewId === viewId) {
					fl.activeViewId = fl.tabs[Math.min(idx, fl.tabs.length - 1)]?.viewId ?? ''
				}
			}
		}
		next.floating = next.floating.filter((f) => f.tabs.length > 0)
	}
	return ensureValidActivePane(next)
}

export function openDuplicateDocView(
	layout: ViewportLayoutState,
	docId: string,
	placement: 'split-right' | 'split-bottom' | 'float' = 'split-right'
): { layout: ViewportLayoutState; createdViewId: string; createdPaneId: string } {
	const next = cloneLayout(layout)
	const created: DocViewTab = { viewId: makeViewId('view'), docId }

	if (placement === 'float') {
		const floatId = makeViewId('docflt')
		const offset = next.floating.length * 24
		next.floating.push({
			id: floatId,
			tabs: [created],
			activeViewId: created.viewId,
			x: 132 + offset,
			y: 96 + offset,
			width: 540,
			height: 420,
			zIndex: nextFloatingDocZ(next.floating)
		})
		next.activePaneId = floatId
		return { layout: next, createdViewId: created.viewId, createdPaneId: floatId }
	}

	const anchorPane = findPaneById(next.root, next.activePaneId) ?? collectAllPanes(next.root)[0]!
	const newPaneId = makeViewId('pane')
	const edge = placement === 'split-bottom' ? 'bottom' : 'right'
	next.root = splitPaneInTree(next.root, anchorPane.id, edge, created, newPaneId)
	next.activePaneId = newPaneId
	return {
		layout: ensureValidActivePane(next),
		createdViewId: created.viewId,
		createdPaneId: newPaneId
	}
}

export function arrangeDocuments(
	layout: ViewportLayoutState,
	preset: ArrangePresetId,
	docIds: string[],
	activeDocId: string
): ViewportLayoutState {
	if (docIds.length === 0) return layout
	// Collect existing unique in-app tabs in document order, preserving active doc first
	const existingTabs: DocViewTab[] = []
	const seenDoc = new Set<string>()
	const orderedDocIds = [activeDocId, ...docIds.filter((id) => id !== activeDocId)].filter((id) =>
		docIds.includes(id)
	)
	const existingByDoc = new Map<string, DocViewTab>()
	for (const p of collectAllPanes(layout.root)) {
		for (const t of p.tabs) {
			if (!existingByDoc.has(t.docId)) existingByDoc.set(t.docId, { ...t })
		}
	}
	for (const f of layout.floating) {
		for (const t of f.tabs) {
			if (!existingByDoc.has(t.docId)) existingByDoc.set(t.docId, { ...t })
		}
	}
	for (const id of orderedDocIds) {
		if (seenDoc.has(id)) continue
		seenDoc.add(id)
		existingTabs.push(existingByDoc.get(id) ?? { viewId: makeViewId('view'), docId: id })
	}

	const detachedPanels = layout.detached.filter((d) => d.kind === 'panel')

	if (preset === 'consolidate') {
		const paneId = 'pane-main'
		const activeTab = existingTabs.find((t) => t.docId === activeDocId) ?? existingTabs[0]!
		return {
			version: 1,
			root: { kind: 'pane', id: paneId, tabs: existingTabs, activeViewId: activeTab.viewId },
			activePaneId: paneId,
			floating: [],
			detached: detachedPanels
		}
	}

	if (preset === 'float-active') {
		const activeTab = getPaneActiveTab(layout, layout.activePaneId)
		if (!activeTab) return layout
		return moveDocViewTab(layout, activeTab.viewId, { kind: 'float', x: 140, y: 108 })
	}

	if (preset === 'float-all') {
		const floating: FloatingDocWindow[] = existingTabs.map((tab, i) => ({
			id: makeViewId('docflt'),
			tabs: [tab],
			activeViewId: tab.viewId,
			x: 96 + i * 32,
			y: 88 + i * 28,
			width: 560,
			height: 440,
			zIndex: 25 + i
		}))
		return {
			version: 1,
			root: { kind: 'pane', id: 'pane-main', tabs: [], activeViewId: '' },
			activePaneId: floating[0]?.id ?? 'pane-main',
			floating,
			detached: detachedPanels
		}
	}

	// Ensure enough views exist for the requested split layout (create live mirrors of activeDoc if needed)
	const makePane = (tabs: DocViewTab[]): ViewportPaneNode => ({
		kind: 'pane',
		id: makeViewId('pane'),
		tabs,
		activeViewId: tabs[0]!.viewId
	})

	const ensureTabs = (minCount: number): DocViewTab[] => {
		const list = [...existingTabs]
		while (list.length < minCount) {
			list.push({ viewId: makeViewId('view'), docId: activeDocId })
		}
		return list
	}

	if (preset === '2up-vertical' || preset === '2up-horizontal') {
		const list = ensureTabs(2)
		const p1 = makePane([list[0]!])
		const p2 = makePane(list.slice(1))
		return {
			version: 1,
			root: {
				kind: 'split',
				id: makeViewId('split'),
				direction: preset === '2up-vertical' ? 'row' : 'col',
				ratio: 0.5,
				first: p1,
				second: p2
			},
			activePaneId: p1.id,
			floating: [],
			detached: detachedPanels
		}
	}

	if (preset === '3up') {
		const list = ensureTabs(3)
		const p1 = makePane([list[0]!])
		const p2 = makePane([list[1]!])
		const p3 = makePane(list.slice(2))
		return {
			version: 1,
			root: {
				kind: 'split',
				id: makeViewId('split'),
				direction: 'row',
				ratio: 0.5,
				first: p1,
				second: {
					kind: 'split',
					id: makeViewId('split'),
					direction: 'col',
					ratio: 0.5,
					first: p2,
					second: p3
				}
			},
			activePaneId: p1.id,
			floating: [],
			detached: detachedPanels
		}
	}

	// grid-2x2
	const list = ensureTabs(4)
	const p1 = makePane([list[0]!])
	const p2 = makePane([list[1]!])
	const p3 = makePane([list[2]!])
	const p4 = makePane(list.slice(3))
	return {
		version: 1,
		root: {
			kind: 'split',
			id: makeViewId('split'),
			direction: 'col',
			ratio: 0.5,
			first: {
				kind: 'split',
				id: makeViewId('split'),
				direction: 'row',
				ratio: 0.5,
				first: p1,
				second: p2
			},
			second: {
				kind: 'split',
				id: makeViewId('split'),
				direction: 'row',
				ratio: 0.5,
				first: p3,
				second: p4
			}
		},
		activePaneId: p1.id,
		floating: [],
		detached: detachedPanels
	}
}

export function resizeSplitRatio(
	layout: ViewportLayoutState,
	splitId: string,
	ratio: number
): ViewportLayoutState {
	const clamped = clampSplitRatio(ratio)
	let changed = false
	const update = (node: ViewportNode): ViewportNode => {
		if (node.kind === 'pane') return node
		if (node.id === splitId) {
			if (Math.abs(node.ratio - clamped) < 0.001) return node
			changed = true
			return { ...node, ratio: clamped }
		}
		return { ...node, first: update(node.first), second: update(node.second) }
	}
	const nextRoot = update(layout.root)
	if (!changed) return layout
	return { ...layout, root: nextRoot }
}

export function updateFloatingDocWindow(
	layout: ViewportLayoutState,
	floatingId: string,
	patch: Partial<Pick<FloatingDocWindow, 'x' | 'y' | 'width' | 'height' | 'activeViewId'>>
): ViewportLayoutState {
	const idx = layout.floating.findIndex((f) => f.id === floatingId)
	if (idx === -1) return layout
	const next = cloneLayout(layout)
	const fl = next.floating[idx]!
	if (patch.x !== undefined && Number.isFinite(patch.x)) fl.x = Math.round(patch.x)
	if (patch.y !== undefined && Number.isFinite(patch.y)) fl.y = Math.max(40, Math.round(patch.y))
	if (patch.width !== undefined && Number.isFinite(patch.width)) {
		fl.width = Math.max(300, Math.min(1400, Math.round(patch.width)))
	}
	if (patch.height !== undefined && Number.isFinite(patch.height)) {
		fl.height = Math.max(220, Math.min(1000, Math.round(patch.height)))
	}
	if (patch.activeViewId && fl.tabs.some((t) => t.viewId === patch.activeViewId)) {
		fl.activeViewId = patch.activeViewId
	}
	return next
}

export function bringFloatingDocToFront(
	layout: ViewportLayoutState,
	floatingId: string
): ViewportLayoutState {
	const fl = layout.floating.find((f) => f.id === floatingId)
	if (!fl) return layout
	const maxZ = layout.floating.reduce((m, f) => Math.max(m, f.zIndex), 24)
	if (fl.zIndex === maxZ && layout.activePaneId === floatingId) return layout
	const next = cloneLayout(layout)
	const target = next.floating.find((f) => f.id === floatingId)
	if (target) target.zIndex = maxZ + 1
	next.activePaneId = floatingId
	return next
}

export function detachViewToOsWindow(
	layout: ViewportLayoutState,
	viewId: string,
	opts: { label: string; x?: number; y?: number; width?: number; height?: number }
): { layout: ViewportLayoutState; record: DetachedWindowRecord | null } {
	const loc = findViewLocation(layout, viewId)
	if (!loc || loc.where === 'detached') return { layout, record: null }
	const tab = loc.tab
	const next = closeDocView(layout, viewId)
	const record: DetachedWindowRecord = {
		label: opts.label,
		kind: 'view',
		docId: tab.docId,
		viewId: tab.viewId,
		x: opts.x,
		y: opts.y,
		width: Math.max(420, Math.round(opts.width ?? 920)),
		height: Math.max(340, Math.round(opts.height ?? 680))
	}
	next.detached = [...next.detached.filter((d) => d.label !== record.label), record]
	return { layout: next, record }
}

/**
 * Safely re-docks a closed or returning detached Document OS window back into Main:
 * - If another view of `docId` already exists inside Main (mirror view), simply clears the record.
 * - Otherwise, restores the document tab back into Main's active pane so no document is lost.
 */
export function reDockDetachedView(
	layout: ViewportLayoutState,
	label: string,
	forceRestoreTab = false
): ViewportLayoutState {
	const rec = layout.detached.find((d) => d.label === label && d.kind === 'view')
	if (!rec) return layout
	const next = cloneLayout(layout)
	next.detached = next.detached.filter((d) => d.label !== label)
	if (!rec.docId) return next

	const existingInMain =
		collectAllPanes(next.root).some((p) => p.tabs.some((t) => t.docId === rec.docId)) ||
		next.floating.some((f) => f.tabs.some((t) => t.docId === rec.docId))

	if (!existingInMain || forceRestoreTab) {
		const dst = findPaneById(next.root, next.activePaneId) ?? collectAllPanes(next.root)[0]!
		const tab: DocViewTab = { viewId: rec.viewId ?? makeViewId('view'), docId: rec.docId }
		dst.tabs.push(tab)
		dst.activeViewId = tab.viewId
		next.activePaneId = dst.id
	}
	return ensureValidActivePane(next)
}

export function upsertDetachedWindow(
	layout: ViewportLayoutState,
	record: DetachedWindowRecord
): ViewportLayoutState {
	const next = cloneLayout(layout)
	next.detached = [...next.detached.filter((d) => d.label !== record.label), record]
	return next
}

export function removeDetachedWindow(
	layout: ViewportLayoutState,
	label: string
): ViewportLayoutState {
	if (!layout.detached.some((d) => d.label === label)) return layout
	const next = cloneLayout(layout)
	next.detached = next.detached.filter((d) => d.label !== label)
	return next
}

export function loadDetachedPanelPrefs(): DetachedWindowRecord[] {
	if (typeof window === 'undefined') return []
	try {
		const raw = window.localStorage.getItem(DETACHED_PANELS_STORAGE_KEY)
		if (!raw) return []
		const parsed = JSON.parse(raw)
		if (!Array.isArray(parsed)) return []
		return parsed.filter((r): r is DetachedWindowRecord =>
			Boolean(
				r &&
				typeof r === 'object' &&
				r.kind === 'panel' &&
				typeof r.label === 'string' &&
				Array.isArray(r.panels) &&
				r.panels.length > 0
			)
		)
	} catch {
		return []
	}
}

export function saveDetachedPanelPrefs(detached: DetachedWindowRecord[]): void {
	if (typeof window === 'undefined') return
	try {
		const panelRecords = detached.filter((d) => d.kind === 'panel')
		window.localStorage.setItem(DETACHED_PANELS_STORAGE_KEY, JSON.stringify(panelRecords))
	} catch {
		// Ignore storage quota errors
	}
}
