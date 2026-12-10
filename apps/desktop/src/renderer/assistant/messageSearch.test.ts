import { describe, expect, it } from 'vitest'
import { messageSearchInput, parseMessageQuery, snippetParts } from './messageSearch'

const agents = [
  { id: 'bot-1', name: 'Atlas' },
  { id: 'bot-2', name: 'Birch' },
]
const name = (agent: { name: string }) => agent.name

describe('parseMessageQuery', () => {
  it('splits the filters from the words', () => {
    expect(parseMessageQuery('launch budget bot:atl from:2026-11-01 to:2026-11-30')).toEqual({
      text: 'launch budget',
      bot: 'atl',
      from: '2026-11-01',
      to: '2026-11-30',
    })
  })

  it('keeps a word that only contains a filter name', () => {
    expect(parseMessageQuery('robot:arm').text).toBe('robot:arm')
    expect(parseMessageQuery('plain words')).toEqual({
      text: 'plain words',
      bot: null,
      from: null,
      to: null,
    })
  })
})

describe('messageSearchInput', () => {
  it('waits for two characters', () => {
    expect(messageSearchInput(parseMessageQuery('a'), agents, name)).toBeNull()
    expect(messageSearchInput(parseMessageQuery('예산'), agents, name)).toEqual({ query: '예산' })
  })

  it('maps the bot name to an id and the days to a local range', () => {
    const input = messageSearchInput(
      parseMessageQuery('budget bot:bir from:2026-11-01 to:2026-11-02'),
      agents,
      name,
    )
    expect(input?.agentId).toBe('bot-2')
    expect(input?.from).toBe(new Date(2026, 10, 1).getTime())
    expect(input?.to).toBe(new Date(2026, 10, 3).getTime() - 1)
  })

  it('finds nothing for a bot that does not exist and ignores a bad day', () => {
    expect(messageSearchInput(parseMessageQuery('budget bot:zzz'), agents, name)).toBeNull()
    expect(messageSearchInput(parseMessageQuery('budget from:soon'), agents, name)).toEqual({
      query: 'budget',
    })
  })
})

describe('snippetParts', () => {
  it('marks the matched words', () => {
    expect(snippetParts('the «plan» is «set»')).toEqual([
      { text: 'the ', marked: false },
      { text: 'plan', marked: true },
      { text: ' is ', marked: false },
      { text: 'set', marked: true },
    ])
  })
})
