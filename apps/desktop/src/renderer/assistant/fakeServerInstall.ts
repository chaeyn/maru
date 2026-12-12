import type { ServerInstallOutcome, SetupServerApi } from '../../shared/setup'

type FakeServerInstallMode = 'paired' | 'running' | 'fail'

const LINES = [
  'maru install: target=server os=Darwin arch=arm64 source=release v0.9.0',
  'maru install: source-archive=https://example.com/maru/archive/refs/tags/v0.9.0.tar.gz',
  'maru install: server-dir=/Users/test/.local/share/maru-server',
  'maru install: command=/Users/test/.local/bin/maru -> /Users/test/.local/share/maru-server/bin/maru',
  'added 412 packages in 38s',
]

const FAIL_REASON =
  'Maru Server needs Node 24 or newer; /usr/local/bin/node is 20.11.1. Upgrade Node and re-run.'

export function fakeServerInstallMode(query: URLSearchParams): FakeServerInstallMode {
  const mode = query.get('fakeServerInstall')
  return mode === 'running' || mode === 'fail' ? mode : 'paired'
}

export function createFakeServerInstall(mode: FakeServerInstallMode): SetupServerApi {
  const listeners = new Set<(line: string) => void>()
  let cancel: (() => void) | null = null
  return {
    installServer: () =>
      new Promise<ServerInstallOutcome>((resolve) => {
        cancel = () => resolve({ kind: 'cancelled' })
        for (const line of LINES) for (const listener of listeners) listener(line)
        if (mode === 'running') return
        if (mode === 'fail') {
          for (const listener of listeners) listener(`maru install: ${FAIL_REASON}`)
          resolve({ kind: 'failed', reason: FAIL_REASON })
          return
        }
        resolve({ kind: 'paired', url: 'ws://127.0.0.1:8787', installed: true })
      }),
    cancelServerInstall: async () => {
      cancel?.()
      cancel = null
    },
    onServerInstallProgress: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}
