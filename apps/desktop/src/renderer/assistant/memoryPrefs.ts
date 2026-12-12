import {
  MEMORY_AGENT_PREFS_DEFAULTS,
  isEpisodicRetention,
  type EpisodicRetention,
  type MemoryAgentPrefs,
  type MemoryCleanupThresholds,
  type MemoryHistoryEntry,
} from '../../shared/memory-prefs'

const PREFS_KEY = 'maru.memory.prefs.v1'
const HISTORY_KEY = 'maru.memory.history.v1'
const HISTORY_LIMIT = 200

type PrefsMap = Record<string, MemoryAgentPrefs>
type HistoryMap = Record<string, MemoryHistoryEntry[]>

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return fallback
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

function writeJson(key: string, value: unknown): void {
  localStorage.setItem(key, JSON.stringify(value))
}

function parseCleanup(raw: unknown): MemoryCleanupThresholds {
  if (typeof raw !== 'object' || raw === null) return MEMORY_AGENT_PREFS_DEFAULTS.cleanup
  const value = raw as Record<string, unknown>
  const numberOr = (field: keyof MemoryCleanupThresholds) =>
    typeof value[field] === 'number' && Number.isFinite(value[field])
      ? (value[field] as number)
      : MEMORY_AGENT_PREFS_DEFAULTS.cleanup[field]
  return {
    cacheMaxBytes: numberOr('cacheMaxBytes'),
    cacheUnusedDays: numberOr('cacheUnusedDays'),
    logsMaxBytes: numberOr('logsMaxBytes'),
    logsKeepDays: numberOr('logsKeepDays'),
    logsGzipAfterDays: numberOr('logsGzipAfterDays'),
    botWarnBytes: numberOr('botWarnBytes'),
  }
}

function parsePrefs(raw: unknown): MemoryAgentPrefs {
  if (typeof raw !== 'object' || raw === null) return { ...MEMORY_AGENT_PREFS_DEFAULTS }
  const value = raw as Record<string, unknown>
  const retention =
    typeof value.episodicRetention === 'string' && isEpisodicRetention(value.episodicRetention)
      ? value.episodicRetention
      : MEMORY_AGENT_PREFS_DEFAULTS.episodicRetention
  return { episodicRetention: retention, cleanup: parseCleanup(value.cleanup) }
}

export function loadMemoryPrefs(agentId: string): MemoryAgentPrefs {
  const map = readJson<PrefsMap>(PREFS_KEY, {})
  return parsePrefs(map[agentId])
}

function saveMemoryPrefs(agentId: string, prefs: MemoryAgentPrefs): MemoryAgentPrefs {
  const map = readJson<PrefsMap>(PREFS_KEY, {})
  const next = parsePrefs(prefs)
  map[agentId] = next
  writeJson(PREFS_KEY, map)
  return next
}

export function setEpisodicRetention(
  agentId: string,
  retention: EpisodicRetention,
): MemoryAgentPrefs {
  const current = loadMemoryPrefs(agentId)
  return saveMemoryPrefs(agentId, { ...current, episodicRetention: retention })
}

export function loadMemoryHistory(agentId: string): MemoryHistoryEntry[] {
  const map = readJson<HistoryMap>(HISTORY_KEY, {})
  const list = map[agentId]
  return Array.isArray(list) ? list : []
}

export function appendMemoryHistory(entry: MemoryHistoryEntry): MemoryHistoryEntry[] {
  const map = readJson<HistoryMap>(HISTORY_KEY, {})
  const existing = map[entry.agentId]
  const list = Array.isArray(existing) ? existing : []
  const next = [entry, ...list].slice(0, HISTORY_LIMIT)
  map[entry.agentId] = next
  writeJson(HISTORY_KEY, map)
  return next
}

export function removeMemoryHistoryEntry(agentId: string, id: string): MemoryHistoryEntry[] {
  const map = readJson<HistoryMap>(HISTORY_KEY, {})
  const existing = map[agentId]
  const list = Array.isArray(existing) ? existing : []
  const next = list.filter((entry) => entry.id !== id)
  map[agentId] = next
  writeJson(HISTORY_KEY, map)
  return next
}
