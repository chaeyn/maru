import { BROWSER_INPUT_MAX, type BrowserHistoryEntry } from './browser'

export const BROWSER_SUGGESTION_MAX = 8

const BROWSER_TLD_GUESSES = ['.com', '.net', '.org', '.io'] as const

export type BrowserSuggestion =
  | {
      readonly kind: 'history'
      readonly id: string
      readonly url: string
      readonly title: string
      readonly match: 'host' | 'url' | 'title'
    }
  | {
      readonly kind: 'navigate'
      readonly id: string
      readonly url: string
      readonly label: string
    }
  | {
      readonly kind: 'search'
      readonly id: string
      readonly query: string
      readonly url: string
    }

type HistoryMatch = 'host' | 'url' | 'title'

const MATCH_RANK: Record<HistoryMatch, number> = {
  host: 0,
  url: 1,
  title: 2,
}

const GOOGLE_SEARCH = 'https://www.google.com/search?q='

export function rankSuggestions(
  rawQuery: string,
  history: readonly BrowserHistoryEntry[],
): BrowserSuggestion[] {
  const query = rawQuery.trim().slice(0, BROWSER_INPUT_MAX)
  if (!query) return recentHistory(history)

  const lower = query.toLowerCase()
  const strong: { entry: BrowserHistoryEntry; match: HistoryMatch }[] = []
  const weak: { entry: BrowserHistoryEntry; match: HistoryMatch }[] = []

  for (const entry of history) {
    const match = classifyMatch(entry, lower)
    if (!match) continue
    if (match === 'title') weak.push({ entry, match })
    else strong.push({ entry, match })
  }

  sortMatches(strong)
  sortMatches(weak)

  const out: BrowserSuggestion[] = []
  const seen = new Set<string>()

  const push = (suggestion: BrowserSuggestion): boolean => {
    if (out.length >= BROWSER_SUGGESTION_MAX) return false
    const key =
      suggestion.kind === 'search'
        ? `search:${suggestion.query}`
        : suggestion.kind === 'navigate'
          ? `nav:${suggestion.url}`
          : `hist:${suggestion.url}`
    if (seen.has(key)) return true
    seen.add(key)
    out.push(suggestion)
    return out.length < BROWSER_SUGGESTION_MAX
  }

  for (const item of strong) {
    if (
      !push({
        kind: 'history',
        id: `history:${item.entry.url}`,
        url: item.entry.url,
        title: item.entry.title,
        match: item.match,
      })
    ) {
      return out
    }
  }

  if (canGuessTlds(query)) {
    for (const tld of BROWSER_TLD_GUESSES) {
      const host = `${query}${tld}`
      const url = `https://${host}/`
      if (
        !push({
          kind: 'navigate',
          id: `navigate:${host}`,
          url,
          label: host,
        })
      ) {
        return out
      }
    }
  }

  if (
    !push({
      kind: 'search',
      id: `search:${query}`,
      query,
      url: `${GOOGLE_SEARCH}${encodeURIComponent(query)}`,
    })
  ) {
    return out
  }

  for (const item of weak) {
    if (
      !push({
        kind: 'history',
        id: `history:${item.entry.url}`,
        url: item.entry.url,
        title: item.entry.title,
        match: item.match,
      })
    ) {
      return out
    }
  }

  return out
}

function recentHistory(history: readonly BrowserHistoryEntry[]): BrowserSuggestion[] {
  return [...history]
    .sort((a, b) => b.lastVisit - a.lastVisit || b.visitCount - a.visitCount)
    .slice(0, BROWSER_SUGGESTION_MAX)
    .map((entry) => ({
      kind: 'history' as const,
      id: `history:${entry.url}`,
      url: entry.url,
      title: entry.title,
      match: 'url' as const,
    }))
}

function classifyMatch(entry: BrowserHistoryEntry, lower: string): HistoryMatch | null {
  let host = ''
  let path = ''
  try {
    const parsed = new URL(entry.url)
    host = parsed.host.toLowerCase()
    path = parsed.pathname.toLowerCase()
  } catch {
    return null
  }
  const url = entry.url.toLowerCase()
  const title = entry.title.toLowerCase()
  if (host.startsWith(lower)) return 'host'
  const bare = urlWithoutScheme(url)
  if (bare.startsWith(lower) || path.startsWith(`/${lower}`)) return 'url'
  if (title.includes(lower)) return 'title'
  return null
}

function urlWithoutScheme(url: string): string {
  return url.replace(/^https?:\/\//, '')
}

function sortMatches(items: { entry: BrowserHistoryEntry; match: HistoryMatch }[]): void {
  items.sort((a, b) => {
    const byMatch = MATCH_RANK[a.match] - MATCH_RANK[b.match]
    if (byMatch !== 0) return byMatch
    if (b.entry.visitCount !== a.entry.visitCount) return b.entry.visitCount - a.entry.visitCount
    return b.entry.lastVisit - a.entry.lastVisit
  })
}

function canGuessTlds(query: string): boolean {
  if (/\s/.test(query)) return false
  if (query.includes('/') || query.includes('?') || query.includes('#')) return false
  if (query.includes('://')) return false
  if (query.includes('.')) return false
  return /^[a-z0-9-]+$/i.test(query)
}
