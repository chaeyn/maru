import type { BrowserWindow, IpcMain, WebContents } from 'electron'
import {
  BROWSER_CHANNELS,
  isExternalUrl,
  parseHistoryRecord,
  type BrowserHistoryEntry,
} from '../../shared/browser'
import { readDefaultBrowserName } from './default-browser'
import type { BrowserHistoryStore } from './history'

type IpcMainLike = Pick<IpcMain, 'handle' | 'removeHandler'>

type BrowserIpcDeps = {
  ipc: IpcMainLike
  store: BrowserHistoryStore
  getWindow: () => BrowserWindow | null
  openExternal: (url: string) => Promise<void>
  showItemInFolder: (path: string) => void
  platform?: NodeJS.Platform
}

function fromAppWindow(getWindow: () => BrowserWindow | null, sender: WebContents): boolean {
  const window = getWindow()
  if (window && !window.isDestroyed() && sender === window.webContents) return true
  return sender.getType() === 'window'
}

export function registerBrowserIpc({
  ipc,
  store,
  getWindow,
  openExternal,
  showItemInFolder,
  platform = process.platform,
}: BrowserIpcDeps): () => void {
  const pushHistory = async (entries: BrowserHistoryEntry[]): Promise<void> => {
    const window = getWindow()
    if (window && !window.isDestroyed()) {
      window.webContents.send(BROWSER_CHANNELS.historyChanged, entries)
    }
  }

  ipc.handle(BROWSER_CHANNELS.historyList, async (event) => {
    if (!fromAppWindow(getWindow, event.sender)) return []
    return store.list()
  })

  ipc.handle(BROWSER_CHANNELS.historyRecord, async (event, urlRaw: unknown, titleRaw: unknown) => {
    if (!fromAppWindow(getWindow, event.sender)) return store.list()
    const parsed = parseHistoryRecord(urlRaw, titleRaw)
    if (typeof parsed === 'string') return store.list()
    const entries = await store.record(parsed.url, parsed.title)
    await pushHistory(entries)
    return entries
  })

  ipc.handle(BROWSER_CHANNELS.historyClear, async (event) => {
    if (!fromAppWindow(getWindow, event.sender)) return store.list()
    const entries = await store.clear()
    await pushHistory(entries)
    return entries
  })

  ipc.handle(BROWSER_CHANNELS.openExternal, async (event, urlRaw: unknown) => {
    if (!fromAppWindow(getWindow, event.sender)) return false
    if (typeof urlRaw !== 'string' || !isExternalUrl(urlRaw)) return false
    try {
      await openExternal(urlRaw)
      return true
    } catch {
      return false
    }
  })

  ipc.handle(BROWSER_CHANNELS.showInFolder, async (event, pathRaw: unknown) => {
    if (!fromAppWindow(getWindow, event.sender)) return false
    if (typeof pathRaw !== 'string' || pathRaw.length === 0 || pathRaw.length > 4096) {
      return false
    }
    try {
      showItemInFolder(pathRaw)
      return true
    } catch {
      return false
    }
  })

  ipc.handle(BROWSER_CHANNELS.defaultBrowserName, async (event) => {
    if (!fromAppWindow(getWindow, event.sender)) return 'browser'
    return readDefaultBrowserName(platform)
  })

  return () => {
    ipc.removeHandler(BROWSER_CHANNELS.historyList)
    ipc.removeHandler(BROWSER_CHANNELS.historyRecord)
    ipc.removeHandler(BROWSER_CHANNELS.historyClear)
    ipc.removeHandler(BROWSER_CHANNELS.openExternal)
    ipc.removeHandler(BROWSER_CHANNELS.showInFolder)
    ipc.removeHandler(BROWSER_CHANNELS.defaultBrowserName)
  }
}
