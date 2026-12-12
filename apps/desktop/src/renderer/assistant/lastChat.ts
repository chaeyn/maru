import { mainSessionKey, type AssistantIndex } from '../../shared/assistant'
import type { BotTeam } from '../../shared/teamModel'

export const LAST_CHAT_KEY = 'maru.last-chat'

export type LastChat = {
  dataId: string | null
  target:
    { kind: 'agent'; agentId: string; sessionKey: string } | { kind: 'group'; groupId: string }
}

export type LastChatStore = {
  read(): LastChat | null
  write(chat: LastChat): void
}

type LastChatSelect =
  | { type: 'select-agent'; agentId: string }
  | { type: 'select-session'; sessionKey: string }
  | { type: 'select-group'; groupId: string; coordinatorId: string; sessionKey: string }

function isLastChat(value: unknown): value is LastChat {
  if (typeof value !== 'object' || value === null) return false
  const { dataId, target } = value as Record<string, unknown>
  if (dataId !== null && typeof dataId !== 'string') return false
  if (typeof target !== 'object' || target === null) return false
  const fields = target as Record<string, unknown>
  if (fields.kind === 'agent') {
    return typeof fields.agentId === 'string' && typeof fields.sessionKey === 'string'
  }
  return fields.kind === 'group' && typeof fields.groupId === 'string'
}

export function createLastChatStore(storage: Storage | null): LastChatStore {
  let written: string | null = null
  return {
    read() {
      try {
        const raw = storage?.getItem(LAST_CHAT_KEY)
        if (!raw) return null
        const parsed: unknown = JSON.parse(raw)
        return isLastChat(parsed) ? parsed : null
      } catch {
        return null
      }
    },
    write(chat) {
      const raw = JSON.stringify(chat)
      if (raw === written) return
      written = raw
      try {
        storage?.setItem(LAST_CHAT_KEY, raw)
      } catch {} // oxlint-disable-line no-empty
    },
  }
}

export function windowLastChatStore(): LastChatStore {
  try {
    return createLastChatStore(window.localStorage)
  } catch {
    return createLastChatStore(null)
  }
}

export function restoreReadiness(index: AssistantIndex): 'wait' | 'ready' | 'skip' {
  const server = index.server
  if (server?.kind === 'refused' || server?.kind === 'moved') return 'skip'
  if (server && server.kind !== 'connected' && server.kind !== 'off') return 'wait'
  return index.agents.length > 0 ? 'ready' : 'wait'
}

export function lastChatSelect(
  chat: LastChat,
  index: AssistantIndex,
  groups: readonly BotTeam[],
): LastChatSelect | null {
  if (chat.dataId !== (index.serverDataId ?? null)) return null
  const hasAgent = (id: string) => index.agents.some((agent) => agent.id === id)
  const target = chat.target
  if (target.kind === 'group') {
    const group = groups.find((candidate) => candidate.id === target.groupId)
    if (!group || !hasAgent(group.coordinatorId)) return null
    return {
      type: 'select-group',
      groupId: group.id,
      coordinatorId: group.coordinatorId,
      sessionKey: group.sessionKey,
    }
  }
  if (!hasAgent(target.agentId)) return null
  if (target.sessionKey === mainSessionKey(target.agentId)) {
    return { type: 'select-agent', agentId: target.agentId }
  }
  const session = index.sessions.find((candidate) => candidate.key === target.sessionKey)
  if (session?.agentId !== target.agentId) return null
  return { type: 'select-session', sessionKey: target.sessionKey }
}
