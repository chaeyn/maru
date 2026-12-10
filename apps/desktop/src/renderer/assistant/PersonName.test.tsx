// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ServerSettingsApi } from '../../shared/server-settings'
import { parseDefaultsPatch } from '../../shared/server-settings'
import { AssistantContext } from './context'
import { createFakeServerSettings } from './fakeServerSettings'
import { PersonNamePrompt, PersonNameSettings } from './PersonName'
import { createAssistantStore } from './store'
import { UiProvider } from './ui'

afterEach(() => {
  cleanup()
  delete (window as { maru?: unknown }).maru
})

function withServer(serverSettings: ServerSettingsApi, children: ReactNode) {
  const store = createAssistantStore({} as never)
  return render(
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
        serverSettings,
      }}
    >
      <UiProvider container={document.body}>{children}</UiProvider>
    </AssistantContext.Provider>,
  )
}

function withoutName(): ServerSettingsApi {
  const fake = createFakeServerSettings()
  return {
    ...fake,
    snapshot: async () => {
      const next = await fake.snapshot()
      if (next.state !== 'ready') return next
      const { personName: _name, ...rest } = next.defaults
      return { state: 'ready', defaults: rest }
    },
  }
}

describe('General name row', () => {
  it('saves the typed name on the server and clears it when emptied', async () => {
    const settings = createFakeServerSettings()
    const update = vi.spyOn(settings, 'update')
    withServer(settings, <PersonNameSettings />)
    const field = await screen.findByRole('textbox', { name: 'Name' })
    fireEvent.change(field, { target: { value: '  Test Person ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(update).toHaveBeenCalledWith({ personName: 'Test Person' }))
    await waitFor(() =>
      expect((screen.getByRole('textbox', { name: 'Name' }) as HTMLInputElement).value).toBe(
        'Test Person',
      ),
    )
    fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(update).toHaveBeenLastCalledWith({ personName: null }))
  })

  it('refuses a name over 40 characters without calling the server', async () => {
    const settings = createFakeServerSettings()
    const update = vi.spyOn(settings, 'update')
    withServer(settings, <PersonNameSettings />)
    const field = await screen.findByRole('textbox', { name: 'Name' })
    fireEvent.change(field, { target: { value: 'x'.repeat(41) } })
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true)
    expect(update).not.toHaveBeenCalled()
  })

  it('shows the update notice, not a field, on a server that cannot store a name', async () => {
    withServer(withoutName(), <PersonNameSettings />)
    expect(await screen.findByText(/newer Maru/i)).toBeTruthy()
    expect(screen.queryByRole('textbox', { name: 'Name' })).toBeNull()
  })
})

describe('first-run name prompt', () => {
  it('prefills the local account name and saves it', async () => {
    Object.assign(window, { maru: { localAccountName: vi.fn(async () => 'Test Person') } })
    const settings = createFakeServerSettings()
    const update = vi.spyOn(settings, 'update')
    withServer(settings, <PersonNamePrompt />)
    expect(await screen.findByText('What should your bots call you?')).toBeTruthy()
    await waitFor(() =>
      expect((screen.getByRole('textbox', { name: 'Name' }) as HTMLInputElement).value).toBe(
        'Test Person',
      ),
    )
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(update).toHaveBeenCalledWith({ personName: 'Test Person' }))
  })

  it('can be skipped, and stays away once a name is set or the server is old', async () => {
    const settings = createFakeServerSettings()
    const first = withServer(settings, <PersonNamePrompt />)
    fireEvent.click(await screen.findByRole('button', { name: 'Not now' }))
    expect(screen.queryByText('What should your bots call you?')).toBeNull()
    first.unmount()

    await settings.update({ personName: 'Test Person' })
    const second = withServer(settings, <PersonNamePrompt />)
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(screen.queryByText('What should your bots call you?')).toBeNull()
    second.unmount()

    withServer(withoutName(), <PersonNamePrompt />)
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(screen.queryByText('What should your bots call you?')).toBeNull()
  })
})

describe('person name patch', () => {
  it('accepts a trimmed one-line name or null and refuses the rest', () => {
    expect(parseDefaultsPatch({ personName: 'Test Person' })).toEqual({ personName: 'Test Person' })
    expect(parseDefaultsPatch({ personName: null })).toEqual({ personName: null })
    expect(parseDefaultsPatch({ personName: ' Test ' })).toBeNull()
    expect(parseDefaultsPatch({ personName: '' })).toBeNull()
    expect(parseDefaultsPatch({ personName: 'a\nb' })).toBeNull()
    expect(parseDefaultsPatch({ personName: 'x'.repeat(41) })).toBeNull()
  })
})
