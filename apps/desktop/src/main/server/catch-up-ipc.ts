import type { IpcMain } from 'electron'
import {
  CATCH_UP_CHANNELS,
  isCount,
  parseCatchUpTarget,
  type CatchUpApi,
  type CatchUpResult,
} from '../../shared/catch-up'

type IpcMainLike = Pick<IpcMain, 'handle' | 'removeHandler'>

function invalid(what: string): CatchUpResult<never> {
  return { ok: false, code: 'failed', error: `Invalid ${what}.` }
}

function fromWindow(sender: unknown): boolean {
  try {
    return (sender as { getType?: () => string }).getType?.() === 'window'
  } catch {
    return false
  }
}

export function registerCatchUpIpc({
  ipc,
  service,
}: {
  ipc: IpcMainLike
  service: CatchUpApi
}): () => void {
  ipc.handle(CATCH_UP_CHANNELS.get, (event, sessionKey: unknown, after: unknown, away: unknown) => {
    if (!fromWindow(event.sender)) return invalid('sender')
    const target = parseCatchUpTarget(sessionKey, after)
    if (!target || !isCount(away)) return invalid('catch-up request')
    return service.get(target.sessionKey, target.after, away)
  })
  ipc.handle(CATCH_UP_CHANNELS.dismiss, (event, sessionKey: unknown, after: unknown) => {
    if (!fromWindow(event.sender)) return invalid('sender')
    const target = parseCatchUpTarget(sessionKey, after)
    return target ? service.dismiss(target.sessionKey, target.after) : invalid('catch-up request')
  })
  return () => {
    for (const channel of Object.values(CATCH_UP_CHANNELS)) ipc.removeHandler(channel)
  }
}
