import { ARTIFACT_SCHEME } from './artifacts'
import { t } from './i18n'
import { BROWSER_INPUT_MAX } from './browser'

type NormalizeAddressResult =
  | { readonly kind: 'url'; readonly url: string }
  | { readonly kind: 'search'; readonly url: string; readonly query: string }
  | { readonly kind: 'refuse'; readonly reason: string }

const GOOGLE_SEARCH = 'https://www.google.com/search?q='

const LOCAL_HOST = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?(?:[/?#].*)?$/i

export function normalizeAddress(raw: string): NormalizeAddressResult {
  const input = raw.trim()
  if (!input) return { kind: 'refuse', reason: 'empty' }
  if (input.length > BROWSER_INPUT_MAX) return { kind: 'refuse', reason: 'too long' }

  const scheme = readScheme(input)
  if (scheme) {
    if (scheme === 'http' || scheme === 'https') {
      try {
        return { kind: 'url', url: new URL(input).href }
      } catch {
        return { kind: 'refuse', reason: 'invalid url' }
      }
    }
    return { kind: 'refuse', reason: 'scheme not allowed' }
  }

  if (LOCAL_HOST.test(input)) {
    try {
      return { kind: 'url', url: new URL(`http://${input}`).href }
    } catch {
      return { kind: 'refuse', reason: 'invalid url' }
    }
  }

  if (/\s/.test(input) || !input.includes('.')) {
    return {
      kind: 'search',
      query: input,
      url: `${GOOGLE_SEARCH}${encodeURIComponent(input)}`,
    }
  }

  try {
    return { kind: 'url', url: new URL(`https://${input}`).href }
  } catch {
    return { kind: 'refuse', reason: 'invalid url' }
  }
}

function readScheme(input: string): string | null {
  const match = /^([a-z][a-z0-9+.-]*):/i.exec(input)
  if (!match?.[1]) return null
  const rest = input.slice(match[0].length)
  if (/^\d/.test(rest)) return null
  return match[1].toLowerCase()
}

export function displayHost(url: string): string {
  try {
    const parsed = new URL(url)
    if (parsed.protocol === `${ARTIFACT_SCHEME}:`) return t('browser.page')
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return url
    return parsed.host || url
  } catch {
    return url
  }
}
