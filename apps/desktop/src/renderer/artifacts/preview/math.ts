import type { SyntaxNodeRef } from '@lezer/common'
import type { EditorState } from '@codemirror/state'
import { Decoration, WidgetType } from '@codemirror/view'
import type { MarkdownConfig } from '@lezer/markdown'
import type { KatexOptions } from 'katex'
import { rangeIsSource } from './source'
import { blockText, takeLines } from './readBlock'
import type { RichRange } from './frontMatter'

const DOLLAR = 36

let katexPromise: Promise<typeof import('katex')> | null = null

function loadKatex(): Promise<typeof import('katex')> {
  katexPromise ??= import('katex').then(async (katex) => {
    await import('katex/dist/katex.min.css').catch(() => undefined)
    return katex
  })
  return katexPromise
}

function lineEnd(text: string): { line: string; end: number; rest: boolean } {
  const breakAt = text.indexOf('\n')
  if (breakAt < 0) return { line: text, end: text.length, rest: false }
  return { line: text.slice(0, breakAt), end: breakAt, rest: true }
}

export function blockMathEnd(text: string): number | null {
  const first = lineEnd(text)
  const trimmed = first.line.trim()
  if (trimmed.startsWith('$$') && trimmed.endsWith('$$') && trimmed.length > 4) {
    const inner = trimmed.slice(2, -2)
    if (inner.trim() !== '' && !inner.includes('$$')) return first.end
  }
  if (trimmed !== '$$' || !first.rest) return null
  let offset = first.end + 1
  while (offset <= text.length) {
    const next = text.indexOf('\n', offset)
    const lineEndAt = next === -1 ? text.length : next
    if (text.slice(offset, lineEndAt).trim() === '$$') return lineEndAt
    if (next === -1) return null
    offset = next + 1
  }
  return null
}

export const mathMarkdown: MarkdownConfig = {
  defineNodes: [{ name: 'BlockMath', block: true }, 'InlineMath'],
  parseBlock: [
    {
      name: 'BlockMath',
      before: 'HorizontalRule',
      parse(cx) {
        const end = blockMathEnd(blockText(cx))
        if (end === null) return false
        const from = cx.lineStart
        takeLines(cx, end)
        cx.addElement(cx.elt('BlockMath', from, from + end))
        return true
      },
    },
  ],
  parseInline: [
    {
      name: 'InlineMath',
      after: 'InlineCode',
      parse(cx, next, pos) {
        if (next !== DOLLAR) return -1
        const display = cx.char(pos + 1) === DOLLAR
        const fence = display ? 2 : 1
        const start = pos + fence
        if (start >= cx.end) return -1
        const opened = cx.char(start)
        if (opened === 32 || opened === 9 || opened === 10) return -1
        let end = start
        while (end < cx.end) {
          const ch = cx.char(end)
          if (ch === 10) return -1
          if (ch !== DOLLAR) {
            end += 1
            continue
          }
          if (display) {
            if (cx.char(end + 1) !== DOLLAR) {
              end += 1
              continue
            }
            if (end === start || cx.char(end - 1) === 32) return -1
            return cx.addElement(cx.elt('InlineMath', pos, end + 2))
          }
          if (cx.char(end + 1) === DOLLAR || end === start || cx.char(end - 1) === 32) return -1
          return cx.addElement(cx.elt('InlineMath', pos, end + 1))
        }
        return -1
      },
    },
  ],
}

class MathWidget extends WidgetType {
  constructor(
    readonly tex: string,
    readonly display: boolean,
  ) {
    super()
  }

  override eq(other: MathWidget): boolean {
    return other.tex === this.tex && other.display === this.display
  }

  toDOM(): HTMLElement {
    const node = document.createElement(this.display ? 'div' : 'span')
    node.className = this.display ? 'cm-md-math cm-md-math-block' : 'cm-md-math'
    node.textContent = this.tex
    const options: KatexOptions = { displayMode: this.display, throwOnError: false, output: 'html' }
    void loadKatex()
      .then((katex) => {
        if (!node.isConnected) return
        katex.render(this.tex, node, options)
      })
      .catch(() => {
        node.textContent = this.tex
      })
    return node
  }
}

function texOf(raw: string): { tex: string; display: boolean } | null {
  if (raw.startsWith('$$') && raw.endsWith('$$') && raw.length > 4) {
    return { tex: raw.slice(2, -2).trim(), display: true }
  }
  if (raw.startsWith('$') && raw.endsWith('$') && raw.length > 2) {
    return { tex: raw.slice(1, -1).trim(), display: false }
  }
  return null
}

export function pushMath(state: EditorState, node: SyntaxNodeRef, ranges: RichRange[]): void {
  if (rangeIsSource(state, node.from, node.to)) return
  const parsed = texOf(state.doc.sliceString(node.from, node.to))
  if (!parsed || parsed.tex === '') return
  ranges.push({
    from: node.from,
    to: node.to,
    deco: Decoration.replace({
      widget: new MathWidget(parsed.tex, parsed.display || node.name === 'BlockMath'),
      block: node.name === 'BlockMath',
    }),
  })
}
