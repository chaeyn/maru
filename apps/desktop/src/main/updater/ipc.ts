import type { BrowserWindow, IpcMain } from 'electron'
import { parseUpdaterSettings, UPDATER_CHANNELS, type UpdaterSnapshot } from '../../shared/updater'
import type { UpdaterService } from './service'

type IpcMainLike = Pick<IpcMain, 'handle' | 'removeHandler'>

type UpdaterIpcDeps = {
  ipc: IpcMainLike
  updater: UpdaterService
  getWindow: () => BrowserWindow | null
}

export function registerUpdaterIpc({ ipc, updater, getWindow }: UpdaterIpcDeps): () => void {
  const fromWindow = (sender: unknown) => {
    const window = getWindow()
    return window !== null && !window.isDestroyed() && sender === window.webContents
  }

  const push = (snapshot: UpdaterSnapshot) => {
    const window = getWindow()
    if (window && !window.isDestroyed()) window.webContents.send(UPDATER_CHANNELS.changed, snapshot)
  }

  const stopPush = updater.onChange(push)

  const handle = (
    channel: string,
    fn: (sender: unknown, ...args: unknown[]) => unknown | Promise<unknown>,
  ) => {
    ipc.handle(channel, (event, ...args) => {
      if (!fromWindow(event.sender)) throw new Error('Updater IPC is limited to the main window.')
      return fn(event.sender, ...args)
    })
  }

  handle(UPDATER_CHANNELS.get, () => updater.snapshot())
  handle(UPDATER_CHANNELS.settings, () => updater.settings())
  handle(UPDATER_CHANNELS.saveSettings, async (_sender, raw) => {
    const parsed = parseUpdaterSettings(raw)
    if (typeof parsed === 'string') throw new Error(parsed)
    return updater.saveSettings(parsed)
  })
  handle(UPDATER_CHANNELS.check, () => updater.check())
  handle(UPDATER_CHANNELS.restart, () => updater.restartToUpdate())
  handle(UPDATER_CHANNELS.updateServer, () => updater.updateServer())
  handle(UPDATER_CHANNELS.updateDevices, () => updater.updateDevices())
  handle(UPDATER_CHANNELS.updateDevice, (_sender, id) => {
    if (typeof id !== 'string' || id.length === 0) throw new Error('A device id is required.')
    return updater.updateDevice(id)
  })

  return () => {
    stopPush()
    for (const channel of Object.values(UPDATER_CHANNELS)) {
      if (channel === UPDATER_CHANNELS.changed) continue
      ipc.removeHandler(channel)
    }
  }
}
