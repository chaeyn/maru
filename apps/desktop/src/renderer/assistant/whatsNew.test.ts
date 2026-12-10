/** @vitest-environment jsdom */
import { afterEach, describe, expect, it } from 'vitest'
import { decideWhatsNew, readSeenVersion, WHATS_NEW_SEEN_KEY, writeSeenVersion } from './whatsNew'

describe('decideWhatsNew', () => {
  it('records the version on a first run without showing notes', () => {
    expect(decideWhatsNew({ current: '0.2.0', seen: null, notes: 'New.' })).toBe('record')
  })

  it('shows the notes once after an update', () => {
    expect(decideWhatsNew({ current: '0.2.0', seen: '0.1.0', notes: 'New.' })).toBe('show')
    expect(decideWhatsNew({ current: '0.2.0', seen: '0.2.0', notes: 'New.' })).toBe('none')
  })

  it('waits when an update has no notes yet', () => {
    expect(decideWhatsNew({ current: '0.2.0', seen: '0.1.0', notes: '' })).toBe('none')
  })

  it('does nothing before the version is known', () => {
    expect(decideWhatsNew({ current: '', seen: null, notes: 'New.' })).toBe('none')
  })
})

describe('seen version storage', () => {
  afterEach(() => window.localStorage.clear())

  it('round-trips the seen version', () => {
    expect(readSeenVersion()).toBeNull()
    writeSeenVersion('0.2.0')
    expect(window.localStorage.getItem(WHATS_NEW_SEEN_KEY)).toBe('0.2.0')
    expect(readSeenVersion()).toBe('0.2.0')
  })
})
