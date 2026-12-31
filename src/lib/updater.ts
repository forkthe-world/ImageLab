// Desktop Auto-Updater Facade (Tauri v2)
// --------------------------------------
// Description: Lazy-loaded wrapper around @tauri-apps/plugin-updater & @tauri-apps/plugin-process.
// Zero network activity ever occurs unless explicitly invoked by the user (or opt-in startup check).
// Safe no-op in browser and Node unit-test environments.

import type { DownloadEvent, Update } from '@tauri-apps/plugin-updater'
import { isTauriRuntime } from './platform'
import { APP_VERSION } from './version'

export type DesktopUpdateStatus =
	| 'idle'
	| 'unsupported'
	| 'checking'
	| 'up-to-date'
	| 'available'
	| 'downloading'
	| 'ready'
	| 'error'

export interface DesktopUpdateCheckResult {
	status: 'unsupported' | 'up-to-date' | 'available' | 'error'
	currentVersion: string
	availableVersion?: string
	date?: string
	notes?: string
	error?: string
	/** Opaque Tauri Update handle retained only when status === 'available'. */
	handle?: Update
}

export interface DesktopUpdateProgress {
	downloadedBytes: number
	totalBytes: number | null
	percent: number | null
}

/**
 * Formats a safe, readable error message from Tauri updater rejections.
 */
export function formatUpdaterError(err: unknown): string {
	const raw = err instanceof Error ? err.message : String(err ?? 'Unknown error')
	const trimmed = raw.trim()
	if (!trimmed) return 'Update check failed'
	if (/pubkey|public key|signature/i.test(trimmed)) {
		return 'Updater signing key is not configured for this build'
	}
	if (/404|not found/i.test(trimmed)) {
		return 'No published desktop update manifest yet'
	}
	return trimmed.length > 160 ? `${trimmed.slice(0, 157)}…` : trimmed
}

/**
 * Checks GitHub Releases `latest.json` for a signed Tauri desktop update.
 * Never performs any request outside Tauri desktop runtime.
 */
export async function checkDesktopUpdate(): Promise<DesktopUpdateCheckResult> {
	if (!isTauriRuntime()) {
		return { status: 'unsupported', currentVersion: APP_VERSION }
	}
	try {
		const { check } = await import('@tauri-apps/plugin-updater')
		const update = await check()
		if (!update) {
			return { status: 'up-to-date', currentVersion: APP_VERSION }
		}
		return {
			status: 'available',
			currentVersion: update.currentVersion || APP_VERSION,
			availableVersion: update.version,
			date: update.date,
			notes: update.body,
			handle: update
		}
	} catch (err) {
		return {
			status: 'error',
			currentVersion: APP_VERSION,
			error: formatUpdaterError(err)
		}
	}
}

/**
 * Downloads, verifies Minisign signature, and installs a previously discovered Tauri update.
 */
export async function downloadAndInstallDesktopUpdate(
	update: Update,
	onProgress?: (progress: DesktopUpdateProgress) => void
): Promise<void> {
	let downloadedBytes = 0
	let totalBytes: number | null = null
	await update.downloadAndInstall((event: DownloadEvent) => {
		if (event.event === 'Started') {
			totalBytes =
				typeof event.data.contentLength === 'number' && event.data.contentLength > 0
					? event.data.contentLength
					: null
			onProgress?.({ downloadedBytes: 0, totalBytes, percent: totalBytes ? 0 : null })
		} else if (event.event === 'Progress') {
			downloadedBytes += event.data.chunkLength
			const percent =
				totalBytes && totalBytes > 0
					? Math.min(100, Math.round((downloadedBytes / totalBytes) * 100))
					: null
			onProgress?.({ downloadedBytes, totalBytes, percent })
		} else if (event.event === 'Finished') {
			onProgress?.({ downloadedBytes, totalBytes, percent: 100 })
		}
	})
}

/**
 * Relaunches the native desktop application after a verified update has been installed.
 */
export async function relaunchDesktopApp(): Promise<void> {
	if (!isTauriRuntime()) return
	const { relaunch } = await import('@tauri-apps/plugin-process')
	await relaunch()
}
