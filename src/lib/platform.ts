// Cross-Platform Runtime Adapter (Browser + Tauri v2)
// ----------------------------------------------------
// Description: Isolates Tauri desktop IPC, native file pickers, clipboard, and Web Storage
// behind SSR-safe helpers so the same static Astro bundle runs in browsers and Tauri WebViews.

export type RuntimePlatform = 'tauri' | 'browser'
export type KeyStorageMode = 'local' | 'session'

export interface OpenedBinaryFile {
	name: string
	mime: string
	bytes: Uint8Array
}

interface TauriInvokeWindow {
	__TAURI__?: {
		core?: {
			invoke?: <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>
		}
	}
	__TAURI_INTERNALS__?: {
		invoke?: <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>
	}
}

interface RawTauriOpenedFile {
	name: string
	mime: string
	bytes: number[]
}

type SavePicker = (opts: unknown) => Promise<{
	name: string
	createWritable: () => Promise<{
		write: (d: Uint8Array | Blob | string) => Promise<void>
		close: () => Promise<void>
	}>
}>

function getTauriInvoker(): (<T>(cmd: string, args?: Record<string, unknown>) => Promise<T>) | null {
	if (typeof window === 'undefined') return null
	const w = window as unknown as TauriInvokeWindow
	return w.__TAURI__?.core?.invoke ?? w.__TAURI_INTERNALS__?.invoke ?? null
}

export function isTauriRuntime(): boolean {
	return getTauriInvoker() !== null
}

export function getRuntimePlatform(): RuntimePlatform {
	return isTauriRuntime() ? 'tauri' : 'browser'
}

export async function invokeTauri<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
	const invoker = getTauriInvoker()
	if (!invoker) {
		throw new Error(`Tauri runtime unavailable for command "${cmd}"`)
	}
	return invoker<T>(cmd, args)
}

export async function saveBinaryFile(opts: {
	filename: string
	bytes: Uint8Array
	description: string
	mime: string
	extensions: string[]
}): Promise<boolean> {
	if (typeof window === 'undefined') return false

	if (isTauriRuntime()) {
		const savedPath = await invokeTauri<string | null>('save_file_bytes', {
			defaultName: opts.filename,
			bytes: Array.from(opts.bytes),
			filterName: opts.description,
			extensions: opts.extensions.map((ext) => ext.replace(/^\./, ''))
		})
		return Boolean(savedPath)
	}

	const w = window as unknown as { showSaveFilePicker?: SavePicker }
	if (typeof w.showSaveFilePicker === 'function') {
		try {
			const handle = await w.showSaveFilePicker({
				suggestedName: opts.filename,
				types: [{ description: opts.description, accept: { [opts.mime]: opts.extensions } }]
			})
			const writable = await handle.createWritable()
			await writable.write(new Uint8Array(opts.bytes))
			await writable.close()
			return true
		} catch (err) {
			if (err instanceof DOMException && err.name === 'AbortError') return false
		}
	}

	const blob = new Blob([new Uint8Array(opts.bytes)], { type: opts.mime })
	const url = URL.createObjectURL(blob)
	const a = document.createElement('a')
	a.href = url
	a.download = opts.filename
	document.body.appendChild(a)
	a.click()
	a.remove()
	setTimeout(() => URL.revokeObjectURL(url), 1000)
	return true
}

export async function openBinaryFilesNative(opts: {
	description: string
	extensions: string[]
	multiple?: boolean
}): Promise<OpenedBinaryFile[] | null> {
	if (!isTauriRuntime()) return null
	const raw = await invokeTauri<RawTauriOpenedFile[]>('open_file_bytes', {
		filterName: opts.description,
		extensions: opts.extensions.map((ext) => ext.replace(/^\./, '')),
		multiple: opts.multiple ?? true
	})
	return raw.map((entry) => ({
		name: entry.name,
		mime: entry.mime,
		bytes: new Uint8Array(entry.bytes)
	}))
}

export async function takeTauriStartupFiles(): Promise<OpenedBinaryFile[]> {
	if (!isTauriRuntime()) return []
	try {
		const raw = await invokeTauri<RawTauriOpenedFile[]>('take_startup_files')
		return raw.map((entry) => ({
			name: entry.name,
			mime: entry.mime,
			bytes: new Uint8Array(entry.bytes)
		}))
	} catch {
		return []
	}
}

export function readStorageJson<T>(storage: KeyStorageMode, key: string): T | null {
	if (typeof window === 'undefined') return null
	try {
		const store = storage === 'session' ? window.sessionStorage : window.localStorage
		const raw = store.getItem(key)
		if (!raw) return null
		return JSON.parse(raw) as T
	} catch {
		return null
	}
}

export function writeStorageJson(storage: KeyStorageMode, key: string, value: unknown): void {
	if (typeof window === 'undefined') return
	try {
		const store = storage === 'session' ? window.sessionStorage : window.localStorage
		store.setItem(key, JSON.stringify(value))
	} catch {
		// Ignore private browsing or quota errors
	}
}

export function removeStorageKey(storage: KeyStorageMode, key: string): void {
	if (typeof window === 'undefined') return
	try {
		const store = storage === 'session' ? window.sessionStorage : window.localStorage
		store.removeItem(key)
	} catch {
		// Ignore storage restrictions
	}
}

export async function copyImageBlobToClipboard(blob: Blob): Promise<boolean> {
	if (
		typeof navigator === 'undefined' ||
		!navigator.clipboard ||
		typeof navigator.clipboard.write !== 'function' ||
		typeof ClipboardItem === 'undefined'
	) {
		return false
	}
	try {
		const mime = blob.type || 'image/png'
		await navigator.clipboard.write([new ClipboardItem({ [mime]: blob })])
		return true
	} catch {
		return false
	}
}

export function extractClipboardImageFiles(dt: DataTransfer | null): File[] {
	if (!dt) return []
	const out: File[] = []
	if (dt.items) {
		for (const item of Array.from(dt.items)) {
			if (item.kind === 'file' && item.type.startsWith('image/')) {
				const f = item.getAsFile()
				if (f) out.push(f)
			}
		}
	}
	if (out.length === 0 && dt.files) {
		for (const f of Array.from(dt.files)) {
			if (f.type.startsWith('image/')) out.push(f)
		}
	}
	return out
}

