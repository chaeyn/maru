import type { IconName } from './icons'
import type { RunStep } from '../../shared/assistant'
import { t, type MessageKey, type T } from '../i18n'
import { toolDisplayName } from '../../shared/tool-name-words'

export type StepFace = {
  icon: IconName
  label: string
}

const QUERY_MAX = 48
const COMMAND_MAX = 80
const LABEL_MAX = 160
const RAW_MAX = 140

type StepLabelSource = Pick<RunStep, 'tool' | 'title' | 'input' | 'status'>

const SEARCH_TOOLS = new Set(['search', 'grep', 'rg', 'glob', 'web_search'])
const SHELL_TOOLS = new Set(['shell', 'bash', 'exec', 'command', 'process', 'exec_command'])
const EDIT_TOOLS = new Set(['edit', 'apply_patch', 'notebookedit'])
const KNOWN_TOOLS = new Set([
  ...SEARCH_TOOLS,
  ...SHELL_TOOLS,
  ...EDIT_TOOLS,
  'connector_search',
  'history',
  'memory_search',
  'memory_get',
  'read',
  'write',
  'web_fetch',
  'browser',
  'connector_call',
  'worker',
  'sessions_spawn',
])

const SETTLED_SUMMARY_KEYS: Partial<Record<MessageKey, MessageKey>> = {
  'chat.thread.working': 'chat.step.summary.activity',
  'chat.step.runningCommand': 'chat.step.summary.command',
  'chat.step.checkingCommand': 'chat.step.summary.commandStatus',
  'chat.step.searching': 'chat.step.summary.search',
  'chat.step.searchingIn': 'chat.step.summary.searchIn',
  'chat.step.searchingFor': 'chat.step.summary.searchFor',
  'chat.step.searchingConnectors': 'chat.step.summary.connectorSearch',
  'chat.step.searchingConnectedItems': 'chat.step.summary.searchConnected',
  'chat.step.checkingConnectedItems': 'chat.step.summary.checkConnected',
  'chat.step.callingConnector': 'chat.step.summary.connector',
  'chat.step.searchingHistory': 'chat.step.summary.history',
  'chat.step.searchingHistoryFor': 'chat.step.summary.historyFor',
  'chat.step.searchingMemory': 'chat.step.summary.memory',
  'chat.step.searchingMemoryFor': 'chat.step.summary.memoryFor',
  'chat.step.readingFile': 'chat.step.summary.readFile',
  'chat.step.readingName': 'chat.step.summary.readName',
  'chat.step.writingFile': 'chat.step.summary.writeFile',
  'chat.step.writingName': 'chat.step.summary.writeName',
  'chat.step.editingFile': 'chat.step.summary.editFile',
  'chat.step.editingName': 'chat.step.summary.editName',
  'chat.step.readingPage': 'chat.step.summary.readPage',
  'chat.step.checkingTabs': 'chat.step.summary.tabs',
  'chat.step.usingBrowser': 'chat.step.summary.browser',
}

export function presentStep(step: StepLabelSource): StepFace {
  const tool = normalizeTool(step.tool)
  const mcp = mcpFace(tool)
  if (mcp) return bound(mcp)
  const args = readArgs(step)
  if (args) {
    const labeled = labelFromArgs(tool, args)
    if (labeled) return bound(labeled)
  }
  const title = step.title.trim()
  if (title && !isRawOutput(title)) {
    return bound({ icon: iconFor(tool), label: toolDisplayName(title) })
  }
  return bound({ icon: iconFor(tool), label: t(genericKey(tool)) })
}

export function presentStepSummary(step: StepLabelSource): StepFace {
  const tool = normalizeTool(step.tool)
  const args = readArgs(step) ?? {}
  const translate = step.status === 'running' ? t : settledSummary
  return bound({ icon: iconFor(tool), label: summaryLabel(tool, args, translate) })
}

const settledSummary: T = (key, params) => t(SETTLED_SUMMARY_KEYS[key] ?? key, params)

function summaryLabel(tool: string, args: Record<string, unknown>, translate: T): string {
  if (tool === 'process' && textArg(args, 'action') === 'poll') {
    return translate('chat.step.checkingCommand')
  }
  if (SHELL_TOOLS.has(tool)) return translate('chat.step.runningCommand')
  if (tool === 'connector_search') return translate('chat.step.searchingConnectors')
  if (tool === 'connector_call' || tool.startsWith('mcp__')) {
    const action = tool === 'connector_call' ? textArg(args, 'tool') : tool.split('__').at(-1)
    return translate(connectorSummaryKey(action ?? ''))
  }
  if (tool === 'browser') return translate(browserActionKey(args))
  if (SEARCH_TOOLS.has(tool)) {
    const location = fileLabel('chat.step.searchingIn', args, translate)
    if (location) return location
  }
  return specificLabel(tool, args, translate) ?? translate(genericKey(tool))
}

function connectorSummaryKey(action: string): MessageKey {
  const words = action.toLowerCase().split(/[^a-z]+/)
  if (words.some((word) => word === 'search' || word === 'find' || word === 'lookup')) {
    return 'chat.step.searchingConnectedItems'
  }
  if (
    words.some((word) => word === 'read' || word === 'get' || word === 'list' || word === 'fetch')
  ) {
    return 'chat.step.checkingConnectedItems'
  }
  return 'chat.step.callingConnector'
}

function bound(face: StepFace): StepFace {
  return { icon: face.icon, label: clip(face.label, LABEL_MAX) }
}

function normalizeTool(tool: string): string {
  const normalized = tool
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_')
  if (normalized === 'websearch') return 'web_search'
  if (normalized === 'webfetch') return 'web_fetch'
  return normalized
}

function mcpFace(tool: string): StepFace | null {
  const parts = tool.split('__')
  if (parts[0] !== 'mcp' || parts.length < 3) return null
  const service = capitalize(parts[1] ?? '')
  const action = parts.slice(2).join(' ').replace(/[_-]+/g, ' ').trim()
  if (!service || !action) return null
  return { icon: 'bolt', label: `${service}: ${action}` }
}

function readArgs(step: { title: string; input: string | null }): Record<string, unknown> | null {
  const fromInput = parseObject(step.input)
  if (fromInput) return fromInput
  const trimmed = step.input?.trim() ?? ''
  if (trimmed === '' || trimmed === '{}') return parseObject(step.title)
  return null
}

function parseObject(value: string | null): Record<string, unknown> | null {
  if (!value) return null
  const trimmed = value.trim()
  if (!trimmed.startsWith('{')) return null
  try {
    const parsed = JSON.parse(trimmed) as unknown
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null
    if (Object.keys(parsed).length === 0) return null
    return parsed as Record<string, unknown>
  } catch {
    return null
  }
}

function labelFromArgs(tool: string, args: Record<string, unknown>): StepFace | null {
  const specific = specificLabel(tool, args)
  if (specific) return { icon: iconFor(tool), label: specific }
  const description = textArg(args, 'description')
  if (description && !isRawOutput(description)) return { icon: iconFor(tool), label: description }
  if (KNOWN_TOOLS.has(tool)) return { icon: iconFor(tool), label: t(genericKey(tool)) }
  return null
}

function specificLabel(
  tool: string,
  args: Record<string, unknown>,
  translate: T = t,
): string | null {
  if (tool === 'connector_search')
    return searchLabel('chat.step.searchingConnectorsFor', args, translate)
  if (SEARCH_TOOLS.has(tool)) return searchLabel('chat.step.searchingFor', args, translate)
  if (tool === 'history') return searchLabel('chat.step.searchingHistoryFor', args, translate)
  if (tool === 'memory_search' || tool === 'memory_get') {
    return (
      searchLabel('chat.step.searchingMemoryFor', args, translate) ??
      memoryPathLabel(args, translate)
    )
  }
  if (SHELL_TOOLS.has(tool)) return shellLabel(tool, args)
  if (tool === 'read') return fileLabel('chat.step.readingName', args, translate)
  if (tool === 'write') return fileLabel('chat.step.writingName', args, translate)
  if (EDIT_TOOLS.has(tool)) return fileLabel('chat.step.editingName', args, translate)
  if (tool === 'web_fetch') return fetchLabel(args, translate)
  if (tool === 'browser') return browserLabel(args)
  if (tool === 'connector_call') return connectorLabel(args)
  if (tool === 'worker' || tool === 'sessions_spawn') return workerLabel(args)
  return null
}

function searchLabel(key: MessageKey, args: Record<string, unknown>, translate: T): string | null {
  const query = textArg(args, 'query') ?? textArg(args, 'q') ?? textArg(args, 'pattern')
  if (!query) return null
  return translate(key, { query: quoted(query) })
}

function memoryPathLabel(args: Record<string, unknown>, translate: T): string | null {
  const path = textArg(args, 'path') ?? textArg(args, 'file')
  if (!path) return null
  return translate('chat.step.searchingMemoryFor', { query: quoted(baseName(path)) })
}

function shellLabel(tool: string, args: Record<string, unknown>): string | null {
  const description = textArg(args, 'description')
  if (description && !isRawOutput(description)) {
    return clip(description, COMMAND_MAX)
  }
  const command = commandOf(args)
  if (tool === 'process' && textArg(args, 'action') === 'poll' && !command) {
    return t('chat.step.checkingCommand')
  }
  if (!command) return null
  const line = command.split('\n')[0]?.replace(/\s+/g, ' ').trim() ?? ''
  if (!line) return null
  return clip(line, COMMAND_MAX)
}

function fileLabel(key: MessageKey, args: Record<string, unknown>, translate: T): string | null {
  const path = textArg(args, 'path') ?? textArg(args, 'file_path') ?? textArg(args, 'file')
  if (!path) return null
  return translate(key, { name: baseName(path) })
}

function fetchLabel(args: Record<string, unknown>, translate: T): string | null {
  const url = textArg(args, 'url') ?? textArg(args, 'uri')
  if (!url) return null
  return translate('chat.step.readingName', { name: shortUrl(url) })
}

function browserLabel(args: Record<string, unknown>): string {
  const description = textArg(args, 'description')
  if (description && !isRawOutput(description)) return description
  return t(browserActionKey(args))
}

function browserActionKey(args: Record<string, unknown>): MessageKey {
  return /tab/i.test(textArg(args, 'action') ?? '')
    ? 'chat.step.checkingTabs'
    : 'chat.step.usingBrowser'
}

function connectorLabel(args: Record<string, unknown>): string | null {
  const connection = textArg(args, 'connection')
  const toolName = textArg(args, 'tool')
  if (!connection && !toolName) return null
  return toolDisplayName(`${connection ?? 'connector'} ${toolName ?? 'call'}`)
}

function workerLabel(args: Record<string, unknown>): string {
  const title = textArg(args, 'title') ?? textArg(args, 'label') ?? textArg(args, 'name')
  if (title && !isRawOutput(title)) return t('chat.step.startedWorkerNamed', { title })
  return t('chat.step.startedWorker')
}

function commandOf(args: Record<string, unknown>): string | null {
  for (const key of ['command', 'cmd', 'script']) {
    const value = args[key]
    if (typeof value === 'string' && value.trim()) return value
    if (
      Array.isArray(value) &&
      value.length > 0 &&
      value.every((item) => typeof item === 'string')
    ) {
      return value.join(' ')
    }
  }
  return null
}

function textArg(args: Record<string, unknown>, key: string): string | null {
  const value = args[key]
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : null
}

function baseName(path: string): string {
  const trimmed = path.trim()
  if (trimmed.startsWith('skill:')) {
    const name = trimmed.slice('skill:'.length).trim()
    return name || 'skill'
  }
  const parts = trimmed.split(/[/\\]/).filter((part) => part.length > 0)
  return parts.at(-1) ?? trimmed
}

function shortUrl(value: string): string {
  try {
    const url = new URL(value)
    const path = url.pathname === '/' ? '' : url.pathname
    return clip(`${url.host}${path}`, 60)
  } catch {
    return clip(value, 60)
  }
}

function quoted(value: string): string {
  const inner = clip(value.replaceAll('"', "'").replace(/\s+/g, ' ').trim(), QUERY_MAX)
  return `"${inner}"`
}

function capitalize(value: string): string {
  const words = value.replace(/[_-]+/g, ' ').trim()
  if (!words) return words
  return words.charAt(0).toUpperCase() + words.slice(1)
}

function clip(value: string, max: number): string {
  const text = value.trim()
  if (text.length <= max) return text
  return `${text.slice(0, Math.max(0, max - 1))}…`
}

function isRawOutput(value: string): boolean {
  const text = value.trim()
  if (!text || text.length > RAW_MAX) return true
  if (/^https?:\/\//i.test(text)) return true
  if (/^(?:\/|~\/|\.\/|[A-Za-z]:\\)/.test(text)) return true
  if (/PNG image data|JFIF|GIF89a|image data/i.test(text)) return true
  if (/artifact-[\w-]+\s+\d/.test(text)) return true
  if (/^Exit code\b/i.test(text)) return true
  return isJsonBlob(text)
}

function isJsonBlob(value: string): boolean {
  if (!value.startsWith('{') && !value.startsWith('[')) return false
  try {
    const parsed = JSON.parse(value) as unknown
    return typeof parsed === 'object' && parsed !== null
  } catch {
    return false
  }
}

function iconFor(tool: string): IconName {
  if (tool.startsWith('mcp__') || tool === 'connector_call') return 'bolt'
  if (SEARCH_TOOLS.has(tool) || tool === 'connector_search') return 'search'
  if (tool === 'history' || tool === 'sessions_yield') return 'clock'
  if (tool === 'memory_search' || tool === 'memory_get') return 'chip'
  if (tool === 'read') return 'file'
  if (tool === 'write' || EDIT_TOOLS.has(tool)) return 'compose'
  if (tool === 'web_fetch') return 'globe'
  if (tool === 'worker' || tool === 'sessions_spawn') return 'subagents'
  return 'fileCode'
}

function genericKey(tool: string): MessageKey {
  if (SHELL_TOOLS.has(tool)) return 'chat.step.command'
  if (SEARCH_TOOLS.has(tool)) return 'chat.step.searching'
  if (tool === 'connector_search') return 'chat.step.searchingConnectors'
  if (tool === 'history') return 'chat.step.searchingHistory'
  if (tool === 'memory_search' || tool === 'memory_get') return 'chat.step.searchingMemory'
  if (tool === 'read') return 'chat.step.readingFile'
  if (tool === 'write') return 'chat.step.writingFile'
  if (EDIT_TOOLS.has(tool)) return 'chat.step.editingFile'
  if (tool === 'web_fetch') return 'chat.step.readingPage'
  if (tool === 'browser') return 'chat.step.usingBrowser'
  if (tool === 'connector_call') return 'chat.step.callingConnector'
  if (tool === 'worker' || tool === 'sessions_spawn') return 'chat.step.startedWorker'
  return 'chat.thread.working'
}
