import { describe, expect, it } from 'vitest'
import { feedbackLiterals, redactFeedback } from './redact'

const plain = { secrets: [], literals: [], home: '/home/test-person' }

describe('redactFeedback', () => {
  it('keeps the secrets main.log already masks masked', () => {
    const text = [
      'cf-access-client-secret: abcdef123456',
      'connect token=abc123def456 failed',
      'using key s3cr3t-value-123',
    ].join('\n')
    const out = redactFeedback(text, { ...plain, secrets: ['s3cr3t-value-123'] })
    expect(out).not.toContain('abcdef123456')
    expect(out).not.toContain('abc123def456')
    expect(out).not.toContain('s3cr3t-value-123')
  })

  it('masks well-known token shapes', () => {
    const tokens = [
      `ghp_${'a'.repeat(36)}`,
      `github_pat_${'B1_'.repeat(10)}`,
      `sk-${'x'.repeat(40)}`,
      'AKIAABCDEFGHIJKLMNOP',
      'xoxb-1234567890-abcdef',
      'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.c2lnbmF0dXJlLXZhbHVl',
    ]
    const out = redactFeedback(tokens.map((token) => `seen ${token} here`).join('\n'), plain)
    for (const token of tokens) expect(out).not.toContain(token)
    expect(out.split('\n')).toHaveLength(tokens.length)
    expect(
      out.split('\n').every((line) => line.startsWith('seen ') && line.endsWith(' here')),
    ).toBe(true)
  })

  it('masks a bearer token on its own', () => {
    expect(redactFeedback('retry with Bearer abc.def-123_456', plain)).toBe(
      'retry with Bearer <redacted>',
    )
  })

  it('replaces email addresses', () => {
    expect(redactFeedback('signed in as test.person+maru@example.com today', plain)).toBe(
      'signed in as <email> today',
    )
  })

  it('replaces this machine and the paired server by name', () => {
    const out = redactFeedback('test-box joined nas-box at 09:00', {
      ...plain,
      literals: ['test-box', 'nas-box'],
    })
    expect(out).toBe('<host> joined <host> at 09:00')
  })

  it('matches a host literal without case and only as a whole name', () => {
    const out = redactFeedback('Test-Box saw test-boxes', { ...plain, literals: ['test-box'] })
    expect(out).toBe('<host> saw test-boxes')
  })

  it('replaces private network host names', () => {
    const out = redactFeedback(
      'ws://studio.local:8787 nas.lan db.corp.internal mac.tail1234.ts.net',
      plain,
    )
    expect(out).toBe('ws://<host>:8787 <host> <host> <host>')
  })

  it('replaces IPv4 addresses that are not loopback', () => {
    expect(redactFeedback('reach 192.168.1.20:8787 and 100.64.0.7', plain)).toBe(
      'reach <host>:8787 and <host>',
    )
  })

  it('keeps loopback addresses and localhost', () => {
    const text = 'listening on 127.0.0.1:8787 and http://localhost:5173'
    expect(redactFeedback(text, { ...plain, literals: ['localhost', '127.0.0.1'] })).toBe(text)
  })

  it('keeps public names and version numbers', () => {
    const text = 'feed https://releases.example.com/desktop 20261207.1.0 Electron 45.6.1'
    expect(redactFeedback(text, plain)).toBe(text)
  })

  it('shortens the home folder to ~', () => {
    expect(redactFeedback('read /home/test-person/.maru/config.json', plain)).toBe(
      'read ~/.maru/config.json',
    )
  })
})

describe('feedbackLiterals', () => {
  it('names the host, its first label, and the paired server host', () => {
    expect(
      feedbackLiterals('test-box.local', {
        kind: 'address',
        url: 'wss://nas-box.example.com:8787',
      }),
    ).toEqual(['test-box.local', 'test-box', 'nas-box.example.com'])
  })

  it('takes the host of an SSH reach', () => {
    expect(feedbackLiterals('test-box', { kind: 'ssh', host: 'nas-box', port: 22 })).toEqual([
      'test-box',
      'nas-box',
    ])
  })

  it('names only this machine when no server is paired', () => {
    expect(feedbackLiterals('test-box', null)).toEqual(['test-box'])
  })
})
