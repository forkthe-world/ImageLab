// Lazy 9-Locale i18n Engine, Hooks & Phrase Translator
// ----------------------------------------------------
// Description: Synchronous English source + lazy code-split packs for zh-CN, ja, fr,
// it, es, de, ko, pt. Provides typed key translation `t(key)`, deduplicated phrase
// translation `tr(enText, vars?)`, reactive React hooks (`useT`, `useTr`, `useI18n`),
// and non-React helpers (`translate`, `translatePhrase`, `ensureLocaleLoaded`).

import { useCallback, useEffect, useSyncExternalStore } from 'react'
import { useStudioStore } from '../../store/studioStore'
import { en, type I18nKey } from './en'
import {
	applyDocumentLang,
	detectBrowserLocale,
	getLocaleBcp47,
	isSupportedLocale,
	LOCALE_LIST,
	normalizeLocale,
	SUPPORTED_LOCALES,
	type LocaleId,
	type LocaleMeta
} from './locales'

export type { I18nKey, LocaleId, LocaleMeta }
export {
	applyDocumentLang,
	detectBrowserLocale,
	getLocaleBcp47,
	isSupportedLocale,
	LOCALE_LIST,
	normalizeLocale,
	SUPPORTED_LOCALES
}

export interface LocalePack {
	dict: Record<I18nKey, string>
	phrases: Record<string, string>
}

const packCache: Partial<Record<LocaleId, LocalePack>> = {
	en: { dict: en, phrases: {} }
}

const inFlightLoads: Partial<Record<LocaleId, Promise<LocalePack>>> = {}
const listeners = new Set<() => void>()
let packVersion = 0

// Reverse index from exact English value in `en.ts` -> I18nKey so `tr('Cancel')`,
// `tr('Opacity')`, `tr('Apply')`, etc. reuse existing typed translations automatically.
const enValueToKey = new Map<string, I18nKey>()
for (const [k, v] of Object.entries(en) as Array<[I18nKey, string]>) {
	if (!enValueToKey.has(v)) enValueToKey.set(v, k)
}

function notifyListeners(): void {
	packVersion++
	for (const cb of listeners) cb()
}

function subscribe(cb: () => void): () => void {
	listeners.add(cb)
	return () => listeners.delete(cb)
}

function getSnapshot(): number {
	return packVersion
}

async function importLocalePack(locale: Exclude<LocaleId, 'en'>): Promise<LocalePack> {
	switch (locale) {
		case 'fr':
			return (await import('./packs/fr')).default
		case 'zh-CN':
			return (await import('./packs/zh-CN')).default
		case 'ja':
			return (await import('./packs/ja')).default
		case 'it':
			return (await import('./packs/it')).default
		case 'es':
			return (await import('./packs/es')).default
		case 'de':
			return (await import('./packs/de')).default
		case 'ko':
			return (await import('./packs/ko')).default
		case 'pt':
			return (await import('./packs/pt')).default
	}
}

/** Registers a pre-loaded locale pack synchronously (useful in unit tests and SSR). */
export function registerLocalePack(locale: LocaleId, pack: LocalePack): void {
	packCache[locale] = pack
	notifyListeners()
}

/** Ensures the lazy bundle for `locale` is fetched, cached, and reactive subscribers notified. */
export function ensureLocaleLoaded(locale: LocaleId): Promise<LocalePack> {
	const cached = packCache[locale]
	if (cached) return Promise.resolve(cached)
	if (locale === 'en') return Promise.resolve(packCache.en!)

	const existing = inFlightLoads[locale]
	if (existing) return existing

	const promise = importLocalePack(locale)
		.then((pack) => {
			packCache[locale] = pack
			delete inFlightLoads[locale]
			notifyListeners()
			return pack
		})
		.catch(() => {
			delete inFlightLoads[locale]
			return packCache.en!
		})
	inFlightLoads[locale] = promise
	return promise
}

export function isLocaleLoaded(locale: LocaleId): boolean {
	return Boolean(packCache[locale])
}

function formatTemplate(template: string, vars?: Record<string, string | number>): string {
	if (!vars) return template
	return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (match, name: string) =>
		Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : match
	)
}

/** Translates a typed `I18nKey` in `locale` (falls back to `en` while lazy chunk loads). */
export function translate(locale: LocaleId, key: I18nKey): string {
	if (locale === 'en') return en[key]
	const pack = packCache[locale]
	if (!pack) {
		void ensureLocaleLoaded(locale)
		return en[key]
	}
	return pack.dict[key] ?? en[key]
}

/**
 * Translates an English UI phrase or template (e.g. `'Outline Stroke'` or `'Delete {name}'`)
 * in `locale`, checking exact phrase dictionary first, then existing `en.ts` key equivalents,
 * and finally falling back to English cleanly.
 */
export function translatePhrase(
	locale: LocaleId,
	text: string,
	vars?: Record<string, string | number>
): string {
	if (!text) return ''
	if (locale === 'en') return formatTemplate(text, vars)
	const pack = packCache[locale]
	if (!pack) {
		void ensureLocaleLoaded(locale)
		return formatTemplate(text, vars)
	}
	const direct = pack.phrases[text]
	if (direct !== undefined) return formatTemplate(direct, vars)

	const existingKey = enValueToKey.get(text)
	if (existingKey && pack.dict[existingKey] !== undefined) {
		return formatTemplate(pack.dict[existingKey], vars)
	}
	return formatTemplate(text, vars)
}

/** Non-React translator reading the active store locale. */
export function tr(text: string, vars?: Record<string, string | number>): string {
	let locale: LocaleId = 'en'
	try {
		locale = useStudioStore.getState().settings.locale
	} catch {
		locale = 'en'
	}
	return translatePhrase(locale, text, vars)
}

/** Reactive hook returning the typed key translator `(key: I18nKey) => string`. */
export function useT(): (key: I18nKey) => string {
	const locale = useStudioStore((s) => s.settings.locale)
	const ver = useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
	useEffect(() => {
		if (locale !== 'en' && !packCache[locale]) {
			void ensureLocaleLoaded(locale)
		}
	}, [locale])
	return useCallback((key: I18nKey) => translate(locale, key), [locale, ver])
}

/** Reactive hook returning the phrase translator `(enText, vars?) => string`. */
export function useTr(): (text: string, vars?: Record<string, string | number>) => string {
	const locale = useStudioStore((s) => s.settings.locale)
	const ver = useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
	useEffect(() => {
		if (locale !== 'en' && !packCache[locale]) {
			void ensureLocaleLoaded(locale)
		}
	}, [locale])
	return useCallback(
		(text: string, vars?: Record<string, string | number>) => translatePhrase(locale, text, vars),
		[locale, ver]
	)
}

/** Combined reactive hook exposing `{ t, tr, locale }`. */
export function useI18n(): {
	t: (key: I18nKey) => string
	tr: (text: string, vars?: Record<string, string | number>) => string
	locale: LocaleId
} {
	const locale = useStudioStore((s) => s.settings.locale)
	const ver = useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
	useEffect(() => {
		if (locale !== 'en' && !packCache[locale]) {
			void ensureLocaleLoaded(locale)
		}
	}, [locale])
	const t = useCallback((key: I18nKey) => translate(locale, key), [locale, ver])
	const trFn = useCallback(
		(text: string, vars?: Record<string, string | number>) => translatePhrase(locale, text, vars),
		[locale, ver]
	)
	return { t, tr: trFn, locale }
}
