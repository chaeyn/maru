import { lstat, readdir } from 'node:fs/promises'
import { posix, win32 } from 'node:path'
import type { ImportSourceId } from '../../shared/import.js'

const AGENT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

type Paths = typeof posix

function pathsFor(platform: NodeJS.Platform): Paths {
  return platform === 'win32' ? win32 : posix
}

function nonEmpty(value: string | undefined): string | undefined {
  if (value === undefined || value.length === 0) return undefined
  return value
}

function defaultClaudeRoot(
  env: NodeJS.ProcessEnv,
  home: string,
  platform: NodeJS.Platform,
): string {
  const configured = nonEmpty(env.CLAUDE_CONFIG_DIR)
  if (configured !== undefined) return configured
  const paths = pathsFor(platform)
  if (platform === 'win32') return paths.join(nonEmpty(env.USERPROFILE) ?? home, '.claude')
  return paths.join(home, '.claude')
}

export function defaultCodexRoot(
  env: NodeJS.ProcessEnv,
  home: string,
  platform: NodeJS.Platform,
): string {
  const configured = nonEmpty(env.CODEX_HOME)
  if (configured !== undefined) return configured
  const paths = pathsFor(platform)
  if (platform === 'win32') return paths.join(nonEmpty(env.USERPROFILE) ?? home, '.codex')
  return paths.join(home, '.codex')
}

function grokAppDataDir(env: NodeJS.ProcessEnv, home: string, platform: NodeJS.Platform): string {
  const paths = pathsFor(platform)
  if (platform === 'darwin') return paths.join(home, 'Library', 'Application Support')
  if (platform === 'win32') {
    const appData = nonEmpty(env.APPDATA)
    if (appData !== undefined) return appData
    return paths.join(nonEmpty(env.USERPROFILE) ?? home, 'AppData', 'Roaming')
  }
  const xdg = nonEmpty(env.XDG_CONFIG_HOME)
  if (xdg !== undefined) return xdg
  return paths.join(home, '.config')
}

export async function computerRoot(
  source: ImportSourceId,
  env: NodeJS.ProcessEnv,
  home: string,
  platform: NodeJS.Platform,
): Promise<string | null> {
  if (source === 'grok-bot') return searchGrokRoot(env, home, platform)
  if (source === 'codex') return defaultCodexRoot(env, home, platform)
  return defaultClaudeRoot(env, home, platform)
}

export function missingSourceMessage(source: ImportSourceId): string {
  if (source === 'codex') return 'Codex data was not found on this computer.'
  if (source === 'claude-code') return 'Claude Code data was not found on this computer.'
  return 'Grok Bot data was not found on this computer. Choose a data folder or a bundle zip.'
}

async function searchGrokRoot(
  env: NodeJS.ProcessEnv,
  home: string,
  platform: NodeJS.Platform,
): Promise<string | null> {
  const paths = pathsFor(platform)
  const parent = grokAppDataDir(env, home, platform)
  let entries
  try {
    entries = await readdir(parent, { withFileTypes: true })
  } catch (error) {
    const code = errorCode(error)
    if (code === 'ENOENT' || code === 'ENOTDIR') return null
    throw error
  }
  const found: string[] = []
  for (const entry of entries) {
    if (entry.isSymbolicLink() || !entry.isDirectory()) continue
    const dir = paths.join(parent, entry.name)
    if (await qualifies(dir, paths)) found.push(dir)
    if (found.length > 1) return null
  }
  const only = found[0]
  return found.length === 1 && only !== undefined ? only : null
}

async function qualifies(dir: string, paths: Paths): Promise<boolean> {
  if (!(await isDirectory(dir))) return false
  const deleted = await isRegularFile(paths.join(dir, 'deleted-agents.json'))
  const sourceMap = await isRegularFile(paths.join(dir, 'source-map.json'))
  if (!deleted && !sourceMap) return false
  const agents = paths.join(dir, 'agents')
  if (!(await isDirectory(agents))) return false
  const entries = await readdir(agents, { withFileTypes: true })
  for (const entry of entries) {
    if (entry.isSymbolicLink() || !entry.isDirectory()) continue
    if (!AGENT_ID.test(entry.name)) continue
    if (await isRegularFile(paths.join(agents, entry.name, 'profile.json'))) return true
  }
  return false
}

async function isDirectory(path: string): Promise<boolean> {
  try {
    const info = await lstat(path)
    return info.isDirectory() && !info.isSymbolicLink()
  } catch (error) {
    if (errorCode(error) === 'ENOENT') return false
    throw error
  }
}

async function isRegularFile(path: string): Promise<boolean> {
  try {
    const info = await lstat(path)
    return info.isFile() && !info.isSymbolicLink()
  } catch (error) {
    if (errorCode(error) === 'ENOENT') return false
    throw error
  }
}

function errorCode(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null || !('code' in error)) return undefined
  const code = error.code
  return typeof code === 'string' ? code : undefined
}
