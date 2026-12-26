// i18n Hook & Translator
// -----------------------
// Description: Reactive translation hook reading studioStore locale.

import { useCallback } from 'react'
import { useStudioStore } from '../../store/studioStore'
import { en, type I18nKey } from './en'
import { fr } from './fr'

export type { I18nKey }

export function translate(locale: 'en' | 'fr', key: I18nKey): string {
	return locale === 'fr' ? fr[key] : en[key]
}

export function useT(): (key: I18nKey) => string {
	const locale = useStudioStore((s) => s.settings.locale)
	return useCallback((key: I18nKey) => translate(locale, key), [locale])
}
