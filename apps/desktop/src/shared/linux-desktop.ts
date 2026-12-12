import { t } from './i18n'

export const LINUX_DESKTOP_CHANNELS = {
  view: 'linux-desktop:view',
  takeover: 'linux-desktop:takeover',
  handback: 'linux-desktop:handback',
} as const

const DESKTOP_REF_PREFIX = 'desktop:'

export type LinuxDesktopResult =
  { ok: true; url: string; paused: boolean } | { ok: false; error: string }

export type LinuxDesktopApi = {
  view(bot: string): Promise<LinuxDesktopResult>
  takeover(bot: string): Promise<LinuxDesktopResult>
  handback(bot: string): Promise<LinuxDesktopResult>
}

export function isDesktopRef(ref: string | null | undefined): ref is string {
  return typeof ref === 'string' && ref.startsWith(DESKTOP_REF_PREFIX)
}

export function desktopBotFromRef(ref: string): string {
  return ref.startsWith(DESKTOP_REF_PREFIX) ? ref.slice(DESKTOP_REF_PREFIX.length) : ''
}

export function desktopRef(bot: string): string {
  return `${DESKTOP_REF_PREFIX}${bot}`
}

export function desktopPaneTitle(ref: string): string {
  const bot = desktopBotFromRef(ref)
  return bot.length > 0 ? bot : t('system.desktop')
}

export function desktopViewUrl(serverUrl: string | null, viewPath: string | null): string {
  if (
    serverUrl === null ||
    serverUrl.startsWith('ssh://') ||
    viewPath === null ||
    viewPath.length === 0
  ) {
    return ''
  }
  const httpUrl = serverUrl.replace(/^ws/i, 'http')
  const base = httpUrl.endsWith('/') ? httpUrl.slice(0, -1) : httpUrl
  const path = viewPath.startsWith('/') ? viewPath : `/${viewPath}`
  return `${base}${path}`
}
