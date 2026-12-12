import { useEffect, useMemo, useState } from 'react'
import type { WorkersSnapshot } from '../../shared/jobs'
import { useAssistant } from './context'
import { usePageVisible } from './pageVisible'

const MAX_CACHED = 50

const lastSnapshots = new Map<string, WorkersSnapshot>()

type JobsTeamScope = {
  readonly teamId: string
  readonly memberIds: readonly string[]
}

function cacheKey(agentId: string, sessionKey: string | null, teamId: string | null): string {
  return `${agentId}\u0000${sessionKey ?? ''}\u0000${teamId ?? ''}`
}

function remember(snapshot: WorkersSnapshot): void {
  const key = cacheKey(snapshot.agentId, snapshot.sessionKey, snapshot.teamId ?? null)
  lastSnapshots.delete(key)
  lastSnapshots.set(key, snapshot)
  while (lastSnapshots.size > MAX_CACHED) {
    const oldest = lastSnapshots.keys().next().value
    if (oldest === undefined) break
    lastSnapshots.delete(oldest)
  }
}

export function resetJobsCache(): void {
  lastSnapshots.clear()
}

export function useJobs(
  agentId: string | null,
  sessionKey: string | null,
  team?: JobsTeamScope | null,
): WorkersSnapshot | null {
  const { workers: api } = useAssistant()
  const teamId = team?.teamId ?? null
  const memberKey = team ? team.memberIds.join('\u0000') : ''
  const [snapshot, setSnapshot] = useState<WorkersSnapshot | null>(() =>
    agentId ? (lastSnapshots.get(cacheKey(agentId, sessionKey, teamId)) ?? null) : null,
  )
  const visible = usePageVisible()

  useEffect(() => {
    if (!api || !agentId || !visible) return
    const memberIds = memberKey ? memberKey.split('\u0000') : undefined
    const input = {
      agentId,
      ...(sessionKey ? { sessionKey } : {}),
      ...(teamId ? { teamId } : {}),
      ...(teamId && memberIds ? { memberIds } : {}),
    }
    let current = true
    const stop = api.watch(input, (next) => {
      remember(next)
      if (current) setSnapshot(next)
    })
    return () => {
      current = false
      stop()
    }
  }, [api, agentId, sessionKey, teamId, memberKey, visible])

  return useMemo(() => {
    if (!api || !agentId) return null
    return snapshot?.agentId === agentId &&
      snapshot.sessionKey === sessionKey &&
      (snapshot.teamId ?? null) === teamId
      ? snapshot
      : (lastSnapshots.get(cacheKey(agentId, sessionKey, teamId)) ?? null)
  }, [api, agentId, sessionKey, teamId, snapshot])
}
