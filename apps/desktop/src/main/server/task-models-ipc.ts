import type { BrowserWindow, IpcMain } from 'electron'
import {
  parseTaskImage,
  parseTaskPatch,
  TASK_MODEL_CHANNELS,
  type TaskModelsResult,
  type TaskModelsSnapshot,
} from '../../shared/task-models'
import { broadcastToWindows } from '../broadcast'
import type { TaskModelsService } from './task-models'

type IpcMainLike = Pick<IpcMain, 'handle' | 'removeHandler'>

type TaskModelsIpcDeps = {
  ipc: IpcMainLike
  service: TaskModelsService
  getWindow: () => BrowserWindow | null
}

const UNKNOWN_SENDER = { ok: false, error: 'Unknown sender.' } as const

export function registerTaskModelsIpc({ ipc, service, getWindow }: TaskModelsIpcDeps): () => void {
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
      TASK_MODEL_CHANNELS.changed,
      [snapshot],
      main && !main.isDestroyed() ? main.webContents : null,
    )
  })

  ipc.handle(TASK_MODEL_CHANNELS.snapshot, (): TaskModelsSnapshot => service.snapshot())
  ipc.handle(TASK_MODEL_CHANNELS.update, async (event, raw: unknown): Promise<TaskModelsResult> => {
    if (!fromWindow(event.sender)) return UNKNOWN_SENDER
    const patch = parseTaskPatch(raw)
    return patch ? service.update(patch) : { ok: false, error: 'Invalid task model change.' }
  })
  ipc.handle(
    TASK_MODEL_CHANNELS.updateImage,
    async (event, raw: unknown): Promise<TaskModelsResult> => {
      if (!fromWindow(event.sender)) return UNKNOWN_SENDER
      const image = parseTaskImage(raw)
      return image === undefined
        ? { ok: false, error: 'Invalid image model.' }
        : service.updateImage(image)
    },
  )

  return () => {
    offChange()
    for (const channel of [
      TASK_MODEL_CHANNELS.snapshot,
      TASK_MODEL_CHANNELS.update,
      TASK_MODEL_CHANNELS.updateImage,
    ]) {
      ipc.removeHandler(channel)
    }
  }
}
