import { CATCH_UP_AWAY_MINUTES } from '@chaeyn/maru-protocol'

const MINUTE = 60_000
const AWAY_MS = CATCH_UP_AWAY_MINUTES * MINUTE
const SAVE_EVERY_MS = 30_000
const STORE_KEY = 'maru.lastActiveAt'
const ACTIVITY = ['keydown', 'pointerdown', 'pointermove', 'wheel', 'focus'] as const

export type AwayClock = {
  active(): void
  awayMinutes(): number
}

export function createAwayClock({
  now,
  load,
  save,
}: {
  now(): number
  load(): number | null
  save(at: number): void
}): AwayClock {
  let last = load()
  let savedAt = Number.NEGATIVE_INFINITY
  let away: { minutes: number; at: number } | null = null
  return {
    active() {
      const at = now()
      if (last !== null && at - last >= AWAY_MS)
        away = { minutes: Math.floor((at - last) / MINUTE), at }
      last = at
      if (at - savedAt < SAVE_EVERY_MS) return
      savedAt = at
      save(at)
    },
    awayMinutes() {
      return away !== null && now() - away.at < AWAY_MS ? away.minutes : 0
    },
  }
}

let shared: AwayClock | null = null

export function awayClock(): AwayClock {
  if (shared) return shared
  const clock = createAwayClock({
    now: () => Date.now(),
    load: () => {
      try {
        const value = Number(window.localStorage.getItem(STORE_KEY))
        return Number.isFinite(value) && value > 0 ? value : null
      } catch {
        return null
      }
    },
    save: (at) => {
      try {
        window.localStorage.setItem(STORE_KEY, String(at))
      } catch {
        return
      }
    },
  })
  clock.active()
  for (const type of ACTIVITY)
    window.addEventListener(
      type,
      () => {
        if (type === 'focus' || document.hasFocus()) clock.active()
      },
      { passive: true },
    )
  shared = clock
  return clock
}
