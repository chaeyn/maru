import type { BrowserWindow, Clipboard, IpcMain, NativeImage } from 'electron'
import {
  CLIPBOARD_CHANNELS,
  CLIPBOARD_MAX_CHARS,
  CLIPBOARD_MAX_IMAGE_BYTES,
} from '../../shared/clipboard'

type IpcMainLike = Pick<IpcMain, 'handle' | 'removeHandler'>

type ImageFileBytes = { ok: true; bytes: Buffer } | { ok: false; error: string }

type ClipboardIpcDeps = {
  readonly ipc: IpcMainLike
  readonly clipboard: Pick<Clipboard, 'writeText' | 'readText'>
  readonly getWindow: () => BrowserWindow | null
  readonly decodeImage: (bytes: Buffer) => Pick<NativeImage, 'isEmpty' | 'toPNG'>
  readonly writePng: (png: Buffer) => Promise<void>
  readonly readImageFile?: (raw: string) => Promise<ImageFileBytes>
}

function fromAppWindow(getWindow: () => BrowserWindow | null, sender: unknown): boolean {
  const main = getWindow()
  if (main !== null && !main.isDestroyed() && sender === main.webContents) return true
  try {
    return (sender as { getType?: () => string }).getType?.() === 'window'
  } catch {
    return false
  }
}

async function imageBytesOf(
  raw: unknown,
  readImageFile: ClipboardIpcDeps['readImageFile'],
): Promise<Buffer> {
  if (typeof raw !== 'object' || raw === null) throw new Error('Invalid image')
  const source = raw as { path?: unknown; bytes?: unknown }
  if (typeof source.path === 'string') {
    if (!readImageFile) throw new Error('Cannot read files')
    const file = await readImageFile(source.path)
    if (!file.ok) throw new Error(file.error)
    return file.bytes
  }
  if (source.bytes instanceof Uint8Array) {
    return Buffer.from(source.bytes.buffer, source.bytes.byteOffset, source.bytes.byteLength)
  }
  throw new Error('Invalid image')
}

export function registerClipboardIpc({
  ipc,
  clipboard,
  getWindow,
  decodeImage,
  writePng,
  readImageFile,
}: ClipboardIpcDeps): () => void {
  ipc.handle(CLIPBOARD_CHANNELS.writeText, (event, raw: unknown) => {
    if (!fromAppWindow(getWindow, event.sender)) throw new Error('Unknown sender.')
    if (typeof raw !== 'string' || raw.length > CLIPBOARD_MAX_CHARS) {
      throw new Error('Invalid copy')
    }
    clipboard.writeText(raw)
  })

  ipc.handle(CLIPBOARD_CHANNELS.readText, (event) => {
    if (!fromAppWindow(getWindow, event.sender)) throw new Error('Unknown sender.')
    return clipboard.readText()
  })

  ipc.handle(CLIPBOARD_CHANNELS.writeImage, async (event, raw: unknown) => {
    if (!fromAppWindow(getWindow, event.sender)) throw new Error('Unknown sender.')
    const bytes = await imageBytesOf(raw, readImageFile)
    if (bytes.byteLength === 0 || bytes.byteLength > CLIPBOARD_MAX_IMAGE_BYTES) {
      throw new Error('Image is too large to copy')
    }
    const image = decodeImage(bytes)
    if (image.isEmpty()) throw new Error('Not a supported image')
    await writePng(image.toPNG())
  })

  return () => {
    ipc.removeHandler(CLIPBOARD_CHANNELS.writeText)
    ipc.removeHandler(CLIPBOARD_CHANNELS.readText)
    ipc.removeHandler(CLIPBOARD_CHANNELS.writeImage)
  }
}
