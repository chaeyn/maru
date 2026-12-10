import type { BrowserWindow, IpcMain } from 'electron'
import {
  FIRST_RUN_CHANNELS,
  NO_FIRST_RUN_DETECTION,
  type FirstRunDetection,
} from '../../shared/first-run'

export type FirstRunIpcDeps = {
  ipc: Pick<IpcMain, 'handle' | 'removeHandler'>
  getWindow(): BrowserWindow | null
  detect(): Promise<FirstRunDetection>
}

export function registerFirstRunIpc({ ipc, getWindow, detect }: FirstRunIpcDeps): () => void {
  ipc.handle(FIRST_RUN_CHANNELS.detect, async (event): Promise<FirstRunDetection> => {
    const window = getWindow()
    if (window === null || window.isDestroyed() || event.sender !== window.webContents) {
      return NO_FIRST_RUN_DETECTION
    }
    return detect()
  })
  return () => ipc.removeHandler(FIRST_RUN_CHANNELS.detect)
}
