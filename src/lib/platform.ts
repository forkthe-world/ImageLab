// Cross-Platform Runtime Adapter (Browser + Tauri v2)
// ----------------------------------------------------
// Description: Isolates Tauri v2 binary IPC, native file/folder dialogs, window chrome controls,
// desktop event listeners, clipboard, and Web Storage behind SSR-safe helpers.

import { invoke } from '@tauri-apps/api/core'
import { listen, type UnlistenFn } from '@tauri-apps/api/event'
import { getCurrentWindow } from '@tauri-apps/api/window'

export type RuntimePlatform = 'tauri' | 'browser'
export type KeyStorageMode = 'local' | 'session'

export interface OpenedBinaryFile {
	name: string
	mime: string
	bytes: Uint8Array
	path?: string
}

export interface NativeFileMeta {
	path: string
	name: string
	mime: string
	size: number
	lastModifiedMs: number
}

export interface NativeSavePick {
	path: string
	name: string
}

export interface NativeFolderMeta {
	path: string
	name: string
}

export interface NativeShootScanResult {
	folderPath: string
	folderName: string
	photos: NativeFileMeta[]
	sidecars: NativeFileMeta[]
}

export type NativeDragKind = 'image' | 'document' | 'brush' | 'folder' | 'mixed' | 'unsupported'

export interface NativeDragHoverPayload {
	hovering: boolean
	x?: number
	y?: number
	nx?: number
	ny?: number
	dragKind?: NativeDragKind
}

export interface NativeDropPayload {
	files: NativeFileMeta[]
	folder: NativeFolderMeta | null
	x?: number
	y?: number
	nx?: number
	ny?: number
}

export interface DetachedWindowBounds {
	label: string
	x: number
	y: number
	width: number
	height: number
}

const browserPopups = new Map<string, Window>()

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

type SavePicker = (opts: unknown) => Promise<{
	name: string
	createWritable: () => Promise<{
		write: (d: Uint8Array | Blob | string) => Promise<void>
		close: () => Promise<void>
	}>
}>

export function isTauriRuntime(): boolean {
	if (typeof window === 'undefined') return false
	const w = window as unknown as TauriInvokeWindow
	return Boolean(w.__TAURI_INTERNALS__?.invoke || w.__TAURI__?.core?.invoke)
}

export function getRuntimePlatform(): RuntimePlatform {
	return isTauriRuntime() ? 'tauri' : 'browser'
}

export type DesktopOsKind = 'windows' | 'macos' | 'linux'
export type DesktopDisplayServer = 'wayland' | 'x11' | 'native'

export interface DesktopEnvInfo {
	os: DesktopOsKind
	arch: string
	displayServer: DesktopDisplayServer
}

export type WindowResizeDirection =
	'North' | 'South' | 'East' | 'West' | 'NorthEast' | 'NorthWest' | 'SouthEast' | 'SouthWest'

let desktopEnvCache: DesktopEnvInfo | null = null
let desktopEnvPromise: Promise<DesktopEnvInfo> | null = null

function inferBrowserDesktopOs(): DesktopOsKind {
	if (typeof navigator === 'undefined') return 'linux'
	const raw = `${(navigator as Navigator & { platform?: string }).platform || ''} ${navigator.userAgent || ''}`
	if (/Win/i.test(raw)) return 'windows'
	if (/Mac|iPhone|iPad|iPod/i.test(raw)) return 'macos'
	return 'linux'
}

export function getCachedDesktopOs(): DesktopOsKind {
	return desktopEnvCache?.os ?? inferBrowserDesktopOs()
}

export async function getDesktopEnv(): Promise<DesktopEnvInfo> {
	if (desktopEnvCache) return desktopEnvCache
	if (!isTauriRuntime()) {
		desktopEnvCache = {
			os: inferBrowserDesktopOs(),
			arch: 'web',
			displayServer: 'native'
		}
		return desktopEnvCache
	}
	if (!desktopEnvPromise) {
		desktopEnvPromise = invoke<DesktopEnvInfo>('get_desktop_env')
			.then((info) => {
				desktopEnvCache = info
				return info
			})
			.catch(() => {
				const fallback: DesktopEnvInfo = {
					os: inferBrowserDesktopOs(),
					arch: 'unknown',
					displayServer: 'native'
				}
				desktopEnvCache = fallback
				return fallback
			})
	}
	return desktopEnvPromise
}

export function joinNativePath(dirPath: string, fileName: string, osHint?: DesktopOsKind): string {
	const os =
		osHint ??
		(dirPath.startsWith('/')
			? 'linux'
			: /^[a-zA-Z]:[\\/]/.test(dirPath) || dirPath.startsWith('\\\\')
				? 'windows'
				: getCachedDesktopOs())
	const sep = os === 'windows' ? '\\' : '/'
	const trimmed = dirPath.replace(/[\\/]+$/, '')
	return `${trimmed}${sep}${fileName}`
}

export function getPathBasename(filePath: string): string {
	const normalized = filePath.replace(/[\\/]+$/, '')
	const idx = Math.max(normalized.lastIndexOf('/'), normalized.lastIndexOf('\\'))
	return idx === -1 ? normalized : normalized.slice(idx + 1)
}

export async function invokeTauri<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
	if (!isTauriRuntime()) {
		throw new Error(`Tauri runtime unavailable for command "${cmd}"`)
	}
	return invoke<T>(cmd, args)
}

export async function readNativeFileBinary(path: string): Promise<Uint8Array> {
	if (!isTauriRuntime()) {
		throw new Error('Tauri runtime unavailable for readNativeFileBinary')
	}
	const buf = await invoke<ArrayBuffer>('read_file_binary', { path })
	return new Uint8Array(buf)
}

export function formatRuntimeError(err: unknown, fallback = 'Unknown error'): string {
	if (typeof err === 'string' && err.trim().length > 0) return err.trim()
	if (err instanceof Error && err.message.trim().length > 0) return err.message.trim()
	if (err && typeof err === 'object' && 'message' in err) {
		const msg = (err as { message?: unknown }).message
		if (typeof msg === 'string' && msg.trim().length > 0) return msg.trim()
	}
	return fallback
}

function toExactUint8Array(bytes: Uint8Array): Uint8Array {
	return bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength
		? bytes
		: bytes.slice()
}

export async function writeNativeFileBinary(path: string, bytes: Uint8Array): Promise<void> {
	if (!isTauriRuntime()) {
		throw new Error('Tauri runtime unavailable for writeNativeFileBinary')
	}
	await invoke<void>('write_file_binary', toExactUint8Array(bytes), {
		headers: { 'x-imagelab-path': encodeURIComponent(path) }
	})
}

export async function pickNativeSaveFile(opts: {
	filename: string
	description: string
	extensions: string[]
}): Promise<NativeSavePick | null> {
	if (!isTauriRuntime()) return null
	return invoke<NativeSavePick | null>('pick_save_file', {
		defaultName: opts.filename,
		filterName: opts.description,
		extensions: opts.extensions.map((ext) => ext.replace(/^\./, ''))
	})
}

export async function pickNativeOpenFiles(opts: {
	description: string
	extensions: string[]
	multiple?: boolean
}): Promise<NativeFileMeta[] | null> {
	if (!isTauriRuntime()) return null
	return invoke<NativeFileMeta[]>('pick_open_files', {
		filterName: opts.description,
		extensions: opts.extensions.map((ext) => ext.replace(/^\./, '')),
		multiple: opts.multiple ?? true
	})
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
		const picked = await pickNativeSaveFile({
			filename: opts.filename,
			description: opts.description,
			extensions: opts.extensions
		})
		if (!picked) return false
		await writeNativeFileBinary(picked.path, opts.bytes)
		return true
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
	const metas = await pickNativeOpenFiles(opts)
	if (metas === null) return null
	const out: OpenedBinaryFile[] = []
	for (const meta of metas) {
		const bytes = await readNativeFileBinary(meta.path)
		out.push({ name: meta.name, mime: meta.mime, bytes, path: meta.path })
	}
	return out
}

export async function takeTauriStartupFiles(): Promise<OpenedBinaryFile[]> {
	if (!isTauriRuntime()) return []
	try {
		const metas = await invoke<NativeFileMeta[]>('take_startup_files')
		const out: OpenedBinaryFile[] = []
		for (const meta of metas) {
			const bytes = await readNativeFileBinary(meta.path)
			out.push({ name: meta.name, mime: meta.mime, bytes, path: meta.path })
		}
		return out
	} catch {
		return []
	}
}

export async function takeTauriStartupFolder(): Promise<NativeFolderMeta | null> {
	if (!isTauriRuntime()) return null
	try {
		return await invoke<NativeFolderMeta | null>('take_startup_folder')
	} catch {
		return null
	}
}

export async function pickShootFolderNative(): Promise<NativeFolderMeta | null> {
	if (!isTauriRuntime()) return null
	return invoke<NativeFolderMeta | null>('pick_shoot_folder')
}

export async function pickExportFolderNative(): Promise<NativeFolderMeta | null> {
	if (!isTauriRuntime()) return null
	return invoke<NativeFolderMeta | null>('pick_export_folder')
}

export async function ensureDefaultShootFolderNative(
	sessionLabel?: string
): Promise<NativeFolderMeta | null> {
	if (!isTauriRuntime()) return null
	return invoke<NativeFolderMeta>('ensure_default_shoot_folder', {
		sessionLabel: sessionLabel ?? null
	})
}

export async function scanShootFolderNative(folderPath: string): Promise<NativeShootScanResult> {
	if (!isTauriRuntime()) {
		throw new Error('Tauri runtime unavailable for scanShootFolderNative')
	}
	return invoke<NativeShootScanResult>('scan_shoot_folder', { folderPath })
}

export async function confirmCloseUnsavedNative(dirtyCount: number): Promise<boolean> {
	if (!isTauriRuntime()) return true
	return invoke<boolean>('confirm_close_unsaved', { dirtyCount })
}

export async function setDesktopWindowTitle(title: string): Promise<void> {
	if (!isTauriRuntime()) return
	try {
		await getCurrentWindow().setTitle(title)
	} catch {
		// Ignore title update errors
	}
}

export async function minimizeDesktopWindow(): Promise<void> {
	if (!isTauriRuntime()) return
	await getCurrentWindow().minimize()
}

export async function toggleDesktopWindowMaximize(): Promise<void> {
	if (!isTauriRuntime()) return
	await getCurrentWindow().toggleMaximize()
}

export async function closeDesktopWindow(): Promise<void> {
	if (!isTauriRuntime()) {
		if (typeof window !== 'undefined') window.close()
		return
	}
	await getCurrentWindow().close()
}

export async function destroyDesktopWindow(): Promise<void> {
	if (!isTauriRuntime()) {
		if (typeof window !== 'undefined') window.close()
		return
	}
	await getCurrentWindow().destroy()
}

export async function getCurrentWindowBounds(): Promise<{
	x: number
	y: number
	width: number
	height: number
}> {
	if (typeof window === 'undefined') return { x: 0, y: 0, width: 1280, height: 800 }
	if (isTauriRuntime()) {
		try {
			const win = getCurrentWindow()
			const [pos, size, scale] = await Promise.all([
				win.outerPosition(),
				win.innerSize(),
				win.scaleFactor()
			])
			const s = Math.max(0.5, scale || 1)
			return {
				x: Math.round(pos.x / s),
				y: Math.round(pos.y / s),
				width: Math.round(size.width / s),
				height: Math.round(size.height / s)
			}
		} catch {
			// Fall through to window screen metrics
		}
	}
	return {
		x: Math.round(window.screenX || 0),
		y: Math.round(window.screenY || 0),
		width: Math.round(window.innerWidth || 1280),
		height: Math.round(window.innerHeight || 800)
	}
}

export type PreferredMonitorSide = 'left' | 'right' | 'top' | 'bottom'

export async function openDetachedStudioWindow(opts: {
	label: string
	urlPath: string
	title: string
	x?: number
	y?: number
	width: number
	height: number
	preferSide?: PreferredMonitorSide
	autoMaximize?: boolean
}): Promise<boolean> {
	if (typeof window === 'undefined') return false
	if (isTauriRuntime()) {
		try {
			await invoke<void>('spawn_detached_window', {
				label: opts.label,
				urlPath: opts.urlPath,
				title: opts.title,
				x: opts.x ?? null,
				y: opts.y ?? null,
				width: opts.width,
				height: opts.height,
				preferSide: opts.preferSide ?? null,
				autoMaximize: opts.autoMaximize ?? null
			})
			return true
		} catch (err) {
			console.warn('[ImageLab] spawn_detached_window failed:', err)
			return false
		}
	}

	const existing = browserPopups.get(opts.label)
	if (existing && !existing.closed) {
		existing.focus()
		return true
	}
	const scr = window.screen as Screen & { availLeft?: number; availTop?: number }
	const availLeft = Math.round(scr.availLeft ?? 0)
	const availTop = Math.round(scr.availTop ?? 0)
	const width = opts.autoMaximize
		? Math.max(800, scr.availWidth || opts.width)
		: Math.round(opts.width)
	const height = opts.autoMaximize
		? Math.max(600, scr.availHeight || opts.height)
		: Math.round(opts.height)
	const left = opts.autoMaximize ? availLeft : Math.round(opts.x ?? window.screenX + 80)
	const top = opts.autoMaximize ? availTop : Math.round(opts.y ?? window.screenY + 60)
	const features = `popup=yes,width=${width},height=${height},left=${left},top=${top},resizable=yes`
	const popup = window.open(opts.urlPath, opts.label, features)
	if (!popup) return false
	browserPopups.set(opts.label, popup)
	return true
}

export async function closeDetachedStudioWindow(label: string): Promise<void> {
	if (typeof window === 'undefined') return
	if (isTauriRuntime()) {
		try {
			await invoke<void>('close_detached_window', { label })
		} catch {
			// Ignore already closed window
		}
		return
	}
	const popup = browserPopups.get(label)
	if (popup && !popup.closed) popup.close()
	browserPopups.delete(label)
}

export async function closeAllDetachedStudioWindows(): Promise<void> {
	if (typeof window === 'undefined') return
	if (isTauriRuntime()) {
		try {
			await invoke<void>('close_all_detached_windows')
		} catch {
			// Ignore shutdown errors
		}
		return
	}
	for (const [, popup] of browserPopups) {
		if (!popup.closed) popup.close()
	}
	browserPopups.clear()
}

export async function listDetachedStudioWindows(): Promise<DetachedWindowBounds[]> {
	if (!isTauriRuntime()) return []
	try {
		return await invoke<DetachedWindowBounds[]>('list_detached_windows')
	} catch {
		return []
	}
}

export async function subscribeDetachedWindowClosed(
	cb: (info: DetachedWindowBounds) => void
): Promise<() => void> {
	if (!isTauriRuntime()) return () => {}
	return listen<DetachedWindowBounds>('imagelab://detached-closed', (e) => cb(e.payload))
}

export async function startDesktopWindowDrag(): Promise<void> {
	if (!isTauriRuntime()) return
	await getCurrentWindow().startDragging()
}

export async function startDesktopWindowResize(dir: WindowResizeDirection): Promise<void> {
	if (!isTauriRuntime()) return
	try {
		await getCurrentWindow().startResizeDragging(dir)
	} catch {
		// Ignore on compositors that disallow programmatic resize drag
	}
}

export async function encodeWebpNative(
	rgba: Uint8Array,
	width: number,
	height: number
): Promise<Uint8Array | null> {
	if (!isTauriRuntime()) return null
	try {
		const buf = await invoke<ArrayBuffer>('encode_webp_native', toExactUint8Array(rgba), {
			headers: {
				'x-imagelab-width': String(Math.round(width)),
				'x-imagelab-height': String(Math.round(height))
			}
		})
		return new Uint8Array(buf)
	} catch {
		return null
	}
}

export async function isDesktopWindowMaximized(): Promise<boolean> {
	if (!isTauriRuntime()) return false
	try {
		return await getCurrentWindow().isMaximized()
	} catch {
		return false
	}
}

export async function subscribeDesktopWindowMaximized(
	cb: (maximized: boolean) => void
): Promise<() => void> {
	if (!isTauriRuntime()) return () => {}
	const win = getCurrentWindow()
	let active = true
	const sync = async () => {
		try {
			const max = await win.isMaximized()
			if (active) cb(max)
		} catch {
			// Ignore transient window state queries
		}
	}
	void sync()
	const unlisten = await win.onResized(() => {
		void sync()
	})
	return () => {
		active = false
		unlisten()
	}
}

export async function subscribeDesktopCloseRequested(opts: {
	getDirtyCount: () => number
	onConfirmClose?: (dirtyCount: number) => Promise<boolean>
	onBeforeQuit: () => Promise<void>
}): Promise<() => void> {
	if (!isTauriRuntime()) return () => {}
	const win = getCurrentWindow()
	let prompting = false
	const unlisten = await win.onCloseRequested(async (event) => {
		const dirtyCount = opts.getDirtyCount()
		if (dirtyCount <= 0) {
			event.preventDefault()
			await opts.onBeforeQuit()
			await win.destroy()
			return
		}
		event.preventDefault()
		if (prompting) return
		prompting = true
		try {
			const shouldQuit = opts.onConfirmClose
				? await opts.onConfirmClose(dirtyCount)
				: await confirmCloseUnsavedNative(dirtyCount)
			if (shouldQuit) {
				await opts.onBeforeQuit()
				await win.destroy()
			}
		} finally {
			prompting = false
		}
	})
	return unlisten
}

export async function subscribeTauriDesktopEvents(handlers: {
	onOpenFiles?: (files: NativeFileMeta[]) => void
	onOpenFolder?: (folder: NativeFolderMeta) => void
	onDragHover?: (
		hovering: boolean,
		x?: number,
		y?: number,
		nx?: number,
		ny?: number,
		dragKind?: NativeDragKind
	) => void
	onNativeDrop?: (payload: NativeDropPayload) => void
	onMenuAbout?: () => void
	onMenuSettings?: () => void
}): Promise<() => void> {
	if (!isTauriRuntime()) return () => {}
	const unlisteners: UnlistenFn[] = []
	if (handlers.onOpenFiles) {
		unlisteners.push(
			await listen<NativeFileMeta[]>('imagelab://open-files', (e) =>
				handlers.onOpenFiles?.(e.payload)
			)
		)
	}
	if (handlers.onOpenFolder) {
		unlisteners.push(
			await listen<NativeFolderMeta>('imagelab://open-folder', (e) =>
				handlers.onOpenFolder?.(e.payload)
			)
		)
	}
	if (handlers.onDragHover) {
		unlisteners.push(
			await listen<boolean | NativeDragHoverPayload>('imagelab://drag-hover', (e) => {
				if (typeof e.payload === 'boolean') {
					handlers.onDragHover?.(e.payload)
				} else if (e.payload && typeof e.payload === 'object') {
					handlers.onDragHover?.(
						Boolean(e.payload.hovering),
						typeof e.payload.x === 'number' ? e.payload.x : undefined,
						typeof e.payload.y === 'number' ? e.payload.y : undefined,
						typeof e.payload.nx === 'number' ? e.payload.nx : undefined,
						typeof e.payload.ny === 'number' ? e.payload.ny : undefined,
						e.payload.dragKind
					)
				}
			})
		)
	}
	if (handlers.onNativeDrop) {
		unlisteners.push(
			await listen<NativeDropPayload>('imagelab://native-drop', (e) =>
				handlers.onNativeDrop?.(e.payload)
			)
		)
	}
	if (handlers.onMenuAbout) {
		unlisteners.push(await listen<void>('imagelab://menu-about', () => handlers.onMenuAbout?.()))
	}
	if (handlers.onMenuSettings) {
		unlisteners.push(
			await listen<void>('imagelab://menu-settings', () => handlers.onMenuSettings?.())
		)
	}
	return () => {
		for (const fn of unlisteners) fn()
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
	return copyImagePromiseToClipboard(Promise.resolve(blob), blob.type || 'image/png')
}

/**
 * Safari & macOS WKWebView require `navigator.clipboard.write([new ClipboardItem({ mime: Promise<Blob> })])`
 * to be invoked synchronously inside the user gesture before any `await`. Falls back cleanly to awaiting
 * the blob for runtimes whose `ClipboardItem` only accepts resolved `Blob` values.
 */
export async function copyImagePromiseToClipboard(
	blobPromise: Promise<Blob>,
	mime = 'image/png'
): Promise<boolean> {
	if (
		typeof navigator === 'undefined' ||
		!navigator.clipboard ||
		typeof navigator.clipboard.write !== 'function' ||
		typeof ClipboardItem === 'undefined'
	) {
		return false
	}
	try {
		await navigator.clipboard.write([new ClipboardItem({ [mime]: blobPromise })])
		return true
	} catch {
		try {
			const blob = await blobPromise
			const resolvedMime = blob.type || mime
			await navigator.clipboard.write([new ClipboardItem({ [resolvedMime]: blob })])
			return true
		} catch {
			return false
		}
	}
}

const CLIPBOARD_IMAGE_EXT_RE = /\.(png|jpe?g|webp|gif|bmp|avif|svg)$/i

function isClipboardImageFile(file: File | null | undefined): file is File {
	if (!file) return false
	if (file.type && file.type.startsWith('image/')) return true
	return CLIPBOARD_IMAGE_EXT_RE.test(file.name || '')
}

export function extractClipboardImageFiles(dt: DataTransfer | null): File[] {
	if (!dt) return []
	const out: File[] = []
	if (dt.items) {
		for (const item of Array.from(dt.items)) {
			if (item.kind !== 'file') continue
			const f = item.getAsFile()
			if (isClipboardImageFile(f)) out.push(f)
		}
	}
	if (out.length === 0 && dt.files) {
		for (const f of Array.from(dt.files)) {
			if (isClipboardImageFile(f)) out.push(f)
		}
	}
	return out
}
