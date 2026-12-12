import type { BrowserWindow, IpcMain } from 'electron'
import { broadcastToWindows } from '../broadcast'
import {
  BOT_APPEARANCE_CHANNELS,
  parseBotAppearanceOverride,
  type BotAppearanceMap,
  type BotAppearanceOverride,
} from '../../shared/bot-appearance'
import type { BotAppearanceStore } from './store'

type IpcMainLike = Pick<IpcMain, 'handle' | 'removeHandler'>

type BotAppearanceIpcDeps = {
  ipc: IpcMainLike
  store: BotAppearanceStore
  getWindow: () => BrowserWindow | null
  changes?: (listener: (map: BotAppearanceMap) => void) => () => void
}

function fromWindow(getWindow: () => BrowserWindow | null, sender: unknown): boolean {
  const window = getWindow()
  if (window !== null && !window.isDestroyed() && sender === window.webContents) return true
  const contents = sender as { getType?: () => string }
  try {
    return contents.getType?.() === 'window'
  } catch {
    return false
  }
}

export function registerBotAppearanceIpc({
  ipc,
  store,
  getWindow,
  changes,
}: BotAppearanceIpcDeps): () => void {
  const push = (map: BotAppearanceMap) => {
    const main = getWindow()
    broadcastToWindows(
      BOT_APPEARANCE_CHANNELS.changed,
      [map],
      main && !main.isDestroyed() ? main.webContents : null,
    )
  }

  const offChanges = changes?.(push) ?? (() => undefined)

  ipc.handle(BOT_APPEARANCE_CHANNELS.get, async (event) => {
    if (!fromWindow(getWindow, event.sender)) return {}
    return store.load()
  })

  ipc.handle(
    BOT_APPEARANCE_CHANNELS.set,
    async (event, agentIdRaw: unknown, overrideRaw: unknown): Promise<BotAppearanceMap> => {
      if (!fromWindow(getWindow, event.sender)) return store.load()
      if (typeof agentIdRaw !== 'string' || agentIdRaw.trim() === '' || agentIdRaw.length > 128) {
        return store.load()
      }
      const agentId = agentIdRaw.trim()
      let override: BotAppearanceOverride | null = null
      if (overrideRaw !== null) {
        const parsed = parseBotAppearanceOverride(overrideRaw)
        if (typeof parsed === 'string') return store.load()
        override = Object.keys(parsed).length === 0 ? null : parsed
      }
      const map = await store.set(agentId, override)
      push(map)
      return map
    },
  )

  return () => {
    offChanges()
    ipc.removeHandler(BOT_APPEARANCE_CHANNELS.get)
    ipc.removeHandler(BOT_APPEARANCE_CHANNELS.set)
  }
}
