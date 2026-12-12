import type { RunsListing, SessionKey, SessionRef } from '../../shared/runs'

type RestoreSessionStatus =
  | { readonly kind: 'waiting' }
  | { readonly kind: 'ready' }
  | {
      readonly kind: 'reconnecting'
      readonly label: string
      readonly problem: string
    }
  | { readonly kind: 'ended' }
  | { readonly kind: 'unavailable' }

export function restoreSessionStatus(
  listing: RunsListing | null,
  sessionKey: SessionKey,
  sessionRef: SessionRef,
  opening = false,
): RestoreSessionStatus {
  if (!listing || opening) return { kind: 'waiting' }

  const location = listing.locations.find((entry) => entry.id === sessionRef.location)
  if (location?.problem) {
    return {
      kind: 'reconnecting',
      label: location.label,
      problem: location.problem,
    }
  }

  const present =
    sessionRef.kind === 'term'
      ? listing.terminals.some((terminal) => terminal.key === sessionKey)
      : listing.runs.some((run) => run.key === sessionKey)
  if (present) return { kind: 'ready' }
  if (sessionRef.kind === 'term' && location?.terminalsUnread) return { kind: 'waiting' }

  return sessionRef.kind === 'term' ? { kind: 'ended' } : { kind: 'unavailable' }
}
