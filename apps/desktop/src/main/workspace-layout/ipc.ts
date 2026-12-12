import type { BrowserWindow, IpcMain } from 'electron'
import {
  WORKSPACE_LAYOUT_CHANNELS,
  parseWorkspaceLayoutPatch,
  type WorkspaceLayoutDocument,
  type WorkspaceLayoutGetResult,
} from '../../shared/workspace-layout'
import type { WorkspaceLayoutStore } from './store'

type IpcMainLike = Pick<IpcMain, 'handle' | 'removeHandler'>

type WorkspaceLayoutIpcDeps = {
  ipc: IpcMainLike
  store: WorkspaceLayoutStore
  getWindow: () => BrowserWindow | null
}

function fromWindow(getWindow: () => BrowserWindow | null, sender: unknown): boolean {
  const window = getWindow()
  return window !== null && !window.isDestroyed() && sender === window.webContents
}

export function registerWorkspaceLayoutIpc({
  ipc,
  store,
  getWindow,
}: WorkspaceLayoutIpcDeps): () => void {
  ipc.handle(WORKSPACE_LAYOUT_CHANNELS.get, async (event): Promise<WorkspaceLayoutGetResult> => {
    if (!fromWindow(getWindow, event.sender)) {
      return store.load()
    }
    return store.load()
  })

  ipc.handle(
    WORKSPACE_LAYOUT_CHANNELS.set,
    async (event, raw: unknown): Promise<WorkspaceLayoutDocument> => {
      if (!fromWindow(getWindow, event.sender)) {
        const { document } = await store.load()
        return document
      }
      const parsed = parseWorkspaceLayoutPatch(raw)
      if (typeof parsed === 'string') {
        const { document } = await store.load()
        return document
      }
      return store.applyPatch(parsed)
    },
  )

  return () => {
    ipc.removeHandler(WORKSPACE_LAYOUT_CHANNELS.get)
    ipc.removeHandler(WORKSPACE_LAYOUT_CHANNELS.set)
  }
}
