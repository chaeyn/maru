// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Message } from '../../shared/assistant'
import { AssistantContext, type AssistantEnvironment } from '../assistant/context'
import { Bubble } from '../assistant/MessageBubble'
import type { AssistantStore } from '../assistant/store'
import {
  EMPTY_ARTIFACT_VERSIONS,
  ThreadContext,
  type ThreadServices,
} from '../assistant/thread-context'
import { UiProvider } from '../assistant/ui'
import { createReadAloud, type ReadAloud, type ReadAloudApi } from './readAloud'
import type { SpeechOutput } from './speaker'

afterEach(() => {
  cleanup()
})

function message(id: string, overrides: Partial<Message> = {}): Message {
  return {
    id,
    role: 'assistant',
    text: `Reply ${id}. It has **two** sentences.`,
    timestamp: Date.parse('2026-12-06T10:00:00.000Z'),
    attachments: [],
    error: false,
    tool: null,
    ...overrides,
  }
}

function reader() {
  let opened = 0
  const api = {
    status: vi.fn<ReadAloudApi['status']>(),
    ttsOpen: vi.fn<ReadAloudApi['ttsOpen']>(async () => ({
      ok: true,
      value: { session: `tts-${String(++opened)}` },
    })),
    ttsRead: vi.fn<ReadAloudApi['ttsRead']>(async () => ({
      ok: true,
      value: { audio: Uint8Array.of(0, 0x40), rate: 24_000, done: false },
    })),
    ttsCancel: vi.fn<ReadAloudApi['ttsCancel']>(async () => ({ ok: true, value: null })),
  }
  const stop = vi.fn()
  const output: SpeechOutput = {
    open: () => ({ play: () => new Promise(() => undefined), drain: async () => undefined, stop }),
  }
  return { api, stop, readAloud: createReadAloud({ api, output }, vi.fn()) }
}

function Thread({
  messages,
  readAloud,
  visible = true,
}: {
  messages: Message[]
  readAloud: ReadAloud | null
  visible?: boolean
}) {
  const state = { index: { agents: [] } }
  const store = {
    getState: () => state,
    subscribe: () => () => undefined,
  } as unknown as AssistantStore
  const services: ThreadServices = {
    actions: null,
    mentionMembers: [],
    mentionTeams: [],
    artifactVersions: EMPTY_ARTIFACT_VERSIONS,
    visible,
    readAloud,
    jumpTo: () => undefined,
    announce: () => undefined,
  }
  return (
    <AssistantContext.Provider value={{ store } as AssistantEnvironment}>
      <UiProvider container={null}>
        <ThreadContext.Provider value={services}>
          {messages.map((item) => (
            <Bubble
              key={item.id}
              message={item}
              delivery={{ state: 'delivered' }}
              active={false}
              onActivate={() => undefined}
            />
          ))}
        </ThreadContext.Provider>
      </UiProvider>
    </AssistantContext.Provider>
  )
}

function article(id: string): HTMLElement {
  const found = document.querySelector<HTMLElement>(`[data-message-id="${id}"]`)
  if (!found) throw new Error(`no message ${id}`)
  return found
}

const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 0)))

describe('Read aloud button', () => {
  it('appears only on finished bot replies with text, and only when the server can speak', () => {
    const { readAloud } = reader()
    const view = render(
      <Thread
        readAloud={readAloud}
        messages={[
          message('reply'),
          message('mine', { role: 'user' }),
          message('broken', { error: true }),
          message('empty', { text: '  ' }),
        ]}
      />,
    )
    expect(within(article('reply')).getByRole('button', { name: 'Read aloud' })).toBeTruthy()
    for (const id of ['mine', 'broken', 'empty']) {
      expect(within(article(id)).queryByRole('button', { name: 'Read aloud' })).toBeNull()
    }
    view.rerender(<Thread readAloud={null} messages={[message('reply')]} />)
    expect(screen.queryByRole('button', { name: 'Read aloud' })).toBeNull()
  })

  it('sends the raw reply text, shows Stop reading while it plays, and stops on a second press', async () => {
    const { api, stop, readAloud } = reader()
    render(<Thread readAloud={readAloud} messages={[message('reply')]} />)
    fireEvent.click(screen.getByRole('button', { name: 'Read aloud' }))
    const stopButton = screen.getByRole('button', { name: 'Stop reading' })
    expect(stopButton.getAttribute('data-phase')).toBe('loading')
    await settle()
    expect(api.ttsOpen).toHaveBeenCalledExactlyOnceWith('Reply reply. It has **two** sentences.')
    expect(stopButton.getAttribute('data-phase')).toBe('playing')
    fireEvent.click(stopButton)
    expect(screen.getByRole('button', { name: 'Read aloud' })).toBeTruthy()
    expect(stop).toHaveBeenCalledTimes(1)
    expect(api.ttsCancel).toHaveBeenCalledExactlyOnceWith('tts-1')
  })

  it('plays one reply at a time', async () => {
    const { api, readAloud } = reader()
    render(<Thread readAloud={readAloud} messages={[message('first'), message('second')]} />)
    fireEvent.click(within(article('first')).getByRole('button', { name: 'Read aloud' }))
    await settle()
    fireEvent.click(within(article('second')).getByRole('button', { name: 'Read aloud' }))
    expect(within(article('first')).getByRole('button', { name: 'Read aloud' })).toBeTruthy()
    expect(within(article('second')).getByRole('button', { name: 'Stop reading' })).toBeTruthy()
    expect(api.ttsCancel).toHaveBeenCalledExactlyOnceWith('tts-1')
  })

  it('stops when the conversation is hidden or closed', async () => {
    const { stop, readAloud } = reader()
    const view = render(<Thread readAloud={readAloud} messages={[message('reply')]} />)
    fireEvent.click(screen.getByRole('button', { name: 'Read aloud' }))
    await settle()
    view.rerender(<Thread readAloud={readAloud} visible={false} messages={[message('reply')]} />)
    expect(readAloud.getState().phase).toBe('idle')
    expect(stop).toHaveBeenCalledTimes(1)
    view.rerender(<Thread readAloud={readAloud} messages={[message('reply')]} />)
    fireEvent.click(screen.getByRole('button', { name: 'Read aloud' }))
    await settle()
    view.unmount()
    expect(readAloud.getState().phase).toBe('idle')
    expect(stop).toHaveBeenCalledTimes(2)
  })
})
