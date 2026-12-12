import { t } from '../../i18n'

export interface FindMatch {
  readonly line: number
  readonly column: number
  readonly length: number
}

export function findMatches(lines: readonly string[], query: string): FindMatch[] {
  const needle = query.trim()
  if (!needle) return []
  const lower = needle.toLowerCase()
  const matches: FindMatch[] = []
  for (let line = 0; line < lines.length; line++) {
    const text = lines[line] ?? ''
    const haystack = text.toLowerCase()
    let from = 0
    while (from <= haystack.length - lower.length) {
      const column = haystack.indexOf(lower, from)
      if (column < 0) break
      matches.push({ line, column, length: needle.length })
      from = column + Math.max(needle.length, 1)
    }
  }
  return matches
}

export function stepMatch(count: number, activeIndex: number, step: 1 | -1): number {
  if (count === 0) return -1
  if (activeIndex < 0) return step === 1 ? 0 : count - 1
  return (activeIndex + step + count) % count
}

export function findStatus(
  count: number,
  activeIndex: number,
  query: string,
): {
  readonly label: string
  readonly announcement: string
} {
  const needle = query.trim()
  if (!needle) {
    return { label: '', announcement: '' }
  }
  if (count === 0) {
    const none = t('runs.find.none')
    return { label: none, announcement: none }
  }
  const current = activeIndex < 0 ? 1 : activeIndex + 1
  return {
    label: t('runs.find.position', { current, total: count }),
    announcement:
      count === 1 ? t('runs.find.oneMatch') : t('runs.find.announce', { current, total: count }),
  }
}

export function viewportYForLine(scrollbackLength: number, line: number): number {
  return Math.max(0, Math.min(scrollbackLength, scrollbackLength - line))
}

export function viewportRowForLine(
  scrollbackLength: number,
  rows: number,
  line: number,
  viewportY: number,
): number {
  const top = scrollbackLength - viewportY
  return Math.max(0, Math.min(rows - 1, line - top))
}
