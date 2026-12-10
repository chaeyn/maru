import { describe, expect, it } from 'vitest'
import { decideFeed, notesForVersion, parseSupportManifest, readSupportManifest } from './feed'

const manifest = (latest: string, minSupported: string, text = 'Ship it.') =>
  parseSupportManifest({ latest, minSupported, notes: text })

describe('decideFeed', () => {
  it('forces the update when the running version is below the floor', () => {
    expect(decideFeed('0.1.0', manifest('0.1.2', '0.1.1', 'Required.'))).toEqual({
      kind: 'forced',
      latest: '0.1.2',
      text: 'Required.',
    })
  })

  it('offers an optional update between the floor and latest', () => {
    expect(decideFeed('0.1.0', manifest('0.1.1', '0.1.0', 'Ready.'))).toEqual({
      kind: 'optional',
      latest: '0.1.1',
      text: 'Ready.',
    })
  })

  it('offers a stable release to a Beta of the same version without forcing it', () => {
    expect(decideFeed('0.1.0-beta.7', manifest('0.1.0', '0.1.0-beta.1', 'Stable.'))).toEqual({
      kind: 'optional',
      latest: '0.1.0',
      text: 'Stable.',
    })
  })

  it('stays hidden when the running version is current', () => {
    expect(decideFeed('0.1.2', manifest('0.1.2', '0.1.0'))).toEqual({ kind: 'hidden' })
  })

  it('stays hidden when the floor is above latest or the file is unusable', () => {
    expect(decideFeed('0.1.0', manifest('0.1.1', '0.1.2'))).toEqual({ kind: 'hidden' })
    expect(decideFeed('0.1.0', null)).toEqual({ kind: 'hidden' })
    expect(parseSupportManifest({ latest: 'soon' })).toBeNull()
    expect(decideFeed('nope', manifest('0.1.1', '0.1.0'))).toEqual({ kind: 'hidden' })
  })
})

describe('readSupportManifest', () => {
  it('stays hidden when the feed cannot be read', async () => {
    const original = globalThis.fetch
    globalThis.fetch = () => Promise.reject(new Error('offline'))
    try {
      expect(await readSupportManifest('https://releases.example.test/desktop/0/latest')).toBeNull()
    } finally {
      globalThis.fetch = original
    }
  })

  it('stays hidden on a non-200 response', async () => {
    const original = globalThis.fetch
    globalThis.fetch = () => Promise.resolve(new Response('missing', { status: 404 }))
    try {
      expect(await readSupportManifest('https://releases.example.test/desktop/0/latest')).toBeNull()
    } finally {
      globalThis.fetch = original
    }
  })
})

describe('notesForVersion', () => {
  it('returns the trimmed notes only when the running version is the latest release', () => {
    expect(notesForVersion('0.1.2', manifest('0.1.2', '0.1.0', '  Faster start.\n'))).toBe(
      'Faster start.',
    )
    expect(notesForVersion('0.1.1', manifest('0.1.2', '0.1.0', 'Not yet.'))).toBe('')
    expect(notesForVersion('0.1.3', manifest('0.1.2', '0.1.0', 'Older.'))).toBe('')
    expect(notesForVersion('0.1.2', null)).toBe('')
    expect(notesForVersion('nope', manifest('0.1.2', '0.1.0'))).toBe('')
  })
})
