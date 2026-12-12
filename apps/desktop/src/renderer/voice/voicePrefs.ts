import { useSyncExternalStore } from 'react'

const READ_REPLIES_STORAGE_KEY = 'maru.voice.read-replies-aloud'

function load(): boolean {
  try {
    return window.localStorage.getItem(READ_REPLIES_STORAGE_KEY) === '1'
  } catch {
    return false
  }
}

function save(enabled: boolean): void {
  try {
    if (enabled) window.localStorage.setItem(READ_REPLIES_STORAGE_KEY, '1')
    else window.localStorage.removeItem(READ_REPLIES_STORAGE_KEY)
  } catch {} // oxlint-disable-line no-empty
}

let current: boolean | null = null
const listeners = new Set<() => void>()
let listening = false

function ensureStorageListener(): void {
  if (listening || typeof window === 'undefined') return
  listening = true
  window.addEventListener('storage', (event) => {
    if (event.key !== READ_REPLIES_STORAGE_KEY) return
    current = load()
    for (const listener of listeners) listener()
  })
}

export const readRepliesAloudStore = {
  get(): boolean {
    current ??= load()
    return current
  },
  set(enabled: boolean): void {
    current = enabled
    save(enabled)
    for (const listener of listeners) listener()
  },
  subscribe(listener: () => void): () => void {
    ensureStorageListener()
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  },
  reset(): void {
    current = null
  },
}

export function useReadRepliesAloud(): boolean {
  return useSyncExternalStore(
    readRepliesAloudStore.subscribe,
    readRepliesAloudStore.get,
    readRepliesAloudStore.get,
  )
}
