import type { BrowserWindow, IpcMain, WebContents } from 'electron'
import {
  PANE_WINDOW_CHANNELS,
  parsePaneDockTarget,
  parsePaneWindowOpen,
} from '../../shared/pane-windows'
import type { PaneWindowManager } from './manager'

type IpcMainLike = Pick<IpcMain, 'handle' | 'removeHandler'>

type PaneWindowsIpcDeps = {
  ipc: IpcMainLike
  manager: PaneWindowManager
  getMainWindow: () => BrowserWindow | null
}

function fromAppWindow(
  getMainWindow: () => BrowserWindow | null,
  manager: PaneWindowManager,
  sender: WebContents,
): boolean {
  const main = getMainWindow()
  if (main && !main.isDestroyed() && sender === main.webContents) return true
  return manager.isPaneWindow(sender)
}

export function registerPaneWindowsIpc({
  ipc,
  manager,
  getMainWindow,
}: PaneWindowsIpcDeps): () => void {
  ipc.handle(PANE_WINDOW_CHANNELS.open, async (event, raw: unknown) => {
    if (!fromAppWindow(getMainWindow, manager, event.sender)) return
    const main = getMainWindow()
    if (!main || main.isDestroyed() || event.sender !== main.webContents) return
    const input = parsePaneWindowOpen(raw)
    if (!input) return
    manager.open(input)
  })

  ipc.handle(PANE_WINDOW_CHANNELS.dock, async (event, rawId: unknown, rawTarget: unknown) => {
    if (!fromAppWindow(getMainWindow, manager, event.sender)) return
    if (typeof rawId !== 'string' || rawId.length === 0) return
    manager.dock(rawId, parsePaneDockTarget(rawTarget))
  })

  ipc.handle(PANE_WINDOW_CHANNELS.closePane, async (event, rawId: unknown) => {
    if (!fromAppWindow(getMainWindow, manager, event.sender)) return
    if (typeof rawId !== 'string' || rawId.length === 0) return
    manager.closePane(rawId)
  })

  return () => {
    ipc.removeHandler(PANE_WINDOW_CHANNELS.open)
    ipc.removeHandler(PANE_WINDOW_CHANNELS.dock)
    ipc.removeHandler(PANE_WINDOW_CHANNELS.closePane)
  }
}
