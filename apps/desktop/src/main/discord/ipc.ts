import type { BrowserWindow, IpcMain } from 'electron'
import {
  DISCORD_PRESENCE_CHANNELS,
  parseDiscordPresenceSettings,
  type DiscordPresenceSnapshot,
} from '../../shared/discord-presence'
import { broadcastToWindows } from '../broadcast'
import type { DiscordPresenceSettingsStore } from './settings'

type IpcMainLike = Pick<IpcMain, 'handle' | 'removeHandler'>

type DiscordPresenceIpcDeps = {
  ipc: IpcMainLike
  store: DiscordPresenceSettingsStore
  getWindow: () => BrowserWindow | null
  available: boolean
  setEnabled: (enabled: boolean) => void
}

function fromAppWindow(getWindow: () => BrowserWindow | null, sender: unknown): boolean {
  const main = getWindow()
  if (main !== null && !main.isDestroyed() && sender === main.webContents) return true
  try {
    return (sender as { getType?: () => string }).getType?.() === 'window'
  } catch {
    return false
  }
}

export function registerDiscordPresenceIpc(deps: DiscordPresenceIpcDeps): () => void {
  const snapshot = (): DiscordPresenceSnapshot => ({
    available: deps.available,
    enabled: deps.store.current().enabled,
  })
  const publish = (saved: DiscordPresenceSnapshot) => {
    const main = deps.getWindow()
    broadcastToWindows(
      DISCORD_PRESENCE_CHANNELS.changed,
      [saved],
      main && !main.isDestroyed() ? main.webContents : null,
    )
  }

  deps.ipc.handle(DISCORD_PRESENCE_CHANNELS.get, () => snapshot())
  deps.ipc.handle(DISCORD_PRESENCE_CHANNELS.save, async (event, raw: unknown) => {
    if (!fromAppWindow(deps.getWindow, event.sender)) throw new Error('Unknown sender.')
    const parsed = parseDiscordPresenceSettings(raw)
    if (typeof parsed === 'string') throw new Error(parsed)
    const saved = await deps.store.save(parsed)
    if (deps.available) deps.setEnabled(saved.enabled)
    const next = snapshot()
    publish(next)
    return next
  })

  return () => {
    deps.ipc.removeHandler(DISCORD_PRESENCE_CHANNELS.get)
    deps.ipc.removeHandler(DISCORD_PRESENCE_CHANNELS.save)
  }
}
