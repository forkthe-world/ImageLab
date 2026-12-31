// Native About & Open-Source Licenses <dialog>
// --------------------------------------------
// Description: Displays dynamic ImageLab version, MIT-0 Open Labs terms, privacy-first desktop
// update check (Tauri v2 only), and complete third-party open-source attributions.

import type { Update } from '@tauri-apps/plugin-updater'
import { Download, RefreshCw, RotateCw, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useT, useTr } from '../../lib/i18n'
import { isTauriRuntime } from '../../lib/platform'
import {
	checkDesktopUpdate,
	downloadAndInstallDesktopUpdate,
	formatUpdaterError,
	relaunchDesktopApp,
	type DesktopUpdateProgress,
	type DesktopUpdateStatus
} from '../../lib/updater'
import { APP_VERSION, formatVersionDisplay } from '../../lib/version'
import { useStudioStore } from '../../store/studioStore'
import { useNativeDialog } from './useNativeDialog'

const THIRD_PARTY_LICENSES = [
	{ name: 'Astro · React 19 · Zustand · Tailwind CSS', license: 'MIT' },
	{ name: 'Tauri v2 · Rust Core', license: 'MIT / Apache-2.0' },
	{ name: 'ag-psd (Layered PSD Interop)', license: 'MIT' },
	{ name: 'fflate (Streaming ZIP / .ilb Container)', license: 'MIT' },
	{ name: 'blob-creator (Procedural Vector Engine)', license: 'MIT' },
	{ name: 'lucide-react (UI Icons)', license: 'ISC' },
	{ name: '@huggingface/transformers · ONNX Runtime Web', license: 'Apache-2.0 / MIT' },
	{ name: 'SlimSAM-77 & RMBG-1.4 (Optional Local Vision Models)', license: 'MIT / Apache-2.0' },
	{
		name: '@fontsource (DM Serif Display, Libre Baskerville, Raleway, Source Code Pro)',
		license: 'SIL OFL-1.1'
	}
] as const

export function AboutDialog() {
	const t = useT()
	const tr = useTr()
	const open = useStudioStore((s) => s.aboutOpen)
	const setAboutOpen = useStudioStore((s) => s.setAboutOpen)
	const [isDesktop] = useState(() => isTauriRuntime())
	const [updateStatus, setUpdateStatus] = useState<DesktopUpdateStatus>('idle')
	const [availableVersion, setAvailableVersion] = useState<string | null>(null)
	const [updateError, setUpdateError] = useState<string | null>(null)
	const [progress, setProgress] = useState<DesktopUpdateProgress | null>(null)
	const updateHandleRef = useRef<Update | null>(null)

	const dialogRef = useRef<HTMLDialogElement>(null)
	useNativeDialog(dialogRef, open, () => setAboutOpen(false))

	const handleCheckUpdates = useCallback(async () => {
		if (!isDesktop) return
		setUpdateStatus('checking')
		setUpdateError(null)
		setProgress(null)
		const res = await checkDesktopUpdate()
		if (res.status === 'available' && res.handle) {
			updateHandleRef.current = res.handle
			setAvailableVersion(res.availableVersion ?? null)
			setUpdateStatus('available')
		} else if (res.status === 'up-to-date') {
			updateHandleRef.current = null
			setAvailableVersion(null)
			setUpdateStatus('up-to-date')
		} else if (res.status === 'error') {
			updateHandleRef.current = null
			setUpdateError(res.error ?? tr('Update check failed'))
			setUpdateStatus('error')
		} else {
			setUpdateStatus('unsupported')
		}
	}, [isDesktop, tr])

	const handleDownloadInstall = useCallback(async () => {
		const handle = updateHandleRef.current
		if (!handle) return
		setUpdateStatus('downloading')
		setUpdateError(null)
		setProgress({ downloadedBytes: 0, totalBytes: null, percent: 0 })
		try {
			await downloadAndInstallDesktopUpdate(handle, (p) => setProgress(p))
			setUpdateStatus('ready')
		} catch (err) {
			setUpdateError(formatUpdaterError(err))
			setUpdateStatus('error')
		}
	}, [])

	const handleRelaunch = useCallback(async () => {
		try {
			await relaunchDesktopApp()
		} catch (err) {
			setUpdateError(formatUpdaterError(err))
			setUpdateStatus('error')
		}
	}, [])

	useEffect(() => {
		if (!isDesktop) return
		const onExternalCheck = () => {
			void handleCheckUpdates()
		}
		window.addEventListener('imagelab://check-updates', onExternalCheck)
		return () => window.removeEventListener('imagelab://check-updates', onExternalCheck)
	}, [handleCheckUpdates, isDesktop])

	const versionLabel = t('aboutVersionLabel').replace(
		'{version}',
		formatVersionDisplay(APP_VERSION)
	)

	return (
		<dialog
			ref={dialogRef}
			closedby="any"
			aria-labelledby="about-dialog-title"
			className="max-h-[88vh] w-[480px] flex-col open:flex"
		>
			<div className="border-border-subtle flex shrink-0 items-center justify-between border-b px-4 py-3">
				<div className="flex items-center gap-2.5">
					<img
						src="/icons/logo-app@64.png"
						srcSet="/icons/logo-app@32.png 1x, /icons/logo-app@64.png 2x"
						alt="ImageLab"
						className="h-6 w-6 rounded-[6px] object-contain"
					/>
					<h1 id="about-dialog-title" className="text-[14px] font-semibold tracking-tight">
						ImageLab
					</h1>
				</div>
				<button
					type="button"
					aria-label={t('close')}
					onClick={() => dialogRef.current?.close()}
					className="hover:bg-hover rounded p-1"
				>
					<X className="h-4 w-4" aria-hidden="true" />
				</button>
			</div>

			<div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 text-xs">
				<div className="bg-panel border-border-subtle space-y-2 rounded border p-3">
					<div className="text-ink-muted text-[10px] font-semibold tracking-wider uppercase">
						{t('aboutLicenseHeading')}
					</div>
					<div className="text-ink font-mono text-[11px] font-medium">{versionLabel}</div>
					<p className="text-ink-muted leading-relaxed">{t('aboutPrivacySummary')}</p>

					{isDesktop && (
						<div className="border-border-subtle flex flex-wrap items-center justify-between gap-2 border-t pt-2.5">
							<div className="min-w-0 text-[11px]">
								{updateStatus === 'checking' && (
									<span className="text-ink-muted">{tr('Checking for updates…')}</span>
								)}
								{updateStatus === 'up-to-date' && (
									<span className="text-emerald font-medium">{tr('Up to date')}</span>
								)}
								{updateStatus === 'available' && availableVersion && (
									<span className="text-accent-ink font-mono font-medium">
										{`v${availableVersion} · ${tr('Desktop update available')}`}
									</span>
								)}
								{updateStatus === 'downloading' && (
									<span className="text-ink-muted font-mono-num">
										{progress?.percent !== null && progress?.percent !== undefined
											? `${tr('Downloading…')} ${progress.percent}%`
											: tr('Downloading…')}
									</span>
								)}
								{updateStatus === 'ready' && (
									<span className="text-emerald font-medium">{tr('Update ready')}</span>
								)}
								{updateStatus === 'error' && updateError && (
									<span className="text-danger">{updateError}</span>
								)}
							</div>

							<div className="flex shrink-0 items-center gap-1.5">
								{(updateStatus === 'idle' ||
									updateStatus === 'up-to-date' ||
									updateStatus === 'error') && (
									<button
										type="button"
										onClick={() => void handleCheckUpdates()}
										className="border-border-strong bg-surface hover:bg-hover text-ink flex items-center gap-1.5 rounded border px-2.5 py-1 text-[11px] font-medium"
									>
										<RefreshCw className="h-3 w-3" aria-hidden="true" />
										<span>
											{updateStatus === 'up-to-date'
												? tr('Check again')
												: updateStatus === 'error'
													? tr('Retry')
													: tr('Check for Updates')}
										</span>
									</button>
								)}
								{updateStatus === 'available' && (
									<button
										type="button"
										onClick={() => void handleDownloadInstall()}
										className="bg-accent text-on-accent flex items-center gap-1.5 rounded px-2.5 py-1 text-[11px] font-medium"
									>
										<Download className="h-3 w-3" aria-hidden="true" />
										<span>{tr('Download & Install')}</span>
									</button>
								)}
								{updateStatus === 'ready' && (
									<button
										type="button"
										onClick={() => void handleRelaunch()}
										className="bg-accent text-on-accent flex items-center gap-1.5 rounded px-2.5 py-1 text-[11px] font-medium"
									>
										<RotateCw className="h-3 w-3" aria-hidden="true" />
										<span>{tr('Restart to Apply')}</span>
									</button>
								)}
							</div>
						</div>
					)}
				</div>

				<div className="space-y-1.5">
					<div className="text-ink-muted text-[10px] font-semibold tracking-wider uppercase">
						{t('aboutThirdPartyHeading')}
					</div>
					<div className="bg-panel border-border-subtle divide-border-subtle divide-y rounded border">
						{THIRD_PARTY_LICENSES.map((pkg) => (
							<div
								key={pkg.name}
								className="flex items-start justify-between gap-3 px-2.5 py-1.5 text-[11px]"
							>
								<span className="text-ink min-w-0 leading-snug">{pkg.name}</span>
								<span className="font-mono-num text-ink-muted shrink-0 text-[10px]">
									{pkg.license}
								</span>
							</div>
						))}
					</div>
				</div>
			</div>

			<div className="border-border-subtle flex shrink-0 justify-end border-t px-4 py-2.5">
				<button
					type="button"
					onClick={() => dialogRef.current?.close()}
					className="bg-accent text-on-accent rounded px-4 py-1.5 text-xs font-medium"
				>
					{t('close')}
				</button>
			</div>
		</dialog>
	)
}
