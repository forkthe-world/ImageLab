// .imagelab ZIP Container Web Worker
// ------------------------------------
// Description: Offloads fflate ZIP compression/decompression and SHA-256 verification off the UI thread.

import { loadProjectContainer, saveProjectContainer } from './container'
import type { StudioDocument } from './types'

type WorkerReq =
	| { id: number; op: 'save'; doc: StudioDocument; thumbnailPng?: Uint8Array }
	| { id: number; op: 'load'; bytes: Uint8Array }

self.onmessage = async (e: MessageEvent<WorkerReq>) => {
	const msg = e.data
	try {
		if (msg.op === 'save') {
			const bytes = await saveProjectContainer(msg.doc, msg.thumbnailPng)
			const copy = new Uint8Array(bytes.byteLength)
			copy.set(bytes)
			self.postMessage(
				{ id: msg.id, ok: true, bytes: copy },
				{ transfer: [copy.buffer] }
			)
		} else {
			const doc = await loadProjectContainer(msg.bytes)
			self.postMessage({ id: msg.id, ok: true, doc })
		}
	} catch (err) {
		self.postMessage({
			id: msg.id,
			ok: false,
			error: err instanceof Error ? err.message : 'Container worker error'
		})
	}
}

