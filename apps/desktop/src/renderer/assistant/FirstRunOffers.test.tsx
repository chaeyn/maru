// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { FirstRunApi, FirstRunDetection } from '../../shared/first-run'
import type { SubscriptionsApi } from '../../shared/subscriptions'
import { FirstRunOffers } from './FirstRunOffers'

const OLLAMA = {
  id: 'ollama',
  label: 'Ollama',
  baseUrl: 'http://127.0.0.1:11434/v1',
  model: 'llama3',
} as const

function subscriptions(test: { ok: boolean } = { ok: true }) {
  const add = vi.fn(() => Promise.resolve({ ok: true as const }))
  const check = vi.fn(() =>
    Promise.resolve(test.ok ? { ok: true as const } : { ok: false as const, error: 'refused' }),
  )
  return { api: { add, test: check } as unknown as SubscriptionsApi, add, test: check }
}

function show(
  detection: FirstRunDetection,
  over: { accountReady?: boolean; serverId?: string | null; subs?: SubscriptionsApi } = {},
) {
  const api: FirstRunApi = { detect: () => Promise.resolve(detection) }
  const onOpenImport = vi.fn()
  const subs = over.subs ?? subscriptions().api
  render(
    <FirstRunOffers
      api={api}
      subscriptions={subs}
      serverId={over.serverId === undefined ? 'srv' : over.serverId}
      accountReady={over.accountReady ?? false}
      onOpenImport={onOpenImport}
    />,
  )
  return { onOpenImport }
}

describe('FirstRunOffers', () => {
  afterEach(cleanup)

  it('adds the local model as an OpenAI-compatible account and tests it', async () => {
    const subs = subscriptions()
    show({ localModels: [OLLAMA], agents: [] }, { subs: subs.api })
    fireEvent.click(await screen.findByRole('button', { name: 'Use Ollama' }))
    await waitFor(() => expect(subs.test).toHaveBeenCalled())
    expect(subs.add).toHaveBeenCalledWith({
      serverId: 'srv',
      kind: 'api-key',
      id: 'local-ollama',
      label: 'Ollama',
      provider: 'openai-compatible',
      apiKey: 'local',
      baseUrl: 'http://127.0.0.1:11434/v1',
    })
    expect(subs.test).toHaveBeenCalledWith({ serverId: 'srv', accountId: 'local-ollama' })
  })

  it('shows a failed test as an alert', async () => {
    show({ localModels: [OLLAMA], agents: [] }, { subs: subscriptions({ ok: false }).api })
    fireEvent.click(await screen.findByRole('button', { name: 'Use Ollama' }))
    expect((await screen.findByRole('alert')).textContent).toContain('refused')
  })

  it('hides the model offer once an account is ready or without a server', async () => {
    show({ localModels: [OLLAMA], agents: ['codex'] }, { accountReady: true })
    await screen.findByText('Bring your history from Codex')
    expect(screen.queryByRole('button', { name: 'Use Ollama' })).toBeNull()
    cleanup()
    show({ localModels: [OLLAMA], agents: [] }, { serverId: null })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(screen.queryByRole('button', { name: 'Use Ollama' })).toBeNull()
  })

  it('offers import for the detected agents, opens Settings, and hides on Not now', async () => {
    const { onOpenImport } = show({ localModels: [], agents: ['claude-code', 'codex'] })
    await screen.findByText('Bring your history from Claude Code, Codex')
    fireEvent.click(screen.getByRole('button', { name: 'Choose what to import' }))
    expect(onOpenImport).toHaveBeenCalledOnce()
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }))
    expect(screen.queryByText(/Bring your history/)).toBeNull()
  })

  it('renders nothing when nothing is found', async () => {
    show({ localModels: [], agents: [] })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(document.querySelector('.get-started-offers')).toBeNull()
  })
})
