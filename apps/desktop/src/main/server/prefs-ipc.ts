import type { BrowserWindow, IpcMain } from 'electron'
import {
  CLIENT_PREFS_CHANNELS,
  parseTeams,
  parseLocalClientPrefs,
  parsePins,
  type ClientPrefsSnapshot,
} from '../../shared/client-prefs'
import { broadcastToWindows } from '../broadcast'
import type { ServerHandover } from './handover'
import type { ServerPrefsService } from './prefs'

type IpcMainLike = Pick<IpcMain, 'handle' | 'removeHandler'>

type ClientPrefsIpcDeps = {
  ipc: IpcMainLike
  service: ServerPrefsService
  handover?: Pick<ServerHandover, 'offerLocal'>
  getWindow: () => BrowserWindow | null
}

export function registerClientPrefsIpc({
  ipc,
  service,
  handover,
  getWindow,
}: ClientPrefsIpcDeps): () => void {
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
      CLIENT_PREFS_CHANNELS.changed,
      [snapshot],
      main && !main.isDestroyed() ? main.webContents : null,
    )
  })

  ipc.handle(CLIENT_PREFS_CHANNELS.start, (event, raw: unknown): ClientPrefsSnapshot => {
    if (!fromWindow(event.sender)) return service.snapshot()
    const local = parseLocalClientPrefs(raw)
    if (local) {
      service.offerLocal(local)
      handover?.offerLocal(local)
    }
    return service.snapshot()
  })
  ipc.handle(CLIENT_PREFS_CHANNELS.setPins, async (event, raw: unknown): Promise<void> => {
    if (!fromWindow(event.sender)) return
    const pins = parsePins(raw)
    if (pins) await service.setPins(pins)
  })
  ipc.handle(CLIENT_PREFS_CHANNELS.setTeams, async (event, raw: unknown): Promise<void> => {
    if (!fromWindow(event.sender)) return
    const teams = parseTeams(raw)
    if (teams) await service.setTeams(teams)
  })

  return () => {
    offChange()
    for (const channel of [
      CLIENT_PREFS_CHANNELS.start,
      CLIENT_PREFS_CHANNELS.setPins,
      CLIENT_PREFS_CHANNELS.setTeams,
    ]) {
      ipc.removeHandler(channel)
    }
  }
}
