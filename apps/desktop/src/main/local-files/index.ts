import { execFile } from 'node:child_process'
import { app, dialog, ipcMain, shell, type BrowserWindow } from 'electron'
import { registerLocalFilesIpc, type MediaResult } from './ipc'
import { placeOpenCopy } from './cache'

type RegisterLocalFilesDeps = {
  getWindow: () => BrowserWindow | null
  serverMedia?: (ref: string) => Promise<MediaResult>
  cacheDir?: string
}

function chooseApp(window: BrowserWindow | null) {
  return async (path: string): Promise<string> => {
    if (process.platform === 'win32') {
      return new Promise((resolve) => {
        execFile('rundll32.exe', ['shell32.dll,OpenAs_RunDLL', path], (error) =>
          resolve(error ? error.message : ''),
        )
      })
    }
    if (process.platform !== 'darwin') return 'Choosing an app is not supported here.'
    const options = {
      defaultPath: '/Applications',
      properties: ['openFile' as const],
      filters: [{ name: 'Applications', extensions: ['app'] }],
    }
    const picked = window
      ? await dialog.showOpenDialog(window, options)
      : await dialog.showOpenDialog(options)
    const application = picked.filePaths[0]
    if (picked.canceled || !application) return ''
    return new Promise((resolve) => {
      execFile('open', ['-a', application, path], (error) => resolve(error ? error.message : ''))
    })
  }
}

export function registerLocalFiles(deps: RegisterLocalFilesDeps): () => void {
  return registerLocalFilesIpc({
    ipc: ipcMain,
    getWindow: deps.getWindow,
    openPath: (path) => shell.openPath(path),
    showItemInFolder: (path) => shell.showItemInFolder(path),
    chooseSavePath: async (name) => {
      const window = deps.getWindow()
      const options = { defaultPath: name }
      const result = window
        ? await dialog.showSaveDialog(window, options)
        : await dialog.showSaveDialog(options)
      return result.canceled ? null : (result.filePath ?? null)
    },
    chooseApp: chooseApp(deps.getWindow()),
    downloadsDir: () => app.getPath('downloads'),
    ...(deps.serverMedia ? { serverMedia: deps.serverMedia } : {}),
    ...(deps.cacheDir
      ? {
          openCopy: (cachedPath: string, name?: string) =>
            placeOpenCopy(deps.cacheDir as string, cachedPath, name),
        }
      : {}),
  })
}

export { readLocalImageBytes } from './image-bytes'
