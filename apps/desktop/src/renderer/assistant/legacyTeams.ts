import { useEffect } from 'react'
import { isBotTeam, type BotTeam } from '../../shared/teamModel'
import type { AssistantStore } from './store'

export const LEGACY_TEAMS_KEY = 'maru.bot-groups'

export function readLegacyTeams(): BotTeam[] {
  try {
    const raw = window.localStorage.getItem(LEGACY_TEAMS_KEY)
    if (raw === null || raw === '') return []
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.filter(isBotTeam) : []
  } catch {
    return []
  }
}

function dropLegacyTeams(): void {
  try {
    window.localStorage.removeItem(LEGACY_TEAMS_KEY)
  } catch {} // oxlint-disable-line no-empty
}

export async function migrateLegacyTeams(
  store: AssistantStore,
  read: () => BotTeam[] = readLegacyTeams,
  drop: () => void = dropLegacyTeams,
): Promise<void> {
  const stored = read()
  if (stored.length === 0) {
    drop()
    return
  }
  const known = new Set((store.getState().index.serverTeams ?? []).map((team) => team.id))
  let moved = true
  for (const group of stored) {
    if (known.has(group.id)) continue
    const result = await store.createTeam({
      id: group.id,
      name: group.name,
      coordinatorId: group.coordinatorId,
      memberIds: [...group.memberIds],
    })
    if (!result.ok) moved = false
  }
  if (moved) drop()
}

export function useLegacyTeamsMigration(store: AssistantStore, connected: boolean): void {
  useEffect(() => {
    if (!connected) return
    let done = false
    const check = () => {
      if (done || !store.getState().synced) return
      done = true
      off()
      void migrateLegacyTeams(store)
    }
    const off = store.subscribe(check)
    check()
    return () => {
      done = true
      off()
    }
  }, [store, connected])
}
