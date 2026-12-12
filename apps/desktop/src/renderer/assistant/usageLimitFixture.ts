import type { Agent, Message, RunAttempt, Session } from '../../shared/assistant'
import { mainSessionKey } from '../../shared/assistant'

type UsageLimitFixture = {
  agents: Agent[]
  sessions: Session[]
  transcripts: Record<string, Message[]>
}

const MINUTE = 60_000

export function usageLimitFixture(now: number): UsageLimitFixture {
  const key = mainSessionKey('limits')
  const resetsAt = new Date(
    Math.ceil((now + 3 * 60 * MINUTE) / (60 * MINUTE)) * 60 * MINUTE,
  ).toISOString()
  const limited = `Claude usage limit reached, resets at ${resetsAt}`
  const earlier = now - 30 * MINUTE
  const later = now - 2 * MINUTE
  return {
    agents: [
      {
        id: 'limits',
        name: 'Limits',
        emoji: null,
        title: null,
        isDefault: false,
        status: 'idle',
        unread: 0,
        activity: null,
      },
    ],
    sessions: [
      {
        key,
        agentId: 'limits',
        title: 'Main',
        preview: 'Write the morning brief.',
        updatedAt: later,
        unread: false,
        unreadCount: 0,
        readThrough: null,
        running: false,
        briefing: false,
      },
    ],
    transcripts: {
      [key]: [
        message('limits-user-1', 'Summarize the open issues.', earlier),
        failed('limits-error-1', earlier + 5_000, 'turn-limits-1', [
          attempt('Claude', 'claude-sonnet', 'failed', limited),
          attempt('Work key', 'gpt-mini', 'failed', 'rate limit'),
        ]),
        {
          ...message(
            'limits-switch',
            `Switched to claude-opus-5-5 because ${limited}`,
            earlier + 8_000,
          ),
          role: 'system',
          modelFallback: true,
        },
        message('limits-user-2', 'Write the morning brief.', later),
        failed('limits-error-2', later + 3_000, 'turn-limits-2', [
          attempt('Claude', 'claude-sonnet', 'skipped', limited),
        ]),
      ],
    },
  }
}

function attempt(
  accountLabel: string,
  model: string,
  outcome: RunAttempt['outcome'],
  error: string,
): RunAttempt {
  return {
    account: accountLabel.toLowerCase().replace(/\s+/g, '-'),
    accountLabel,
    model,
    outcome,
    error,
  }
}

function message(id: string, text: string, timestamp: number): Message {
  return { id, role: 'user', text, timestamp, attachments: [], error: false, tool: null }
}

function failed(id: string, timestamp: number, turnId: string, attempts: RunAttempt[]): Message {
  return {
    id,
    role: 'assistant',
    text: '',
    timestamp,
    attachments: [],
    error: true,
    tool: null,
    failure: { error: attempts[0]?.error ?? '', model: null, attempts, turnId },
  }
}
