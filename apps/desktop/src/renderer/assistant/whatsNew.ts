import { useEffect, useState } from 'react'

export const WHATS_NEW_SEEN_KEY = 'maru.whatsNew.seenVersion'

export type WhatsNewDecision = 'record' | 'show' | 'none'

export function decideWhatsNew(input: {
  readonly current: string
  readonly seen: string | null
  readonly notes: string
}): WhatsNewDecision {
  if (input.current === '' || input.seen === input.current) return 'none'
  if (input.seen === null) return 'record'
  return input.notes === '' ? 'none' : 'show'
}

export function readSeenVersion(): string | null {
  try {
    return window.localStorage.getItem(WHATS_NEW_SEEN_KEY)
  } catch {
    return null
  }
}

export function writeSeenVersion(version: string): void {
  try {
    window.localStorage.setItem(WHATS_NEW_SEEN_KEY, version)
  } catch {
    return
  }
}

export type ReleaseNotes = { readonly version: string; readonly text: string }

export function useReleaseNotes(): ReleaseNotes | null {
  const [notes, setNotes] = useState<ReleaseNotes | null>(null)
  useEffect(() => {
    const api = window.maru?.updater
    if (!api) return
    let live = true
    const apply = (snapshot: { currentVersion: string; releaseNotes: string }) => {
      if (live) setNotes({ version: snapshot.currentVersion, text: snapshot.releaseNotes })
    }
    void api.get().then(apply, () => undefined)
    const stop = api.onChange(apply)
    return () => {
      live = false
      stop()
    }
  }, [])
  return notes
}
