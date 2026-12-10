// Studio Error Boundary
// ---------------------
// Description: Catches unexpected React render exceptions and offers reload or safe workspace reset.

import { Component, type ErrorInfo, type ReactNode } from 'react'
import { clearAutosave, clearWorkspaceRecord } from '../../lib/localFiles'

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

	private handleResetAndReload = async () => {
		await Promise.all([clearWorkspaceRecord(), clearAutosave()])
		window.location.reload()
	}

	public render() {
		if (!this.state.error) return this.props.children

		return (
			<div className="bg-well text-ink flex h-dvh w-screen items-center justify-center p-6">
				<div className="floating-panel border-border-strong max-w-md space-y-4 border p-6 text-xs">
					<div className="space-y-1">
						<h1 className="font-heading text-base">Something went wrong</h1>
						<p className="text-ink-muted">
							ImageLab encountered an unexpected UI error. Your last autosaved workspace is still
							stored locally.
						</p>
					</div>
					<pre className="bg-surface border-border-subtle text-danger max-h-32 overflow-auto rounded border p-2 font-mono text-[11px] whitespace-pre-wrap">
						{this.state.error.message || 'Unknown error'}
					</pre>
					<div className="flex items-center justify-end gap-2">
						<button
							type="button"
							onClick={() => void this.handleResetAndReload()}
							className="border-border-strong hover:bg-hover text-danger rounded border px-3 py-1.5 font-medium"
						>
							Reset Saved Workspace
						</button>
						<button
							type="button"
							onClick={() => window.location.reload()}
							className="bg-accent text-on-accent rounded px-3 py-1.5 font-medium hover:opacity-90"
						>
							Reload Studio
						</button>
					</div>
				</div>
			</div>
		)
	}
}

