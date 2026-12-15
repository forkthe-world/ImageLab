// Async .imagelab Container Client (Web Worker + Fallback)
// --------------------------------------------------------
// Description: Runs save/load in a dedicated Web Worker in browsers/Tauri and falls back cleanly in Node tests.

import { loadProjectContainer, saveProjectContainer } from './container'
import type { StudioDocument } from './types'

type PendingResolver = {
	resolve: (val: unknown) => void
	reject: (err: Error) => void
}

let worker: Worker | null = null
let workerFailed = false
let nextReqId = 1
const pending = new Map<number, PendingResolver>()

function getWorker(): Worker | null {
	if (workerFailed || typeof Worker === 'undefined') return null
	if (worker) return worker
	try {
		worker = new Worker(new URL('./containerWorker.ts', import.meta.url), { type: 'module' })
		worker.onmessage = (
			e: MessageEvent<{
				id: number
				ok: boolean
				bytes?: Uint8Array
				doc?: StudioDocument
				error?: string
			}>
		) => {
			const { id, ok, bytes, doc, error } = e.data
			const entry = pending.get(id)
			if (!entry) return
			pending.delete(id)
			if (ok) {
				entry.resolve(bytes ?? doc)
			} else {
				entry.reject(new Error(error || 'Container worker failed'))
			}
		}
		worker.onerror = (ev) => {
			workerFailed = true
			worker?.terminate()
			worker = null
			const err = new Error(ev.message || 'Container worker crashed')
			for (const [, entry] of pending) {
				entry.reject(err)
			}
			pending.clear()
		}
		return worker
	} catch {
		workerFailed = true
		return null
	}
}

export async function saveProjectContainerAsync(
	doc: StudioDocument,
	thumbnailPng?: Uint8Array
): Promise<Uint8Array> {
	const w = getWorker()
	if (!w) return saveProjectContainer(doc, thumbnailPng)

	return new Promise<Uint8Array>((resolve, reject) => {
		const id = nextReqId++
		pending.set(id, {
			resolve: (v) => resolve(v as Uint8Array),
			reject
		})
		const thumbCopy = thumbnailPng ? new Uint8Array(thumbnailPng) : undefined
		const transfer = thumbCopy ? [thumbCopy.buffer] : []
		w.postMessage({ id, op: 'save', doc, thumbnailPng: thumbCopy }, transfer)
	})
}

export async function loadProjectContainerAsync(bytes: Uint8Array): Promise<StudioDocument> {
	const w = getWorker()
	if (!w) return loadProjectContainer(bytes)

	return new Promise<StudioDocument>((resolve, reject) => {
		const id = nextReqId++
		pending.set(id, {
			resolve: (v) => resolve(v as StudioDocument),
			reject
		})
		const copy = new Uint8Array(bytes.byteLength)
		copy.set(bytes)
		w.postMessage({ id, op: 'load', bytes: copy }, [copy.buffer])
	})
}
