import type { BrowserWindow, IpcMain } from 'electron'
import {
  parseConnectInput,
  parseConnectionId,
  parseConnectionUpdate,
  parseConnectorUpdate,
  parseCustomConnector,
  parseQuery,
  parseSlug,
  SERVER_CONNECTORS_CHANNELS,
  type ServerCatalogResult,
  type ServerConnectorResult,
  type ServerConnectorsSnapshot,
} from '../../shared/server-connectors'
import { broadcastToWindows } from '../broadcast'
import type { ServerConnectorsService } from './connectors'

type IpcMainLike = Pick<IpcMain, 'handle' | 'removeHandler'>

type ServerConnectorsIpcDeps = {
  ipc: IpcMainLike
  service: ServerConnectorsService
  getWindow: () => BrowserWindow | null
}

const UNKNOWN_SENDER = { ok: false, error: 'Unknown sender.' } as const

function refused(error: string): ServerConnectorResult {
  return { ok: false, error }
}

export function registerServerConnectorsIpc({
  ipc,
  service,
  getWindow,
}: ServerConnectorsIpcDeps): () => void {
  const fromWindow = (sender: unknown) => {
    const window = getWindow()
    if (window !== null && !window.isDestroyed() && sender === window.webContents) return true
    const contents = sender as { getType?: () => string }
    try {
      return contents.getType?.() === 'window'
    } catch {
      return false
    }
  }

  const offChange = service.onChange((snapshot) => {
    const main = getWindow()
    broadcastToWindows(
      SERVER_CONNECTORS_CHANNELS.changed,
      [snapshot],
      main && !main.isDestroyed() ? main.webContents : null,
    )
  })

  const handle = <T>(
    channel: string,
    parse: (raw: unknown) => T | null,
    invalid: string,
    run: (input: T) => Promise<ServerConnectorResult>,
  ) =>
    ipc.handle(channel, async (event, raw: unknown): Promise<ServerConnectorResult> => {
      if (!fromWindow(event.sender)) return UNKNOWN_SENDER
      const input = parse(raw)
      return input === null ? refused(invalid) : run(input)
    })

  ipc.handle(SERVER_CONNECTORS_CHANNELS.snapshot, (): ServerConnectorsSnapshot =>
    service.snapshot(),
  )
  ipc.handle(
    SERVER_CONNECTORS_CHANNELS.catalog,
    async (event, raw: unknown): Promise<ServerCatalogResult> => {
      if (!fromWindow(event.sender)) return UNKNOWN_SENDER
      const query = parseQuery(raw)
      return query === null ? { ok: false, error: 'Invalid search.' } : service.catalog(query)
    },
  )
  handle(SERVER_CONNECTORS_CHANNELS.install, parseSlug, 'Unknown plugin.', service.install)
  handle(
    SERVER_CONNECTORS_CHANNELS.add,
    parseCustomConnector,
    'Check the connector fields.',
    service.add,
  )
  handle(
    SERVER_CONNECTORS_CHANNELS.update,
    parseConnectorUpdate,
    'Invalid connector change.',
    service.update,
  )
  handle(SERVER_CONNECTORS_CHANNELS.remove, parseSlug, 'Unknown connector.', service.remove)
  handle(
    SERVER_CONNECTORS_CHANNELS.connect,
    parseConnectInput,
    'Check the account fields.',
    service.connect,
  )
  handle(
    SERVER_CONNECTORS_CHANNELS.updateConnection,
    parseConnectionUpdate,
    'Invalid account change.',
    service.updateConnection,
  )
  handle(SERVER_CONNECTORS_CHANNELS.signOut, parseConnectionId, 'Unknown account.', service.signOut)
  handle(SERVER_CONNECTORS_CHANNELS.test, parseConnectionId, 'Unknown account.', service.test)
  ipc.handle(SERVER_CONNECTORS_CHANNELS.cancel, (event) => {
    if (fromWindow(event.sender)) service.cancel()
  })
  ipc.handle(SERVER_CONNECTORS_CHANNELS.thisMac, async (event) =>
    fromWindow(event.sender) ? service.thisMac() : null,
  )

  return () => {
    offChange()
    for (const channel of Object.values(SERVER_CONNECTORS_CHANNELS)) {
      if (channel !== SERVER_CONNECTORS_CHANNELS.changed) ipc.removeHandler(channel)
    }
  }
}
