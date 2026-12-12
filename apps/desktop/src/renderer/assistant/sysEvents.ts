import type { Message, MessageProvenance } from '../../shared/assistant'
import { ANOTHER_BOT, isHumanSlug, readableBotName } from '../../shared/botDisplayName'
import { readDirectTeamMarker, readDirectTeamName } from '../../shared/teamRouting'
import { isTeamSessionKey, parseTeamSessionKey } from '../../shared/teamModel'
import { hasInternalWakeTextMarker, isSchedulerProvenance } from '../../shared/sessionPreview'
import { t } from '../i18n'

const SCHEDULER_SOURCE_TOOLS = new Set([
  'cron',
  'cron_execution',
  'heartbeat',
  'cron_failure_repair',
])

const SUBAGENT_COMPLETION_TOOLS = new Set([
  'subagent_announce',
  'subagent_settle',
  'agent_harness_task',
  'agent_harness_completion',
  'image_generate',
  'music_generate',
  'video_generate',
])

export type SystemEventKind =
  | 'background-task'
  | 'routine'
  | 'routine-lifecycle'
  | 'settings'
  | 'inter-session'
  | 'group-message'
  | 'subagent'
  | 'internal'
  | 'memory-speak-up'
  | 'handoff'

export type SystemEventAction = {
  readonly id: string
  readonly label: string
}

export type MemorySpeakUpCase =
  'contradiction' | 'unsaved' | 'budget' | 'cleanup-approval' | 'site-path'

export type SystemEvent = {
  kind: SystemEventKind
  label: string
  rawText: string
  sourceAgentId?: string
  sourceSessionKey?: string
  groupId?: string
  groupName?: string
  senderName?: string
  teamName?: string
  actions?: readonly SystemEventAction[]
  speakUpCase?: MemorySpeakUpCase
  queuePosition?: number
}

type DirectGroupOrigin = {
  groupId?: string
  groupName?: string
  fallbackName: string
}

export function readDirectGroupOrigin(
  message: Pick<Message, 'text' | 'fromGroup' | 'groupName'>,
): DirectGroupOrigin | null {
  const explicitName = typeof message.groupName === 'string' ? message.groupName.trim() : ''
  let fieldId: string | undefined
  let fieldName: string | undefined
  if (typeof message.fromGroup === 'string') {
    const trimmed = message.fromGroup.trim()
    if (trimmed) fieldId = trimmed
  } else if (message.fromGroup && typeof message.fromGroup === 'object') {
    fieldId = message.fromGroup.id?.trim() || undefined
    fieldName = message.fromGroup.name?.trim() || undefined
  }
  const marker = readDirectTeamMarker(message.text)
  const groupId = fieldId ?? marker?.slug
  const groupName = explicitName || fieldName || undefined
  if (!groupId && !groupName) return null
  const preambleName = marker ? readDirectTeamName(message.text) : null
  const fallbackName = groupName ?? preambleName ?? groupId ?? t('chat.event.team')
  return {
    ...(groupId ? { groupId } : {}),
    ...(groupName ? { groupName } : {}),
    fallbackName,
  }
}

export function isSchedulerUserTurn(message: Message): boolean {
  if (message.role !== 'user') return false
  if (message.display === false) return true
  if (isSchedulerProvenance(message.provenance)) return true
  return hasInternalWakeTextMarker(message.text)
}

function agentIdFromSessionKey(sessionKey: string | undefined): string | undefined {
  if (!sessionKey) return undefined
  const [scope, agentId] = sessionKey.split(':')
  return scope === 'agent' && agentId ? agentId : undefined
}

function toolOf(provenance: MessageProvenance | undefined): string {
  return provenance?.sourceTool?.trim().toLowerCase() ?? ''
}

function event(
  kind: SystemEventKind,
  label: string,
  message: Message,
  extra: Partial<SystemEvent> = {},
): SystemEvent {
  return { kind, label, rawText: message.text, ...extra }
}

export function messageFromName(input: {
  senderName?: string | null
  sourceAgentId?: string | null
  appearanceName?: string | null
}): string {
  const appearanceName = readableBotName(input.appearanceName)
  const headerName = readableBotName(input.senderName)
  const sourceKey = (input.sourceAgentId ?? '').trim().toLocaleLowerCase()
  const appearanceIsId = appearanceName !== null && appearanceName.toLocaleLowerCase() === sourceKey
  const explicit =
    headerName !== null &&
    headerName !== ANOTHER_BOT &&
    headerName.toLocaleLowerCase() !== sourceKey
      ? headerName
      : null
  const slug =
    input.sourceAgentId && isHumanSlug(input.sourceAgentId) ? input.sourceAgentId.trim() : null
  return (
    (appearanceName !== null && !appearanceIsId ? appearanceName : null) ??
    explicit ??
    appearanceName ??
    slug ??
    ANOTHER_BOT
  )
}

function fromProvenance(message: Message): SystemEvent | null {
  const provenance = message.provenance
  if (!provenance) return null
  if (provenance.kind === 'external_user') return null

  const tool = toolOf(provenance)
  const sourceSessionKey = provenance.sourceSessionKey
  const sourceAgentId = agentIdFromSessionKey(sourceSessionKey)

  if (provenance.kind === 'inter_session') {
    if (SUBAGENT_COMPLETION_TOOLS.has(tool) || provenance.sourceRole === 'subagent') {
      return event('subagent', t('chat.event.subagentFinished'), message, {
        sourceSessionKey,
        sourceAgentId,
      })
    }
    if (sourceSessionKey && isTeamSessionKey(sourceSessionKey)) {
      const slug = parseTeamSessionKey(sourceSessionKey)?.slug ?? t('chat.event.team')
      return event('group-message', t('chat.event.fromTeam', { name: slug }), message, {
        sourceSessionKey,
        sourceAgentId,
        teamName: slug,
      })
    }
    const name = messageFromName({ senderName: message.senderName, sourceAgentId })
    return event('inter-session', t('chat.event.messageFrom', { name }), message, {
      sourceSessionKey,
      sourceAgentId,
      senderName: name,
      ...(message.queuePosition === undefined ? {} : { queuePosition: message.queuePosition }),
    })
  }

  if (provenance.kind === 'internal_system') {
    if (tool === 'exec') {
      return event('background-task', t('chat.event.backgroundTaskFinished'), message, {
        sourceSessionKey,
        sourceAgentId,
      })
    }
    if (SCHEDULER_SOURCE_TOOLS.has(tool)) {
      return event('routine', t('chat.event.routineRan'), message, {
        sourceSessionKey,
        sourceAgentId,
      })
    }
    return event('internal', t('chat.event.systemNotice'), message, {
      sourceSessionKey,
      sourceAgentId,
    })
  }

  return null
}

export function readSystemEvent(message: Message): SystemEvent | null {
  if (message.role !== 'user') return null

  const directGroup = readDirectGroupOrigin(message)
  if (directGroup) {
    return event(
      'group-message',
      t('chat.event.fromTeam', { name: directGroup.fallbackName }),
      message,
      {
        teamName: directGroup.fallbackName,
        ...(directGroup.groupId ? { groupId: directGroup.groupId } : {}),
        ...(directGroup.groupName ? { groupName: directGroup.groupName } : {}),
      },
    )
  }

  if (message.provenance?.kind === 'external_user') return null

  const fromMeta = fromProvenance(message)
  if (fromMeta) return fromMeta

  return message.display === false ? event('internal', t('chat.event.systemNotice'), message) : null
}

export function systemEventIcon(
  kind: SystemEventKind,
): 'bolt' | 'clock' | 'chat' | 'subagents' | 'alert' | 'file' {
  switch (kind) {
    case 'background-task':
      return 'bolt'
    case 'routine':
    case 'routine-lifecycle':
      return 'clock'
    case 'settings':
      return 'alert'
    case 'inter-session':
    case 'group-message':
      return 'chat'
    case 'subagent':
      return 'subagents'
    case 'memory-speak-up':
      return 'file'
    case 'handoff':
      return 'chat'
    case 'internal':
      return 'alert'
  }
}

export function memorySpeakUpEvent(
  speakUpCase: MemorySpeakUpCase,
  label: string,
  rawText: string,
  actions: readonly SystemEventAction[],
): SystemEvent {
  return {
    kind: 'memory-speak-up',
    label,
    rawText,
    speakUpCase,
    actions,
  }
}
