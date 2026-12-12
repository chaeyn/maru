import type { SyntaxNodeRef } from '@lezer/common'
import { type MarkdownConfig } from '@lezer/markdown'
import type { EditorState } from '@codemirror/state'
import { Decoration, WidgetType } from '@codemirror/view'
import { parseDocument } from 'yaml'
import { rangeIsSource } from './source'
import { blockText, takeLines } from './readBlock'
import { t } from '../../i18n'

const FENCE = /^---[ \t]*$/

type FrontMatterRow = { readonly key: string; readonly value: string }

type FrontMatterValue =
  | { readonly ok: true; readonly rows: readonly FrontMatterRow[] }
  | { readonly ok: false; readonly message: string }

export type RichRange = { from: number; to: number; deco: Decoration }

export function frontMatterSpan(text: string): { from: number; to: number; body: string } | null {
  const firstBreak = text.indexOf('\n')
  if (firstBreak < 0) return null
  if (!FENCE.test(text.slice(0, firstBreak))) return null
  let offset = firstBreak + 1
  while (offset <= text.length) {
    const nextBreak = text.indexOf('\n', offset)
    const lineEnd = nextBreak === -1 ? text.length : nextBreak
    if (FENCE.test(text.slice(offset, lineEnd))) {
      return { from: 0, to: lineEnd, body: text.slice(firstBreak + 1, offset).replace(/\n$/, '') }
    }
    if (nextBreak === -1) return null
    offset = nextBreak + 1
  }
  return null
}

function cell(value: unknown): string {
  if (value === null || value === undefined) return ''
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return String(value)
  }
  if (value instanceof Date) return value.toISOString().slice(0, 10)
  if (Array.isArray(value))
    return value
      .map((item) => cell(item))
      .filter((item) => item !== '')
      .join(', ')
  if (typeof value === 'object') {
    return Object.entries(value as Record<string, unknown>)
      .map(([key, item]) => `${key}: ${cell(item)}`)
      .join(', ')
  }
  return ''
}

export function readFrontMatter(body: string): FrontMatterValue {
  let parsed: ReturnType<typeof parseDocument>
  try {
    parsed = parseDocument(body)
  } catch {
    return { ok: false, message: t('artifacts.frontMatter.invalid') }
  }
  if (parsed.errors.length > 0) return { ok: false, message: t('artifacts.frontMatter.invalid') }
  const value = parsed.toJS() as unknown
  if (value === null || value === undefined) return { ok: true, rows: [] }
  if (typeof value !== 'object' || Array.isArray(value)) {
    return { ok: false, message: t('artifacts.frontMatter.shape') }
  }
  const rows = Object.entries(value as Record<string, unknown>).map(([key, item]) => ({
    key,
    value: cell(item),
  }))
  return { ok: true, rows }
}

export const frontMatterMarkdown: MarkdownConfig = {
  defineNodes: [{ name: 'FrontMatter', block: true }],
  parseBlock: [
    {
      name: 'FrontMatter',
      before: 'HorizontalRule',
      parse(cx, line) {
        if (cx.lineStart !== 0 || line.pos !== 0) return false
        const span = frontMatterSpan(blockText(cx))
        if (!span) return false
        const from = cx.lineStart
        takeLines(cx, span.to)
        cx.addElement(cx.elt('FrontMatter', from, from + span.to))
        return true
      },
    },
  ],
}

class FrontMatterWidget extends WidgetType {
  constructor(readonly rows: readonly FrontMatterRow[]) {
    super()
  }

  override eq(other: FrontMatterWidget): boolean {
    return other.key === this.key
  }

  private get key(): string {
    return JSON.stringify(this.rows)
  }

  toDOM(): HTMLElement {
    const group = document.createElement('div')
    group.className = 'cm-md-frontmatter documents-properties'
    group.setAttribute('role', 'group')
    group.setAttribute('aria-label', t('artifacts.frontMatter.properties'))
    for (const row of this.rows) {
      const line = document.createElement('div')
      line.className = 'documents-property'
      const key = document.createElement('span')
      key.textContent = row.key
      const value = document.createElement('span')
      value.textContent = row.value
      line.append(key, value)
      group.append(line)
    }
    return group
  }
}

class FrontMatterErrorWidget extends WidgetType {
  constructor(readonly message: string) {
    super()
  }

  override eq(other: FrontMatterErrorWidget): boolean {
    return other.message === this.message
  }

  toDOM(): HTMLElement {
    const note = document.createElement('p')
    note.className = 'cm-md-frontmatter-error'
    note.setAttribute('role', 'alert')
    note.textContent = this.message
    return note
  }
}

export function pushFrontMatter(
  state: EditorState,
  node: SyntaxNodeRef,
  ranges: RichRange[],
): void {
  const raw = state.doc.sliceString(node.from, node.to)
  const span = frontMatterSpan(raw)
  if (!span) return
  const parsed = readFrontMatter(span.body)
  if (!parsed.ok) {
    ranges.push({
      from: node.from,
      to: node.from,
      deco: Decoration.widget({
        widget: new FrontMatterErrorWidget(parsed.message),
        block: true,
        side: -1,
      }),
    })
    return
  }
  if (rangeIsSource(state, node.from, node.to)) return
  ranges.push({
    from: node.from,
    to: node.to,
    deco: Decoration.replace({
      widget: new FrontMatterWidget(parsed.rows),
      block: true,
    }),
  })
}
