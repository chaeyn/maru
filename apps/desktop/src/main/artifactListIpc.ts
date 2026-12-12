import type { IpcMain } from 'electron'
import {
  ARTIFACT_LIST_CHANNELS,
  type ArtifactListQuery,
  type ArtifactListResult,
  type ArtifactListSupport,
} from '../shared/artifactList'
import { createArtifactList, type ArtifactListDeps } from './artifactList'

type IpcMainLike = Pick<IpcMain, 'handle' | 'removeHandler'>

type ArtifactListIpcDeps = ArtifactListDeps & {
  ipc: IpcMainLike
  getWindow: () => { isDestroyed(): boolean; webContents: unknown } | null
}

function fromAppWindow(getWindow: ArtifactListIpcDeps['getWindow'], sender: unknown): boolean {
  const window = getWindow()
  if (window && !window.isDestroyed() && sender === window.webContents) return true
  try {
    return (sender as { getType?: () => string }).getType?.() === 'window'
  } catch {
    return false
  }
}

function queryOf(raw: unknown): ArtifactListQuery {
  if (!raw || typeof raw !== 'object') return {}
  const record = raw as Record<string, unknown>
  const limit = record.limit
  return {
    ...(typeof record.sessionKey === 'string' ? { sessionKey: record.sessionKey } : {}),
    ...(typeof record.conversationId === 'string' ? { conversationId: record.conversationId } : {}),
    ...(typeof record.botId === 'string' ? { botId: record.botId } : {}),
    ...(typeof record.before === 'string' ? { before: record.before } : {}),
    ...(typeof limit === 'number' ? { limit } : {}),
  }
}

export function registerArtifactListIpc(deps: ArtifactListIpcDeps): () => void {
  const list = createArtifactList(deps)
  deps.ipc.handle(
    ARTIFACT_LIST_CHANNELS.support,
    async (event): Promise<{ support: ArtifactListSupport }> => {
      if (!fromAppWindow(deps.getWindow, event.sender)) return { support: 'unknown' }
      return { support: await list.support() }
    },
  )
  deps.ipc.handle(
    ARTIFACT_LIST_CHANNELS.list,
    async (event, raw: unknown): Promise<ArtifactListResult> => {
      if (!fromAppWindow(deps.getWindow, event.sender)) return { ok: false, missing: false }
      return list.list(queryOf(raw))
    },
  )
  return () => {
    deps.ipc.removeHandler(ARTIFACT_LIST_CHANNELS.support)
    deps.ipc.removeHandler(ARTIFACT_LIST_CHANNELS.list)
  }
}
