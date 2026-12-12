import { realpathSync, statSync } from 'node:fs'
import { isAbsolute, normalize, resolve } from 'node:path'
import { parseLocalFilePath } from '../../shared/local-files'

type ResolvedLocalFile = {
  path: string
  size: number
}

export function resolveLocalFile(raw: unknown): ResolvedLocalFile | string {
  const parsed = parseLocalFilePath(raw)
  if (!parsed) return 'Path must be an absolute local file path.'

  const normalized = normalize(parsed)
  if (!isAbsolute(normalized)) return 'Path must be absolute.'

  let real: string
  try {
    real = realpathSync(normalized)
  } catch {
    return 'File not found.'
  }

  if (!isAbsolute(real)) return 'Path must be absolute.'

  let stats: ReturnType<typeof statSync>
  try {
    stats = statSync(real)
  } catch {
    return 'File not found.'
  }
  if (!stats.isFile()) return 'Path is not a file.'

  return { path: real, size: stats.size }
}

export function resolveLocalPath(raw: unknown): string | { error: string } {
  const parsed = parseLocalFilePath(raw)
  if (!parsed) return { error: 'Path must be an absolute local file path.' }
  const normalized = resolve(normalize(parsed))
  if (!isAbsolute(normalized)) return { error: 'Path must be absolute.' }
  if (normalized.includes('\0')) return { error: 'Path is not allowed.' }
  return normalized
}
