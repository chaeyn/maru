import { app, ipcMain, session, shell, type BrowserWindow } from 'electron'
import { join } from 'node:path'
import { createBrowserHistoryStore } from './history'
import { registerBrowserIpc } from './ipc'
import { configureBrowserPartition } from './partition'

type RegisterBrowserDeps = {
  userData: string
  getWindow: () => BrowserWindow | null
  chromeVersion?: string
}

export function registerBrowser(deps: RegisterBrowserDeps): () => void {
  const partition = configureBrowserPartition({
    session,
    app,
    chromeVersion: deps.chromeVersion ?? process.versions.chrome,
    artifactPreloadPath: join(__dirname, '../preload/artifactPrompt.js'),
    sendToHost: (host, channel, payload) => {
      if (!host.isDestroyed()) host.send(channel, payload)
    },
  })

  const onCreated = partition.onWebContentsCreated
  app.on('web-contents-created', onCreated)

  const store = createBrowserHistoryStore(join(deps.userData, 'browser-history.json'))
  const stopIpc = registerBrowserIpc({
    ipc: ipcMain,
    store,
    getWindow: deps.getWindow,
    openExternal: (url) => shell.openExternal(url),
    showItemInFolder: (path) => shell.showItemInFolder(path),
  })

  return () => {
    app.removeListener('web-contents-created', onCreated)
    partition.dispose()
    stopIpc()
  }
}
