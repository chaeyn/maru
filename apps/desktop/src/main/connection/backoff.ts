const BACKOFF_MIN_MS = 1_000
const BACKOFF_MAX_MS = 30_000

export function backoffDelay(attempt: number, random: () => number): number {
  const base = Math.min(BACKOFF_MAX_MS, BACKOFF_MIN_MS * 2 ** attempt)
  return Math.round(Math.min(BACKOFF_MAX_MS, base * (1 + random() / 2)))
}
