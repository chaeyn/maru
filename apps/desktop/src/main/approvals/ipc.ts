import { ipcMain, Notification, type BrowserWindow } from 'electron'
import {
  APPROVALS_CHANNELS,
  type ApprovalRequest,
  type ApprovalsSnapshot,
} from '../../shared/approvals'
import type { DockBadge } from '../dock-badge'
import { notificationBody } from './notificationBody'
import { createServerApprovalsService, type ServerApprovalsSource } from '../server/approvals'

export function startApprovals(
  mainWindow: () => BrowserWindow | null,
  dockBadge: DockBadge,
  source: ServerApprovalsSource,
  sessionKeyOf?: (conversationId: string) => string | null,
): () => void {
  const shown = new Set<Notification>()
  const notify = (request: ApprovalRequest) => {
    const window = mainWindow()
    if (!Notification.isSupported() || window?.isFocused()) return
    const notification = new Notification({
      title: 'Approval needed',
      body: notificationBody(request),
    })
    shown.add(notification)
    notification.on('click', () => {
      shown.delete(notification)
      window?.show()
      window?.focus()
    })
    notification.on('close', () => shown.delete(notification))
    notification.show()
  }
  const service = createServerApprovalsService({
    source,
    sessionKeyOf,
    notify,
    log: (message) => console.error(`approvals: ${message}`),
  })
  const snapshot = (): ApprovalsSnapshot => {
    const { state, pending } = service.snapshot()
    return { state, pending }
  }
  const publish = () => {
    const next = snapshot()
    mainWindow()?.webContents.send(APPROVALS_CHANNELS.changed, next)
    dockBadge.set('approvals', next.pending.length)
  }
  const offChange = service.onChange(publish)
  publish()

  ipcMain.handle(APPROVALS_CHANNELS.snapshot, snapshot)
  ipcMain.handle(APPROVALS_CHANNELS.resolve, (event, id: unknown, decision: unknown) => {
    if (event.sender !== mainWindow()?.webContents) {
      return { ok: false, reason: 'failed', message: 'Unknown sender.' }
    }
    if (
      typeof id !== 'string' ||
      (decision !== 'allow-once' &&
        decision !== 'deny' &&
        decision !== 'send' &&
        decision !== 'discard')
    ) {
      return { ok: false, reason: 'failed', message: 'Unknown decision.' }
    }
    return service.resolve(id, decision)
  })

  return () => {
    offChange()
    service.stop()
    ipcMain.removeHandler(APPROVALS_CHANNELS.snapshot)
    ipcMain.removeHandler(APPROVALS_CHANNELS.resolve)
  }
}
