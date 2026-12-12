import type {
  ConnectionApi,
  MaruServerReach,
  MaruServerStatus,
  MaruServerView,
} from '../../shared/connection'

type FakeConnectionState = 'off' | 'connected' | 'refused' | 'moved' | 'moved-ssh'

const MOVED_AT = '2026-01-02T03:04:05.000Z'

const REACH: MaruServerReach = { kind: 'address', url: 'wss://maru.example.com' }

function initialView(state: FakeConnectionState): MaruServerView {
  if (state === 'connected') return { reach: REACH, status: { kind: 'connected' } }
  if (state === 'refused') {
    return {
      reach: REACH,
      status: {
        kind: 'refused',
        code: 'revoked',
        reason: 'This device was revoked on the server. Pair it again to reconnect.',
      },
    }
  }
  if (state === 'moved' || state === 'moved-ssh') {
    return {
      reach: REACH,
      status: {
        kind: 'moved',
        moved: {
          name: 'Home server',
          address: state === 'moved' ? 'wss://home.example.com' : null,
          at: MOVED_AT,
        },
      },
    }
  }
  return { reach: null, status: { kind: 'off' } }
}

export function createFakeConnection(state: FakeConnectionState): ConnectionApi {
  let view = initialView(state)
  const listeners = new Set<(next: MaruServerView) => void>()
  const set = (next: MaruServerView) => {
    view = next
    for (const listener of listeners) listener(next)
    return next
  }
  return {
    maruServer: {
      get: async () => view,
      pair: async ({ url }) => ({
        ok: true,
        view: set({ reach: { kind: 'address', url }, status: { kind: 'connected' } }),
      }),
      remove: async () => set({ reach: null, status: { kind: 'off' } }),
      move: async (reach) => ({ ok: true, view: set({ reach, status: { kind: 'connected' } }) }),
      onChange: (listener) => {
        listeners.add(listener)
        return () => {
          listeners.delete(listener)
        }
      },
    },
  }
}

export function fakeServerStatus(query: URLSearchParams): MaruServerStatus {
  const wanted = query.get('fakeConnection')
  return wanted === 'off' || wanted === 'refused' || wanted === 'moved' || wanted === 'moved-ssh'
    ? initialView(wanted).status
    : { kind: 'connected' }
}

export function fakeConnectionState(query: URLSearchParams): FakeConnectionState {
  const wanted = query.get('fakeConnection')
  if (
    wanted === 'off' ||
    wanted === 'connected' ||
    wanted === 'refused' ||
    wanted === 'moved' ||
    wanted === 'moved-ssh'
  ) {
    return wanted
  }
  return query.get('fakeServer') === '1' ? 'connected' : 'off'
}
