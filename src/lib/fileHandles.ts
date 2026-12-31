// Native & File System Access Handle Registry
// ----------------------------------------------
// Description: Tracks per-document native Tauri paths and browser FileSystemFileHandle references
// so Ctrl+S saves directly in-place into an open .ilb/.imagelab file, while Save As prompts a new file.

import { IMAGELAB_MIMETYPE, PROJECT_FILE_EXT } from './container'

import { saveBytesWithPicker } from './localFiles'
import {
	getPathBasename,
	isTauriRuntime,
	pickNativeSaveFile,
	writeNativeFileBinary
} from './platform'

const docHandles = new Map<string, FileSystemFileHandle>()
const docNativePaths = new Map<string, string>()

export function setDocFileHandle(docId: string, handle: FileSystemFileHandle): void {
	docHandles.set(docId, handle)
}

export function getDocFileHandle(docId: string): FileSystemFileHandle | undefined {
	return docHandles.get(docId)
}

export function setDocNativePath(docId: string, nativePath: string): void {
	docNativePaths.set(docId, nativePath)
}

export function getDocNativePath(docId: string): string | undefined {
	return docNativePaths.get(docId)
}

export function clearDocFileHandle(docId: string): void {
	docHandles.delete(docId)
	docNativePaths.delete(docId)
}

interface PickerWindow extends Window {
	showOpenFilePicker?: (opts: unknown) => Promise<FileSystemFileHandle[]>
	showSaveFilePicker?: (opts: unknown) => Promise<FileSystemFileHandle>
}

export type OpenPickerResult =
	| { status: 'picked'; items: Array<{ file: File; handle?: FileSystemFileHandle }> }
	| { status: 'cancelled' }
	| { status: 'unsupported' }

export async function openProjectWithHandle(): Promise<OpenPickerResult> {
	if (typeof window === 'undefined') return { status: 'unsupported' }
	const w = window as PickerWindow
	if (typeof w.showOpenFilePicker !== 'function') return { status: 'unsupported' }
	try {
		const handles = await w.showOpenFilePicker({
			multiple: true,
			types: [
				{
					description:
						'ImageLab Project, PDF, Illustrator (.ai), InDesign (.idml/.indd), PSD, or Image',
					accept: {
						'application/vnd.imagelab+zip': ['.ilb', '.imagelab'],
						'application/pdf': ['.pdf'],
						'application/postscript': ['.ai'],
						'application/vnd.adobe.indesign-idml-package': ['.idml'],
						'application/x-indesign': ['.indd'],
						'application/octet-stream': ['.abr', '.ilbr', '.imagelab-brush'],
						'image/vnd.adobe.photoshop': ['.psd'],
						'image/*': ['.png', '.jpg', '.jpeg', '.webp', '.avif', '.svg']
					}
				},
				{
					description: 'Photoshop & ImageLab Brush Packs (.abr, .ilbr)',
					accept: {
						'application/octet-stream': ['.abr', '.ilbr', '.imagelab-brush']
					}
				}
			]
		})
		const items: Array<{ file: File; handle?: FileSystemFileHandle }> = []
		for (const handle of handles) {
			const file = await handle.getFile()
			items.push({ file, handle })
		}
		if (items.length === 0) return { status: 'cancelled' }
		return { status: 'picked', items }
	} catch (err) {
		if ((err as { name?: string })?.name === 'AbortError') return { status: 'cancelled' }
		return { status: 'unsupported' }
	}
}

export async function saveBytesToDocHandle(
	docId: string,
	suggestedName: string,
	bytes: Uint8Array,
	forceSaveAs = false
): Promise<{ saved: boolean; fileName?: string; path?: string }> {
	if (typeof window === 'undefined') return { saved: false }

	// Native Tauri desktop path-tracked in-place Save & Save As (zero-JSON binary IPC)
	if (isTauriRuntime()) {
		const existingPath = !forceSaveAs ? docNativePaths.get(docId) : undefined
		if (existingPath) {
			try {
				await writeNativeFileBinary(existingPath, bytes)
				return { saved: true, fileName: getPathBasename(existingPath), path: existingPath }
			} catch {
				// Fall through to Save As dialog if original path became unwritable
			}
		}

		const picked = await pickNativeSaveFile({
			filename: suggestedName,
			description: 'ImageLab Project',
			extensions: [`.${PROJECT_FILE_EXT}`]
		})
		if (!picked) return { saved: false }
		await writeNativeFileBinary(picked.path, bytes)
		docNativePaths.set(docId, picked.path)
		return { saved: true, fileName: picked.name, path: picked.path }
	}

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
						accept: { [IMAGELAB_MIMETYPE]: [`.${PROJECT_FILE_EXT}`] }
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
		IMAGELAB_MIMETYPE,
		[`.${PROJECT_FILE_EXT}`]
	)
	return { saved: ok, fileName: ok ? suggestedName : undefined }
}
