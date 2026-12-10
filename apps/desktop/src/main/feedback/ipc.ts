import { randomUUID } from 'node:crypto'
import type { IpcMain } from 'electron'
import {
  FEEDBACK_CHANNELS,
  FEEDBACK_TEXT_MAX,
  type FeedbackChoice,
  type FeedbackDraft,
  type FeedbackLog,
  type FeedbackResult,
  type FeedbackVersions,
} from '../../shared/feedback'
import type { FeedbackDestination } from './destination'

type IpcMainLike = Pick<IpcMain, 'handle' | 'removeHandler'>

type CapturedImage = { isEmpty(): boolean; toPNG(): Buffer }

export type FeedbackWindow = {
  isDestroyed(): boolean
  webContents: { capturePage(): Promise<CapturedImage> }
}

export type FeedbackCollected = {
  readonly versions: FeedbackVersions
  readonly logs: readonly FeedbackLog[]
}

export type FeedbackIpcDeps = {
  readonly ipc: IpcMainLike
  readonly getWindow: () => FeedbackWindow | null
  readonly collect: () => Promise<FeedbackCollected>
  readonly destination: FeedbackDestination
  readonly newId?: () => string
}

type StoredDraft = FeedbackCollected & { readonly screenshot: Buffer | null }

const DRAFTS_KEPT = 3

function parseChoice(raw: unknown): FeedbackChoice | string {
  if (typeof raw !== 'object' || raw === null) return 'The feedback is missing.'
  const { draft, text, logs, screenshot } = raw as Record<string, unknown>
  if (typeof draft !== 'string' || typeof text !== 'string') return 'The feedback is missing.'
  if (typeof logs !== 'boolean' || typeof screenshot !== 'boolean')
    return 'Choose whether to attach the logs and the screenshot.'
  const trimmed = [...text.trim()].slice(0, FEEDBACK_TEXT_MAX).join('')
  if (trimmed === '') return 'Describe what happened first.'
  return { draft, text: trimmed, logs, screenshot }
}

async function capture(window: FeedbackWindow): Promise<Buffer | null> {
  try {
    const image = await window.webContents.capturePage()
    return image.isEmpty() ? null : image.toPNG()
  } catch {
    return null
  }
}

export function registerFeedbackIpc(deps: FeedbackIpcDeps): () => void {
  const newId = deps.newId ?? randomUUID
  const drafts = new Map<string, StoredDraft>()

  const appWindow = (sender: unknown): FeedbackWindow | null => {
    const window = deps.getWindow()
    return window && !window.isDestroyed() && sender === window.webContents ? window : null
  }

  deps.ipc.handle(FEEDBACK_CHANNELS.prepare, async (event): Promise<FeedbackDraft> => {
    const window = appWindow(event.sender)
    if (!window) throw new Error('Feedback opens only from the main window.')
    const [screenshot, collected] = await Promise.all([capture(window), deps.collect()])
    const id = newId()
    drafts.set(id, { ...collected, screenshot })
    for (const old of [...drafts.keys()].slice(0, -DRAFTS_KEPT)) drafts.delete(old)
    return {
      id,
      versions: collected.versions,
      logs: collected.logs,
      screenshot: screenshot ? `data:image/png;base64,${screenshot.toString('base64')}` : null,
    }
  })

  deps.ipc.handle(FEEDBACK_CHANNELS.send, async (event, raw: unknown): Promise<FeedbackResult> => {
    if (!appWindow(event.sender))
      return { ok: false, error: 'Feedback sends only from the main window.' }
    const choice = parseChoice(raw)
    if (typeof choice === 'string') return { ok: false, error: choice }
    const draft = drafts.get(choice.draft)
    if (!draft) return { ok: false, error: 'This feedback expired. Open it again.' }
    return deps.destination.deliver({
      text: choice.text,
      versions: draft.versions,
      logs: choice.logs ? draft.logs : [],
      screenshot: choice.screenshot ? draft.screenshot : null,
    })
  })

  return () => {
    deps.ipc.removeHandler(FEEDBACK_CHANNELS.prepare)
    deps.ipc.removeHandler(FEEDBACK_CHANNELS.send)
  }
}
