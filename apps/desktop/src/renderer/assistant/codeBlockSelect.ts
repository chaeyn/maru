const CODE_BLOCK = '.markdown pre'

type SelectAllKey = {
  key: string
  code?: string
  metaKey: boolean
  ctrlKey: boolean
  altKey: boolean
  shiftKey: boolean
  isComposing?: boolean
}

function markdownPre(node: Node | null): HTMLPreElement | null {
  const element = node instanceof Element ? node : (node?.parentElement ?? null)
  const pre = element?.closest(CODE_BLOCK)
  return pre instanceof HTMLPreElement ? pre : null
}

function isTextField(node: EventTarget | null): boolean {
  if (!(node instanceof HTMLElement)) return false
  if (node.isContentEditable) return true
  return node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement
}

function isSelectAllChord(event: SelectAllKey): boolean {
  if (event.isComposing || event.altKey || event.shiftKey) return false
  if (event.metaKey === event.ctrlKey) return false
  return event.key === 'a' || event.key === 'A' || event.code === 'KeyA'
}

function codeBlockForSelectAll(
  target: EventTarget | null,
  active: Element | null,
): HTMLPreElement | null {
  if (isTextField(active) || isTextField(target)) return null
  const fromTarget = target instanceof Node ? markdownPre(target) : null
  if (fromTarget) return fromTarget
  const selection = document.getSelection()
  if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return null
  const anchor = markdownPre(selection.anchorNode)
  const focus = markdownPre(selection.focusNode)
  return anchor && anchor === focus ? anchor : null
}

function selectCodeText(block: HTMLPreElement): void {
  const code = block.querySelector('code') ?? block
  const selection = document.getSelection()
  if (!selection) return
  const range = document.createRange()
  range.selectNodeContents(code)
  selection.removeAllRanges()
  selection.addRange(range)
}

let holders = 0
let stopListening: (() => void) | null = null

function onSelectAllKey(event: KeyboardEvent): void {
  if (!isSelectAllChord(event)) return
  const block = codeBlockForSelectAll(event.target, document.activeElement)
  if (!block) return
  event.preventDefault()
  event.stopPropagation()
  selectCodeText(block)
  queueMicrotask(() => {
    if (block.isConnected) selectCodeText(block)
  })
}

export function retainCodeBlockSelectAll(): () => void {
  holders += 1
  if (!stopListening) {
    document.addEventListener('keydown', onSelectAllKey, true)
    stopListening = () => document.removeEventListener('keydown', onSelectAllKey, true)
  }
  let released = false
  return () => {
    if (released) return
    released = true
    holders -= 1
    if (holders === 0 && stopListening) {
      stopListening()
      stopListening = null
    }
  }
}
