import type { IpcMain } from 'electron'
import {
  ASSISTANT_CHANNELS,
  type RoutineDraftInput,
  type RoutineEditInput,
  type RoutineScheduleInput,
} from '../../shared/assistant'
import type { ServerRoutines } from '../server/routines'

type Routines = Pick<
  ServerRoutines,
  'setEnabled' | 'updateSchedule' | 'run' | 'open' | 'create' | 'edit' | 'remove'
>

export function parseRoutineScheduleInput(raw: unknown): RoutineScheduleInput | null {
  if (typeof raw !== 'object' || raw === null) return null
  const value = raw as Record<string, unknown>
  const finite = (input: unknown): input is number =>
    typeof input === 'number' && Number.isFinite(input)
  if (value.kind === 'every') {
    return finite(value.everyMs) && value.everyMs > 0
      ? { kind: 'every', everyMs: value.everyMs }
      : null
  }
  if (value.kind === 'at') return finite(value.atMs) ? { kind: 'at', atMs: value.atMs } : null
  if (value.kind !== undefined && value.kind !== 'cron') return null
  if (!Array.isArray(value.days) || !Array.isArray(value.times)) return null
  const days = value.days.filter((day): day is number => typeof day === 'number')
  const times = value.times.flatMap((time): { hour: number; minute: number }[] => {
    if (typeof time !== 'object' || time === null) return []
    const row = time as Record<string, unknown>
    if (typeof row.hour !== 'number' || typeof row.minute !== 'number') return []
    return [{ hour: row.hour, minute: row.minute }]
  })
  return { days, times }
}

function text(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed !== '' && trimmed.length <= max ? trimmed : null
}

function parseRoutineDraft(raw: unknown): RoutineDraftInput | null {
  if (typeof raw !== 'object' || raw === null) return null
  const value = raw as Record<string, unknown>
  const agentId = text(value.agentId, 200)
  const name = text(value.name, 200)
  const prompt = text(value.prompt, 100_000)
  const schedule = parseRoutineScheduleInput(value.schedule)
  if (!agentId || !name || !prompt || !schedule) return null
  return { agentId, name, prompt, schedule }
}

function parseRoutineEdit(raw: unknown): RoutineEditInput | null {
  if (typeof raw !== 'object' || raw === null) return null
  const value = raw as Record<string, unknown>
  const id = text(value.id, 200)
  const name = text(value.name, 200)
  const prompt = text(value.prompt, 100_000)
  const schedule = parseRoutineScheduleInput(value.schedule)
  if (!id || !name || !prompt || !schedule) return null
  return { id, name, prompt, schedule }
}

export function registerRoutinesIpc(ipc: Pick<IpcMain, 'handle'>, routines: Routines) {
  ipc.handle(ASSISTANT_CHANNELS.setRoutineEnabled, (_event, id: unknown, enabled: unknown) => {
    if (typeof id !== 'string' || typeof enabled !== 'boolean') {
      return { ok: false, error: 'Invalid routine toggle' }
    }
    return routines.setEnabled(id, enabled)
  })
  ipc.handle(ASSISTANT_CHANNELS.updateRoutineSchedule, (_event, id: unknown, raw: unknown) => {
    const schedule = typeof id === 'string' ? parseRoutineScheduleInput(raw) : null
    if (typeof id !== 'string' || !schedule) return { ok: false, error: 'Invalid routine schedule' }
    return routines.updateSchedule(id, schedule)
  })
  ipc.handle(ASSISTANT_CHANNELS.runRoutine, (_event, id: unknown) => {
    if (typeof id !== 'string') return { ok: false, error: 'Invalid routine id' }
    return routines.run(id)
  })
  ipc.handle(ASSISTANT_CHANNELS.openRoutineSession, (_event, id: unknown) => {
    if (typeof id !== 'string') return { ok: false, error: 'Invalid routine id' }
    return routines.open(id)
  })
  ipc.handle(ASSISTANT_CHANNELS.createRoutine, (_event, raw: unknown) => {
    const input = parseRoutineDraft(raw)
    return input ? routines.create(input) : { ok: false, error: 'Invalid routine' }
  })
  ipc.handle(ASSISTANT_CHANNELS.editRoutine, (_event, raw: unknown) => {
    const input = parseRoutineEdit(raw)
    return input ? routines.edit(input) : { ok: false, error: 'Invalid routine' }
  })
  ipc.handle(ASSISTANT_CHANNELS.deleteRoutine, (_event, id: unknown) => {
    if (typeof id !== 'string' || id === '') return { ok: false, error: 'Invalid routine id' }
    return routines.remove(id)
  })
}
