import { writeFile } from 'node:fs/promises'
import type { BrowserWindow, IpcMain, WebContents } from 'electron'
import { broadcastToWindows } from '../broadcast'
import {
  DOCUMENTS_CHANNELS,
  type DocumentCreateInput,
  type DocumentIdInput,
  type DocumentMoveInput,
  type DocumentRevertInput,
} from '../../shared/documents'
import { asBytes, isCacheId } from './bytes'
import type { DocumentsSync } from './sync'

type IpcMainLike = Pick<IpcMain, 'handle' | 'removeHandler'>

type DocumentsIpcDeps = {
  ipc: IpcMainLike
  documents: DocumentsSync
  getWindow: () => BrowserWindow | null
  pickSavePath?: (name: string) => Promise<string | null>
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

function fallback(getWindow: () => BrowserWindow | null): WebContents | null {
  const main = getWindow()
  return main && !main.isDestroyed() ? main.webContents : null
}

export function registerDocumentsIpc({
  ipc,
  documents,
  getWindow,
  pickSavePath,
}: DocumentsIpcDeps): () => void {
  const stopUpdate = documents.onUpdate((id, update) => {
    broadcastToWindows(DOCUMENTS_CHANNELS.update, [id, update], fallback(getWindow))
  })
  const stopSave = documents.onSave((save) => {
    broadcastToWindows(DOCUMENTS_CHANNELS.saveChanged, [save], fallback(getWindow))
  })
  const stopIndex = documents.onIndex((snapshot) => {
    broadcastToWindows(DOCUMENTS_CHANNELS.indexChanged, [snapshot], fallback(getWindow))
  })

  const guard = (sender: unknown): void => {
    if (!fromAppWindow(getWindow, sender)) throw new Error('Unknown sender.')
  }

  ipc.handle(DOCUMENTS_CHANNELS.state, (event, id: unknown) => {
    guard(event.sender)
    if (typeof id !== 'string') throw new Error('Unknown document.')
    return documents.state(id)
  })
  ipc.handle(DOCUMENTS_CHANNELS.apply, (event, id: unknown, raw: unknown) => {
    guard(event.sender)
    if (typeof id !== 'string') throw new Error('Unknown document.')
    const update = asBytes(raw)
    if (update === null) throw new Error('Update is empty.')
    return documents.apply(id, update)
  })
  ipc.handle(DOCUMENTS_CHANNELS.save, (event, id: unknown) => {
    guard(event.sender)
    if (typeof id !== 'string') throw new Error('Unknown document.')
    return documents.save(id)
  })
  ipc.handle(DOCUMENTS_CHANNELS.index, (event) => {
    guard(event.sender)
    return documents.index()
  })
  ipc.handle(DOCUMENTS_CHANNELS.open, (event, id: unknown) => {
    guard(event.sender)
    if (typeof id !== 'string') throw new Error('Unknown document.')
    return documents.open(id)
  })
  ipc.handle(DOCUMENTS_CHANNELS.close, (event, id: unknown) => {
    guard(event.sender)
    if (typeof id !== 'string') throw new Error('Unknown document.')
    return documents.close(id)
  })
  ipc.handle(DOCUMENTS_CHANNELS.create, (event, raw: unknown) => {
    guard(event.sender)
    const input = readCreate(raw)
    if (!input) throw new Error('Unknown document.')
    return documents.create(input)
  })
  ipc.handle(DOCUMENTS_CHANNELS.move, (event, raw: unknown) => {
    guard(event.sender)
    const input = readMove(raw)
    if (!input) throw new Error('Unknown document.')
    return documents.move(input)
  })
  ipc.handle(DOCUMENTS_CHANNELS.trash, (event, raw: unknown) => {
    guard(event.sender)
    const input = readId(raw)
    if (!input) throw new Error('Unknown document.')
    return documents.trash(input)
  })
  ipc.handle(DOCUMENTS_CHANNELS.restore, (event, raw: unknown) => {
    guard(event.sender)
    const input = readId(raw)
    if (!input) throw new Error('Unknown document.')
    return documents.restore(input)
  })
  ipc.handle(DOCUMENTS_CHANNELS.stageMedia, (event, name: unknown, type: unknown, raw: unknown) => {
    guard(event.sender)
    if (typeof name !== 'string' || typeof type !== 'string') throw new Error('Unknown document.')
    const bytes = asBytes(raw)
    if (bytes === null) throw new Error('Update is empty.')
    return documents.stageMedia(name, type, bytes)
  })
  ipc.handle(DOCUMENTS_CHANNELS.search, (event, query: unknown) => {
    guard(event.sender)
    if (typeof query !== 'string') throw new Error('Unknown document.')
    return documents.search(query)
  })
  ipc.handle(DOCUMENTS_CHANNELS.backlinks, (event, id: unknown) => {
    guard(event.sender)
    if (typeof id !== 'string' || !isCacheId(id)) throw new Error('Unknown document.')
    return documents.backlinks(id)
  })
  ipc.handle(DOCUMENTS_CHANNELS.readPendingMedia, (event, id: unknown) => {
    guard(event.sender)
    if (typeof id !== 'string') throw new Error('Unknown document.')
    return documents.readPendingMedia(id)
  })
  ipc.handle(DOCUMENTS_CHANNELS.quarantine, (event) => {
    guard(event.sender)
    return documents.quarantine()
  })
  ipc.handle(DOCUMENTS_CHANNELS.quarantineState, (event, dataId: unknown, id: unknown) => {
    guard(event.sender)
    if (typeof dataId !== 'string' || typeof id !== 'string') throw new Error('Unknown document.')
    return documents.quarantineState(dataId, id)
  })
  ipc.handle(DOCUMENTS_CHANNELS.revisions, (event, id: unknown) => {
    guard(event.sender)
    if (typeof id !== 'string') throw new Error('Unknown document.')
    return documents.revisions(id)
  })
  ipc.handle(DOCUMENTS_CHANNELS.revert, (event, raw: unknown) => {
    guard(event.sender)
    const input = readRevert(raw)
    if (!input) throw new Error('Unknown document.')
    return documents.revert(input)
  })
  ipc.handle(DOCUMENTS_CHANNELS.exportMarkdown, async (event, name: unknown, markdown: unknown) => {
    guard(event.sender)
    if (typeof name !== 'string' || typeof markdown !== 'string' || !pickSavePath) return false
    const safe = markdownName(name)
    const path = await pickSavePath(safe)
    if (path === null) return false
    await writeFile(path, markdown, 'utf8')
    return true
  })

  return () => {
    stopUpdate()
    stopSave()
    stopIndex()
    for (const channel of Object.values(DOCUMENTS_CHANNELS)) {
      if (
        channel === DOCUMENTS_CHANNELS.update ||
        channel === DOCUMENTS_CHANNELS.saveChanged ||
        channel === DOCUMENTS_CHANNELS.indexChanged
      ) {
        continue
      }
      ipc.removeHandler(channel)
    }
  }
}

function record(raw: unknown): Record<string, unknown> | null {
  if (!raw || typeof raw !== 'object') return null
  return raw as Record<string, unknown>
}

function isPosition(value: unknown): value is string {
  return typeof value === 'string' && value.length >= 1 && value.length <= 1024
}

function markdownName(name: string): string {
  const base = name.split(/[/\\]/).pop()?.trim() || 'Untitled.md'
  return base.toLowerCase().endsWith('.md') ? base : `${base}.md`
}

function readRevert(raw: unknown): DocumentRevertInput | null {
  const body = record(raw)
  if (!body || typeof body.id !== 'string' || typeof body.revision !== 'string') return null
  if (typeof body.key !== 'string' || body.key.length === 0) return null
  return { id: body.id, revision: body.revision, key: body.key }
}

function readCreate(raw: unknown): DocumentCreateInput | null {
  const body = record(raw)
  if (!body || typeof body.id !== 'string' || !isCacheId(body.id)) return null
  if (body.kind !== 'page' && body.kind !== 'collection') return null
  if (!(body.parent === null || (typeof body.parent === 'string' && isCacheId(body.parent)))) {
    return null
  }
  if (!isPosition(body.position) || typeof body.key !== 'string' || !isCacheId(body.key))
    return null
  const props = plainProps(body.props)
  return {
    id: body.id,
    kind: body.kind,
    parent: body.parent,
    position: body.position,
    key: body.key,
    ...(typeof body.title === 'string' ? { title: body.title } : {}),
    ...(typeof body.body === 'string' ? { body: body.body } : {}),
    ...(props ? { props } : {}),
  }
}

function plainProps(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  return value as Record<string, unknown>
}

function readMove(raw: unknown): DocumentMoveInput | null {
  const body = record(raw)
  if (!body || typeof body.id !== 'string' || !isCacheId(body.id)) return null
  if (!(body.parent === null || (typeof body.parent === 'string' && isCacheId(body.parent)))) {
    return null
  }
  if (!isPosition(body.position) || typeof body.key !== 'string' || !isCacheId(body.key))
    return null
  return { id: body.id, parent: body.parent, position: body.position, key: body.key }
}

function readId(raw: unknown): DocumentIdInput | null {
  const body = record(raw)
  if (!body || typeof body.id !== 'string' || !isCacheId(body.id)) return null
  if (typeof body.key !== 'string' || !isCacheId(body.key)) return null
  return { id: body.id, key: body.key }
}
