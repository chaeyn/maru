import { CATALOG, type MessageKey } from './catalog'
import type { Params } from './core'
import { translatorFor } from './runtime'

export type { MessageKey } from './catalog'
export type { Language, LanguagePreference } from './core'
export {
  currentLanguage,
  currentLocale,
  formatDateTime,
  formatList,
  formatNumber,
  formatRelativeTime,
  onLanguageChange,
  setCurrentLanguage,
} from './runtime'

const translate = translatorFor(CATALOG)

export function t(key: MessageKey, params?: Params): string {
  return translate(key, params)
}

export type T = typeof t
