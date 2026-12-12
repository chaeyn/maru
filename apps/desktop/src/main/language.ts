import { readFileSync, writeFileSync } from 'node:fs'
import { isLanguagePreference, resolveLanguage, type LanguagePreference } from '../shared/i18n/core'
import { setCurrentLanguage } from '../shared/i18n'

type LanguageService = {
  preference(): LanguagePreference
  set(preference: LanguagePreference): boolean
}

export function readLanguagePreference(file: string): LanguagePreference {
  try {
    const value: unknown = JSON.parse(readFileSync(file, 'utf8'))
    const preference =
      typeof value === 'object' && value !== null
        ? (value as Record<string, unknown>)['language']
        : undefined
    return isLanguagePreference(preference) ? preference : 'system'
  } catch {
    return 'system'
  }
}

export function createLanguageService(deps: {
  readonly file: string
  readonly systemLanguages: () => readonly string[]
  readonly onChange: () => void
}): LanguageService {
  let preference = readLanguagePreference(deps.file)
  const apply = () => {
    const languages = deps.systemLanguages()
    setCurrentLanguage(resolveLanguage(preference, languages), languages)
  }
  apply()
  return {
    preference: () => preference,
    set(next) {
      if (!isLanguagePreference(next)) return false
      const changed = next !== preference
      preference = next
      apply()
      if (changed) {
        try {
          writeFileSync(deps.file, `${JSON.stringify({ language: next })}\n`)
        } catch {} // oxlint-disable-line no-empty
      }
      deps.onChange()
      return changed
    },
  }
}
