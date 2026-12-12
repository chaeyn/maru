export interface DiffSegment {
  readonly text: string
  readonly changed: boolean
}

export interface DiffRow {
  readonly kind: 'equal' | 'removed' | 'added'
  readonly text: string
  readonly segments?: readonly DiffSegment[]
}

type DiffBlock =
  | { readonly kind: 'row'; readonly row: DiffRow }
  | { readonly kind: 'collapsed'; readonly rows: readonly DiffRow[] }

interface TextDiff {
  readonly rows: readonly DiffRow[]
  readonly blocks: readonly DiffBlock[]
  readonly added: number
  readonly removed: number
}

interface DiffOptions {
  readonly context?: number
  readonly minCollapse?: number
}

interface DiffOp<T> {
  readonly kind: 'equal' | 'removed' | 'added'
  readonly value: T
}

const MAX_LCS_CELLS = 250_000
const SENTENCE_BREAK = /([.!?。！？]["'”’)\]]*)\s+(?=\S)/g
const NUMBERED_LIST_HEAD = /^\s*\d+\.$/
const WHITESPACE_SPLIT = /(\s+)/
const NON_WHITESPACE = /\S/
const LEADING_WHITESPACE = /^(\s+)([\s\S]*)$/
const TRAILING_WHITESPACE = /^([\s\S]*?)(\s+)$/

function splitSentences(line: string): string[] {
  if (line === '') return ['']
  const parts: string[] = []
  let start = 0
  SENTENCE_BREAK.lastIndex = 0
  let match = SENTENCE_BREAK.exec(line)
  while (match !== null) {
    const ending = match[1] ?? ''
    const punctEnd = match.index + ending.length
    const chunk = line.slice(start, punctEnd)
    if (!NUMBERED_LIST_HEAD.test(chunk)) {
      parts.push(chunk)
      start = match.index + match[0].length
    }
    match = SENTENCE_BREAK.exec(line)
  }
  const rest = line.slice(start)
  if (rest.length > 0 || parts.length === 0) parts.push(rest)
  return parts
}

function splitUnits(text: string): string[] {
  if (text === '') return []
  const normalized = text.replace(/\r\n?/g, '\n')
  const trimmed = normalized.endsWith('\n') ? normalized.slice(0, -1) : normalized
  if (trimmed === '') return []
  return trimmed.split('\n').flatMap(splitSentences)
}

function normalizeHunkOrder<T>(ops: readonly DiffOp<T>[]): DiffOp<T>[] {
  const result: DiffOp<T>[] = []
  let removed: DiffOp<T>[] = []
  let added: DiffOp<T>[] = []
  const flush = () => {
    if (removed.length > 0) {
      result.push(...removed)
      removed = []
    }
    if (added.length > 0) {
      result.push(...added)
      added = []
    }
  }
  for (const op of ops) {
    if (op.kind === 'equal') {
      flush()
      result.push(op)
    } else if (op.kind === 'removed') {
      removed.push(op)
    } else {
      added.push(op)
    }
  }
  flush()
  return result
}

function lcsDiff<T>(before: readonly T[], after: readonly T[]): DiffOp<T>[] {
  let prefix = 0
  while (prefix < before.length && prefix < after.length && before[prefix] === after[prefix]) {
    prefix += 1
  }
  let beforeEnd = before.length
  let afterEnd = after.length
  while (beforeEnd > prefix && afterEnd > prefix && before[beforeEnd - 1] === after[afterEnd - 1]) {
    beforeEnd -= 1
    afterEnd -= 1
  }

  const ops: DiffOp<T>[] = []
  for (const value of before.slice(0, prefix)) {
    ops.push({ kind: 'equal', value })
  }

  const a = before.slice(prefix, beforeEnd)
  const b = after.slice(prefix, afterEnd)
  const m = a.length
  const n = b.length

  if (m === 0) {
    for (const value of b) ops.push({ kind: 'added', value })
  } else if (n === 0) {
    for (const value of a) ops.push({ kind: 'removed', value })
  } else if (m * n > MAX_LCS_CELLS) {
    for (const value of a) ops.push({ kind: 'removed', value })
    for (const value of b) ops.push({ kind: 'added', value })
  } else {
    const cols = n + 1
    const dp = new Uint32Array((m + 1) * cols)
    for (let i = m - 1; i >= 0; i -= 1) {
      const rowOffset = i * cols
      const nextRowOffset = (i + 1) * cols
      for (let j = n - 1; j >= 0; j -= 1) {
        if (a[i] === b[j]) {
          dp[rowOffset + j] = (dp[nextRowOffset + j + 1] ?? 0) + 1
        } else {
          const down = dp[nextRowOffset + j] ?? 0
          const right = dp[rowOffset + j + 1] ?? 0
          dp[rowOffset + j] = down >= right ? down : right
        }
      }
    }
    let i = 0
    let j = 0
    while (i < m && j < n) {
      const aItem = a[i]
      const bItem = b[j]
      if (aItem === undefined || bItem === undefined) break
      if (aItem === bItem) {
        ops.push({ kind: 'equal', value: aItem })
        i += 1
        j += 1
      } else if ((dp[(i + 1) * cols + j] ?? 0) >= (dp[i * cols + j + 1] ?? 0)) {
        ops.push({ kind: 'removed', value: aItem })
        i += 1
      } else {
        ops.push({ kind: 'added', value: bItem })
        j += 1
      }
    }
    for (const value of a.slice(i)) ops.push({ kind: 'removed', value })
    for (const value of b.slice(j)) ops.push({ kind: 'added', value })
  }

  for (const value of before.slice(beforeEnd)) {
    ops.push({ kind: 'equal', value })
  }

  return normalizeHunkOrder(ops)
}

function tokenizeWords(text: string): string[] {
  return text.split(WHITESPACE_SPLIT).filter((part) => part.length > 0)
}

function mergeSegments(segments: readonly DiffSegment[]): DiffSegment[] {
  const merged: DiffSegment[] = []
  for (const segment of segments) {
    if (segment.text.length === 0) continue
    const last = merged[merged.length - 1]
    if (last && last.changed === segment.changed) {
      merged[merged.length - 1] = { text: last.text + segment.text, changed: last.changed }
    } else {
      merged.push(segment)
    }
  }
  return merged
}

function trimBoundarySpaces(segments: readonly DiffSegment[]): DiffSegment[] {
  const split: DiffSegment[] = []
  for (const segment of segments) {
    if (!segment.changed || !NON_WHITESPACE.test(segment.text)) {
      split.push(segment)
      continue
    }
    let body = segment.text
    const leading = LEADING_WHITESPACE.exec(body)
    if (leading && leading[1] !== undefined && leading[2] !== undefined) {
      split.push({ text: leading[1], changed: false })
      body = leading[2]
    }
    const trailing = TRAILING_WHITESPACE.exec(body)
    if (trailing && trailing[1] !== undefined && trailing[2] !== undefined) {
      split.push({ text: trailing[1], changed: true })
      split.push({ text: trailing[2], changed: false })
    } else {
      split.push({ text: body, changed: true })
    }
  }
  return mergeSegments(split)
}

function diffLineWords(
  before: string,
  after: string,
): { removed: DiffSegment[]; added: DiffSegment[] } | undefined {
  const ops = lcsDiff(tokenizeWords(before), tokenizeWords(after))
  const hasCommonWord = ops.some((op) => op.kind === 'equal' && NON_WHITESPACE.test(op.value))
  if (!hasCommonWord) return undefined
  const removedRaw: DiffSegment[] = []
  const addedRaw: DiffSegment[] = []
  for (const op of ops) {
    if (op.kind === 'equal') {
      removedRaw.push({ text: op.value, changed: false })
      addedRaw.push({ text: op.value, changed: false })
    } else if (op.kind === 'removed') {
      removedRaw.push({ text: op.value, changed: true })
    } else {
      addedRaw.push({ text: op.value, changed: true })
    }
  }
  return {
    removed: trimBoundarySpaces(mergeSegments(removedRaw)),
    added: trimBoundarySpaces(mergeSegments(addedRaw)),
  }
}

function wordSet(text: string): Set<string> {
  const set = new Set<string>()
  for (const token of tokenizeWords(text)) {
    if (NON_WHITESPACE.test(token)) set.add(token)
  }
  return set
}

function sharedWordCount(a: Set<string>, b: Set<string>): number {
  let count = 0
  for (const word of a) {
    if (b.has(word)) count += 1
  }
  return count
}

function pairHunk(removed: readonly string[], added: readonly string[]): DiffRow[] {
  const removedRows: DiffRow[] = removed.map((text) => ({ kind: 'removed', text }))
  const addedRows: DiffRow[] = added.map((text) => ({ kind: 'added', text }))
  if (removed.length === 0 || added.length === 0) return [...removedRows, ...addedRows]

  if (removed.length === added.length) {
    for (let i = 0; i < removed.length; i += 1) {
      const beforeLine = removed[i]
      const afterLine = added[i]
      if (beforeLine === undefined || afterLine === undefined) continue
      const segments = diffLineWords(beforeLine, afterLine)
      if (segments) {
        removedRows[i] = { kind: 'removed', text: beforeLine, segments: segments.removed }
        addedRows[i] = { kind: 'added', text: afterLine, segments: segments.added }
      }
    }
    return [...removedRows, ...addedRows]
  }

  const removedWords = removed.map(wordSet)
  const addedWords = added.map(wordSet)
  const candidates: Array<{ r: number; a: number; score: number }> = []
  for (let r = 0; r < removed.length; r += 1) {
    const rSet = removedWords[r]
    if (!rSet) continue
    for (let a = 0; a < added.length; a += 1) {
      const aSet = addedWords[a]
      if (!aSet) continue
      const score = sharedWordCount(rSet, aSet)
      if (score > 0) candidates.push({ r, a, score })
    }
  }
  candidates.sort((x, y) => y.score - x.score || x.r - y.r || x.a - y.a)
  const usedR = new Set<number>()
  const usedA = new Set<number>()
  for (const { r, a } of candidates) {
    if (usedR.has(r) || usedA.has(a)) continue
    const beforeLine = removed[r]
    const afterLine = added[a]
    if (beforeLine === undefined || afterLine === undefined) continue
    usedR.add(r)
    usedA.add(a)
    const segments = diffLineWords(beforeLine, afterLine)
    if (segments) {
      removedRows[r] = { kind: 'removed', text: beforeLine, segments: segments.removed }
      addedRows[a] = { kind: 'added', text: afterLine, segments: segments.added }
    }
  }
  return [...removedRows, ...addedRows]
}

function collapseBlocks(
  rows: readonly DiffRow[],
  context: number,
  minCollapse: number,
): DiffBlock[] {
  const hasChange = rows.some((row) => row.kind !== 'equal')
  if (!hasChange) return rows.map((row) => ({ kind: 'row', row }))

  const blocks: DiffBlock[] = []
  let i = 0
  while (i < rows.length) {
    const row = rows[i]
    if (!row) break
    if (row.kind !== 'equal') {
      blocks.push({ kind: 'row', row })
      i += 1
      continue
    }
    const start = i
    while (i < rows.length && rows[i]?.kind === 'equal') i += 1
    const end = i
    const len = end - start
    const keepStart = start > 0 ? context : 0
    const keepEnd = end < rows.length ? context : 0
    const hidden = len - keepStart - keepEnd
    if (hidden >= minCollapse) {
      for (const keep of rows.slice(start, start + keepStart)) {
        blocks.push({ kind: 'row', row: keep })
      }
      blocks.push({ kind: 'collapsed', rows: rows.slice(start + keepStart, end - keepEnd) })
      for (const keep of rows.slice(end - keepEnd, end)) {
        blocks.push({ kind: 'row', row: keep })
      }
    } else {
      for (const keep of rows.slice(start, end)) {
        blocks.push({ kind: 'row', row: keep })
      }
    }
  }
  return blocks
}

export function diffSoulText(before: string, after: string, options: DiffOptions = {}): TextDiff {
  const context = options.context ?? 2
  const minCollapse = options.minCollapse ?? 3
  const ops = lcsDiff(splitUnits(before), splitUnits(after))

  const rows: DiffRow[] = []
  let removedBatch: string[] = []
  let addedBatch: string[] = []
  const flush = () => {
    if (removedBatch.length > 0 || addedBatch.length > 0) {
      rows.push(...pairHunk(removedBatch, addedBatch))
      removedBatch = []
      addedBatch = []
    }
  }

  for (const op of ops) {
    if (op.kind === 'equal') {
      flush()
      rows.push({ kind: 'equal', text: op.value })
    } else if (op.kind === 'removed') {
      removedBatch.push(op.value)
    } else {
      addedBatch.push(op.value)
    }
  }
  flush()

  let added = 0
  let removed = 0
  for (const row of rows) {
    if (row.kind === 'added') added += 1
    else if (row.kind === 'removed') removed += 1
  }

  return {
    rows,
    blocks: collapseBlocks(rows, context, minCollapse),
    added,
    removed,
  }
}
