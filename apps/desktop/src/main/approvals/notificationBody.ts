import type { ApprovalRequest } from '../../shared/approvals'
import { toolDisplayName } from '../../shared/tool-name-words'

const NOTIFICATION_BODY_LIMIT = 120

export function notificationBody(request: ApprovalRequest): string {
  const body = `${request.agentId ?? 'An agent'}: ${toolDisplayName(request.action)}`
  return body.length > NOTIFICATION_BODY_LIMIT
    ? `${body.slice(0, NOTIFICATION_BODY_LIMIT - 1)}…`
    : body
}
