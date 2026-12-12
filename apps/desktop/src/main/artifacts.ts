import { readFile } from 'node:fs/promises'
import type { Event, Session, WebContents } from 'electron'
import {
  ARTIFACT_MARKDOWN_PATH,
  ARTIFACT_PARTITION,
  ARTIFACT_PATHS,
  ARTIFACT_SCHEME,
  ARTIFACT_SOURCE_PATH,
  ARTIFACT_SVG_PATH,
  artifactContentSecurityPolicy,
  artifactMediaId,
  artifactPathname,
  artifactRequestAllowed,
  isArtifactUrl,
  resolveArtifactFile,
} from '../shared/artifacts'
import { artifactFileResponse } from './artifactFiles'
import { artifactSourcePage } from './artifactSource'
import { BROWSER_CHANNELS, isHttpUrl } from '../shared/browser'
import { artifactLoadErrorPage, markdownPage, svgPage } from './artifact-pages'

type ArtifactDeps = {
  session: Pick<typeof import('electron').session, 'fromPartition'>
  resolve(mediaId: string): Promise<string | null | { error: string }>
  sendToHost(host: WebContents, channel: string, payload: unknown): void
  read?: (path: string) => Promise<Uint8Array>
}

type ArtifactController = {
  session: Session
  onWebContentsCreated(event: Event, contents: WebContents): void
  dispose(): void
}

export function registerArtifactScheme(protocol: {
  registerSchemesAsPrivileged(schemes: Electron.CustomScheme[]): void
}): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: ARTIFACT_SCHEME,
      privileges: { standard: true, secure: true, supportFetchAPI: true },
    },
  ])
}

const ARTIFACT_SOURCE_CSP =
  "default-src 'none'; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'"

function responseHeaders(
  contentType: string,
  policy = artifactContentSecurityPolicy(),
): Record<string, string> {
  return {
    'content-type': contentType,
    'content-security-policy': policy,
    'x-content-type-options': 'nosniff',
    'cache-control': 'no-store',
  }
}

function htmlResponse(body: string | Uint8Array, policy?: string): Response {
  return new Response(typeof body === 'string' ? body : new Uint8Array(body), {
    headers: responseHeaders('text/html; charset=utf-8', policy),
  })
}

function notFound(message = 'Not found'): Response {
  return new Response(message, {
    status: 404,
    headers: responseHeaders('text/plain; charset=utf-8'),
  })
}

function loadError(reason: string): Response {
  return new Response(artifactLoadErrorPage(reason), {
    status: 404,
    headers: responseHeaders('text/html; charset=utf-8'),
  })
}

export async function artifactResponse(
  url: string,
  deps: Pick<ArtifactDeps, 'resolve' | 'read'>,
): Promise<Response> {
  const listed = await artifactFileResponse(url, deps)
  if (listed) return listed
  const id = artifactMediaId(url)
  if (!id) return notFound()
  const path = artifactPathname(url)
  if (!ARTIFACT_PATHS.includes(path)) return notFound()
  const located = await resolveArtifactFile(deps.resolve, id)
  if (!('path' in located)) return loadError(located.error)
  const bytes = await (deps.read ?? readFile)(located.path)
  if (path === ARTIFACT_SOURCE_PATH) {
    return htmlResponse(artifactSourcePage(new TextDecoder().decode(bytes)), ARTIFACT_SOURCE_CSP)
  }
  if (path === ARTIFACT_MARKDOWN_PATH) return htmlResponse(markdownPage(bytes))
  if (path === ARTIFACT_SVG_PATH) return htmlResponse(svgPage(bytes))
  return htmlResponse(bytes)
}

export function configureArtifacts(deps: ArtifactDeps): ArtifactController {
  const session = deps.session.fromPartition(ARTIFACT_PARTITION)
  session.protocol.handle(ARTIFACT_SCHEME, (request) => artifactResponse(request.url, deps))
  session.webRequest.onBeforeRequest((details, callback) => {
    callback({ cancel: !artifactRequestAllowed(details.url) })
  })
  session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
  session.setPermissionCheckHandler(() => false)

  const wired = new WeakSet<WebContents>()
  const onWebContentsCreated = (_event: Event, contents: WebContents): void => {
    if (contents.getType() !== 'webview' || contents.session !== session || wired.has(contents))
      return
    wired.add(contents)
    contents.on('dom-ready', () => {
      void contents.insertCSS('html { background-color: Canvas; }', { cssOrigin: 'user' })
    })
    contents.on('will-navigate', (event, url) => {
      if (isArtifactUrl(url)) return
      event.preventDefault()
      const host = contents.hostWebContents
      if (isHttpUrl(url) && host && !host.isDestroyed()) {
        deps.sendToHost(host, BROWSER_CHANNELS.openUrl, { url, guestWebContentsId: contents.id })
      }
    })
  }

  return {
    session,
    onWebContentsCreated,
    dispose: () => {
      session.webRequest.onBeforeRequest(null)
      session.protocol.unhandle(ARTIFACT_SCHEME)
    },
  }
}
