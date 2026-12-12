import {
  isSilentAssistantText,
  type Message,
  type Routine,
  type RunStep,
} from '../../shared/assistant'
import { isSchedulerUserTurn } from './sysEvents'
import type { TimelineEntry } from './timeline'
import { t } from '../i18n'

export { isSchedulerUserTurn }

const CRON_TAG_RE = /^\[cron:([^\s\]]+)(?:\s+([^\]]+))?\]/

export type BriefingRun = {
  id: string
  at: number
  routineName: string
  output: Message
  steps?: RunStep[]
  error?: boolean
}

export type BriefingFeedItem = { kind: 'briefing-card'; key: string; run: BriefingRun }

export function isSilentBriefingOutput(text: string): boolean {
  return isSilentAssistantText(text)
}

export function readCronTag(message: Message): { jobId: string; name: string | null } | null {
  const fromPrefix = parseCronTagText(message.provenance?.sourcePromptPrefix ?? message.text.trim())
  if (fromPrefix) return fromPrefix
  const jobId = message.provenance?.jobId
  return jobId ? { jobId, name: null } : null
}

function parseCronTagText(text: string): { jobId: string; name: string | null } | null {
  const match = CRON_TAG_RE.exec(text.trim())
  if (!match) return null
  return { jobId: match[1] ?? '', name: match[2]?.trim() || null }
}

export function routineNameForWake(
  message: Message,
  routines: readonly Routine[],
  sessionTitle: string | null,
): string {
  const tag = readCronTag(message)
  if (tag?.name) return tag.name
  if (tag?.jobId) {
    const byId = routines.find((routine) => routine.id === tag.jobId)
    if (byId?.name) return byId.name
  }
  const tool = message.provenance?.sourceTool?.toLowerCase()
  if (tool === 'heartbeat') return t('chat.routine.heartbeat')
  if (sessionTitle?.trim()) return sessionTitle.trim()
  return t('chat.routine.scheduledRun')
}

export function routineRuns(input: {
  entries: readonly TimelineEntry[]
  routines: readonly Routine[]
  sessionTitle: string | null
}): BriefingRun[] {
  return segmentEntries(input.entries).flatMap((segment) => {
    if (segment.kind !== 'scheduler') return []
    const run = briefingRunFromTurn(segment.entries, input.routines, input.sessionTitle)
    return run ? [run] : []
  })
}

type Segment =
  { kind: 'scheduler'; entries: TimelineEntry[] } | { kind: 'human'; entries: TimelineEntry[] }

function segmentEntries(entries: readonly TimelineEntry[]): Segment[] {
  const segments: Segment[] = []
  let index = 0
  while (index < entries.length) {
    const entry = entries[index]
    if (!entry) break

    if (entry.message.role === 'tool') {
      const open = segments.at(-1)
      if (open?.kind === 'human') open.entries.push(entry)
      else segments.push({ kind: 'human', entries: [entry] })
      index += 1
      continue
    }

    if (entry.message.role === 'user' && isSchedulerUserTurn(entry.message)) {
      const end = turnEnd(entries, index)
      segments.push({ kind: 'scheduler', entries: entries.slice(index, end) })
      index = end
      continue
    }

    if (entry.message.role === 'user') {
      const end = turnEnd(entries, index)
      segments.push({ kind: 'human', entries: entries.slice(index, end) })
      index = end
      continue
    }

    if (entry.message.role === 'assistant' || entry.message.role === 'system') {
      segments.push({ kind: 'scheduler', entries: [entry] })
      index += 1
      continue
    }

    index += 1
  }
  return segments
}

function turnEnd(entries: readonly TimelineEntry[], start: number): number {
  let end = start + 1
  while (end < entries.length) {
    const next = entries[end]
    if (next && next.message.role === 'user') break
    end += 1
  }
  return end
}

function briefingRunFromTurn(
  entries: TimelineEntry[],
  routines: readonly Routine[],
  sessionTitle: string | null,
): BriefingRun | null {
  const prompt = entries.find((entry) => entry.message.role === 'user')?.message
  const output = entries
    .map((entry) => entry.message)
    .findLast(
      (message) =>
        message.role === 'assistant' &&
        (!isSilentBriefingOutput(message.text) || message.attachments.length > 0),
    )
  if (!output) return null
  const wake: Message = prompt ?? {
    id: output.id,
    role: 'user',
    text: '',
    timestamp: output.timestamp,
    attachments: [],
    error: false,
    tool: null,
  }
  return {
    id: output.id,
    at: output.timestamp,
    routineName: routineNameForWake(wake, routines, sessionTitle),
    output,
  }
}
