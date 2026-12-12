import type { BotTeam } from '../../shared/teamModel'

type Listener = () => void

const listeners = new Set<Listener>()
let seeded: BotTeam[] = []
let teams: BotTeam[] = []
let listed: BotTeam[] | null = null
let pending: ReadonlySet<string> = new Set()

function emit(): void {
  listed = null
  for (const listener of listeners) listener()
}

export function loadBotTeams(): BotTeam[] {
  if (listed === null) {
    const own = seeded
    listed =
      teams.length === 0
        ? own
        : [
            ...own.filter((group) => !teams.some((team) => team.sessionKey === group.sessionKey)),
            ...teams,
          ]
  }
  return listed
}

export function followServerTeams(next: readonly BotTeam[]): void {
  if (JSON.stringify(next) === JSON.stringify(teams)) return
  teams = [...next]
  emit()
}

export function seedBotTeams(groups: readonly BotTeam[]): void {
  seeded = groups.filter((group) => !group.backend)
  emit()
}

export function getBotTeam(id: string): BotTeam | undefined {
  return loadBotTeams().find((group) => group.id === id)
}

export function getBotTeamBySessionKey(sessionKey: string): BotTeam | undefined {
  return loadBotTeams().find((group) => group.sessionKey === sessionKey)
}

export function loadPendingBotTeams(): ReadonlySet<string> {
  return pending
}

export function subscribeBotTeams(listener: Listener): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function resetBotTeamsCache(): void {
  seeded = []
  teams = []
  listed = null
  pending = new Set()
}
