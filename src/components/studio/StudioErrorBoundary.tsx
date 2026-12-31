// Studio Error Boundary
// ---------------------
// Description: Catches unexpected React render exceptions and offers resume, backup download, reload, or reset.

import { Component, type ErrorInfo, type ReactNode } from 'react'
import { translate, type LocaleId, tr } from '../../lib/i18n'
import { clearAutosave, clearWorkspaceRecord, downloadBytesFile } from '../../lib/localFiles'
import { useStudioStore } from '../../store/studioStore'

interface Props {
	children: ReactNode
}

interface State {
	error: Error | null
}

export class StudioErrorBoundary extends Component<Props, State> {
	public state: State = { error: null }

	public static getDerivedStateFromError(error: Error): State {
		return { error }
	}

	public componentDidCatch(error: Error, info: ErrorInfo): void {
		console.error('ImageLab Studio crashed:', error, info.componentStack)
	}

	private handleResume = () => {
		this.setState({ error: null })
	}

	private handleDownloadBackup = () => {
		try {
			const st = useStudioStore.getState()
			const payload = JSON.stringify(
				{
					exportedAt: new Date().toISOString(),
					activeDocId: st.activeDocId,
					documents: st.documents.map((d) => ({
						...d,
						history: d.history.slice(-10)
					}))
				},
				null,
				2
			)
			downloadBytesFile(
				`imagelab-recovery-${Date.now()}.json`,
				new Blob([payload], { type: 'application/json' }),
				'application/json'
			)
		} catch {
			// Best-effort backup
		}
	}

	private handleResetAndReload = async () => {
		await Promise.all([clearWorkspaceRecord(), clearAutosave()])
		window.location.reload()
	}

	public render() {
		if (!this.state.error) return this.props.children

		let locale: LocaleId = 'en'
		try {
			locale = useStudioStore.getState().settings.locale ?? 'en'
		} catch {
			locale = 'en'
		}
		const t = (key: Parameters<typeof translate>[1]) => translate(locale, key)

		return (
			<div className="bg-well text-ink flex h-dvh w-screen items-center justify-center p-6">
				<div className="floating-panel border-border-strong max-w-lg space-y-4 border p-6 text-xs">
					<div className="space-y-1">
						<h1 className="text-[14px] font-semibold tracking-tight">{t('errorBoundaryTitle')}</h1>
						<p className="text-ink-muted">{t('errorBoundaryMessage')}</p>
					</div>
					<pre className="bg-surface border-border-subtle text-danger max-h-32 overflow-auto rounded border p-2 font-mono text-[11px] whitespace-pre-wrap">
						{this.state.error.message || tr('Unknown error')}
					</pre>
					<div className="flex flex-wrap items-center justify-end gap-2">
						<button
							type="button"
							onClick={this.handleDownloadBackup}
							className="border-border-strong hover:bg-hover text-ink rounded border px-3 py-1.5 font-medium"
						>
							{t('downloadBackup')}
						</button>
						<button
							type="button"
							onClick={() => void this.handleResetAndReload()}
							className="border-border-strong hover:bg-hover text-danger rounded border px-3 py-1.5 font-medium"
						>
							{t('resetSavedWorkspace')}
						</button>
						<button
							type="button"
							onClick={this.handleResume}
							className="border-border-strong hover:bg-hover text-ink rounded border px-3 py-1.5 font-medium"
						>
							{t('tryResume')}
						</button>
						<button
							type="button"
							onClick={() => window.location.reload()}
							className="bg-accent text-on-accent rounded px-3 py-1.5 font-medium hover:opacity-90"
						>
							{t('reloadStudio')}
						</button>
					</div>
				</div>
			</div>
		)
	}
}
