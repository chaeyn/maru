import type { SystemPreferences } from 'electron'

export function askMicrophone(
  platform: NodeJS.Platform,
  preferences: Pick<SystemPreferences, 'askForMediaAccess'>,
): Promise<boolean> {
  return platform === 'darwin' ? preferences.askForMediaAccess('microphone') : Promise.resolve(true)
}

type RendererPage = { readonly file: string; readonly devServer: string | null }

function isRendererPage(url: string, page: RendererPage): boolean {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return false
  }
  if (parsed.protocol === 'file:') return parsed.pathname === new URL(page.file).pathname
  return page.devServer !== null && parsed.origin === new URL(page.devServer).origin
}

export function allowsMicrophone(
  permission: string,
  details: { readonly mediaTypes?: readonly string[]; readonly requestingUrl?: string },
  page: RendererPage,
): boolean {
  const types = details.mediaTypes ?? []
  return (
    permission === 'media' &&
    types.length > 0 &&
    types.every((type) => type === 'audio') &&
    isRendererPage(details.requestingUrl ?? '', page)
  )
}
