import type { TurnLoadingAssessment } from '../../shared/memory'
import { t } from '../i18n'
import type { LocalSystemEvent } from './conversationFeed'
import { memorySpeakUpEvent, type MemorySpeakUpCase } from './sysEvents'

const seen = new Set<string>()

function onceKey(agentId: string, speakUpCase: MemorySpeakUpCase, detail: string): string {
  return `${agentId}:${speakUpCase}:${detail}`
}

export function speakUpOnce(
  agentId: string,
  speakUpCase: MemorySpeakUpCase,
  detail: string,
  label: string,
  rawText: string,
  actions: { id: string; label: string }[],
  at = Date.now(),
): LocalSystemEvent | null {
  const key = onceKey(agentId, speakUpCase, detail)
  if (seen.has(key)) return null
  seen.add(key)
  return {
    id: `speak-${key}-${at}`,
    agentId,
    at,
    event: memorySpeakUpEvent(speakUpCase, label, rawText, actions),
  }
}

export function resetSpeakUpSeen(): void {
  seen.clear()
}

export function speakUpForBudget(
  agentId: string,
  assessment: TurnLoadingAssessment,
  at = Date.now(),
): LocalSystemEvent | null {
  if (!assessment.warn && !assessment.exceedsBudget) return null
  const detail = assessment.exceedsBudget ? 'over' : 'warn'
  return speakUpOnce(
    agentId,
    'budget',
    detail,
    assessment.exceedsBudget ? t('memory.speakUp.overBudget') : t('memory.speakUp.nearBudget'),
    assessment.warnings.join(' ') ||
      t('memory.speakUp.loadingRatio', { percent: Math.round(assessment.ratio * 100) }),
    [
      { id: 'move-episodic', label: t('memory.speakUp.moveEpisodic') },
      { id: 'open-memory', label: t('memory.speakUp.openMemory') },
      { id: 'dismiss', label: t('memory.speakUp.dismiss') },
    ],
    at,
  )
}

export function speakUpForCleanupAsk(
  agentId: string,
  reason: string,
  at = Date.now(),
): LocalSystemEvent | null {
  return speakUpOnce(
    agentId,
    'cleanup-approval',
    reason.slice(0, 80),
    t('memory.speakUp.cleanupAsk'),
    reason,
    [
      { id: 'review-cleanup', label: t('memory.speakUp.reviewCleanup') },
      { id: 'allow-once', label: t('memory.speakUp.allowOnce') },
      { id: 'dismiss', label: t('memory.speakUp.dismiss') },
    ],
    at,
  )
}
