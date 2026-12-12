import type { IpcMain, IpcMainInvokeEvent } from 'electron'
import { parseLocalFilePath } from '../../shared/local-files'
import {
  isUploadId,
  MEDIA_UPLOAD_CHANNELS,
  PASTE_MAX_BYTES,
  limitLabel,
  type ServerMediaUpload,
  type UploadProgress,
  type UploadRequest,
  type UploadSource,
} from '../../shared/media-upload'
import { t } from '../../shared/i18n'
import type { ServerMedia } from './media'

const PROGRESS_INTERVAL_MS = 100

const NAME_MAX = 200
const TYPE_MAX = 200

type Sender = Pick<
  IpcMainInvokeEvent['sender'],
  'send' | 'isDestroyed' | 'getType' | 'once' | 'off'
>

type MediaUploadIpcDeps = {
  ipc: Pick<IpcMain, 'handle' | 'removeHandler'>
  media: Pick<ServerMedia, 'upload' | 'cancel'>
  now?: () => number
}

function bytesOf(raw: unknown): Uint8Array | null {
  if (raw instanceof Uint8Array) return raw
  if (raw instanceof ArrayBuffer) return new Uint8Array(raw)
  return null
}

function typeOf(raw: unknown): string | null {
  return typeof raw === 'string' && raw.length <= TYPE_MAX && !/[\r\n]/.test(raw) ? raw : null
}

type Parsed = { ok: true; request: UploadRequest } | { ok: false; error: string }

export function parseUploadRequest(raw: unknown): Parsed {
  const invalid = { ok: false as const, error: 'Invalid upload' }
  if (typeof raw !== 'object' || raw === null) return invalid
  const { upload, source } = raw as { upload?: unknown; source?: unknown }
  if (!isUploadId(upload) || typeof source !== 'object' || source === null) return invalid
  const value = source as Record<string, unknown>
  const mimeType = typeOf(value.mimeType)
  if (mimeType === null) return invalid
  if (value.kind === 'path') {
    const path = parseLocalFilePath(value.path)
    return path
      ? { ok: true, request: { upload, source: { kind: 'path', path, mimeType } } }
      : invalid
  }
  if (value.kind !== 'bytes') return invalid
  const { name } = value
  const data = bytesOf(value.data)
  if (typeof name !== 'string' || name.trim() === '' || name.length > NAME_MAX || !data) {
    return invalid
  }
  if (data.byteLength > PASTE_MAX_BYTES) {
    return {
      ok: false,
      error: t('composer.upload.tooLarge', { name, limit: limitLabel(PASTE_MAX_BYTES) }),
    }
  }
  const bytes: UploadSource = { kind: 'bytes', name, mimeType, data }
  return { ok: true, request: { upload, source: bytes } }
}

export function registerMediaUploadIpc({
  ipc,
  media,
  now = Date.now,
}: MediaUploadIpcDeps): () => void {
  ipc.handle(
    MEDIA_UPLOAD_CHANNELS.start,
    async (event: { sender: Sender }, raw: unknown): Promise<ServerMediaUpload> => {
      const { sender } = event
      if (sender.getType() !== 'window') return { ok: false, error: 'Invalid upload' }
      const parsed = parseUploadRequest(raw)
      if (!parsed.ok) return parsed
      const { upload, source } = parsed.request
      const stop = () => media.cancel(upload)
      sender.once('destroyed', stop)
      let shownAt = Number.NEGATIVE_INFINITY
      const show = (progress: UploadProgress) => {
        if (!sender.isDestroyed()) sender.send(MEDIA_UPLOAD_CHANNELS.progress, progress)
      }
      try {
        return await media.upload(source, {
          id: upload,
          onProgress: (sent, total) => {
            const at = now()
            if (sent < total && at - shownAt < PROGRESS_INTERVAL_MS) return
            shownAt = at
            show({ upload, sent, total })
          },
        })
      } finally {
        sender.off('destroyed', stop)
      }
    },
  )
  ipc.handle(MEDIA_UPLOAD_CHANNELS.cancel, (_event, raw: unknown) => {
    if (isUploadId(raw)) media.cancel(raw)
  })
  return () => {
    ipc.removeHandler(MEDIA_UPLOAD_CHANNELS.start)
    ipc.removeHandler(MEDIA_UPLOAD_CHANNELS.cancel)
  }
}
