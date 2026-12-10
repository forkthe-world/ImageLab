// Document Tab Strip Helpers
// --------------------------
// Description: Pure dirty-state and close-target helpers for the multi-document AppBar tab strip.

import type { StudioDocument } from './types'

export type CloseTabMode = 'single' | 'others' | 'right' | 'saved' | 'all'

export type TabDocLike = Pick<StudioDocument, 'id' | 'historyIndex' | 'modifiedAt' | 'lastSavedAt'>

export function isDocumentDirty(doc: TabDocLike): boolean {
	return doc.historyIndex > 0 && doc.modifiedAt > (doc.lastSavedAt ?? 0)
}

export function computeDocumentIdsToClose(
	docs: TabDocLike[],
	targetDocId: string,
	mode: CloseTabMode
): string[] {
	switch (mode) {
		case 'single':
			return docs.some((d) => d.id === targetDocId) ? [targetDocId] : []
		case 'others':
			return docs.filter((d) => d.id !== targetDocId).map((d) => d.id)
		case 'right': {
			const idx = docs.findIndex((d) => d.id === targetDocId)
			return idx === -1 ? [] : docs.slice(idx + 1).map((d) => d.id)
		}
		case 'saved':
			return docs.filter((d) => !isDocumentDirty(d)).map((d) => d.id)
		case 'all':
			return docs.map((d) => d.id)
	}
}

