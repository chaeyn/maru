import { stat, readFile } from 'node:fs/promises'
import type { BrowserWindow, IpcMain } from 'electron'
import {
  ARTIFACT_IPC_CHANNELS,
  ARTIFACT_TEXT_MAX_BYTES,
  isArtifactMediaId,
  resolveArtifactFile,
  type ArtifactBytesResult,
  type ArtifactDocTextResult,
  type ArtifactTextResult,
} from '../shared/artifacts'
import { DocTextError } from '../../../server/src/doc-text/errors.js'
import { FILE_PREVIEW_OFFICE_MAX_BYTES, FILE_PREVIEW_READ_MAX_BYTES } from '../shared/file-preview'
import { docTextInWorker } from './docTextRunner'
import { registerArtifactFolderSave, type ArtifactFolderSaveDeps } from './artifactFolderSave'

type IpcMainLike = Pick<IpcMain, 'handle' | 'removeHandler'>

type ArtifactIpcDeps = {
  ipc: IpcMainLike
  getWindow: () => BrowserWindow | null
  resolve: (mediaId: string) => Promise<string | null | { error: string }>
  readFile?: (path: string) => Promise<Uint8Array>
  sizeOf?: (path: string) => Promise<number>
  docText?: (bytes: Uint8Array) => Promise<string>
  chooseSavePath?: ArtifactFolderSaveDeps['chooseSavePath']
  writeFile?: ArtifactFolderSaveDeps['writeFile']
}

function fromAppWindow(getWindow: () => BrowserWindow | null, sender: unknown): boolean {
  const window = getWindow()
  if (window && !window.isDestroyed() && sender === window.webContents) return true
  try {
    return (sender as { getType?: () => string }).getType?.() === 'window'
  } catch {
    return false
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export function registerArtifactIpc({
  ipc,
  getWindow,
  resolve,
  readFile: read = readFile,
  sizeOf = async (path) => (await stat(path)).size,
  docText = docTextInWorker,
  chooseSavePath,
  writeFile,
}: ArtifactIpcDeps): () => void {
  ipc.handle(
    ARTIFACT_IPC_CHANNELS.readText,
    async (event, raw: unknown): Promise<ArtifactTextResult> => {
      if (!fromAppWindow(getWindow, event.sender)) return { ok: false, error: 'Not allowed.' }
      if (!isArtifactMediaId(raw)) return { ok: false, error: 'Unknown page.' }
      const located = await resolveArtifactFile(resolve, raw)
      if (!('path' in located)) return { ok: false, error: located.error }
      const path = located.path
      let size: number
      try {
        size = await sizeOf(path)
      } catch {
        return { ok: false, error: 'This page could not be loaded.' }
      }
      if (size > ARTIFACT_TEXT_MAX_BYTES) {
        return { ok: false, error: 'This file is too large to copy (5 MB at most).' }
      }
      try {
        const bytes = new Uint8Array(await read(path))
        if (bytes.byteLength > ARTIFACT_TEXT_MAX_BYTES) {
          return { ok: false, error: 'This file is too large to copy (5 MB at most).' }
        }
        return { ok: true, text: new TextDecoder().decode(bytes) }
      } catch (error) {
        return { ok: false, error: messageOf(error) }
      }
    },
  )

  ipc.handle(
    ARTIFACT_IPC_CHANNELS.readBytes,
    async (event, raw: unknown, rawMax: unknown): Promise<ArtifactBytesResult> => {
      if (!fromAppWindow(getWindow, event.sender)) return { ok: false, error: 'Not allowed.' }
      if (!isArtifactMediaId(raw)) return { ok: false, error: 'Unknown file.' }
      const max =
        typeof rawMax === 'number' && Number.isFinite(rawMax) && rawMax > 0
          ? Math.min(Math.floor(rawMax), FILE_PREVIEW_READ_MAX_BYTES)
          : FILE_PREVIEW_READ_MAX_BYTES
      const located = await resolveArtifactFile(resolve, raw)
      if (!('path' in located)) return { ok: false, error: located.error }
      const tooLarge: ArtifactBytesResult = {
        ok: false,
        error: 'This file is too large to preview.',
        tooLarge: true,
      }
      try {
        if ((await sizeOf(located.path)) > max) return tooLarge
        const bytes = new Uint8Array(await read(located.path))
        return bytes.byteLength > max ? tooLarge : { ok: true, bytes }
      } catch (error) {
        return { ok: false, error: messageOf(error) }
      }
    },
  )

  ipc.handle(
    ARTIFACT_IPC_CHANNELS.readDocText,
    async (event, raw: unknown): Promise<ArtifactDocTextResult> => {
      if (!fromAppWindow(getWindow, event.sender)) return { ok: false, error: 'Not allowed.' }
      if (!isArtifactMediaId(raw)) return { ok: false, error: 'Unknown file.' }
      const located = await resolveArtifactFile(resolve, raw)
      if (!('path' in located)) return { ok: false, error: located.error }
      const tooLarge: ArtifactDocTextResult = {
        ok: false,
        error: 'This file is too large to preview.',
        tooLarge: true,
      }
      try {
        if ((await sizeOf(located.path)) > FILE_PREVIEW_OFFICE_MAX_BYTES) return tooLarge
        const bytes = await read(located.path)
        if (bytes.byteLength > FILE_PREVIEW_OFFICE_MAX_BYTES) return tooLarge
        return { ok: true, text: await docText(bytes) }
      } catch (error) {
        if (error instanceof DocTextError) {
          return {
            ok: false,
            error: `${error.message.charAt(0).toUpperCase()}${error.message.slice(1)}.`,
          }
        }
        return { ok: false, error: 'The text could not be read.' }
      }
    },
  )

  const stopSave = registerArtifactFolderSave({
    ipc,
    getWindow,
    resolve,
    readFile: read,
    ...(chooseSavePath ? { chooseSavePath } : {}),
    ...(writeFile ? { writeFile } : {}),
  })

  return () => {
    ipc.removeHandler(ARTIFACT_IPC_CHANNELS.readText)
    ipc.removeHandler(ARTIFACT_IPC_CHANNELS.readBytes)
    ipc.removeHandler(ARTIFACT_IPC_CHANNELS.readDocText)
    stopSave()
  }
}
