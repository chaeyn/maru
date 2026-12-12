import {
  MAX_TEAM_MEMBERS,
  MIN_TEAM_MEMBERS,
  normalizeTeamMembers,
  type BotTeam,
} from '../../shared/teamModel'
import { isServerTeam, teamSessionKey } from '../../shared/teams'
import { getBotTeam } from './teams'
import { runOptimisticMutation } from './optimisticMutation'
import type { AssistantStore } from './store'
import { t } from '../i18n'

type CreateBotTeamInput = {
  name: string
  coordinatorId: string
  memberIds: readonly string[]
}

export type TeamStore = Pick<AssistantStore, 'getState' | 'dispatch'> &
  Partial<Pick<AssistantStore, 'createTeam' | 'updateTeam' | 'deleteTeam'>>

function noTeams() {
  return { ok: false as const, error: t('sidebar.team.needsDesktop') }
}

export function createTeamOptimistic(
  store: TeamStore,
  draft: CreateBotTeamInput,
  id: string = crypto.randomUUID(),
): Promise<boolean> {
  const name = draft.name.trim()
  const memberIds = normalizeTeamMembers(draft.coordinatorId, draft.memberIds)
  return runOptimisticMutation<null>({
    failureLabel: t('sidebar.team.createFailed', { name }),
    apply: () => null,
    rollback: () => undefined,
    async commit() {
      if (!memberIds || !name) return { ok: false, error: teamMembersHint() }
      const result =
        (await store.createTeam?.({ id, name, coordinatorId: draft.coordinatorId, memberIds })) ??
        noTeams()
      if (!result.ok) return result
      store.dispatch({
        type: 'select-group',
        groupId: id,
        coordinatorId: draft.coordinatorId,
        sessionKey: teamSessionKey(draft.coordinatorId, id),
      })
      return { ok: true }
    },
  })
}

export function teamMembersHint(): string {
  return t('sidebar.team.membersHint', { min: MIN_TEAM_MEMBERS, max: MAX_TEAM_MEMBERS })
}

export function updateTeamOptimistic(
  store: TeamStore,
  groupId: string,
  patch: { name: string; memberIds: readonly string[] },
): Promise<boolean> {
  const before = getBotTeam(groupId)
  const name = patch.name.trim()
  if (before && isServerTeam(before)) {
    const memberIds = normalizeTeamMembers(before.coordinatorId, patch.memberIds)
    return runOptimisticMutation<null>({
      failureLabel: t('sidebar.team.saveFailed', { name: before.name }),
      apply: () => null,
      rollback: () => undefined,
      async commit() {
        if (!memberIds || !name) return { ok: false, error: teamMembersHint() }
        return (
          (await store.updateTeam?.({
            id: before.id,
            name,
            coordinatorId: before.coordinatorId,
            memberIds,
          })) ?? noTeams()
        )
      },
    })
  }
  return Promise.resolve(false)
}

export function deleteTeamOptimistic(
  store: TeamStore,
  group: BotTeam,
  onRemoved?: () => void,
): Promise<boolean> {
  if (!isServerTeam(group)) return Promise.resolve(false)
  return runOptimisticMutation<null>({
    failureLabel: t('sidebar.team.deleteFailed', { name: group.name }),
    apply() {
      onRemoved?.()
      return null
    },
    rollback: () => undefined,
    commit: async () => (await store.deleteTeam?.(group.id)) ?? noTeams(),
  })
}
