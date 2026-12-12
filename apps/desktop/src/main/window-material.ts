import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type { IpcMain, WebContents } from 'electron'
import {
  APP_RELAUNCH_CHANNEL,
  DEFAULT_WINDOW_LOOK,
  WINDOW_MATERIAL_CHANNEL,
  isResolvedTheme,
  isWindowMaterial,
  type WindowLook,
  type WindowMaterial,
} from '../shared/window-material'
import { applyWindowMaterial } from './window'

interface WindowLookStore {
  load(): WindowLook
  save(look: WindowLook): void
}

export function createWindowLookStore(file: string): WindowLookStore {
  return {
    load() {
      try {
        const raw = JSON.parse(readFileSync(file, 'utf8')) as Partial<
          Record<keyof WindowLook, unknown>
        >
        return {
          material: isWindowMaterial(raw.material) ? raw.material : DEFAULT_WINDOW_LOOK.material,
          theme: isResolvedTheme(raw.theme) ? raw.theme : DEFAULT_WINDOW_LOOK.theme,
        }
      } catch {
        return DEFAULT_WINDOW_LOOK
      }
    },
    save(look) {
      mkdirSync(dirname(file), { recursive: true })
      writeFileSync(file, `${JSON.stringify(look, null, 2)}\n`, 'utf8')
    },
  }
}

type LookWindow = {
  setBackgroundColor(color: string): void
  isDestroyed(): boolean
  readonly webContents: unknown
}

type WindowMaterialDeps = {
  readonly ipcMain: Pick<IpcMain, 'handle' | 'removeHandler'>
  readonly platform: NodeJS.Platform
  readonly store: WindowLookStore
  readonly mainWindow: () => {
    readonly window: LookWindow
    readonly builtWith: WindowMaterial
  } | null
  readonly fromSender: (sender: WebContents) => LookWindow | null
  readonly relaunch: () => void
}

export function registerWindowMaterialIpc(deps: WindowMaterialDeps): () => void {
  let saved = deps.store.load()

  deps.ipcMain.handle(
    WINDOW_MATERIAL_CHANNEL,
    ({ sender }, material: unknown, theme: unknown): WindowMaterial | null => {
      if (!isWindowMaterial(material) || !isResolvedTheme(theme)) return null
      const window = deps.fromSender(sender)
      if (!window || window.isDestroyed()) return null
      const look: WindowLook = { material, theme }
      const main = deps.mainWindow()
      if (main?.window !== window) {
        applyWindowMaterial(window, 'transparent', look, deps.platform)
        return null
      }
      applyWindowMaterial(window, main.builtWith, look, deps.platform)
      if (saved.material !== look.material || saved.theme !== look.theme) {
        deps.store.save(look)
        saved = look
      }
      return deps.platform === 'darwin' ? main.builtWith : null
    },
  )

  deps.ipcMain.handle(APP_RELAUNCH_CHANNEL, ({ sender }) => {
    const main = deps.mainWindow()
    if (!main || main.window.isDestroyed() || sender !== main.window.webContents) return
    deps.relaunch()
  })

  return () => {
    deps.ipcMain.removeHandler(WINDOW_MATERIAL_CHANNEL)
    deps.ipcMain.removeHandler(APP_RELAUNCH_CHANNEL)
  }
}
