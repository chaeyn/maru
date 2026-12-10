import { describe, expect, it } from 'vitest'
import { CATALOG } from './catalog'
import type { Message } from './core'

const OLD_WORDS: Record<'en' | 'ko', RegExp> = {
  en: /\b(?:agents?|groups?)\b/i,
  ko: /(?<!서브|하위 )에이전트|그룹/,
}

const OTHER_SENSE = new Set([
  'artifacts.view.group',
  'connectors.google.step2',
  'models.subs.labelChatgpt',
  'models.subs.labelOther',
  'system.cleanup.title',
  'system.devices.hint.noKey',
  'system.move.agentCli',
  'system.move.signIns',
  'work.kind.cloudAgent',
  'work.kind.localAgent',
])

function texts(message: Message): string[] {
  return typeof message === 'string' ? [message] : [message.one, message.other]
}

describe('bot and team wording', () => {
  it('never says agent for a bot or group for a team in a user-facing message', () => {
    const found: string[] = []
    for (const language of ['en', 'ko'] as const) {
      for (const [key, message] of Object.entries(CATALOG[language])) {
        if (OTHER_SENSE.has(key)) continue
        for (const text of texts(message)) {
          if (OLD_WORDS[language].test(text)) found.push(`${language} ${key}: ${text}`)
        }
      }
    }
    expect(found).toEqual([])
  })

  it('only lists keys that exist and still need the exception', () => {
    const catalogs: Record<'en' | 'ko', Record<string, Message>> = CATALOG
    const stale = [...OTHER_SENSE].filter(
      (key) =>
        !(['en', 'ko'] as const).some((language) =>
          texts(catalogs[language][key] ?? '').some((text) => OLD_WORDS[language].test(text)),
        ),
    )
    expect(stale).toEqual([])
  })
})
