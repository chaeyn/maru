// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Agent, AssistantApi, AssistantIndex, Message } from '../../shared/assistant'
import { avatarColor } from '../../shared/agent-appearance'
import { parseGroupMentions, routeGroupPost, type GroupMemberName } from '../../shared/groupRouting'
import { agentAppearanceStore } from './agentAppearance'
import { Composer } from './Composer'
import { Conversation } from './Conversation'
import { AssistantContext, type AssistantEnvironment } from './context'
import { createBotGroup, resetBotGroupsCache } from './groups'
import { createAssistantStore, type AssistantState, type AssistantStore } from './store'
import { Thread, type ThreadItem } from './Thread'
import { UiProvider } from './ui'

const MEMBERS: GroupMemberName[] = [
  { id: 'chief', name: 'Chief of Staff', displayName: 'Chief of Staff' },
  { id: 'research', name: 'Research', displayName: 'Scout' },
  { id: 'writer', name: 'Writer', displayName: 'Copy Desk' },
]

const GROUP = {
  id: 'launch',
  sessionKey: 'agent:chief:group-launch',
  memberIds: MEMBERS.map((member) => member.id),
}

function typeInto(input: HTMLTextAreaElement, value: string, cursor = value.length) {
  fireEvent.change(input, { target: { value } })
  input.setSelectionRange(cursor, cursor)
  fireEvent.select(input)
}

function renderGroupComposer(mentionMembers?: readonly GroupMemberName[]) {
  const onSend = vi.fn()
  const onCancelIntent = vi.fn()
  render(
    <Composer
      placeholder="Message Launch"
      running={false}
      disabled={false}
      mentionMembers={mentionMembers}
      onSend={onSend}
      onAbort={vi.fn()}
      onCancelIntent={onCancelIntent}
    />,
    { wrapper: ({ children }) => <UiProvider container={null}>{children}</UiProvider> },
  )
  const input = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Message Launch' })
  return { input, onSend, onCancelIntent }
}

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn()
})

afterEach(async () => {
  cleanup()
  window.localStorage.clear()
  resetBotGroupsCache()
  vi.restoreAllMocks()
  await agentAppearanceStore.set('research', null)
  await agentAppearanceStore.set('writer', null)
})

describe('Composer @mention picker', () => {
  it('opens on @, filters prefix-then-substring, tracks aria-activedescendant, and keeps focus', () => {
    const { input } = renderGroupComposer(MEMBERS)
    input.focus()
    typeInto(input, '@')

    const listbox = screen.getByRole('listbox', { name: 'Mention a group member' })
    const options = within(listbox).getAllByRole('option')
    expect(options.map((option) => option.textContent)).toEqual([
      'Chief of Staff@chief',
      'Scout@research',
      'Copy Desk@writer',
    ])
    expect(input.getAttribute('aria-controls')).toBe(listbox.id)
    expect(input.getAttribute('aria-activedescendant')).toBe(options[0]?.id)
    expect(options[0]?.getAttribute('aria-selected')).toBe('true')
    expect(document.activeElement).toBe(input)

    // Typing filters by name/id, prefix before substring
    typeInto(input, '@s')
    const filtered = within(listbox).getAllByRole('option')
    expect(filtered[0]?.textContent).toContain('Scout')
    expect(input.getAttribute('aria-activedescendant')).toBe(filtered[0]?.id)

    // Arrow keys move selection and update aria-activedescendant while composer keeps focus
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    expect(input.getAttribute('aria-activedescendant')).toBe(filtered[1]?.id)
    expect(filtered[1]?.getAttribute('aria-selected')).toBe('true')
    expect(document.activeElement).toBe(input)

    fireEvent.keyDown(input, { key: 'ArrowUp' })
    expect(input.getAttribute('aria-activedescendant')).toBe(filtered[0]?.id)
  })

  it('picks on Enter or Tab without sending and inserts a routing-valid token plus space', () => {
    const { input, onSend } = renderGroupComposer(MEMBERS)
    input.focus()

    // First mention picked via ArrowDown + Enter
    typeInto(input, '@')
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    fireEvent.keyDown(input, { key: 'Enter' })

    expect(onSend).not.toHaveBeenCalled()
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(input.value).toBe('@Scout ')
    expect(document.activeElement).toBe(input)

    // Second mention in the same message picked via filter + Tab
    typeInto(input, `${input.value}and @wri`)
    const listbox = screen.getByRole('listbox')
    expect(within(listbox).getAllByRole('option')).toHaveLength(1)
    fireEvent.keyDown(input, { key: 'Tab' })

    expect(screen.queryByRole('listbox')).toBeNull()
    expect(input.value).toBe('@Scout and @Copy Desk ')
    expect(document.activeElement).toBe(input)

    // Exact inserted message routes to both bots via shared/groupRouting.ts
    const finalText = `${input.value}compare notes`
    expect(parseGroupMentions(finalText, MEMBERS).map((mention) => mention.agentId)).toEqual([
      'research',
      'writer',
    ])
    expect(routeGroupPost(GROUP, MEMBERS, finalText)).toEqual({
      kind: 'direct',
      targets: [
        { agentId: 'research', sessionKey: 'agent:research:main' },
        { agentId: 'writer', sessionKey: 'agent:writer:main' },
      ],
    })
  })

  it('picks on mouse click without stealing focus from the composer', () => {
    const { input } = renderGroupComposer(MEMBERS)
    input.focus()
    typeInto(input, 'Hey @')

    const option = screen.getByRole('option', { name: /Copy Desk/ })
    const mouseDown = fireEvent.mouseDown(option)
    expect(mouseDown).toBe(false)
    fireEvent.click(option)

    expect(input.value).toBe('Hey @Copy Desk ')
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(document.activeElement).toBe(input)
  })

  it('closes on Escape and stays closed for that @ until a new @ is typed', () => {
    const { input } = renderGroupComposer(MEMBERS)
    input.focus()
    typeInto(input, '@sc')
    expect(screen.getByRole('listbox')).toBeTruthy()

    fireEvent.keyDown(input, { key: 'Escape' })
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(input.getAttribute('aria-activedescendant')).toBeNull()
    expect(document.activeElement).toBe(input)

    // Continuing the dismissed @ word does not reopen
    typeInto(input, '@sco')
    expect(screen.queryByRole('listbox')).toBeNull()

    // Typing a fresh @ later opens the picker again
    typeInto(input, '@sco @')
    expect(screen.getByRole('listbox')).toBeTruthy()
  })

  it('colors a completed member mention and leaves an unknown @word plain', async () => {
    await agentAppearanceStore.set('research', { colorSlot: 2 })
    const { input } = renderGroupComposer(MEMBERS)
    input.focus()
    typeInto(input, '@Scout check this')
    const mark = document.querySelector<HTMLElement>('.composer-highlight .mention-ink')
    expect(mark?.textContent).toBe('@Scout')
    expect(mark?.style.getPropertyValue('--mention-color')).toBe(avatarColor(2).body)
    expect(document.activeElement).toBe(input)

    typeInto(input, '@nobody')
    expect(document.querySelector('.composer-highlight .mention-ink')).toBeNull()
    expect(input.value).toBe('@nobody')
  })

  it('never opens in 1:1 chats when mentionMembers is omitted or empty', () => {
    const { input } = renderGroupComposer(undefined)
    typeInto(input, '@')
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(input.getAttribute('aria-haspopup')).toBeNull()
  })

  it('computes identical text metrics for textarea and mirror under en and html:lang(ko)', () => {
    const readCss = (rel: string) =>
      readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8')
    // Model Chromium's UA textarea reset so the test fails if explicit tracking is omitted.
    const uaReset =
      'textarea { letter-spacing: normal; word-spacing: normal; overflow-wrap: break-word; }'
    const style = document.createElement('style')
    style.textContent = [
      uaReset,
      readCss('./tokens.css'),
      readCss('../src/styles.css'),
      readCss('./panel.css'),
    ].join('\n')
    document.head.append(style)
    const previousLang = document.documentElement.lang

    const metricProps = [
      'letterSpacing',
      'wordSpacing',
      'fontFamily',
      'fontSize',
      'fontWeight',
      'fontStyle',
      'lineHeight',
      'fontKerning',
      'fontFeatureSettings',
      'fontVariantLigatures',
      'textRendering',
      'tabSize',
      'whiteSpace',
      'overflowWrap',
      'wordBreak',
      'paddingTop',
      'paddingRight',
      'paddingBottom',
      'paddingLeft',
      'borderTopWidth',
      'borderRightWidth',
      'borderBottomWidth',
      'borderLeftWidth',
      'boxSizing',
    ] as const

    try {
      const { input } = renderGroupComposer(MEMBERS)
      input.focus()
      typeInto(input, '@Scout 안녕하세요 draft')
      const mirror = document.querySelector<HTMLElement>('.composer-highlight')
      expect(mirror).not.toBeNull()
      if (!mirror) throw new Error('expected composer mirror')

      const snapshots: Record<string, string> = {}
      for (const lang of ['en', 'ko'] as const) {
        document.documentElement.lang = lang
        const inputStyle = getComputedStyle(input)
        const mirrorStyle = getComputedStyle(mirror)
        for (const prop of metricProps) {
          expect(inputStyle[prop], `${lang}:${prop}`).toBe(mirrorStyle[prop])
        }
        expect(inputStyle.letterSpacing, `${lang}:letterSpacing non-empty`).not.toBe('')
        snapshots[lang] = inputStyle.letterSpacing
      }
      expect(snapshots.en).toBe('var(--tracking-body)')
      expect(snapshots.ko).toBe('calc(var(--tracking-body) + var(--tracking-hangul-extra))')

      // IME composition hides the mirror without changing textarea metrics or focus.
      document.documentElement.lang = 'ko'
      const beforeComposition = getComputedStyle(input).letterSpacing
      fireEvent.compositionStart(input)
      expect(document.querySelector('.composer-highlight')).toBeNull()
      expect(getComputedStyle(input).letterSpacing).toBe(beforeComposition)
      expect(document.activeElement).toBe(input)
      fireEvent.compositionEnd(input)
      expect(document.querySelector('.composer-highlight')).not.toBeNull()

      // 1:1 composer uses the exact same tracking and padding as the group composer.
      cleanup()
      const oneToOne = renderGroupComposer(undefined)
      typeInto(oneToOne.input, '안녕하세요 draft')
      expect(document.querySelector('.composer-highlight')).toBeNull()
      for (const lang of ['en', 'ko'] as const) {
        document.documentElement.lang = lang
        expect(getComputedStyle(oneToOne.input).letterSpacing).toBe(snapshots[lang])
      }
    } finally {
      document.documentElement.lang = previousLang
      style.remove()
    }
  })
})

function stubThreadEnvironment(): AssistantEnvironment {
  const state = {
    index: {
      agents: [],
      sessions: [],
      connection: { kind: 'connected' },
      routines: [],
    },
  } as unknown as AssistantState
  const store = {
    getState: () => state,
    subscribe: () => () => undefined,
  } as unknown as AssistantStore
  return { store } as AssistantEnvironment
}

function makeMessage(id: string, role: Message['role'], text: string): Message {
  return {
    id,
    role,
    text,
    timestamp: Date.UTC(2026, 10, 17, 12, 0, 0),
    attachments: [],
    error: false,
    tool: null,
  }
}

describe('Sent message mention chips', () => {
  it('renders group member mentions as chips and leaves unknown @words and emails plain', async () => {
    const items: ThreadItem[] = [
      {
        kind: 'bubble',
        key: 'm1',
        message: makeMessage(
          'm1',
          'user',
          '@Scout and @Copy Desk check @nobody and ops@writer.example.com',
        ),
        delivery: { state: 'delivered' },
      },
      {
        kind: 'bubble',
        key: 'm2',
        message: makeMessage(
          'm2',
          'assistant',
          'Handing to @Scout (not `@Copy Desk` or @ghost).\n\n> @chief quoted',
        ),
        delivery: { state: 'delivered' },
      },
    ]

    const { container } = render(
      <AssistantContext.Provider value={stubThreadEnvironment()}>
        <UiProvider container={null}>
          <Thread items={items} label="Conversation" mentionMembers={MEMBERS} />
        </UiProvider>
      </AssistantContext.Provider>,
    )

    // User bubble chips
    const userBubble = container.querySelector('[data-message-id="m1"] .bubble')
    if (!userBubble) throw new Error('expected user bubble')
    const userChips = Array.from(userBubble.querySelectorAll('.mention-chip'))
    expect(userChips.map((chip) => [chip.textContent, chip.getAttribute('data-agent-id')])).toEqual(
      [
        ['@Scout', 'research'],
        ['@Copy Desk', 'writer'],
      ],
    )
    expect(userBubble.textContent).toContain('@nobody')
    expect(userBubble.textContent).toContain('ops@writer.example.com')

    // Assistant Markdown bubble chips (code and blockquote stay plain)
    await waitFor(() =>
      expect(container.querySelector('[data-message-id="m2"] .markdown')).toBeTruthy(),
    )
    const assistantBubble = container.querySelector('[data-message-id="m2"] .bubble')
    if (!assistantBubble) throw new Error('expected assistant bubble')
    const assistantChips = Array.from(assistantBubble.querySelectorAll('.mention-chip'))
    expect(assistantChips.map((chip) => chip.textContent)).toEqual(['@Scout'])
    expect(assistantBubble.querySelector('code')?.textContent).toBe('@Copy Desk')
    expect(assistantBubble.querySelector('blockquote .mention-chip')).toBeNull()
  })

  it('does not render mention chips in 1:1 threads', () => {
    const items: ThreadItem[] = [
      {
        kind: 'bubble',
        key: 'm1',
        message: makeMessage('m1', 'user', '@Scout hello'),
        delivery: { state: 'delivered' },
      },
    ]
    const { container } = render(
      <AssistantContext.Provider value={stubThreadEnvironment()}>
        <UiProvider container={null}>
          <Thread items={items} label="Conversation" />
        </UiProvider>
      </AssistantContext.Provider>,
    )
    expect(container.querySelectorAll('.mention-chip')).toHaveLength(0)
  })

  it('colors chips from each member avatar slot and leaves an unknown @word plain', async () => {
    await agentAppearanceStore.set('research', { colorSlot: 1 })
    await agentAppearanceStore.set('writer', { colorSlot: 5 })
    const items: ThreadItem[] = [
      {
        kind: 'bubble',
        key: 'm1',
        message: makeMessage('m1', 'user', '@Scout please ask @Copy Desk, not @nobody'),
        delivery: { state: 'delivered' },
      },
    ]
    const { container } = render(
      <AssistantContext.Provider value={stubThreadEnvironment()}>
        <UiProvider container={null}>
          <Thread items={items} label="Conversation" mentionMembers={MEMBERS} />
        </UiProvider>
      </AssistantContext.Provider>,
    )
    const chips = Array.from(container.querySelectorAll<HTMLElement>('.mention-chip'))
    expect(chips.map((chip) => chip.textContent)).toEqual(['@Scout', '@Copy Desk'])
    expect(chips[0]?.style.getPropertyValue('--mention-color')).toBe(avatarColor(1).body)
    expect(chips[1]?.style.getPropertyValue('--mention-color')).toBe(avatarColor(5).body)
    expect(chips[0]?.style.getPropertyValue('--mention-color')).not.toBe(
      chips[1]?.style.getPropertyValue('--mention-color'),
    )
    expect(container.textContent).toContain('@nobody')
  })
})

describe('Conversation group vs 1:1 mention wiring', () => {
  const agents: Agent[] = [
    {
      id: 'chief',
      name: 'Chief of Staff',
      emoji: null,
      title: null,
      isDefault: true,
      status: 'idle',
      unread: 0,
      activity: null,
    },
    {
      id: 'research',
      name: 'Research',
      emoji: null,
      title: null,
      isDefault: false,
      status: 'idle',
      unread: 0,
      activity: null,
    },
    {
      id: 'writer',
      name: 'Writer',
      emoji: null,
      title: null,
      isDefault: false,
      status: 'idle',
      unread: 0,
      activity: null,
    },
  ]

  function makeIndex(): AssistantIndex {
    return {
      connection: {
        kind: 'connected',
        serverVersion: 'test',
        scopes: ['operator.read', 'operator.write'],
        methods: ['chat.send'],
      },
      agents,
      sessions: [
        {
          key: 'agent:chief:main',
          agentId: 'chief',
          title: 'Main',
          preview: '',
          updatedAt: 1,
          unread: false,
          unreadCount: 0,
          readThrough: null,
          running: false,
          briefing: false,
        },
        {
          key: 'agent:chief:group-launch',
          agentId: 'chief',
          title: 'Launch',
          preview: '',
          updatedAt: 2,
          unread: false,
          unreadCount: 0,
          readThrough: null,
          running: false,
          briefing: false,
        },
      ],
      routines: [],
    }
  }

  function stubApi(index: AssistantIndex): AssistantApi {
    return {
      snapshot: vi.fn(async () => ({ index, runs: [], subagents: [] })),
      openSession: vi.fn(async () => []),
      readSession: vi.fn(async () => ({ messages: [], hasMore: false })),
      send: vi.fn(async () => ({ ok: true as const, runId: 'r1' })),
      abort: vi.fn(async () => undefined),
      controls: vi.fn(() => new Promise<never>(() => undefined)),
      patchSession: vi.fn(async () => ({ ok: false as const, error: 'unused' })),
      react: vi.fn(async () => ({ ok: true as const, reactions: [] })),
      listReactions: vi.fn(async () => ({})),
      setRoutineEnabled: vi.fn(async () => ({ ok: true as const })),
      updateRoutineSchedule: vi.fn(async () => ({ ok: true as const })),
      runRoutine: vi.fn(async () => ({ ok: true as const })),
      openRoutineSession: vi.fn(async () => ({ ok: false as const, error: 'none' })),
      deleteAgent: vi.fn(async () => ({ ok: true as const })),
      createGroupSession: vi.fn(async (input) => ({
        ok: true as const,
        sessionKey: input.sessionKey,
      })),
      deleteGroupSession: vi.fn(async () => ({ ok: true as const })),
      setSessionLabel: vi.fn(async () => ({ ok: true as const })),
      agentToAgentPolicy: vi.fn(async () => ({
        ok: true as const,
        policy: { enabled: true, allow: null, canPatch: false },
      })),
      enableAgentToAgent: vi.fn(async () => ({ ok: true as const })),
      requestScopeUpgrade: vi.fn(async () => undefined),
      subscribe: vi.fn(() => () => undefined),
    }
  }

  it('shows the picker only in a group chat and never in a 1:1 chat', async () => {
    const group = createBotGroup({
      name: 'Launch',
      coordinatorId: 'chief',
      memberIds: ['chief', 'research', 'writer'],
    })
    if (!group) throw new Error('expected created group')
    const api = stubApi(makeIndex())
    const store = createAssistantStore(api)
    store.start()
    await vi.waitFor(() => expect(store.getState().view?.session?.key).toBe('agent:chief:main'))

    render(
      <AssistantContext.Provider
        value={{
          store,
          platform: 'linux',
          versions: null,
          hasApprovals: false,
          connection: null,
          memory: null,
          workers: null,
          workspaceLayout: null,
          modelAccounts: null,
        }}
      >
        <UiProvider container={null}>
          <Conversation onOpenConnection={vi.fn()} />
        </UiProvider>
      </AssistantContext.Provider>,
    )

    // In 1:1 chat: typing @ does not open a picker
    const oneToOneInput = screen.getByRole<HTMLTextAreaElement>('textbox')
    typeInto(oneToOneInput, '@')
    expect(screen.queryByRole('listbox')).toBeNull()

    // Switch to group chat: typing @ opens the picker with group members
    store.dispatch({
      type: 'select-group',
      groupId: group.id,
      coordinatorId: group.coordinatorId,
      sessionKey: group.sessionKey,
    })
    await vi.waitFor(() => expect(store.getState().view?.kind).toBe('group'))

    const groupInput = screen.getByRole<HTMLTextAreaElement>('textbox')
    typeInto(groupInput, '@')
    const listbox = screen.getByRole('listbox', { name: 'Mention a group member' })
    expect(within(listbox).getAllByRole('option')).toHaveLength(3)
  })
})
