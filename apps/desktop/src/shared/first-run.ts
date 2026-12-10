import { IMPORT_SOURCES, type ImportSourceId } from './import'

export const FIRST_RUN_CHANNELS = { detect: 'first-run:detect' } as const

export const LOCAL_MODEL_HOSTS = [
  { id: 'ollama', label: 'Ollama', port: 11434 },
  { id: 'lm-studio', label: 'LM Studio', port: 1234 },
] as const

export type LocalModelHostId = (typeof LOCAL_MODEL_HOSTS)[number]['id']

export interface LocalModelHost {
  readonly id: LocalModelHostId
  readonly label: string
  readonly baseUrl: string
  readonly model: string
}

export interface FirstRunDetection {
  readonly localModels: readonly LocalModelHost[]
  readonly agents: readonly ImportSourceId[]
}

export interface FirstRunApi {
  detect(): Promise<FirstRunDetection>
}

export const NO_FIRST_RUN_DETECTION: FirstRunDetection = { localModels: [], agents: [] }

export const LOCAL_MODEL_KEY = 'local'

export function localModelBaseUrl(port: number): string {
  return `http://127.0.0.1:${String(port)}/v1`
}

export function localModelAccountId(id: LocalModelHostId): string {
  return `local-${id}`
}

export function firstModelId(body: unknown): string | null {
  if (typeof body !== 'object' || body === null) return null
  const data = (body as { data?: unknown }).data
  if (!Array.isArray(data)) return null
  for (const entry of data) {
    if (typeof entry !== 'object' || entry === null) continue
    const id = (entry as { id?: unknown }).id
    if (typeof id === 'string' && id.trim() !== '') return id.trim()
  }
  return null
}

export function parseFirstRunDetection(value: unknown): FirstRunDetection {
  if (typeof value !== 'object' || value === null) return NO_FIRST_RUN_DETECTION
  const record = value as Record<string, unknown>
  const localModels: LocalModelHost[] = []
  if (Array.isArray(record.localModels)) {
    for (const entry of record.localModels) {
      if (typeof entry !== 'object' || entry === null) continue
      const host = LOCAL_MODEL_HOSTS.find((item) => item.id === (entry as { id?: unknown }).id)
      const model = (entry as { model?: unknown }).model
      if (host === undefined || typeof model !== 'string' || model === '') continue
      localModels.push({
        id: host.id,
        label: host.label,
        baseUrl: localModelBaseUrl(host.port),
        model,
      })
    }
  }
  const agents = Array.isArray(record.agents)
    ? IMPORT_SOURCES.filter((source) => (record.agents as unknown[]).includes(source))
    : []
  return { localModels, agents }
}

export const AGENT_LABELS: Record<ImportSourceId, string> = {
  'claude-code': 'Claude Code',
  codex: 'Codex',
  'grok-bot': 'Grok Bot',
}
