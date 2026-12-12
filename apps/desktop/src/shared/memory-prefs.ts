import { formatDateTime, type MessageKey } from './i18n'

export type EpisodicRetention = 'never' | '30' | '90'

export type MemoryCleanupThresholds = {
  readonly cacheMaxBytes: number
  readonly cacheUnusedDays: number
  readonly logsMaxBytes: number
  readonly logsKeepDays: number
  readonly logsGzipAfterDays: number
  readonly botWarnBytes: number
}

export type MemoryAgentPrefs = {
  readonly episodicRetention: EpisodicRetention
  readonly cleanup: MemoryCleanupThresholds
}

export type MemoryHistoryEntry = {
  readonly id: string
  readonly at: number
  readonly agentId: string
  readonly name: string
  readonly type: string
  readonly action: 'save' | 'clear' | 'migrate' | 'undo'
  readonly source: 'user' | 'system'
  readonly previousContent?: string
  readonly previousHash?: string | null
}

const MEMORY_CLEANUP_DEFAULTS: MemoryCleanupThresholds = {
  cacheMaxBytes: 500 * 1024 * 1024,
  cacheUnusedDays: 7,
  logsMaxBytes: 200 * 1024 * 1024,
  logsKeepDays: 14,
  logsGzipAfterDays: 2,
  botWarnBytes: 2 * 1024 * 1024 * 1024,
}

export const MEMORY_AGENT_PREFS_DEFAULTS: MemoryAgentPrefs = {
  episodicRetention: 'never',
  cleanup: MEMORY_CLEANUP_DEFAULTS,
}

export const MEMORY_TYPE_TABS = [
  { id: 'profile', label: 'memory.tab.profile' },
  { id: 'facts', label: 'memory.tab.facts' },
  { id: 'episodic', label: 'memory.tab.episodic' },
  { id: 'site', label: 'memory.tab.site' },
  { id: 'work', label: 'memory.tab.work' },
  { id: 'artifacts-code', label: 'memory.tab.artifactsCode' },
  { id: 'artifacts-logs', label: 'memory.tab.artifactsLogs' },
  { id: 'artifacts-cache', label: 'memory.tab.artifactsCache' },
  { id: 'history', label: 'memory.tab.history' },
] as const satisfies readonly { id: string; label: MessageKey }[]

export type MemorySettingsTab = (typeof MEMORY_TYPE_TABS)[number]['id']

export function isEpisodicRetention(value: string): value is EpisodicRetention {
  return value === 'never' || value === '30' || value === '90'
}

export function formatBytes(bytes: number | null | undefined): string {
  if (bytes == null || !Number.isFinite(bytes) || bytes < 0) return '—'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`
}

export function formatUpdatedAt(ms: number | null | undefined): string {
  if (ms == null || !Number.isFinite(ms)) return '—'
  try {
    return formatDateTime(ms, {
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      second: '2-digit',
    })
  } catch {
    return '—'
  }
}
