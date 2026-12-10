// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CatchUp } from '@chaeyn/maru-protocol'
import type { AssistantApi, AssistantIndex, Message, ReactResult } from '../../shared/assistant'
import type { CatchUpApi } from '../../shared/catch-up'
import { AssistantApp } from './AssistantPanel'
import { setCatchUpApi } from './catchUpClient'

const MAIN = 'agent:chief:main'
const now = Date.now()

const index: AssistantIndex = {
  server: { kind: 'connected' },
  agents: [
    {
      id: 'chief',
      name: 'Chief',
      emoji: null,
      title: null,
      isDefault: true,
      status: 'idle',
      unread: 0,
      activity: null,
    },
  ],
  sessions: [
    {
      key: MAIN,
      agentId: 'chief',
      title: 'Plans',
      preview: '',
      updatedAt: now,
      unread: true,
      unreadCount: 3,
      readThrough: null,
      readSeq: 2,
      running: false,
      briefing: false,
    },
  ],
  routines: [],
}

const message = (
  id: string,
  role: Message['role'],
  text: string,
  minutesAgo: number,
  extra: Partial<Message> = {},
): Message => ({
  id,
  role,
  text,
  timestamp: now - minutesAgo * 60_000,
  attachments: [],
  error: false,
  tool: null,
  ...extra,
})

const view: CatchUp = {
  after: 2,
  through: 5,
  count: 3,
  source: 'model',
  done: [{ message: 'a3', kind: 'note', text: 'Merged the docs pull request.' }],
  decide: [{ message: 'a5', kind: 'question', text: 'Tag a release too?' }],
}

let history: Message[] = []
let catchUps: { get: ReturnType<typeof vi.fn>; dismiss: ReturnType<typeof vi.fn> }

function useCatchUps(away: number, answer: CatchUp | null = view) {
  catchUps = {
    get: vi.fn(async () => ({ ok: true as const, value: answer })),
    dismiss: vi.fn(async () => ({ ok: true as const, value: null })),
  }
  setCatchUpApi(catchUps as unknown as CatchUpApi, () => away)
}

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn()
  history = [
    message('m1', 'user', 'Ship the docs and tag a release', 200, { seq: 1 }),
    message('a2', 'assistant', 'On it.', 199, { seq: 2 }),
    message('a3', 'assistant', 'Merged the docs pull request.', 120, { seq: 3 }),
    message('a4', 'assistant', 'Checked the changelog.', 110, { seq: 4 }),
    message('a5', 'assistant', 'Should I tag a release too?', 100, { seq: 5 }),
  ]
})

afterEach(() => {
  setCatchUpApi(null)
  cleanup()
})

function stubApi(
  react: (input: unknown) => Promise<ReactResult> = async () => ({ ok: true, reactions: [] }),
) {
  return {
    snapshot: vi.fn(async () => ({ index, runs: [], subagents: [] })),
    openSession: vi.fn(async () => history),
    readSession: vi.fn(async () => []),
    send: vi.fn(async () => ({ ok: true as const, runId: 'run-2' })),
    abort: vi.fn(async () => undefined),
    react: vi.fn(react),
    listReactions: vi.fn(async () => ({})),
    setRoutineEnabled: vi.fn(async () => ({ ok: true as const })),
    updateRoutineSchedule: vi.fn(async () => ({ ok: true as const })),
    runRoutine: vi.fn(async () => ({ ok: true as const })),
    deleteAgent: vi.fn(async () => ({ ok: false as const, error: 'unavailable' })),
    openRoutineSession: vi.fn(async () => ({ ok: false as const, error: 'No session yet' })),
    controls: vi.fn(() => new Promise<never>(() => undefined)),
    patchSession: vi.fn(async () => ({ ok: false as const, error: 'unused' })),
    subscribe: vi.fn(() => () => undefined),
  } satisfies AssistantApi
}

async function renderPanel(api = stubApi()) {
  render(
    <AssistantApp
      api={api}
      platform="linux"
      versions={null}
      hasApprovals={false}
      connection={null}
    />,
  )
  const log = await screen.findByRole('log', { name: 'Conversation' })
  return { api, log }
}

describe('catch-up view', () => {
  it('shows the catch-up above the thread for the read position captured on open', async () => {
    useCatchUps(95)
    await renderPanel()
    const card = await screen.findByRole('region', { name: 'Catch-up' })
    expect(catchUps.get).toHaveBeenCalledWith(MAIN, 2, 95)
    expect(within(card).getByText('3 new messages')).toBeTruthy()
    expect(card.compareDocumentPosition(screen.getByRole('log', { name: 'Conversation' }))).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    )
  })

  it('jumps to the message of an item', async () => {
    useCatchUps(95)
    await renderPanel()
    const card = await screen.findByRole('region', { name: 'Catch-up' })
    fireEvent.click(within(card).getByRole('button', { name: 'Tag a release too?' }))
    const target = document.querySelector<HTMLElement>('[data-message-id="a5"]')
    expect(target?.dataset.flash).toBe('true')
  })

  it('dismisses the catch-up for the read position', async () => {
    useCatchUps(95)
    await renderPanel()
    const card = await screen.findByRole('region', { name: 'Catch-up' })
    await act(async () => {
      fireEvent.click(within(card).getByRole('button', { name: 'Dismiss catch-up' }))
    })
    expect(screen.queryByRole('region', { name: 'Catch-up' })).toBeNull()
    expect(catchUps.dismiss).toHaveBeenCalledWith(MAIN, 2)
  })

  it('does not ask when the person was away less than an hour', async () => {
    useCatchUps(30)
    await renderPanel()
    await act(async () => undefined)
    expect(catchUps.get).not.toHaveBeenCalled()
    expect(screen.queryByRole('region', { name: 'Catch-up' })).toBeNull()
  })

  it('shows nothing when the server has no catch-up', async () => {
    useCatchUps(95, null)
    await renderPanel()
    await act(async () => undefined)
    expect(catchUps.get).toHaveBeenCalled()
    expect(screen.queryByRole('region', { name: 'Catch-up' })).toBeNull()
  })
})
