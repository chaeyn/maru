import { isSilentAssistantText, type Message, type MessageProvenance } from './assistant'
import { stripTeamPostPreamble } from './teamRouting'

export const NOTHING_NEW_PREVIEW = 'Nothing new'

const CRON_TAG_RE = /^\[cron:([^\s\]]+)(?:\s+([^\]]+))?\]/

const SCHEDULER_SOURCE_TOOLS = new Set([
  'cron',
  'cron_execution',
  'heartbeat',
  'cron_failure_repair',
])

const PREVIEW_MAX_CHARS = 160
const PREVIEW_MAX_LINES = 2

function isInternalSystemProvenance(provenance: MessageProvenance | undefined): boolean {
  return provenance?.kind === 'internal_system'
}

export function isSchedulerProvenance(provenance: MessageProvenance | undefined): boolean {
  if (!isInternalSystemProvenance(provenance)) return false
  const tool = provenance?.sourceTool?.trim().toLowerCase()
  return !!tool && SCHEDULER_SOURCE_TOOLS.has(tool)
}

export function hasInternalWakeTextMarker(text: string): boolean {
  const trimmed = text.trim()
  if (!trimmed) return false
  return CRON_TAG_RE.test(trimmed)
}

function isInternalUserTurn(
  message: Pick<Message, 'role' | 'text' | 'display' | 'provenance'>,
): boolean {
  if (message.role !== 'user') return false
  if (message.display === false) return true
  if (message.provenance?.kind === 'external_user') return false
  if (isInternalSystemProvenance(message.provenance)) return true
  if (message.provenance?.kind === 'inter_session') return true
  return hasInternalWakeTextMarker(message.text)
}

function isInternalPreviewText(text: string): boolean {
  const trimmed = text.trim()
  if (!trimmed) return false
  if (isSilentAssistantText(trimmed)) return true
  return hasInternalWakeTextMarker(trimmed)
}

export function stripMarkdownForPreview(text: string): string {
  return text
    .replace(/\r\n/g, '\n')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[[^\]]*]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)]\([^)]*\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/^\s*\d+\.\s+/gm, '')
    .replace(/(\*\*|__)(.*?)\1/g, '$2')
    .replace(/(\*|_)(.*?)\1/g, '$2')
    .replace(/^\s*>\s?/gm, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function clipPreview(text: string): string {
  const lines = text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, PREVIEW_MAX_LINES)
  let joined = lines.join('\n')
  if (joined.length > PREVIEW_MAX_CHARS) {
    joined = `${joined.slice(0, PREVIEW_MAX_CHARS - 1)}…`
  }
  return joined
}

export function sanitizeSessionPreviewText(text: string | null | undefined): string {
  if (typeof text !== 'string') return ''
  const trimmed = stripTeamPostPreamble(text).trim()
  if (!trimmed) return ''
  if (isInternalPreviewText(trimmed) || isSilentAssistantText(trimmed)) return NOTHING_NEW_PREVIEW
  return clipPreview(stripMarkdownForPreview(trimmed))
}

export function sessionPreviewFromMessages(messages: readonly Message[]): string {
  let sawAssistantTurn = false
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index]
    if (!message) continue
    if (message.role === 'user' && isInternalUserTurn(message)) continue
    if (message.role === 'user') {
      return sawAssistantTurn ? NOTHING_NEW_PREVIEW : ''
    }
    if (message.role !== 'assistant') continue
    sawAssistantTurn = true
    const visible = stripTeamPostPreamble(message.text)
    if (isSilentAssistantText(visible) && message.attachments.length === 0) continue
    if (message.attachments.length > 0 && isSilentAssistantText(visible)) {
      const names = message.attachments.map((attachment) => attachment.name).filter(Boolean)
      if (names.length > 0) return clipPreview(names.join(', '))
      continue
    }
    const plain = clipPreview(stripMarkdownForPreview(visible))
    if (plain) return plain
  }
  return sawAssistantTurn ? NOTHING_NEW_PREVIEW : ''
}
