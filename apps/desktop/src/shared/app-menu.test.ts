import { describe, expect, it } from 'vitest'
import { parseAppMenuAction } from './app-menu'

describe('parseAppMenuAction', () => {
  it('accepts new-tab and close-tab', () => {
    expect(parseAppMenuAction('new-tab')).toBe('new-tab')
    expect(parseAppMenuAction('close-tab')).toBe('close-tab')
    expect(parseAppMenuAction('reopen-closed-tab')).toBe('reopen-closed-tab')
    expect(parseAppMenuAction('settings')).toBe('settings')
    expect(parseAppMenuAction('sign-in-models')).toBe('sign-in-models')
    expect(parseAppMenuAction('sign-in-connectors')).toBe('sign-in-connectors')
    expect(parseAppMenuAction('feedback')).toBe('feedback')
    expect(parseAppMenuAction('get-started')).toBe('get-started')
    expect(parseAppMenuAction('shortcuts')).toBe('shortcuts')
    expect(parseAppMenuAction('whats-new')).toBe('whats-new')
  })

  it('rejects other values', () => {
    expect(parseAppMenuAction('split-right')).toBeNull()
    expect(parseAppMenuAction(null)).toBeNull()
    expect(parseAppMenuAction(1)).toBeNull()
  })
})
