import { describe, expect, it } from 'vitest'
import { CATALOG } from './i18n/catalog'
import { STARTER_NEEDS, STARTER_TASKS } from './starter-tasks'

describe('starter tasks', () => {
  it('has what the bot needs and four tasks in English and Korean', () => {
    expect(STARTER_TASKS).toHaveLength(4)
    for (const language of ['en', 'ko'] as const) {
      for (const key of [STARTER_NEEDS, ...STARTER_TASKS]) {
        expect(CATALOG[language][key], `${language} ${key}`).toBeTruthy()
      }
    }
  })
})
