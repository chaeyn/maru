const WORDS = /[_-]+/g

function capitalize(value: string): string {
  const words = value.replace(WORDS, ' ').trim()
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : words
}

export interface ToolParts {
  readonly service: string
  readonly account: string | null
  readonly action: string
}

export function parseToolId(raw: string): ToolParts | null {
  const text = raw.trim()
  const mcp = /^mcp__([^_][^\s]*?)__(\S+)$/i.exec(text)
  if (mcp) return { service: mcp[1] ?? '', account: null, action: mcp[2] ?? '' }
  const slash = /^([\w-]+)\/([\w.-]+)\s+(\w[\w-]*)$/.exec(text)
  if (slash) return { service: slash[1] ?? '', account: slash[2] ?? null, action: slash[3] ?? '' }
  const plain = /^([\w-]+)\s+(\w+_[\w-]+)$/.exec(text)
  if (plain) return { service: plain[1] ?? '', account: null, action: plain[2] ?? '' }
  return null
}

export function toolDisplayName(raw: string): string {
  const parts = parseToolId(raw)
  if (!parts) return raw
  const service = capitalize(parts.service)
  const account = parts.account ? ` (${parts.account})` : ''
  const action = parts.action.replace(WORDS, ' ').trim().toLowerCase()
  return `${service}${account}: ${action}`
}
