const CONTEXT = 48

type Span = {
  readonly start: number
  readonly oldMid: string
  readonly newMid: string
  readonly prefix: string
  readonly suffix: string
}

export function textAfterRevert(before: string, after: string | null, current: string): string {
  if (after === null) return before
  if (before === after) return current
  if (current === after) return before
  const span = changedSpan(before, after)
  const range = replacementRange(current, span)
  if (range === null) return before
  return current.slice(0, range.start) + span.oldMid + current.slice(range.end)
}

function changedSpan(before: string, after: string): Span {
  let start = 0
  const limit = Math.min(before.length, after.length)
  while (start < limit && before[start] === after[start]) start += 1
  let end = 0
  while (
    end < before.length - start &&
    end < after.length - start &&
    before[before.length - 1 - end] === after[after.length - 1 - end]
  ) {
    end += 1
  }
  return {
    start,
    oldMid: before.slice(start, before.length - end),
    newMid: after.slice(start, after.length - end),
    prefix: after.slice(0, start),
    suffix: end === 0 ? '' : after.slice(after.length - end),
  }
}

function replacementRange(current: string, span: Span): { start: number; end: number } | null {
  if (span.newMid.length > 0) {
    const at = findMid(current, span)
    if (at !== null) return { start: at, end: at + span.newMid.length }
  }
  return findByAnchors(current, span)
}

function findMid(current: string, span: Span): number | null {
  const needle = span.newMid
  let from = 0
  let bestAt = -1
  let bestScore = -1
  let bestDistance = Number.POSITIVE_INFINITY
  while (from <= current.length - needle.length) {
    const at = current.indexOf(needle, from)
    if (at < 0) break
    const score = contextScore(current, at, span)
    const distance = Math.abs(at - span.start)
    if (score > bestScore || (score === bestScore && distance < bestDistance)) {
      bestScore = score
      bestAt = at
      bestDistance = distance
    }
    from = at + 1
  }
  return bestAt < 0 ? null : bestAt
}

function contextScore(current: string, at: number, span: Span): number {
  let score = 0
  const { prefix, suffix, newMid } = span
  for (let index = 1; index <= CONTEXT && index <= prefix.length; index += 1) {
    const left = current[at - index]
    if (left === undefined || left !== prefix[prefix.length - index]) break
    score += 1
  }
  for (let index = 0; index < CONTEXT && index < suffix.length; index += 1) {
    const right = current[at + newMid.length + index]
    if (right === undefined || right !== suffix[index]) break
    score += 1
  }
  return score
}

function findByAnchors(current: string, span: Span): { start: number; end: number } | null {
  const { prefix, suffix } = span
  if (prefix.length === 0 && suffix.length === 0) return { start: 0, end: current.length }
  if (prefix.length > 0 && suffix.length > 0) {
    const glued = closest(current, prefix + suffix, span.start)
    if (glued >= 0) return { start: glued + prefix.length, end: glued + prefix.length }
    const suffixAt = closest(current, suffix, span.start + prefix.length)
    if (suffixAt < 0) return null
    const prefixAt = current.lastIndexOf(prefix, Math.max(0, suffixAt - 1))
    if (prefixAt < 0) return { start: suffixAt, end: suffixAt }
    const start = prefixAt + prefix.length
    if (start > suffixAt) return { start: suffixAt, end: suffixAt }
    return { start, end: suffixAt }
  }
  if (suffix.length === 0) {
    const at = closest(current, prefix, span.start)
    if (at < 0) return null
    return { start: at + prefix.length, end: current.length }
  }
  const at = closest(current, suffix, span.start)
  if (at < 0) return null
  return { start: 0, end: at }
}

function closest(haystack: string, needle: string, target: number): number {
  if (needle.length === 0 || needle.length > haystack.length) return -1
  let from = 0
  let best = -1
  let bestDistance = Number.POSITIVE_INFINITY
  while (from <= haystack.length - needle.length) {
    const at = haystack.indexOf(needle, from)
    if (at < 0) break
    const distance = Math.abs(at - target)
    if (distance < bestDistance) {
      best = at
      bestDistance = distance
      if (distance === 0) break
    }
    from = at + 1
  }
  return best
}
