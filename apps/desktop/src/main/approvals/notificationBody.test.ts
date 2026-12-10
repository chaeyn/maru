import { describe, expect, it } from 'vitest'
import type { ApprovalRequest } from '../../shared/approvals'
import { notificationBody } from './notificationBody'

const request = (action: string, agentId: string | null = 'test-bot'): ApprovalRequest => ({
  id: 'a1',
  kind: 'plugin',
  agentId,
  sessionKey: null,
  action,
  detail: null,
  target: null,
  severity: null,
  createdAtMs: null,
  expiresAtMs: null,
})

describe('notificationBody', () => {
  it('words the tool id readably', () => {
    expect(notificationBody(request('gmail/work send_message'))).toBe(
      'test-bot: Gmail (work): send message',
    )
  })

  it('leaves a plain action alone and names an unknown agent', () => {
    expect(notificationBody(request('Run a command', null))).toBe('An agent: Run a command')
  })

  it('cuts a long body to 120 characters', () => {
    expect(notificationBody(request('x'.repeat(300))).length).toBe(120)
  })
})
