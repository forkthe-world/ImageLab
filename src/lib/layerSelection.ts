// Multi-Layer Selection & Block Reorder Helpers
// ---------------------------------------------
// Description: DOM-free pure helpers for multi-layer selection, range/toggle updates, and block reordering.

export function normalizeSelectedIds(
	allIds: string[],
	selectedIds: string[],
	primaryId: string | null
): string[] {
	const idSet = new Set(allIds)
	const seen = new Set<string>()
	const valid: string[] = []
	for (const id of selectedIds) {
		if (idSet.has(id) && !seen.has(id)) {
			seen.add(id)
			valid.push(id)
		}
	}
	if (valid.length > 0) return valid
	if (primaryId && idSet.has(primaryId)) return [primaryId]
	return []
}

export function toggleSelectionId(
	allIds: string[],
	currentIds: string[],
	primaryId: string | null,
	targetId: string
): { ids: string[]; primaryId: string | null } {
	const normalized = normalizeSelectedIds(allIds, currentIds, primaryId)
	if (!allIds.includes(targetId)) {
		return {
			ids: normalized,
			primaryId: normalized.includes(primaryId ?? '') ? primaryId : (normalized[0] ?? null)
		}
	}
	if (normalized.includes(targetId)) {
		if (normalized.length <= 1) {
			return { ids: normalized, primaryId: normalized[0] ?? null }
		}
		const next = normalized.filter((id) => id !== targetId)
		const nextPrimary = primaryId === targetId ? next[next.length - 1] : primaryId
		return { ids: next, primaryId: nextPrimary }
	}
	return { ids: [...normalized, targetId], primaryId: targetId }
}

export function computeRangeSelection(
	allIds: string[],
	anchorId: string | null,
	targetId: string
): { ids: string[]; primaryId: string | null } {
	const targetIdx = allIds.indexOf(targetId)
	if (targetIdx < 0) return { ids: [], primaryId: anchorId }
	const anchorIdx = anchorId ? allIds.indexOf(anchorId) : -1
	if (anchorIdx < 0) {
		return { ids: [targetId], primaryId: targetId }
	}
	const lo = Math.min(anchorIdx, targetIdx)
	const hi = Math.max(anchorIdx, targetIdx)
	return { ids: allIds.slice(lo, hi + 1), primaryId: anchorId }
}

export function reorderLayerBlock<T extends { id: string }>(
	layers: T[],
	selectedIds: string[],
	targetLayerId: string,
	pos: 'above' | 'below'
): T[] {
	const selSet = new Set(selectedIds)
	if (selSet.size === 0 || selSet.has(targetLayerId)) return layers
	const moving = layers.filter((l) => selSet.has(l.id))
	if (moving.length === 0) return layers
	const remaining = layers.filter((l) => !selSet.has(l.id))
	const targetIdx = remaining.findIndex((l) => l.id === targetLayerId)
	if (targetIdx < 0) return layers
	const insertIdx = pos === 'above' ? targetIdx + 1 : targetIdx
	const next = [...remaining]
	next.splice(insertIdx, 0, ...moving)
	return next
}

export function stepLayerBlockOrder<T extends { id: string }>(
	layers: T[],
	selectedIds: string[],
	direction: 'up' | 'down'
): T[] {
	const selSet = new Set(selectedIds)
	if (selSet.size === 0 || layers.length < 2) return layers
	const next = [...layers]
	let moved = false
	if (direction === 'up') {
		for (let i = next.length - 2; i >= 0; i--) {
			if (selSet.has(next[i].id) && !selSet.has(next[i + 1].id)) {
				const tmp = next[i]
				next[i] = next[i + 1]
				next[i + 1] = tmp
				moved = true
			}
		}
	} else {
		for (let i = 1; i < next.length; i++) {
			if (selSet.has(next[i].id) && !selSet.has(next[i - 1].id)) {
				const tmp = next[i]
				next[i] = next[i - 1]
				next[i - 1] = tmp
				moved = true
			}
		}
	}
	return moved ? next : layers
}
