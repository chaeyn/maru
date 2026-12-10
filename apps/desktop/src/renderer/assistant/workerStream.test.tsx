// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { WorkerView } from '../../shared/jobs'
import { AssistantContext, type AssistantEnvironment } from './context'
import type { AssistantState, AssistantStore } from './store'
import { Thread } from './Thread'
import { UiProvider } from './ui'
import { workerTimeline } from './workerTimeline'
import { withWorkerDraft } from './workerStream'

afterEach(cleanup)

const worker = (fields: Partial<WorkerView> = {}): WorkerView => ({
  version: 1,
  id: 'stream',
  title: 'Stream the release notes',
  kind: 'local-agent',
  where: { kind: 'unknown', label: 'Home server' },
  status: 'running',
  startedAt: '2026-11-17T10:00:00.000Z',
  updatedAt: '2026-11-17T10:00:20.000Z',
  source: 'record',
  stale: false,
  capabilities: [],
  instruction: 'Draft the release notes.',
  transcript: [{ kind: 'user', text: 'Draft the release notes.' }],
  ...fields,
})

function itemsFor(view: WorkerView) {
  return withWorkerDraft(workerTimeline(view), view)
}

function stubEnvironment(): AssistantEnvironment {
  const state = {
    index: { agents: [], sessions: [], server: { kind: 'connected' }, routines: [] },
  } as unknown as AssistantState
  const store = {
    getState: () => state,
    subscribe: () => () => undefined,
  } as unknown as AssistantStore
  return { store } as AssistantEnvironment
}

function renderItems(view: WorkerView) {
  const environment = stubEnvironment()
  const tree = (next: WorkerView) => (
    <AssistantContext.Provider value={environment}>
      <UiProvider container={null}>
        <Thread items={itemsFor(next)} label="Conversation" />
      </UiProvider>
    </AssistantContext.Provider>
  )
  const shown = render(tree(view))
  return { ...shown, rerenderView: (next: WorkerView) => shown.rerender(tree(next)) }
}

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn()
  Element.prototype.scrollTo = vi.fn()
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    callback(0)
    return 0
  })
  Object.defineProperty(HTMLElement.prototype, 'scrollTop', {
    configurable: true,
    get() {
      return 0
    },
    set() {
      return undefined
    },
  })
  Object.defineProperty(HTMLElement.prototype, 'scrollHeight', {
    configurable: true,
    get() {
      return 2000
    },
  })
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
    configurable: true,
    get() {
      return 400
    },
  })
})

describe('a Worker transcript bubble', () => {
  it('grows the assistant bubble and then replaces it with the stored row', async () => {
    const view = renderItems(worker({ liveDraft: 'Draft' }))
    const live = document.querySelector('[data-streaming="true"]')
    expect(live?.textContent).toContain('Draft')

    view.rerenderView(worker({ liveDraft: 'Drafting the notes' }))
    await vi.waitFor(() =>
      expect(document.querySelector('[data-streaming="true"]')?.textContent).toContain(
        'Drafting the notes',
      ),
    )

    view.rerenderView(
      worker({
        status: 'done',
        liveDraft: undefined,
        transcript: [
          { kind: 'user', text: 'Draft the release notes.' },
          { kind: 'assistant', text: 'Drafting the notes' },
        ],
      }),
    )
    expect(document.querySelector('[data-streaming="true"]')).toBeNull()
    const assistants = [...document.querySelectorAll('[data-role="assistant"]')]
    expect(assistants).toHaveLength(1)
    expect(assistants[0]?.textContent).toContain('Drafting the notes')
  })
})
