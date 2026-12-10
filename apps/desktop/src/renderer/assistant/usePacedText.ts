import { useEffect, useState } from 'react'
import { streamGapMs } from '../../shared/stream-pace'

export const REVEAL_CHARS_PER_SECOND = 90
export const REVEAL_CATCH_UP_MS = 300

export function nextShown(shown: number, text: string, elapsedMs: number): number {
  const behind = text.length - shown
  if (behind <= 0) return text.length
  const perMs = Math.max(REVEAL_CHARS_PER_SECOND / 1000, behind / REVEAL_CATCH_UP_MS)
  const reach = Math.min(text.length, shown + Math.max(1, Math.round(perMs * elapsedMs)))
  const space = text.slice(reach).search(/\s/)
  return space === -1 ? text.length : reach + space
}

function reducedMotion(): boolean {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
}

export function usePacedText(text: string): string {
  const [paced, setPaced] = useState({ text, shown: text.length })
  let current = paced
  if (paced.text !== text) {
    current = { text, shown: text.startsWith(paced.text.slice(0, paced.shown)) ? paced.shown : 0 }
    setPaced(current)
  }
  const instant = reducedMotion()
  const behind = !instant && current.shown < text.length
  const gap = streamGapMs(text.length)
  useEffect(() => {
    if (!behind) return
    const timer = setTimeout(() => {
      setPaced((state) => ({ ...state, shown: nextShown(state.shown, state.text, gap) }))
    }, gap)
    return () => clearTimeout(timer)
  }, [behind, current.shown, gap])
  return instant ? text : text.slice(0, current.shown)
}
