// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { LOCAL_LOCATION } from '../../shared/runs'
import type { ServerInstallOutcome, SetupSnapshot } from '../../shared/setup'
import { setVaultApi } from '../notes/client'
import { createMemoryVault } from '../notes/memory'
import { SetupCheckSettings } from './SetupCheckSettings'
import { UiProvider } from './ui'

const SEMANTIC_DOWN =
  'Notes semantic search: the embeddings server does not answer; keyword search is used.'

afterEach(() => {
  cleanup()
  setVaultApi(null)
  delete (window as { maru?: unknown }).maru
})

const SNAPSHOT: SetupSnapshot = {
  homebrewInstallCommand:
    '/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"',
  openOnLaunch: true,
  pairedServer: null,
  locations: [
    {
      location: LOCAL_LOCATION,
      label: 'This Mac',
      probe: {
        os: 'darwin',
        packageManager: 'brew',
        tools: {
          tmux: false,
        },
        background: [],
        problem: null,
      },
      rows: [
        {
          id: 'tmux',
          label: 'tmux',
          why: 'Runs and lasting terminals need a tmux session on the host.',
          level: 'required',
          present: false,
          command: 'brew install tmux',
          needsHomebrew: false,
        },
      ],
      server: { installed: false, version: null },
    },
  ],
}

function renderSetup(
  snapshot: SetupSnapshot = SNAPSHOT,
  installServer: (location: string) => Promise<ServerInstallOutcome> = async () => ({
    kind: 'paired',
    url: 'ws://127.0.0.1:8787',
    installed: true,
  }),
) {
  const progress = new Set<(line: string) => void>()
  const setup = {
    snapshot: vi.fn(async () => snapshot),
    install: vi.fn(async () => ({ ok: true as const, stdout: '' })),
    dismiss: vi.fn(async () => undefined),
    copy: vi.fn(async () => undefined),
    installServer: vi.fn(async (location: string) => {
      for (const listener of progress) listener('maru install: target=server')
      return installServer(location)
    }),
    cancelServerInstall: vi.fn(async () => undefined),
    onServerInstallProgress: vi.fn((listener: (line: string) => void) => {
      progress.add(listener)
      return () => {
        progress.delete(listener)
      }
    }),
  }
  ;(window as unknown as { maru: { setup: typeof setup } }).maru = { setup }
  render(
    <UiProvider container={null}>
      <SetupCheckSettings />
    </UiProvider>,
  )
  return setup
}

describe('SetupCheckSettings', () => {
  it('lists missing required tools with Install and Copy command', async () => {
    const setup = renderSetup()
    expect(await screen.findByRole('heading', { name: 'This Mac' })).toBeTruthy()
    expect(screen.getByText('tmux')).toBeTruthy()
    expect(screen.getByText('brew install tmux')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Install' })).toBeTruthy()
    expect(screen.getAllByRole('button', { name: 'Copy command' }).length).toBeGreaterThan(0)

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Install' }))
    })
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText(/brew install tmux/)).toBeTruthy()
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: 'Install' }))
    })
    expect(setup.install).toHaveBeenCalledWith({
      location: LOCAL_LOCATION,
      command: 'brew install tmux',
    })
  })

  it('shows background install progress and the failure reason, with the command to run by hand', async () => {
    const local = SNAPSHOT.locations[0]
    if (!local) throw new Error('snapshot has no location')
    renderSetup({
      ...SNAPSHOT,
      locations: [
        {
          ...local,
          probe: {
            ...local.probe,
            background: [
              {
                id: 'tmux',
                version: null,
                state: 'installing',
                reason: null,
                command: 'brew install tmux',
              },
              {
                id: 'cua-driver',
                version: '0.60.2',
                state: 'failed',
                reason: 'The cua-driver 0.62.1 installer exited with code 22.',
                command: 'CUA_DRIVER_RS_VERSION=0.62.1 install',
              },
              { id: 'tmux', version: '3.4', state: 'present', reason: null, command: null },
            ],
          },
        },
      ],
    })
    expect(await screen.findByText('Installing tmux in the background…')).toBeTruthy()
    expect(
      screen.getByText(
        'The background install of cua-driver failed. The cua-driver 0.62.1 installer exited with code 22.',
      ),
    ).toBeTruthy()
    expect(screen.getByText('CUA_DRIVER_RS_VERSION=0.62.1 install')).toBeTruthy()
    expect(screen.getAllByRole('status')).toHaveLength(2)
  })

  it('installs Maru Server after confirming, shows the installer output, and reports pairing', async () => {
    const setup = renderSetup()
    const installButton = await screen.findByRole('button', { name: 'Install Maru Server' })
    await act(async () => {
      fireEvent.click(installButton)
    })
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('sh install.sh --server --service')).toBeTruthy()
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: 'Install' }))
    })
    expect(setup.installServer).toHaveBeenCalledWith(LOCAL_LOCATION)
    expect(await screen.findByText(/Installed and paired/)).toBeTruthy()
    expect(screen.getByLabelText('Installer output').textContent).toContain(
      'maru install: target=server',
    )
    expect(screen.queryByRole('button', { name: 'Install Maru Server' })).toBeNull()
  })

  it('shows the installer error and keeps Install available', async () => {
    renderSetup(SNAPSHOT, async () => ({
      kind: 'failed',
      reason: 'Maru Server needs Node 24 or newer; node is 20.1.0. Upgrade Node and re-run.',
    }))
    const installButton = await screen.findByRole('button', { name: 'Install Maru Server' })
    await act(async () => {
      fireEvent.click(installButton)
    })
    const confirm = within(await screen.findByRole('dialog')).getByRole('button', {
      name: 'Install',
    })
    await act(async () => {
      fireEvent.click(confirm)
    })
    expect((await screen.findByRole('alert')).textContent).toContain('needs Node 24 or newer')
    expect(screen.getByRole('button', { name: 'Install Maru Server' })).toBeTruthy()
  })

  it('offers pairing instead of an install when Maru Server is already installed', async () => {
    const installed: SetupSnapshot = {
      ...SNAPSHOT,
      locations: SNAPSHOT.locations.map((location) => ({
        ...location,
        server: { installed: true, version: 'release v0.9.0' },
      })),
    }
    const setup = renderSetup(installed, async () => ({
      kind: 'paired',
      url: 'ws://127.0.0.1:8787',
      installed: false,
    }))
    expect(await screen.findByText('Installed')).toBeTruthy()
    expect(screen.getByText('release v0.9.0')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Install Maru Server' })).toBeNull()
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Pair this computer' }))
    })
    expect(setup.installServer).toHaveBeenCalledWith(LOCAL_LOCATION)
    expect(await screen.findByText('Paired with Maru Server on this computer.')).toBeTruthy()
  })

  it('cancels a running install', async () => {
    let finish: (outcome: ServerInstallOutcome) => void = () => undefined
    const setup = renderSetup(
      SNAPSHOT,
      () => new Promise<ServerInstallOutcome>((resolve) => (finish = resolve)),
    )
    setup.cancelServerInstall.mockImplementation(async () => {
      finish({ kind: 'cancelled' })
      return undefined
    })
    const installButton = await screen.findByRole('button', { name: 'Install Maru Server' })
    await act(async () => {
      fireEvent.click(installButton)
    })
    const confirm = within(await screen.findByRole('dialog')).getByRole('button', {
      name: 'Install',
    })
    await act(async () => {
      fireEvent.click(confirm)
    })
    expect(screen.getByText(/This can take a few minutes/)).toBeTruthy()
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    })
    expect(setup.cancelServerInstall).toHaveBeenCalled()
    expect(await screen.findByText(/Install cancelled/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Install Maru Server' })).toBeTruthy()
  })

  it('explains when the desktop bridge is missing', async () => {
    render(
      <UiProvider container={null}>
        <SetupCheckSettings />
      </UiProvider>,
    )
    expect(await screen.findByText('Setup check needs the desktop app.')).toBeTruthy()
  })
})

describe('Setup check: notes semantic search', () => {
  it('shows one line when the embeddings server does not answer', async () => {
    setVaultApi(createMemoryVault(undefined, true))
    renderSetup()
    expect((await screen.findByText(SEMANTIC_DOWN)).getAttribute('role')).toBe('status')
  })

  it('shows nothing when no embeddings server is set', async () => {
    setVaultApi(createMemoryVault())
    renderSetup()
    await screen.findByText('Maru Server')
    await act(async () => {})
    expect(screen.queryByText(SEMANTIC_DOWN)).toBeNull()
  })
})
