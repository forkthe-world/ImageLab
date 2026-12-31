// Native Settings <dialog>
// ------------------------
// Description: BYOK OpenRouter / Gemini Direct configuration, live OpenRouter budget check, theme, and language.

import { CheckCircle2, Cpu, KeyRound, Trash2, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { checkOpenRouterKey } from '../../lib/aiClient'
import { LOCALE_LIST, useT, type LocaleId, useTr } from '../../lib/i18n'
import { getRuntimePlatform, isTauriRuntime, type KeyStorageMode } from '../../lib/platform'
import { formatUsd } from '../../lib/pricing'
import {
	clearNeuralModelCache,
	detectWebGpuSupport,
	getNeuralCacheSummary,
	NEURAL_MODEL_SPECS,
	type NeuralCacheSummary
} from '../../lib/smartSelect/modelCache'
import { disposeNeuralWorker } from '../../lib/smartSelect/neuralClient'
import type { ModelId, ProviderId, ReasoningEffort, ResolutionTier } from '../../lib/types'
import { useStudioStore } from '../../store/studioStore'
import { useNativeDialog } from './useNativeDialog'

export function SettingsDialog() {
	const tr = useTr()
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
	const [hasWebGpu, setHasWebGpu] = useState<boolean | null>(null)
	const [cacheSummary, setCacheSummary] = useState<NeuralCacheSummary | null>(null)
	const [clearingCache, setClearingCache] = useState(false)

	useEffect(() => {
		if (open) {
			setOrKey(settings.openRouterKey)
			setGemKey(settings.geminiKey)
			setCheckError(null)
			setSysDark(window.matchMedia('(prefers-color-scheme: dark)').matches)
			void detectWebGpuSupport().then(setHasWebGpu)
			void getNeuralCacheSummary().then(setCacheSummary)
		}
	}, [open, settings.openRouterKey, settings.geminiKey])

	const handleClearModelCache = async () => {
		setClearingCache(true)
		try {
			await disposeNeuralWorker()
			await clearNeuralModelCache()
			const next = await getNeuralCacheSummary()
			setCacheSummary(next)
			showToast('Cleared local WebGPU vision model cache', 'info')
		} finally {
			setClearingCache(false)
		}
	}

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
			className="max-h-[90vh] w-[540px] flex-col open:flex"
		>
			<div className="border-border-subtle flex shrink-0 items-center justify-between border-b px-4 py-3">
				<h1
					id="settings-dialog-title"
					className="flex items-center gap-2 text-[13.5px] font-semibold tracking-tight"
				>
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

			<form
				onSubmit={(e) => e.preventDefault()}
				className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 text-xs"
			>
				<div className="grid grid-cols-2 gap-3">
					<label htmlFor="settings-provider" className="space-y-1">
						<span className="text-ink-muted block font-medium">{t('providerLabel')}</span>
						<select
							id="settings-provider"
							name="provider"
							value={settings.provider}
							onChange={(e) => updateSettings({ provider: e.target.value as ProviderId })}
							className="bg-panel border-border-strong w-full rounded border px-2 py-1.5"
						>
							<option value="openrouter">{tr('OpenRouter (CORS Browser-Ready)')}</option>
							<option value="gemini-direct">{tr('Gemini Direct (v1beta/interactions)')}</option>
						</select>
					</label>

					<label htmlFor="settings-model" className="space-y-1">
						<span className="text-ink-muted block font-medium">{t('modelLabel')}</span>
						<select
							id="settings-model"
							name="model"
							value={settings.model}
							onChange={(e) => updateSettings({ model: e.target.value as ModelId })}
							className="bg-panel border-border-strong w-full rounded border px-2 py-1.5"
						>
							<option value="google/gemini-nano-banana-3">
								{tr('Nano Banana 3 (gemini-nano-banana-3)')}
							</option>
							<option value="google/gemini-nano-banana-2.1">
								{tr('Nano Banana 2.1 (gemini-nano-banana-2.1)')}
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
							{checking ? t('settingsChecking') : t('testKeyBudget')}
						</button>
					</div>
					<input
						id="or-key-input"
						name="openRouterApiKey"
						type="password"
						autoComplete="off"
						spellCheck={false}
						autoFocus
						value={orKey}
						onChange={(e) => setOrKey(e.target.value)}
						placeholder={tr('sk-or-v1-...')}
						className="bg-surface border-border-strong w-full rounded border px-2 py-1.5 font-mono text-xs"
					/>
					{budget && (
						<div className="text-emerald font-mono-num flex items-center gap-1.5 text-[11px]">
							<CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
							<span>
								{budget.label} · {t('settingsRemaining')}:{' '}
								{budget.remainingUsd !== null
									? formatUsd(budget.remainingUsd)
									: t('settingsUnlimited')}{' '}
								({t('settingsUsed')}: {formatUsd(budget.spendUsd)})
							</span>
						</div>
					)}
					{checkError && <p className="text-danger text-[11px]">{checkError}</p>}
				</div>

				{/* Gemini Direct Key */}
				<div
					className="bg-panel border-border-subtle space-y-2 rounded border p-3"
					title={tr('Unlocks native svg_layering, custom pixel W×H, and server-side hard masks')}
				>
					<label htmlFor="gem-key-input" className="block font-medium">
						{t('geminiKeyLabel')}
					</label>
					<input
						id="gem-key-input"
						name="geminiApiKey"
						type="password"
						autoComplete="off"
						spellCheck={false}
						value={gemKey}
						onChange={(e) => setGemKey(e.target.value)}
						placeholder={tr('AIza...')}
						className="bg-surface border-border-strong w-full rounded border px-2 py-1.5 font-mono text-xs"
					/>
				</div>

				<div
					className="bg-panel border-border-subtle space-y-2 rounded border p-3"
					title={t('keysLocalNote')}
				>
					<div className="flex items-center justify-between gap-2">
						<label htmlFor="settings-key-storage" className="flex flex-1 items-center gap-2">
							<span className="text-ink-muted shrink-0 font-medium">{t('keyStorageLabel')}</span>
							<select
								id="settings-key-storage"
								name="keyStorageMode"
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
				</div>

				{/* Defaults + Spend Guard + Appearance + Language */}
				<div className="grid grid-cols-3 gap-3">
					<label htmlFor="settings-default-res" className="space-y-1">
						<span className="text-ink-muted block font-medium">{t('resolution')}</span>
						<select
							id="settings-default-res"
							name="defaultResolution"
							value={settings.defaultResolution}
							onChange={(e) =>
								updateSettings({ defaultResolution: e.target.value as ResolutionTier })
							}
							className="bg-panel border-border-strong w-full rounded border px-2 py-1.5"
						>
							<option value="0.5K">{tr('0.5K (Fast Draft)')}</option>
							<option value="1K">{tr('1K (Standard)')}</option>
							<option value="2K">{tr('2K (High)')}</option>
						</select>
					</label>
					<label htmlFor="settings-default-effort" className="space-y-1">
						<span className="text-ink-muted block font-medium">{t('thinkingEffort')}</span>
						<select
							id="settings-default-effort"
							name="defaultEffort"
							value={settings.defaultEffort}
							onChange={(e) => updateSettings({ defaultEffort: e.target.value as ReasoningEffort })}
							className="bg-panel border-border-strong w-full rounded border px-2 py-1.5"
						>
							<option value="none">none</option>
							<option value="minimal">{tr('minimal')}</option>
							<option value="high">high</option>
						</select>
					</label>
					<label
						htmlFor="settings-spend-threshold"
						className="space-y-1"
						title={tr(
							'Ask for confirmation before running paid AI calls at or above this estimate'
						)}
					>
						<span className="text-ink-muted block font-medium">{t('spendConfirmLabel')}</span>
						<select
							id="settings-spend-threshold"
							name="spendConfirmThresholdUsd"
							value={String(settings.spendConfirmThresholdUsd ?? 0.25)}
							onChange={(e) => updateSettings({ spendConfirmThresholdUsd: Number(e.target.value) })}
							className="bg-panel border-border-strong w-full rounded border px-2 py-1.5"
						>
							<option value="0">{t('spendConfirmOff')}</option>
							<option value="0.1">$0.10</option>
							<option value="0.25">$0.25</option>
							<option value="0.5">$0.50</option>
							<option value="1">$1.00</option>
						</select>
					</label>
				</div>

				<div className="grid grid-cols-3 gap-3">
					<label htmlFor="settings-color-scheme" className="space-y-1">
						<span className="text-ink-muted block font-medium">{t('colorSchemeLabel')}</span>
						<select
							id="settings-color-scheme"
							name="colorScheme"
							value={settings.colorScheme}
							onChange={(e) =>
								updateSettings({ colorScheme: e.target.value as 'system' | 'light' | 'dark' })
							}
							className="bg-panel border-border-strong w-full rounded border px-2 py-1.5"
						>
							<option value="light">{t('schemeLight')}</option>
							<option value="dark">{t('schemeDark')}</option>
							<option value="system">
								{t('schemeSystem')} ({sysDark ? t('exportBackdropDark') : t('exportBackdropLight')})
							</option>
						</select>
					</label>
					<label htmlFor="settings-locale" className="space-y-1">
						<span className="text-ink-muted block font-medium">{t('languageLabel')}</span>
						<select
							id="settings-locale"
							name="locale"
							value={settings.locale}
							onChange={(e) => updateSettings({ locale: e.target.value as LocaleId })}
							className="bg-panel border-border-strong w-full rounded border px-2 py-1.5"
						>
							{LOCALE_LIST.map((loc) => (
								<option key={loc.id} value={loc.id}>
									{loc.id === 'en' ? loc.nativeName : `${loc.nativeName} — ${loc.englishName}`}
								</option>
							))}
						</select>
					</label>
					<label
						htmlFor="settings-keymap-mode"
						className="space-y-1"
						title={tr(
							'Adaptive switches paired shortcuts (M/W/O/K) by selected layer; Photoshop or Illustrator locks one keymap'
						)}
					>
						<span className="text-ink-muted block font-medium">{t('keymapLabel')}</span>
						<select
							id="settings-keymap-mode"
							name="keymapMode"
							value={settings.keymapMode ?? 'auto'}
							onChange={(e) =>
								updateSettings({
									keymapMode: e.target.value as 'auto' | 'photoshop' | 'illustrator'
								})
							}
							className="bg-panel border-border-strong w-full rounded border px-2 py-1.5"
						>
							<option value="auto">{t('keymapAuto')}</option>
							<option value="photoshop">Photoshop</option>
							<option value="illustrator">Illustrator</option>
						</select>
					</label>
				</div>

				{/* Local WebGPU Vision Models ($0, MIT / Apache-2.0) */}
				<div
					className="bg-panel border-border-subtle space-y-2 rounded border p-3"
					title={t('localModelsNote')}
				>
					<div className="flex items-center justify-between gap-2">
						<div className="flex items-center gap-1.5 font-medium">
							<Cpu className="text-accent h-3.5 w-3.5" aria-hidden="true" />
							<span>{t('localModelsTitle')}</span>
							<span className="bg-elevated text-ink-muted rounded px-1.5 py-0.5 font-mono text-[10px]">
								{hasWebGpu === null
									? '…'
									: hasWebGpu
										? t('settingsWebGpuReady')
										: t('settingsWasmFallback')}
							</span>
						</div>
						<button
							type="button"
							disabled={clearingCache || !cacheSummary || cacheSummary.entryCount === 0}
							onClick={() => void handleClearModelCache()}
							className="border-border-strong hover:bg-hover text-ink-muted hover:text-danger flex shrink-0 items-center gap-1 rounded border px-2 py-1 text-[11px] disabled:opacity-40"
						>
							<Trash2 className="h-3 w-3" aria-hidden="true" />
							<span>{clearingCache ? '…' : t('clearModelCache')}</span>
						</button>
					</div>
					<div className="space-y-1">
						{(['smart-object', 'select-subject'] as const).map((role) => {
							const spec = NEURAL_MODEL_SPECS[role]
							const st = cacheSummary?.models[role]
							const mb = st && st.bytes > 0 ? `${(st.bytes / 1048576).toFixed(1)} MB` : null
							return (
								<div
									key={role}
									className="bg-surface border-border-subtle flex items-center justify-between gap-2 rounded border px-2 py-1 text-[11px]"
								>
									<div className="min-w-0">
										<div className="truncate font-medium">
											{spec.label}{' '}
											<span className="text-ink-faint font-mono text-[10px]">({spec.license})</span>
										</div>
										<div className="text-ink-faint truncate text-[10px]">
											{tr(spec.description)}
										</div>
									</div>
									<span
										className={`font-mono-num shrink-0 rounded px-1.5 py-0.5 text-[10px] ${
											st?.cached ? 'bg-accent-soft text-accent font-medium' : 'text-ink-faint'
										}`}
									>
										{st?.cached
											? mb
												? `${t('settingsCached')} · ${mb}`
												: t('settingsCached')
											: `~${spec.approxSizeMb} MB`}
									</span>
								</div>
							)
						})}
					</div>
				</div>

				{/* Desktop Auto-Updater (Tauri only — strictly opt-in, off by default) */}
				{isTauriRuntime() && (
					<label
						htmlFor="settings-check-updates-startup"
						className="bg-panel border-border-subtle flex cursor-pointer items-center justify-between gap-3 rounded border px-3 py-2"
						title={tr('Queries static GitHub Releases latest.json only when enabled')}
					>
						<span className="text-ink font-medium">
							{tr('Check for desktop updates on startup')}
						</span>
						<input
							id="settings-check-updates-startup"
							name="checkUpdatesOnStartup"
							type="checkbox"
							checked={Boolean(settings.checkUpdatesOnStartup)}
							onChange={(e) => updateSettings({ checkUpdatesOnStartup: e.target.checked })}
						/>
					</label>
				)}
			</form>

			<div className="border-border-subtle flex shrink-0 justify-end gap-2 border-t px-4 py-3">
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
