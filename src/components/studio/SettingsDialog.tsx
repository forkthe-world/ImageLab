// Native Settings <dialog>
// ------------------------
// Description: BYOK OpenRouter / Gemini Direct configuration, live OpenRouter budget check, theme, and language.

import { CheckCircle2, KeyRound, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { checkOpenRouterKey } from '../../lib/aiClient'
import { useT } from '../../lib/i18n'
import { getRuntimePlatform, type KeyStorageMode } from '../../lib/platform'
import { formatUsd } from '../../lib/pricing'
import type { ModelId, ProviderId, ReasoningEffort, ResolutionTier } from '../../lib/types'
import { useStudioStore } from '../../store/studioStore'
import { useNativeDialog } from './useNativeDialog'

export function SettingsDialog() {
	const t = useT()
	const open = useStudioStore((s) => s.settingsOpen)
	const settings = useStudioStore((s) => s.settings)
	const budget = useStudioStore((s) => s.openRouterBudget)

	const setSettingsOpen = useStudioStore((s) => s.setSettingsOpen)
	const updateSettings = useStudioStore((s) => s.updateSettings)
	const wipeApiKeys = useStudioStore((s) => s.wipeApiKeys)
	const setOpenRouterBudget = useStudioStore((s) => s.setOpenRouterBudget)
	const showToast = useStudioStore((s) => s.showToast)

	const dialogRef = useRef<HTMLDialogElement>(null)
	useNativeDialog(dialogRef, open, () => setSettingsOpen(false))

	const [orKey, setOrKey] = useState(settings.openRouterKey)
	const [gemKey, setGemKey] = useState(settings.geminiKey)
	const [checking, setChecking] = useState(false)
	const [checkError, setCheckError] = useState<string | null>(null)
	const [sysDark, setSysDark] = useState(false)

	useEffect(() => {
		if (open) {
			setOrKey(settings.openRouterKey)
			setGemKey(settings.geminiKey)
			setCheckError(null)
			setSysDark(window.matchMedia('(prefers-color-scheme: dark)').matches)
		}
	}, [open, settings.openRouterKey, settings.geminiKey])

	const handleTestKey = async () => {
		setChecking(true)
		setCheckError(null)
		try {
			const res = await checkOpenRouterKey(orKey)
			setOpenRouterBudget(res)
			updateSettings({ openRouterKey: orKey.trim() })
		} catch (err) {
			setCheckError(err instanceof Error ? err.message : 'Key check failed')
		} finally {
			setChecking(false)
		}
	}

	return (
		<dialog
			ref={dialogRef}
			closedby="any"
			aria-labelledby="settings-dialog-title"
			className="w-[540px]"
		>
			<div className="border-border-subtle flex items-center justify-between border-b px-4 py-3">
				<h1 id="settings-dialog-title" className="font-heading flex items-center gap-2 text-base">
					<span>{t('settingsTitle')}</span>
					<span className="bg-elevated text-ink-muted rounded px-1.5 py-0.5 font-mono text-[10px] font-medium">
						{getRuntimePlatform() === 'tauri' ? t('runtimeDesktop') : t('runtimeBrowser')}
					</span>
				</h1>
				<button
					type="button"
					aria-label={t('close')}
					onClick={() => dialogRef.current?.close()}
					className="hover:bg-hover rounded p-1"
				>
					<X className="h-4 w-4" aria-hidden="true" />
				</button>
			</div>

			<form onSubmit={(e) => e.preventDefault()} className="space-y-4 p-4 text-xs">
				<div className="grid grid-cols-2 gap-3">
					<label className="space-y-1">
						<span className="text-ink-muted block font-medium">{t('providerLabel')}</span>
						<select
							value={settings.provider}
							onChange={(e) => updateSettings({ provider: e.target.value as ProviderId })}
							className="bg-panel border-border-strong w-full rounded border px-2 py-1.5"
						>
							<option value="openrouter">OpenRouter (CORS Browser-Ready)</option>
							<option value="gemini-direct">Gemini Direct (v1beta/interactions)</option>
						</select>
					</label>

					<label className="space-y-1">
						<span className="text-ink-muted block font-medium">{t('modelLabel')}</span>
						<select
							value={settings.model}
							onChange={(e) => updateSettings({ model: e.target.value as ModelId })}
							className="bg-panel border-border-strong w-full rounded border px-2 py-1.5"
						>
							<option value="google/gemini-nano-banana-3">
								Nano Banana 3 (gemini-nano-banana-3)
							</option>
							<option value="google/gemini-nano-banana-2.1">
								Nano Banana 2.1 (gemini-nano-banana-2.1)
							</option>
						</select>
					</label>
				</div>

				{/* OpenRouter Key */}
				<div className="bg-panel border-border-subtle space-y-2 rounded border p-3">
					<div className="flex items-center justify-between">
						<label htmlFor="or-key-input" className="flex items-center gap-1.5 font-medium">
							<KeyRound className="text-amber h-3.5 w-3.5" aria-hidden="true" />
							<span>{t('openRouterKeyLabel')}</span>
						</label>
						<button
							type="button"
							disabled={checking || !orKey.trim()}
							onClick={() => void handleTestKey()}
							className="bg-elevated hover:bg-hover rounded px-2 py-1 text-[11px] disabled:opacity-40"
						>
							{checking ? 'Checking…' : t('testKeyBudget')}
						</button>
					</div>
					<input
						id="or-key-input"
						type="password"
						autoFocus
						value={orKey}
						onChange={(e) => setOrKey(e.target.value)}
						placeholder="sk-or-v1-..."
						className="bg-surface border-border-strong w-full rounded border px-2 py-1.5 font-mono text-xs"
					/>
					{budget && (
						<div className="text-emerald font-mono-num flex items-center gap-1.5 text-[11px]">
							<CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
							<span>
								{budget.label} · Remaining:{' '}
								{budget.remainingUsd !== null ? formatUsd(budget.remainingUsd) : 'Unlimited'} (Used:{' '}
								{formatUsd(budget.spendUsd)})
							</span>
						</div>
					)}
					{checkError && <p className="text-danger text-[11px]">{checkError}</p>}
				</div>

				{/* Gemini Direct Key */}
				<div className="bg-panel border-border-subtle space-y-2 rounded border p-3">
					<label htmlFor="gem-key-input" className="block font-medium">
						{t('geminiKeyLabel')}
					</label>
					<input
						id="gem-key-input"
						type="password"
						value={gemKey}
						onChange={(e) => setGemKey(e.target.value)}
						placeholder="AIza..."
						className="bg-surface border-border-strong w-full rounded border px-2 py-1.5 font-mono text-xs"
					/>
					<p className="text-ink-faint text-[11px]">
						Unlocks native <code>svg_layering</code>, custom pixel W×H, and server-side hard masks.
					</p>
				</div>

				<div className="bg-panel border-border-subtle space-y-2 rounded border p-3">
					<div className="flex items-center justify-between gap-2">
						<label className="flex flex-1 items-center gap-2">
							<span className="text-ink-muted shrink-0 font-medium">{t('keyStorageLabel')}</span>
							<select
								value={settings.keyStorageMode ?? 'local'}
								onChange={(e) =>
									updateSettings({ keyStorageMode: e.target.value as KeyStorageMode })
								}
								className="bg-surface border-border-strong flex-1 rounded border px-2 py-1"
							>
								<option value="local">{t('keyStorageLocal')}</option>
								<option value="session">{t('keyStorageSession')}</option>
							</select>
						</label>
						<button
							type="button"
							onClick={() => {
								setOrKey('')
								setGemKey('')
								wipeApiKeys()
								showToast(t('keysWiped'), 'info')
							}}
							className="border-border-strong hover:bg-hover text-danger shrink-0 rounded border px-2 py-1 text-[11px] font-medium"
						>
							{t('wipeKeys')}
						</button>
					</div>
					<p className="text-ink-muted text-[11px]">{t('keysLocalNote')}</p>
				</div>

				{/* Defaults + Appearance + Language */}
				<div className="grid grid-cols-2 gap-3">
					<label className="space-y-1">
						<span className="text-ink-muted block font-medium">{t('resolution')}</span>
						<select
							value={settings.defaultResolution}
							onChange={(e) =>
								updateSettings({ defaultResolution: e.target.value as ResolutionTier })
							}
							className="bg-panel border-border-strong w-full rounded border px-2 py-1.5"
						>
							<option value="0.5K">0.5K (Fast Draft)</option>
							<option value="1K">1K (Standard)</option>
							<option value="2K">2K (High)</option>
						</select>
					</label>
					<label className="space-y-1">
						<span className="text-ink-muted block font-medium">{t('thinkingEffort')}</span>
						<select
							value={settings.defaultEffort}
							onChange={(e) => updateSettings({ defaultEffort: e.target.value as ReasoningEffort })}
							className="bg-panel border-border-strong w-full rounded border px-2 py-1.5"
						>
							<option value="none">none</option>
							<option value="minimal">minimal</option>
							<option value="high">high</option>
						</select>
					</label>
				</div>

				<div className="grid grid-cols-2 gap-3">
					<label className="space-y-1">
						<span className="text-ink-muted block font-medium">{t('colorSchemeLabel')}</span>
						<select
							value={settings.colorScheme}
							onChange={(e) =>
								updateSettings({ colorScheme: e.target.value as 'system' | 'light' | 'dark' })
							}
							className="bg-panel border-border-strong w-full rounded border px-2 py-1.5"
						>
							<option value="light">{t('schemeLight')}</option>
							<option value="dark">{t('schemeDark')}</option>
							<option value="system">
								{t('schemeSystem')} ({sysDark ? 'Dark' : 'Light'})
							</option>
						</select>
					</label>
					<label className="space-y-1">
						<span className="text-ink-muted block font-medium">{t('languageLabel')}</span>
						<select
							value={settings.locale}
							onChange={(e) => updateSettings({ locale: e.target.value as 'en' | 'fr' })}
							className="bg-panel border-border-strong w-full rounded border px-2 py-1.5"
						>
							<option value="en">English</option>
							<option value="fr">Français</option>
						</select>
					</label>
				</div>
			</form>

			<div className="border-border-subtle flex justify-end gap-2 border-t px-4 py-3">
				<button
					type="button"
					onClick={() => dialogRef.current?.close()}
					className="border-border-strong hover:bg-hover rounded border px-3 py-1.5 text-xs"
				>
					{t('cancel')}
				</button>
				<button
					type="button"
					onClick={() => {
						updateSettings({
							openRouterKey: orKey.trim(),
							geminiKey: gemKey.trim()
						})
						dialogRef.current?.close()
					}}
					className="bg-accent text-on-accent rounded px-4 py-1.5 text-xs font-medium"
				>
					{t('save')}
				</button>
			</div>
		</dialog>
	)
}
