import { t } from './i18n'
import { nfc } from './nfc'

export const ARTIFACT_SCHEME = 'maru-artifact'

export const ARTIFACT_PARTITION = 'persist:maru-artifacts'

const ARTIFACT_HOSTS: readonly string[] = [
  'cdnjs.cloudflare.com',
  'cdn.jsdelivr.net',
  'unpkg.com',
  'cdn.tailwindcss.com',
  'code.jquery.com',
  'fonts.googleapis.com',
  'fonts.gstatic.com',
]

const MEDIA_ID = /^[0-9a-f]{64}$/

export const ARTIFACT_PAGE_PATH = '/'
export const ARTIFACT_MARKDOWN_PATH = '/markdown'
export const ARTIFACT_SVG_PATH = '/svg'
export const ARTIFACT_SOURCE_PATH = '/source'

export const ARTIFACT_PATHS: readonly string[] = [
  ARTIFACT_PAGE_PATH,
  ARTIFACT_MARKDOWN_PATH,
  ARTIFACT_SVG_PATH,
  ARTIFACT_SOURCE_PATH,
]

export const ARTIFACT_TEXT_MAX_BYTES = 5 * 1024 * 1024

export const ARTIFACT_IPC_CHANNELS = {
  readText: 'artifacts:read-text',
  readBytes: 'artifacts:read-bytes',
  readDocText: 'artifacts:read-doc-text',
  saveFolder: 'artifacts:save-folder',
} as const

export type ArtifactTextResult = { ok: true; text: string } | { ok: false; error: string }

export type ArtifactBytesResult =
  { ok: true; bytes: Uint8Array } | { ok: false; error: string; tooLarge?: true }

export type ArtifactDocTextResult =
  { ok: true; text: string } | { ok: false; error: string; tooLarge?: true }

export type ArtifactSaveFolderResult =
  { ok: true } | { ok: false; skipped: true } | { ok: false; error: string }

export type ArtifactApi = {
  readText(mediaId: string): Promise<ArtifactTextResult>
  readBytes(mediaId: string, maxBytes: number): Promise<ArtifactBytesResult>
  readDocText?(mediaId: string): Promise<ArtifactDocTextResult>
  saveFolder(mediaId: string, name: string): Promise<ArtifactSaveFolderResult>
}

export function artifactUrl(mediaId: string, path: string = ARTIFACT_PAGE_PATH): string {
  return `${ARTIFACT_SCHEME}://${mediaId}${path}`
}

export function artifactPathname(raw: string): string {
  let pathname: string
  try {
    pathname = new URL(raw).pathname
  } catch {
    return ''
  }
  try {
    return decodeURIComponent(pathname)
  } catch {
    return pathname
  }
}

type ArtifactResolveResult = string | null | { readonly error: string }

export async function resolveArtifactFile(
  resolve: (mediaId: string) => Promise<ArtifactResolveResult>,
  mediaId: string,
): Promise<{ path: string } | { error: string }> {
  try {
    const found = await resolve(mediaId)
    if (typeof found === 'string' && found !== '') return { path: found }
    if (found && typeof found === 'object' && found.error.trim() !== '')
      return { error: found.error }
  } catch (error) {
    const message = error instanceof Error ? error.message.trim() : ''
    if (message) return { error: message }
  }
  return { error: 'This page could not be loaded.' }
}

export function artifactSourceUrl(mediaId: string, view: string = ARTIFACT_PAGE_PATH): string {
  const source = artifactUrl(mediaId, ARTIFACT_SOURCE_PATH)
  return view === ARTIFACT_PAGE_PATH ? source : `${source}?view=${encodeURIComponent(view)}`
}

export function artifactViewPath(raw: string): string {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return ARTIFACT_PAGE_PATH
  }
  const path =
    url.pathname === ARTIFACT_SOURCE_PATH ? (url.searchParams.get('view') ?? '') : url.pathname
  return path !== ARTIFACT_SOURCE_PATH && ARTIFACT_PATHS.includes(path) ? path : ARTIFACT_PAGE_PATH
}

export function isArtifactMediaId(raw: unknown): raw is string {
  return typeof raw === 'string' && MEDIA_ID.test(raw)
}

export function artifactMediaId(raw: string): string | null {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return null
  }
  if (url.protocol !== `${ARTIFACT_SCHEME}:`) return null
  return MEDIA_ID.test(url.hostname) ? url.hostname : null
}

export function isArtifactUrl(raw: string): boolean {
  return artifactMediaId(raw) !== null
}

function ownPageName(title: string, url: string): string | null {
  const name = title.trim()
  if (!name || name === url || name.toLowerCase().startsWith(`${ARTIFACT_SCHEME}:`)) return null
  const id = artifactMediaId(url)
  if (id && name.toLowerCase().startsWith(id)) return null
  return nfc(name)
}

export function artifactPageName(title: string, url: string): string {
  return ownPageName(title, url) ?? t('artifacts.page')
}

export function artifactTabName(title: string, url: string, openedName = ''): string {
  return ownPageName(title, url) ?? artifactPageName(openedName, url)
}

export type ArtifactKind = 'html' | 'markdown' | 'svg'

export function artifactKindOf(file: {
  readonly name: string
  readonly mimeType: string
}): ArtifactKind | null {
  const type = file.mimeType.split(';')[0]?.trim().toLowerCase()
  const octet = type === 'application/octet-stream'
  if (type === 'text/html' || (octet && /\.html?$/i.test(file.name))) return 'html'
  if (type === 'text/markdown' || (octet && /\.(?:md|markdown)$/i.test(file.name)))
    return 'markdown'
  if (type === 'image/svg+xml' || (octet && /\.svg$/i.test(file.name))) return 'svg'
  return null
}

export function isArtifactFile(file: {
  readonly name: string
  readonly mimeType: string
}): boolean {
  return artifactKindOf(file) !== null
}

export function artifactRequestAllowed(raw: string): boolean {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return false
  }
  if (url.protocol === `${ARTIFACT_SCHEME}:`) return MEDIA_ID.test(url.hostname)
  if (url.protocol === 'data:' || url.protocol === 'blob:' || url.protocol === 'about:') return true
  return url.protocol === 'https:' && ARTIFACT_HOSTS.includes(url.hostname)
}

export function artifactContentSecurityPolicy(): string {
  const hosts = ARTIFACT_HOSTS.map((host) => `https://${host}`).join(' ')
  return [
    `default-src 'self' 'unsafe-inline' 'unsafe-eval' data: blob: ${hosts}`,
    `connect-src 'self' data: blob: ${hosts}`,
    "form-action 'none'",
    "base-uri 'none'",
    "object-src 'none'",
  ].join('; ')
}
