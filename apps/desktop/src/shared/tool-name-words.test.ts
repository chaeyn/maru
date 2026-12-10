import { describe, expect, it } from 'vitest'
import { toolDisplayName } from './tool-name-words'

describe('toolDisplayName', () => {
  it('turns a connection id and tool into words with the account', () => {
    expect(toolDisplayName('gmail/work send_message')).toBe('Gmail (work): send message')
    expect(toolDisplayName('mail/school send_message')).toBe('Mail (school): send message')
  })

  it('reads mcp tool ids and service-action pairs', () => {
    expect(toolDisplayName('mcp__slack__post_message')).toBe('Slack: post message')
    expect(toolDisplayName('gmail send_message')).toBe('Gmail: send message')
  })

  it('leaves commands and plain text alone', () => {
    expect(toolDisplayName('npm test')).toBe('npm test')
    expect(toolDisplayName('shell')).toBe('shell')
    expect(toolDisplayName('Send the weekly report')).toBe('Send the weekly report')
  })
})
