import { touchScrollsAway, wheelScrollsAway } from './stickToBottom'

export type ProgrammaticScroll = {
  ignore: boolean
  generation: number
  animatingToBottom: boolean
}

export function createProgrammaticScroll(): ProgrammaticScroll {
  return { ignore: false, generation: 0, animatingToBottom: false }
}

export function cancelProgrammaticScroll(programmatic: ProgrammaticScroll): void {
  programmatic.generation += 1
  programmatic.ignore = false
  programmatic.animatingToBottom = false
}

const AWAY_KEYS = new Set(['ArrowUp', 'PageUp', 'Home'])
const SCROLL_KEYS = new Set(['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End'])

function keyScrollsAway(key: string): boolean {
  return AWAY_KEYS.has(key)
}

function keyClaimsScroll(key: string): boolean {
  return SCROLL_KEYS.has(key)
}

type ScrollIntent = { cancel: true; away: boolean }

export function keyboardScrollIntent(key: string, modified: boolean): ScrollIntent | null {
  if (modified || !keyClaimsScroll(key)) return null
  return { cancel: true, away: keyScrollsAway(key) }
}

export function wheelScrollIntent(deltaY: number, zooming: boolean): ScrollIntent | null {
  if (zooming || deltaY === 0) return null
  return { cancel: true, away: wheelScrollsAway(deltaY) }
}

export function touchScrollIntent(deltaY: number | null): ScrollIntent | null {
  if (deltaY === null || deltaY === 0) return null
  return { cancel: true, away: touchScrollsAway(deltaY) }
}

export type ScrollbarBox = {
  offsetWidth: number
  clientWidth: number
  offsetHeight: number
  clientHeight: number
  getBoundingClientRect(): Pick<DOMRect, 'right' | 'bottom' | 'width' | 'height'>
}

export function pointerOnScrollbar(
  element: ScrollbarBox,
  clientX: number,
  clientY: number,
): boolean {
  const barX = element.offsetWidth - element.clientWidth
  const barY = element.offsetHeight - element.clientHeight
  if (barX <= 1 && barY <= 1) return false
  const rect = element.getBoundingClientRect()
  if (rect.width <= 0 || rect.height <= 0) return false
  const onVertical = barX > 1 && clientX >= rect.right - barX && clientX <= rect.right + 1
  const onHorizontal = barY > 1 && clientY >= rect.bottom - barY && clientY <= rect.bottom + 1
  return onVertical || onHorizontal
}
