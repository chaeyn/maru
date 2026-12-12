import type { Routine, RoutineScheduleInput } from '../../shared/assistant'
import type { MessageKey } from '../../shared/i18n'
import {
  buildInterval,
  buildOnce,
  buildWeeklyDraft,
  DEFAULT_ROUTINE_TZ,
  draftFromRoutine,
  localDateTimeValue,
  parseLocalDateTime,
  type IntervalUnit,
  type RoutineEditor,
  type RoutineScheduleDraft,
} from '../../shared/routine-schedule'

export type ScheduleDraft = {
  weekly: RoutineScheduleDraft
  amount: string
  unit: IntervalUnit
  at: string
}

const HOUR_MS = 3_600_000

function weeklyDraft(routine: Routine): RoutineScheduleDraft {
  if (!routine.weekly) return draftFromRoutine(routine.cronExpr, routine.tz)
  return {
    days: [...routine.weekly.days],
    times: routine.weekly.times.map((time) => ({ ...time })),
    tz: routine.tz ?? DEFAULT_ROUTINE_TZ,
  }
}

export function initialDraft(routine: Routine, editor: RoutineEditor): ScheduleDraft {
  const at = editor.kind === 'once' && editor.atMs !== null ? editor.atMs : Date.now() + HOUR_MS
  return {
    weekly: weeklyDraft(routine),
    amount: editor.kind === 'interval' ? String(editor.amount) : '30',
    unit: editor.kind === 'interval' ? editor.unit : 'minutes',
    at: localDateTimeValue(at),
  }
}

type BuiltSchedule =
  { ok: true; input: RoutineScheduleInput; schedule: string } | { ok: false; error: string }

export function buildScheduleInput(
  editor: RoutineEditor,
  draft: ScheduleDraft,
  now: number,
): BuiltSchedule {
  switch (editor.kind) {
    case 'weekly': {
      const built = buildWeeklyDraft(draft.weekly)
      if (!built.ok) return built
      return {
        ok: true,
        input: { days: draft.weekly.days, times: draft.weekly.times },
        schedule: built.schedule,
      }
    }
    case 'interval': {
      const amount = /^\d+$/.test(draft.amount.trim()) ? Number(draft.amount.trim()) : Number.NaN
      const built = buildInterval(amount, draft.unit)
      if (!built.ok) return built
      return { ok: true, input: { kind: 'every', everyMs: built.value }, schedule: built.schedule }
    }
    case 'once': {
      const built = buildOnce(parseLocalDateTime(draft.at), now)
      if (!built.ok) return built
      return { ok: true, input: { kind: 'at', atMs: built.value }, schedule: built.schedule }
    }
    case 'readonly':
      return { ok: false, error: editor.reason }
  }
}

export type RoutineKind = 'weekly' | 'interval' | 'once'

export const ROUTINE_KINDS: { id: RoutineKind; labelKey: MessageKey }[] = [
  { id: 'weekly', labelKey: 'work.routine.kind.weekly' },
  { id: 'interval', labelKey: 'work.routine.kind.interval' },
  { id: 'once', labelKey: 'work.routine.kind.once' },
]

function localTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone
}

export function newRoutine(agentId: string, kind: RoutineKind, tz = localTimeZone()): Routine {
  const base: Routine = {
    id: '',
    name: '',
    agentId,
    enabled: true,
    schedule: '',
    cronExpr: null,
    tz: null,
    nextRunAt: null,
    lastStatus: null,
    sessionKey: null,
    prompt: '',
  }
  switch (kind) {
    case 'weekly':
      return {
        ...base,
        scheduleKind: 'cron',
        tz,
        weekly: { days: [1, 2, 3, 4, 5], times: [{ hour: 8, minute: 0 }] },
      }
    case 'interval':
      return { ...base, scheduleKind: 'every', everyMs: 30 * 60_000 }
    case 'once':
      return { ...base, scheduleKind: 'at', atMs: null }
  }
}
