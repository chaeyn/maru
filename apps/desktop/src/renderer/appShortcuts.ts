import { AGENT_SHORTCUT_COUNT } from './assistant/context'
import { matchPaneKey, matchZoomKey } from './workspace/workspaceKeys'

type KeyFields = Pick<KeyboardEvent, 'key' | 'code' | 'shiftKey' | 'ctrlKey' | 'altKey' | 'metaKey'>

function isMac(platform: string): boolean {
  return platform === 'darwin'
}

function hasAppModifier(event: KeyFields, platform: string): boolean {
  return isMac(platform) ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey
}

type GlobalAppShortcut =
  | { readonly type: 'palette' }
  | { readonly type: 'quick-chat' }
  | { readonly type: 'settings' }
  | { readonly type: 'new-document' }
  | { readonly type: 'search-documents' }
  | { readonly type: 'bot'; readonly slot: number }

export function quickChatShortcutLabel(platform: string): string {
  return isMac(platform) ? '⌘⇧K' : 'Ctrl+Shift+K'
}

export function documentShortcutLabel(
  kind: 'new-document' | 'search-documents',
  platform: string,
): string {
  const mac = isMac(platform)
  if (kind === 'new-document') return mac ? '⌘⇧N' : 'Ctrl+Shift+N'
  return mac ? '⌘⇧F' : 'Ctrl+Alt+F'
}

export function matchGlobalAppShortcut(
  event: KeyFields,
  platform: string,
): GlobalAppShortcut | null {
  if (!hasAppModifier(event, platform)) return null

  if (event.altKey) {
    if (event.shiftKey) return null
    const match = /^Digit([1-9])$/.exec(event.code) ?? /^([1-9])$/.exec(event.key)
    const slot = match ? Number(match[1]) : 0
    if (slot >= 1 && slot <= AGENT_SHORTCUT_COUNT) return { type: 'bot', slot }
    if (!isMac(platform) && (event.code === 'KeyF' || event.key.toLowerCase() === 'f')) {
      return { type: 'search-documents' }
    }
    return null
  }

  if (event.shiftKey) {
    if (event.code === 'KeyK' || event.key.toLowerCase() === 'k') return { type: 'quick-chat' }
    if (event.code === 'KeyN' || event.key.toLowerCase() === 'n') return { type: 'new-document' }
    if (isMac(platform) && (event.code === 'KeyF' || event.key.toLowerCase() === 'f')) {
      return { type: 'search-documents' }
    }
    return null
  }

  if (event.key === ',' || event.code === 'Comma') {
    return { type: 'settings' }
  }
  if (event.code === 'KeyK' || event.key.toLowerCase() === 'k') {
    return { type: 'palette' }
  }
  return null
}

export function terminalDefersToApp(event: KeyFields, platform: string): boolean {
  if (matchPaneKey(event, platform)) return true
  if (matchZoomKey(event, platform)) return true
  if (matchGlobalAppShortcut(event, platform)) return true
  return isMac(platform) && event.metaKey && !event.ctrlKey
}
