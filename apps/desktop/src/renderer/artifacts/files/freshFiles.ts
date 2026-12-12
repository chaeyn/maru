import { useEffect } from 'react'
import type { AttachmentInfo, Message } from '../../../shared/assistant'
import { isArtifactFile } from '../../../shared/artifacts'
import { filePreviewOf, type FilePreviewTarget } from '../../../shared/file-preview'
import { filePreviewTargetOf, isPreviewable } from '../../assistant/attachmentModel'
import {
  openSessionKey,
  type AssistantState,
  type AssistantStore,
  type Transcript,
} from '../../assistant/store'
import { openFilePreview } from '../commands'

export const FRESH_FILE_WINDOW_MS = 2 * 60_000

function paneFileOf(attachment: AttachmentInfo): FilePreviewTarget | null {
  if (attachment.document || isArtifactFile(attachment) || isPreviewable(attachment)) return null
  const target = filePreviewTargetOf(attachment)
  return target && filePreviewOf(target).kind !== 'none' ? target : null
}

export function freshFileTargets(
  before: Transcript | undefined,
  after: Transcript | undefined,
  now: number,
): FilePreviewTarget[] {
  if (before?.status !== 'ready' || after?.status !== 'ready' || before === after) return []
  const known = new Set(before.messages.map((message: Message) => message.id))
  const targets: FilePreviewTarget[] = []
  for (const message of after.messages) {
    if (known.has(message.id) || message.role !== 'assistant') continue
    if (!(Math.abs(now - message.timestamp) <= FRESH_FILE_WINDOW_MS)) continue
    for (const attachment of message.attachments) {
      const target = paneFileOf(attachment)
      if (target && !targets.some((seen) => seen.mediaId === target.mediaId)) targets.push(target)
    }
  }
  return targets
}

function freshFilesBetween(
  before: AssistantState,
  after: AssistantState,
  now: number,
): FilePreviewTarget[] {
  const key = openSessionKey(after)
  if (!key || openSessionKey(before) !== key) return []
  return freshFileTargets(before.transcripts[key], after.transcripts[key], now)
}

export function useFreshFileOpener(
  store: Pick<AssistantStore, 'getState' | 'subscribe'>,
  open: (target: FilePreviewTarget) => void = openFilePreview,
): void {
  useEffect(() => {
    let previous = store.getState()
    return store.subscribe(() => {
      const next = store.getState()
      const before = previous
      previous = next
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
      for (const target of freshFilesBetween(before, next, Date.now())) open(target)
    })
  }, [store, open])
}
