const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const SESSION_KEY = /^agent:[^:\s]+:\S+$/

export const ANOTHER_BOT = 'another bot'

function isUuid(value: string): boolean {
  return UUID.test(value.trim())
}

function isSessionKey(value: string): boolean {
  return SESSION_KEY.test(value.trim())
}

export function isHumanSlug(value: string): boolean {
  const trimmed = value.trim()
  if (trimmed.length === 0 || trimmed.length > 64) return false
  if (isUuid(trimmed) || trimmed.includes(':')) return false
  return /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(trimmed)
}

export function readableBotName(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (trimmed.length === 0 || isUuid(trimmed) || isSessionKey(trimmed)) return null
  return trimmed
}

export function botDisplayName(...candidates: Array<string | null | undefined>): string {
  for (const candidate of candidates) {
    const name = readableBotName(candidate)
    if (name) return name
  }
  return ANOTHER_BOT
}
