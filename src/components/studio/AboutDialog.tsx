// Native About & Open-Source Licenses <dialog>
// --------------------------------------------
// Description: Displays ImageLab Alpha 0.1.0 version, MIT-0 Open Labs terms, local-first privacy
// stance, and complete third-party open-source attributions (including fonts and ONNX models).

import { X } from 'lucide-react'
import { useRef } from 'react'
import { useT } from '../../lib/i18n'
import { useStudioStore } from '../../store/studioStore'
import { useNativeDialog } from './useNativeDialog'

const THIRD_PARTY_LICENSES = [
	{ name: 'Astro · React 19 · Zustand · Tailwind CSS', license: 'MIT' },
	{ name: 'Tauri v2 · Rust Core', license: 'MIT / Apache-2.0' },
	{ name: 'ag-psd (Layered PSD Interop)', license: 'MIT' },
	{ name: 'fflate (Streaming ZIP / .imagelab Container)', license: 'MIT' },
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
	const open = useStudioStore((s) => s.aboutOpen)
	const setAboutOpen = useStudioStore((s) => s.setAboutOpen)

	const dialogRef = useRef<HTMLDialogElement>(null)
	useNativeDialog(dialogRef, open, () => setAboutOpen(false))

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
				<div className="bg-panel border-border-subtle space-y-1.5 rounded border p-3">
					<div className="text-ink-muted text-[10px] font-semibold tracking-wider uppercase">
						{t('aboutLicenseHeading')}
					</div>
					<div className="text-ink font-mono text-[11px] font-medium">{t('aboutVersionLabel')}</div>
					<p className="text-ink-muted leading-relaxed">{t('aboutPrivacySummary')}</p>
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
