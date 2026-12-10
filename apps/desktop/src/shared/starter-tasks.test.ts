import { describe, expect, it } from 'vitest'
import { CATALOG } from './i18n/catalog'
import { DEFAULT_STARTER_TEMPLATE, STARTER_TEMPLATES, starterForRole } from './starter-tasks'

describe('starter tasks', () => {
  it('covers the server templates by id and role', () => {
    expect(STARTER_TEMPLATES.map(({ id, role }) => ({ id, role }))).toEqual([
      { id: 'assistant', role: 'Personal assistant' },
      { id: 'coder', role: 'Coding lead' },
      { id: 'researcher', role: 'Research' },
      { id: 'briefer', role: 'Briefings' },
      { id: 'writer', role: 'Writing' },
    ])
    expect(STARTER_TEMPLATES.some((row) => row.id === DEFAULT_STARTER_TEMPLATE)).toBe(true)
  })

  it('has a name, a need, and four tasks in English and Korean', () => {
    for (const language of ['en', 'ko'] as const) {
      for (const row of STARTER_TEMPLATES) {
        const keys = [row.name, row.needs, ...row.tasks]
        expect(row.tasks).toHaveLength(4)
        for (const key of keys) expect(CATALOG[language][key], `${language} ${key}`).toBeTruthy()
      }
    }
  })

  it('finds the template by the role a template bot is created with', () => {
    expect(starterForRole('Coding lead')?.id).toBe('coder')
    expect(starterForRole('Something else')).toBeNull()
    expect(starterForRole(null)).toBeNull()
  })
})
