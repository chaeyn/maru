import type { IBufferRange, ILink, ILinkProvider, Terminal } from 'ghostty-web'
import { detectHttpUrlsInLine } from '../../links/httpLink'
import { openLinkInAside } from '../../links/openLink'

type LinkDetectorLike = {
  providers: ILinkProvider[]
  invalidateCache(): void
}

type TerminalHost = {
  linkDetector?: LinkDetectorLike
  element?: HTMLElement
  canvas?: HTMLCanvasElement
  renderer?: { charWidth: number; charHeight: number }
  processMouseMove?(event: MouseEvent): void
  rows: number
  cols: number
  viewportY: number
  getScrollbackLength(): number
}

function asHost(term: Terminal): TerminalHost {
  return term as unknown as TerminalHost
}

const MAX_WRAPPED_ROWS = 64

function rowText(term: Terminal, y: number): string | undefined {
  const line = term.buffer.active.getLine(y)
  if (!line) return undefined
  let text = ''
  for (let x = 0; x < line.length; x++) {
    const code = line.getCell(x)?.getCodepoint() ?? 0
    text += code < 32 || code > 0xffff ? ' ' : String.fromCharCode(code)
  }
  return text
}

function continuesPrevious(term: Terminal, y: number): boolean {
  if (y <= 0) return false
  const line = term.buffer.active.getLine(y)
  if (!line) return false
  if (line.isWrapped) return true
  const previous = rowText(term, y - 1)
  return previous !== undefined && previous !== '' && !previous.endsWith(' ')
}

type TerminalUrl = {
  readonly url: string
  readonly range: IBufferRange
}

export function terminalUrlsAt(term: Terminal, y: number): TerminalUrl[] {
  const own = rowText(term, y)
  if (own === undefined) return []
  let first = y
  while (y - first < MAX_WRAPPED_ROWS && continuesPrevious(term, first)) first--
  let last = y
  while (last - y < MAX_WRAPPED_ROWS && continuesPrevious(term, last + 1)) last++

  const rows: string[] = []
  for (let row = first; row <= last; row++) rows.push(rowText(term, row) ?? '')
  const width = own.length
  const at = (index: number) => ({ x: index % width, y: first + Math.floor(index / width) })

  return detectHttpUrlsInLine(rows.join(''))
    .map((found) => ({ url: found.url, range: { start: at(found.start), end: at(found.end) } }))
    .filter(({ range }) => range.start.y <= y && range.end.y >= y)
}

function linkModifierHeld(event: Pick<MouseEvent, 'metaKey' | 'ctrlKey'>, mac: boolean): boolean {
  return mac ? event.metaKey : event.ctrlKey
}

function activateExternal(url: string, mac: boolean): ILink['activate'] {
  return (event) => {
    if (linkModifierHeld(event, mac)) openLinkInAside(url)
  }
}

export class HttpUrlLinkProvider implements ILinkProvider {
  constructor(
    private readonly terminal: Terminal,
    private readonly mac: boolean,
    private readonly modifierHeld: () => boolean,
  ) {}

  provideLinks(y: number, callback: (links: ILink[] | undefined) => void): void {
    if (!this.modifierHeld()) return callback(undefined)
    const links = terminalUrlsAt(this.terminal, y).map(({ url, range }) => ({
      text: url,
      range,
      activate: activateExternal(url, this.mac),
    }))
    callback(links.length > 0 ? links : undefined)
  }
}

function bufferRowFromClientY(term: TerminalHost, clientY: number): number | null {
  const canvas = term.canvas ?? term.element?.querySelector('canvas')
  const renderer = term.renderer
  if (!canvas || !renderer?.charHeight) return null
  const rect = canvas.getBoundingClientRect()
  const row = Math.floor((clientY - rect.top) / renderer.charHeight)
  if (row < 0 || row >= term.rows) return null
  const scrollback = term.getScrollbackLength()
  const viewportY = term.viewportY
  const clipped = Math.max(0, Math.floor(viewportY))
  if (clipped > 0) {
    if (row < clipped) return scrollback - clipped + row
    return scrollback + (row - clipped)
  }
  return scrollback + row
}

function bufferColFromClientX(term: TerminalHost, clientX: number): number | null {
  const canvas = term.canvas ?? term.element?.querySelector('canvas')
  const renderer = term.renderer
  if (!canvas || !renderer?.charWidth) return null
  const rect = canvas.getBoundingClientRect()
  const col = Math.floor((clientX - rect.left) / renderer.charWidth)
  if (col < 0 || col >= term.cols) return null
  return col
}

function inRange({ start, end }: IBufferRange, x: number, y: number): boolean {
  if (y < start.y || y > end.y) return false
  if (y === start.y && x < start.x) return false
  if (y === end.y && x > end.x) return false
  return true
}

export type TerminalLinkMenuRequest = {
  readonly url: string
  readonly x: number
  readonly y: number
}

export function installTerminalHttpLinks(
  term: Terminal,
  mac: boolean,
  onMenu: (request: TerminalLinkMenuRequest) => void,
): () => void {
  const host = asHost(term)
  const detector = host.linkDetector
  let held = false
  let lastMove: MouseEvent | null = null
  const setHeld = (next: boolean) => {
    if (next === held) return
    held = next
    detector?.invalidateCache()
    if (lastMove) host.processMouseMove?.(lastMove)
  }
  const modifierHeld = () => held

  if (detector) {
    detector.providers.length = 0
    detector.invalidateCache()
  }
  term.registerLinkProvider(new HttpUrlLinkProvider(term, mac, modifierHeld))

  const element = host.element
  if (!element) return () => undefined

  const onModifierEvent = (event: KeyboardEvent | MouseEvent) =>
    setHeld(linkModifierHeld(event, mac))
  const onMove = (event: MouseEvent) => {
    lastMove = event
    onModifierEvent(event)
  }
  const onLeave = () => {
    lastMove = null
  }
  const onBlur = () => setHeld(false)
  const onContextMenu = (event: MouseEvent) => {
    const col = bufferColFromClientX(host, event.clientX)
    const row = bufferRowFromClientY(host, event.clientY)
    if (col == null || row == null) return
    const hit = terminalUrlsAt(term, row).find(({ range }) => inRange(range, col, row))
    if (!hit) return
    event.preventDefault()
    onMenu({ url: hit.url, x: event.clientX, y: event.clientY })
  }

  element.addEventListener('mousemove', onMove, { capture: true })
  element.addEventListener('mouseleave', onLeave)
  element.addEventListener('contextmenu', onContextMenu)
  window.addEventListener('keydown', onModifierEvent, { capture: true })
  window.addEventListener('keyup', onModifierEvent, { capture: true })
  window.addEventListener('blur', onBlur)
  return () => {
    element.removeEventListener('mousemove', onMove, { capture: true })
    element.removeEventListener('mouseleave', onLeave)
    element.removeEventListener('contextmenu', onContextMenu)
    window.removeEventListener('keydown', onModifierEvent, { capture: true })
    window.removeEventListener('keyup', onModifierEvent, { capture: true })
    window.removeEventListener('blur', onBlur)
  }
}
