import type { Agent, MessageSearchInput } from '../../shared/assistant'

export const MIN_SEARCH_CHARS = 2

export type MessageSearchQuery = {
  readonly text: string
  readonly bot: string | null
  readonly from: string | null
  readonly to: string | null
}

const FILTER = /(?:^|\s)(bot|from|to):(\S*)/giu

export function parseMessageQuery(raw: string): MessageSearchQuery {
  const found: Record<string, string> = {}
  const text = raw
    .replace(FILTER, (_whole, key: string, value: string) => {
      found[key.toLowerCase()] = value
      return ' '
    })
    .replace(/\s+/gu, ' ')
    .trim()
  return { text, bot: found.bot ?? null, from: found.from ?? null, to: found.to ?? null }
}

function dayStart(value: string | null): number | undefined {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/u.test(value)) return undefined
  const [year, month, day] = value.split('-').map(Number)
  const date = new Date(year ?? 0, (month ?? 1) - 1, day)
  return Number.isNaN(date.getTime()) ? undefined : date.getTime()
}

export function messageSearchInput(
  query: MessageSearchQuery,
  agents: readonly Pick<Agent, 'id' | 'name'>[],
  displayName: (agent: Pick<Agent, 'id' | 'name'>) => string,
): MessageSearchInput | null {
  if ([...query.text].length < MIN_SEARCH_CHARS) return null
  let agentId: string | undefined
  if (query.bot) {
    const wanted = query.bot.toLowerCase()
    const agent = agents.find(
      (candidate) =>
        candidate.id.toLowerCase() === wanted ||
        displayName(candidate).toLowerCase().startsWith(wanted),
    )
    if (!agent) return null
    agentId = agent.id
  }
  const from = dayStart(query.from)
  const dayAfter = dayStart(query.to)
  const to = dayAfter === undefined ? undefined : dayAfter + 24 * 60 * 60 * 1000 - 1
  return {
    query: query.text,
    ...(agentId ? { agentId } : {}),
    ...(from === undefined ? {} : { from }),
    ...(to === undefined ? {} : { to }),
  }
}

export type SnippetPart = { readonly text: string; readonly marked: boolean }

export function snippetParts(snippet: string): SnippetPart[] {
  const parts: SnippetPart[] = []
  for (const piece of snippet.split(/(«[^»]*»)/u)) {
    if (piece === '') continue
    if (piece.startsWith('«') && piece.endsWith('»')) {
      parts.push({ text: piece.slice(1, -1), marked: true })
    } else {
      parts.push({ text: piece, marked: false })
    }
  }
  return parts
}
