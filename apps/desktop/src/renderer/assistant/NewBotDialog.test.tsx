// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ReactNode } from 'react'
import type { Agent, AssistantApi, AssistantIndex } from '../../shared/assistant'
import { NO_OVERRIDES } from '../../shared/session-settings'
import { botAppearanceStore } from './botAppearance'
import { AssistantContext } from './context'
import { EditBotDialog } from './EditBotDialog'
import { NewBotDialog } from './NewBotDialog'
import { createAssistantStore } from './store'
import { UiProvider } from './ui'

const index: AssistantIndex = {
  server: { kind: 'connected' },
  agents: [
    {
      id: 'chief',
      name: 'Chief',
      emoji: null,
      title: 'Coordinator',
      isDefault: true,
      status: 'idle',
      unread: 0,
      activity: null,
    },
  ],
  sessions: [],
  routines: [],
}

function stubApi(overrides: Partial<AssistantApi> = {}): AssistantApi {
  return {
    snapshot: vi.fn(async () => ({ index, runs: [], subagents: [] })),
    openSession: vi.fn(async () => []),
    readSession: vi.fn(async () => []),
    send: vi.fn(async () => ({ ok: true as const, runId: 'r' })),
    abort: vi.fn(async () => undefined),
    controls: vi.fn(async () => ({
      models: [
        {
          ref: 'anthropic/claude-sonnet-5-5',
          name: 'Claude Sonnet 5.5',
          unavailable: null,
          thinkingLevels: [],
          thinkingDefault: null,
        },
      ],
      settings: NO_OVERRIDES,
      defaults: {
        model: 'anthropic/claude-sonnet-5-5',
        thinkingLevel: null,
        thinkingLevels: [],
        permissionMode: 'guarded' as const,
      },
    })),
    patchSession: vi.fn(async () => ({ ok: false as const, error: 'unused' })),
    react: vi.fn(async () => ({ ok: true as const, reactions: [] })),
    listReactions: vi.fn(async () => ({})),
    setRoutineEnabled: vi.fn(async () => ({ ok: true as const })),
    updateRoutineSchedule: vi.fn(async () => ({ ok: true as const })),
    runRoutine: vi.fn(async () => ({ ok: true as const })),
    openRoutineSession: vi.fn(async () => ({ ok: false as const, error: 'none' })),
    createAgent: vi.fn(async () => ({ ok: true as const, agentId: 'analyst' })),
    deleteAgent: vi.fn(async () => ({ ok: true as const })),
    subscribe: vi.fn(() => () => undefined),
    ...overrides,
  }
}

function renderDialog(api: AssistantApi, onClose = vi.fn(), dialog?: ReactNode) {
  const store = createAssistantStore(api)
  store.start()
  render(
    <AssistantContext.Provider
      value={{
        store,
        platform: 'darwin',
        versions: null,
        hasApprovals: false,
        connection: null,
        memory: null,
        workspaceLayout: null,
        workers: null,
      }}
    >
      <UiProvider container={document.body}>
        {dialog ?? <NewBotDialog onClose={onClose} />}
      </UiProvider>
    </AssistantContext.Provider>,
  )
  return { store, onClose }
}

function createButton(): HTMLButtonElement {
  return screen.getByRole('button', { name: 'Create' }) as HTMLButtonElement
}

describe('NewBotDialog', () => {
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('creates a bot from the name and avatar only', async () => {
    const api = stubApi()
    const { store, onClose } = renderDialog(api)
    await vi.waitFor(() => expect(store.getState().index.agents).toHaveLength(1))
    const setAppearance = vi.spyOn(botAppearanceStore, 'set').mockResolvedValue(undefined)

    expect(screen.queryByText('Title / role')).toBeNull()
    expect(screen.queryByText('Model')).toBeNull()
    expect(screen.queryByText('Starting instructions')).toBeNull()
    expect(screen.queryByRole('combobox')).toBeNull()
    expect(screen.queryByRole('textbox', { name: 'Title / role' })).toBeNull()
    expect(screen.getByRole('heading', { name: 'New bot' })).toBeTruthy()
    expect(screen.getByRole('textbox', { name: 'Name' }).getAttribute('placeholder')).toBe(
      'Name your bot',
    )

    fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), {
      target: { value: 'Analyst' },
    })
    fireEvent.click(screen.getByRole('radio', { name: 'Star' }))
    fireEvent.click(screen.getByRole('radio', { name: 'Mint' }))
    fireEvent.click(createButton())

    await vi.waitFor(() => expect(onClose).toHaveBeenCalledTimes(1))
    await vi.waitFor(() =>
      expect(api.createAgent).toHaveBeenCalledWith({
        name: 'Analyst',
        template: 'assistant',
        title: 'Personal assistant',
        greet: false,
      }),
    )
    expect(api.controls).not.toHaveBeenCalled()
    await vi.waitFor(() =>
      expect(setAppearance).toHaveBeenCalledWith(
        'analyst',
        expect.objectContaining({ avatarId: 'star', colorSlot: 3 }),
      ),
    )
    await vi.waitFor(() =>
      expect(store.getState().view).toMatchObject({ kind: 'agent', agentId: 'analyst' }),
    )
  })

  it('creates with the suggested model, and waits for a choice when there is none', async () => {
    const api = stubApi({
      newBotModels: vi.fn(async () => ({
        options: [
          { ref: 'work/model-a', name: 'Model A', unavailable: null },
          { ref: 'work/model-b', name: 'Model B', unavailable: null },
        ],
        suggested: 'work/model-b',
      })),
    })
    renderDialog(api)
    vi.spyOn(botAppearanceStore, 'set').mockResolvedValue(undefined)

    expect(
      await screen.findByRole('button', { name: 'Model for the new bot: Model B' }),
    ).toBeTruthy()
    fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value: 'Scribe' } })
    fireEvent.click(createButton())
    await vi.waitFor(() =>
      expect(api.createAgent).toHaveBeenCalledWith({
        name: 'Scribe',
        model: 'work/model-b',
        template: 'assistant',
        title: 'Personal assistant',
        greet: false,
      }),
    )

    cleanup()
    const open = stubApi({
      newBotModels: vi.fn(async () => ({
        options: [
          { ref: 'work/model-a', name: 'Model A', unavailable: null },
          { ref: 'work/model-b', name: 'Model B', unavailable: null },
        ],
        suggested: null,
      })),
    })
    renderDialog(open)
    expect(
      await screen.findByRole('button', { name: 'Model for the new bot: Pick a model' }),
    ).toBeTruthy()
    fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value: 'Scribe' } })
    expect(createButton().disabled).toBe(true)
    fireEvent.submit(screen.getByRole('textbox', { name: 'Name' }))
    expect(open.createAgent).not.toHaveBeenCalled()
  })

  it('keeps Create disabled until a name is entered, and Enter creates', async () => {
    const api = stubApi()
    const { store, onClose } = renderDialog(api)
    await vi.waitFor(() => expect(store.getState().index.agents).toHaveLength(1))

    const name = screen.getByRole('textbox', { name: 'Name' })
    expect(createButton().disabled).toBe(true)

    fireEvent.change(name, { target: { value: '   ' } })
    expect(createButton().disabled).toBe(true)
    fireEvent.keyDown(name, { key: 'Enter' })
    expect(api.createAgent).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()

    fireEvent.change(name, { target: { value: 'Analyst' } })
    expect(createButton().disabled).toBe(false)
    fireEvent.keyDown(name, { key: 'Enter' })

    await vi.waitFor(() =>
      expect(api.createAgent).toHaveBeenCalledWith({
        name: 'Analyst',
        template: 'assistant',
        title: 'Personal assistant',
        greet: false,
      }),
    )
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('cancels on Escape without creating', async () => {
    const api = stubApi()
    const { store, onClose } = renderDialog(api)
    await vi.waitFor(() => expect(store.getState().index.agents).toHaveLength(1))

    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })

    expect(onClose).toHaveBeenCalledTimes(1)
    expect(api.createAgent).not.toHaveBeenCalled()
  })

  it('closes immediately and toasts when the server rejects bot creation', async () => {
    const { listToasts, resetToasts } = await import('./toasts')
    resetToasts()
    const api = stubApi({
      createAgent: vi.fn(async () => ({
        ok: false as const,
        error: 'This server does not advertise agents.create.',
      })),
    })
    const { store, onClose } = renderDialog(api)
    await vi.waitFor(() => expect(store.getState().index.agents).toHaveLength(1))

    fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), {
      target: { value: 'Analyst' },
    })
    fireEvent.click(createButton())

    await vi.waitFor(() => expect(onClose).toHaveBeenCalledTimes(1))
    await vi.waitFor(() =>
      expect(listToasts()[0]?.message).toContain('This server does not advertise agents.create.'),
    )
  })
})

describe('EditBotDialog', () => {
  const [chief] = index.agents
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  const layout = () => {
    const dialog = screen.getByRole('dialog')
    return {
      preview: dialog.querySelector('.new-bot-preview .avatar') !== null,
      name: dialog.querySelector('input.new-bot-name') !== null,
      shapes: screen.getByRole('radiogroup', { name: 'Avatar' }).className,
      colors: screen.getByRole('radiogroup', { name: 'Color' }).className,
      actions: [...dialog.querySelectorAll('.new-bot-actions button')].map(
        (button) => button.textContent,
      ),
    }
  }

  it('uses the same form as New bot, with the fields edit needs', async () => {
    renderDialog(stubApi())
    await screen.findByRole('heading', { name: 'New bot' })
    const created = layout()
    cleanup()

    const onClose = vi.fn()
    renderDialog(stubApi(), onClose, <EditBotDialog agent={chief as Agent} onClose={onClose} />)
    expect(screen.getByRole('heading', { name: 'Edit bot' })).toBeTruthy()
    const edited = layout()

    expect(edited).toEqual({ ...created, actions: ['Reset', 'Cancel', 'Save'] })
    expect(created.actions).toEqual(['Cancel', 'Create'])
    expect(edited).toMatchObject({ preview: true, name: true })
    const name = screen.getByRole('textbox', { name: 'Display name' }) as HTMLInputElement
    expect(name.value).toBe('Chief')
    expect(name.getAttribute('placeholder')).toBe('Chief')
  })

  it('saves the edited appearance on Enter', async () => {
    const setAppearance = vi.spyOn(botAppearanceStore, 'set').mockResolvedValue(undefined)
    const onClose = vi.fn()
    renderDialog(stubApi(), onClose, <EditBotDialog agent={chief as Agent} onClose={onClose} />)

    const name = screen.getByRole('textbox', { name: 'Display name' })
    fireEvent.change(name, { target: { value: 'Boss' } })
    fireEvent.click(screen.getByRole('radio', { name: 'Star' }))
    fireEvent.click(screen.getByRole('radio', { name: 'Yellow' }))
    fireEvent.keyDown(name, { key: 'Enter' })

    await vi.waitFor(() => expect(onClose).toHaveBeenCalledTimes(1))
    expect(setAppearance).toHaveBeenCalledWith('chief', {
      avatarId: 'star',
      colorSlot: 4,
      displayName: 'Boss',
    })
  })
})
