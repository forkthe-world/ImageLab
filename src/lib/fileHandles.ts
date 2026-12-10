// Native & File System Access Handle Registry
// ----------------------------------------------
// Description: Tracks per-document FileSystemFileHandle references so Ctrl+S can save directly
// back into an open .imagelab file in-place, while Save As (Ctrl+Shift+S) prompts a new file.

import { saveBytesWithPicker } from './localFiles'

const docHandles = new Map<string, FileSystemFileHandle>()

export function setDocFileHandle(docId: string, handle: FileSystemFileHandle): void {
	docHandles.set(docId, handle)
}

export function getDocFileHandle(docId: string): FileSystemFileHandle | undefined {
	return docHandles.get(docId)
}

export function clearDocFileHandle(docId: string): void {
	docHandles.delete(docId)
}

interface PickerWindow extends Window {
	showOpenFilePicker?: (opts: unknown) => Promise<FileSystemFileHandle[]>
	showSaveFilePicker?: (opts: unknown) => Promise<FileSystemFileHandle>
}

export async function openProjectWithHandle(): Promise<{
	file: File
	handle?: FileSystemFileHandle
} | null> {
	if (typeof window === 'undefined') return null
	const w = window as PickerWindow
	if (typeof w.showOpenFilePicker !== 'function') return null
	try {
		const handles = await w.showOpenFilePicker({
			multiple: false,
			types: [
				{
					description: 'ImageLab Project or Image',
					accept: {
						'application/vnd.imagelab+zip': ['.imagelab'],
						'image/*': ['.png', '.jpg', '.jpeg', '.webp', '.svg']
					}
				}
			]
		})
		const handle = handles[0]
		if (!handle) return null
		const file = await handle.getFile()
		return { file, handle }
	} catch (err) {
		if ((err as { name?: string })?.name === 'AbortError') return null
		return null
	}
}

export async function saveBytesToDocHandle(
	docId: string,
	suggestedName: string,
	bytes: Uint8Array,
	forceSaveAs = false
): Promise<{ saved: boolean; fileName?: string }> {
	if (typeof window === 'undefined') return { saved: false }

	const existing = !forceSaveAs ? docHandles.get(docId) : undefined
	if (existing && typeof existing.createWritable === 'function') {
		try {
			const writable = await existing.createWritable()
			const copy = new Uint8Array(bytes.byteLength)
			copy.set(bytes)
			await writable.write(copy)
			await writable.close()
			return { saved: true, fileName: existing.name }
		} catch {
			// Fall back to picker if permission was revoked or handle is stale
		}
	}

	const w = window as PickerWindow
	if (typeof w.showSaveFilePicker === 'function') {
		try {
			const handle = await w.showSaveFilePicker({
				suggestedName,
				types: [
					{
						description: 'ImageLab Project',
						accept: { 'application/vnd.imagelab+zip': ['.imagelab'] }
					}
				]
			})
			const writable = await handle.createWritable()
			const copy = new Uint8Array(bytes.byteLength)
			copy.set(bytes)
			await writable.write(copy)
			await writable.close()
			docHandles.set(docId, handle)
			return { saved: true, fileName: handle.name }
		} catch (err) {
			if ((err as { name?: string })?.name === 'AbortError') return { saved: false }
		}
	}

	const ok = await saveBytesWithPicker(
		suggestedName,
		bytes,
		'ImageLab Project',
		'application/vnd.imagelab+zip',
		['.imagelab']
	)
	return { saved: ok, fileName: ok ? suggestedName : undefined }
}

