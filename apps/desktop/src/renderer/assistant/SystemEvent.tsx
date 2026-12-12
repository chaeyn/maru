import * as Collapsible from '@radix-ui/react-collapsible'
import { useState, useSyncExternalStore } from 'react'
import { readableBotName } from '../../shared/botDisplayName'
import { useAssistantSelector } from './context'
import type { AssistantState } from './store'
import { AgentAvatar } from './Avatar'
import { useResolvedAppearance } from './botAppearance'
import { getBotTeam, getBotTeamBySessionKey, loadBotTeams, subscribeBotTeams } from './teams'
import { Icon } from './icons'
import type { SystemEvent as SystemEventModel, SystemEventAction } from './sysEvents'
import { messageFromName, systemEventIcon } from './sysEvents'
import type { Work } from './timeline'
import { WorkTrace } from './WorkTrace'
import { useT } from '../i18n'

type SystemEventActionHandler = (action: SystemEventAction, event: SystemEventModel) => void

const selectIndexAgents = (state: AssistantState) => state.index.agents

export function SystemEvent({
  event,
  work,
  onAction,
}: {
  event: SystemEventModel
  work?: Work
  onAction?: SystemEventActionHandler
}) {
  const t = useT()
  const agents = useAssistantSelector(selectIndexAgents)
  useSyncExternalStore(subscribeBotTeams, loadBotTeams, loadBotTeams)
  const sourceAgentId = event.sourceAgentId
  const sourceAgent = sourceAgentId ? agents.find((agent) => agent.id === sourceAgentId) : undefined
  const rosterName = readableBotName(sourceAgent?.name) ?? ''
  const appearance = useResolvedAppearance(sourceAgentId ?? '', rosterName)
  const group =
    event.kind === 'group-message'
      ? ((event.groupId ? getBotTeam(event.groupId) : undefined) ??
        (event.sourceSessionKey ? getBotTeamBySessionKey(event.sourceSessionKey) : undefined))
      : undefined
  const showAvatar =
    (event.kind === 'inter-session' || event.kind === 'group-message') && !!sourceAgentId
  const fromName =
    event.kind === 'inter-session'
      ? messageFromName({
          senderName: event.senderName ?? '',
          sourceAgentId,
          appearanceName: appearance.displayName,
        })
      : null
  const label =
    event.kind === 'group-message'
      ? t('chat.event.fromTeam', {
          name: event.groupName ?? group?.name ?? event.teamName ?? t('chat.event.team'),
        })
      : fromName !== null
        ? t('chat.event.messageFrom', { name: fromName })
        : event.label
  const [dismissed, setDismissed] = useState(false)
  if (dismissed) return null

  const handleAction = (action: SystemEventAction) => {
    if (action.id === 'dismiss') {
      setDismissed(true)
      return
    }
    onAction?.(action, event)
  }

  const waitText =
    event.queuePosition === undefined
      ? null
      : t('chat.event.waiting', { position: event.queuePosition })
  const waiting = waitText === null ? null : <span className="system-event-wait">{waitText}</span>
  const rawText = event.rawText.trim()
  const actions = event.actions ?? []
  const lead =
    showAvatar && sourceAgentId ? (
      <AgentAvatar id={sourceAgentId} name={rosterName || t('chat.event.anotherBot')} size="xs" />
    ) : (
      <Icon name={systemEventIcon(event.kind)} size={14} />
    )

  if (!rawText && !work && actions.length === 0) {
    return (
      <div className="system-event">
        <div className="system-event-toggle" data-static="">
          {lead}
          <span className="system-event-label">{label}</span>
          {waiting}
        </div>
      </div>
    )
  }

  return (
    <Collapsible.Root className="system-event">
      <Collapsible.Trigger
        className="system-event-toggle"
        aria-label={t('chat.event.showDetails', {
          label: waitText === null ? label : `${label}, ${waitText}`,
        })}
      >
        {lead}
        <span className="system-event-label">{label}</span>
        {waiting}
        <Icon name="chevronDown" size={12} />
      </Collapsible.Trigger>
      <Collapsible.Content className="system-event-detail">
        {rawText && <pre className="system-event-raw">{event.rawText}</pre>}
        {work && (
          <div className="system-event-work">
            <WorkTrace work={work} />
          </div>
        )}
        {actions.length > 0 && (
          <div className="system-event-actions inline-controls">
            {actions.map((action) => (
              <button
                key={action.id}
                type="button"
                className="text-button"
                data-variant={action.id === 'dismiss' ? undefined : 'primary'}
                onClick={() => handleAction(action)}
              >
                {action.label}
              </button>
            ))}
          </div>
        )}
      </Collapsible.Content>
    </Collapsible.Root>
  )
}
