import { lstat } from 'node:fs/promises'
import { IMPORT_SOURCES, type ImportSourceId } from '../../shared/import'
import {
  firstModelId,
  LOCAL_MODEL_HOSTS,
  localModelBaseUrl,
  type FirstRunDetection,
  type LocalModelHost,
} from '../../shared/first-run'
import { computerRoot } from '../import/roots'

export const PROBE_TIMEOUT_MS = 1500

export type DetectDeps = {
  fetch: typeof fetch
  env: NodeJS.ProcessEnv
  home: string
  platform: NodeJS.Platform
  serverIsLocal(): boolean
}

async function probe(
  host: (typeof LOCAL_MODEL_HOSTS)[number],
  fetchImpl: typeof fetch,
): Promise<LocalModelHost | null> {
  try {
    const baseUrl = localModelBaseUrl(host.port)
    const response = await fetchImpl(`${baseUrl}/models`, {
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
    })
    if (!response.ok) return null
    const model = firstModelId(await response.json())
    return model === null ? null : { id: host.id, label: host.label, baseUrl, model }
  } catch {
    return null
  }
}

async function isRealDirectory(path: string): Promise<boolean> {
  try {
    const info = await lstat(path)
    return info.isDirectory() && !info.isSymbolicLink()
  } catch {
    return false
  }
}

async function agentFound(source: ImportSourceId, deps: DetectDeps): Promise<boolean> {
  try {
    const root = await computerRoot(source, deps.env, deps.home, deps.platform)
    return root !== null && (await isRealDirectory(root))
  } catch {
    return false
  }
}

export async function detectFirstRun(deps: DetectDeps): Promise<FirstRunDetection> {
  const wantsModels = deps.serverIsLocal()
  const [hosts, found] = await Promise.all([
    wantsModels
      ? Promise.all(LOCAL_MODEL_HOSTS.map((host) => probe(host, deps.fetch)))
      : Promise.resolve([]),
    Promise.all(IMPORT_SOURCES.map((source) => agentFound(source, deps))),
  ])
  return {
    localModels: hosts.filter((host): host is LocalModelHost => host !== null),
    agents: IMPORT_SOURCES.filter((_, index) => found[index]),
  }
}
