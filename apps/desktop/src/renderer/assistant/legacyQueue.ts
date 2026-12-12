import { useEffect } from 'react'
import type { AssistantStore } from './store'

const LEGACY_KEY = 'maru.messageQueue'

type LegacyQueue = { sessionKey: string; texts: string[] }

function parseLegacy(raw: string | null): LegacyQueue[] {
  if (!raw) return []
  try {
    const value: unknown = JSON.parse(raw)
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return []
    return Object.entries(value as Record<string, unknown>).flatMap(([sessionKey, items]) => {
      if (!Array.isArray(items)) return []
      const texts = items.flatMap((item: unknown) => {
        if (typeof item !== 'object' || item === null) return []
        const { text } = item as Record<string, unknown>
        return typeof text === 'string' && text.trim() ? [text.trim()] : []
      })
      return texts.length ? [{ sessionKey, texts }] : []
    })
  } catch {
    return []
  }
}

export function takeLegacyQueue(): LegacyQueue[] {
  try {
    const raw = window.localStorage.getItem(LEGACY_KEY)
    if (raw === null) return []
    window.localStorage.removeItem(LEGACY_KEY)
    return parseLegacy(raw)
  } catch {
    return []
  }
}

export async function flushLegacyQueue(
  store: AssistantStore,
  take: () => LegacyQueue[] = takeLegacyQueue,
): Promise<void> {
  for (const { sessionKey, texts } of take()) {
    for (const text of texts) await store.send(text, [], sessionKey, { keepCompose: true })
  }
}

export function useLegacyQueueFlush(store: AssistantStore, connected: boolean): void {
  useEffect(() => {
    if (!connected) return
    let done = false
    const check = () => {
      if (done || !store.getState().synced) return
      done = true
      off()
      void flushLegacyQueue(store)
    }
    const off = store.subscribe(check)
    check()
    return () => {
      done = true
      off()
    }
  }, [store, connected])
}
